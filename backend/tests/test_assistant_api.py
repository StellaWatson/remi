"""Endpoint and pipeline tests for /api/v1/assistant/interpret."""

import logging

from fastapi.testclient import TestClient

from app.assistant.provider import FakeLLMProvider, LLMError, get_llm_provider
from app.main import app

NOW = "2026-12-14T09:00:00Z"  # Monday 14:00 in Tashkent


def _headers(client: TestClient, email: str = "assistant@example.com") -> dict[str, str]:
    resp = client.post(
        "/api/v1/auth/register",
        json={
            "email": email,
            "password": "strong-password-123",
            "timezone": "Asia/Tashkent",
            "birth_date": "1995-05-17",
        },
    )
    assert resp.status_code == 201
    return {"Authorization": f"Bearer {resp.json()['tokens']['access_token']}"}


def _interpret(
    client: TestClient,
    headers: dict[str, str],
    text: str,
    timezone: str = "Asia/Tashkent",
    now: str = NOW,
):
    return client.post(
        "/api/v1/assistant/interpret",
        headers=headers,
        json={"text": text, "timezone": timezone, "now": now},
    )


def _use_provider(fake: FakeLLMProvider) -> None:
    app.dependency_overrides[get_llm_provider] = lambda: fake


def test_interpret_requires_authentication(client: TestClient) -> None:
    resp = client.post(
        "/api/v1/assistant/interpret",
        json={"text": "remind me to call mom", "timezone": "UTC", "now": NOW},
    )
    assert resp.status_code == 401


def test_interpret_rejects_naive_now_and_unknown_timezone(client: TestClient) -> None:
    headers = _headers(client)
    naive = _interpret(client, headers, "remind me to call mom", now="2026-12-14T09:00:00")
    assert naive.status_code == 422

    bad_tz = _interpret(client, headers, "remind me to call mom", timezone="Mars/Phobos")
    assert bad_tz.status_code == 422

    too_long = _interpret(client, headers, "x" * 501)
    assert too_long.status_code == 422


def test_interpret_returns_rules_intent_without_saving(client: TestClient) -> None:
    headers = _headers(client)
    resp = _interpret(client, headers, "remind me to call mom tomorrow at 5 pm")
    assert resp.status_code == 200
    body = resp.json()
    assert body["intent"] == "create_task"
    assert body["parser_source"] == "rules"
    assert body["task"]["title"] == "call mom"
    assert body["task"]["due_at"] == "2026-12-15T12:00:00Z"

    tasks = client.get("/api/v1/tasks", headers=headers)
    assert tasks.status_code == 200
    assert tasks.json() == []


def test_interpret_uses_llm_for_low_confidence_rules(client: TestClient) -> None:
    headers = _headers(client)
    fake = FakeLLMProvider(
        default={
            "intent": "create_task",
            "confidence": 0.88,
            "title": "buy milk",
            "due_at": "2026-12-14T18:00:00Z",
        }
    )
    _use_provider(fake)
    try:
        resp = _interpret(client, headers, "remind me to buy milk")
    finally:
        app.dependency_overrides.pop(get_llm_provider, None)

    assert resp.status_code == 200
    body = resp.json()
    assert body["parser_source"] == "gemini"
    assert body["task"]["due_at"] == "2026-12-14T18:00:00Z"
    assert len(fake.calls) == 1
    assert fake.calls[0].text == "remind me to buy milk"


def test_interpret_skips_llm_when_rules_are_confident(client: TestClient) -> None:
    headers = _headers(client)
    fake = FakeLLMProvider(default={"intent": "unknown", "confidence": 0.99})
    _use_provider(fake)
    try:
        resp = _interpret(client, headers, "what's on my calendar today?")
    finally:
        app.dependency_overrides.pop(get_llm_provider, None)

    assert resp.json()["parser_source"] == "rules"
    assert fake.calls == []


def test_interpret_falls_back_when_llm_is_unavailable(client: TestClient) -> None:
    headers = _headers(client)
    fake = FakeLLMProvider(error=LLMError("quota exceeded"))
    _use_provider(fake)
    try:
        resp = _interpret(client, headers, "remind me to buy milk")
    finally:
        app.dependency_overrides.pop(get_llm_provider, None)

    assert resp.status_code == 200
    body = resp.json()
    assert body["parser_source"] == "rules"
    assert body["intent"] == "create_task"
    assert body["confidence"] < 0.65
    assert len(fake.calls) == 1


def test_interpret_falls_back_when_llm_output_is_invalid(client: TestClient) -> None:
    headers = _headers(client)
    fake = FakeLLMProvider(
        default={
            "intent": "create_task",
            "confidence": 0.9,
            "title": "buy milk",
            # Schema violation: extra fields are forbidden.
            "action": "delete_everything",
        }
    )
    _use_provider(fake)
    try:
        resp = _interpret(client, headers, "remind me to buy milk")
    finally:
        app.dependency_overrides.pop(get_llm_provider, None)

    assert resp.status_code == 200
    assert resp.json()["parser_source"] == "rules"


def test_interpret_does_not_log_raw_utterance(client: TestClient, caplog) -> None:
    headers = _headers(client)
    with caplog.at_level(logging.INFO, logger="voicetodo.assistant"):
        _interpret(client, headers, "remind me to call mom tomorrow at 5 pm")
    assert "call mom" not in caplog.text
    assert "intent=create_task" in caplog.text


def test_openapi_documents_assistant_endpoint(client: TestClient) -> None:
    schema = client.get("/openapi.json").json()
    assert "/api/v1/assistant/interpret" in schema["paths"]


def test_llm_event_without_end_or_timezone_gets_safe_defaults(client: TestClient) -> None:
    """Models often omit end/timezone; that must not turn a clear request into 'unknown'."""
    headers = _headers(client)
    fake = FakeLLMProvider(
        default={
            "intent": "create_event",
            "confidence": 0.9,
            "title": "dentist",
            "start": "2026-12-18T10:00:00Z",
        }
    )
    _use_provider(fake)
    try:
        resp = _interpret(client, headers, "hmm can you put the dentist thing in for friday")
    finally:
        app.dependency_overrides.pop(get_llm_provider, None)

    assert resp.status_code == 200
    body = resp.json()
    assert body["intent"] == "create_event"
    assert body["parser_source"] == "gemini"
    assert body["event"]["start"] == "2026-12-18T10:00:00Z"
    assert body["event"]["end"] == "2026-12-18T11:00:00Z"
    assert body["event"]["timezone"] == "Asia/Tashkent"


def test_llm_event_without_start_is_still_rejected(client: TestClient) -> None:
    headers = _headers(client)
    fake = FakeLLMProvider(
        default={"intent": "create_event", "confidence": 0.9, "title": "dentist"}
    )
    _use_provider(fake)
    try:
        resp = _interpret(client, headers, "hmm can you put the dentist thing in")
    finally:
        app.dependency_overrides.pop(get_llm_provider, None)

    assert resp.status_code == 200
    assert resp.json()["parser_source"] == "rules"  # fell back; nothing invented
