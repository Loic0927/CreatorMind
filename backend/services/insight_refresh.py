"""Background cache generation for tracking insights.

This module is intentionally called only by background/manual collection
workflows.  Read endpoints consume the resulting caches and never invoke a
model or download media.
"""

from __future__ import annotations

import logging
from typing import Any

from backend.auth import get_account_context, has_ai_processing_consent
from backend.services.account_insights import _latest, performance_posts
from backend.services.feedback import refresh_summary_for_user
from backend.services.insight_texts import audience_description, build_account_insight, tiktok_insight_posts
from backend.services.instagram import instagram_comment_ingestion_enabled
from backend.services.tracked_items import load_tracked_items
from backend.storage.content_repository import get_content_repository
from backend.storage.instagram_repository import get_instagram_repository

LOGGER = logging.getLogger("postbridge.insight_refresh")


def _internal_posts(items: list[dict[str, Any]], performance_posts: list[dict[str, Any]]) -> list[dict[str, Any]]:
    by_tracking_id = {item["tracking"].id: item for item in items}
    result = []
    for post in performance_posts:
        source = by_tracking_id.get(post["tracked_post_id"], {})
        media = source.get("media")
        latest = _latest(source)
        # Watch time is internal to Insight scoring, not the Posts table.
        metrics = {
            **(post.get("metrics") or {}),
            "average_watch_time_ms": getattr(latest, "average_watch_time_ms", None),
        }
        result.append(
            {
                **post,
                "metrics": metrics,
                "caption": (media.caption or "") if media else "",
            }
        )
    return result


def refresh_cached_insights(
    user_id: str,
    tracked_post_id: str | None = None,
    retry_template_summaries: bool = False,
) -> None:
    """Refresh generated text after a write-side collection event.

    Individual failures are isolated so a transient model/configuration issue
    cannot turn a completed metric capture into a failed tracking operation.
    """

    if tracked_post_id is None and has_ai_processing_consent(user_id):
        refresh_account_insight(user_id, "tiktok")

    account = get_instagram_repository().get_connection(user_id)
    if account is None or account.status != "connected":
        return
    items, comments_by_tracking = load_tracked_items(user_id, account=account, active_only=False, include_comments=True)
    if not items:
        return

    comments_enabled = instagram_comment_ingestion_enabled(user_id, account.instagram_user_id)
    comments_permitted = comments_enabled and "instagram_business_manage_comments" in account.scopes
    if comments_permitted:
        for item in items:
            tracking_id = item["tracking"].id
            if tracked_post_id and tracking_id != tracked_post_id:
                continue
            try:
                audience_description(user_id, tracking_id, comments_by_tracking.get(tracking_id, []))
            except Exception as exc:  # pragma: no cover - provider-specific logging path
                LOGGER.warning(
                    "audience_refresh_failed user_id=%s tracked_post_id=%s error_type=%s",
                    user_id,
                    tracking_id,
                    type(exc).__name__,
                )

    try:
        refresh_summary_for_user(
            user_id,
            tracked_post_id,
            retry_template_fallback=retry_template_summaries,
        )
    except Exception as exc:  # pragma: no cover - provider-specific logging path
        LOGGER.warning(
            "summary_refresh_failed user_id=%s tracked_post_id=%s error_type=%s",
            user_id,
            tracked_post_id,
            type(exc).__name__,
        )

    refresh_account_insight(user_id, "instagram", items, comments_by_tracking, connection_id=account.id)


def instagram_insight_posts(items: list[dict], posts: list[dict] | None = None) -> list[dict]:
    active = {item["tracking"].id: item for item in items if getattr(item["tracking"], "is_active", True)}
    if posts is None:
        posts = performance_posts(list(active.values()))
    return _internal_posts(list(active.values()), [post for post in posts if post["tracked_post_id"] in active])


