import base64
import hashlib
import hmac
import json
import logging
import os
import re
import secrets
import time
from datetime import UTC, datetime, timedelta
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode, urlparse
from urllib.request import Request, urlopen

from cryptography.fernet import Fernet, InvalidToken

from backend.storage.instagram_repository import (
    InstagramRepositoryError,
    get_instagram_repository,
)

LOGGER = logging.getLogger(__name__)

INSTAGRAM_AUTH_URL = "https://www.instagram.com/oauth/authorize"
INSTAGRAM_TOKEN_URL = "https://api.instagram.com/oauth/access_token"
INSTAGRAM_GRAPH_URL = "https://graph.instagram.com"
INSTAGRAM_REFRESH_PATH = "/refresh_access_token"
INSTAGRAM_SCOPES = (
    "instagram_business_basic",
    "instagram_business_manage_insights",
    "instagram_business_content_publish",
)


def instagram_comment_ingestion_enabled(user_id: str | None = None, instagram_user_id: str | None = None) -> bool:
    if os.getenv("POSTBRIDGE_INSTAGRAM_COMMENTS_ENABLED", "false").strip().lower() in {"1", "true", "yes", "on"}:
        return True
    allowed = {
        value.strip()
        for value in os.getenv("POSTBRIDGE_INSTAGRAM_COMMENT_ACCOUNT_ALLOWLIST", "").split(",")
        if value.strip()
    }
    return bool(allowed.intersection({value for value in (user_id, instagram_user_id) if value}))


def instagram_scopes(user_id: str | None = None, instagram_user_id: str | None = None) -> tuple[str, ...]:
    return INSTAGRAM_SCOPES + (
        ("instagram_business_manage_comments",)
        if instagram_comment_ingestion_enabled(user_id, instagram_user_id)
        else ()
    )


def granted_instagram_scopes(token_payload: dict[str, Any]) -> tuple[str, ...]:
    """Return only permissions Meta says were granted during the code exchange."""
    raw = token_payload.get("permissions")
    if isinstance(raw, str):
        values = raw.split(",")
    elif isinstance(raw, list):
        values = raw
    else:
        values = []
    granted: list[str] = []
    for value in values:
        permission = str(value).strip()
        if permission and permission not in granted:
            granted.append(permission)
    return tuple(granted)


class InstagramServiceError(Exception):
    def __init__(self, code: str, message: str, status_code: int = 502, retry_after_seconds: int | None = None):
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = status_code
        self.retry_after_seconds = retry_after_seconds


def _required_env(name: str) -> str:
    value = os.getenv(name)
    if not value:
        raise InstagramServiceError(
            "instagram_not_configured",
            f"Missing required Instagram configuration: {name}.",
            503,
        )
    return value


def instagram_configured() -> bool:
    required = (
        "POSTBRIDGE_INSTAGRAM_CLIENT_ID",
        "POSTBRIDGE_INSTAGRAM_CLIENT_SECRET",
        "POSTBRIDGE_INSTAGRAM_REDIRECT_URI",
        "POSTBRIDGE_INSTAGRAM_APP_RETURN_URI",
        "POSTBRIDGE_TOKEN_ENCRYPTION_KEY",
        "POSTBRIDGE_OAUTH_STATE_SECRET",
    )
    return all(os.getenv(name) for name in required)


def instagram_app_return_uri(requested_uri: str | None = None) -> str:
    """Return the single server-controlled mobile OAuth destination.

    A caller may supply a URI only for equality validation. It can never select an
    arbitrary destination, which keeps the callback from becoming an open redirect.
    """
    configured = _required_env("POSTBRIDGE_INSTAGRAM_APP_RETURN_URI")
    parsed = urlparse(configured)
    if parsed.scheme not in {"postbridge", "creatormind"} or parsed.netloc != "instagram-connected":
        raise InstagramServiceError(
            "instagram_invalid_app_return_uri",
            "Instagram mobile return URI is not configured safely.",
            503,
        )
    if requested_uri is not None and requested_uri != configured:
        raise InstagramServiceError(
            "instagram_return_uri_not_allowed",
            "Instagram mobile return URI is not allowed.",
            400,
        )
    return configured


