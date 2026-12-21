"""Authenticated TikTok connection and publishing-support endpoints."""

import os
from datetime import UTC, datetime, timedelta
from threading import Lock
from typing import Literal
from urllib.parse import urlencode
from uuid import uuid4

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Response
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, Field

from backend.auth import AuthenticatedUser, require_user
from backend.services.account_insights import is_post_mature, rank_by_views
from backend.services.insight_refresh import refresh_account_insight
from backend.services.insight_texts import build_account_insight, tiktok_insight_posts
from backend.services.instagram_feedback import (
    ComparisonFeedbackStatus,
    InstagramComparisonFeedback,
    InstagramSummarySections,
    SummaryStatus,
)
from backend.services.tiktok import (
    TikTokServiceError,
    build_authorization_url,
    consume_oauth_state,
    create_oauth_state,
    decrypt_token,
    encrypt_token,
    exchange_authorization_code,
    fetch_creator_info,
    fetch_publish_status,
    fetch_user_info,
    fetch_user_videos,
    fetch_videos_by_ids,
    granted_scopes,
    refresh_access_token,
    revoke_access_token,
    tiktok_configured,
    token_expiry,
    verify_media_token,
)
from backend.services.tiktok_feedback import (
    COMMENT_MESSAGE,
    refresh_tiktok_feedback,
    tiktok_report_feedback,
    tiktok_summary_gate,
    tiktok_usual_ranges,
)
from backend.storage.models import TikTokConnection
from backend.storage.oci_object_storage import OCIStorageConfigurationError, download_private_bytes
from backend.storage.tiktok_repository import TikTokRepositoryError, get_tiktok_repository

router = APIRouter(prefix="/api/tiktok", tags=["tiktok"])
_TOKEN_REFRESH_LOCK = Lock()
_METRICS_REFRESH_LOCK = Lock()
_METRICS_REFRESH_USERS: set[str] = set()


class TikTokStatusRequest(BaseModel):
    publish_id: str = Field(..., min_length=4, max_length=255)


class TikTokTrackRequest(BaseModel):
    video_id: str = Field(..., min_length=1, max_length=255)


class TikTokRangeRow(BaseModel):
    metric: Literal["views", "likes", "engagement_rate", "shares", "comments"]
    value: float
    usual_min: float
    usual_max: float
    status: Literal["above", "below", "inside"]
    rank: int
    group_size: int
    band_start: float
    band_end: float
    marker: float


class TikTokAnalysis(BaseModel):
    comparable: bool
    comparable_count: int
    summary: str | None
    summary_sections: InstagramSummarySections | None
    summary_status: SummaryStatus
    summary_available_at: datetime | None
    comparison_feedback: InstagramComparisonFeedback | None
    comparison_feedback_status: ComparisonFeedbackStatus
    stands_out: list[TikTokRangeRow]
    weaker: list[TikTokRangeRow]
    usual_ranges: list[TikTokRangeRow]
    age_days: int
    media_format: Literal["Video"]
    audience_comments: dict[str, str]


class TikTokTrackedDetail(BaseModel):
    id: str
    video_id: str
    caption: str
    thumbnail_url: str | None
    duration_seconds: int | None = None
    permalink: str | None
    published_at: datetime | None
    likes: int | None
    comments: int | None
    shares: int | None
    views: int | None
    engagement_rate: float | None
    metrics_updated_at: datetime | None
    created_at: datetime
    analysis: TikTokAnalysis


def _service_error(exc: TikTokServiceError) -> HTTPException:
    return HTTPException(status_code=exc.status_code, detail={"code": exc.code, "message": exc.message})


def _repository_error() -> HTTPException:
    return HTTPException(
        status_code=503,
        detail={"code": "tiktok_storage_unavailable", "message": "TikTok connection storage is unavailable."},
    )


