import json
from types import SimpleNamespace

import httpx
import pytest

import backend.services.gemini as gemini
from backend.services.gemini import (
    GeminiConfigurationError,
    GeminiGeneration,
    GeminiUpstreamError,
    generate_gemini_content,
)
from backend.services.instagram_feedback import VideoSummaryInterpretation


class FakeModels:
    def __init__(self, response_text: str = "Generated strategy"):
        self.response_text = response_text
        self.calls: list[dict] = []

    def generate_content(self, *, model: str, contents):
        self.calls.append({"model": model, "contents": contents})
        return SimpleNamespace(text=self.response_text)


class FakeClient:
    def __init__(self, response_text: str = "Generated strategy"):
        self.models = FakeModels(response_text)


def test_normal_response_is_parsed_and_trimmed():
    client = FakeClient("  Generated strategy\n")

    result = generate_gemini_content(
        "Analyze this post",
        api_key="unit-test-key",
        model_name="unit-test-model",
        client_factory=lambda api_key, model_name: client,
    )

    assert result == "Generated strategy"


def test_prompt_and_configuration_are_passed_to_client():
    client = FakeClient()
    received = {}

    def factory(api_key: str, model_name: str):
        received.update(api_key=api_key, model_name=model_name)
        return client

    prompt = "Improve the first two seconds of this video"
    generate_gemini_content(
        prompt,
        api_key="unit-test-key",
        model_name="configured-model",
        client_factory=factory,
    )

    assert received == {
        "api_key": "unit-test-key",
        "model_name": "configured-model",
    }
    assert client.models.calls == [{"model": "configured-model", "contents": prompt}]


def test_image_and_prompt_are_passed_as_multimodal_content():
    client = FakeClient()
    image_part = object()

    generate_gemini_content(
        "Describe this image",
        image_bytes=b"image-bytes",
        image_mime_type="image/png",
        api_key="unit-test-key",
        model_name="configured-model",
        client_factory=lambda api_key, model_name: client,
        image_part_factory=lambda data, mime_type: image_part,
    )

    assert client.models.calls == [
        {
            "model": "configured-model",
            "contents": [image_part, "Describe this image"],
        }
    ]


def test_upstream_error_preserves_safe_provider_diagnostics(monkeypatch):
    class ProviderError(RuntimeError):
        status_code = 400
        message = "INVALID_ARGUMENT: response_schema rejected private-api-key"

    class FailingModels:
        def generate_content(self, *, model: str, contents):
            raise ProviderError("request failed for private prompt")

    class FailingClient:
        models = FailingModels()

    log_calls = []
    monkeypatch.setattr(gemini.LOGGER, "error", lambda *args: log_calls.append(args))

    with pytest.raises(GeminiUpstreamError) as failure:
        generate_gemini_content(
            "private prompt",
            api_key="private-api-key",
            model_name="configured-model",
            client_factory=lambda api_key, model_name: FailingClient(),
        )

    assert (
        str(failure.value) == "Gemini request failed (HTTP 400): INVALID_ARGUMENT: response_schema rejected [REDACTED]"
    )
    assert failure.value.status_code == 400
    assert "private-api-key" not in str(failure.value)
    assert "private prompt" not in str(failure.value)
    assert isinstance(failure.value.__cause__, ProviderError)
    assert log_calls == [
        (
            "gemini_request_failed status_code=%s message=%s",
            400,
            "INVALID_ARGUMENT: response_schema rejected [REDACTED]",
        )
    ]


def test_missing_api_key_has_explicit_error(monkeypatch):
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)

    with pytest.raises(GeminiConfigurationError) as failure:
        generate_gemini_content(
            "Analyze this post",
            model_name="configured-model",
            client_factory=lambda api_key, model_name: FakeClient(),
        )

    assert str(failure.value) == "GEMINI_API_KEY is not configured."


def test_model_name_comes_from_environment(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "unit-test-key")
    monkeypatch.setenv("GEMINI_MODEL", "environment-selected-model")
    received = {}

    def factory(api_key: str, model_name: str):
        received["model_name"] = model_name
        return FakeClient()

    generate_gemini_content("Analyze this post", client_factory=factory)

    assert received["model_name"] == "environment-selected-model"


