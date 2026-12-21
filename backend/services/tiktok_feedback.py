"""Build and cache feedback for saved TikTok Display API metrics."""

import logging
from datetime import UTC, datetime, timedelta
from threading import Lock

from backend.auth import get_account_context, has_ai_processing_consent
from backend.services import post_diagnosis
from backend.services.account_insights import POST_MATURITY_AGE
from backend.services.feedback import _aware, _fact, _hash
from backend.services.instagram_feedback import (
    MEDIA_ANALYSIS_PROMPT_VERSION,
    METRICS,
    ComparisonFeedbackStatus,
    InstagramComparisonFeedback,
    InstagramComparisonSections,
    InstagramSummarySections,
    _cached_media_fact,
    _comparison_rows,
    _generate_sections,
    _percentage,
    _unavailable_media_fact,
    analyze_cached_media,
    cached_tiktok_comparison,
    cached_tiktok_summary,
    comparison_verdict,
    diagnostic_facts,
    post_context_facts,
    summary_template,
)
from backend.services.media_inputs import load_tiktok_cover, tiktok_cover_path
from backend.services.post_summary import summary_signals
from backend.storage.content_repository import get_content_repository
from backend.storage.tiktok_repository import get_tiktok_repository

COMMENT_MESSAGE = "TikTok Display API provides the public comment count, but not comment text."
LOGGER = logging.getLogger("postbridge.feedback")
_FEEDBACK_LOCK = Lock()
_FEEDBACK_RUNNING: set[tuple[str, str]] = set()


_TIKTOK_ANALYSIS_METRICS = ("views", "likes", "engagement_rate", "shares", "comments")


def tiktok_summary_gate(post: dict, now: datetime) -> tuple[bool, datetime | None]:
    published = post.get("published_at")
    if published is None:
        return False, None
    available_at = _aware(published).astimezone(UTC) + POST_MATURITY_AGE
    captured = post.get("metrics_updated_at")
    return now >= available_at and captured is not None and _aware(captured) >= available_at, available_at


def tiktok_usual_ranges(selected: dict, peers: list[dict]) -> list[dict]:
    ranges = []
    for metric in _TIKTOK_ANALYSIS_METRICS:
        value = selected.get(metric)
        peer_values = [float(item[metric]) for item in peers if item.get(metric) is not None]
        if value is None or len(peer_values) < 2:
            continue
        low, high = min(peer_values), max(peer_values)
        numeric = float(value)
        status = "above" if numeric > high else "below" if numeric < low else "inside"
        all_values = [numeric, *peer_values]
        ranked = sorted(all_values, reverse=True)
        total_min, total_max = min(all_values), max(all_values)
        marker = 50.0 if total_min == total_max else (numeric - total_min) / (total_max - total_min) * 100
        band_start = 50.0 if total_min == total_max else (low - total_min) / (total_max - total_min) * 100
        band_end = 50.0 if total_min == total_max else (high - total_min) / (total_max - total_min) * 100
        ranges.append(
            {
                "metric": metric,
                "value": numeric,
                "usual_min": low,
                "usual_max": high,
                "status": status,
                "rank": ranked.index(numeric) + 1,
                "group_size": len(all_values),
                "band_start": max(0.0, min(100.0, band_start)),
                "band_end": max(0.0, min(100.0, band_end)),
                "marker": max(0.0, min(100.0, marker)),
            }
        )
    return ranges


def _comments_fact(count: int | None) -> dict:
    return _fact(
        "comments",
        "comments",
        {"available": False, "count": count, "availability_message": COMMENT_MESSAGE},
        "",
        count is not None,
    )


def _history_facts(post: dict, items: list[dict]) -> list[dict]:
    peers = [item for item in items if item.get("id") != post.get("id")]
    settled = datetime.now(UTC) - timedelta(days=post_diagnosis.PATTERN_MIN_AGE_DAYS)
    pattern_history = [
        (item.get("caption") or "", item)
        for item in peers
        if isinstance(item.get("published_at"), datetime) and _aware(item["published_at"]) <= settled
    ]
    return post_diagnosis.history_facts(
        post, peers, caption=post.get("caption") or "", pattern_history=pattern_history, tiktok=True
    )


def _cover_hash(url: str | None) -> str:
    return _hash((MEDIA_ANALYSIS_PROMPT_VERSION, tiktok_cover_path(url)))


def _summary_facts(post: dict, context: str, items: list[dict], media: dict | None = None) -> list[dict]:
    metrics = {name: post.get(name) for name in METRICS}
    published, captured = post.get("published_at"), post.get("metrics_updated_at")
    age_hours = (
        round(max(0, (_aware(captured) - _aware(published)).total_seconds()) / 3600, 1)
        if isinstance(published, datetime) and isinstance(captured, datetime)
        else None
    )
    ratios = {
        f"{metric}_per_view_pct": _percentage(metrics[metric], metrics["views"])
        for metric in ("likes", "comments", "shares")
    }
    context_facts = post_context_facts(post.get("caption") or "", context)
    media = media or _unavailable_media_fact("cover_pending")
    now = datetime.now(UTC)
    focus = summary_signals(
        "tiktok",
        "VIDEO",
        post,
        (
            (item.get("caption") or "", item)
            for item in items
            if item["id"] != post["id"] and tiktok_summary_gate(item, now)[0]
        ),
        context_facts,
        media,
        comparison_basis="lifetime",
    )
    return [
        _fact("post_metrics", "post_metrics", {**metrics, "age_hours": age_hours, "platform": "tiktok"}, "", True),
        *_history_facts(post, items),
        _fact("metric_ratios", "metric_ratios", ratios, "", any(value is not None for value in ratios.values())),
        *diagnostic_facts(metrics, tiktok=True, duration_seconds=post.get("duration_seconds")),
        *context_facts,
        media,
        _comments_fact(metrics["comments"]),
        focus,
    ]


