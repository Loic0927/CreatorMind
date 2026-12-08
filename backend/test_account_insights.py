from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

import pytest

from backend.services.account_insights import (
    build_post_analysis,
    comparison_peer_items,
    history_peer_snapshots,
    performance_posts,
)

NOW = datetime(2026, 10, 30, tzinfo=UTC)


def item(index, views, *, reach=None, engagement=5.0, hours_old=1):
    media = SimpleNamespace(
        id=f"m{index}",
        instagram_media_id=f"ig{index}",
        media_type="IMAGE",
        thumbnail_url=None,
        media_url=None,
        published_at=NOW - timedelta(days=20),
    )
    tracking = SimpleNamespace(id=f"t{index}")
    snapshot = SimpleNamespace(
        captured_at=NOW - timedelta(hours=hours_old),
        views=views,
        reach=reach if reach is not None else views,
        engagement_rate=engagement,
        shares=10,
        saves=12,
        comments=8,
        likes=30,
    )
    return {"media": media, "tracking": tracking, "latest": snapshot, "snapshots": [snapshot]}


def analysis(selected, peers):
    return build_post_analysis(
        selected,
        comparison_peer_items(selected, [selected, *peers], NOW),
        summary=None,
        audience_comments={"state": "too_few"},
        now=NOW,
    )


def test_not_enough_comparable_posts_hides_all_range_sections():
    result = analysis(item(0, 100), [item(i, 200 + i) for i in range(1, 6)])
    assert result["comparable"] is False
    assert result["comparison_basis"] == "lifetime"
    assert result["not_comparable_reason"] == "too_few_posts"
    assert result["stands_out"] == result["weaker"] == result["usual_ranges"] == []


@pytest.mark.parametrize("media_type", ["IMAGE", "CAROUSEL_ALBUM", "VIDEO", "REELS"])
@pytest.mark.parametrize("age_minutes, expected_rank", [(0, None), (1439, None), (1440, 1), (1441, 1)])
def test_insights_views_rank_requires_24_hours_and_six_same_format_posts(media_type, age_minutes, expected_rank):
    selected = item(0, 100, reach=1)
    selected["media"].published_at = NOW - timedelta(minutes=age_minutes)
    selected["latest"].captured_at = NOW
    peers = [item(i, 10 + i, reach=1000) for i in range(1, 6)]
    for peer in peers:
        peer["media"].published_at = NOW - timedelta(hours=25)
    for post in [selected, *peers]:
        post["media"].media_type = media_type
    other_format = item(6, 200)
    other_format["media"].media_type = "IMAGE" if media_type in {"VIDEO", "REELS"} else "VIDEO"

    posts = performance_posts([selected, *peers, other_format], now=NOW)

    assert posts[0]["tracked_post_id"] == "t0"
    assert posts[0]["mature"] is (expected_rank is not None)
    assert posts[0]["rank"] == expected_rank
    assert posts[0]["comparison_size"] == (6 if expected_rank is not None else 0)
    assert posts[-1]["rank"] is None
    assert [post["rank"] for post in posts[1:-1]] == ([6, 5, 4, 3, 2] if expected_rank else [None] * 5)


def test_comparison_unlocks_with_six_other_ready_posts_older_than_24_hours():
    selected = item(0, 100)
    selected["media"].published_at = NOW - timedelta(hours=24)
    ready = [item(i, 200 + i, hours_old=0) for i in range(1, 9)]
    for peer, minutes_old in zip(ready[5:], (1440, 1439, 60), strict=True):
        peer["media"].published_at = NOW - timedelta(minutes=minutes_old)

    result = analysis(selected, ready)
    assert result["comparison_basis"] == "lifetime"
    assert result["comparable_count"] == 5
    assert result["required_comparable_posts"] - result["comparable_count"] == 1
    assert result["comparable"] is False

    ready[5]["media"].published_at -= timedelta(microseconds=1)
    result = analysis(selected, ready)
    assert result["comparable_count"] == 6
    assert result["comparable"] is True
    assert next(row for row in result["usual_ranges"] if row["metric"] == "views")["group_size"] == 7