def _tiktok_analysis(selected: dict, items: list[dict], *, user_id: str) -> dict:
    now = datetime.now(UTC)
    eligible, available_at = tiktok_summary_gate(selected, now)
    peers = [item for item in items if item["id"] != selected["id"]]
    ranges = tiktok_usual_ranges(selected, peers) if eligible else []
    if eligible:
        feedback = tiktok_report_feedback(user_id, selected, items, ranges)
    else:
        summary_status: SummaryStatus = "none"
        if available_at is not None:
            summary_status = "waiting_24h" if now < available_at else "pending"
        feedback = {
            "summary": None,
            "summary_sections": None,
            "summary_status": summary_status,
            "comparison_feedback": None,
            "comparison_feedback_status": "none",
        }
    published_at = selected.get("published_at")
    published = published_at if isinstance(published_at, datetime) else None
    if published and published.tzinfo is None:
        published = published.replace(tzinfo=UTC)
    return {
        "comparable": bool(ranges),
        "comparable_count": len(peers),
        **feedback,
        "summary_available_at": available_at,
        "stands_out": [row for row in ranges if row["status"] == "above"],
        "weaker": [row for row in ranges if row["status"] == "below"],
        "usual_ranges": ranges,
        "age_days": max(0, (now - published).days) if published else 0,
        "media_format": "Video",
        "audience_comments": {
            "state": "unavailable",
            "message": COMMENT_MESSAGE,
        },
    }


def stored_connection(user_id: str) -> TikTokConnection | None:
    try:
        return get_tiktok_repository().get_connection(user_id)
    except TikTokRepositoryError:
        raise _repository_error() from None


def public_connection(connection: TikTokConnection | None) -> dict:
    if connection is None:
        return {"connected": False, "configured": tiktok_configured(), "status": "not_connected"}
    return {
        "connected": connection.status == "connected",
        "configured": tiktok_configured(),
        "status": connection.status,
        "username": connection.username,
        "display_name": connection.display_name,
        "avatar_url": connection.avatar_url,
        "scopes": connection.scopes,
        "updated_at": connection.updated_at,
    }


def active_connection(user_id: str) -> TikTokConnection:
    connection = stored_connection(user_id)
    if connection is None or connection.status == "disconnected":
        raise HTTPException(
            status_code=404,
            detail={"code": "tiktok_not_connected", "message": "TikTok is not connected."},
        )
    if connection.status != "connected":
        raise HTTPException(
            status_code=401,
            detail={"code": "tiktok_reconnect_required", "message": "TikTok must be reconnected."},
        )
    return connection


def access_token_for(connection: TikTokConnection) -> str:
    repository = get_tiktok_repository()
    try:
        tokens = repository.get_encrypted_tokens(connection.id)
    except TikTokRepositoryError:
        raise _repository_error() from None
    if not tokens or not all(tokens):
        raise HTTPException(
            status_code=401,
            detail={"code": "tiktok_reconnect_required", "message": "TikTok must be reconnected."},
        )
    now = datetime.now(UTC)
    if connection.access_token_expires_at is None or connection.access_token_expires_at > now + timedelta(minutes=15):
        try:
            return decrypt_token(tokens[0])
        except TikTokServiceError as exc:
            raise _service_error(exc) from None

    with _TOKEN_REFRESH_LOCK:
        current = active_connection(connection.user_id)
        if current.id != connection.id:
            raise HTTPException(status_code=409, detail={"code": "tiktok_connection_changed"})
        try:
            tokens = repository.get_encrypted_tokens(current.id)
            if not tokens:
                raise HTTPException(status_code=401, detail={"code": "tiktok_reconnect_required"})
            if current.access_token_expires_at is None or current.access_token_expires_at > (
                datetime.now(UTC) + timedelta(minutes=15)
            ):
                return decrypt_token(tokens[0])
            refresh_token = decrypt_token(tokens[1])
            payload = refresh_access_token(refresh_token)
            access_token = str(payload["access_token"])
            rotated_refresh_token = str(payload["refresh_token"])
            updated = repository.update_tokens(
                current.id,
                previous_refresh_token=tokens[1],
                encrypted_access_token=encrypt_token(access_token),
                encrypted_refresh_token=encrypt_token(rotated_refresh_token),
                access_token_expires_at=token_expiry(payload, "expires_in"),
                refresh_token_expires_at=token_expiry(payload, "refresh_expires_in"),
                scopes=granted_scopes(payload) or current.scopes,
            )
            if updated is None:
                raise HTTPException(status_code=409, detail={"code": "tiktok_connection_changed"})
            return access_token
        except TikTokServiceError as exc:
            if exc.code in {"tiktok_token_invalid", "tiktok_token_refresh_failed"}:
                try:
                    repository.mark_reconnect_required(current.id, tokens[1])
                except TikTokRepositoryError:
                    pass
            raise _service_error(exc) from None
        except TikTokRepositoryError:
            raise _repository_error() from None


