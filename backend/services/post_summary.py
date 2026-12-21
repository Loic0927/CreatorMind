"""Platform and format rules for the three-paragraph Analyze Summary."""

from collections.abc import Iterable
from math import isfinite

from backend.services.feedback import _fact

LABELS = {
    "saves": "saves",
    "shares": "shares",
    "comments": "comments",
    "average_watch_time_ms": "average watch time",
    "two_second_retention_pct": "first-two-second retention",
    "completion_rate_pct": "video completion rate",
    "carousel_completion_rate_pct": "carousel swipe completion",
    "caption_expansions": "caption opens",
    "profile_visits": "post-attributed profile visits",
    "follow_conversion_pct": "profile-visit-to-follow conversion",
    "replies": "replies",
    "quotes": "quote posts",
    "topic_carryover": "follow-on discussion of the topic",
    "reply_chain_depth": "reply-chain depth",
}

PLATFORM_SIGNALS = {
    "tiktok": ("two_second_retention_pct", "completion_rate_pct", "comments"),
    "twitter": ("replies", "quotes", "topic_carryover"),
    "threads": ("reply_chain_depth",),
    "facebook": ("shares", "comments"),
}

PHOTO_SIGNALS = ("saves", "shares", "comments", "caption_expansions", "profile_visits", "follow_conversion_pct")
INSTAGRAM_SIGNALS = {
    "REELS": ("saves", "shares", "average_watch_time_ms", "two_second_retention_pct"),
    "VIDEO": ("saves", "shares", "average_watch_time_ms", "two_second_retention_pct"),
    "IMAGE": PHOTO_SIGNALS,
    "CAROUSEL_ALBUM": (*PHOTO_SIGNALS, "carousel_completion_rate_pct"),
}

FORMAT_LABELS = {
    "REELS": "a Reel",
    "VIDEO": "a video post",
    "IMAGE": "a photo post",
    "CAROUSEL_ALBUM": "a carousel post",
    "STORY": "an Instagram Story",
    "tiktok": "a TikTok video",
    "twitter": "an X post",
    "threads": "a Threads post",
    "facebook": "a Facebook post",
}

CONTENT_GUIDANCE = {
    "video": "Assess what a new viewer can identify in the first two seconds and how the opening sets up the payoff.",
    "photo": (
        "Assess the first image's composition, focal point and whether the subject is immediately clear. "
        "Assess whether the caption first line gives a reason to open it and a concrete reason to reply. "
        "Discuss save value and why someone might share it. Use only supplied preferred or recurring hashtags. "
        "Keep post-attributed profile visits and follow conversion separate from account totals. "
        "For carousels, connect the first slide to a reason to swipe and use swipe completion only when measured. "
        "Do not discuss watch time or video completion."
    ),
    "twitter": "Use replies, quote posts and observed follow-on discussion to assess whether the topic carried forward.",
    "threads": "Use nested reply-chain depth. Total replies do not tell you how deep a conversation went.",
    "facebook": "Use shares and comments to assess what people passed on or responded to.",
}


def _number(value: object) -> float | None:
    if isinstance(value, (int, float)) and not isinstance(value, bool) and isfinite(value) and value >= 0:
        return float(value)
    return None


def _signal_value(metrics: dict, signal: str) -> float | None:
    value = _number(metrics.get(signal))
    if signal != "follow_conversion_pct" or value is not None:
        return value
    visits = _number(metrics.get("profile_visits"))
    follows = _number(metrics.get("follows_from_profile_visits"))
    return 100 * follows / visits if visits and follows is not None else None


def _excerpt(caption: str) -> str:
    return next((line.strip()[:140].rstrip() for line in caption.splitlines() if line.strip()), "")


def _join(items: list[str]) -> str:
    if len(items) < 2:
        return "".join(items)
    return ", ".join(items[:-1]) + (", and " if len(items) > 2 else " and ") + items[-1]


def _display(signal: str, value: float) -> str:
    if signal == "average_watch_time_ms":
        return f"{value / 1000:g} seconds"
    if signal.endswith("_pct"):
        return f"{value:g}%"
    return f"{value:,g}" if not value.is_integer() else f"{int(value):,}"