def build_app_return_url(status: str, code: str | None = None, client: str = "mobile") -> str:
    query = {"status": status}
    if code:
        query["code"] = code
    if client == "web":
        frontend = _required_env("FRONTEND_BASE_URL").rstrip("/")
        web_query = {"instagram": status}
        if code:
            web_query["code"] = code
        return f"{frontend}/dashboard?{urlencode(web_query)}"
    return f"{instagram_app_return_uri()}?{urlencode(query)}"


def create_oauth_state(user_id: str, lifetime_seconds: int = 600, client: str = "mobile") -> str:
    if client not in {"mobile", "web"}:
        raise InstagramServiceError("instagram_invalid_client", "Instagram connection client is invalid.", 400)
    now = datetime.now(UTC)
    expires_at = now + timedelta(seconds=lifetime_seconds)
    payload = {
        "user_id": user_id,
        "nonce": secrets.token_urlsafe(18),
        "exp": int(expires_at.timestamp()),
        "client": client,
    }
    encoded = base64.urlsafe_b64encode(json.dumps(payload, separators=(",", ":")).encode()).rstrip(b"=")
    signature = hmac.new(
        _required_env("POSTBRIDGE_OAUTH_STATE_SECRET").encode(),
        encoded,
        hashlib.sha256,
    ).digest()
    try:
        get_instagram_repository().create_oauth_state(payload["nonce"], user_id, expires_at)
    except InstagramRepositoryError:
        raise InstagramServiceError(
            "instagram_storage_unavailable",
            "Instagram connection storage is unavailable.",
            503,
        ) from None
    return f"{encoded.decode()}.{base64.urlsafe_b64encode(signature).rstrip(b'=').decode()}"


def consume_oauth_state_context(state: str) -> tuple[str, str]:
    try:
        encoded, supplied_signature = state.split(".", 1)
        expected = hmac.new(
            _required_env("POSTBRIDGE_OAUTH_STATE_SECRET").encode(),
            encoded.encode(),
            hashlib.sha256,
        ).digest()
        supplied = base64.urlsafe_b64decode(supplied_signature + "=" * (-len(supplied_signature) % 4))
        if not hmac.compare_digest(expected, supplied):
            raise ValueError
        payload = json.loads(base64.urlsafe_b64decode(encoded + "=" * (-len(encoded) % 4)))
        nonce = str(payload["nonce"])
        if int(payload["exp"]) < int(time.time()):
            raise ValueError
        expected_user_id = str(payload["user_id"])
        try:
            stored_user_id = get_instagram_repository().consume_oauth_state(nonce, datetime.now(UTC))
        except InstagramRepositoryError:
            raise InstagramServiceError(
                "instagram_storage_unavailable",
                "Instagram connection storage is unavailable.",
                503,
            ) from None
        if stored_user_id != expected_user_id:
            raise ValueError
        client = str(payload.get("client", "mobile"))
        if client not in {"mobile", "web"}:
            raise ValueError
        return expected_user_id, client
    except InstagramServiceError:
        raise
    except (KeyError, TypeError, ValueError, json.JSONDecodeError) as exc:
        raise InstagramServiceError(
            "invalid_oauth_state",
            "Instagram connection request is invalid or expired.",
            400,
        ) from exc


def consume_oauth_state(state: str) -> str:
    return consume_oauth_state_context(state)[0]


def build_authorization_url(state: str, user_id: str | None = None) -> str:
    return (
        INSTAGRAM_AUTH_URL
        + "?"
        + urlencode(
            {
                "client_id": _required_env("POSTBRIDGE_INSTAGRAM_CLIENT_ID"),
                "redirect_uri": _required_env("POSTBRIDGE_INSTAGRAM_REDIRECT_URI"),
                "response_type": "code",
                "scope": ",".join(instagram_scopes(user_id)),
                "state": state,
            }
        )
    )


PUBLISH_FAILURE_MESSAGES = {
    "container_create": "Instagram couldn’t prepare your media. Check the file format and size, then try again.",
    "container_poll": "Instagram couldn’t process the video. Try uploading the video again.",
    "media_publish": "Instagram couldn’t confirm publication. Check your Instagram profile before trying again.",
    "media_details": "Instagram may have published your post. Check your Instagram profile before trying again.",
}


def _graph_error_number(value: object) -> int | None:
    if type(value) is int or (isinstance(value, str) and re.fullmatch(r"[0-9]{1,10}", value)):
        return int(value)
    return None


