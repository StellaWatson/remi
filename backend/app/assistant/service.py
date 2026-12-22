"""Interpretation pipeline: rules first, LLM fallback for low confidence.

The pipeline only *interprets*. It never writes to the database and never
executes an intent; persisting is a separate, user-confirmed API call.
"""

import logging

from app.assistant.day_plan import build_day_plan
from app.assistant.provider import LLMProvider
from app.assistant.rules import parse_with_rules
from app.assistant.schemas import InterpretRequest, InterpretResponse

logger = logging.getLogger("voicetodo.assistant")

# Below this rules confidence we ask the LLM for a second opinion (when enabled).
RULES_CONFIDENCE_THRESHOLD = 0.65


def interpret_text(
    request: InterpretRequest,
    provider: LLMProvider | None = None,
) -> InterpretResponse:
    """Interpret an utterance, using the LLM only when rules are uncertain.

    When ``previous_text`` is set, the user is answering Remi's question. If the
    answer is a complete request on its own ("remind me to buy milk at 6") it is
    used as is; otherwise ("call mom", "at 5 pm") it is joined to the previous
    utterance ("remind me tomorrow at 5" + "call mom").
    """
    if request.previous_text:
        alone = request.model_copy(update={"previous_text": None})
        alone_result = parse_with_rules(alone)
        confident = alone_result.confidence >= RULES_CONFIDENCE_THRESHOLD
        if alone_result.intent != "unknown" and confident:
            return _with_day_plan(alone_result, alone)
        combined = f"{request.previous_text} {request.text}"
        request = request.model_copy(update={"text": combined, "previous_text": None})

    return _with_day_plan(_interpret_single(request, provider), request)


def _with_day_plan(result: InterpretResponse, request: InterpretRequest) -> InterpretResponse:
    """Adds a proposed schedule to a multi-task result that has none (LLM answers)."""
    if result.intent != "create_tasks" or not result.tasks or result.day_plan is not None:
        return result
    plan = build_day_plan(result.tasks, request.timezone, request.now, request.language)
    return result.model_copy(update={"day_plan": plan})


def _interpret_single(
    request: InterpretRequest,
    provider: LLMProvider | None,
) -> InterpretResponse:
    rules_result = parse_with_rules(request)

    if provider is None or rules_result.confidence >= RULES_CONFIDENCE_THRESHOLD:
        return rules_result

    try:
        llm_intent = provider.interpret(request)
        result = llm_intent.to_response(provider.source, default_timezone=request.timezone)
    except Exception as exc:
        # Any provider failure is non-fatal: keep the deterministic result.
        logger.warning(
            "LLM fallback unavailable (%s); returning rules result (intent=%s, confidence=%.2f)",
            type(exc).__name__,
            rules_result.intent,
            rules_result.confidence,
        )
        return rules_result

    logger.info(
        "LLM fallback used: model=%s intent=%s confidence=%.2f (rules confidence was %.2f)",
        provider.model,
        result.intent,
        result.confidence,
        rules_result.confidence,
    )
    return result
