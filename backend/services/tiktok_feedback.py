"""Summarize saved TikTok Display API metrics independently of chart comparisons."""

import logging
from datetime import UTC, datetime, timedelta
from threading import Lock

from backend.auth import get_account_context, has_ai_processing_consent
from backend.services import post_diagnosis
from backend.services.feedback import _aware, _fact, _hash
from backend.services.instagram_feedback import (
    MEDIA_ANALYSIS_PROMPT_VERSION,
    METRICS,
    InstagramSummarySections,
    _cached_media_fact,
    _generate_sections,
    _percentage,
    _unavailable_media_fact,
    analyze_cached_media,
    cached_tiktok_summary,
    diagnostic_facts,
    post_context_facts,
    summary_template,
)
from backend.services.media_inputs import load_tiktok_cover, tiktok_cover_path
from backend.storage.content_repository import get_content_repository
from backend.storage.tiktok_repository import get_tiktok_repository

COMMENT_MESSAGE = "TikTok Display API provides the public comment count, but not comment text."
LOGGER = logging.getLogger("postbridge.feedback")
_SUMMARY_LOCK = Lock()
_SUMMARIES_RUNNING: set[tuple[str, str]] = set()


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
    return [
        _fact("post_metrics", "post_metrics", {**metrics, "age_hours": age_hours, "platform": "tiktok"}, "", True),
        *_history_facts(post, items),
        _fact("metric_ratios", "metric_ratios", ratios, "", any(value is not None for value in ratios.values())),
        *diagnostic_facts(metrics, tiktok=True, duration_seconds=post.get("duration_seconds")),
        *post_context_facts(post.get("caption") or "", context),
        media or _unavailable_media_fact("cover_pending"),
        _fact(
            "comments",
            "comments",
            {"available": False, "count": metrics["comments"], "availability_message": COMMENT_MESSAGE},
            "",
            metrics["comments"] is not None,
        ),
    ]


def tiktok_summary(user_id: str, post: dict, items: list[dict]) -> tuple[InstagramSummarySections, bool]:
    consented = has_ai_processing_consent(user_id)
    media = _unavailable_media_fact("no_consent")
    if consented:
        entry = get_content_repository().get_text_cache(user_id, f"tiktok_media_analysis:{post['id']}")
        media = _cached_media_fact(entry, _cover_hash(post.get("thumbnail_url")))
    facts = _summary_facts(post, get_account_context(user_id), items, media)
    if consented and (cached := cached_tiktok_summary(user_id, post["id"], facts)):
        return cached, False
    return summary_template(facts), consented


def _refresh_cover(user_id: str, post: dict) -> dict:
    from fastapi import HTTPException

    from backend import tiktok_api
    from backend.services.tiktok import TikTokServiceError
    from backend.storage.tiktok_repository import TikTokRepositoryError

    try:
        connection = tiktok_api.active_connection(user_id)
        videos = tiktok_api.fetch_videos_by_ids(tiktok_api.access_token_for(connection), [post["video_id"]])
        video = next((item for item in videos if str(item.get("id")) == post["video_id"]), None)
        if video and video.get("cover_image_url"):
            return get_tiktok_repository().refresh_tracked_post(user_id, post["id"], video) or post
    except (HTTPException, TikTokServiceError, TikTokRepositoryError):
        pass
    return post


def refresh_tiktok_summary(user_id: str, tracked_id: str, *, retry_template_fallback: bool = False) -> None:
    key = (user_id, tracked_id)
    with _SUMMARY_LOCK:
        if key in _SUMMARIES_RUNNING:
            return
        _SUMMARIES_RUNNING.add(key)
    try:
        if not has_ai_processing_consent(user_id):
            return
        items = get_tiktok_repository().tracked_posts(user_id)
        post = next((item for item in items if item["id"] == tracked_id), None)
        if post:

            def load_cover():
                nonlocal post
                source = load_tiktok_cover(post.get("thumbnail_url"))
                if source.reason and post.get("thumbnail_url") and has_ai_processing_consent(user_id):
                    refreshed = _refresh_cover(user_id, post)
                    if refreshed.get("thumbnail_url") != post.get("thumbnail_url"):
                        source = load_tiktok_cover(refreshed.get("thumbnail_url"))
                    post = refreshed
                return source, _cover_hash(post.get("thumbnail_url"))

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
            _generate_sections(
                user_id,
                tracked_id,
                _summary_facts(post, get_account_context(user_id), items, media),
                InstagramSummarySections,
                consented=True,
                retry_template_fallback=retry_template_fallback,
                tiktok=True,
            )
    except Exception as exc:
        LOGGER.warning("tiktok_summary_failed tracked_post_id=%s error_type=%s", tracked_id, type(exc).__name__)
    finally:
        with _SUMMARY_LOCK:
            _SUMMARIES_RUNNING.discard(key)
