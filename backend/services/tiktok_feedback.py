"""Summarize saved TikTok Display API metrics independently of chart comparisons."""

import logging
from datetime import datetime
from threading import Lock

from backend.auth import get_account_context, has_ai_processing_consent
from backend.services.feedback import _aware, _fact
from backend.services.instagram_feedback import (
    METRICS,
    InstagramSummarySections,
    _generate_sections,
    _percentage,
    cached_tiktok_summary,
    post_context_facts,
    summary_template,
)
from backend.storage.tiktok_repository import get_tiktok_repository

COMMENT_MESSAGE = "TikTok Display API provides the public comment count, but not comment text."
CONTENT_MESSAGE = "Video content is unavailable through the TikTok Display API."
LOGGER = logging.getLogger("postbridge.feedback")
_SUMMARY_LOCK = Lock()
_SUMMARIES_RUNNING: set[tuple[str, str]] = set()


def _summary_facts(post: dict, context: str) -> list[dict]:
    metrics = {name: post.get(name) for name in METRICS}
    published, captured = post.get("published_at"), post.get("metrics_updated_at")
    age_hours = (
        round(max(0, (_aware(captured) - _aware(published)).total_seconds()) / 3600, 1)
        if isinstance(published, datetime) and isinstance(captured, datetime)
        else None
    )
    ratios = {
        f"{metric}_per_view": _percentage(metrics[metric], metrics["views"])
        for metric in ("likes", "comments", "shares")
    }
    return [
        _fact("post_metrics", "post_metrics", {**metrics, "age_hours": age_hours}, "", True),
        _fact("metric_ratios", "metric_ratios", ratios, "", any(value is not None for value in ratios.values())),
        _fact("growth_stage", "growth_stage", {}, "", False),
        *post_context_facts(post.get("caption") or "", context),
        _fact("media_content", "media_content", {"availability_message": CONTENT_MESSAGE}, "unavailable", False),
        _fact(
            "comments",
            "comments",
            {"available": False, "count": metrics["comments"], "availability_message": COMMENT_MESSAGE},
            "",
            metrics["comments"] is not None,
        ),
    ]


def tiktok_summary(user_id: str, post: dict) -> tuple[InstagramSummarySections, bool]:
    facts = _summary_facts(post, get_account_context(user_id))
    consented = has_ai_processing_consent(user_id)
    if consented and (cached := cached_tiktok_summary(user_id, post["id"], facts)):
        return cached, False
    return summary_template(facts, consented=consented, is_video=True, content_notice=CONTENT_MESSAGE), consented


def refresh_tiktok_summary(user_id: str, tracked_id: str, *, retry_template_fallback: bool = False) -> None:
    key = (user_id, tracked_id)
    with _SUMMARY_LOCK:
        if key in _SUMMARIES_RUNNING:
            return
        _SUMMARIES_RUNNING.add(key)
    try:
        if not has_ai_processing_consent(user_id):
            return
        post = get_tiktok_repository().get_tracked_post(user_id, tracked_id)
        if post:
            _generate_sections(
                user_id,
                tracked_id,
                _summary_facts(post, get_account_context(user_id)),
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