def _frontend_redirect(status: str, code: str | None = None) -> RedirectResponse:
    base = os.getenv("FRONTEND_BASE_URL", "http://localhost:3000").rstrip("/")
    query = {"tab": "settings", "tiktok": status}
    if code:
        query["code"] = code
    return RedirectResponse(f"{base}/dashboard?{urlencode(query)}", status_code=302)


@router.get("/connection")
def connection(user: AuthenticatedUser = Depends(require_user)) -> dict:
    return public_connection(stored_connection(user.id))


@router.post("/connect/start")
def connect_start(
    client: str = Query(default="web"),
    user: AuthenticatedUser = Depends(require_user),
) -> dict:
    try:
        return {"authorization_url": build_authorization_url(create_oauth_state(user.id, client=client))}
    except TikTokServiceError as exc:
        raise _service_error(exc) from None


@router.get("/connect/callback")
def connect_callback(
    code: str | None = None,
    state: str | None = None,
    error: str | None = None,
    error_description: str | None = None,
) -> RedirectResponse:
    del error_description
    try:
        user_id, _client = consume_oauth_state(state or "")
        if error or not code:
            return _frontend_redirect("error", "tiktok_authorization_denied" if error else "invalid_oauth_callback")
        token_payload = exchange_authorization_code(code)
        access_token = str(token_payload["access_token"])
        refresh_token = str(token_payload["refresh_token"])
        scopes = granted_scopes(token_payload)
        profile = fetch_user_info(access_token, include_username="user.info.profile" in scopes)
        open_id = str(token_payload["open_id"])
        if str(profile.get("open_id")) != open_id:
            raise TikTokServiceError("tiktok_profile_mismatch", "TikTok profile verification failed.", 502)
        now = datetime.now(UTC)
        connection_value = TikTokConnection(
            id=str(uuid4()),
            user_id=user_id,
            open_id=open_id,
            union_id=str(profile["union_id"]) if profile.get("union_id") else None,
            username=profile.get("username"),
            display_name=str(profile["display_name"]),
            avatar_url=str(profile["avatar_url"]) if profile.get("avatar_url") else None,
            access_token_expires_at=token_expiry(token_payload, "expires_in"),
            refresh_token_expires_at=token_expiry(token_payload, "refresh_expires_in"),
            scopes=scopes,
            status="connected",
            connected_at=now,
            updated_at=now,
        )
        get_tiktok_repository().upsert_connection(
            connection_value,
            encrypted_access_token=encrypt_token(access_token),
            encrypted_refresh_token=encrypt_token(refresh_token),
        )
        return _frontend_redirect("connected")
    except TikTokServiceError as exc:
        return _frontend_redirect("error", exc.code)
    except TikTokRepositoryError:
        return _frontend_redirect("error", "tiktok_storage_unavailable")
    except HTTPException as exc:
        detail = exc.detail if isinstance(exc.detail, dict) else {}
        return _frontend_redirect("error", str(detail.get("code", "tiktok_connection_failed")))


@router.delete("/connection")
def disconnect(user: AuthenticatedUser = Depends(require_user)) -> dict:
    try:
        disconnected, encrypted_token = get_tiktok_repository().disconnect(user.id)
    except TikTokRepositoryError:
        raise _repository_error() from None
    if encrypted_token:
        try:
            revoke_access_token(decrypt_token(encrypted_token))
        except TikTokServiceError:
            # Local disconnection succeeds even if TikTok cannot revoke the token.
            pass
    return {"disconnected": disconnected}


@router.get("/creator-info")
def creator_info(user: AuthenticatedUser = Depends(require_user)) -> dict:
    connection_value = active_connection(user.id)
    try:
        return fetch_creator_info(access_token_for(connection_value))
    except TikTokServiceError as exc:
        raise _service_error(exc) from None


@router.get("/media")
def media(user: AuthenticatedUser = Depends(require_user)) -> dict:
    """List recent public videos for the authenticated creator."""
    connection_value = active_connection(user.id)
    try:
        videos = fetch_user_videos(access_token_for(connection_value))
    except TikTokServiceError as exc:
        raise _service_error(exc) from None
    return {
        "items": [
            {
                "id": str(item["id"]),
                "caption": str(item.get("video_description") or item.get("title") or "TikTok post"),
                "thumbnail_url": item.get("cover_image_url"),
                "permalink": item.get("share_url"),
                "published_at": item.get("create_time"),
                "likes": item.get("like_count"),
                "comments": item.get("comment_count"),
                "shares": item.get("share_count"),
                "views": item.get("view_count"),
            }
            for item in videos
            if item.get("id")
        ]
    }


