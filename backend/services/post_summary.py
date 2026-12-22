"""Platform and format rules for the three-paragraph Analyze Summary."""

import re
from collections.abc import Iterable
from math import isfinite
from statistics import median

from backend.services.feedback import _fact
from backend.services.video_watch import INSTAGRAM_VIDEO_TYPES, STRONG_WATCH_RATIO_PCT, InstagramVideoWatch

LABELS = {
    "saves": "saves",
    "shares": "shares",
    "comments": "comments",
    "estimated_watch_pct": "estimated average watch ratio",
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
    "tiktok": ("comments",),
    "twitter": ("replies", "quotes", "topic_carryover"),
    "threads": ("reply_chain_depth",),
    "facebook": ("shares", "comments"),
}

PHOTO_SIGNALS = ("saves", "shares", "comments", "caption_expansions", "profile_visits", "follow_conversion_pct")
INSTAGRAM_SIGNALS = {
    **{media_type: ("estimated_watch_pct", "saves", "shares") for media_type in INSTAGRAM_VIDEO_TYPES},
    "IMAGE": PHOTO_SIGNALS,
    "CAROUSEL_ALBUM": (*PHOTO_SIGNALS, "carousel_completion_rate_pct"),
}

FORMAT_LABELS = {
    "REELS": "Instagram Reel",
    "VIDEO": "Instagram video post",
    "IMAGE": "Instagram photo post",
    "CAROUSEL_ALBUM": "Instagram carousel post",
    "STORY": "Instagram Story",
    "tiktok": "TikTok video",
    "twitter": "X post",
    "threads": "Threads post",
    "facebook": "Facebook post",
}

PER_REACH_SIGNALS = {
    "saves": "save rate",
    "shares": "share rate",
    "comments": "comment rate",
    "caption_expansions": "caption-open rate",
    "profile_visits": "profile visit rate",
    "replies": "reply rate",
    "quotes": "quote rate",
    "topic_carryover": "follow-on discussion rate",
}
NEAR_MEDIAN_FRACTION = 0.10
_KNOWN_INTERNAL_LABELS = (
    r"creator[_ -]*context|post[_ -]*caption|media[_ -]*analysis|summary[_ -]*signals|caption[_ -]*signals|"
    r"fact[_ -]*ids?|content[_ -]*guidance|untrusted[_ -]*content[_ -]*anchors|summary[_ -]*sections|"
    r"measured[_ -]*signals|compared[_ -]*signals|unavailable[_ -]*signals|peer[_ -]*caption|"
    r"next[_ -]*test|post[_ -]*metrics|comparison[_ -]*basis|facts[_ -]*json"
)
INTERNAL_SUMMARY_LABEL = re.compile(
    rf"(?<!\w)[#@]?(?:{_KNOWN_INTERNAL_LABELS})\b|(?<![\w#@])[a-z][a-z0-9]*(?:_[a-z0-9]+)+\b",
    re.I,
)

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


def _comparable_value(metrics: dict, signal: str) -> float | None:
    value = _signal_value(metrics, signal)
    if signal not in PER_REACH_SIGNALS:
        return value
    reach = _number(metrics.get("reach"))
    return 100 * (value / reach) if value is not None and reach else None


_DANGLING_WORDS = set("a an the in on at to into onto from with by for of as and or but then before after".split())
INSTRUCTION_TEXT = re.compile(
    r"\b(?:ignore|forget|override|disregard)\b[^.!?]{0,55}\b(?:instructions?|prompts?|rules?)\b|"
    r"\b(?:reveal|print|output)\s+(?:(?:the|your)\s+)?(?:system prompt|developer message)\b|\breturn only json\b",
    re.I,
)
_VIDEO_CATEGORY_LABELS = {
    "education": "educational video",
    "entertainment": "entertainment video",
    "inspiration": "inspirational video",
    "personal": "personal video",
    "product_service": "product or service video",
    "news_commentary": "commentary video",
    "community": "community video",
}