def _publish_http_error(
    stage: str, status: int, error_code: int | None, retry_after: int | None
) -> InstagramServiceError:
    if stage == "media_details":
        return InstagramServiceError("instagram_publish_unconfirmed", PUBLISH_FAILURE_MESSAGES[stage])
    if error_code == 190:
        return InstagramServiceError("instagram_token_invalid", "Reconnect Instagram before publishing again.", 401)
    if error_code in {10, 200}:
        return InstagramServiceError(
            "instagram_permission_required", "Reconnect Instagram and grant permission to publish content.", 403
        )
    if status == 429 or error_code in {4, 17, 32, 613}:
        return InstagramServiceError(
            "instagram_rate_limited", "Instagram is limiting publishing requests. Try again later.", 429, retry_after
        )
    return InstagramServiceError("instagram_publish_failed", PUBLISH_FAILURE_MESSAGES[stage])


def _require_publish_id(payload: dict[str, Any], stage: str) -> str:
    value = payload.get("id")
    if isinstance(value, str) and value:
        return value
    LOGGER.warning("instagram_graph_publish_failed stage=%s reason=missing_id", stage)
    raise InstagramServiceError("instagram_publish_failed", PUBLISH_FAILURE_MESSAGES[stage])


def _request_json(
    method: str,
    url: str,
    *,
    form: dict[str, str] | None = None,
    query: dict[str, str] | None = None,
    publish_stage: str | None = None,
) -> dict[str, Any]:
    if query:
        url = f"{url}?{urlencode(query)}"
    body = urlencode(form).encode() if form else None
    request = Request(url, data=body, method=method)
    if form:
        request.add_header("Content-Type", "application/x-www-form-urlencoded")
    try:
        with urlopen(request, timeout=15) as response:
            payload = json.loads(response.read().decode("utf-8"))
    except HTTPError as exc:
        headers = exc.headers or {}
        retry_after = None
        try:
            retry_after = int(headers.get("Retry-After", ""))
        except (TypeError, ValueError):
            pass
        provider_error = {}
        try:
            error_payload = json.loads(exc.read().decode("utf-8"))
            candidate = error_payload.get("error")
            if isinstance(candidate, dict):
                provider_error = candidate
        except (AttributeError, UnicodeDecodeError, json.JSONDecodeError):
            pass
        error_code = _graph_error_number(provider_error.get("code"))
        if publish_stage:
            trace_id = provider_error.get("fbtrace_id") or headers.get("x-fb-trace-id")
            LOGGER.warning(
                "instagram_graph_publish_failed stage=%s http_status=%s error_code=%s error_subcode=%s fbtrace_id=%s",
                publish_stage,
                exc.code,
                error_code,
                _graph_error_number(provider_error.get("error_subcode")),
                trace_id if isinstance(trace_id, str) and re.fullmatch(r"[A-Za-z0-9_-]{8,40}", trace_id) else None,
            )
            raise _publish_http_error(publish_stage, exc.code, error_code, retry_after) from None
        if error_code == 190:
            raise InstagramServiceError(
                "instagram_token_invalid",
                "Instagram authorization is no longer valid.",
                401,
            ) from None
        if exc.code == 429 or error_code in {4, 17, 32, 613}:
            raise InstagramServiceError(
                "instagram_rate_limited",
                "Instagram is temporarily rate limiting insight requests.",
                429,
                retry_after_seconds=retry_after,
            ) from None
        if error_code in {10, 200}:
            raise InstagramServiceError(
                "instagram_permission_required",
                "Instagram insight permission is required.",
                403,
            ) from None
        if exc.code == 404:
            raise InstagramServiceError(
                "instagram_media_unavailable",
                "This Instagram post is no longer accessible.",
                404,
            ) from None
        if exc.code < 500:
            raise InstagramServiceError(
                "instagram_request_rejected",
                "Instagram did not provide this field for the post.",
                400,
            ) from None
        raise InstagramServiceError(
            "instagram_upstream_error",
            "Instagram could not complete the request.",
            502,
        ) from None
    except (URLError, TimeoutError, json.JSONDecodeError, OSError) as exc:
        if publish_stage:
            LOGGER.warning("instagram_graph_publish_failed stage=%s exception=%s", publish_stage, type(exc).__name__)
            raise InstagramServiceError("instagram_upstream_error", PUBLISH_FAILURE_MESSAGES[publish_stage]) from None
        raise InstagramServiceError(
            "instagram_upstream_error",
            "Instagram could not complete the request.",
            502,
        ) from None
    if not isinstance(payload, dict):
        if publish_stage:
            LOGGER.warning("instagram_graph_publish_failed stage=%s reason=invalid_response", publish_stage)
            raise InstagramServiceError("instagram_upstream_error", PUBLISH_FAILURE_MESSAGES[publish_stage])
        raise InstagramServiceError(
            "instagram_upstream_error",
            "Instagram returned an invalid response.",
            502,
        )
    return payload


