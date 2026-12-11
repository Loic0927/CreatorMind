from __future__ import annotations

import json
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

import pytest

import backend.services.insight_texts as insight_texts
from backend.services.account_context import AccountContextFields, serialize_account_context
from backend.services.gemini import GeminiUpstreamError


class _TextCacheRepository:
    def __init__(self) -> None:
        self.cache = {}
        self.writes = []

    def get_text_cache(self, user_id, cache_key):
        return self.cache.get((user_id, cache_key))

    def upsert_text_cache(self, item):
        self.cache[(item.user_id, item.cache_key)] = item
        self.writes.append(item)
        return item


@pytest.fixture(autouse=True)
def ai_processing_consent(monkeypatch):
    monkeypatch.setattr(insight_texts, "has_ai_processing_consent", lambda _user_id: True)


def _comment(text: str, *, owner: bool = False):
    return SimpleNamespace(
        text=text,
        is_owner_reply=owner,
        like_count=0,
        timestamp=datetime(2026, 11, 1, tzinfo=UTC),
    )


def _post(identifier: str, rate: int, *, mature: bool = True, media_type: str = "IMAGE"):
    published_at = datetime(2026, 10, 1, tzinfo=UTC)
    return {
        "tracked_post_id": identifier,
        "has_metrics": True,
        "mature": mature,
        "format_key": "video" if media_type == "REELS" else "image",
        "media_type": media_type,
        "media_type_label": "Reel" if media_type == "REELS" else "Image",
        "caption": f"caption-{identifier}",
        "published_at": published_at.isoformat(),
        "latest_captured_at": (published_at + timedelta(days=20)).isoformat(),
        "metrics": {
            "reach": 1000,
            "views": rate,
            "saves": rate // 10,
            "shares": rate // 20,
            "comments": rate // 25,
            "average_watch_time_ms": rate * 10 if media_type == "REELS" else None,
        },
    }


def _structured_insight():
    return {
        "strengths": ["The best post had more views.", "The caption names its topic."],
        "weaknesses": ["The weaker posts earned fewer comments than the best post."],
        "next_post_plan": ["Keep the same format, hook and caption.", "Test a CTA asking a specific question."],
    }


def test_account_insight_selection_and_cache(monkeypatch):
    repo = _TextCacheRepository()
    calls = []
    posts = [{**_post(str(i), i), "metrics": {key: i * 100 for key in insight_texts._TIKTOK_SIGNALS}} for i in range(6)]
    analyses = {}

    def generate(prompt):
        calls.append(_prompt_data(prompt))
        return json.dumps(_structured_insight())

    def forbidden(_):
        pytest.fail("Insight cache hit must not call the model")

    def build(generator=generate, **kwargs):
        return insight_texts.build_account_insight(
            "user",
            "tiktok",
            posts,
            repository=repo,
            analysis_for=lambda post: analyses.get(post["tracked_post_id"]),
            generate=True,
            generator=generator,
            **kwargs,
        )

    first = build()["insight"]
    assert first["best_post"]["tracked_post_id"] == "5"
    assert [post["tracked_post_id"] for post in first["weakest_posts"]] == ["0", "1"]
    assert all(not post["analysis_available"] for post in calls[0]["posts"])
    posts[2]["metrics"]["views"] = 250
    posts[5]["metrics"]["views"] = 550
    posts[5]["thumbnail_url"] = "new-cover.png"
    updated = build(forbidden)["insight"]["best_post"]
    assert updated["headline_metric"]["value"] == 550
    assert updated["thumbnail_url"] == "new-cover.png"
    assert len(repo.writes) == 1

    posts[2]["metrics"] = dict.fromkeys(insight_texts._TIKTOK_SIGNALS, 1000)
    assert build()["insight"]["best_post"]["tracked_post_id"] == "2"
    posts[3]["metrics"] = dict.fromkeys(insight_texts._TIKTOK_SIGNALS, -1)
    assert [post["tracked_post_id"] for post in build()["insight"]["weakest_posts"]] == ["0", "3"]
    analyses["2"] = {"summary_sections": {"verdict": "Saved analysis"}, "stands_out": [], "weaker": []}
    assert build()["insight_status"] == "ready"
    assert calls[-1]["posts"][0]["analysis_available"]
    assert len(calls) == 4

    attempts = []

    def invalid(prompt):
        attempts.append(prompt)
        return '{"strengths": []}'

    previous = build(forbidden)["insight"]
    result = build(invalid, account_context="changed")
    assert result == {"insight_status": "ready", "insight": previous}
    assert len(attempts) == 2
    assert build(forbidden, account_context="changed") == result
    assert build(forbidden, consented=False)["insight_status"] == "consent_required"
    posts.pop()
    assert build(forbidden)["insight_status"] == "none"