@router.get("/tracked")
def tracked_posts(user: AuthenticatedUser = Depends(require_user), background_tasks: BackgroundTasks = None) -> dict:
    connection_value = stored_connection(user.id)
    try:
        items = (
            get_tiktok_repository().tracked_posts(user.id, connection_id=connection_value.id)
            if connection_value
            else []
        )
    except TikTokRepositoryError:
        raise _repository_error() from None
    can_refresh = background_tasks is not None and connection_value and connection_value.status == "connected"
    stale = _stale_tiktok_posts(items) if can_refresh else []
    if stale:
        background_tasks.add_task(_refresh_stale_tiktok_metrics, user.id)
    now = datetime.now(UTC)
    # The tracked feed is a single video format.
    ranks = rank_by_views(
        {
            item["id"]: item["views"]
            for item in items
            if item["views"] is not None and is_post_mature(item["published_at"], now)
        }
    )
    insight = build_account_insight(
        user.id,
        "tiktok",
        tiktok_insight_posts(items, now),
        connection_id=connection_value.id if connection_value else None,
    )
    if insight["insight_status"] == "pending" and can_refresh and not stale:
        background_tasks.add_task(refresh_account_insight, user.id, "tiktok")
    return {
        "items": [{**item, "rank": ranks.get(item["id"])} for item in items],
        **insight,
        "next_post_suggestion": " ".join(insight["insight"]["next_post_plan"]) if insight["insight"] else None,
        "next_post_suggestion_status": insight["insight_status"],
    }


def _stale_tiktok_posts(items: list[dict]) -> list[dict]:
    cutoff = datetime.now(UTC) - timedelta(minutes=15)
    return [item for item in items if item.get("metrics_updated_at") is None or item["metrics_updated_at"] < cutoff]


def _refresh_stale_tiktok_metrics(user_id: str) -> None:
    with _METRICS_REFRESH_LOCK:
        if user_id in _METRICS_REFRESH_USERS:
            return
        _METRICS_REFRESH_USERS.add(user_id)
    try:
        repository = get_tiktok_repository()
        connection_value = stored_connection(user_id)
        if not connection_value or connection_value.status != "connected":
            return
        stale = _stale_tiktok_posts(repository.tracked_posts(user_id, connection_id=connection_value.id))[:20]
        if not stale:
            return
        videos = fetch_videos_by_ids(
            access_token_for(connection_value),
            [item["video_id"] for item in stale],
        )
        by_id = {str(item.get("id")): item for item in videos if item.get("id")}
        for item in stale:
            if video := by_id.get(item["video_id"]):
                repository.refresh_tracked_post(user_id, item["id"], video, connection_id=connection_value.id)
    except (TikTokServiceError, TikTokRepositoryError, HTTPException):
        # Existing metrics remain available while the provider is unavailable.
        pass
    finally:
        refresh_account_insight(user_id, "tiktok")
        with _METRICS_REFRESH_LOCK:
            _METRICS_REFRESH_USERS.discard(user_id)


@router.post("/tracked")
def track_post(
    payload: TikTokTrackRequest,
    user: AuthenticatedUser = Depends(require_user),
    background_tasks: BackgroundTasks = None,
) -> dict:
    connection_value = active_connection(user.id)
    try:
        videos = fetch_user_videos(access_token_for(connection_value))
        video = next((item for item in videos if str(item.get("id")) == payload.video_id), None)
        if video is None:
            raise HTTPException(
                status_code=404, detail={"code": "tiktok_video_not_found", "message": "TikTok post was not found."}
            )
        post = get_tiktok_repository().track_post(user.id, video, connection_id=connection_value.id)
        if background_tasks is not None:
            background_tasks.add_task(refresh_account_insight, user.id, "tiktok")
        return post
    except TikTokServiceError as exc:
        raise _service_error(exc) from None
    except TikTokRepositoryError:
        raise _repository_error() from None


@router.get("/tracked/{tracked_id}", response_model=TikTokTrackedDetail)
def tracked_post(tracked_id: str, user: AuthenticatedUser = Depends(require_user)) -> dict:
    connection_value = stored_connection(user.id)
    try:
        repository = get_tiktok_repository()
        post = (
            repository.get_tracked_post(user.id, tracked_id, connection_id=connection_value.id)
            if connection_value
            else None
        )
    except TikTokRepositoryError:
        raise _repository_error() from None
    if post is None:
        raise HTTPException(
            status_code=404, detail={"code": "tiktok_tracked_post_not_found", "message": "TikTok post was not found."}
        )
    try:
        items = repository.tracked_posts(user.id, connection_id=connection_value.id)
    except TikTokRepositoryError:
        raise _repository_error() from None
    analysis = _tiktok_analysis(post, items, user_id=user.id)
    return {**post, "analysis": analysis}


