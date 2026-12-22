"""Calculate Instagram's estimated average fraction of video watched."""

from math import isfinite

from pydantic import BaseModel

INSTAGRAM_VIDEO_TYPES = {"REELS", "VIDEO"}
STRONG_WATCH_RATIO_PCT = 60


class InstagramVideoWatch(BaseModel):
    average_watch_seconds: float | None
    duration_seconds: float | None
    estimated_watch_pct: float | None
    includes_replays: bool


def _nonnegative(value: object) -> float | None:
    if isinstance(value, (int, float)) and not isinstance(value, bool) and isfinite(value) and value >= 0:
        return float(value)
    return None


def estimate_instagram_video_watch(metrics: dict, duration_seconds: float | None) -> InstagramVideoWatch:
    duration = _nonnegative(duration_seconds) or None
    average_ms = _nonnegative(metrics.get("average_watch_time_ms"))
    if average_ms is None:
        total_ms = _nonnegative(metrics.get("total_watch_time_ms"))
        views = _nonnegative(metrics.get("views"))
        if total_ms is not None and views:
            average_ms = total_ms / views

    average_seconds = average_ms / 1000 if average_ms is not None else None
    estimate = 100 * (average_seconds / duration) if average_seconds is not None and duration else None
    return InstagramVideoWatch(
        average_watch_seconds=average_seconds,
        duration_seconds=duration,
        estimated_watch_pct=estimate,
        includes_replays=estimate is not None and estimate > 100,
    )
