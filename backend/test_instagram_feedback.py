import io
import json
import logging
import struct
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

import httpx
import pytest

from backend.services import gemini, media_inputs
from backend.services import instagram_feedback as report
from backend.services.account_context import AccountContextFields, serialize_account_context
from backend.services.account_insights import build_post_analysis
from backend.storage.models import InstagramInsightSnapshot, InstagramMedia

NOW = datetime.now(UTC)


def _item(identifier="selected", *, published=None, captured=NOW, milestone=None, **metrics):
    published = published or NOW - timedelta(days=18)
    snapshot = InstagramInsightSnapshot(
        id=f"snapshot-{identifier}",
        media_id=identifier,
        captured_at=captured,
        milestone_hours=milestone,
        **(
            {
                "views": 1200,
                "reach": 1000,
                "likes": 100,
                "saves": 4,
                "shares": 3,
                "comments": 2,
                "engagement_rate": 10.9,
                "average_watch_time_ms": 3500,
            }
            | metrics
        ),
    )
    media = InstagramMedia(
        id=identifier,
        account_id="account",
        instagram_media_id=identifier,
        media_type="VIDEO",
        published_at=published,
        last_synced_at=NOW,
        caption="A caption #FurSuitFriday #中文 #FURSUITFRIDAY",
        media_url="https://scontent.cdninstagram.com/private-reel.mp4",
    )
    return {
        "media": media,
        "tracking": SimpleNamespace(id=identifier, started_at=NOW),
        "snapshots": [snapshot],
        "latest": snapshot,
    }


def _comments(consented=False, items=None):
    return report.comments_fact(
        2,
        items or [],
        enabled=True,
        permitted=True,
        consented=consented,
        sync_error=None,
    )


@pytest.mark.parametrize(
    ("age_minutes", "capture_age_minutes", "milestone", "eligible"),
    [
        (1439, 1439, None, False),
        (1440, 1439, None, False),
        (1440, 1440, 24, True),
        (3000, 3000, None, True),
        (1560, 1560, None, True),
    ],
)
def test_summary_gate_uses_publication_and_snapshot_age(
    monkeypatch, age_minutes, capture_age_minutes, milestone, eligible
):
    monkeypatch.setattr(report, "get_account_context", lambda _: "")
    published = NOW - timedelta(minutes=age_minutes)
    selected = _item(
        published=published, captured=published + timedelta(minutes=capture_age_minutes), milestone=milestone
    )
    assert report.summary_gate(selected, NOW) == (eligible, published + timedelta(hours=24))
    analysis = build_post_analysis(selected, [selected], summary=None, audience_comments={}, now=NOW)
    response = report.report_feedback(
        SimpleNamespace(get_text_cache=lambda *_: None), "user", "selected", selected, analysis, False, NOW
    )
    assert response["summary_available_at"] == (published + timedelta(hours=24)).isoformat()
    assert response["summary_status"] == ("ready" if eligible else "waiting_24h")


def test_fact_extraction_normalizes_tags_and_uses_unrelated_creator_context():
    selected = _item(milestone=24)
    context = serialize_account_context(
        AccountContextFields(
            account_theme="Astronomy",
            about_this_account="Orbits and planets",
            target_audience="Space fans",
            preferred_hashtags=("#中文", "#COSMOS", "#cosmos"),
            tone_keys=("friendly",),
        )
    )
    facts = {fact["id"]: fact for fact in report.build_summary_facts(selected, context, _comments())}
    assert set(facts) == {
        "post_metrics",
        "metric_ratios",
        "milestones",
        "growth_stage",
        "accumulation_pace",
        "post_caption",
        "hashtags",
        "creator_context",
        "comments",
    }
    assert facts["hashtags"]["evidence"] == {
        "used": ["fursuitfriday", "中文"],
        "used_count": 2,
        "preferred": ["中文", "cosmos"],
        "used_preferred": ["中文"],
        "missing_preferred": ["cosmos"],
        "extra": ["fursuitfriday"],
    }
    assert facts["creator_context"]["evidence"]["untrusted_fields"]["account_theme"] == "Astronomy"
    assert facts["post_metrics"]["evidence"]["average_watch_time_ms"] == 3500
    assert facts["metric_ratios"]["evidence"]["likes_per_reach"] == 10.0
    assert facts["metric_ratios"]["evidence"]["views_per_reach"] == 120.0
    assert facts["metric_ratios"]["evidence"]["saves_per_like"] == 4.0
    assert facts["milestones"]["evidence"]["checkpoints"][0]["likes"] == 100
    assert report.hashtag_evidence("#नमस्ते #नमस्ते #Straße #STRASSE", ())["used"] == ["नमस्ते", "strasse"]
    assert report.hashtag_evidence("#test", ())["preferred"] == []