def test_comparison_counts_unique_media_and_unlocks_without_a_shared_metric():
    selected = item(0, 100)
    peers = [item(i, 200 + i) for i in range(1, 7)]
    for peer in peers:
        for metric in ("views", "reach", "engagement_rate", "shares", "saves", "comments", "likes"):
            setattr(peer["latest"], metric, None)
    repeat_trackings = [
        post | {"tracking": SimpleNamespace(id=f"repeat-{index}")} for index, post in enumerate([selected, peers[0]])
    ]

    result = analysis(selected, [*peers, *repeat_trackings])

    assert result["comparable_count"] == 6
    assert result["comparable"] is True
    assert result["usual_ranges"] == []


def test_stands_out_and_weaker_use_account_range():
    peers = [item(i, 100 + i * 10) for i in range(1, 7)]
    high = analysis(item(0, 1000), peers)
    low = analysis(item(0, 1), peers)
    assert {row["metric"] for row in high["stands_out"]} >= {"views", "reach"}
    assert {row["metric"] for row in low["weaker"]} >= {"views", "reach"}


def test_weaker_only_contains_metrics_below_the_usual_range():
    peers = [item(i, 100 + i * 10) for i in range(1, 7)]
    result = analysis(item(0, 115), peers)
    assert result["weaker"] == []


def _history_item(index, published_at, snapshots):
    media = SimpleNamespace(
        id=f"history-m{index}",
        instagram_media_id=f"history-ig{index}",
        media_type="IMAGE",
        thumbnail_url=None,
        media_url=None,
        published_at=published_at,
    )
    return {
        "media": media,
        "tracking": SimpleNamespace(id=f"history-t{index}"),
        "latest": max(snapshots, key=lambda snapshot: snapshot.captured_at),
        "snapshots": snapshots,
    }


def _history_snapshot(identifier, captured_at, views):
    return SimpleNamespace(
        id=identifier,
        captured_at=captured_at,
        views=views,
        reach=views,
        engagement_rate=5.0,
        shares=10,
        saves=12,
        comments=8,
        likes=30,
    )


def test_young_post_history_uses_same_age_snapshots_including_young_peers():
    selected_published = NOW - timedelta(hours=23)
    selected = _history_item(
        0,
        selected_published,
        [_history_snapshot("selected", NOW - timedelta(hours=2), 100)],
    )
    peers = []
    for index in range(6):
        published = NOW - timedelta(days=30) if index < 5 else NOW - timedelta(hours=22)
        snapshots = [_history_snapshot(f"p{index}-same-age", published + timedelta(hours=20), 90 + index * 5)]
        if index < 5:
            snapshots.extend(
                [
                    _history_snapshot(f"p{index}-early", published + timedelta(hours=2), 1),
                    _history_snapshot(f"p{index}-lifetime", NOW, 10_000),
                ]
            )
        peers.append(_history_item(index + 1, published, snapshots))

    snapshots = history_peer_snapshots(selected, [selected, *peers], selected["latest"], False, NOW)

    assert [snapshot.views for snapshot in snapshots] == [90, 95, 100, 105, 110, 115]


def test_young_post_report_counts_mature_ready_peers():
    selected_published = NOW - timedelta(hours=23)
    selected = _history_item(
        0,
        selected_published,
        [_history_snapshot("selected", NOW - timedelta(hours=2), 100)],
    )
    peers = [
        _history_item(
            index,
            NOW - timedelta(days=2),
            [_history_snapshot(f"p{index}", NOW - timedelta(days=2) + timedelta(hours=24), 100)],
        )
        for index in range(1, 6)
    ]

    result = analysis(selected, peers)

    assert result["comparable"] is False
    assert result["comparison_basis"] == "lifetime"
    assert result["comparable_count"] == 5
    assert result["not_comparable_reason"] == "too_few_posts"
    assert result["stands_out"] == result["weaker"] == result["usual_ranges"] == []


def test_refresh_flag_uses_single_24_hour_constant_and_only_metric_posts_are_listed():
    fresh, stale = item(1, 10, hours_old=24), item(2, 20, hours_old=25)
    empty = item(3, None, hours_old=1)
    for name in ("reach", "engagement_rate", "shares", "saves", "comments"):
        setattr(empty["latest"], name, None)
    posts = performance_posts([fresh, stale, empty], now=NOW)
    assert {post["tracked_post_id"] for post in posts} == {"t1", "t2"}
    assert next(post for post in posts if post["tracked_post_id"] == "t1")["needs_refresh"] is False
    assert next(post for post in posts if post["tracked_post_id"] == "t2")["needs_refresh"] is True
