from datetime import UTC, datetime, timedelta
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi import BackgroundTasks
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker

import backend.services.feedback as feedback
import backend.storage.tracking_repository as tracking_repository_module
from backend import instagram_api
from backend.auth import AuthenticatedUser
from backend.storage.database import engine_for_url, session_factory_for_url
from backend.storage.models import InstagramInsightSnapshot
from backend.storage.sql_models import (
    Base,
    InstagramConnectionRecord,
    InstagramInsightCollectionJobRecord,
    InstagramInsightSnapshotRecord,
    InstagramMediaRecord,
    InstagramTrackingDeadLetterRecord,
    TrackedPostRecord,
    UserRecord,
)
from backend.storage.tracking_repository import MAX_RETRY_ATTEMPTS, MILESTONES, TrackingRepository

NOW = datetime(2026, 11, 1, 12, tzinfo=UTC)


@pytest.fixture(autouse=True)
def ai_processing_consent(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    database_url = f"sqlite:///{(tmp_path / 'feedback.db').as_posix()}"
    monkeypatch.setenv("POSTBRIDGE_ENV", "development")
    monkeypatch.setenv("POSTBRIDGE_DATABASE_URL", database_url)
    engine_for_url.cache_clear()
    session_factory_for_url.cache_clear()
    engine_for_url(database_url)
    monkeypatch.setattr(feedback, "has_ai_processing_consent", lambda _user_id: True)
    yield
    engine_for_url(database_url).dispose()
    engine_for_url.cache_clear()
    session_factory_for_url.cache_clear()


def _factory():
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(engine)
    return sessionmaker(bind=engine, expire_on_commit=False)


def _seed(factory, published_at, started_at=NOW):
    with factory.begin() as session:
        session.add(UserRecord(id="u", email="u@example.test", account_context="", created_at=NOW, updated_at=NOW))
        session.add(
            InstagramConnectionRecord(
                id="a",
                user_id="u",
                instagram_user_id="ig",
                username="creator",
                account_type="BUSINESS",
                media_count=1,
                encrypted_access_token="encrypted",
                token_expires_at=None,
                scopes=[],
                session_synced_at=None,
                session_sync_error=None,
                tracking_start_at=NOW,
                status="connected",
                created_at=NOW,
                updated_at=NOW,
            )
        )
        session.add(
            InstagramMediaRecord(
                id="m",
                account_id="a",
                instagram_media_id="provider",
                media_type="REELS",
                media_url=None,
                thumbnail_url=None,
                permalink=None,
                caption="",
                published_at=published_at,
                last_synced_at=NOW,
            )
        )
        session.add(
            TrackedPostRecord(
                id="t",
                user_id="u",
                media_id="m",
                is_active=True,
                started_at=started_at,
                stopped_at=None,
                first_24h_status="collecting",
                first_24h_reason=None,
            )
        )


def test_fresh_post_gets_all_five_idempotent_jobs():
    factory = _factory()
    _seed(factory, NOW)
    repository = TrackingRepository(factory)
    first = repository.ensure_jobs_for_tracking("t", NOW)
    second = repository.ensure_jobs_for_tracking("t", NOW)
    assert [job.milestone_hours for job in first] == list(MILESTONES)
    assert len(second) == 5
    assert all(job.status == "pending" for job in second)


def test_late_detection_marks_expired_milestones_but_keeps_remaining():
    factory = _factory()
    _seed(factory, NOW - timedelta(hours=8))
    jobs = TrackingRepository(factory).ensure_jobs_for_tracking("t", NOW)
    assert [job.status for job in jobs] == ["missed", "missed", "missed", "pending", "pending"]
    assert all(job.reason == "tracking_started_late" for job in jobs[:3])
    with factory() as session:
        tracked = session.get(TrackedPostRecord, "t")
        assert tracked.first_24h_status == "partial"


def test_post_added_after_first_day_has_no_jobs_and_is_unavailable():
    factory = _factory()
    _seed(factory, NOW - timedelta(hours=25))
    assert TrackingRepository(factory).ensure_jobs_for_tracking("t", NOW) == []
    with factory() as session:
        tracked = session.get(TrackedPostRecord, "t")
        assert (tracked.first_24h_status, tracked.first_24h_reason) == ("unavailable", "added_after_24h")


def test_retry_becomes_missed_after_grace_and_restart_does_not_duplicate_snapshot():
    factory = _factory()
    _seed(factory, NOW - timedelta(hours=1))
    repository = TrackingRepository(factory)
    repository.ensure_jobs_for_tracking("t", NOW)
    claimed = repository.claim_due("worker-a", now=NOW)
    assert [job.milestone_hours for job in claimed] == [1]
    assert repository.retry(claimed[0].id, "worker-a", "instagram_upstream_error", 10, NOW)
    repository.claim_due("worker-b", now=NOW + timedelta(minutes=31))
    with factory() as session:
        first = session.get(InstagramInsightCollectionJobRecord, claimed[0].id)
        assert first.status == "missed" and first.reason == "collection_window_missed"

    # A separate fresh queue completes exactly once even if another worker cycle runs.
    factory2 = _factory()
    _seed(factory2, NOW - timedelta(hours=1))
    repository2 = TrackingRepository(factory2)
    repository2.ensure_jobs_for_tracking("t", NOW)
    job = repository2.claim_due("worker-a", now=NOW)[0]
    snapshot = InstagramInsightSnapshot(
        id="snapshot",
        media_id="m",
        captured_at=NOW,
        views=10,
        scheduled_for=job.due_at,
        milestone_hours=1,
        source="api",
        lateness_seconds=0,
    )
    assert repository2.complete(job.id, "worker-a", snapshot, NOW)
    assert repository2.claim_due("worker-after-restart", now=NOW) == []
    repository2.ensure_jobs_for_tracking("t", NOW + timedelta(hours=25))
    with factory2() as session:
        assert session.query(InstagramInsightSnapshotRecord).count() == 1
        assert session.get(TrackedPostRecord, "t").first_24h_status != "unavailable"


def test_repeated_failures_create_a_post_dead_letter():
    factory = _factory()
    _seed(factory, NOW - timedelta(hours=1))
    repository = TrackingRepository(factory)
    repository.ensure_jobs_for_tracking("t", NOW)
    job = repository.claim_due("worker-a", now=NOW)[0]

    for attempt in range(MAX_RETRY_ATTEMPTS):
        assert repository.retry(job.id, "worker-a", "instagram_upstream_error", 1, NOW)
        if attempt + 1 < MAX_RETRY_ATTEMPTS:
            job = repository.claim_due("worker-a", now=NOW + timedelta(seconds=2))[0]

    with factory() as session:
        dead_letter = session.query(InstagramTrackingDeadLetterRecord).one()
        stored_job = session.get(InstagramInsightCollectionJobRecord, job.id)
        tracked = session.get(TrackedPostRecord, "t")
        assert dead_letter.tracked_post_id == "t"
        assert dead_letter.attempt_count == MAX_RETRY_ATTEMPTS
        assert stored_job.status == "dead_letter"
        assert tracked.first_24h_status == "partial"


def test_overdue_snapshot_is_logged_once_and_persisted():
    factory = _factory()
    _seed(factory, NOW - timedelta(hours=1))
    repository = TrackingRepository(factory)
    repository.ensure_jobs_for_tracking("t", NOW)

    assert repository.alert_overdue(NOW) == 1
    assert repository.alert_overdue(NOW + timedelta(minutes=1)) == 0

    with factory() as session:
        job = session.scalar(
            select(InstagramInsightCollectionJobRecord).where(
                InstagramInsightCollectionJobRecord.tracked_post_id == "t",
                InstagramInsightCollectionJobRecord.milestone_hours == 1,
            )
        )
        assert job.overdue_alerted_at.replace(tzinfo=UTC) == NOW


def _snapshot(identifier, captured, views, reach=None, engagement=5, watch=1000, interactions=10):
    return SimpleNamespace(
        id=identifier,
        captured_at=captured,
        views=views,
        reach=reach if reach is not None else views,
        engagement_rate=engagement,
        average_watch_time_ms=watch,
        saves=interactions,
        shares=interactions,
        comments=interactions,
        likes=interactions,
    )


def _item(identifier, media_type, published_at, snapshots):
    return {
        "tracking": SimpleNamespace(id=identifier),
        "media": SimpleNamespace(media_type=media_type, published_at=published_at),
        "snapshots": snapshots,
        "latest": snapshots[-1] if snapshots else None,
    }


def test_each_fact_type_qualifies_from_real_snapshot_evidence():
    published = NOW - timedelta(days=20)
    selected = _item(
        "selected",
        "REELS",
        published,
        [
            _snapshot("s1", published + timedelta(hours=1), 100, 100, watch=500, interactions=2),
            _snapshot("s2", published + timedelta(hours=8), 200, 200, watch=1000, interactions=5),
            _snapshot("s3", published + timedelta(hours=30), 400, 3000, watch=5000, interactions=100),
        ],
    )
    peers = [
        _item(
            f"p{i}",
            "REELS",
            NOW - timedelta(days=30),
            [_snapshot(f"ps{i}", NOW, 1000, 1000, watch=1000, interactions=10)],
        )
        for i in range(6)
    ]
    facts = feedback.build_feedback_facts(selected, [selected, *peers], {"usual_ranges": []}, now=NOW)
    assert {fact["type"] for fact in facts if fact["qualifies"]} == {
        "growth_stage",
        "accumulation_pace",
        "interaction_signal",
        "interaction_outlier",
        "reach_interaction_relation",
        "watch_time",
    }
    assert {fact["evidence"]["signal"] for fact in facts if fact["type"] == "interaction_signal"} == {
        "views",
        "saves",
        "shares",
        "comments",
    }


def test_fact_boundaries_and_novelty_rule_do_not_invent_evidence():
    selected = _item("selected", "IMAGE", NOW - timedelta(days=2), [_snapshot("only", NOW, 10)])
    facts = feedback.build_feedback_facts(selected, [selected], {"usual_ranges": []}, now=NOW)
    assert not any(fact["qualifies"] for fact in facts)

    rich = _item(
        "rich",
        "REELS",
        NOW - timedelta(days=20),
        [
            _snapshot("a", NOW - timedelta(hours=12), 100, 100, interactions=2),
            _snapshot("b", NOW - timedelta(hours=6), 200, 200, interactions=5),
            _snapshot("c", NOW, 400, 3000, interactions=100),
        ],
    )
    peers = [
        _item(f"q{i}", "REELS", NOW - timedelta(days=30), [_snapshot(f"q{i}s", NOW, 1000, 1000, interactions=10)])
        for i in range(6)
    ]
    facts = feedback.build_feedback_facts(rich, [rich, *peers], {"usual_ranges": []}, NOW)
    interaction = [fact for fact in facts if fact["type"] == "interaction_signal"]
    assert len(interaction) == 4
    assert all(fact["qualifies"] and fact["evidence"]["percentile"] is not None for fact in interaction)


def test_summary_facts_include_selected_post_comparison_with_history():
    selected = _item("selected", "REELS", NOW - timedelta(days=20), [_snapshot("selected", NOW, 2_000)])
    peers = [
        _item(f"peer-{index}", "REELS", NOW - timedelta(days=30), [_snapshot(f"peer-{index}", NOW, 100)])
        for index in range(6)
    ]
    analysis = {
        "comparable": True,
        "comparable_count": 6,
        "comparison_basis": "lifetime",
        "stands_out": [{"metric": "views", "group_size": 7}],
        "weaker": [{"metric": "comments", "group_size": 7}],
        "usual_ranges": [],
    }

    facts = feedback.build_feedback_facts(selected, [selected, *peers], analysis, now=NOW)

    comparison = [fact for fact in facts if fact["type"] == "historical_metric_comparison"]
    assert [(fact["id"], fact["value"]) for fact in comparison] == [
        ("historical_views", "stronger"),
        ("historical_comments", "weaker"),
    ]
    output = feedback.template_output(facts)
    assert feedback.validate_output(output, facts)


def test_summary_template_deduplicates_repeated_historical_signal_copy():
    facts = [
        {"id": "historical_saves", "type": "historical_metric_comparison", "value": "stronger", "qualifies": True},
        {"id": "historical_comments", "type": "historical_metric_comparison", "value": "stronger", "qualifies": True},
    ]

    output = feedback.template_output(facts)

    assert len(output["evidence"]) == 1


def _growth_fact(selected):
    return next(
        fact
        for fact in feedback.build_feedback_facts(selected, [selected], {"usual_ranges": []}, now=NOW)
        if fact["id"] == "growth_stage"
    )


def test_young_post_with_flat_snapshot_values_is_levelled_off():
    selected = _item(
        "young-flat",
        "IMAGE",
        NOW - timedelta(days=2),
        [
            _snapshot("old", NOW - timedelta(hours=18), 100),
            _snapshot("previous", NOW - timedelta(hours=8), 100),
            _snapshot("latest", NOW, 100),
        ],
    )

    growth = _growth_fact(selected)

    assert growth["value"] == "levelled_off"
    assert growth["evidence"] == {
        "snapshot_ids": ["previous", "latest"],
        "metric": "views",
        "elapsed_hours": 8.0,
        "minimum_spacing_hours": 6,
    }


def test_mature_post_with_continued_growth_is_still_growing():
    selected = _item(
        "mature-growing",
        "IMAGE",
        NOW - timedelta(days=20),
        [_snapshot("previous", NOW - timedelta(hours=8), 100), _snapshot("latest", NOW, 200)],
    )

    growth = _growth_fact(selected)

    assert growth["value"] == "still_growing"
    assert growth["evidence"]["metric"] == "views"


def test_zero_views_use_views_rather_than_falling_through_to_reach():
    selected = _item(
        "zero-views",
        "IMAGE",
        NOW - timedelta(days=2),
        [
            _snapshot("previous", NOW - timedelta(hours=8), 0, reach=10),
            _snapshot("latest", NOW, 0, reach=100),
        ],
    )

    growth = _growth_fact(selected)

    assert growth["value"] == "levelled_off"
    assert growth["evidence"]["metric"] == "views"


def _payload(text="The post was still accumulating attention across the observed checkpoints.", ids=None):
    fact_id = (ids or ["growth_stage"])[0]
    return {
        "diagnosis": text,
        "evidence": [{"fact_id": fact_id, "statement": text}],
        "hypothesis": "Hypothesis: the observed pattern may reflect the presentation, but the facts do not establish a cause.",
        "experiment": "Experiment: change one presentation element in the next comparable post.",
        "measure": "Measure: compare the cited signal on the next comparable post.",
        "do_not_change": "Do not change multiple elements at once.",
    }


class _SummaryCacheRepository:
    persistent = False

    def __init__(self):
        self.cache = {}

    def get_text_cache(self, user_id, cache_key):
        return self.cache.get((user_id, cache_key))

    def upsert_text_cache(self, item):
        self.cache[(item.user_id, item.cache_key)] = item
        return item


def test_validator_rejects_invented_numbers_causation_prediction_and_unknown_fact():
    facts = [
        {"id": "growth_stage", "type": "growth_stage", "value": "still_growing", "evidence": {}, "qualifies": True}
    ]
    assert feedback.validate_output(_payload(), facts)
    assert not feedback.validate_output(_payload("It grew across 2 checkpoints."), facts)
    assert not feedback.validate_output(_payload("It grew because viewers stayed."), facts)
    assert not feedback.validate_output(_payload("It will keep growing."), facts)
    assert not feedback.validate_output(_payload(ids=["unknown"]), facts)


def test_validator_requires_explicit_hypothesis_language():
    facts = [
        {"id": "growth_stage", "type": "growth_stage", "value": "still_growing", "evidence": {}, "qualifies": True}
    ]
    assert feedback.validate_output(_payload("The visual choices could make the topic easier to follow."), facts)
    hypothesized = _payload()
    hypothesized["hypothesis"] = "I hypothesize that the presentation may affect how the topic is understood."
    hypothesized["experiment"] = "Deliver the opening with a spoken explanation."
    hypothesized["measure"] = "Check the cited signal on the next comparable post."
    assert feedback.validate_output(hypothesized, facts)
    invalid = _payload()
    invalid["hypothesis"] = "The visual choices caused the result."
    assert not feedback.validate_output(invalid, facts)


def test_validator_accepts_ordinal_percentiles_supplied_as_facts():
    facts = [
        {
            "id": "interaction_comments",
            "type": "interaction_signal",
            "value": "higher",
            "evidence": {"signal": "comments", "percentile": 96.4},
            "qualifies": True,
        },
        {
            "id": "interaction_shares",
            "type": "interaction_signal",
            "value": "lower",
            "evidence": {"signal": "shares", "percentile": 7.1},
            "qualifies": True,
        },
    ]
    ordinal = _payload(
        "Comments reached the 96.4th percentile compared to mature same-format peers.",
        ids=["interaction_comments"],
    )
    assert feedback.validate_output(ordinal, facts)
    shares = _payload("Shares fell to the 7.1th percentile among mature peers.", ids=["interaction_shares"])
    assert feedback.validate_output(shares, facts)


def test_validator_still_rejects_ordinals_not_supplied_by_facts():
    facts = [
        {
            "id": "interaction_comments",
            "type": "interaction_signal",
            "value": "higher",
            "evidence": {"signal": "comments", "percentile": 96.4},
            "qualifies": True,
        },
    ]
    # "96th" is not the supplied 96.4 and must not pass by matching the integer part.
    assert not feedback.validate_output(
        _payload("Comments reached the 96th percentile among mature peers.", ids=["interaction_comments"]), facts
    )
    assert not feedback.validate_output(
        _payload("Comments reached the 97.0th percentile among mature peers.", ids=["interaction_comments"]), facts
    )


def test_provider_fallback_and_cache_signature_invalidation(monkeypatch):
    facts = [
        {"id": "growth_stage", "type": "growth_stage", "value": "still_growing", "evidence": {}, "qualifies": True}
    ]
    calls = []

    class Invalid:
        name = "trained"
        model = "bad"

        def generate(self, facts, *, analysis_context=None):
            calls.append("trained")
            return _payload("It will grow.")

    class Good:
        name = "gemini"
        model = "one"

        def generate(self, facts, *, analysis_context=None):
            calls.append("gemini-one")
            return _payload()

    monkeypatch.setattr(feedback, "_selection", lambda: ([Invalid(), Good()], "auto:one"))
    first = feedback.generate_summary("fallback-user", "fallback-post", facts)
    second = feedback.generate_summary("fallback-user", "fallback-post", facts)
    assert first == second and calls == ["trained", "gemini-one"]

    class Changed(Good):
        model = "two"

        def generate(self, facts, *, analysis_context=None):
            calls.append("gemini-two")
            return _payload("Attention continued accumulating across the observed checkpoints.")

    monkeypatch.setattr(feedback, "_selection", lambda: ([Changed()], "gemini:two"))
    assert "continued" in feedback.generate_summary("fallback-user", "fallback-post", facts)
    assert calls[-1] == "gemini-two"


def test_summary_feedback_passes_attached_video_and_media_fact_to_gemini(monkeypatch):
    captured = {}
    facts = [
        {"id": "growth_stage", "type": "growth_stage", "value": "still_growing", "evidence": {}, "qualifies": True}
    ]

    class Provider:
        name = "gemini"
        model = "gemini-3.8-flash"

        def generate(self, received_facts, *, media_input=None, analysis_context=None):
            captured["facts"] = received_facts
            captured["media_input"] = media_input
            return _payload("The attached video shows a clear visual sequence.", ids=["media_content"])

    monkeypatch.setattr(feedback, "_selection", lambda: ([Provider()], "gemini:gemini-3.8-flash"))

    result = feedback.generate_summary(
        "video-feedback-user",
        "video-feedback-post",
        facts,
        media_input=(b"video-content", "video/mp4"),
    )

    assert "The attached video shows a clear visual sequence." in result
    assert captured["media_input"] == (b"video-content", "video/mp4")
    assert any(item["id"] == "media_content" for item in captured["facts"])


def test_summary_passes_post_caption_and_matching_creator_context_to_gemini(monkeypatch):
    repository = _SummaryCacheRepository()
    captured = {}
    facts = [
        {"id": "growth_stage", "type": "growth_stage", "value": "still_growing", "evidence": {}, "qualifies": True}
    ]

    class Provider:
        name = "gemini"
        model = "unit"

        def generate(self, _facts, *, media_input=None, analysis_context=None):
            captured["context"] = analysis_context
            return _payload()

    monkeypatch.setattr(feedback, "get_content_repository", lambda: repository)
    monkeypatch.setattr(feedback, "_selection", lambda: ([Provider()], "gemini:unit"))

    assert feedback.generate_summary(
        "user",
        "post",
        facts,
        post_caption="A fursuit magic reveal #furry",
        creator_context="About This Account: Fursuit magic performances\nTarget Audience: Furry magic fans",
    )
    assert captured["context"] == {
        "post_caption": "A fursuit magic reveal #furry",
        "creator_context": "About This Account: Fursuit magic performances\nTarget Audience: Furry magic fans",
    }


def test_manual_refresh_retries_a_cached_template_after_an_ai_generation_failure(monkeypatch):
    repository = _SummaryCacheRepository()
    facts = [
        {"id": "growth_stage", "type": "growth_stage", "value": "still_growing", "evidence": {}, "qualifies": True}
    ]
    calls = []

    class FlakyProvider:
        name = "gemini"
        model = "unit"

        def generate(self, _facts, *, media_input=None, analysis_context=None):
            calls.append(True)
            if len(calls) == 1:
                raise feedback.GeminiUpstreamError("temporary failure")
            return _payload("Attention kept accumulating across the observed checkpoints.")

    monkeypatch.setattr(feedback, "get_content_repository", lambda: repository)
    monkeypatch.setattr(feedback, "_selection", lambda: ([FlakyProvider()], "gemini:unit"))

    first = feedback.generate_summary("user", "post", facts)
    assert repository.get_text_cache("user", "summary:post").provider == "template"
    second = feedback.generate_summary("user", "post", facts, retry_template_fallback=True)

    assert first != second
    assert len(calls) == 2
    assert repository.get_text_cache("user", "summary:post").provider == "gemini"


def test_summary_without_consent_uses_a_template_without_loading_media_or_calling_gemini(monkeypatch):
    repository = _SummaryCacheRepository()
    facts = [
        {"id": "growth_stage", "type": "growth_stage", "value": "still_growing", "evidence": {}, "qualifies": True}
    ]
    monkeypatch.setattr(feedback, "get_content_repository", lambda: repository)
    monkeypatch.setattr(feedback, "has_ai_processing_consent", lambda _user_id: False)
    monkeypatch.setattr(
        feedback,
        "_selection",
        lambda: (_ for _ in ()).throw(AssertionError("Gemini selection must not run without consent")),
    )

    result = feedback.generate_summary(
        "no-consent-user",
        "post",
        facts,
        media_identity={
            "internal_media_id": "m",
            "provider_media_id": "p",
            "media_type": "REELS",
            "provider_timestamp": "x",
        },
        media_loader=lambda: (_ for _ in ()).throw(AssertionError("media must not download without consent")),
    )

    assert "The post was still accumulating attention across the observed checkpoints." in result
    assert repository.get_text_cache("no-consent-user", "summary:post").provider == "template"


def test_summary_uses_stable_media_identity_and_loads_media_only_on_cache_miss(monkeypatch):
    repository = _SummaryCacheRepository()
    facts = [
        {"id": "growth_stage", "type": "growth_stage", "value": "still_growing", "evidence": {}, "qualifies": True}
    ]
    calls = {"provider": 0, "loader": 0}

    class Provider:
        name = "gemini"
        model = "unit"

        def generate(self, _facts, *, media_input=None, analysis_context=None):
            calls["provider"] += 1
            assert media_input == (b"first-download", "video/mp4")
            return _payload()

    def load_media():
        calls["loader"] += 1
        return b"first-download", "video/mp4"

    monkeypatch.setattr(feedback, "get_content_repository", lambda: repository)
    monkeypatch.setattr(feedback, "_selection", lambda: ([Provider()], "gemini:unit"))
    identity = {"internal_media_id": "m", "provider_media_id": "p", "media_type": "REELS", "provider_timestamp": "x"}

    assert feedback.generate_summary("user", "post", facts, media_identity=identity, media_loader=load_media)
    assert feedback.generate_summary("user", "post", facts, media_identity=identity, media_loader=load_media)
    assert calls == {"provider": 1, "loader": 1}


def test_legacy_feedback_provider_values_fall_back_to_gemini(monkeypatch):
    monkeypatch.setenv("FEEDBACK_PROVIDER", "trained")
    providers, _ = feedback._selection()
    assert [provider.name for provider in providers] == ["gemini"]


def test_no_qualifying_fact_hides_summary_and_cache_read_never_selects_provider(monkeypatch):
    empty = [{"id": "growth_stage", "type": "growth_stage", "value": "", "evidence": {}, "qualifies": False}]
    assert feedback.generate_summary("empty-user", "empty-post", empty) is None
    monkeypatch.setattr(
        feedback, "_selection", lambda: (_ for _ in ()).throw(AssertionError("page read must not select a provider"))
    )
    assert feedback.cached_summary("empty-user", "empty-post") is None


def test_home_picker_adds_old_post_fetches_lifetime_metrics_without_scheduling_24h_jobs(monkeypatch):
    media = SimpleNamespace(
        id="m", instagram_media_id="provider", media_type="IMAGE", published_at=NOW - timedelta(hours=10)
    )
    tracked = SimpleNamespace(id="t", media_id="m", is_active=True, started_at=NOW, stopped_at=None)

    class Content:
        def media_for_account(self, account_id):
            return [media]

        def create_tracked(self, user_id, media_id):
            return tracked

    class Queue:
        def __init__(self):
            self.ids = []

        def ensure_jobs_for_tracking(self, tracked_id):
            self.ids.append(tracked_id)

    queue = Queue()
    refreshed = []
    account = SimpleNamespace(id="a", status="connected")
    monkeypatch.setattr(instagram_api, "stored_connection", lambda user_id: account)
    monkeypatch.setattr(instagram_api, "get_content_repository", lambda: Content())
    monkeypatch.setattr(instagram_api, "usable_token", lambda value: "token")
    monkeypatch.setattr(instagram_api, "refresh_one_post", lambda *args, **kwargs: refreshed.append(args))
    monkeypatch.setattr(tracking_repository_module, "get_tracking_repository", lambda: queue)
    background_tasks = BackgroundTasks()
    result = instagram_api.track(
        instagram_api.TrackRequest(media_id="m"),
        AuthenticatedUser(id="u", email="u@example.test", token_hash="h"),
        background_tasks,
    )
    assert result["id"] == "t"
    assert len(refreshed) == 1 and queue.ids == []
    assert len(background_tasks.tasks) == 1
    assert background_tasks.tasks[0].func is instagram_api.refresh_cached_insights
    assert background_tasks.tasks[0].args == ("u", "t")


def test_internal_first_day_fields_are_not_exposed_by_tracked_post_api():
    tracked = SimpleNamespace(
        id="t",
        media_id="m",
        is_active=True,
        started_at=NOW,
        stopped_at=None,
        first_24h_status="partial",
        first_24h_reason="tracking_started_late",
    )
    snapshot = InstagramInsightSnapshot(
        id="s",
        media_id="m",
        captured_at=NOW,
        views=10,
        scheduled_for=NOW,
        milestone_hours=1,
        source="api",
        lateness_seconds=12,
    )
    public = instagram_api._public_tracked_item(
        {"tracking": tracked, "media": {}, "latest": snapshot, "snapshots": [snapshot]}
    )
    assert "first_24h_status" not in public["tracking"] and "first_24h_reason" not in public["tracking"]
    for value in [public["latest"], *public["snapshots"]]:
        assert not {"scheduled_for", "milestone_hours", "source", "lateness_seconds"} & value.keys()
