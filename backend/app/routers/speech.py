"""Remi's voice: turn a short reply into natural speech (WAV)."""

import logging

from fastapi import APIRouter, Depends, HTTPException, Response, status
from pydantic import BaseModel, Field, field_validator, model_validator
from sqlalchemy.orm import Session

from app.db import get_db
from app.deps import get_current_user
from app.models import User
from app.speech import clips
from app.speech.provider import (
    GeminiTTSProvider,
    Occasion,
    TTSError,
    TTSProvider,
    VoiceStyle,
    get_tts_provider,
)

logger = logging.getLogger("voicetodo.speech")
router = APIRouter(prefix="/speech", tags=["Speech"])

MAX_SPEECH_CHARS = 500
# Fixed phrases are short ("Remi is listening", "Saved! I'll remind you.").
MAX_FIXED_CHARS = 160


class SpeechRequest(BaseModel):
    """Text Remi should say, and which of Remi's voices says it."""

    text: str = Field(..., min_length=1, max_length=MAX_SPEECH_CHARS)
    voice: VoiceStyle = "woman_cheerful"
    # Birthday surprise previews: each style has its own voice.
    occasion: Occasion | None = None
    # One of Remi's fixed phrases (not a personal reply): saved for everyone,
    # so it is made only once.
    fixed: bool = False

    @field_validator("text")
    @classmethod
    def strip_text(cls, value: str) -> str:
        cleaned = " ".join(value.split())
        if not cleaned:
            raise ValueError("text must not be blank")
        return cleaned

    @model_validator(mode="after")
    def fixed_phrases_are_short(self) -> "SpeechRequest":
        if self.fixed and len(self.text) > MAX_FIXED_CHARS:
            raise ValueError(f"fixed phrases are at most {MAX_FIXED_CHARS} characters")
        return self


# Kept as a name for tests: clears the in-process clips.
audio_cache = clips.memory


@router.post(
    "",
    response_class=Response,
    responses={
        200: {"content": {"audio/wav": {}}, "description": "WAV, 24 kHz mono 16-bit"},
        503: {"description": "Natural voice unavailable; the app uses the phone's voice"},
    },
)
def speak(
    payload: SpeechRequest,
    current_user: User = Depends(get_current_user),
    provider: TTSProvider | None = Depends(get_tts_provider),
    db: Session = Depends(get_db),
) -> Response:
    """Return Remi's reply as speech. Logs the length and voice only, never the text.

    Fixed phrases are saved and reused for everyone; personal replies are kept
    only briefly in memory.
    """
    if provider is None:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Natural voice is turned off")
    try:
        audio, cached = clips.speak(
            db, provider, payload.text, payload.voice, payload.occasion, fixed=payload.fixed
        )
    except TTSError as exc:
        logger.warning(
            "speech_failed user_id=%s voice=%s error=%s", current_user.id, payload.voice, exc
        )
        # While the quota is used up, tell the app how long to use the phone's voice
        # without asking (saved phrases still play: they never reach Gemini).
        paused = GeminiTTSProvider.paused_for()
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            "Natural voice is unavailable right now",
            headers={"Retry-After": str(paused)} if paused else None,
        ) from exc
    logger.info(
        "speech user_id=%s voice=%s chars=%s cached=%s",
        current_user.id,
        payload.voice,
        len(payload.text),
        cached,
    )
    return Response(
        content=audio,
        media_type="audio/wav",
        headers={"Cache-Control": "private, max-age=86400"},
    )