def test_comments_evidence_requires_consent_and_uses_top_twenty_by_likes():
    items = [
        SimpleNamespace(
            id=str(index),
            like_count=index,
            text=f"Comment {index} " + "x" * 340,
            timestamp=NOW,
            is_owner_reply=index == 24,
        )
        for index in range(25)
    ]
    assert _comments(items=items)["evidence"]["untrusted_items"] == []
    allowed = _comments(consented=True, items=items)["evidence"]
    assert allowed["available"]
    assert [item["like_count"] for item in allowed["untrusted_items"]] == list(range(23, 3, -1))
    assert all(len(item["text"]) == 300 for item in allowed["untrusted_items"])


def _mp4(seconds, version):
    def box(kind, content):
        return struct.pack(">I4s", 8 + len(content), kind) + content

    header = (
        struct.pack(">III", 0, 0, 0) + struct.pack(">II", 1000, seconds * 1000)
        if version == 0
        else bytes([1]) + bytes(19) + struct.pack(">IQ", 1000, seconds * 1000)
    )
    return box(b"ftyp", b"isom") + box(b"moov", box(b"mvhd", header))


class _Download(io.BytesIO):
    def __init__(self, data, **headers):
        super().__init__(data)
        self.headers = {"Content-Type": "video/mp4", **headers}


@pytest.mark.parametrize("version", [0, 1])
def test_long_video_is_bounded_by_offsets_or_unavailable(monkeypatch, caplog, version):
    video = _mp4(97, version)
    assert media_inputs.mp4_duration_seconds(video) == 97
    monkeypatch.setattr(media_inputs, "urlopen", lambda *_args, **_kwargs: _Download(video))
    monkeypatch.setattr(media_inputs.LOGGER, "disabled", False)
    media = _item()["media"]
    clipped = media_inputs.load_instagram_media_input(media, "selected", supports_clipping=True, consented=True)
    assert clipped.end_offset_seconds == 60
    assert clipped.data == video
    with caplog.at_level(logging.INFO):
        unavailable = media_inputs.load_instagram_media_input(
            media, "selected", supports_clipping=False, consented=True
        )
    assert report._media_fact(media, unavailable)["evidence"]["reason"] == "too_long"
    assert "tracked_post_id=selected reason=too_long" in caplog.text
    assert "private-reel" not in caplog.text


@pytest.mark.parametrize(("condition", "reason"), [("large", "too_large"), ("failed", "download_failed")])
def test_media_download_failure_becomes_unavailable_fact(monkeypatch, caplog, condition, reason):
    monkeypatch.setenv("POSTBRIDGE_FEEDBACK_MEDIA_BYTES", "100")
    monkeypatch.setattr(media_inputs.LOGGER, "disabled", False)

    def download(*_args, **_kwargs):
        if condition == "failed":
            raise OSError("private-reel URL")
        return _Download(b"data", **{"Content-Length": "101"})

    monkeypatch.setattr(media_inputs, "urlopen", download)
    media = _item()["media"]
    with caplog.at_level(logging.INFO):
        result = media_inputs.load_instagram_media_input(media, "selected", supports_clipping=True, consented=True)
    assert report._media_fact(media, result)["evidence"]["reason"] == reason
    assert f"tracked_post_id=selected reason={reason}" in caplog.text
    assert "private-reel" not in caplog.text