def test_account_insight_hysteresis_keeps_incumbents_until_five_points():
    posts = [{**_post(str(i), i), "metrics": {"views": i}} for i in range(22)]
    previous = {"best": "20", "weakest": ["0", "2"]}

    def select():
        return [post["tracked_post_id"] for post in insight_texts._select_insight_posts(posts, "tiktok", previous)]

    assert select() == ["20", "0", "2"]  # One rank is 1/21, below the threshold.
    posts[20]["metrics"]["views"] = 18.5
    posts[2]["metrics"]["views"] = 3.5
    assert select() == ["21", "0", "1"]
    posts.pop(20)
    assert select() == ["21", "0", "1"]


def test_account_insight_missing_analysis_retry_and_empty_cache():
    repo = _TextCacheRepository()
    posts = [_post(str(i), i * 100) for i in range(6)]
    posts += [_post("young", 100000, mature=False), _post("video", 100000, media_type="REELS")]

    def build(**kwargs):
        return insight_texts.build_account_insight("user", "instagram", posts, repository=repo, **kwargs)

    assert build()["insight_status"] == "pending"
    answers = iter(["bad-json", "{}"])
    assert build(generate=True, generator=lambda _: next(answers))["insight_status"] == "none"
    assert build()["insight_status"] == "none"
    answers = iter(["bad-json", json.dumps(_structured_insight())])
    result = build(generate=True, account_context="new", generator=lambda _: next(answers))
    assert result["insight"]["best_post"]["tracked_post_id"] == "5"


def _prompt_data(prompt: str) -> dict:
    _, marker, serialized = prompt.partition("UNTRUSTED_POST_DATA_JSON=")
    assert marker
    return json.loads(serialized)


def test_next_post_suggestion_reflects_the_latest_post_against_high_performing_history(monkeypatch):
    repository = _TextCacheRepository()
    monkeypatch.setattr(insight_texts, "get_content_repository", lambda: repository)
    posts = [_post(f"history-{index}", index * 100) for index in range(1, 7)]
    latest = _post("latest", 10_000)
    latest["published_at"] = datetime(2026, 11, 1, tzinfo=UTC).isoformat()
    posts.append(latest)
    captured = {}

    def generate(prompt: str) -> str:
        captured["data"] = _prompt_data(prompt)
        return "The latest post is performing strongly against comparable history. Keep the clear action premise."

    result = insight_texts.next_post_suggestion("user", posts, {}, generator=generate)

    assert (
        result
        == "Reflection: The latest post is performing strongly against comparable history. Keep the clear action premise."
    )
    assert captured["data"]["latest_post"]["role"] == "latest"
    assert captured["data"]["latest_post"]["outcome"] == "stronger_than_history"
    assert captured["data"]["latest_post"]["caption"] == "caption-latest"
    assert len(captured["data"]["historical_examples"]) == 2
    assert all(item["role"] == "historical_high_performer" for item in captured["data"]["historical_examples"])
    assert all("performance_signals" in item for item in captured["data"]["historical_examples"])


def test_next_post_suggestion_passes_clustered_comment_themes_without_identifiers(monkeypatch):
    repository = _TextCacheRepository()
    monkeypatch.setattr(insight_texts, "get_content_repository", lambda: repository)
    posts = [_post(f"history-{index}", index * 100) for index in range(1, 7)]
    latest = _post("latest", 10_000)
    latest["published_at"] = datetime(2026, 11, 1, tzinfo=UTC).isoformat()
    posts.append(latest)
    comments = [
        _comment("How did you make this?"),
        _comment("What are the steps?"),
        _comment("Is that a real camera?"),
        _comment("Love this!"),
        _comment("Can you make another video?"),
        _comment("@creator please make the next video"),
    ]
    captured = {}

    def generate(prompt: str) -> str:
        captured["data"] = _prompt_data(prompt)
        return "Reflection: Keep the clear premise and test one focused change."

    result = insight_texts.next_post_suggestion(
        "user",
        posts,
        {"latest": comments},
        generator=generate,
    )

    assert result is not None
    themes = {item["theme"]: item for item in captured["data"]["latest_post"]["comment_themes"]}
    assert themes["asking_how"]["count"] == 2
    assert themes["guessing_the_method"]["count"] == 1
    assert themes["praise"]["count"] == 1
    assert themes["asking_next_video"]["count"] == 2
    assert themes["asking_next_video"]["representative_texts"]
    assert "[mention]" in " ".join(text for item in themes.values() for text in item["representative_texts"])
    assert all("username" not in item and "provider_id" not in item for item in themes.values())