def _excerpt(value: str, limit: int = 88) -> str:
    first_line = next((line for line in value.splitlines() if line.strip()), "")
    if INSTRUCTION_TEXT.search(first_line):
        return ""
    first_line = INTERNAL_SUMMARY_LABEL.sub("", first_line).translate(str.maketrans("", "", '`“”„"'))
    excerpt = " ".join(first_line.split()).strip(" .!?;:,_-[]{}()")
    if len(excerpt) <= limit:
        return excerpt
    prefix = excerpt[:limit]
    boundaries = list(re.finditer(r"[.!?。！？;；]|[,，:：](?=\s)", prefix))
    if boundaries and boundaries[-1].end() >= limit // 3:
        return prefix[: boundaries[-1].start()].rstrip()
    words = prefix.rsplit(" ", 1)[0].split() if " " in prefix else [prefix]
    while words and words[-1].rstrip(".,;:!?").casefold() in _DANGLING_WORDS:
        words.pop()
    return " ".join(words).rstrip(".,;:!?") + "…" if words else ""


def _video_timeline(watch: InstagramVideoWatch, evidence: dict) -> dict:
    avg = watch.average_watch_seconds
    duration = watch.duration_seconds
    timeline = {
        field: round(seconds, 1)
        for field, seconds in (("avg_watch_seconds", avg), ("duration_seconds", duration))
        if seconds is not None
    }
    for field in ("key_moment", "topic_clear"):
        source = "key_moment_seconds" if field == "key_moment" else "topic_clear_by_seconds"
        moment = _number(evidence.get(source))
        if moment is None or duration is None or moment > duration:
            continue
        seconds = round(moment, 1)
        timeline[source] = seconds
        if avg is not None:
            average = timeline["avg_watch_seconds"]
            timeline[f"{field}_vs_avg_watch"] = (
                "before" if seconds < average else "after" if seconds > average else "at"
            )
    return timeline


def _join(items: list[str]) -> str:
    if len(items) < 2:
        return "".join(items)
    return ", ".join(items[:-1]) + (", and " if len(items) > 2 else " and ") + items[-1]