@router.post("/tracked/{tracked_id}/refresh", response_model=TikTokTrackedDetail)
def refresh_tracked_post(
    tracked_id: str, user: AuthenticatedUser = Depends(require_user), background_tasks: BackgroundTasks = None
) -> dict:
    connection_value = active_connection(user.id)
    repository = get_tiktok_repository()
    try:
        stored = repository.get_tracked_post(user.id, tracked_id, connection_id=connection_value.id)
        if stored is None:
            raise HTTPException(
                status_code=404,
                detail={"code": "tiktok_tracked_post_not_found", "message": "TikTok post was not found."},
            )
        videos = fetch_videos_by_ids(access_token_for(connection_value), [stored["video_id"]])
        if not videos:
            raise HTTPException(
                status_code=404,
                detail={"code": "tiktok_video_not_found", "message": "TikTok post was not found."},
            )
        refreshed = repository.refresh_tracked_post(user.id, tracked_id, videos[0], connection_id=connection_value.id)
        if refreshed is None:
            raise HTTPException(
                status_code=404,
                detail={"code": "tiktok_tracked_post_not_found", "message": "TikTok post was not found."},
            )
        items = repository.tracked_posts(user.id, connection_id=connection_value.id)
        analysis = _tiktok_analysis(refreshed, items, user_id=user.id)
        if background_tasks is not None and (
            (analysis["summary_status"] == "pending" and analysis["summary_sections"] is not None)
            or analysis["comparison_feedback_status"] == "pending"
        ):
            background_tasks.add_task(refresh_tiktok_feedback, user.id, tracked_id, retry_template_fallback=True)
        if background_tasks is not None:
            background_tasks.add_task(refresh_account_insight, user.id, "tiktok")
        return {**refreshed, "analysis": analysis}
    except TikTokServiceError as exc:
        raise _service_error(exc) from None
    except TikTokRepositoryError:
        raise _repository_error() from None


@router.delete("/tracked/{tracked_id}")
def delete_tracked_post(
    tracked_id: str, user: AuthenticatedUser = Depends(require_user), background_tasks: BackgroundTasks = None
) -> dict:
    try:
        deleted = get_tiktok_repository().delete_tracked_post(user.id, tracked_id)
    except TikTokRepositoryError:
        raise _repository_error() from None
    if not deleted:
        raise HTTPException(
            status_code=404,
            detail={"code": "tiktok_tracked_post_not_found", "message": "TikTok post was not found."},
        )
    if background_tasks is not None:
        background_tasks.add_task(refresh_account_insight, user.id, "tiktok")
    return {"stopped": True}


@router.post("/publishing/status")
def publishing_status(payload: TikTokStatusRequest, user: AuthenticatedUser = Depends(require_user)) -> dict:
    connection_value = active_connection(user.id)
    try:
        data = fetch_publish_status(access_token_for(connection_value), payload.publish_id)
    except TikTokServiceError as exc:
        raise _service_error(exc) from None
    provider_status = str(data.get("status", ""))
    normalized = (
        "published"
        if provider_status == "PUBLISH_COMPLETE"
        else "failed"
        if provider_status == "FAILED"
        else "publishing"
    )
    return {
        "publish_id": payload.publish_id,
        "status": normalized,
        "provider_status": provider_status,
        "post_ids": data.get("publicaly_available_post_id") or [],
        "fail_reason": data.get("fail_reason") if normalized == "failed" else None,
    }


@router.get("/media/{token}", include_in_schema=False)
def provider_media(token: str) -> Response:
    try:
        object_name, mime_type = verify_media_token(token)
        body = download_private_bytes(object_name)
    except TikTokServiceError as exc:
        raise _service_error(exc) from None
    except OCIStorageConfigurationError:
        raise HTTPException(status_code=503, detail="TikTok media storage is unavailable.") from None
    except Exception:
        raise HTTPException(status_code=404, detail="TikTok media was not found.") from None
    return Response(
        content=body,
        media_type=mime_type,
        headers={"Cache-Control": "private, max-age=300", "X-Content-Type-Options": "nosniff"},
    )