def _saved_summary(
    user_id: str, post: dict, items: list[dict], context: str, consented: bool
) -> tuple[InstagramSummarySections, bool]:
    media = _unavailable_media_fact("no_consent")
    if consented:
        entry = get_content_repository().get_text_cache(user_id, f"tiktok_media_analysis:{post['id']}")
        media = _cached_media_fact(entry, _cover_hash(post.get("thumbnail_url")))
    facts = _summary_facts(post, context, items, media)
    if consented and (cached := cached_tiktok_summary(user_id, post["id"], facts)):
        return cached, False
    return summary_template(facts), consented


def _comparison_facts(post: dict, ranges: list[dict], summary: InstagramSummarySections, context: str) -> list[dict]:
    chart = _comparison_rows({"comparison_basis": "lifetime", "usual_ranges": ranges})
    return [
        _fact("comparison_rows", "comparison_rows", chart, "", True),
        _fact("verdict", "verdict", {}, comparison_verdict(chart["rows"]), True),
        _fact("summary_sections", "summary_sections", {"context": summary.model_dump()}, "", False),
        _comments_fact(post.get("comments")),
        *(fact for fact in post_context_facts(post.get("caption") or "", context) if fact["id"] == "hashtags"),
    ]


def tiktok_report_feedback(user_id: str, post: dict, items: list[dict], ranges: list[dict]) -> dict:
    consented = has_ai_processing_consent(user_id)
    context = get_account_context(user_id)
    summary, pending = _saved_summary(user_id, post, items, context, consented)
    comparison: InstagramComparisonFeedback | None = None
    comparison_status: ComparisonFeedbackStatus = "none"
    if ranges:
        facts = _comparison_facts(post, ranges, summary, context)
        comparison = cached_tiktok_comparison(user_id, post["id"], facts, consented)
        comparison_status = "ready" if comparison else "none" if pending else "pending"
    return {
        "summary": "\n\n".join(
            [
                summary.verdict,
                " ".join(f"{item.observation} {item.meaning}" for item in summary.insights),
                summary.next_test,
            ]
        ),
        "summary_sections": summary.model_dump(),
        "summary_status": "pending" if pending else "ready",
        "comparison_feedback": comparison.model_dump() if comparison else None,
        "comparison_feedback_status": comparison_status,
    }


def _refresh_cover(user_id: str, post: dict, connection_id: str) -> dict:
    from fastapi import HTTPException

    from backend import tiktok_api
    from backend.services.tiktok import TikTokServiceError
    from backend.storage.tiktok_repository import TikTokRepositoryError

    try:
        connection = tiktok_api.active_connection(user_id)
        if connection.id != connection_id:
            return post
        videos = tiktok_api.fetch_videos_by_ids(tiktok_api.access_token_for(connection), [post["video_id"]])
        video = next((item for item in videos if str(item.get("id")) == post["video_id"]), None)
        if video and video.get("cover_image_url"):
            return (
                get_tiktok_repository().refresh_tracked_post(user_id, post["id"], video, connection_id=connection.id)
                or post
            )
    except (HTTPException, TikTokServiceError, TikTokRepositoryError):
        pass
    return post


def refresh_tiktok_feedback(user_id: str, tracked_id: str, *, retry_template_fallback: bool = False) -> None:
    key = (user_id, tracked_id)
    with _FEEDBACK_LOCK:
        if key in _FEEDBACK_RUNNING:
            return
        _FEEDBACK_RUNNING.add(key)
    try:
        repository = get_tiktok_repository()
        connection = repository.get_connection(user_id)
        if connection is None or connection.status != "connected":
            return
        items = repository.tracked_posts(user_id, connection_id=connection.id)
        post = next((item for item in items if item["id"] == tracked_id), None)
        if post is None or not tiktok_summary_gate(post, datetime.now(UTC))[0]:
            return

        consented = has_ai_processing_consent(user_id)

        def load_cover():
            nonlocal post
            url = post.get("thumbnail_url")
            source = load_tiktok_cover(url)
            if source.reason and url and has_ai_processing_consent(user_id):
                refreshed = _refresh_cover(user_id, post, connection.id)
                refreshed_url = refreshed.get("thumbnail_url")
                if refreshed_url != url:
                    source = load_tiktok_cover(refreshed_url)
                post = refreshed
                url = refreshed_url
            return source, _cover_hash(url)

        context = get_account_context(user_id)
        if consented:
            media = analyze_cached_media(
                user_id,
                tracked_id,
                _cover_hash(post.get("thumbnail_url")),
                load_cover,
                consented=True,
                tiktok=True,
            )
            if media is None:
                return
            summary = _generate_sections(
                user_id,
                tracked_id,
                _summary_facts(post, context, items, media),
                InstagramSummarySections,
                consented=True,
                retry_template_fallback=retry_template_fallback,
                tiktok=True,
            )
        else:
            summary, _ = _saved_summary(user_id, post, items, context, consented)
        ranges = tiktok_usual_ranges(post, [item for item in items if item["id"] != tracked_id])
        if summary is not None and ranges:
            _generate_sections(
                user_id,
                tracked_id,
                _comparison_facts(post, ranges, summary, context),
                InstagramComparisonSections,
                consented=consented,
                retry_template_fallback=retry_template_fallback,
                tiktok=True,
            )
    except Exception as exc:
        LOGGER.warning("tiktok_feedback_failed tracked_post_id=%s error_type=%s", tracked_id, type(exc).__name__)
    finally:
        with _FEEDBACK_LOCK:
            _FEEDBACK_RUNNING.discard(key)