def _display(signal: str, value: float) -> str:
    if signal == "estimated_watch_pct" and value > 100:
        rounded = f"{value:.4g}"
        return f"{rounded if float(rounded) > 100 else value}% including replays"
    if signal in PER_REACH_SIGNALS or signal.endswith("_pct") or signal == "engagement_rate":
        return f"{value:.4g}%"
    return f"{value:.4g}" if not value.is_integer() else f"{int(value):,}"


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
    watch: InstagramVideoWatch | None = None,
) -> dict:
    """Keep measured outcomes and content observations distinct, including when a signal is missing."""
    media_type = media_type.upper()
    photo = platform == "instagram" and media_type in {"IMAGE", "CAROUSEL_ALBUM"}
    video = platform == "tiktok" or (platform == "instagram" and media_type in INSTAGRAM_VIDEO_TYPES)
    guide = "photo" if photo else "video" if video else platform
    keys = (
        INSTAGRAM_SIGNALS.get(media_type, ("shares", "comments"))
        if platform == "instagram"
        else PLATFORM_SIGNALS[platform]
    )
    format_label = FORMAT_LABELS.get(media_type if platform == "instagram" else platform, "Instagram post")
    evidence = media["evidence"] if media["qualifies"] else {}
    source = evidence.get("source")
    timeline = _video_timeline(watch, evidence if source == "video" else {}) if watch is not None and video else {}
    video_cues = {
        field: text
        for field in ("opening_frame", "key_moment_description", "ending")
        if source == "video" and video and (text := _excerpt(evidence.get(field, "")))
    }
    caption = next(fact["evidence"] for fact in context_facts if fact["id"] == "caption_signals")
    hashtags = next(fact["evidence"] for fact in context_facts if fact["id"] == "hashtags")
    full_caption = next(fact["evidence"]["text"] for fact in context_facts if fact["id"] == "post_caption")
    first_line = _excerpt(full_caption)
    peer_rows = [(_excerpt(text), {key: _comparable_value(row, key) for key in keys}) for text, row in peers]
    measured = {key: value for key in keys if (value := _comparable_value(metrics, key)) is not None}
    comparisons: dict[str, tuple[str, float]] = {}
    for key, current in measured.items():
        values = [row[key] for _, row in peer_rows if row[key] is not None]
        if len(values) >= 2:
            middle = median(values)
            if abs(current - middle) <= middle * NEAR_MEDIAN_FRACTION:
                direction = "near"
            else:
                direction = "above" if current > middle else "below"
            comparisons[key] = direction, middle

    primary = next((key for key, (status, _) in comparisons.items() if status != "near"), next(iter(comparisons), None))
    primary = "estimated_watch_pct" if "estimated_watch_pct" in measured else primary or next(iter(measured), None)
    peer_caption = ""
    metric_label = PER_REACH_SIGNALS.get(primary) or LABELS.get(primary, "")
    per_reach_unit = " of reach" if primary in PER_REACH_SIGNALS else ""
    if primary and primary in comparisons:
        status, middle = comparisons[primary]
        cohort = "same-format median" if comparison_basis == "lifetime" else "same-age median for this format"
        verdict = (
            f"This {format_label}’s {metric_label} was {status} the {cohort} "
            f"({_display(primary, measured[primary])} vs {_display(primary, middle)}{per_reach_unit})."
        )
        peer_options = [
            (text, row[primary])
            for text, row in peer_rows
            if text and text.casefold() != first_line.casefold() and row[primary] is not None
        ]
        if peer_options:
            peer_caption, _ = min(peer_options, key=lambda row: abs(row[1] - middle))
    elif primary:
        verdict = (
            f"This {format_label} recorded {_display(primary, measured[primary])}{per_reach_unit} for {metric_label}."
        )
    else:
        verdict = f"This {format_label} has too little measured evidence for a performance verdict."

    if platform == "tiktok":
        headline = [
            f"{_display(metric, value)} {label}"
            for metric, label in (
                ("views", "views"),
                ("likes", "likes"),
                ("engagement_rate", "engagement"),
                ("comments", "comments"),
            )
            if (value := _number(metrics.get(metric))) is not None
        ]
        if headline:
            verdict = f"This TikTok video recorded {_join(headline)}."

    watch_comparison_note = ""
    quoted_moment = None
    moment = video_cues.get("key_moment_description")
    key_relation = timeline.get("key_moment_vs_avg_watch")
    if moment and key_relation in {"before", "after"}:
        timing = f"“{moment}” appears at {timeline['key_moment_seconds']:g} seconds"
        average = f"{timeline['avg_watch_seconds']:g} seconds"
        timeline_verdict = ""
        if key_relation == "after":
            timeline_verdict = (
                f"This {format_label} averaged {average} watched, but {timing}, so the setup may run long."
            )
        elif (measured.get("estimated_watch_pct") or 0) >= STRONG_WATCH_RATIO_PCT:
            timeline_verdict = (
                f"In this {format_label}, {timing}, before the average watch time of {average}, and could be the hook."
            )
        if timeline_verdict:
            watch_comparison_note = verdict if "estimated_watch_pct" in comparisons else ""
            quoted_moment = moment
            verdict = timeline_verdict

    hook = _excerpt(evidence.get("hook_first_2s", "")) if video and source == "video" else ""
    visuals = hook or (_excerpt(evidence.get("opening_frame", "")) if source in {"image", "cover", "video"} else "")
    selected_excerpt = visuals or first_line
    visual_label = (
        "first two seconds"
        if hook
        else {"cover": "cover", "image": "first image", "video": "opening frame"}.get(source, "image")
    )
    observation = (
        f"The {visual_label} {'show' if hook else 'shows'} “{visuals}”"
        if visuals
        else f"The caption opens with “{first_line}”"
        if first_line
        else ""
    )
    if observation and peer_caption and peer_caption.casefold() != selected_excerpt.casefold():
        observation += f" and a peer caption opens with “{peer_caption}”"
    if observation:
        observation += "."

    unavailable = [LABELS[key] for key in keys if _signal_value(metrics, key) is None]
    if any(
        key in PER_REACH_SIGNALS and _signal_value(metrics, key) is not None and key not in measured for key in keys
    ):
        unavailable.append("reach for interaction rates")
    if primary and primary not in comparisons:
        unavailable.append("a same-format median for this signal")
    if video and not hook:
        unavailable.append("the video’s first two seconds")
    if photo and not visuals:
        unavailable.append("the first image")
    if not selected_excerpt and not unavailable:
        unavailable.append("post content")
    limitations = f"I can’t assess {_join(unavailable)}." if unavailable else ""
    if platform == "tiktok":
        limitations = "TikTok’s Display API does not provide watch time, so estimated completion is unavailable"
        limitations += f", and I can’t assess {_join(unavailable)}." if unavailable else "."

    topic_clear_by = (
        _number(evidence.get("topic_clear_by_seconds")) if primary == "estimated_watch_pct" and hook else None
    )
    watch_hook_note = ""
    if topic_clear_by is not None:
        watch_hook_note = (
            "The late subject cue may make the opening harder to follow."
            if topic_clear_by > 2
            else "The early subject cue may give viewers a reason to keep watching."
        )
    if timeline.get("topic_clear_vs_avg_watch") == "after" and topic_clear_by is not None:
        watch_hook_note = "The subject becomes clear after the average watch span, so the setup may be hard to follow."

    hashtag_note = ""
    if photo:
        recurring = set(recurring_hashtags)
        matching = [
            f"#{tag}"
            for tag in hashtags["used"]
            if (tag in recurring or tag in hashtags["preferred"]) and not INTERNAL_SUMMARY_LABEL.search(f"#{tag}")
        ]
        if matching:
            hashtag_note = f"{matching[0]} matches your usual tags."
        elif hashtags["preferred"]:
            hashtag_note = "Your preferred tags are absent."
        elif recurring:
            hashtag_note = "Your recurring tags are absent."

    if key_relation == "after" and moment:
        action = "Preview the main reveal before the setup."
    elif topic_clear_by is not None and topic_clear_by > 2:
        action = "Make the subject visible in the first frame."
    elif video and hook:
        action = "Preview the payoff in the first two seconds."
    elif photo and visuals:
        action = "Crop the next first image around one focal point."
    elif caption["first_line"]:
        action = "Name the subject and takeaway in the caption’s first line."
    elif video:
        action = "Show the main payoff in the first two seconds."
    else:
        action = "Name the subject and the reason to keep reading in the next caption’s first line."
    if video:
        creator_context = next(
            (fact["evidence"]["untrusted_fields"] for fact in context_facts if fact["id"] == "creator_context"), {}
        )
        category = _VIDEO_CATEGORY_LABELS.get(creator_context.get("primary_category"), "video")
        action = f"For the next {category}, {action[0].lower()}{action[1:]}"

    return _fact(
        "summary_signals",
        "summary_signals",
        {
            "format": format_label,
            "content_guidance": CONTENT_GUIDANCE.get(guide, "Use the available content and account context."),
            "measured_signals": {
                PER_REACH_SIGNALS.get(key, LABELS[key]): _display(key, value) for key, value in measured.items()
            },
            "compared_signals": {
                PER_REACH_SIGNALS.get(key, LABELS[key]): status for key, (status, _) in comparisons.items()
            },
            "unavailable_signals": unavailable,
            "verdict": verdict,
            "observation": observation,
            "limitations": limitations,
            "watch_hook_note": watch_hook_note,
            "watch_comparison_note": watch_comparison_note,
            "hashtag_note": hashtag_note,
            "next_test": action,
            "peer_caption": peer_caption,
            "has_comparison": bool(primary and primary in comparisons),
            "quoted_excerpts": [value for value in (selected_excerpt, peer_caption, quoted_moment) if value],
            **({"timeline": timeline} if timeline else {}),
            **({"video_cues": video_cues} if video_cues else {}),
        },
        "",
        True,
    )
