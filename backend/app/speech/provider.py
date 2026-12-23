"""Text-to-speech for Remi's voice, behind a swappable provider interface.

The real provider calls Gemini text-to-speech; tests inject ``FakeTTSProvider``
so the suite never touches the network. The text is only spoken, never
interpreted, so it cannot trigger actions.
"""

import base64
import logging
import time
from datetime import UTC, datetime, timedelta
from datetime import time as dt_time
from typing import Literal, Protocol
from zoneinfo import ZoneInfo

from app.config import get_settings

logger = logging.getLogger("voicetodo.speech")

VoiceStyle = Literal["woman_cheerful", "woman_normal", "man_cheerful", "man_normal"]

# Prebuilt Gemini voices; gender and persona checked against GET /v1beta/voices.
VOICES: dict[VoiceStyle, tuple[str, str]] = {
    # style -> (voice, delivery)
    "woman_cheerful": ("Zephyr", "cheerful, warm and upbeat, like a friendly companion"),
    "woman_normal": ("Callirrhoe", "calm, natural and friendly, conversational"),
    "man_cheerful": ("Puck", "cheerful, warm and upbeat, like a friendly companion"),
    "man_normal": ("Achird", "calm, natural and friendly, conversational"),
}


# Birthday surprises: Remi keeps the voice the user picked; each style only
# changes how the wish is said.
Occasion = Literal["birthday_simple", "birthday_party", "birthday_cake"]
OCCASION_DELIVERY: dict[Occasion, str] = {
    "birthday_simple": "warm, calm and friendly, a simple heartfelt greeting",
    "birthday_party": "bright, playful and bubbly, like shouting happy birthday at a party",
    "birthday_cake": (
        "joyful and festive, slower and full of feeling, like a birthday toast, sing-song"
    ),
}


def voice_and_delivery(voice: VoiceStyle, occasion: "Occasion | None" = None) -> tuple[str, str]:
    """The Gemini voice for the user's chosen style, and how to say the text."""
    name, delivery = VOICES[voice]
    return name, OCCASION_DELIVERY[occasion] if occasion else delivery


SURPRISE_OCCASION: dict[str, Occasion] = {
    "simple": "birthday_simple",
    "party": "birthday_party",
    "cake": "birthday_cake",
}


class TTSError(Exception):
    """Raised when speech could not be generated."""


class TTSProvider(Protocol):
    model: str

    def synthesize(self, text: str, voice: VoiceStyle, occasion: Occasion | None = None) -> bytes:
        """Return a complete WAV file (24 kHz, mono, 16-bit PCM).

        `voice` is the user's chosen Remi voice; `occasion` (birthday surprises)
        only changes the delivery.
        """
        ...


# After Gemini says the speech quota is used up, don't ask again for a while:
# every request would fail anyway, and the app falls back to the phone's voice.
# A per-minute limit clears quickly; the daily one only at midnight Pacific time.
QUOTA_PAUSE_SECONDS = 60
QUOTA_RESET_ZONE = ZoneInfo("America/Los_Angeles")


def seconds_until_daily_reset(now: datetime | None = None) -> int:
    """Seconds until Gemini's daily quota resets (midnight Pacific), at least one minute."""
    local = (now or datetime.now(UTC)).astimezone(QUOTA_RESET_ZONE)
    midnight = datetime.combine(local.date() + timedelta(days=1), dt_time(), QUOTA_RESET_ZONE)
    return max(60, int((midnight - local).total_seconds()))


def _quota_day() -> str:
    """Gemini's quota day: the calendar date in Pacific time."""
    return datetime.now(QUOTA_RESET_ZONE).date().isoformat()


def quota_pause_seconds(exc: Exception) -> int:
    """How long to stop asking: until the daily reset for a daily limit, else a minute."""
    return seconds_until_daily_reset() if "PerDay" in str(exc) else QUOTA_PAUSE_SECONDS


