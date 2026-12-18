"""Test-only JSON persistence retained for legacy unit tests.

Application code uses PostgreSQL in both local development and production.
"""

import json
from datetime import UTC, datetime
from pathlib import Path
from threading import Lock
from uuid import uuid4

from backend.storage.models import (
    InstagramAccount,
    InstagramComment,
    InstagramDataDeletionRequest,
    InstagramInsightSnapshot,
    InstagramMedia,
    StoreData,
    TrackedPost,
)

DATA_DIR = Path(__file__).resolve().parent.parent / "data"
STORE_PATH = DATA_DIR / "store.json"
_LOCK = Lock()


def _ensure_store_file() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    if not STORE_PATH.exists():
        STORE_PATH.write_text(StoreData().model_dump_json(indent=2), encoding="utf-8")


def load_store() -> StoreData:
    _ensure_store_file()
    with _LOCK:
        raw = STORE_PATH.read_text(encoding="utf-8")
    if not raw.strip():
        return StoreData()
    return StoreData.model_validate(json.loads(raw))


def update_store(mutator):
    store = load_store()
    result = mutator(store)
    save_store(store)
    return result


def get_instagram_account(user_id: str) -> InstagramAccount | None:
    return next(
        (item for item in load_store().instagram_accounts if item.user_id == user_id and item.status != "disconnected"),
        None,
    )


def mark_instagram_connections_disconnected(instagram_user_id: str) -> list[InstagramAccount]:
    """Disconnect matching local connections without retaining a token."""

    now = datetime.now(UTC)

    def mutate(store: StoreData) -> list[InstagramAccount]:
        changed: list[InstagramAccount] = []
        for index, existing in enumerate(store.instagram_accounts):
            if existing.instagram_user_id != instagram_user_id:
                continue
            updated = existing.model_copy(
                update={
                    "status": "disconnected",
                    "encrypted_access_token": "",
                    "token_expires_at": None,
                    "last_synced_at": now,
                    "last_error": "instagram_deauthorized",
                }
            )
            store.instagram_accounts[index] = updated
            changed.append(updated)
        return changed

    return update_store(mutate)


def delete_instagram_data_for_instagram_user(instagram_user_id: str) -> set[str]:
    """Delete only data derived from one Instagram app-scoped user.

    The returned PostBridge user ids let callers clear process-local derived
    caches without storing the Instagram identifier after deletion.
    """

    def mutate(store: StoreData) -> set[str]:
        matching = [item for item in store.instagram_accounts if item.instagram_user_id == instagram_user_id]
        account_ids = {item.id for item in matching}
        user_ids = {item.user_id for item in matching}
        media_ids = {item.id for item in store.instagram_media if item.account_id in account_ids}
        tracked_ids = {item.id for item in store.tracked_posts if item.media_id in media_ids}

        store.instagram_accounts = [item for item in store.instagram_accounts if item.id not in account_ids]
        store.instagram_media = [item for item in store.instagram_media if item.id not in media_ids]
        store.tracked_posts = [item for item in store.tracked_posts if item.id not in tracked_ids]
        store.instagram_insight_snapshots = [
            item for item in store.instagram_insight_snapshots if item.media_id not in media_ids
        ]
        store.instagram_comments = [
            item for item in store.instagram_comments if item.tracked_post_id not in tracked_ids
        ]
        return user_ids

    return update_store(mutate)


def upsert_instagram_data_deletion_request(
    request: InstagramDataDeletionRequest,
) -> InstagramDataDeletionRequest:
    def mutate(store: StoreData) -> InstagramDataDeletionRequest:
        for index, existing in enumerate(store.instagram_data_deletion_requests):
            if existing.code == request.code:
                store.instagram_data_deletion_requests[index] = request
                return request
        store.instagram_data_deletion_requests.append(request)
        return request

    return update_store(mutate)


def get_instagram_data_deletion_request(code: str) -> InstagramDataDeletionRequest | None:
    return next(
        (item for item in load_store().instagram_data_deletion_requests if item.code == code),
        None,
    )


def upsert_instagram_account(account: InstagramAccount) -> InstagramAccount:
    def mutate(store: StoreData):
        for index, existing in enumerate(store.instagram_accounts):
            if existing.user_id == account.user_id and existing.instagram_user_id == account.instagram_user_id:
                store.instagram_accounts[index] = account
                return account
        store.instagram_accounts.append(account)
        return account

    return update_store(mutate)