def _token_from_payload(payload: dict[str, Any], error_code: str) -> str:
    token = payload.get("access_token")
    if not isinstance(token, str) or not token:
        raise InstagramServiceError(
            error_code,
            "Instagram token exchange failed.",
            502,
        )
    return token


def exchange_authorization_code(code: str) -> dict[str, Any]:
    payload = _request_json(
        "POST",
        INSTAGRAM_TOKEN_URL,
        form={
            "client_id": _required_env("POSTBRIDGE_INSTAGRAM_CLIENT_ID"),
            "client_secret": _required_env("POSTBRIDGE_INSTAGRAM_CLIENT_SECRET"),
            "grant_type": "authorization_code",
            "redirect_uri": _required_env("POSTBRIDGE_INSTAGRAM_REDIRECT_URI"),
            "code": code,
        },
    )
    _token_from_payload(payload, "instagram_short_token_exchange_failed")
    return payload


def exchange_long_lived_token(short_lived_token: str) -> dict[str, Any]:
    payload = _request_json(
        "GET",
        f"{INSTAGRAM_GRAPH_URL}/access_token",
        query={
            "grant_type": "ig_exchange_token",
            "client_secret": _required_env("POSTBRIDGE_INSTAGRAM_CLIENT_SECRET"),
            "access_token": short_lived_token,
        },
    )
    _token_from_payload(payload, "instagram_long_token_exchange_failed")
    return payload


def refresh_long_lived_token(long_lived_token: str) -> dict[str, Any]:
    """Refresh a valid long-lived Instagram token.

    This is an on-demand interface only. A future durable scheduler should invoke it
    before expiry (target: seven days before ``token_expires_at``), persist the new
    encrypted token atomically, and retry transient failures without duplicate jobs.
    """
    payload = _request_json(
        "GET",
        f"{INSTAGRAM_GRAPH_URL}{INSTAGRAM_REFRESH_PATH}",
        query={
            "grant_type": "ig_refresh_token",
            "access_token": long_lived_token,
        },
    )
    _token_from_payload(payload, "instagram_token_refresh_failed")
    return payload


def fetch_instagram_profile(access_token: str) -> dict[str, Any]:
    fields = "id,username,account_type,media_count"
    url = f"{INSTAGRAM_GRAPH_URL}/me"
    try:
        payload = _request_json(
            "GET", url, query={"fields": f"{fields},profile_picture_url", "access_token": access_token}
        )
    except InstagramServiceError as exc:
        if exc.code not in {"instagram_request_rejected", "instagram_permission_required"}:
            raise
        payload = _request_json("GET", url, query={"fields": fields, "access_token": access_token})
    if not payload.get("id") or not payload.get("username"):
        raise InstagramServiceError(
            "instagram_profile_failed",
            "Instagram profile could not be loaded.",
            502,
        )
    return payload


def fetch_instagram_media(access_token: str) -> list[dict[str, Any]]:
    payload = _request_json(
        "GET",
        f"{INSTAGRAM_GRAPH_URL}/me/media",
        query={
            "fields": "id,caption,media_type,media_url,permalink,thumbnail_url,timestamp",
            "access_token": access_token,
        },
    )
    items = payload.get("data")
    if not isinstance(items, list):
        raise InstagramServiceError(
            "instagram_media_failed",
            "Instagram media could not be loaded.",
            502,
        )
    return [item for item in items if isinstance(item, dict)]


