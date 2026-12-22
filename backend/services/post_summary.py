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
    **{media_type: ("estimated_watch_pct", "saves", "shares", "comments") for media_type in INSTAGRAM_VIDEO_TYPES},
    "IMAGE": PHOTO_SIGNALS,
    "CAROUSEL_ALBUM": (*PHOTO_SIGNALS, "carousel_completion_rate_pct"),
}

FORMAT_LABELS = {
    "REELS": "Instagram Reel",
    "VIDEO": "Instagram Reel",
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
    if signal in PER_REACH_SIGNALS or signal.endswith("_pct") or signal == "engagement_rate":
        rounded = f"{value:.2f}".rstrip("0").rstrip(".")
        if signal == "estimated_watch_pct" and value > 100:
            return "over 100% including replays" if rounded == "100" else f"{rounded}% including replays"
        return "under 0.01%" if value > 0 and rounded == "0" else f"{rounded}%"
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
    """Summarize comparable outcomes and describe what the post communicates."""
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

    ranked = sorted(comparisons, key=lambda key: comparisons[key][0] == "near")
    watch_key = "estimated_watch_pct"
    watch_compared = watch_key in comparisons
    if watch_compared:
        interaction = next((key for key in ranked if key in {"saves", "shares", "comments"}), None)
        selected = [watch_key, interaction] if interaction else [watch_key]
    else:
        selected = ranked[:2] if platform == "instagram" else ranked[:1]
    verdict = f"This {format_label} is the starting point for your next edit."
    peer_caption = ""
    if selected:
        cohort = "same-format median" if comparison_basis == "lifetime" else "same-age median for this format"
        clauses = []
        for key in selected:
            status, middle = comparisons[key]
            label = ("its " if clauses else "") + PER_REACH_SIGNALS.get(key, LABELS[key])
            unit = " of reach" if key in PER_REACH_SIGNALS else ""
            clauses.append(
                f"{label} was {status} the {cohort} "
                f"({_display(key, measured[key])} vs {_display(key, middle)}{unit})"
            )
        verdict = f"This {format_label}’s {_join(clauses)}."
        primary = selected[0]
        _, middle = comparisons[primary]
        peer_options = [
            (text, row[primary])
            for text, row in peer_rows
            if text and text.casefold() != first_line.casefold() and row[primary] is not None
        ]
        if peer_options:
            peer_caption, _ = min(peer_options, key=lambda row: abs(row[1] - middle))

    if platform == "tiktok" and not selected:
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

    timeline_note = ""
    has_moment = "key_moment_description" in video_cues
    key_relation = timeline.get("key_moment_vs_avg_watch")
    if watch_compared and has_moment and key_relation in {"before", "after"}:
        moment = timeline["key_moment_seconds"]
        average = timeline["avg_watch_seconds"]
        moment_seconds = f"{moment:g} {'second' if moment == 1 else 'seconds'}"
        if key_relation == "after":
            timeline_note = (
                f"The reveal at {moment_seconds} follows the {average:g}-second average watch time, "
                "so the setup may run long."
            )
        elif measured[watch_key] >= STRONG_WATCH_RATIO_PCT:
            timeline_note = (
                f"The reveal at {moment_seconds} comes before the {average:g}-second average watch time "
                "and could be what draws viewers in."
            )

    hook = _excerpt(evidence.get("hook_first_2s", "")) if video and source == "video" else ""
    has_image = source == "image" and bool(_excerpt(evidence.get("opening_frame", "")))
    topic_clear_by = _number(evidence.get("topic_clear_by_seconds")) if hook else None
    watch_hook_note = ""
    if topic_clear_by is not None:
        watch_hook_note = (
            "The late subject cue may make the opening harder to follow."
            if topic_clear_by > 2
            else "The early subject cue may give viewers a reason to keep watching."
        )
    if watch_compared and timeline.get("topic_clear_vs_avg_watch") == "after" and topic_clear_by is not None:
        watch_hook_note = "The subject becomes clear after the average watch span, so the setup may be hard to follow."
    observation = watch_hook_note
    if not observation and video and source == "video":
        observation = {
            "yes": "The ending delivers on the opening’s premise.",
            "partly": "The ending delivers on part of the opening’s premise.",
            "no": "The ending shifts away from the opening’s premise.",
        }.get(evidence.get("payoff_matches_promise"), "")
    if not observation and caption.get("has_question"):
        observation = "The caption asks a question, giving readers a starting point for a reply."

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

    if key_relation == "after" and has_moment:
        action = "Preview the main reveal before the setup."
    elif topic_clear_by is not None and topic_clear_by > 2:
        action = "Make the subject visible in the first frame."
    elif video and hook:
        action = "Preview the payoff in the first two seconds."
    elif photo and has_image:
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
            "unavailable_signals": [LABELS[key] for key in keys if key not in comparisons],
            "verdict": verdict,
            "observation": observation,
            "timeline_note": timeline_note,
            "hashtag_note": hashtag_note,
            "next_test": action,
            "peer_caption": peer_caption,
            "has_comparison": bool(comparisons),
            **({"timeline": timeline} if timeline else {}),
            **({"video_cues": video_cues} if video_cues else {}),
        },
        "",
        True,
    )
