"""Unit tests for the LLM provider layer and strict intent schema.

The real Gemini SDK client is replaced with a stub, so these tests never touch
the network and never need an API key.
"""

from datetime import UTC, datetime
from types import SimpleNamespace

import pytest
from pydantic import ValidationError

from app.assistant import provider as provider_module
from app.assistant.provider import (
    FakeLLMProvider,
    GeminiProvider,
    LLMError,
    _extract_json_object,
    get_llm_provider,
)
from app.assistant.schemas import InterpretRequest, LLMIntent

REQUEST = InterpretRequest(
    text="remind me to buy milk",
    timezone="Asia/Tashkent",
    now=datetime(2026, 12, 14, 9, 0, tzinfo=UTC),
)


class _StubModels:
    def __init__(self, responses: list[object]) -> None:
        self._responses = list(responses)
        self.calls: list[dict[str, object]] = []

    def generate_content(self, **kwargs: object) -> object:
        self.calls.append(kwargs)
        if not self._responses:
            raise AssertionError("stub received more calls than scripted responses")
        item = self._responses.pop(0)
        if isinstance(item, Exception):
            raise item
        return SimpleNamespace(text=item)


class _StubClient:
    def __init__(self, responses: list[object]) -> None:
        self.models = _StubModels(responses)


def _install_stub(monkeypatch: pytest.MonkeyPatch, responses: list[object]) -> _StubClient:
    from google import genai

    stub = _StubClient(responses)
    monkeypatch.setattr(genai, "Client", lambda api_key: stub)
    return stub


def _provider(model: str = "gemma-4-26b-a4b-it", max_retries: int = 1) -> GeminiProvider:
    return GeminiProvider(
        api_key="test-key", model=model, timeout_seconds=5.0, max_retries=max_retries
    )


# --- JSON extraction ---------------------------------------------------------


def test_extract_json_object_handles_plain_and_fenced_output() -> None:
    payload = '{"intent": "unknown", "confidence": 0.2}'
    assert _extract_json_object(payload) == {"intent": "unknown", "confidence": 0.2}
    assert _extract_json_object(f"```json\n{payload}\n```")["intent"] == "unknown"
    assert _extract_json_object(f"Here you go:\n{payload}\nDone.")["confidence"] == 0.2


@pytest.mark.parametrize("raw", ["", "no json here", "[1, 2, 3]", "{broken"])
def test_extract_json_object_rejects_unusable_output(raw: str) -> None:
    with pytest.raises(LLMError):
        _extract_json_object(raw)


# --- GeminiProvider ----------------------------------------------------------


def test_gemini_provider_returns_validated_intent(monkeypatch: pytest.MonkeyPatch) -> None:
    stub = _install_stub(
        monkeypatch,
        ['{"intent": "create_task", "confidence": 0.88, "title": "buy milk", '
         '"due_at": "2026-12-14T18:00:00Z"}'],
    )
    result = _provider().interpret(REQUEST)

    assert result.intent == "create_task"
    assert result.title == "buy milk"
    assert len(stub.models.calls) == 1


def test_gemini_provider_retries_once_on_invalid_json(monkeypatch: pytest.MonkeyPatch) -> None:
    stub = _install_stub(
        monkeypatch,
        [
            "this is not json",
            '{"intent": "create_task", "confidence": 0.7, "title": "buy milk"}',
        ],
    )
    result = _provider(max_retries=1).interpret(REQUEST)

    assert result.title == "buy milk"
    assert len(stub.models.calls) == 2


def test_gemini_provider_retries_after_network_error(monkeypatch: pytest.MonkeyPatch) -> None:
    stub = _install_stub(
        monkeypatch,
        [
            RuntimeError("connection reset"),
            '{"intent": "unknown", "confidence": 0.1}',
        ],
    )
    result = _provider(max_retries=1).interpret(REQUEST)

    assert result.intent == "unknown"
    assert len(stub.models.calls) == 2


def test_gemini_provider_raises_after_exhausting_retries(monkeypatch: pytest.MonkeyPatch) -> None:
    _install_stub(monkeypatch, ["nope", "still nope"])
    with pytest.raises(LLMError):
        _provider(max_retries=1).interpret(REQUEST)


def test_gemini_provider_rejects_smuggled_extra_fields(monkeypatch: pytest.MonkeyPatch) -> None:
    _install_stub(
        monkeypatch,
        [
            '{"intent": "create_task", "confidence": 0.9, "title": "x", '
            '"action": "delete_all"}'
        ],
    )
    with pytest.raises(LLMError):
        _provider(max_retries=0).interpret(REQUEST)


def test_gemini_provider_rejects_oversized_fields(monkeypatch: pytest.MonkeyPatch) -> None:
    _install_stub(
        monkeypatch,
        ['{"intent": "create_task", "confidence": 0.9, "title": "' + "x" * 201 + '"}'],
    )
    with pytest.raises(LLMError):
        _provider(max_retries=0).interpret(REQUEST)


