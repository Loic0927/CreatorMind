from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

import pytest
from cryptography.fernet import Fernet
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event, select
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from backend import auth, auth_api, instagram_api, tiktok_api
from backend.services import insight_refresh, instagram_feedback, instagram_sync, tiktok_feedback
from backend.storage import content_repository, tiktok_repository
from backend.storage.instagram_repository import SQLAlchemyInstagramRepository
from backend.storage.models import InstagramComment
from backend.storage.sql_models import (
    Base,
    InsightTextCacheRecord,
    InstagramCommentRecord,
    InstagramConnectionRecord,
    InstagramInsightSnapshotRecord,
    InstagramMediaRecord,
    TikTokConnectionRecord,
    TikTokTrackedPostRecord,
    TrackedPostRecord,
    UserRecord,
)
from backend.storage.tiktok_repository import TikTokRepository

USER = auth.AuthenticatedUser(id="user-1", email="creator@example.test", token_hash="test")


@pytest.fixture
def bridge(monkeypatch):
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    event.listen(engine, "connect", lambda connection, _: connection.execute("PRAGMA foreign_keys = ON"))
    Base.metadata.create_all(engine)
    factory = sessionmaker(engine, expire_on_commit=False)
    instagram = SQLAlchemyInstagramRepository(factory)
    tiktok = TikTokRepository(factory)
    now = datetime.now(UTC)
    with factory.begin() as session:
        session.add(UserRecord(id=USER.id, email=USER.email, created_at=now, updated_at=now))
    for module in (auth, auth_api, content_repository, instagram_feedback, instagram_feedback.feedback):
        monkeypatch.setattr(module, "session_factory", lambda: factory)
    for module in (instagram_api, instagram_sync, instagram_feedback, insight_refresh):
        monkeypatch.setattr(module, "get_instagram_repository", lambda: instagram)
    for module in (tiktok_api, tiktok_feedback, tiktok_repository):
        monkeypatch.setattr(module, "get_tiktok_repository", lambda: tiktok)
    monkeypatch.setenv("POSTBRIDGE_TOKEN_ENCRYPTION_KEY", Fernet.generate_key().decode())
    monkeypatch.setenv("FRONTEND_BASE_URL", "https://app.example.test")
    monkeypatch.setattr(auth_api, "oci_storage_enabled", lambda: False)
    monkeypatch.setattr(auth_api, "complete_media_cleanup", lambda _: True)
    monkeypatch.setattr(instagram_feedback, "_request_sections", lambda *args, **kwargs: (None, None))
    monkeypatch.setattr(instagram_api, "consume_oauth_state_context", lambda _: (USER.id, "web"))
    monkeypatch.setattr(tiktok_api, "consume_oauth_state", lambda _: (USER.id, "web"))

    def profile(token):
        provider_id = "provider-new" if token == "different" else "provider-original"
        name = "Original name" if token == "first" else "Renamed"
        avatar = f"https://example.test/{token}.jpg"
        return provider_id, name, avatar

    def ig_profile(token):
        provider_id, name, avatar = profile(token)
        return {"id": provider_id, "username": name, "profile_picture_url": avatar, "account_type": "BUSINESS"}

    def tt_profile(token, *, include_username):
        provider_id, name, avatar = profile(token)
        assert include_username
        return {"open_id": provider_id, "display_name": name, "username": name.lower(), "avatar_url": avatar}

    monkeypatch.setattr(instagram_api, "exchange_authorization_code", lambda code: {"access_token": code})
    monkeypatch.setattr(
        instagram_api, "exchange_long_lived_token", lambda token: {"access_token": token, "expires_in": 864000}
    )
    monkeypatch.setattr(instagram_api, "fetch_instagram_profile", ig_profile)
    monkeypatch.setattr(
        tiktok_api,
        "exchange_authorization_code",
        lambda code: {
            "access_token": code,
            "refresh_token": f"refresh-{code}",
            "open_id": profile(code)[0],
            "expires_in": 3600,
            "scope": "user.info.basic,user.info.profile",
        },
    )
    monkeypatch.setattr(tiktok_api, "fetch_user_info", tt_profile)
    monkeypatch.setattr(tiktok_api, "revoke_access_token", lambda token: None)

    app = FastAPI()
    app.include_router(auth_api.router)
    app.include_router(instagram_api.router)
    app.include_router(tiktok_api.router)
    app.dependency_overrides[auth.require_user] = lambda: USER
    with TestClient(app, follow_redirects=False) as client:
        yield SimpleNamespace(client=client, factory=factory, instagram=instagram, tiktok=tiktok)
    engine.dispose()


def _connect(client, platform, code):
    response = client.get(f"/api/{platform}/connect/callback", params={"code": code, "state": "test-state"})
    assert response.status_code == 302
    expected = "instagram=success" if platform == "instagram" else "tiktok=connected"
    assert expected in response.headers["location"]


def _seed_instagram_post(client, monkeypatch):
    timestamp = datetime.now(UTC) - timedelta(days=3)
    monkeypatch.setattr(
        instagram_api,
        "fetch_instagram_media",
        lambda _: [
            {"id": "ig-post", "media_type": "IMAGE", "caption": "Saved caption", "timestamp": timestamp.isoformat()}
        ],
    )
    monkeypatch.setattr(
        instagram_sync,
        "fetch_instagram_media_insights",
        lambda *_: {"likes": 3, "comments": 1, "reach": 20, "views": 24},
    )
    media = client.get("/api/instagram/media").json()["items"][0]
    tracked = client.post("/tracked-posts", json={"media_id": media["id"]})
    assert tracked.status_code == 200, tracked.text
    tracked_id = tracked.json()["id"]
    content_repository.get_content_repository().upsert_comments(
        USER.id,
        tracked_id,
        [
            InstagramComment(
                id="comment-1",
                provider_id="comment-provider-1",
                user_id=USER.id,
                tracked_post_id=tracked_id,
                text="Keep this comment",
                timestamp=timestamp,
                fetched_at=timestamp,
            )
        ],
    )
    return tracked_id


