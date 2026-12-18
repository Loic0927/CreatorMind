"""Login-triggered Instagram sync with account locking and safe partial failure."""

from __future__ import annotations

import logging
import threading
import time
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import uuid4

from backend.services.insight_refresh import refresh_cached_insights
from backend.services.instagram import (
    InstagramServiceError,
    decrypt_access_token,
    encrypt_access_token,
    engagement_rate,
    fetch_instagram_comments,
    fetch_instagram_media_insights,
    instagram_comment_ingestion_enabled,
    refresh_long_lived_token,
    safe_raw_metrics,
    token_expiry,
)
from backend.storage.content_repository import get_content_repository
from backend.storage.instagram_repository import get_instagram_repository
from backend.storage.models import InstagramComment, InstagramInsightSnapshot

SESSION_SYNC_COOLDOWN = timedelta(minutes=30)
TOKEN_REFRESH_WINDOW = timedelta(days=7)
SYNC_BATCH_SIZE = 5
MAX_ATTEMPTS = 3
LOGGER = logging.getLogger("postbridge.instagram_sync")
_locks_guard = threading.Lock()
_locks: dict[str, threading.Lock] = {}


def _aware(value: datetime | None) -> datetime | None:
    if value is None or value.tzinfo:
        return value
    return value.replace(tzinfo=UTC)


def _lock_for(account_id: str) -> threading.Lock:
    with _locks_guard:
        return _locks.setdefault(account_id, threading.Lock())


def _timestamp(value: Any) -> datetime:
    if isinstance(value, str):
        try:
            return datetime.fromisoformat(value.replace("Z", "+00:00"))
        except ValueError:
            pass
    return datetime.now(UTC)


def usable_token(account) -> str:
    repository = get_instagram_repository()
    encrypted = repository.get_encrypted_token(account.id)
    if account.status != "connected" or not encrypted:
        raise InstagramServiceError("instagram_token_invalid", "Instagram authorization is no longer valid.", 401)
    token = decrypt_access_token(encrypted)
    expires_at = _aware(account.token_expires_at)
    if expires_at and expires_at <= datetime.now(UTC) + TOKEN_REFRESH_WINDOW:
        try:
            payload = refresh_long_lived_token(token)
        except InstagramServiceError as exc:
            LOGGER.warning("instagram_token_refresh_failed account_id=%s code=%s", account.id, exc.code)
            raise
        except Exception:
            LOGGER.exception("instagram_token_refresh_failed account_id=%s code=unexpected", account.id)
            raise
        token = payload["access_token"]
        if not repository.rotate_token(account.id, encrypted, encrypt_access_token(token), token_expiry(payload)):
            raise InstagramServiceError("instagram_connection_changed", "Instagram authorization changed.", 409)
    return token


def _retry(callable_):
    last_error = None
    for attempt in range(MAX_ATTEMPTS):
        try:
            return callable_()
        except InstagramServiceError as exc:
            last_error = exc
            if exc.code not in {"instagram_rate_limited", "instagram_upstream_error"} or attempt == MAX_ATTEMPTS - 1:
                raise
            time.sleep(max(exc.retry_after_seconds or 0, 2**attempt))
    raise last_error  # pragma: no cover


def _same_metrics(previous, metrics: dict[str, Any]) -> bool:
    if previous is None:
        return False
    names = ("likes", "comments", "saves", "shares", "reach", "views", "average_watch_time_ms", "total_watch_time_ms")
    return all(getattr(previous, name) == metrics.get(name) for name in names)


