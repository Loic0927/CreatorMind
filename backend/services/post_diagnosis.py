"""History-aware diagnostic facts for a single post.

The header and usual-range chart already show each metric next to the creator's
own range. These facts combine metrics across the creator's other posts so the
summary can say something the creator cannot read off the screen:

* distribution_vs_resonance: was the bottleneck getting seen, or landing?
* interaction_profile: which reactions are out of line with the creator's own
  rates at this post's size, and which gaps are too small to mean anything.
* content_patterns: caption features (hashtags, @mentions) whose presence
  separates the creator's stronger and weaker posts.
"""

from __future__ import annotations

import math
import re
import unicodedata
from statistics import median
from typing import Any

from backend.services.feedback import _fact

MIN_HISTORY_POSTS = 4
PATTERN_MIN_AGE_DAYS = 3
MIN_PATTERN_GROUP = 3
PATTERN_MIN_RATIO = 1.5
NOTABLE_MULTIPLE = 2
NOTABLE_MIN_GAP = 3
JUDGEABLE_EXPECTED = 3
INTERACTION_METRICS = ("likes", "comments", "shares", "saves")
HISTORY_FACT_IDS = {"distribution_vs_resonance", "interaction_profile", "content_patterns"}
QUADRANT_SIGNALS = {"resonance_without_distribution", "distribution_without_resonance", "breakout", "miss"}
_MENTION = re.compile(r"(?<![\w@])@[\w.]+")


def _number(value: Any) -> float | None:
    if value is None or isinstance(value, bool):
        return None
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return number if math.isfinite(number) else None


def _rank(value: float, peers: list[float]) -> int:
    return 1 + sum(1 for peer in peers if peer > value)


def _third(rank: int, size: int) -> str:
    band = math.ceil(size / 3)
    return "top" if rank <= band else "bottom" if rank > size - band else "middle"


def _whole(value: float) -> int | float:
    return int(round(value)) if abs(value) >= 10 else round(value, 1)


def _rate_pct(rate: float) -> float:
    pct = rate * 100
    return round(pct, 2) if 0 < pct < 1 else round(pct, 1)


def size_metric(metrics: dict[str, Any], *, tiktok: bool) -> str:
    return "views" if tiktok or _number(metrics.get("reach")) is None else "reach"


def distribution_fact(current: dict[str, Any], peers: list[dict[str, Any]], *, size: str) -> dict:
    value = _number(current.get(size))
    engagement = _number(current.get("engagement_rate"))
    pairs = [
        (peer_size, peer_engagement)
        for peer in peers
        if (peer_size := _number(peer.get(size))) is not None
        and (peer_engagement := _number(peer.get("engagement_rate"))) is not None
    ]
    if value is None or engagement is None or len(pairs) < MIN_HISTORY_POSTS:
        evidence = {"size_metric": size, "posts_compared": len(pairs), "posts_required": MIN_HISTORY_POSTS}
        return _fact("distribution_vs_resonance", "distribution_vs_resonance", evidence, "unknown", False)

    group = len(pairs) + 1
    size_rank = _rank(value, [item[0] for item in pairs])
    engagement_rank = _rank(engagement, [item[1] for item in pairs])
    reach_band, response_band = _third(size_rank, group), _third(engagement_rank, group)
    signal = {
        ("bottom", "top"): "resonance_without_distribution",
        ("top", "bottom"): "distribution_without_resonance",
        ("top", "top"): "breakout",
        ("bottom", "bottom"): "miss",
    }.get((reach_band, response_band), "typical")
    evidence = {
        "size_metric": size,
        "size_value": _whole(value),
        "size_rank": size_rank,
        "size_median_other_posts": _whole(median(item[0] for item in pairs)),
        "engagement_rate_pct": round(engagement, 1),
        "engagement_rank": engagement_rank,
        "engagement_median_other_posts_pct": round(median(item[1] for item in pairs), 1),
        "group_size": group,
    }
    return _fact("distribution_vs_resonance", "distribution_vs_resonance", evidence, signal, signal in QUADRANT_SIGNALS)