@pytest.mark.parametrize("fail_generation", [False, True])
def test_gemini_uploads_large_video_with_offsets_and_cleans_up(monkeypatch, fail_generation):
    monkeypatch.setattr(gemini, "INLINE_REQUEST_LIMIT_BYTES", 1024)
    events = []

    def upload(*, file, config):
        assert file.read() == b"video"
        assert config.mime_type == "video/mp4"
        return SimpleNamespace(name="files/video", state="PROCESSING")

    def generate(**request):
        part, prompt = request["contents"]
        assert prompt == "Summarize"
        assert part.file_data.file_uri.endswith("/files/video")
        assert part.video_metadata.start_offset == "0s"
        assert part.video_metadata.end_offset == "60s"
        events.append("generate")
        if fail_generation:
            raise RuntimeError("provider error")
        return SimpleNamespace(text="Result")

    files = SimpleNamespace(
        upload=upload,
        get=lambda **_: SimpleNamespace(
            state="ACTIVE", uri="https://generativelanguage.googleapis.com/v1beta/files/video", mime_type="video/mp4"
        ),
        delete=lambda *, name: events.append(name),
    )
    client = SimpleNamespace(files=files, models=SimpleNamespace(generate_content=generate))
    monkeypatch.setattr(gemini.time, "sleep", lambda _: None)
    params = {
        "api_key": "test-key",
        "model_name": "gemini-2.5-flash",
        "client_factory": lambda *_: client,
        "image_bytes": b"video",
        "image_mime_type": "video/mp4",
        "use_files_for_large_media": True,
        "video_end_offset_seconds": 60,
    }
    if fail_generation:
        with pytest.raises(gemini.GeminiUpstreamError):
            gemini.generate_gemini_content("Summarize", **params)
    else:
        assert gemini.generate_gemini_content("Summarize", **params) == "Result"
    assert events == ["generate", "files/video"]


def test_gemini_sdk_serializes_inline_clip_and_summary_schema():
    from google import genai
    from google.genai import types

    def respond(request):
        body = json.loads(request.content)
        media = body["contents"][0]["parts"][0]
        assert media["inlineData"]["mimeType"] == "video/mp4"
        offsets = media["videoMetadata"]
        assert offsets.get("startOffset", offsets.get("start_offset")) == "0s"
        assert offsets.get("endOffset", offsets.get("end_offset")) == "60s"
        performance = body["generationConfig"]["responseSchema"]["properties"]["performance"]
        assert performance.get("minItems", performance.get("min_items")) == 2
        return httpx.Response(200, json={"candidates": [{"content": {"parts": [{"text": "Result"}]}}]})

    http_options = types.HttpOptions(client_args={"transport": httpx.MockTransport(respond)})
    assert gemini.supports_video_clipping("gemini-3-flash-preview")
    assert not gemini.supports_video_clipping("gemini-3-pro-image-preview")
    with genai.Client(api_key="test-key", http_options=http_options) as client:
        assert (
            gemini.generate_gemini_content(
                "Summarize",
                api_key="test-key",
                model_name="gemini-3-flash-preview",
                client_factory=lambda *_: client,
                image_bytes=b"video",
                image_mime_type="video/mp4",
                video_end_offset_seconds=60,
                use_files_for_large_media=True,
                response_mime_type="application/json",
                response_schema=report.InstagramSummarySections.model_json_schema(),
            )
            == "Result"
        )


@pytest.fixture
def cache(monkeypatch):
    entries = {}
    repo = SimpleNamespace(
        persistent=False,
        get_text_cache=lambda user, key: entries.get((user, key)),
        upsert_text_cache=lambda entry: entries.update({(entry.user_id, entry.cache_key): entry}),
    )
    monkeypatch.setattr(report, "get_content_repository", lambda: repo)
    monkeypatch.setattr(report.feedback, "get_content_repository", lambda: repo)
    return entries, repo


@pytest.mark.parametrize(
    ("age_hours", "snapshot_age_hours", "milestone", "generates"),
    [(23.5, 23.5, None, False), (24, 24, 24, True), (72, 72, None, True), (30, 30, None, True)],
)
def test_write_side_gate_generates_after_milestone_picker_or_manual_capture(
    cache, monkeypatch, age_hours, snapshot_age_hours, milestone, generates
):
    entries, _ = cache
    published = NOW - timedelta(hours=age_hours)
    selected = _item(published=published, captured=published + timedelta(hours=snapshot_age_hours), milestone=milestone)
    account = SimpleNamespace(instagram_user_id="ig", scopes=[], session_sync_error=None)
    monkeypatch.setattr(report, "get_instagram_repository", lambda: SimpleNamespace(get_connection=lambda _: account))
    monkeypatch.setattr(report, "load_tracked_items", lambda *_, **__: ([selected], {}))
    monkeypatch.setattr(report, "instagram_comment_ingestion_enabled", lambda *_: False)
    monkeypatch.setattr(report, "has_ai_processing_consent", lambda _: False)
    monkeypatch.setattr(report, "get_account_context", lambda _: "")

    report.feedback.refresh_summary_for_user("user", "selected")
    assert (("user", "summary:selected") in entries) is generates


