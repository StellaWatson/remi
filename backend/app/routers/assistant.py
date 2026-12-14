"""Assistant endpoints: interpret natural speech into a validated intent."""

import logging

from fastapi import APIRouter, Depends

from app.assistant.provider import LLMProvider, get_llm_provider
from app.assistant.schemas import InterpretRequest, InterpretResponse
from app.assistant.service import interpret_text
from app.deps import get_current_user
from app.models import User

logger = logging.getLogger("voicetodo.assistant")
router = APIRouter(prefix="/assistant", tags=["Assistant"])


@router.post("/interpret", response_model=InterpretResponse)
def interpret(
    payload: InterpretRequest,
    current_user: User = Depends(get_current_user),
    provider: LLMProvider | None = Depends(get_llm_provider),
) -> InterpretResponse:
    """Return a validated intent for the utterance; never saves or executes it.

    Logs only intent metadata (never raw utterance text) to limit personal data.
    """
    result = interpret_text(payload, provider)
    logger.info(
        "assistant_interpret user_id=%s intent=%s confidence=%.2f source=%s",
        current_user.id,
        result.intent,
        result.confidence,
        result.parser_source,
    )
    return result