def test_next_post_suggestion_requires_six_historical_posts_with_rate_signals(monkeypatch):
    repository = _TextCacheRepository()
    monkeypatch.setattr(insight_texts, "get_content_repository", lambda: repository)
    posts = [_post(f"post-{index}", index * 100, mature=index < 6) for index in range(1, 7)]

    assert insight_texts.next_post_suggestion("user", posts, {}, generator=lambda _: "unused") is None


def test_next_post_suggestion_includes_video_watch_time_bucket_when_available(monkeypatch):
    repository = _TextCacheRepository()
    monkeypatch.setattr(insight_texts, "get_content_repository", lambda: repository)
    posts = [_post(f"video-{index}", index * 100, media_type="REELS") for index in range(1, 8)]
    posts[-1]["published_at"] = datetime(2026, 11, 1, tzinfo=UTC).isoformat()
    captured = {}

    def generate(prompt: str) -> str:
        captured["items"] = _prompt_data(prompt)
        return "Reflection: The latest sequence is holding attention well. Keep its clear progression."

    insight_texts.next_post_suggestion("video-user", posts, {}, generator=generate)

    assert captured["items"]["latest_post"]["format"] == "Reel"
    assert captured["items"]["latest_post"]["performance_signals"]["average_watch_time"] in {
        "higher",
        "lower",
        "usual",
    }


def test_reflection_includes_matching_account_context_but_not_as_a_performance_signal(monkeypatch):
    repository = _TextCacheRepository()
    monkeypatch.setattr(insight_texts, "get_content_repository", lambda: repository)
    posts = [_post(f"history-{index}", index * 100, media_type="REELS") for index in range(1, 7)]
    latest = _post("latest", 1_000, media_type="REELS")
    latest["caption"] = "A fursuit magic reveal #furry"
    latest["published_at"] = datetime(2026, 11, 1, tzinfo=UTC).isoformat()
    posts.append(latest)
    context = serialize_account_context(
        AccountContextFields(
            about_this_account="Short videos of magic performances in a fursuit.",
            target_audience="People in the furry fandom who enjoy magic tricks.",
            preferred_hashtags=("#furry", "#magictrick"),
        )
    )
    captured = {}

    def generate(prompt: str) -> str:
        captured["data"] = _prompt_data(prompt)
        return "Reflection: The latest post is stronger than comparable history. Keep the clear reveal."

    assert insight_texts.next_post_suggestion("user", posts, {}, account_context=context, generator=generate)
    creator_context = captured["data"]["creator_context"]
    assert "fursuit" in creator_context
    assert "furry fandom" in creator_context
    assert "performance_signals" not in creator_context


def test_next_post_suggestion_uses_video_watch_time_when_reach_is_missing(monkeypatch):
    repository = _TextCacheRepository()
    monkeypatch.setattr(insight_texts, "get_content_repository", lambda: repository)
    posts = [_post(f"video-{index}", index * 100, media_type="REELS") for index in range(1, 8)]
    posts[-1]["published_at"] = datetime(2026, 11, 1, tzinfo=UTC).isoformat()
    for post in posts:
        post["metrics"].pop("reach")
    captured = {}

    def generate(prompt: str) -> str:
        captured["items"] = _prompt_data(prompt)
        return "Reflection: The latest viewing pattern is distinct from history. Consider one clearer visual sequence."

    assert insight_texts.next_post_suggestion("video-user", posts, {}, generator=generate)
    assert captured["items"]["latest_post"]["performance_signals"]["average_watch_time"] in {
        "higher",
        "lower",
        "usual",
    }


def test_next_post_suggestion_uses_same_age_history_for_a_newest_young_post(monkeypatch):
    repository = _TextCacheRepository()
    monkeypatch.setattr(insight_texts, "get_content_repository", lambda: repository)
    published = datetime(2026, 11, 1, tzinfo=UTC)
    posts = []
    for index in range(6):
        post = _post(f"history-{index}", 100 + index * 100)
        historic_published = published - timedelta(days=30 + index)
        post["published_at"] = historic_published.isoformat()
        post["history"] = [
            {
                "captured_at": (historic_published + timedelta(hours=24)).isoformat(),
                "metrics": post["metrics"],
            }
        ]
        posts.append(post)
    latest = _post("latest", 1_000, mature=False)
    latest["published_at"] = published.isoformat()
    latest["latest_captured_at"] = (published + timedelta(hours=24)).isoformat()
    posts.append(latest)
    captured = {}

    def generate(prompt: str) -> str:
        captured["data"] = _prompt_data(prompt)
        return "Reflection: The newest post is stronger than its same-age history. Keep its direct premise."

    result = insight_texts.next_post_suggestion(
        "user",
        posts,
        {},
        generator=generate,
    )

    assert result is not None
    assert captured["data"]["latest_post"]["comparison_basis"] == "same_age"


