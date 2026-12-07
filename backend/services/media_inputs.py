"""Safe, bounded media loading for multimodal model inputs."""

from __future__ import annotations

import logging
import os
import struct
from dataclasses import dataclass
from io import BytesIO
from typing import Any
from urllib.parse import urlparse
from urllib.request import HTTPRedirectHandler, Request, build_opener, urlopen

from PIL import Image, ImageOps

LOGGER = logging.getLogger("postbridge.feedback")
VIDEO_LIMIT_SECONDS = 60
VIDEO_TYPES = {"VIDEO", "REELS"}
IMAGE_TYPES = {"IMAGE", "CAROUSEL_ALBUM"}
TIKTOK_COVER_DOMAINS = ("tiktokcdn.com", "tiktokcdn-us.com", "tiktokcdn-eu.com")
MAX_TIKTOK_COVER_BYTES = 5 * 1024 * 1024
MAX_TIKTOK_COVER_PIXELS = 16_000_000


@dataclass(frozen=True)
class InstagramMediaInput:
    data: bytes | None = None
    mime_type: str | None = None
    end_offset_seconds: int | None = None
    reason: str | None = None
    duration_seconds: float | None = None


def tiktok_cover_path(url: str | None) -> str:
    try:
        parsed = urlparse(url or "")
        host = parsed.hostname or ""
        if (
            parsed.scheme == "https"
            and parsed.username is None
            and parsed.port in (None, 443)
            and any(host == domain or host.endswith(f".{domain}") for domain in TIKTOK_COVER_DOMAINS)
        ):
            return parsed.path
    except ValueError:
        pass
    return ""


class _TikTokCoverRedirect(HTTPRedirectHandler):
    def redirect_request(self, request, fp, code, message, headers, newurl):
        if tiktok_cover_path(newurl):
            return super().redirect_request(request, fp, code, message, headers, newurl)
        return None


def load_tiktok_cover(url: str | None) -> InstagramMediaInput:
    if not url or not tiktok_cover_path(url):
        return InstagramMediaInput(reason="cover_unavailable")
    try:
        request = Request(url, headers={"User-Agent": "PostBridge/1.0", "Accept": "image/jpeg, image/png, image/webp"})
        with build_opener(_TikTokCoverRedirect()).open(request, timeout=8) as response:
            data = response.read(MAX_TIKTOK_COVER_BYTES + 1)
        if len(data) > MAX_TIKTOK_COVER_BYTES:
            return InstagramMediaInput(reason="too_large")
        with Image.open(BytesIO(data), formats=("JPEG", "PNG", "WEBP")) as image:
            if image.width * image.height > MAX_TIKTOK_COVER_PIXELS:
                return InstagramMediaInput(reason="too_large")
            still = ImageOps.exif_transpose(image)
            still.thumbnail((1440, 1440))
            output = BytesIO()
            still.convert("RGB").save(output, format="JPEG", quality=90)
        return InstagramMediaInput(output.getvalue(), "image/jpeg")
    except (OSError, ValueError, Image.DecompressionBombError):
        return InstagramMediaInput(reason="download_failed")


def instagram_media_url(media: Any) -> str | None:
    if str(getattr(media, "media_type", "") or "").upper() in VIDEO_TYPES:
        return getattr(media, "media_url", None)
    return getattr(media, "thumbnail_url", None) or getattr(media, "media_url", None)


