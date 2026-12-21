"""Remi's voice: turn a short reply into natural speech (WAV)."""

import logging
from collections import OrderedDict
from threading import Lock

from fastapi import APIRouter, Depends, HTTPException, Response, status
from pydantic import BaseModel, Field, field_validator

from app.deps import get_current_user
from app.models import User
from app.speech.provider import Occasion, TTSError, TTSProvider, VoiceStyle, get_tts_provider

logger = logging.getLogger("voicetodo.speech")
router = APIRouter(prefix="/speech", tags=["Speech"])

MAX_SPEECH_CHARS = 500
_CACHE_SIZE = 200


class SpeechRequest(BaseModel):
    """Text Remi should say, and which of Remi's voices says it."""

    text: str = Field(..., min_length=1, max_length=MAX_SPEECH_CHARS)
    voice: VoiceStyle = "woman_cheerful"
    # Birthday surprise previews: each style has its own voice.
    occasion: Occasion | None = None

    @field_validator("text")
    @classmethod
    def strip_text(cls, value: str) -> str:
        cleaned = " ".join(value.split())
        if not cleaned:
            raise ValueError("text must not be blank")
        return cleaned


class _AudioCache:
    """Small in-memory LRU: Remi repeats phrases ("Remi is listening", "Saved!")."""

    def __init__(self, size: int) -> None:
        self._items: OrderedDict[tuple[str, ...], bytes] = OrderedDict()
        self._size = size
        self._lock = Lock()

    def get(self, key: tuple[str, ...]) -> bytes | None:
        with self._lock:
            audio = self._items.get(key)
            if audio is not None:
                self._items.move_to_end(key)
            return audio

    def put(self, key: tuple[str, ...], audio: bytes) -> None:
        with self._lock:
            self._items[key] = audio
            self._items.move_to_end(key)
            while len(self._items) > self._size:
                self._items.popitem(last=False)

    def clear(self) -> None:
        with self._lock:
            self._items.clear()


audio_cache = _AudioCache(_CACHE_SIZE)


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
) -> Response:
    """Return Remi's reply as speech. Logs the length and voice only, never the text."""
    if provider is None:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Natural voice is turned off")
    key = (payload.voice, payload.occasion or "", payload.text)
    audio = audio_cache.get(key)
    cached = audio is not None
    if audio is None:
        try:
            audio = provider.synthesize(payload.text, payload.voice, payload.occasion)
        except TTSError as exc:
            logger.warning(
                "speech_failed user_id=%s voice=%s error=%s", current_user.id, payload.voice, exc
            )
            raise HTTPException(
                status.HTTP_503_SERVICE_UNAVAILABLE, "Natural voice is unavailable right now"
            ) from exc
        audio_cache.put(key, audio)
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