def _interaction_status(observed: float, expected: float) -> str:
    if observed >= NOTABLE_MULTIPLE * expected and observed - expected >= NOTABLE_MIN_GAP:
        return "far_above"
    if expected >= JUDGEABLE_EXPECTED and observed * NOTABLE_MULTIPLE <= expected:
        return "far_below"
    if expected < JUDGEABLE_EXPECTED:
        return "too_few_to_judge"
    return "as_expected"


def interaction_fact(current: dict[str, Any], peers: list[dict[str, Any]], *, basis: str) -> dict:
    base = _number(current.get(basis))
    signals = []
    for metric in INTERACTION_METRICS:
        observed = _number(current.get(metric))
        rates = [
            count / peer_base
            for peer in peers
            if (count := _number(peer.get(metric))) is not None and (peer_base := _number(peer.get(basis)))
        ]
        if observed is None or not base or len(rates) < MIN_HISTORY_POSTS:
            continue
        rate = median(rates)
        expected = rate * base
        status = _interaction_status(observed, expected)
        signals.append(
            {
                "metric": metric,
                "observed": int(observed),
                "expected": round(expected, 1),
                "multiple": round(observed / expected, 1) if expected else None,
                "usual_rate_pct": _rate_pct(rate),
                "status": status,
            }
        )
    standout = max(
        (item for item in signals if item["status"] == "far_above"),
        key=lambda item: item["multiple"] or math.inf,
        default=None,
    ) or min(
        (item for item in signals if item["status"] == "far_below"),
        key=lambda item: item["multiple"] or 0,
        default=None,
    )
    value = f"{standout['metric']}_{standout['status']}" if standout else "as_expected"
    evidence = {"basis": basis, "basis_value": int(base) if base else None, "signals": signals}
    qualifies = any(item["status"] != "as_expected" for item in signals)
    return _fact("interaction_profile", "interaction_profile", evidence, value, qualifies)


def caption_features(caption: str) -> set[str]:
    from backend.services.instagram_feedback import _caption_hashtags, _normalized_hashtags

    text = unicodedata.normalize("NFKC", caption or "")
    features = {f"#{tag}" for tag in _normalized_hashtags(_caption_hashtags(text))}
    if _MENTION.search(text):
        features.add("@mention")
    return features


def content_patterns_fact(
    current_caption: str, history: list[tuple[str, dict[str, Any]]], *, size: str, limit: int = 3
) -> dict:
    """history holds (caption, metrics) for the creator's other posts that have settled."""

    posts = [
        (caption_features(caption), value) for caption, metrics in history if (value := _number(metrics.get(size)))
    ]
    current = caption_features(current_caption)
    patterns = []
    for feature in sorted(set().union(*(features for features, _ in posts), current)):
        with_values = [value for features, value in posts if feature in features]
        without_values = [value for features, value in posts if feature not in features]
        if len(with_values) < MIN_PATTERN_GROUP or len(without_values) < MIN_PATTERN_GROUP:
            continue
        with_median, without_median = median(with_values), median(without_values)
        if not with_median or not without_median:
            continue
        ratio = with_median / without_median
        has = feature in current
        if not (ratio >= PATTERN_MIN_RATIO or (has and ratio <= 1 / PATTERN_MIN_RATIO)):
            continue
        patterns.append(
            {
                "feature": feature,
                "this_post_has_it": has,
                "direction": "higher" if ratio > 1 else "lower",
                "median_with": _whole(with_median),
                "posts_with": len(with_values),
                "median_without": _whole(without_median),
                "posts_without": len(without_values),
                "times": round(max(ratio, 1 / ratio), 1),
            }
        )
    patterns.sort(key=lambda item: item["times"], reverse=True)
    evidence = {"size_metric": size, "posts_compared": len(posts), "patterns": patterns[:limit]}
    return _fact("content_patterns", "content_patterns", evidence, "found" if patterns else "none", bool(patterns))


def history_facts(
    current: dict[str, Any],
    peers: list[dict[str, Any]],
    *,
    caption: str,
    pattern_history: list[tuple[str, dict[str, Any]]],
    tiktok: bool,
) -> list[dict]:
    size = size_metric(current, tiktok=tiktok)
    return [
        distribution_fact(current, peers, size=size),
        interaction_fact(current, peers, basis=size),
        content_patterns_fact(caption, pattern_history, size=size),
    ]