@pytest.mark.parametrize(
    ("statuses", "verdict"),
    [
        (["above", "inside"], "above_usual"),
        (["below", "inside"], "below_usual"),
        (["above", "below"], "mixed"),
        (["inside"], "within_usual"),
    ],
)
def test_verdict_is_determined_by_chart_rows(statuses, verdict):
    assert report.comparison_verdict([{"status": status} for status in statuses]) == verdict


def test_refresh_writes_deterministic_sections_only_when_eligible(cache, monkeypatch):
    entries, repository = cache
    selected = _item(views=1800, saves=0)
    waiting = _item("waiting", published=NOW - timedelta(hours=23, minutes=59))
    peers = [_item(f"peer-{index}", views=900 + 100 * index) for index in range(6)]
    items = [waiting, selected, *peers[:5]]
    account = SimpleNamespace(
        instagram_user_id="ig", scopes=["instagram_business_manage_comments"], session_sync_error=None
    )
    monkeypatch.setattr(report, "get_instagram_repository", lambda: SimpleNamespace(get_connection=lambda _: account))
    monkeypatch.setattr(report, "load_tracked_items", lambda *_, **__: (items, {}))
    monkeypatch.setattr(report, "instagram_comment_ingestion_enabled", lambda *_: True)
    monkeypatch.setattr(report, "has_ai_processing_consent", lambda _: False)
    monkeypatch.setattr(report, "get_account_context", lambda _: "")
    monkeypatch.setattr(
        report, "generate_gemini_content", lambda *_, **__: pytest.fail("Gemini called without consent")
    )
    monkeypatch.setattr(media_inputs, "urlopen", lambda *_, **__: pytest.fail("Media downloaded without consent"))

    report.refresh_instagram_feedback("user", "selected")
    assert ("user", "summary:waiting") not in entries
    assert ("user", "comparison_feedback:selected") not in entries
    summary = entries["user", "summary:selected"]
    assert summary.provider == "template"
    sections = report.InstagramSummarySections.model_validate_json(summary.text)
    assert sections.content == "Video content analysis requires AI data-use consent."
    assert "No preferred hashtags are set." in sections.caption_hashtags
    assert all(item.statement != sections.headline for item in sections.performance)
    assert report._get(summary.facts_json, "media_content")["evidence"]["reason"] == "no_consent"

    items.append(peers[-1])
    analysis = build_post_analysis(selected, items, summary=None, audience_comments={}, now=NOW)
    response = report.report_feedback(repository, "user", "selected", selected, analysis, False, NOW)
    assert response["comparison_feedback_status"] == "pending"
    report.refresh_instagram_feedback("user", "selected")
    assert entries["user", "summary:selected"] is summary
    result = report.report_feedback(repository, "user", "selected", selected, analysis, False, NOW)
    assert result["comparison_feedback_status"] == "ready"
    assert result["comparison_feedback"]["verdict"] == "mixed"
    assert result["comparison_feedback"]["strengths"] and result["comparison_feedback"]["weaknesses"]
    comparison = entries["user", "comparison_feedback:selected"]
    peer_differences = report._get(comparison.facts_json, "peer_differences")["evidence"]["metrics"]
    assert peer_differences[0] == {"metric": "views", "peer_median": 1150, "difference_pct": 56.5}
    assert report._get(comparison.facts_json, "interaction_likes")["qualifies"]

    new_snapshot = selected["latest"].model_copy(
        update={"id": "manual-refresh", "captured_at": NOW + timedelta(seconds=1)}
    )
    selected["snapshots"].append(new_snapshot)
    result = report.report_feedback(repository, "user", "selected", selected, analysis, False, NOW)
    assert result["summary_status"] == "ready"
    assert result["summary_sections"]["performance"]
    assert result["comparison_feedback"] is None
    report.refresh_instagram_feedback("user", "selected")
    assert entries["user", "summary:selected"].input_hash != summary.input_hash


def test_comparison_validator_rejects_unavailable_numbers_and_unqualified_citations():
    selected = _item()
    items = [selected, *[_item(f"peer-{index}") for index in range(6)]]
    analysis = build_post_analysis(selected, items, summary=None, audience_comments={}, now=NOW)
    summary_facts = report.build_summary_facts(selected, "", _comments())
    summary = report.summary_template(summary_facts, consented=False, is_video=True)
    summary.headline = "The post had 99999 views."
    facts = report.build_comparison_facts(selected, items, analysis, summary, summary_facts, "", NOW)
    payload = report.comparison_template(facts).model_dump()
    assert report.validate_sections(payload, report.InstagramComparisonSections, facts)
    assert not report.validate_sections(
        payload | {"overview": summary.headline}, report.InstagramComparisonSections, facts
    )
    assert not report.validate_sections(
        payload | {"improvements": [{"fact_id": "audience_description", "statement": "Show the result first."}]},
        report.InstagramComparisonSections,
        facts,
    )
    assert not report.validate_sections(
        payload | {"improvements": [{"fact_id": "comparison_rows", "statement": "Add the #中文 hashtag."}]},
        report.InstagramComparisonSections,
        facts,
    )