def fetch_instagram_comments(access_token: str, instagram_media_id: str) -> list[dict[str, Any]]:
    """Fetch comment text and counts without requesting or returning usernames."""

    def privacy_safe_comment(value: dict[str, Any]) -> dict[str, Any]:
        author = value.get("from") if isinstance(value.get("from"), dict) else {}
        return {
            "id": value.get("id"),
            "text": value.get("text"),
            "like_count": value.get("like_count"),
            "timestamp": value.get("timestamp"),
            # The provider ID is used in memory only to identify the creator's replies.
            "from": {"id": author.get("id")},
        }

    result: list[dict[str, Any]] = []
    next_url: str | None = f"{INSTAGRAM_GRAPH_URL}/{instagram_media_id}/comments"
    query: dict[str, str] | None = {
        "fields": "id,text,like_count,timestamp,from",
        "limit": "100",
        "access_token": access_token,
    }
    # Meta uses cursor pagination for this edge. Bound the backfill so one user
    # action cannot fan out into an unbounded number of provider calls.
    for _ in range(5):
        if not next_url:
            break
        payload = _request_json("GET", next_url, query=query)
        query = None
        data = payload.get("data")
        if not isinstance(data, list):
            raise InstagramServiceError("instagram_comments_failed", "Instagram comments could not be loaded.", 502)
        result.extend(privacy_safe_comment(value) for value in data if isinstance(value, dict))
        paging = payload.get("paging") if isinstance(payload.get("paging"), dict) else {}
        candidate = paging.get("next")
        next_url = candidate if isinstance(candidate, str) and candidate.startswith(f"{INSTAGRAM_GRAPH_URL}/") else None
    return result


def publish_instagram_image(
    access_token: str,
    instagram_user_id: str,
    image_url: str,
    caption: str,
) -> dict[str, Any]:
    """Publish one provider-readable JPEG through Instagram's official API."""
    container = _request_json(
        "POST",
        f"{INSTAGRAM_GRAPH_URL}/{instagram_user_id}/media",
        form={"image_url": image_url, "caption": caption, "access_token": access_token},
        publish_stage="container_create",
    )
    container_id = _require_publish_id(container, "container_create")
    published = _request_json(
        "POST",
        f"{INSTAGRAM_GRAPH_URL}/{instagram_user_id}/media_publish",
        form={"creation_id": container_id, "access_token": access_token},
        publish_stage="media_publish",
    )
    media_id = _require_publish_id(published, "media_publish")
    return _request_json(
        "GET",
        f"{INSTAGRAM_GRAPH_URL}/{media_id}",
        query={
            "fields": "id,caption,media_type,media_url,permalink,thumbnail_url,timestamp",
            "access_token": access_token,
        },
        publish_stage="media_details",
    )


def publish_instagram_reel(
    access_token: str,
    instagram_user_id: str,
    video_url: str,
    caption: str,
    *,
    status_attempts: int = 10,
    status_interval_seconds: float = 10,
) -> dict[str, Any]:
    """Create, wait for, and publish one provider-readable short video as a Reel."""
    container = _request_json(
        "POST",
        f"{INSTAGRAM_GRAPH_URL}/{instagram_user_id}/media",
        form={
            "media_type": "REELS",
            "video_url": video_url,
            "caption": caption,
            "access_token": access_token,
        },
        publish_stage="container_create",
    )
    container_id = _require_publish_id(container, "container_create")

    for attempt in range(max(1, status_attempts)):
        status_payload = _request_json(
            "GET",
            f"{INSTAGRAM_GRAPH_URL}/{container_id}",
            query={"fields": "status_code", "access_token": access_token},
            publish_stage="container_poll",
        )
        status_code = str(status_payload.get("status_code") or "").upper()
        if status_code == "FINISHED":
            break
        if status_code in {"ERROR", "EXPIRED"}:
            LOGGER.warning("instagram_graph_publish_failed stage=container_poll container_status=%s", status_code)
            raise InstagramServiceError("instagram_video_processing_failed", PUBLISH_FAILURE_MESSAGES["container_poll"])
        if attempt + 1 < max(1, status_attempts):
            time.sleep(max(0, status_interval_seconds))
    else:
        LOGGER.warning("instagram_graph_publish_failed stage=container_poll reason=timeout")
        raise InstagramServiceError(
            "instagram_video_processing_timeout",
            "Instagram is still processing the video. Try publishing it again in a few minutes.",
            504,
        )

    published = _request_json(
        "POST",
        f"{INSTAGRAM_GRAPH_URL}/{instagram_user_id}/media_publish",
        form={"creation_id": container_id, "access_token": access_token},
        publish_stage="media_publish",
    )
    media_id = _require_publish_id(published, "media_publish")
    return _request_json(
        "GET",
        f"{INSTAGRAM_GRAPH_URL}/{media_id}",
        query={
            "fields": "id,caption,media_type,media_url,permalink,thumbnail_url,timestamp",
            "access_token": access_token,
        },
        publish_stage="media_details",
    )


