"""Background cache generation for tracking insights.

This module is intentionally called only by background/manual collection
workflows.  Read endpoints consume the resulting caches and never invoke a
model or download media.
"""

from __future__ import annotations

import logging

from backend.auth import get_account_context, has_ai_processing_consent
from backend.services.account_insights import METRIC_ORDER, performance_posts
from backend.services.feedback import refresh_summary_for_user
from backend.services.insight_texts import audience_description, build_account_insight, tiktok_insight_posts
from backend.services.instagram import instagram_comment_ingestion_enabled
from backend.services.tracked_items import load_tracked_items
from backend.storage.instagram_repository import get_instagram_repository

LOGGER = logging.getLogger("postbridge.insight_refresh")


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

    refresh_account_insight(user_id, "instagram", connection_id=account.id)


def instagram_insight_posts(items: list[dict], posts: list[dict] | None = None) -> list[dict]:
    active = {item["tracking"].id: item for item in items if getattr(item["tracking"], "is_active", True)}
    if posts is None:
        posts = performance_posts(list(active.values()))
    result = []
    for post in posts:
        if source := active.get(post["tracked_post_id"]):
            result.append(
                {
                    **post,
                    "caption": source["media"].caption or "",
                    "metrics": {metric: post["metrics"][metric] for metric in METRIC_ORDER},
                }
            )
    return result


def refresh_account_insight(
    user_id: str,
    platform: str,
    *,
    connection_id: str | None = None,
) -> None:
    try:
        if platform == "instagram":
            account = get_instagram_repository().get_connection(user_id)
            if not account or account.status != "connected" or (connection_id and account.id != connection_id):
                return
            items, _ = load_tracked_items(user_id, account=account)
            posts = instagram_insight_posts(items)
        else:
            from backend.storage.tiktok_repository import get_tiktok_repository

            tiktok = get_tiktok_repository()
            account = tiktok.get_connection(user_id)
            if not account or account.status != "connected":
                return
            posts = tiktok_insight_posts(tiktok.tracked_posts(user_id, connection_id=account.id))
        build_account_insight(
            user_id,
            platform,
            posts,
            connection_id=account.id,
            generate=True,
            account_context=get_account_context(user_id),
        )
    except Exception as exc:  # pragma: no cover - provider-specific logging path
        LOGGER.warning(
            "account_insight_refresh_failed user_id=%s platform=%s error_type=%s", user_id, platform, type(exc).__name__
        )
