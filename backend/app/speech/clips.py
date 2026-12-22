"""Remember Remi's voice so each phrase costs one Gemini request, not one per play.

Three places, checked in order:

1. ``memory``: recent clips in this process (personal replies live only here).
2. ``speech_clips`` table: Remi's fixed phrases ("Remi is listening",
   "Saved! I'll remind you"), shared by every user and kept across restarts.
3. ``BirthdaySurprise.audio``: the wish of one surprise, kept with it (and
   deleted with it), so every friend who presses play hears the same clip.

Only when all miss is Gemini asked.
"""

import hashlib
from collections import OrderedDict
from threading import Lock

from sqlalchemy.orm import Session

from app.models import SpeechClip
from app.speech.provider import Occasion, TTSProvider, VoiceStyle

MEMORY_SIZE = 200


def normalize(text: str) -> str:
    return " ".join(text.split())


def clip_key(text: str, voice: VoiceStyle, occasion: Occasion | None = None) -> str:
    """One clip per text, chosen voice and birthday style."""
    return hashlib.sha256(f"{voice}|{occasion or ''}|{normalize(text)}".encode()).hexdigest()


class _Memory:
    """Small in-process LRU in front of the database."""

    def __init__(self, size: int) -> None:
        self._items: OrderedDict[str, bytes] = OrderedDict()
        self._size = size
        self._lock = Lock()

    def get(self, key: str) -> bytes | None:
        with self._lock:
            audio = self._items.get(key)
            if audio is not None:
                self._items.move_to_end(key)
            return audio

    def put(self, key: str, audio: bytes) -> None:
        with self._lock:
            self._items[key] = audio
            self._items.move_to_end(key)
            while len(self._items) > self._size:
                self._items.popitem(last=False)

    def clear(self) -> None:
        with self._lock:
            self._items.clear()


memory = _Memory(MEMORY_SIZE)


def speak(
    db: Session,
    provider: TTSProvider,
    text: str,
    voice: VoiceStyle,
    occasion: Occasion | None = None,
    *,
    fixed: bool = False,
) -> tuple[bytes, bool]:
    """Remi saying ``text``: (WAV, came from a saved clip). Raises ``TTSError``.

    ``fixed`` phrases are saved for everyone; other text only in memory.
    """
    key = clip_key(text, voice, occasion)
    audio = memory.get(key)
    if audio is not None:
        return audio, True
    if fixed:
        saved = db.get(SpeechClip, key)
        if saved is not None:
            memory.put(key, saved.audio)
            return saved.audio, True
    audio = provider.synthesize(normalize(text), voice, occasion)
    memory.put(key, audio)
    if fixed:
        db.merge(SpeechClip(key=key, audio=audio))
        db.commit()
    return audio, False