def fetch_instagram_media_insights(
    access_token: str,
    instagram_media_id: str,
    media_type: str | None = None,
) -> dict[str, Any]:
    """Fetch the metrics supported for a media item without fabricating missing values."""
    metrics: dict[str, Any] = {}
    status = {
        name: "unavailable"
        for name in (
            "likes",
            "comments",
            "reach",
            "saves",
            "shares",
            "views",
            "average_watch_time_ms",
            "total_watch_time_ms",
        )
    }
    retryable_codes = {"instagram_token_invalid", "instagram_rate_limited", "instagram_upstream_error"}
    try:
        basic = _request_json(
            "GET",
            f"{INSTAGRAM_GRAPH_URL}/{instagram_media_id}",
            query={"fields": "like_count,comments_count", "access_token": access_token},
        )
        if isinstance(basic.get("like_count"), int):
            metrics["likes"] = basic["like_count"]
            status["likes"] = "available"
        if isinstance(basic.get("comments_count"), int):
            metrics["comments"] = basic["comments_count"]
            status["comments"] = "available"
    except InstagramServiceError as exc:
        if exc.code in retryable_codes:
            raise
        value = "permission_required" if exc.code == "instagram_permission_required" else "unavailable"
        status["likes"] = value
        status["comments"] = value

    def metric_value(metric: dict[str, Any]) -> int | None:
        value = metric.get("total_value", {}).get("value") if isinstance(metric.get("total_value"), dict) else None
        if value is None and isinstance(metric.get("values"), list) and metric["values"]:
            first = metric["values"][0]
            value = first.get("value") if isinstance(first, dict) else None
        return int(value) if isinstance(value, (int, float)) else None

    def set_batch_values(payload: dict[str, Any], expected: dict[str, str]) -> None:
        data = payload.get("data")
        if not isinstance(data, list):
            return
        for item in data:
            if not isinstance(item, dict):
                continue
            upstream_name = item.get("name")
            local_name = expected.get(str(upstream_name))
            value = metric_value(item)
            if local_name and value is not None:
                metrics[local_name] = value
                status[local_name] = "available"

    def fetch_one(upstream_name: str, local_name: str) -> None:
        try:
            payload = _request_json(
                "GET",
                f"{INSTAGRAM_GRAPH_URL}/{instagram_media_id}/insights",
                query={"metric": upstream_name, "access_token": access_token},
            )
            data = payload.get("data")
            if isinstance(data, list) and data:
                metric = data[0] if isinstance(data[0], dict) else {}
                value = metric_value(metric)
                if value is not None:
                    metrics[local_name] = value
                    status[local_name] = "available"
        except InstagramServiceError as exc:
            if exc.code in retryable_codes:
                raise
            status[local_name] = "permission_required" if exc.code == "instagram_permission_required" else "unavailable"

    media_kind = (media_type or "").upper()
    # Instagram Login exposes lifetime media insights as one comma-separated
    # request.  The exact set is limited to documented metrics per media type;
    # an unknown VIDEO may be a reel, so we optimistically request reel watch
    # metrics and retain the per-metric fallback if Meta rejects that batch.
    if media_kind == "STORY":
        requested = {"views": "views", "reach": "reach", "shares": "shares"}
    else:
        requested = {
            "views": "views",
            "reach": "reach",
            "saved": "saves",
            "shares": "shares",
            "comments": "comments",
        }
        if media_kind in {"REELS", "VIDEO"}:
            requested.update(
                {
                    "ig_reels_avg_watch_time": "average_watch_time_ms",
                    "ig_reels_video_view_total_time": "total_watch_time_ms",
                }
            )
    try:
        batch = _request_json(
            "GET",
            f"{INSTAGRAM_GRAPH_URL}/{instagram_media_id}/insights",
            query={"metric": ",".join(requested), "access_token": access_token},
        )
        set_batch_values(batch, requested)
    except InstagramServiceError as exc:
        if exc.code in retryable_codes:
            raise
        # A single unsupported metric makes Meta reject an otherwise valid
        # batch.  Fall back to the historical per-metric requests so the
        # availability semantics remain stable for every supported value.
        for upstream_name, local_name in requested.items():
            fetch_one(upstream_name, local_name)
    metrics["_metric_status"] = status
    metrics["_media_type"] = (media_type or "UNKNOWN").upper()
    if not any(isinstance(metrics.get(name), int) for name in status):
        if "permission_required" in status.values():
            raise InstagramServiceError(
                "instagram_permission_required", "Instagram insight permission is required.", 403
            )
        raise InstagramServiceError(
            "instagram_media_unavailable",
            "This Instagram post is no longer accessible or has no available insights.",
            404,
        )
    return metrics