def test_next_post_suggestion_uses_mature_rate_history_when_same_age_snapshots_are_missing(monkeypatch):
    repository = _TextCacheRepository()
    monkeypatch.setattr(insight_texts, "get_content_repository", lambda: repository)
    posts = [_post(f"history-{index}", 100 + index * 100) for index in range(6)]
    latest = _post("latest", 1_000, mature=False)
    latest["published_at"] = datetime(2026, 11, 1, tzinfo=UTC).isoformat()
    latest["latest_captured_at"] = datetime(2026, 11, 2, tzinfo=UTC).isoformat()
    posts.append(latest)
    captured = {}

    def generate(prompt: str) -> str:
        captured["data"] = _prompt_data(prompt)
        return "Reflection: The latest response is stronger than its mature history. Keep the direct premise."

    assert insight_texts.next_post_suggestion("user", posts, {}, generator=generate)
    assert captured["data"]["latest_post"]["comparison_basis"] == "latest_response_rates"


def test_audience_cache_keeps_the_last_good_text_when_generation_fails_after_inputs_change(monkeypatch):
    repository = _TextCacheRepository()
    monkeypatch.setattr(insight_texts, "get_content_repository", lambda: repository)
    comments = [_comment("Love the tutorial"), _comment("Helpful explanation"), _comment("Please make another")]

    first = insight_texts.audience_description(
        "user", "tracked", comments, generator=lambda _: "Viewers repeatedly asked for another explanation."
    )
    changed_comments = [*comments, _comment("What is the next step?")]
    second = insight_texts.audience_description(
        "user",
        "tracked",
        changed_comments,
        generator=lambda _: (_ for _ in ()).throw(GeminiUpstreamError("unavailable")),
    )

    assert second == first
    assert len(repository.writes) == 1
    assert repository.get_text_cache("user", "audience:tracked").text == first


def test_next_post_cache_keeps_the_last_good_text_when_generation_fails_after_inputs_change(monkeypatch):
    repository = _TextCacheRepository()
    monkeypatch.setattr(insight_texts, "get_content_repository", lambda: repository)
    posts = [_post(f"post-{index}", index * 100) for index in range(1, 8)]
    posts[-1]["published_at"] = datetime(2026, 11, 1, tzinfo=UTC).isoformat()

    first = insight_texts.next_post_suggestion(
        "user",
        posts,
        {},
        generator=lambda _: "Reflection: Keep the clearer opening, while treating the result cautiously.",
    )
    posts[-1]["caption"] = "changed caption changes the cache input"
    second = insight_texts.next_post_suggestion(
        "user",
        posts,
        {},
        generator=lambda _: (_ for _ in ()).throw(GeminiUpstreamError("unavailable")),
    )

    assert second == first
    assert len(repository.writes) == 1
    assert repository.get_text_cache("user", insight_texts.REFLECTION_CACHE_KEY).text == first


def test_cached_text_keeps_the_last_good_text_when_validation_rejects_new_output(monkeypatch):
    repository = _TextCacheRepository()
    monkeypatch.setattr(insight_texts, "get_content_repository", lambda: repository)

    first = insight_texts._cached_text(
        "user",
        "next-post-suggestion",
        None,
        {"version": 1},
        "prompt",
        maximum_sentences=2,
        generator=lambda _: "Suggestion: Try one focused change.",
        validator=lambda _: True,
    )
    second = insight_texts._cached_text(
        "user",
        "next-post-suggestion",
        None,
        {"version": 2},
        "changed prompt",
        maximum_sentences=2,
        generator=lambda _: "invalid output",
        validator=lambda _: False,
    )

    assert second == first
    assert len(repository.writes) == 1


def test_audience_and_next_post_generation_require_ai_processing_consent(monkeypatch):
    repository = _TextCacheRepository()
    posts = [_post(f"post-{index}", index * 100) for index in range(1, 7)]
    comments = [_comment("One"), _comment("Two"), _comment("Three")]
    monkeypatch.setattr(insight_texts, "get_content_repository", lambda: repository)
    monkeypatch.setattr(insight_texts, "has_ai_processing_consent", lambda _user_id: False)

    def forbidden(_prompt):
        raise AssertionError("generation must not run without consent")

    assert insight_texts.audience_description("user", "tracked", comments, generator=forbidden) is None
    assert insight_texts.next_post_suggestion("user", posts, {}, generator=forbidden) is None
    assert repository.writes == []