def test_summary_retries_invalid_gemini_payload_and_uses_template(cache, monkeypatch):
    entries, _ = cache
    selected = _item()
    facts = report.build_summary_facts(selected, "", _comments(consented=True))
    monkeypatch.setattr(report, "has_ai_processing_consent", lambda _: True)
    monkeypatch.setattr(
        report, "load_instagram_media_input", lambda *_, **__: media_inputs.InstagramMediaInput(reason="too_large")
    )
    monkeypatch.setenv("GEMINI_MODEL", "gemini-2.5-flash")
    calls = []

    def generate(prompt, **request):
        sent = json.loads(prompt.removeprefix("FACTS_JSON="))
        assert report._get(sent, "media_content")["evidence"]["reason"] == "too_large"
        assert request["image_bytes"] is None
        assert request["response_schema"]["properties"]["performance"]["minItems"] == 2
        calls.append(prompt)
        return json.dumps({"headline": "999999 views"})

    monkeypatch.setattr(report, "generate_gemini_content", generate)
    result = report._generate_sections(
        "user",
        "selected",
        facts,
        report.InstagramSummarySections,
        consented=True,
        retry_template_fallback=False,
        summary_media=selected["media"],
        snapshot_identity=(selected["latest"].id,),
    )
    assert len(calls) == 2
    assert result.content == "Video content could not be analyzed this time."
    assert entries["user", "summary:selected"].provider == "template"


def test_summary_keeps_unavailable_media_content_grounded_in_the_availability_fact():
    selected = _item()
    facts = report.build_summary_facts(selected, "", _comments())
    facts.append(report._media_fact(selected["media"], media_inputs.InstagramMediaInput(reason="too_long")))
    payload = report.summary_template(facts, consented=True, is_video=True).model_dump()
    payload["content"] = "Could not read the video content."
    assert report.validate_sections(payload, report.InstagramSummarySections, facts)
    payload["content"] += " The tutorial shows a presenter demonstrating the technique."
    assert not report.validate_sections(payload, report.InstagramSummarySections, facts)


def test_audit_failure_does_not_prevent_summary_cache_from_becoming_ready(cache, monkeypatch):
    entries, repository = cache
    selected = _item(views=1956, reach=1575, engagement_rate=8.3)
    selected["media"].caption = "A tutorial #Boost #2026"
    facts = report.build_summary_facts(selected, "", _comments(consented=True))
    monkeypatch.setattr(report, "has_ai_processing_consent", lambda _: True)
    monkeypatch.setattr(report, "get_account_context", lambda _: "")
    monkeypatch.setattr(
        report,
        "load_instagram_media_input",
        lambda *_, **__: media_inputs.InstagramMediaInput(reason="download_failed"),
    )

    def provider_error(*_args, **_kwargs):
        raise report.GeminiUpstreamError("Provider unavailable")

    def audit_error(*_args, **_kwargs):
        raise RuntimeError("Audit unavailable")

    monkeypatch.setattr(report, "generate_gemini_content", provider_error)
    monkeypatch.setattr(report.feedback, "_log", audit_error)
    analysis = build_post_analysis(selected, [selected], summary=None, audience_comments={}, now=NOW)
    pending = report.report_feedback(repository, "user", "selected", selected, analysis, True, NOW)
    assert pending["summary_status"] == "pending"
    assert "1956 views" in pending["summary_sections"]["headline"]

    report._generate_sections(
        "user",
        "selected",
        facts,
        report.InstagramSummarySections,
        consented=True,
        retry_template_fallback=False,
        summary_media=selected["media"],
        snapshot_identity=(selected["latest"].id,),
    )

    result = report.report_feedback(repository, "user", "selected", selected, analysis, True, NOW)
    assert entries["user", "summary:selected"].provider == "template"
    assert result["summary_status"] == "ready"
    assert "#boost" in result["summary_sections"]["caption_hashtags"]