def _saved_analysis(repository: Any, user_id: str, platform: str, post: dict, media: Any = None) -> dict | None:
    # Use the persisted Analyze result, not the live report builder: that
    # builder can change when unrelated metrics move and may return templates.
    from backend.services import instagram_feedback as feedback

    tracked_id = post["tracked_post_id"]
    prefix = "tiktok_" if platform == "tiktok" else ""

    def cached(kind: str) -> Any:
        return repository.get_text_cache(user_id, f"{prefix}{kind}:{tracked_id}")

    summary = feedback._cache_result(
        cached("summary"), feedback.SUMMARY_PROMPT_VERSION, True, feedback.InstagramSummarySections
    )
    comparison_entry = cached("comparison_feedback")
    comparison = feedback._cache_result(
        comparison_entry, feedback.COMPARISON_PROMPT_VERSION, True, feedback.InstagramComparisonFeedback
    )
    rows = []
    if comparison:
        rows = next(
            (
                fact.get("evidence", {}).get("rows", [])
                for fact in comparison_entry.facts_json
                if fact.get("id") == "comparison_rows"
            ),
            [],
        )
    media_result = None
    if platform == "tiktok":
        from backend.services.tiktok_feedback import _cover_hash

        entry = cached("media_analysis")
        if entry:
            media_result = feedback._cached_media_fact(entry, _cover_hash(post.get("thumbnail_url")))
    elif media is not None and (entry := cached("media_analysis")):
        media_hash, failure_hash = feedback._instagram_media_hashes(media)
        media_result = feedback._cached_media_fact(entry, media_hash, failure_hash=failure_hash)
    media_observations = media_result.get("evidence") if media_result and media_result.get("qualifies") else None
    if summary is None and comparison is None and media_observations is None:
        return None

    def signals(status: str) -> list[dict]:
        # Do not fingerprint live readings or embed cached metric numbers in
        # the key. Track only which signals the Analyze result flagged.
        return sorted(
            (
                {"metric": row["metric"], "status": status}
                for row in rows
                if row.get("status") == status and row.get("metric")
            ),
            key=lambda row: row["metric"],
        )

    return {
        "summary_sections": summary.model_dump() if summary else None,
        "stands_out": signals("above"),
        "weaker": signals("below"),
        "comparison_feedback": comparison.model_dump() if comparison else None,
        "media_analysis": media_observations,
    }


def refresh_account_insight(
    user_id: str,
    platform: str,
    items: list[dict] | None = None,
    comments_by_post: dict | None = None,
    *,
    connection_id: str | None = None,
) -> None:
    try:
        if platform == "instagram":
            account = get_instagram_repository().get_connection(user_id)
            if not account or account.status != "connected" or (connection_id and account.id != connection_id):
                return
            if items is None:
                items, comments_by_post = load_tracked_items(user_id, account=account, include_comments=True)
            posts = instagram_insight_posts(items)
            media_by_id = {item["tracking"].id: item.get("media") for item in items}
        else:
            from backend.storage.tiktok_repository import get_tiktok_repository

            tiktok = get_tiktok_repository()
            account = tiktok.get_connection(user_id)
            if not account or account.status != "connected":
                return
            posts = tiktok_insight_posts(
                tiktok.tracked_posts(user_id, connection_id=account.id) if items is None else items
            )
            media_by_id = {}
        repository = get_content_repository()
        build_account_insight(
            user_id,
            platform,
            posts,
            connection_id=account.id,
            repository=repository,
            generate=True,
            account_context=get_account_context(user_id),
            comments_by_post=comments_by_post,
            analysis_for=lambda post: _saved_analysis(
                repository, user_id, platform, post, media_by_id.get(post["tracked_post_id"])
            ),
        )
    except Exception as exc:  # pragma: no cover - provider-specific logging path
        LOGGER.warning(
            "account_insight_refresh_failed user_id=%s platform=%s error_type=%s", user_id, platform, type(exc).__name__
        )