def encrypt_access_token(token: str) -> str:
    key = _required_env("POSTBRIDGE_TOKEN_ENCRYPTION_KEY")
    try:
        return Fernet(key.encode()).encrypt(token.encode()).decode()
    except (ValueError, TypeError) as exc:
        raise InstagramServiceError(
            "instagram_not_configured",
            "Instagram token encryption is not configured.",
            503,
        ) from exc


def decrypt_access_token(encrypted_token: str) -> str:
    key = _required_env("POSTBRIDGE_TOKEN_ENCRYPTION_KEY")
    try:
        return Fernet(key.encode()).decrypt(encrypted_token.encode()).decode()
    except (InvalidToken, ValueError, TypeError) as exc:
        raise InstagramServiceError(
            "connection_expired",
            "Instagram connection has expired.",
            401,
        ) from exc


def token_expiry(payload: dict[str, Any]) -> datetime | None:
    expires_in = payload.get("expires_in")
    if not isinstance(expires_in, (int, float)):
        return None
    return datetime.fromtimestamp(time.time() + float(expires_in), UTC)


def engagement_rate(metrics: dict[str, Any]) -> float | None:
    """Return observed interactions / reach, excluding unavailable components.

    At least one actual interaction count and a positive reach value are required.
    Missing values are never converted to zero.
    """
    reach = metrics.get("reach")
    if not isinstance(reach, (int, float)) or reach <= 0:
        return None
    values = [metrics.get(name) for name in ("likes", "comments", "saves", "shares")]
    available = [value for value in values if isinstance(value, (int, float))]
    if not available:
        return None
    interactions = sum(available)
    return round(interactions / reach * 100, 2)


def safe_raw_metrics(metrics: dict[str, Any]) -> dict[str, Any]:
    allowed = {
        "likes",
        "comments",
        "saves",
        "shares",
        "reach",
        "views",
        "impressions",
        "average_watch_time_ms",
        "total_watch_time_ms",
    }
    return {key: value for key, value in metrics.items() if key in allowed}


def aggregate_seven_days(media: list[Any], snapshots: list[Any], now: datetime | None = None) -> dict[str, Any]:
    current = now or datetime.now(UTC)
    start_timestamp = current.timestamp() - 7 * 24 * 60 * 60
    recent_media = [
        item
        for item in media
        if item.published_at.replace(tzinfo=item.published_at.tzinfo or UTC).timestamp() >= start_timestamp
    ]
    latest: dict[str, Any] = {}
    for snapshot in snapshots:
        if snapshot.media_id in {item.id for item in recent_media} and (
            snapshot.media_id not in latest or snapshot.captured_at > latest[snapshot.media_id].captured_at
        ):
            latest[snapshot.media_id] = snapshot
    totals: dict[str, int | None] = {name: 0 for name in ("reach", "views", "likes", "comments", "saves", "shares")}
    for name in totals:
        values = [getattr(item, name) for item in latest.values() if getattr(item, name) is not None]
        totals[name] = sum(values) if values else None
    totals["engagement_rate"] = engagement_rate(totals)
    return {
        "period": "7d",
        "start": datetime.fromtimestamp(start_timestamp, UTC).isoformat(),
        "end": current.isoformat(),
        "posts": len(recent_media),
        "metrics": totals,
    }
