import asyncio
import json
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from urllib.parse import parse_qs, urlparse

import pytest
from cryptography.fernet import Fernet
from fastapi import BackgroundTasks
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from backend import auth, tiktok_api
from backend.services import insight_texts, instagram_feedback, media_inputs, tiktok, tiktok_feedback
from backend.services.publishing import PublishInput, TikTokPublishingAdapter
from backend.storage import content_repository
from backend.storage.models import TikTokConnection
from backend.storage.sql_models import Base, UserRecord
from backend.storage.tiktok_repository import TikTokRepository

MATURE_TIKTOK_CREATE_TIME = 1_700_000_000
TIKTOK_INTERPRETATION = {
    "interpretation": "A more descriptive first line may clarify what the post covers.",
    "next_test": "Name the subject and the result in the first line of the next caption.",
}


@pytest.fixture
def tiktok_environment(monkeypatch):
    engine = create_engine(
        "sqlite+pysqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(engine)
    factory = sessionmaker(bind=engine, expire_on_commit=False)
    repository = TikTokRepository(factory)
    now = datetime.now(UTC)
    with factory.begin() as session:
        session.add(UserRecord(id="user-1", email="creator@example.test", created_at=now, updated_at=now))
    monkeypatch.setattr(auth, "session_factory", lambda: factory)
    monkeypatch.setattr(tiktok, "get_tiktok_repository", lambda: repository)
    monkeypatch.setattr(tiktok_api, "get_tiktok_repository", lambda: repository)
    monkeypatch.setattr(tiktok_feedback, "get_tiktok_repository", lambda: repository)
    monkeypatch.setattr(content_repository, "session_factory", lambda: factory)
    monkeypatch.setattr(instagram_feedback, "session_factory", lambda: factory)
    monkeypatch.setattr(instagram_feedback.feedback, "session_factory", lambda: factory)
    monkeypatch.setenv("POSTBRIDGE_TIKTOK_CLIENT_KEY", "sandbox-key")
    monkeypatch.setenv("POSTBRIDGE_TIKTOK_CLIENT_SECRET", "sandbox-secret")
    monkeypatch.setenv("POSTBRIDGE_TIKTOK_REDIRECT_URI", "https://api.example.test/api/tiktok/connect/callback")
    monkeypatch.setenv("POSTBRIDGE_TIKTOK_SCOPES", "user.info.basic,video.list,video.publish")
    monkeypatch.setenv("POSTBRIDGE_TIKTOK_MEDIA_URL_SECRET", "media-url-secret")
    monkeypatch.setenv("POSTBRIDGE_PUBLIC_API_URL", "https://api.example.test")
    monkeypatch.setenv("POSTBRIDGE_TOKEN_ENCRYPTION_KEY", Fernet.generate_key().decode())
    monkeypatch.setenv("FRONTEND_BASE_URL", "https://app.example.test")
    repository.upsert_connection(
        _connection(),
        encrypted_access_token=tiktok.encrypt_token("test"),
        encrypted_refresh_token=tiktok.encrypt_token("test"),
    )
    try:
        yield repository
    finally:
        engine.dispose()


def _connection(**changes):
    now = datetime.now(UTC)
    values = {
        "id": "connection-1",
        "user_id": "user-1",
        "open_id": "open-1",
        "union_id": "union-1",
        "display_name": "Creator",
        "avatar_url": "https://example.test/avatar.jpg",
        "access_token_expires_at": now + timedelta(hours=1),
        "refresh_token_expires_at": now + timedelta(days=30),
        "scopes": ["user.info.basic", "video.publish"],
        "status": "connected",
        "connected_at": now,
        "updated_at": now,
    }
    values.update(changes)
    return TikTokConnection(**values)


def test_oauth_state_is_single_use_and_authorization_url_is_sandbox_ready(tiktok_environment):
    state = tiktok.create_oauth_state("user-1")
    url = tiktok.build_authorization_url(state)
    query = parse_qs(urlparse(url).query)

    assert query["client_key"] == ["sandbox-key"]
    assert query["redirect_uri"] == ["https://api.example.test/api/tiktok/connect/callback"]
    assert query["scope"] == ["user.info.basic,video.list,video.publish"]
    assert tiktok.consume_oauth_state(state) == ("user-1", "web")
    with pytest.raises(tiktok.TikTokServiceError) as replayed:
        tiktok.consume_oauth_state(state)
    assert replayed.value.code == "invalid_oauth_state"


def test_token_exchange_uses_server_side_credentials(monkeypatch, tiktok_environment):
    calls = []

    def fake_request(method, url, **kwargs):
        calls.append((method, url, kwargs))
        return {
            "access_token": "access-sensitive",
            "refresh_token": "refresh-sensitive",
            "open_id": "open-1",
            "scope": "user.info.basic,video.publish",
        }

    monkeypatch.setattr(tiktok, "_request_json", fake_request)
    result = tiktok.exchange_authorization_code("private-code")

    assert result["open_id"] == "open-1"
    assert calls[0][2]["form"]["client_secret"] == "sandbox-secret"
    assert calls[0][2]["form"]["redirect_uri"] == "https://api.example.test/api/tiktok/connect/callback"


def test_fetch_user_videos_uses_the_display_api(monkeypatch, tiktok_environment):
    calls = []

    def fake_request(method, url, **kwargs):
        calls.append((method, url, kwargs))
        return {"data": {"videos": [{"id": "video-1", "title": "A TikTok post"}]}}

    monkeypatch.setattr(tiktok, "_request_json", fake_request)

    assert tiktok.fetch_user_videos("access-sensitive") == [{"id": "video-1", "title": "A TikTok post"}]
    assert calls[0][0] == "POST"
    assert calls[0][1] == tiktok.TIKTOK_VIDEO_LIST_URL
    assert calls[0][2]["access_token"] == "access-sensitive"
    assert "cover_image_url" in calls[0][2]["query"]["fields"]
    assert "like_count" in calls[0][2]["query"]["fields"]
    assert "view_count" in calls[0][2]["query"]["fields"]


def test_fetch_videos_by_ids_refreshes_public_metrics(monkeypatch, tiktok_environment):
    calls = []

    def fake_request(method, url, **kwargs):
        calls.append((method, url, kwargs))
        return {"data": {"videos": [{"id": "video-1", "view_count": 120}]}}

    monkeypatch.setattr(tiktok, "_request_json", fake_request)

    assert tiktok.fetch_videos_by_ids("access-sensitive", ["video-1"]) == [{"id": "video-1", "view_count": 120}]
    assert calls[0][1] == tiktok.TIKTOK_VIDEO_QUERY_URL
    assert calls[0][2]["json_body"] == {"filters": {"video_ids": ["video-1"]}}


def test_tracked_tiktok_post_stores_metrics_and_can_be_removed(tiktok_environment):
    tracked = tiktok_environment.track_post(
        "user-1",
        {
            "id": "video-1",
            "title": "A TikTok post",
            "create_time": 1_700_000_000,
            "like_count": 20,
            "comment_count": 5,
            "share_count": 3,
            "view_count": 200,
        },
    )

    assert tracked["likes"] == 20
    assert tracked["views"] == 200
    assert tracked["engagement_rate"] == 14.0
    assert tiktok_environment.delete_tracked_post("user-1", tracked["id"]) is True
    assert tiktok_environment.tracked_posts("user-1") == []


def test_tiktok_analysis_preserves_comparisons_without_ai_consent(monkeypatch, tiktok_environment):
    def unexpected_provider(*_args, **_kwargs):
        pytest.fail("Gemini must not be selected without AI consent")

    monkeypatch.setattr(instagram_feedback, "generate_gemini_content", unexpected_provider)
    selected = {
        "id": "selected",
        "views": 300,
        "likes": 30,
        "comments": 4,
        "shares": 6,
        "engagement_rate": 10.0,
        "published_at": datetime.now(UTC) - timedelta(days=3),
        "metrics_updated_at": datetime.now(UTC),
    }
    peers = [
        {"id": "one", "views": 100, "likes": 10, "comments": 2, "shares": 2, "engagement_rate": 14.0},
        {"id": "two", "views": 200, "likes": 20, "comments": 3, "shares": 3, "engagement_rate": 13.0},
    ]

    analysis = tiktok_api._tiktok_analysis(selected, [selected, *peers], user_id="user-1")

    assert analysis["comparable"] is True
    assert analysis["comparable_count"] == 2
    assert analysis["age_days"] == 3
    assert analysis["media_format"] == "Video"
    assert analysis["audience_comments"]["state"] == "unavailable"
    assert [row["metric"] for row in analysis["stands_out"]] == ["views", "likes", "shares", "comments"]
    assert [row["metric"] for row in analysis["weaker"]] == ["engagement_rate"]
    assert len(analysis["usual_ranges"]) == 5
    summary = analysis["summary_sections"]
    assert analysis["summary_status"] == "ready"
    assert analysis["comparison_feedback_status"] == "pending"
    assert summary["post_type"] == "like_driven"
    assert all("usual range" not in item["observation"] for item in summary["insights"])


@pytest.mark.parametrize(
    "now_minutes, captured_minutes, eligible",
    [(1439, 1440, False), (1440, 1439, False), (1440, None, False), (1440, 1440, True)],
)
def test_tiktok_summary_gate_uses_publication_and_metrics_capture(now_minutes, captured_minutes, eligible):
    published = datetime(2026, 12, 8, tzinfo=UTC)
    post = {
        "published_at": published,
        "metrics_updated_at": None if captured_minutes is None else published + timedelta(minutes=captured_minutes),
    }
    assert tiktok_feedback.tiktok_summary_gate(post, published + timedelta(minutes=now_minutes)) == (
        eligible,
        published + timedelta(hours=24),
    )


@pytest.mark.parametrize("hours_since_publication", [2, None])
def test_tiktok_detail_and_refresh_withhold_analysis_until_eligible(
    monkeypatch, tiktok_environment, hours_since_publication
):
    user = SimpleNamespace(id="user-1")
    auth.set_ai_processing_consent(user.id, True)
    published = (
        (datetime.now(UTC) - timedelta(hours=hours_since_publication)).replace(microsecond=0)
        if hours_since_publication is not None
        else None
    )
    video = {"id": "recent", "create_time": int(published.timestamp()) if published else None, "view_count": 300}
    for index in (1, 2):
        tiktok_environment.track_post(
            user.id, {"id": f"peer-{index}", "create_time": MATURE_TIKTOK_CREATE_TIME, "view_count": index * 50}
        )
    post = tiktok_environment.track_post(user.id, video)
    tiktok_environment.upsert_connection(_connection(), encrypted_access_token="test", encrypted_refresh_token="test")
    monkeypatch.setattr(tiktok_api, "access_token_for", lambda _: "test-token")
    monkeypatch.setattr(tiktok_api, "fetch_videos_by_ids", lambda *_: [video])

    def unexpected_analysis(*args, **kwargs):
        pytest.fail("The report must not read or generate summaries before it is eligible")

    monkeypatch.setattr(tiktok_feedback, "_saved_summary", unexpected_analysis)
    monkeypatch.setattr(tiktok_feedback, "analyze_cached_media", unexpected_analysis)
    tasks = BackgroundTasks()
    for detail in [
        tiktok_api.tracked_post(post["id"], user=user),
        tiktok_api.refresh_tracked_post(post["id"], user=user, background_tasks=tasks),
    ]:
        assert detail["views"] == 300
        analysis = tiktok_api.TikTokTrackedDetail.model_validate(detail).analysis
        assert analysis.summary_status == ("waiting_24h" if published else "none")
        assert analysis.summary_available_at == (published + timedelta(hours=24) if published else None)
        assert analysis.summary is None and analysis.summary_sections is None
        assert analysis.comparison_feedback is None and analysis.comparison_feedback_status == "none"
        assert not analysis.comparable and analysis.usual_ranges == []
    assert all(task.func is not tiktok_feedback.refresh_tiktok_feedback for task in tasks.tasks)
    tiktok_feedback.refresh_tiktok_feedback(user.id, post["id"])


@pytest.mark.parametrize("response", ["valid", "missing_section", "unsupported_number", "provider_error"])
def test_tiktok_detail_returns_immediately_and_reuses_background_summary(monkeypatch, tiktok_environment, response):
    auth.set_ai_processing_consent("user-1", True)
    video = {
        "id": "coin",
        "title": "Coin #Tutorial",
        "create_time": MATURE_TIKTOK_CREATE_TIME,
        "view_count": 87,
        "like_count": 41,
        "comment_count": 10,
    }
    post = tiktok_environment.track_post("user-1", video)
    tiktok_environment.upsert_connection(_connection(), encrypted_access_token="test", encrypted_refresh_token="test")
    monkeypatch.setattr(tiktok_api, "access_token_for", lambda _: "test-token")
    monkeypatch.setattr(tiktok_api, "fetch_videos_by_ids", lambda *_: [video])
    calls = []

    def gemini(prompt, **kwargs):
        facts = json.loads(prompt.removeprefix("FACTS_JSON="))
        signals = instagram_feedback._get(facts, "summary_signals")["evidence"]
        assert signals["measured_signals"] == {}
        assert "comments" in signals["unavailable_signals"]
        assert not any(fact["id"] == "comparison_rows" for fact in facts)
        assert "image_bytes" not in kwargs
        calls.append(prompt)
        if response == "provider_error":
            raise instagram_feedback.GeminiUpstreamError("provider temporarily unavailable")
        payload = TIKTOK_INTERPRETATION | {"next_test": "Preview the coin trick’s reveal in the opening."}
        if response == "missing_section":
            del payload["next_test"]
        if response == "unsupported_number":
            payload["interpretation"] = "The video received 9000 recorded views."
        return json.dumps(payload)

    monkeypatch.setattr(instagram_feedback, "generate_gemini_content", gemini)
    user = SimpleNamespace(id="user-1")
    tasks = BackgroundTasks()
    result = tiktok_api.tracked_post(post["id"], user=user)["analysis"]
    assert not calls
    assert result["summary_status"] == "pending"
    assert result["comparison_feedback_status"] == "none"
    assert 1 <= len(result["summary_sections"]["insights"]) <= 3
    assert content_repository.get_content_repository().get_text_cache("user-1", f"tiktok_summary:{post['id']}") is None

    tiktok_api.refresh_tracked_post(post["id"], user=user, background_tasks=tasks)
    asyncio.run(tasks())
    assert len(calls) == (2 if response in {"missing_section", "unsupported_number"} else 1)
    cached = tiktok_api.tracked_post(post["id"], user=user)["analysis"]
    assert cached["summary_status"] == "ready"
    assert cached["summary_sections"]["verdict"] == result["summary_sections"]["verdict"]
    assert "87 views" in cached["summary_sections"]["verdict"]
    assert "41 likes" in cached["summary_sections"]["verdict"]
    assert "58.6% engagement" in cached["summary_sections"]["verdict"]
    verdict, explanation, next_test = cached["summary"].split("\n\n")
    assert verdict == cached["summary_sections"]["verdict"]
    assert "watch time" not in explanation and "can’t assess" not in explanation
    assert next_test == cached["summary_sections"]["next_test"]
    assert ("coin trick" in cached["summary_sections"]["next_test"]) == (response == "valid")
    assert cached["audience_comments"]["state"] == "unavailable"


@pytest.mark.parametrize("response", ["valid", "unsupported_number", "no_consent"])
def test_tiktok_refresh_caches_comparison_from_summary_and_ranges(monkeypatch, tiktok_environment, response):
    user = SimpleNamespace(id="user-1")
    auth.set_ai_processing_consent(user.id, response != "no_consent")
    video = {
        "id": "selected",
        "create_time": MATURE_TIKTOK_CREATE_TIME,
        "view_count": 300,
        "like_count": 4,
        "comment_count": 5,
    }
    post = tiktok_environment.track_post(user.id, video)
    for number in (1, 2):
        tiktok_environment.track_post(
            user.id, {"id": f"peer-{number}", "view_count": 100 * number, "like_count": 10 * number}
        )
    tiktok_environment.upsert_connection(_connection(), encrypted_access_token="test", encrypted_refresh_token="test")
    monkeypatch.setattr(tiktok_api, "access_token_for", lambda _: "test-token")
    monkeypatch.setattr(tiktok_api, "fetch_videos_by_ids", lambda *_: [video])
    calls = []

    def generate(prompt, **kwargs):
        assert response != "no_consent"
        facts = json.loads(prompt.removeprefix("FACTS_JSON="))
        if not (chart := instagram_feedback._find(facts, "comparison_rows")):
            return json.dumps(TIKTOK_INTERPRETATION)
        calls.append(chart)
        assert kwargs["system_instruction"].startswith(instagram_feedback.COMPARISON_INSTRUCTIONS)
        assert chart["evidence"]["comparison_basis"] == "lifetime"
        assert instagram_feedback._get(facts, "summary_sections")["evidence"]["context"]["insights"]
        payload = instagram_feedback.comparison_template(facts).model_dump()
        payload["overview"] = (
            "The post reached 9000 views." if response == "unsupported_number" else "Views and likes moved differently."
        )
        payload["audience_reaction"] = "Viewers liked the joke."
        return json.dumps(payload)

    monkeypatch.setattr(instagram_feedback, "generate_gemini_content", generate)
    cache_key = f"tiktok_comparison_feedback:{post['id']}"
    content = content_repository.get_content_repository()
    before = tiktok_api.tracked_post(post["id"], user=user)["analysis"]
    assert before["comparison_feedback_status"] == ("pending" if response == "no_consent" else "none")
    assert before["comparison_feedback"] is None
    assert content.get_text_cache(user.id, cache_key) is None

    tasks = BackgroundTasks()
    tiktok_api.refresh_tracked_post(post["id"], user=user, background_tasks=tasks)
    asyncio.run(tasks())
    cached = tiktok_api.tracked_post(post["id"], user=user)["analysis"]
    assert cached["summary_status"] == "ready"
    assert cached["comparison_feedback_status"] == "ready"
    feedback = cached["comparison_feedback"]
    assert feedback["verdict"] == "mixed"
    assert feedback["strengths"] and feedback["weaknesses"] and feedback["improvements"]
    assert tiktok_feedback.COMMENT_MESSAGE in feedback["audience_reaction"]
    assert "joke" not in feedback["audience_reaction"]
    assert "9000" not in feedback["overview"]
    entry = content.get_text_cache(user.id, cache_key)
    assert entry.prompt_version == instagram_feedback.COMPARISON_PROMPT_VERSION
    assert entry.provider == ("gemini" if response == "valid" else "template")
    assert len(calls) == {"valid": 1, "unsupported_number": 2, "no_consent": 0}[response]
    assert instagram_feedback._get(entry.facts_json, "comparison_rows")["evidence"] == (
        instagram_feedback._comparison_rows({"comparison_basis": "lifetime", **cached})
    )
    assert tiktok_environment.delete_tracked_post(user.id, post["id"])
    assert content.get_text_cache(user.id, cache_key) is None


@pytest.mark.parametrize("scenario", ["cover", "expired", "download_failed", "no_consent"])
def test_tiktok_cover_is_analyzed_in_the_background(monkeypatch, tiktok_environment, scenario):
    auth.set_ai_processing_consent("user-1", scenario != "no_consent")
    cover = "https://p16-sign.tiktokcdn-us.com/cover.jpeg"
    video = {
        "id": "star",
        "title": "Fold a paper star #Origami",
        "create_time": MATURE_TIKTOK_CREATE_TIME,
        "cover_image_url": f"{cover}?signature=old",
        "duration": 20,
        "view_count": 300,
        "like_count": 50,
    }
    post = tiktok_environment.track_post("user-1", video)
    tiktok_environment.upsert_connection(_connection(), encrypted_access_token="test", encrypted_refresh_token="test")
    monkeypatch.setattr(tiktok_api, "access_token_for", lambda _: "test-token")
    downloads = []
    requests = []
    queries = []

    def download(url):
        downloads.append(url)
        if scenario == "download_failed" or (scenario == "expired" and url.endswith("old")):
            return media_inputs.InstagramMediaInput(reason="download_failed")
        return media_inputs.InstagramMediaInput(b"cover-jpeg", "image/jpeg")

    def query(token, ids):
        queries.append((token, ids))
        return [video if len(queries) == 1 else video | {"cover_image_url": f"{cover}?signature=fresh"}]

    def generate(prompt, **kwargs):
        facts = json.loads(prompt.removeprefix("FACTS_JSON="))
        requests.append(facts)
        if kwargs.get("image_bytes"):
            assert kwargs["image_bytes"] == b"cover-jpeg"
            assert kwargs["image_mime_type"] == "image/jpeg"
            assert facts[0]["source"] == "cover"
            return json.dumps(
                {
                    "hook_first_2s": "",
                    "opening_frame": "A hand holds a yellow paper star.",
                    "topic_clear_by_seconds": None,
                    "opening_promise": "",
                    "payoff_matches_promise": "unclear",
                    "key_moment_seconds": None,
                    "key_moment_description": "",
                    "pacing": "medium",
                    "on_screen_text": "",
                    "spoken_summary": "",
                    "ending": "",
                }
            )
        return json.dumps(
            TIKTOK_INTERPRETATION | {"next_test": "Put the paper star’s result in the caption first line."}
        )

    monkeypatch.setattr(tiktok_feedback, "load_tiktok_cover", download)
    monkeypatch.setattr(tiktok_api, "fetch_videos_by_ids", query)
    monkeypatch.setattr(instagram_feedback, "generate_gemini_content", generate)

    tasks = BackgroundTasks()
    user = SimpleNamespace(id="user-1")
    detail = tiktok_api.tracked_post(post["id"], user=user)
    assert detail["duration_seconds"] == 20
    assert not (downloads or requests or queries)
    tiktok_api.refresh_tracked_post(post["id"], user=user, background_tasks=tasks)
    asyncio.run(tasks())
    entry = content_repository.get_content_repository().get_text_cache("user-1", f"tiktok_media_analysis:{post['id']}")
    if scenario == "no_consent":
        assert not (downloads or requests)
        assert entry is None
        assert detail["analysis"]["summary_status"] == "ready"
        return
    if scenario == "cover":
        assert downloads == [video["cover_image_url"]]
        assert queries == [("test-token", ["star"])]
    else:
        assert downloads == [video["cover_image_url"], f"{cover}?signature=fresh"]
        assert queries == [("test-token", ["star"])] * 2
    analysis = tiktok_api.tracked_post(post["id"], user=user)["analysis"]
    assert analysis["summary_status"] == "ready"
    media_fact = entry.facts_json[0]
    if scenario == "download_failed":
        assert len(requests) == 1
        assert media_fact["evidence"]["reason"] == "download_failed"
    else:
        assert len(requests) == 2
        assert media_fact["evidence"]["source"] == "cover"
        assert analysis["summary_sections"]["insights"][0]["observation"] == TIKTOK_INTERPRETATION["interpretation"]
        assert "A hand holds a yellow paper star" not in analysis["summary"]
        assert "can’t assess" not in analysis["summary"]
    tiktok_environment.refresh_tracked_post("user-1", post["id"], video | {"cover_image_url": f"{cover}?signature=new"})
    tiktok_feedback.refresh_tiktok_feedback("user-1", post["id"])
    assert len(downloads) == (1 if scenario == "cover" else 2)


def test_tiktok_display_api_duration_never_produces_an_estimate():
    facts = tiktok_feedback._summary_facts(
        {"id": "star", "duration_seconds": 20, "average_watch_time_ms": 14000}, "", []
    )
    assert not instagram_feedback._get(facts, "retention")["qualifies"]
    assert not instagram_feedback._find(facts, "video_watch")
    summary = instagram_feedback.summary_template(facts)
    assert "watch time" not in summary.model_dump_json()


def test_tiktok_list_returns_saved_metrics_before_provider_refresh(monkeypatch, tiktok_environment):
    post = tiktok_environment.track_post("user-1", {"id": "coin", "view_count": 40})
    tiktok_environment.upsert_connection(
        _connection(),
        encrypted_access_token="access",
        encrypted_refresh_token="refresh",
    )
    monkeypatch.setattr(tiktok_api, "_stale_tiktok_posts", lambda items: items)
    monkeypatch.setattr(tiktok_api, "access_token_for", lambda _: "test-token")
    calls = []

    def fetch(_token, ids):
        calls.append(ids)
        return [{"id": "coin", "view_count": 60}]

    monkeypatch.setattr(tiktok_api, "fetch_videos_by_ids", fetch)
    tasks = BackgroundTasks()
    result = tiktok_api.tracked_posts(user=SimpleNamespace(id="user-1"), background_tasks=tasks)
    assert result["items"][0]["views"] == 40
    assert not calls
    asyncio.run(tasks())
    assert calls == [["coin"]]
    assert tiktok_environment.get_tracked_post("user-1", post["id"])["views"] == 60


@pytest.mark.parametrize("age_minutes, expected_rank", [(0, None), (1439, None), (1440, 1), (1441, 1)])
def test_tiktok_tracked_list_views_rank_requires_24_hours_and_six_posts(
    monkeypatch, tiktok_environment, age_minutes, expected_rank
):
    now = datetime(2026, 12, 8, tzinfo=UTC)

    class FixedDateTime(datetime):
        @classmethod
        def now(cls, tz=None):
            return now.astimezone(tz)

    monkeypatch.setattr(tiktok_api, "datetime", FixedDateTime)
    selected = {"id": "selected", "create_time": int((now - timedelta(minutes=age_minutes)).timestamp())}
    tiktok_environment.track_post("user-1", {**selected, "view_count": 100, "like_count": 1})
    mature_time = int((now - timedelta(hours=25)).timestamp())
    for index in range(1, 6):
        tiktok_environment.track_post(
            "user-1", {"id": f"peer-{index}", "create_time": mature_time, "view_count": index, "like_count": 20}
        )
    tiktok_environment.track_post("user-1", {"id": "no-date", "view_count": 1000})
    tiktok_environment.track_post("user-1", {"id": "no-views", "create_time": mature_time})

    result = tiktok_api.tracked_posts(user=SimpleNamespace(id="user-1"))
    ranks = {post["video_id"]: post["rank"] for post in result["items"]}

    assert ranks["selected"] == expected_rank
    assert ranks["no-date"] is None
    assert ranks["no-views"] is None
    assert [ranks[f"peer-{index}"] for index in range(1, 6)] == ([6, 5, 4, 3, 2] if expected_rank else [None] * 5)


def test_tiktok_tracked_list_includes_account_insight(monkeypatch, tiktok_environment):
    user = SimpleNamespace(id="user-1")
    published = int((datetime.now(UTC) - timedelta(days=2)).timestamp())
    for i in range(1, 7):
        tiktok_environment.track_post(
            user.id,
            {
                "id": f"video-{i}",
                "create_time": published,
                "view_count": i * 100,
                "like_count": i,
            },
        )
    locked = tiktok_api.tracked_posts(user=user)
    assert locked["insight_status"] == "consent_required"
    assert locked["next_post_suggestion"] is None
    auth.set_ai_processing_consent(user.id, True)
    pending = tiktok_api.tracked_posts(user=user)
    assert pending["insight_status"] == "pending"
    assert pending["insight"] is None

    insight_texts.build_account_insight(
        user.id,
        "tiktok",
        insight_texts.tiktok_insight_posts(tiktok_environment.tracked_posts(user.id)),
        connection_id=tiktok_environment.get_connection(user.id).id,
        generate=True,
        generator=lambda _: json.dumps(
            {
                "strengths": ["The format gives the topic a visual focus."],
                "weaknesses": ["The other captions leave the topic open."],
                "next_post_plan": ["Keep the same hook and format.", "Test a short question in the caption."],
            }
        ),
    )

    def forbidden(*args, **kwargs):
        pytest.fail("GET must not call AI")

    monkeypatch.setattr(insight_texts, "generate_gemini_content", forbidden)
    ready = tiktok_api.tracked_posts(user=user)
    assert ready["insight_status"] == "ready"
    assert ready["insight"]["best_post"]["headline_metric"] == {"label": "Views", "value": 600}
    assert len(ready["insight"]["weakest_posts"]) == 2
    assert ready["next_post_suggestion"] == "Keep the same hook and format. Test a short question in the caption."
    assert len(ready["items"]) == 6


@pytest.mark.parametrize(
    "metrics, expected",
    [
        ({}, "is the starting point for your next edit"),
        ({"views": 0}, "0 views"),
        ({"likes": 1_000_000}, "1,000,000 likes"),
        ({"engagement_rate": 19.54675}, "19.55% engagement"),
    ],
)
def test_tiktok_summary_fallback_is_sectioned_with_missing_metrics(tiktok_environment, metrics, expected):
    now = datetime.now(UTC)
    selected = {"id": "selected", "published_at": now - timedelta(days=2), "metrics_updated_at": now, **metrics}
    analysis = tiktok_api._tiktok_analysis(selected, [selected, {"id": "peer", **metrics}], user_id="user-1")
    assert not analysis["comparable"]
    assert analysis["comparable_count"] == 1
    assert analysis["usual_ranges"] == []
    evidence = analysis["summary_sections"]["insights"]
    assert 1 <= len(evidence) <= 3
    detail = " ".join(item["observation"] + " " + item["meaning"] for item in evidence)
    assert "can’t assess" not in detail
    assert "watch time" not in detail
    assert "This TikTok video" in analysis["summary_sections"]["verdict"]
    assert expected in analysis["summary_sections"]["verdict"]


def test_callback_encrypts_both_tokens_and_redirects_without_secrets(monkeypatch, tiktok_environment):
    state = tiktok.create_oauth_state("user-1")
    monkeypatch.setattr(
        tiktok_api,
        "exchange_authorization_code",
        lambda code: {
            "access_token": "access-sensitive",
            "refresh_token": "refresh-sensitive",
            "open_id": "open-1",
            "scope": "user.info.basic,video.publish",
            "expires_in": 7200,
            "refresh_expires_in": 3600 * 24 * 180,
        },
    )
    monkeypatch.setattr(
        tiktok_api,
        "fetch_user_info",
        lambda token, *, include_username: {
            "open_id": "open-1",
            "union_id": "union-1",
            "display_name": "Creator",
            "avatar_url": "https://example.test/avatar.jpg",
        },
    )

    response = tiktok_api.connect_callback(code="private-code", state=state)

    assert response.status_code == 302
    assert response.headers["location"] == "https://app.example.test/dashboard?tab=settings&tiktok=connected"
    stored = tiktok_environment.get_connection("user-1")
    encrypted = tiktok_environment.get_encrypted_tokens(stored.id)
    assert tiktok.decrypt_token(encrypted[0]) == "access-sensitive"
    assert tiktok.decrypt_token(encrypted[1]) == "refresh-sensitive"
    assert "sensitive" not in response.headers["location"]


def test_expiring_access_token_is_refreshed_and_rotated(monkeypatch, tiktok_environment):
    connection = _connection(access_token_expires_at=datetime.now(UTC) + timedelta(minutes=2))
    tiktok_environment.upsert_connection(
        connection,
        encrypted_access_token=tiktok.encrypt_token("old-access"),
        encrypted_refresh_token=tiktok.encrypt_token("old-refresh"),
    )
    monkeypatch.setattr(
        tiktok_api,
        "refresh_access_token",
        lambda token: {
            "access_token": "new-access",
            "refresh_token": "new-refresh",
            "expires_in": 7200,
            "refresh_expires_in": 3600 * 24 * 180,
            "scope": "user.info.basic,video.publish",
        },
    )

    assert tiktok_api.access_token_for(connection) == "new-access"
    encrypted = tiktok_environment.get_encrypted_tokens(connection.id)
    assert tiktok.decrypt_token(encrypted[0]) == "new-access"
    assert tiktok.decrypt_token(encrypted[1]) == "new-refresh"


def test_signed_media_url_round_trip_and_expiry(monkeypatch, tiktok_environment):
    token = tiktok.create_media_token("draft-assets/user-1/photo.jpg", "image/jpeg")
    assert tiktok.verify_media_token(token) == ("draft-assets/user-1/photo.jpg", "image/jpeg")
    assert tiktok.create_media_url("draft-assets/user-1/photo.jpg", "image/jpeg").startswith(
        "https://api.example.test/api/tiktok/media/"
    )
    monkeypatch.setattr(tiktok.time, "time", lambda: 9_999_999_999)
    with pytest.raises(tiktok.TikTokServiceError) as expired:
        tiktok.verify_media_token(token)
    assert expired.value.code == "tiktok_media_url_invalid"


def _publish_request(mime_type="image/jpeg", **options):
    platform_options = {
        "TikTok": {
            "privacy_level": "SELF_ONLY",
            "brand_content_toggle": False,
            "brand_organic_toggle": False,
            **options,
        }
    }
    return PublishInput(
        caption="Caption",
        hashtags="#tag",
        mime_type=mime_type,
        object_name="draft-assets/user-1/media.jpg" if mime_type.startswith("image/") else None,
        encoded_media=None if mime_type.startswith("image/") else "dmlkZW8=",
        duration_seconds=10 if mime_type.startswith("video/") else None,
        platform_options=platform_options,
    )


def test_tiktok_adapter_publishes_photo_as_async_job():
    calls = []
    adapter = TikTokPublishingAdapter(
        account_loader=lambda user_id: SimpleNamespace(status="connected", scopes=["video.publish"]),
        token_loader=lambda account: "access-token",
        creator_info_loader=lambda token: {
            "privacy_level_options": ["SELF_ONLY"],
            "comment_disabled": False,
        },
        media_url_factory=lambda name, mime: f"https://api.example.test/media/{name}",
        photo_publisher=lambda token, **kwargs: calls.append((token, kwargs)) or "photo-publish-1",
        video_publisher=lambda *args, **kwargs: "unused",
        status_loader=lambda token, publish_id: {"status": "PROCESSING_DOWNLOAD"},
    )

    result = adapter.publish("user-1", _publish_request())

    assert result.status == "publishing"
    assert result.provider_post_id == "photo-publish-1"
    assert calls[0][1]["post_info"]["privacy_level"] == "SELF_ONLY"
    assert calls[0][1]["description"] == "Caption\n\n#tag"


def test_tiktok_adapter_publishes_video_by_file_upload_and_maps_status():
    calls = []
    statuses = iter([{"status": "PROCESSING_UPLOAD"}, {"status": "PUBLISH_COMPLETE"}])
    adapter = TikTokPublishingAdapter(
        account_loader=lambda user_id: SimpleNamespace(status="connected", scopes=["video.publish"]),
        token_loader=lambda account: "access-token",
        creator_info_loader=lambda token: {
            "privacy_level_options": ["SELF_ONLY"],
            "max_video_post_duration_sec": 60,
            "comment_disabled": False,
            "duet_disabled": False,
            "stitch_disabled": False,
        },
        media_url_factory=lambda name, mime: "unused",
        photo_publisher=lambda *args, **kwargs: "unused",
        video_publisher=lambda token, **kwargs: calls.append((token, kwargs)) or "video-publish-1",
        status_loader=lambda token, publish_id: next(statuses),
    )

    result = adapter.publish("user-1", _publish_request("video/mp4"))

    assert result.status == "publishing"
    assert calls[0][1]["media_bytes"] == b"video"
    assert adapter.status("user-1", "video-publish-1") == "publishing"
    assert adapter.status("user-1", "video-publish-1") == "published"


def test_tiktok_adapter_requires_explicit_privacy():
    adapter = TikTokPublishingAdapter(
        account_loader=lambda user_id: SimpleNamespace(status="connected", scopes=["video.publish"]),
        token_loader=lambda account: "access-token",
        creator_info_loader=lambda token: {},
        media_url_factory=lambda name, mime: "unused",
        photo_publisher=lambda *args, **kwargs: "unused",
        video_publisher=lambda *args, **kwargs: "unused",
        status_loader=lambda token, publish_id: {},
    )
    request = PublishInput(
        caption="Caption",
        hashtags="",
        mime_type="image/jpeg",
        object_name="draft-assets/user-1/photo.jpg",
    )

    result = adapter.validate(request)

    assert result.code == "tiktok_privacy_required"