def upsert_instagram_media(items: list[InstagramMedia]) -> list[InstagramMedia]:
    def mutate(store: StoreData):
        by_external_id = {item.instagram_media_id: index for index, item in enumerate(store.instagram_media)}
        for item in items:
            index = by_external_id.get(item.instagram_media_id)
            if index is None:
                by_external_id[item.instagram_media_id] = len(store.instagram_media)
                store.instagram_media.append(item)
            else:
                store.instagram_media[index] = item
        return items

    return update_store(mutate)


def get_instagram_media(account_id: str) -> list[InstagramMedia]:
    return [item for item in load_store().instagram_media if item.account_id == account_id]


def create_tracked_post(user_id: str, media_id: str) -> TrackedPost:
    def mutate(store: StoreData):
        existing = next(
            (
                item
                for item in store.tracked_posts
                if item.user_id == user_id and item.media_id == media_id and item.is_active
            ),
            None,
        )
        if existing:
            return existing
        tracked = TrackedPost(id=str(uuid4()), user_id=user_id, media_id=media_id, started_at=datetime.now(UTC))
        store.tracked_posts.append(tracked)
        return tracked

    return update_store(mutate)


def get_tracked_posts(user_id: str, active_only: bool = True) -> list[TrackedPost]:
    items = [
        item for item in load_store().tracked_posts if item.user_id == user_id and (item.is_active or not active_only)
    ]
    return sorted(items, key=lambda item: item.started_at, reverse=True)


def stop_tracked_post(user_id: str, tracked_id: str) -> bool:
    def mutate(store: StoreData):
        item = next((item for item in store.tracked_posts if item.id == tracked_id and item.user_id == user_id), None)
        if not item:
            return False
        item.is_active = False
        item.stopped_at = datetime.now(UTC)
        return True

    return update_store(mutate)


def append_instagram_snapshot(snapshot: InstagramInsightSnapshot) -> InstagramInsightSnapshot:
    return update_store(lambda store: (store.instagram_insight_snapshots.append(snapshot), snapshot)[1])


def upsert_instagram_comments(
    user_id: str, tracked_post_id: str, items: list[InstagramComment]
) -> list[InstagramComment]:
    def mutate(store: StoreData):
        by_provider = {(item.user_id, item.provider_id): index for index, item in enumerate(store.instagram_comments)}
        for item in items:
            if item.user_id != user_id or item.tracked_post_id != tracked_post_id:
                continue
            index = by_provider.get((user_id, item.provider_id))
            if index is None:
                by_provider[(user_id, item.provider_id)] = len(store.instagram_comments)
                store.instagram_comments.append(item)
            else:
                store.instagram_comments[index] = item
        return items

    return update_store(mutate)


def get_instagram_comments(user_id: str, tracked_post_id: str | None = None) -> list[InstagramComment]:
    items = [
        item
        for item in load_store().instagram_comments
        if item.user_id == user_id and (tracked_post_id is None or item.tracked_post_id == tracked_post_id)
    ]
    return sorted(items, key=lambda item: (item.like_count, item.timestamp), reverse=True)


def delete_user_data(user_id: str) -> None:
    """Remove every locally persisted record owned by a development user."""

    def mutate(store: StoreData) -> None:
        account_ids = {item.id for item in store.instagram_accounts if item.user_id == user_id}
        media_ids = {item.id for item in store.instagram_media if item.account_id in account_ids}
        tracked_ids = {item.id for item in store.tracked_posts if item.user_id == user_id or item.media_id in media_ids}

        store.instagram_accounts = [item for item in store.instagram_accounts if item.user_id != user_id]
        store.instagram_media = [item for item in store.instagram_media if item.id not in media_ids]
        store.tracked_posts = [item for item in store.tracked_posts if item.id not in tracked_ids]
        store.instagram_insight_snapshots = [
            item for item in store.instagram_insight_snapshots if item.media_id not in media_ids
        ]
        store.instagram_comments = [
            item
            for item in store.instagram_comments
            if item.user_id != user_id and item.tracked_post_id not in tracked_ids
        ]

    update_store(mutate)


def save_store(store: StoreData) -> None:
    _ensure_store_file()
    with _LOCK:
        STORE_PATH.write_text(store.model_dump_json(indent=2), encoding="utf-8")