def test_generation_options_and_token_usage_are_exposed_without_breaking_text_callers(monkeypatch):
    response = SimpleNamespace(
        text="Structured response",
        usage_metadata=SimpleNamespace(prompt_token_count=11, candidates_token_count=5, total_token_count=16),
        candidates=[SimpleNamespace(finish_reason=SimpleNamespace(value="MAX_TOKENS"))],
    )
    calls = []

    class ConfigModels:
        def generate_content(self, **kwargs):
            calls.append(kwargs)
            return response

    client = SimpleNamespace(models=ConfigModels())
    config = object()
    received = {}

    def configuration(**kwargs):
        received.update(kwargs)
        return config

    monkeypatch.setattr(gemini, "_generation_config", configuration)
    result = generate_gemini_content(
        "Return JSON",
        api_key="unit-test-key",
        model_name="configured-model",
        client_factory=lambda api_key, model_name: client,
        system_instruction="Follow the schema.",
        temperature=0.2,
        max_output_tokens=80,
        response_mime_type="application/json",
        response_schema={"type": "object"},
        thinking_level="low",
        timeout_ms=12_000,
        return_usage=True,
    )

    assert isinstance(result, GeminiGeneration)
    assert result.text == "Structured response"
    assert result.token_usage == {
        "prompt_token_count": 11,
        "candidates_token_count": 5,
        "total_token_count": 16,
    }
    assert result.finish_reason == "MAX_TOKENS"
    assert received == {
        "system_instruction": "Follow the schema.",
        "temperature": 0.2,
        "max_output_tokens": 80,
        "response_mime_type": "application/json",
        "response_schema": {"type": "object"},
        "thinking_level": "low",
    }
    assert calls == [{"model": "configured-model", "contents": "Return JSON", "config": config}]


def test_empty_response_preserves_finish_reason_and_usage(monkeypatch):
    response = SimpleNamespace(
        text="",
        usage_metadata=SimpleNamespace(thoughts_token_count=2048, total_token_count=2048),
        candidates=[SimpleNamespace(finish_reason=SimpleNamespace(value="MAX_TOKENS"))],
    )

    class ConfigModels:
        def generate_content(self, **_kwargs):
            return response

    monkeypatch.setattr(gemini, "_generation_config", lambda **_kwargs: object())
    with pytest.raises(GeminiUpstreamError, match="finish_reason=MAX_TOKENS") as failure:
        generate_gemini_content(
            "Return JSON",
            api_key="unit-test-key",
            model_name="configured-model",
            client_factory=lambda api_key, model_name: SimpleNamespace(models=ConfigModels()),
            max_output_tokens=2048,
            return_usage=True,
        )

    assert failure.value.finish_reason == "MAX_TOKENS"
    assert failure.value.token_usage == {"thoughts_token_count": 2048, "total_token_count": 2048}


def test_response_schema_sent_to_gemini_strips_additional_properties_recursively_without_mutating_caller(
    monkeypatch,
):
    schema = {
        "type": "object",
        "properties": {
            "evidence": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {"statement": {"type": "string"}},
                    "additionalProperties": False,
                },
            },
            "choice": {
                "anyOf": [
                    {"type": "object", "additionalProperties": False},
                    {"type": "string"},
                ]
            },
        },
        "additionalProperties": False,
    }
    calls = []

    def configuration(**kwargs):
        return kwargs

    class ConfigModels:
        def generate_content(self, **kwargs):
            calls.append(kwargs)
            return SimpleNamespace(text='{"ok":true}')

    monkeypatch.setattr(gemini, "_generation_config", configuration)
    generate_gemini_content(
        "Return JSON",
        api_key="unit-test-key",
        model_name="configured-model",
        client_factory=lambda api_key, model_name: SimpleNamespace(models=ConfigModels()),
        response_mime_type="application/json",
        response_schema=schema,
    )

    sent_schema = calls[0]["config"]["response_schema"]

    def assert_no_additional_properties(value):
        if isinstance(value, dict):
            assert "additionalProperties" not in value
            for nested in value.values():
                assert_no_additional_properties(nested)
        elif isinstance(value, list):
            for nested in value:
                assert_no_additional_properties(nested)

    assert_no_additional_properties(sent_schema)
    assert schema["additionalProperties"] is False
    assert schema["properties"]["evidence"]["items"]["additionalProperties"] is False


def test_video_summary_schema_sends_grounded_edit_choices_to_gemini():
    from google import genai
    from google.genai import types

    payload = {
        "interpretation": "A shorter setup may make the reveal easier to follow.",
        "next_test": {"cue": "key_moment_description", "edit": "preview_earlier", "content_type": "demonstration"},
    }

    def respond(request):
        schema = json.loads(request.content)["generationConfig"]["responseSchema"]
        edit = schema["properties"]["next_test"]
        assert set(edit["required"]) == {"cue", "edit", "content_type"}
        assert "key_moment_description" in edit["properties"]["cue"]["enum"]
        return httpx.Response(200, json={"candidates": [{"content": {"parts": [{"text": json.dumps(payload)}]}}]})

    options = types.HttpOptions(client_args={"transport": httpx.MockTransport(respond)})
    with genai.Client(api_key="test-key", http_options=options) as client:
        result = generate_gemini_content(
            "Return a grounded edit",
            api_key="test-key",
            model_name="gemini-3-flash-preview",
            client_factory=lambda *_: client,
            response_mime_type="application/json",
            response_schema=VideoSummaryInterpretation.model_json_schema(),
        )
    assert VideoSummaryInterpretation.model_validate_json(result).next_test.edit == "preview_earlier"