def summary_signals(
    platform: str,
    media_type: str,
    metrics: dict,
    peers: Iterable[tuple[str, dict]],
    context_facts: list[dict],
    media: dict,
    *,
    comparison_basis: str,
    recurring_hashtags: Iterable[str] = (),
) -> dict:
    """Keep measured outcomes and content observations distinct, including when a signal is missing."""
    media_type = media_type.upper()
    photo = platform == "instagram" and media_type in {"IMAGE", "CAROUSEL_ALBUM"}
    video = platform == "tiktok" or (platform == "instagram" and media_type in {"REELS", "VIDEO"})
    guide = "photo" if photo else "video" if video else platform
    keys = (
        INSTAGRAM_SIGNALS.get(media_type, ("shares", "comments"))
        if platform == "instagram"
        else PLATFORM_SIGNALS[platform]
    )
    format_label = FORMAT_LABELS.get(media_type if platform == "instagram" else platform, "an Instagram post")
    evidence = media["evidence"] if media["qualifies"] else {}
    source = evidence.get("source")
    caption = next(fact["evidence"] for fact in context_facts if fact["id"] == "caption_signals")
    hashtags = next(fact["evidence"] for fact in context_facts if fact["id"] == "hashtags")
    full_caption = next(fact["evidence"]["text"] for fact in context_facts if fact["id"] == "post_caption")
    first_line = _excerpt(full_caption).rstrip(".!? ")
    peer_rows = [(text, {key: _signal_value(row, key) for key in keys}) for text, row in peers]
    measured = {key: value for key in keys if (value := _signal_value(metrics, key)) is not None}
    comparisons = {}
    for key, current in measured.items():
        values = [row[key] for _, row in peer_rows if row[key] is not None]
        if len(values) >= 2:
            comparisons[key] = "above" if current > max(values) else "below" if current < min(values) else "within"

    primary = next((key for key, status in comparisons.items() if status != "within"), next(iter(comparisons), None))
    primary = primary or next(iter(measured), None)
    if primary and primary in comparisons:
        status = comparisons[primary]
        verdict = f"As {format_label}, this post performed {status} its same-format baseline on {LABELS[primary]}."
    elif primary:
        verdict = (
            f"As {format_label}, this post recorded {_display(primary, measured[primary])} for {LABELS[primary]}, "
            "with too few comparable posts to judge its relative performance."
        )
    else:
        verdict = f"As {format_label}, this post has too little measured evidence to judge its performance."

    # Use the same measured signal for the content example and its outcome.
    peer_options = [
        (_excerpt(text), row[primary])
        for text, row in peer_rows
        if primary
        and row[primary] is not None
        and _excerpt(text).rstrip(".!? ").casefold() != first_line.casefold()
        and _excerpt(text)
    ]
    peer_caption, peer_value = max(
        peer_options, key=lambda entry: abs(entry[1] - measured[primary]), default=("", None)
    )
    visuals = evidence.get("hook_first_2s", "") if video and source == "video" else ""
    visuals = (visuals or evidence.get("opening_frame", "")) if source in {"image", "cover", "video"} else ""
    visuals = " ".join(visuals.split())[:160].rstrip(". ")
    observations = []
    if visuals:
        if source == "video" and evidence.get("hook_first_2s"):
            observations.append(f"The first two seconds show “{visuals}”.")
        else:
            visual_label = {"cover": "cover", "image": "first image", "video": "opening frame"}[source]
            observations.append(f"The {visual_label} shows “{visuals}”.")
    if first_line:
        observations.append(f"The caption opens with “{first_line}”.")
    if peer_caption:
        result = _display(primary, measured[primary])
        reference = _display(primary, peer_value)
        observations.append(
            f"A same-format post opened its caption with “{peer_caption.rstrip('.!? ')}”. "
            f"In the {comparison_basis} comparison, {LABELS[primary]} came to {result} here versus {reference} on that post."
        )
    else:
        observations.append("There is no comparable same-format caption with a matching performance signal.")

    limitations = [LABELS[key] for key in keys if key not in measured]
    other = [f"{LABELS[key]} at {_display(key, value)}" for key, value in measured.items() if key != primary]
    details = [f"The other measured signals were {_join(other)}."] if other else []
    if limitations:
        details.append(f"I can’t assess {_join(limitations)} from the available data.")
    if video and not (source == "video" and evidence.get("hook_first_2s")):
        details.append("I can’t assess the first two seconds of the video from the available media.")
    if photo and not visuals:
        details.append("I can’t assess the first image’s composition from the available media.")
    if photo:
        recurring = set(recurring_hashtags)
        matching_tags = [f"#{tag}" for tag in hashtags["used"] if tag in recurring][:3]
        if hashtags["used_preferred"]:
            tags = _join([f"#{tag}" for tag in hashtags["used_preferred"][:3]])
            details.append(f"The post uses {tags} from the account’s preferred tags.")
        elif hashtags["preferred"]:
            details.append("The post uses none of the account’s preferred tags.")
        elif matching_tags:
            details.append(f"The post uses {_join(matching_tags)} again, as in other posts in this format.")
        elif recurring:
            details.append("The post uses none of the recurring tags in other posts in this format.")
        else:
            details.append("There are no preferred or recurring tags to compare.")

    if video and source == "video" and evidence.get("key_moment_description"):
        payoff = evidence["key_moment_description"].rstrip(". ")[:120]
        action = f"Preview “{payoff}” in the first two seconds of the next video."
    elif photo and visuals:
        action = f"Reframe the next first image so “{visuals}” has a single, clear focal point."
    elif caption["first_line"]:
        opening_line = caption["first_line"].rstrip(".!? ")
        action = f"Replace “{opening_line}” with a first line that names the subject and the specific takeaway."
    elif video:
        action = "Show the main payoff in the first two seconds of the next video."
    else:
        action = "Name the subject and the reason to keep reading in the next caption’s first line."

    return _fact(
        "summary_signals",
        "summary_signals",
        {
            "format": format_label,
            "content_guidance": CONTENT_GUIDANCE.get(guide, "Use the available content and account context."),
            "measured_signals": {LABELS[key]: _display(key, value) for key, value in measured.items()},
            "compared_signals": {LABELS[key]: status for key, status in comparisons.items()},
            "unavailable_signals": limitations,
            "verdict": verdict,
            "observation": " ".join(observations),
            "limitations": " ".join(details),
            "next_test": action,
            "measure": LABELS[primary] if primary else "",
            "peer_caption": peer_caption,
            "has_comparison": bool(peer_caption),
            "untrusted_content_anchors": [value for value in (visuals, first_line, peer_caption) if value],
        },
        "",
        True,
    )