def _download_media(media: Any) -> InstagramMediaInput:
    media_type = str(getattr(media, "media_type", "") or "").upper()
    if media_type not in VIDEO_TYPES | IMAGE_TYPES:
        return InstagramMediaInput(reason="unsupported_type")
    is_video = media_type in VIDEO_TYPES
    url = instagram_media_url(media)
    if not url:
        return InstagramMediaInput(reason="missing_media_url" if is_video else "download_failed")

    parsed = urlparse(str(url))
    hostname = (parsed.hostname or "").lower()
    allowed_host = hostname == "instagram.com" or hostname.endswith(
        (".instagram.com", ".cdninstagram.com", ".fbcdn.net")
    )
    if parsed.scheme != "https" or not allowed_host:
        return InstagramMediaInput(reason="download_failed")

    maximum = int(os.getenv("POSTBRIDGE_FEEDBACK_MEDIA_BYTES", str(30 * 1024 * 1024)))
    timeout = max(1, int(os.getenv("POSTBRIDGE_FEEDBACK_MEDIA_TIMEOUT_SECONDS", "8")))
    request = Request(str(url), headers={"User-Agent": "PostBridge/1.0"})
    try:
        with urlopen(request, timeout=timeout) as response:
            content_type = str(response.headers.get("Content-Type") or "").split(";", 1)[0].lower()
            allowed_types = (
                {"video/mp4", "video/webm", "video/quicktime"}
                if is_video
                else {"image/jpeg", "image/png", "image/webp"}
            )
            if content_type not in allowed_types:
                return InstagramMediaInput(reason="unsupported_type")
            length = response.headers.get("Content-Length")
            if length and int(length) > maximum:
                return InstagramMediaInput(reason="too_large")
            content = response.read(maximum + 1)
    except (OSError, ValueError):
        return InstagramMediaInput(reason="download_failed")

    if len(content) > maximum:
        return InstagramMediaInput(reason="too_large")
    if not content:
        return InstagramMediaInput(reason="download_failed")
    return InstagramMediaInput(data=content, mime_type=content_type)


def _box(data: bytes, start: int, end: int, name: bytes) -> tuple[int, int] | None:
    while start + 8 <= end:
        size, kind = struct.unpack_from(">I4s", data, start)
        header = 8
        if size == 1:
            header = 16
            if start + header > end:
                return None
            size = struct.unpack_from(">Q", data, start + 8)[0]
        elif size == 0:
            size = end - start
        if size < header or start + size > end:
            return None
        if kind == name:
            return start + header, start + size
        start += size
    return None


def mp4_duration_seconds(data: bytes) -> float | None:
    """Read the movie duration from an ISO BMFF movie header."""
    movie = _box(data, 0, len(data), b"moov")
    header = _box(data, *movie, b"mvhd") if movie else None
    if not header:
        return None
    start, end = header
    if start + 20 <= end and data[start] == 0:
        scale, duration = struct.unpack_from(">II", data, start + 12)
        unknown = 0xFFFFFFFF
    elif start + 32 <= end and data[start] == 1:
        scale, duration = struct.unpack_from(">IQ", data, start + 20)
        unknown = 0xFFFFFFFFFFFFFFFF
    else:
        return None
    return duration / scale if scale and 0 < duration < unknown else None


def unavailable_media(
    tracked_post_id: str, reason: str, *, duration_seconds: float | None = None
) -> InstagramMediaInput:
    LOGGER.info("instagram_feedback_media_unavailable tracked_post_id=%s reason=%s", tracked_post_id, reason)
    return InstagramMediaInput(reason=reason, duration_seconds=duration_seconds)


def load_instagram_media_input(
    media: Any, tracked_post_id: str, *, supports_clipping: bool, consented: bool
) -> InstagramMediaInput:
    if not consented:
        return unavailable_media(tracked_post_id, "no_consent")
    result = _download_media(media)
    if result.reason:
        return unavailable_media(tracked_post_id, result.reason)
    # IG Media has no duration field. Inspect the downloaded MP4/QuickTime container.
    if result.data and result.mime_type in {"video/mp4", "video/quicktime"}:
        duration = mp4_duration_seconds(result.data)
        if duration is not None and duration > VIDEO_LIMIT_SECONDS:
            if not supports_clipping:
                return unavailable_media(tracked_post_id, "too_long", duration_seconds=duration)
            return InstagramMediaInput(result.data, result.mime_type, VIDEO_LIMIT_SECONDS, duration_seconds=duration)
        return InstagramMediaInput(result.data, result.mime_type, duration_seconds=duration)
    return result