class GeminiTTSProvider:
    """Gemini text-to-speech through the Interactions API (google-genai >= 2.25)."""

    # Shared by all instances (a new one is made per request).
    paused_until: float = 0.0
    # Natural voices made by this server process in the current quota day (Pacific),
    # for the admin page. Resets on restart; Gemini's own count is the real one.
    made_today: int = 0
    made_on: str = ""

    @classmethod
    def count_made(cls) -> int:
        """Voices made today by this process (0 after the daily reset)."""
        return cls.made_today if cls.made_on == _quota_day() else 0

    @classmethod
    def paused_for(cls) -> int:
        """Seconds left in the quota pause (0 when Gemini can be asked)."""
        return max(0, int(cls.paused_until - time.monotonic()))

    def __init__(self, api_key: str, model: str, timeout_seconds: float = 20.0) -> None:
        from google import genai

        # TTS models are served on v1beta only (v1 returns 404).
        self._client = genai.Client(
            api_key=api_key,
            http_options={
                "api_version": "v1beta",
                "timeout": int(timeout_seconds * 1000),
                # The SDK retries 429s for up to a minute; a used-up quota stays used
                # up, so only retry a brief outage, once.
                "retry_options": {"attempts": 1, "http_status_codes": [503]},
            },
        )
        self.model = model

    def synthesize(self, text: str, voice: VoiceStyle, occasion: Occasion | None = None) -> bytes:
        name, style = voice_and_delivery(voice, occasion)
        if time.monotonic() < GeminiTTSProvider.paused_until:
            raise TTSError("speech quota used up; paused")
        try:
            interaction = self._client.interactions.create(
                model=self.model,
                input=[
                    {
                        "type": "text",
                        "text": text,
                        # Delivery goes in metadata: inline "say cheerfully" would be read aloud.
                        "annotations": [{"type": "speech_metadata", "style": style}],
                    }
                ],
                response_format={"type": "audio"},
                generation_config={"speech_config": [{"voice": name}]},
            )
            audio = base64.b64decode(interaction.output_audio.data)
        except Exception as exc:  # network, auth, quota, unexpected shape
            if is_quota_error(exc):
                pause = quota_pause_seconds(exc)
                GeminiTTSProvider.paused_until = time.monotonic() + pause
                logger.warning("speech_quota_used_up pause_seconds=%s", pause)
            raise TTSError(f"{type(exc).__name__}: speech generation failed") from exc
        if not audio.startswith(b"RIFF"):
            raise TTSError("speech was not a WAV file")
        today = _quota_day()
        if GeminiTTSProvider.made_on != today:
            GeminiTTSProvider.made_on, GeminiTTSProvider.made_today = today, 0
        GeminiTTSProvider.made_today += 1
        return audio


def is_quota_error(exc: Exception) -> bool:
    """True for Gemini's 429 / RESOURCE_EXHAUSTED answers."""
    code = getattr(exc, "code", None) or getattr(exc, "status_code", None)
    return code == 429 or "RESOURCE_EXHAUSTED" in str(exc) or "429" in str(exc)


class FakeTTSProvider:
    """Deterministic provider for tests: a tiny valid WAV, or a scripted error."""

    model = "fake-tts"

    def __init__(self, error: Exception | None = None) -> None:
        self.calls: list[tuple[str, VoiceStyle]] = []
        self.occasions: list[Occasion | None] = []
        self._error = error

    def synthesize(self, text: str, voice: VoiceStyle, occasion: Occasion | None = None) -> bytes:
        self.calls.append((text, voice))
        self.occasions.append(occasion)
        if self._error is not None:
            raise self._error
        return silent_wav()


def silent_wav(samples: int = 240) -> bytes:
    """A valid 24 kHz mono 16-bit WAV with ``samples`` frames of silence."""
    data = b"\x00\x00" * samples
    header = (
        b"RIFF"
        + (36 + len(data)).to_bytes(4, "little")
        + b"WAVEfmt "
        + (16).to_bytes(4, "little")
        + (1).to_bytes(2, "little")  # PCM
        + (1).to_bytes(2, "little")  # mono
        + (24000).to_bytes(4, "little")
        + (48000).to_bytes(4, "little")  # byte rate
        + (2).to_bytes(2, "little")  # block align
        + (16).to_bytes(2, "little")  # bits per sample
        + b"data"
        + len(data).to_bytes(4, "little")
    )
    return header + data


def get_tts_provider() -> TTSProvider | None:
    """The configured provider, or None when Remi should use the phone's voice."""
    settings = get_settings()
    if not settings.TTS_ENABLED or not settings.GEMINI_API_KEY:
        return None
    return GeminiTTSProvider(
        api_key=settings.GEMINI_API_KEY,
        model=settings.TTS_MODEL,
        timeout_seconds=settings.TTS_TIMEOUT_SECONDS,
    )