def _seed_tiktok_post(client, monkeypatch):
    auth.set_ai_processing_consent(USER.id, True)
    video = {"id": "tt-post", "title": "Saved TikTok", "create_time": 1_700_000_000, "view_count": 100, "like_count": 8}
    monkeypatch.setattr(tiktok_api, "fetch_user_videos", lambda _: [video])
    monkeypatch.setattr(tiktok_api, "fetch_videos_by_ids", lambda *_: [video])
    tracked = client.post("/api/tiktok/tracked", json={"video_id": video["id"]})
    assert tracked.status_code == 200, tracked.text
    tracked_id = tracked.json()["id"]
    response = client.post(f"/api/tiktok/tracked/{tracked_id}/refresh")
    assert response.status_code == 200, response.text
    return tracked_id


@pytest.mark.parametrize("platform", ["instagram", "tiktok"])
def test_disconnect_reconnect_restores_saved_analysis_and_switching_isolates_history(bridge, monkeypatch, platform):
    client = bridge.client
    repo = getattr(bridge, platform)
    connection_url = f"/api/{platform}/connection"
    _connect(client, platform, "first")
    original = repo.get_connection(USER.id)
    if platform == "instagram":
        post_id = _seed_instagram_post(client, monkeypatch)
        posts_url = "/tracked-posts"
        cache_key = f"summary:{post_id}"
        record_type = InstagramConnectionRecord
    else:
        post_id = _seed_tiktok_post(client, monkeypatch)
        posts_url = "/api/tiktok/tracked"
        cache_key = f"tiktok_summary:{post_id}"
        record_type = TikTokConnectionRecord

    detail_url = f"{posts_url}/{post_id}"
    previous = client.get(detail_url).json()
    assert previous["analysis"]["summary_status"] == "ready"
    cache = content_repository.get_content_repository()
    saved = cache.get_text_cache(USER.id, cache_key)
    assert saved is not None
    previous_credentials = (
        repo.get_encrypted_token(original.id) if platform == "instagram" else repo.get_encrypted_tokens(original.id)
    )

    assert client.delete(connection_url).json() == {"disconnected": True}
    assert client.get(connection_url).json()["connected"] is False
    assert client.get(posts_url).json()["items"] == []
    assert client.get(detail_url).status_code == 404
    assert client.get(f"/api/{platform}/media").status_code == 404
    assert client.post(f"{detail_url}/refresh").status_code == 404
    with bridge.factory() as session:
        disconnected = session.get(record_type, original.id)
        assert disconnected.status == "disconnected"
        assert disconnected.encrypted_access_token == ""
        if platform == "tiktok":
            assert disconnected.encrypted_refresh_token == ""
    if platform == "instagram":
        assert not repo.rotate_token(original.id, previous_credentials, "stale-refresh", None)
    else:
        assert (
            repo.update_tokens(
                original.id,
                previous_refresh_token=previous_credentials[1],
                encrypted_access_token="stale-refresh",
                encrypted_refresh_token="stale-refresh",
                access_token_expires_at=None,
                refresh_token_expires_at=None,
                scopes=[],
            )
            is None
        )
    assert cache.get_text_cache(USER.id, cache_key) == saved

    _connect(client, platform, "renamed")
    current = repo.get_connection(USER.id)
    assert current.id == original.id
    public = client.get(connection_url).json()
    name_field, avatar_field = (
        ("username", "profile_picture_url") if platform == "instagram" else ("display_name", "avatar_url")
    )
    assert public["connected"] is True
    assert public[name_field] == "Renamed"
    assert public[avatar_field] == "https://example.test/renamed.jpg"
    if platform == "tiktok":
        assert public["username"] == "renamed"
    assert client.get(detail_url).json() == previous
    assert cache.get_text_cache(USER.id, cache_key) == saved

    _connect(client, platform, "different")
    assert repo.get_connection(USER.id).id != original.id
    assert client.get(posts_url).json()["items"] == []
    assert client.get(detail_url).status_code == 404
    assert cache.get_text_cache(USER.id, cache_key) == saved

    _connect(client, platform, "renamed")
    assert client.get(detail_url).json() == previous
    assert cache.get_text_cache(USER.id, cache_key) == saved


def test_full_account_deletion_removes_retained_history_for_both_platforms(bridge, monkeypatch):
    client = bridge.client
    _connect(client, "instagram", "first")
    _seed_instagram_post(client, monkeypatch)
    _connect(client, "tiktok", "first")
    _seed_tiktok_post(client, monkeypatch)
    for platform in ("instagram", "tiktok"):
        assert client.delete(f"/api/{platform}/connection").json() == {"disconnected": True}
        _connect(client, platform, "different")

    assert client.delete("/auth/account").json() == {"deleted": True}
    with bridge.factory() as session:
        for record_type in (
            UserRecord,
            InstagramConnectionRecord,
            InstagramMediaRecord,
            TrackedPostRecord,
            InstagramInsightSnapshotRecord,
            InstagramCommentRecord,
            TikTokConnectionRecord,
            TikTokTrackedPostRecord,
            InsightTextCacheRecord,
        ):
            assert session.scalars(select(record_type)).all() == [], record_type.__tablename__