def test_gemini_provider_reports_source_from_model_name(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _install_stub(monkeypatch, ['{"intent": "unknown", "confidence": 0.1}'])
    assert _provider("gemma-4-26b-a4b-it").source == "gemma"

    _install_stub(monkeypatch, ['{"intent": "unknown", "confidence": 0.1}'])
    assert _provider("gemini-2.5-flash").source == "gemini"


def test_gemini_provider_empty_response_is_an_error(monkeypatch: pytest.MonkeyPatch) -> None:
    _install_stub(monkeypatch, ["", ""])
    with pytest.raises(LLMError):
        _provider(max_retries=1).interpret(REQUEST)


def test_gemini_provider_sends_prompt_with_untrusted_delimiters(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    stub = _install_stub(monkeypatch, ['{"intent": "unknown", "confidence": 0.1}'])
    _provider().interpret(REQUEST)

    prompt = stub.models.calls[0]["contents"]
    assert isinstance(prompt, str)
    assert "<utterance>remind me to buy milk</utterance>" in prompt
    assert "Asia/Tashkent" in prompt


# --- provider factory --------------------------------------------------------


def test_get_llm_provider_returns_none_without_api_key(monkeypatch: pytest.MonkeyPatch) -> None:
    get_llm_provider.cache_clear()
    monkeypatch.setattr(
        provider_module,
        "get_settings",
        lambda: SimpleNamespace(
            GEMINI_API_KEY=None,
            LLM_MODEL="gemma-4-26b-a4b-it",
            LLM_TIMEOUT_SECONDS=10.0,
            LLM_MAX_RETRIES=1,
        ),
    )
    try:
        assert get_llm_provider() is None
    finally:
        get_llm_provider.cache_clear()


def test_get_llm_provider_builds_gemini_provider_when_configured(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    get_llm_provider.cache_clear()
    captured: dict[str, object] = {}

    class _FakeGemini:
        source = "gemma"
        model = "gemma-4-26b-a4b-it"

        def __init__(self, **kwargs: object) -> None:
            captured.update(kwargs)

        def interpret(self, request: InterpretRequest) -> LLMIntent:  # pragma: no cover
            raise NotImplementedError

    monkeypatch.setattr(provider_module, "GeminiProvider", _FakeGemini)
    monkeypatch.setattr(
        provider_module,
        "get_settings",
        lambda: SimpleNamespace(
            GEMINI_API_KEY="test-key",
            LLM_MODEL="gemma-4-26b-a4b-it",
            LLM_TIMEOUT_SECONDS=7.5,
            LLM_MAX_RETRIES=2,
        ),
    )
    try:
        provider = get_llm_provider()
    finally:
        get_llm_provider.cache_clear()

    assert isinstance(provider, _FakeGemini)
    assert captured == {
        "api_key": "test-key",
        "model": "gemma-4-26b-a4b-it",
        "timeout_seconds": 7.5,
        "max_retries": 2,
    }


# --- FakeLLMProvider ---------------------------------------------------------


def test_fake_provider_records_calls_and_validates_scripted_output() -> None:
    fake = FakeLLMProvider(
        responses={
            "remind me to buy milk": {
                "intent": "create_task",
                "confidence": 0.8,
                "title": "buy milk",
            }
        }
    )
    result = fake.interpret(REQUEST)

    assert result.title == "buy milk"
    assert fake.calls == [REQUEST]


def test_fake_provider_raises_for_unscripted_utterance() -> None:
    with pytest.raises(LLMError):
        FakeLLMProvider().interpret(REQUEST)


# --- LLMIntent schema --------------------------------------------------------


def test_llm_intent_rejects_extra_fields() -> None:
    with pytest.raises(ValidationError):
        LLMIntent.model_validate(
            {"intent": "create_task", "confidence": 0.9, "title": "x", "action": "delete"}
        )


@pytest.mark.parametrize(
    "payload",
    [
        {"intent": "create_task", "confidence": 0.9},
        {
            "intent": "create_event",
            "confidence": 0.9,
            "title": "x",
            "start": "2026-12-14T10:00:00Z",
            "end": "2026-12-14T09:00:00Z",
            "timezone": "UTC",
        },
        {"intent": "query_agenda", "confidence": 0.9, "from_utc": "2026-12-14T00:00:00Z"},
        {
            "intent": "query_agenda",
            "confidence": 0.9,
            "from_utc": "2026-12-15T00:00:00Z",
            "to_utc": "2026-12-14T00:00:00Z",
        },
        {"intent": "snooze", "confidence": 0.9},
    ],
)
def test_llm_intent_rejects_incoherent_payloads(payload: dict[str, object]) -> None:
    with pytest.raises(ValidationError):
        LLMIntent.model_validate(payload)


def test_llm_intent_rejects_naive_datetimes() -> None:
    with pytest.raises(ValidationError):
        LLMIntent.model_validate(
            {
                "intent": "create_task",
                "confidence": 0.9,
                "title": "x",
                "due_at": "2026-12-14T10:00:00",
            }
        )


def test_llm_intent_to_response_maps_each_intent() -> None:
    task = LLMIntent.model_validate(
        {"intent": "create_task", "confidence": 0.8, "title": "buy milk"}
    ).to_response("gemma")
    assert task.task is not None and task.task.title == "buy milk"
    assert task.parser_source == "gemma"

    event = LLMIntent.model_validate(
        {
            "intent": "create_event",
            "confidence": 0.8,
            "title": "dentist",
            "start": "2026-12-14T10:00:00Z",
            "end": "2026-12-14T11:00:00Z",
            "timezone": "UTC",
        }
    ).to_response("gemini")
    assert event.event is not None and event.event.title == "dentist"

    agenda = LLMIntent.model_validate(
        {
            "intent": "query_agenda",
            "confidence": 0.8,
            "from_utc": "2026-12-14T00:00:00Z",
            "to_utc": "2026-12-15T00:00:00Z",
        }
    ).to_response("gemma")
    assert agenda.agenda_query is not None

    action = LLMIntent.model_validate(
        {"intent": "snooze", "confidence": 0.8, "snooze_minutes": 10}
    ).to_response("gemma")
    assert action.task_action is not None
    assert action.task_action.snooze_minutes == 10
