"""LLM provider abstraction with a Gemini/Gemma implementation and a test fake.

Tests never touch the network: they inject ``FakeLLMProvider``. The real provider
is only constructed when ``GEMINI_API_KEY`` is configured.
"""

import json
import logging
import re
from functools import lru_cache
from typing import Any, Protocol

from pydantic import ValidationError

from app.assistant.prompts import SYSTEM_INSTRUCTION, build_user_prompt
from app.assistant.schemas import InterpretRequest, LLMIntent, ParserSource
from app.config import get_settings

logger = logging.getLogger("voicetodo.assistant.provider")

# Thinking-capable Gemini models spend part of the budget on hidden reasoning
# before emitting JSON, so a tight cap truncates the intent mid-object.
_MAX_OUTPUT_TOKENS = 2048


class LLMError(Exception):
    """Raised when the LLM is unavailable or returns unusable output."""


class LLMProvider(Protocol):
    """Contract for any intent-parsing model backend."""

    source: ParserSource
    model: str

    def interpret(self, request: InterpretRequest) -> LLMIntent:
        """Return schema-validated intent output for one utterance."""
        ...


def _extract_json_object(raw_text: str) -> dict[str, Any]:
    """Extract the first JSON object from model output, tolerating code fences."""
    cleaned = raw_text.strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned)
        cleaned = re.sub(r"\s*```$", "", cleaned)

    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start == -1 or end <= start:
        raise LLMError("LLM response did not contain a JSON object")

    try:
        payload = json.loads(cleaned[start : end + 1])
    except json.JSONDecodeError as exc:
        raise LLMError("LLM response was not valid JSON") from exc

    if not isinstance(payload, dict):
        raise LLMError("LLM response JSON was not an object")
    return payload


class GeminiProvider:
    """Gemini API provider using the official google-genai SDK.

    Supports Gemma and Gemini models; defaults to Gemma per project policy.
    Structured output is enforced locally with Pydantic because not every model
    variant supports response schemas, and we retry once on invalid JSON.
    """

    def __init__(
        self,
        api_key: str,
        model: str,
        timeout_seconds: float = 10.0,
        max_retries: int = 1,
    ) -> None:
        try:
            from google import genai
            from google.genai import types
        except ImportError as exc:  # pragma: no cover - dependency is pinned
            raise LLMError("google-genai is not installed") from exc

        self._genai = genai
        self._types = types
        self._client = genai.Client(api_key=api_key)
        self.model = model
        self._timeout_seconds = timeout_seconds
        self._max_retries = max_retries
        self.source: ParserSource = "gemma" if "gemma" in model.lower() else "gemini"

    def _response_text(self, response: object) -> str:
        text = getattr(response, "text", None)
        if not text:
            raise LLMError("LLM returned an empty response")
        return str(text)

    def interpret(self, request: InterpretRequest) -> LLMIntent:
        """Call the model and validate its JSON strictly; retry once on failure."""
        prompt = build_user_prompt(
            text=request.text,
            timezone=request.timezone,
            now_iso=request.now.isoformat(),
            json_schema=LLMIntent.model_json_schema(),
            language=request.language,
        )
        config = self._types.GenerateContentConfig(
            system_instruction=SYSTEM_INSTRUCTION,
            temperature=0.0,
            max_output_tokens=_MAX_OUTPUT_TOKENS,
            response_mime_type="application/json",
            http_options=self._types.HttpOptions(
                timeout=int(self._timeout_seconds * 1000)
            ),
        )

        attempts = self._max_retries + 1
        last_error: Exception | None = None
        for attempt in range(1, attempts + 1):
            try:
                response = self._client.models.generate_content(
                    model=self.model,
                    contents=prompt,
                    config=config,
                )
                payload = _extract_json_object(self._response_text(response))
                return LLMIntent.model_validate(payload)
            except (LLMError, ValidationError, ValueError) as exc:
                last_error = exc
                logger.warning(
                    "LLM output rejected (attempt %s/%s): %s", attempt, attempts, exc
                )
            except Exception as exc:  # network, auth, quota
                last_error = exc
                logger.warning(
                    "LLM call failed (attempt %s/%s): %s", attempt, attempts, exc
                )

        raise LLMError("LLM did not return a valid intent") from last_error


class FakeLLMProvider:
    """Deterministic provider for tests; records calls and returns scripted JSON."""

    source: ParserSource = "gemini"
    model = "fake-model"

    def __init__(
        self,
        responses: dict[str, object] | None = None,
        default: object | None = None,
        error: Exception | None = None,
    ) -> None:
        self._responses = responses or {}
        self._default = default
        self._error = error
        self.calls: list[InterpretRequest] = []

    def interpret(self, request: InterpretRequest) -> LLMIntent:
        self.calls.append(request)
        if self._error is not None:
            raise self._error
        raw = self._responses.get(request.text, self._default)
        if callable(raw):
            raw = raw(request)
        if raw is None:
            raise LLMError("No scripted response for this utterance")
        return LLMIntent.model_validate(raw)


@lru_cache
def get_llm_provider() -> LLMProvider | None:
    """Return the configured LLM provider, or None when no API key is set."""
    settings = get_settings()
    if not settings.GEMINI_API_KEY:
        return None
    return GeminiProvider(
        api_key=settings.GEMINI_API_KEY,
        model=settings.LLM_MODEL,
        timeout_seconds=settings.LLM_TIMEOUT_SECONDS,
        max_retries=settings.LLM_MAX_RETRIES,
    )