def refresh_one_post(
    user_id: str,
    tracked,
    media,
    token: str,
    *,
    refresh_comments: bool = True,
    latest_snapshot=None,
) -> bool:
    repository = get_content_repository()
    metrics = _retry(lambda: fetch_instagram_media_insights(token, media.instagram_media_id, media.media_type))
    if latest_snapshot is None:
        existing = repository.snapshots([media.id])
        latest = max(existing, key=lambda item: _aware(item.captured_at)) if existing else None
    else:
        latest = latest_snapshot
    changed = not _same_metrics(latest, metrics)
    if changed:
        repository.append_snapshot(
            InstagramInsightSnapshot(
                id=str(uuid4()),
                media_id=media.id,
                captured_at=datetime.now(UTC),
                likes=metrics.get("likes"),
                comments=metrics.get("comments"),
                saves=metrics.get("saves"),
                shares=metrics.get("shares"),
                reach=metrics.get("reach"),
                views=metrics.get("views"),
                engagement_rate=engagement_rate(metrics),
                raw_metrics=safe_raw_metrics(metrics),
                average_watch_time_ms=metrics.get("average_watch_time_ms"),
                total_watch_time_ms=metrics.get("total_watch_time_ms"),
                metric_status=dict(metrics.get("_metric_status") or {}),
            )
        )

    account = get_instagram_repository().get_connection(user_id)
    if (
        refresh_comments
        and account
        and account.id == media.account_id
        and account.status == "connected"
        and instagram_comment_ingestion_enabled(user_id, account.instagram_user_id)
        and "instagram_business_manage_comments" in account.scopes
    ):
        upstream = _retry(lambda: fetch_instagram_comments(token, media.instagram_media_id))
        now = datetime.now(UTC)
        stored = []
        for value in upstream:
            provider_id = str(value.get("id") or "")
            text = str(value.get("text") or "").strip()[:2000]
            if not provider_id or not text:
                continue
            stored.append(
                InstagramComment(
                    id=str(uuid4()),
                    provider_id=provider_id,
                    user_id=user_id,
                    tracked_post_id=tracked.id,
                    text=text,
                    like_count=max(0, int(value.get("like_count") or 0)),
                    timestamp=_timestamp(value.get("timestamp")),
                    is_owner_reply=str((value.get("from") or {}).get("id") or "") == account.instagram_user_id,
                    fetched_at=now,
                )
            )
        repository.upsert_comments(user_id, tracked.id, stored)

    return changed


def run_account_sync(user_id: str, *, now: datetime | None = None) -> dict[str, Any]:
    current = _aware(now or datetime.now(UTC))
    instagram_repository = get_instagram_repository()
    account = instagram_repository.get_connection(user_id)
    if not account or account.status != "connected":
        return {"status": "not_connected", "refreshed": 0, "failed": 0}
    last_success = _aware(account.session_synced_at)
    if last_success and current - last_success < SESSION_SYNC_COOLDOWN:
        return {"status": "skipped", "refreshed": 0, "failed": 0}
    lock = _lock_for(account.id)
    if not lock.acquire(blocking=False):
        return {"status": "already_running", "refreshed": 0, "failed": 0}
    try:
        token = usable_token(account)
        content = get_content_repository()
        media_by_id = {item.id: item for item in content.media_for_account(account.id)}
        tracked = [item for item in content.tracked(user_id, active_only=True) if item.media_id in media_by_id]
        snapshot_by_media = {}
        for snapshot in content.snapshots(list({item.media_id for item in tracked})):
            previous = snapshot_by_media.get(snapshot.media_id)
            if previous is None or _aware(snapshot.captured_at) > _aware(previous.captured_at):
                snapshot_by_media[snapshot.media_id] = snapshot
        refreshed = failed = 0
        for index, tracked_post in enumerate(tracked):
            if not instagram_repository.get_encrypted_token(account.id):
                return {"status": "not_connected", "refreshed": refreshed, "failed": failed}
            media_item = media_by_id[tracked_post.media_id]
            try:
                refresh_one_post(
                    user_id,
                    tracked_post,
                    media_item,
                    token,
                    latest_snapshot=snapshot_by_media.get(media_item.id),
                )
                refreshed += 1
            except InstagramServiceError as exc:
                failed += 1
                if exc.code in {"instagram_token_invalid", "connection_expired"}:
                    instagram_repository.upsert_connection(
                        account.model_copy(update={"status": "reconnect_required", "last_error": exc.code})
                    )
                    break
            if (index + 1) % SYNC_BATCH_SIZE == 0 and index + 1 < len(tracked):
                time.sleep(1)

        # This sync is already called from a background task.  Generate all
        # insight caches only after the metric writes have completed.
        refresh_cached_insights(user_id)

        if failed:
            instagram_repository.mark_session_sync(account.id, None, "partial_failure")
            return {"status": "partial_failure", "refreshed": refreshed, "failed": failed}
        instagram_repository.mark_session_sync(account.id, current, None)
        return {"status": "complete", "refreshed": refreshed, "failed": 0}
    except InstagramServiceError as exc:
        if exc.code in {"instagram_token_invalid", "connection_expired"}:
            instagram_repository.upsert_connection(
                account.model_copy(update={"status": "reconnect_required", "last_error": exc.code})
            )
            instagram_repository.mark_session_sync(account.id, None, "reconnect_required")
            return {"status": "reconnect_required", "refreshed": 0, "failed": 1}
        instagram_repository.mark_session_sync(account.id, None, "update_failed")
        return {"status": "failed", "refreshed": 0, "failed": 1}
    finally:
        lock.release()


def request_account_sync(user_id: str) -> dict[str, Any]:
    """BackgroundTasks entry point; kept separate for direct tests."""
    return run_account_sync(user_id)
