"""Remi's natural voice endpoint (Gemini TTS is faked; no network)."""

from collections.abc import Generator

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.routers.speech import audio_cache
from app.speech.provider import VOICES, FakeTTSProvider, TTSError, get_tts_provider


@pytest.fixture
def headers(client: TestClient) -> dict[str, str]:
    resp = client.post(
        "/api/v1/auth/register",
        json={
            "email": "voice@example.com",
            "password": "strong-password-123",
            "timezone": "UTC",
            "birth_date": "1995-05-17",
        },
    )
    return {"Authorization": f"Bearer {resp.json()['tokens']['access_token']}"}


@pytest.fixture
def fake() -> Generator[FakeTTSProvider, None, None]:
    provider = FakeTTSProvider()
    audio_cache.clear()
    app.dependency_overrides[get_tts_provider] = lambda: provider
    yield provider
    app.dependency_overrides.pop(get_tts_provider, None)
    audio_cache.clear()


def test_returns_wav_for_the_chosen_voice(client, headers, fake) -> None:
    resp = client.post(
        "/api/v1/speech",
        headers=headers,
        json={"text": "  Saved!   I'll remind you. ", "voice": "man_normal"},
    )
    assert resp.status_code == 200
    assert resp.headers["content-type"] == "audio/wav"
    assert resp.content.startswith(b"RIFF")
    assert fake.calls == [("Saved! I'll remind you.", "man_normal")]


def test_repeated_phrases_come_from_the_cache(client, headers, fake) -> None:
    for _ in range(3):
        resp = client.post("/api/v1/speech", headers=headers, json={"text": "Remi is listening"})
        assert resp.status_code == 200
    assert fake.calls == [("Remi is listening", "woman_cheerful")]
    # A different voice is a different recording.
    body = {"text": "Remi is listening", "voice": "man_cheerful"}
    client.post("/api/v1/speech", headers=headers, json=body)
    assert len(fake.calls) == 2


def test_failure_returns_503_so_the_app_uses_the_phone_voice(client, headers) -> None:
    app.dependency_overrides[get_tts_provider] = lambda: FakeTTSProvider(error=TTSError("quota"))
    try:
        resp = client.post("/api/v1/speech", headers=headers, json={"text": "Hello there"})
    finally:
        app.dependency_overrides.pop(get_tts_provider, None)
    assert resp.status_code == 503
    assert "retry-after" not in resp.headers


def test_used_up_quota_tells_the_app_how_long_to_use_the_phone_voice(
    client, headers, monkeypatch
) -> None:
    import time

    from app.speech import provider as module

    monkeypatch.setattr(module.GeminiTTSProvider, "paused_until", time.monotonic() + 3600)
    app.dependency_overrides[get_tts_provider] = lambda: FakeTTSProvider(error=TTSError("paused"))
    try:
        resp = client.post("/api/v1/speech", headers=headers, json={"text": "Hello there"})
    finally:
        app.dependency_overrides.pop(get_tts_provider, None)
    assert resp.status_code == 503
    assert 3590 <= int(resp.headers["retry-after"]) <= 3600


def test_turned_off_returns_503(client, headers) -> None:
    app.dependency_overrides[get_tts_provider] = lambda: None
    try:
        resp = client.post("/api/v1/speech", headers=headers, json={"text": "Hello"})
    finally:
        app.dependency_overrides.pop(get_tts_provider, None)
    assert resp.status_code == 503


@pytest.mark.parametrize(
    "body",
    [{"text": ""}, {"text": "   "}, {"text": "x" * 501}, {"text": "hi", "voice": "robot"}],
)
def test_rejects_bad_input(client, headers, fake, body) -> None:
    assert client.post("/api/v1/speech", headers=headers, json=body).status_code == 422
    assert fake.calls == []


def test_requires_login(client, fake) -> None:
    assert client.post("/api/v1/speech", json={"text": "hi"}).status_code == 401


def test_every_style_has_a_voice() -> None:
    assert set(VOICES) == {"woman_cheerful", "woman_normal", "man_cheerful", "man_normal"}
    assert len({name for name, _ in VOICES.values()}) == 4


def test_birthday_styles_change_the_delivery_not_the_voice() -> None:
    from app.speech.provider import voice_and_delivery

    # The voice the user picked on the Today page, in each birthday style.
    party_name, party = voice_and_delivery("man_normal", "birthday_party")
    plain_name, plain = voice_and_delivery("man_normal")
    assert party_name == plain_name == VOICES["man_normal"][0]
    assert party != plain


def test_birthday_occasions_are_separate_clips(client, headers, fake) -> None:
    for occasion in ("birthday_simple", "birthday_party", "birthday_cake"):
        resp = client.post(
            "/api/v1/speech",
            headers=headers,
            json={"text": "Happy birthday!", "occasion": occasion},
        )
        assert resp.status_code == 200
    # Same text, three voices: none of them came from the cache.
    assert fake.occasions == ["birthday_simple", "birthday_party", "birthday_cake"]
    bad = client.post("/api/v1/speech", headers=headers, json={"text": "Hi", "occasion": "wedding"})
    assert bad.status_code == 422


class _QuotaError(Exception):
    code = 429


def test_used_up_quota_pauses_gemini_and_fails_fast(monkeypatch) -> None:
    """A 429 isn't retried, and later requests don't call Gemini until the pause ends."""
    from app.speech import provider as module

    calls = []

    class FakeInteractions:
        def create(self, **kwargs):
            calls.append(kwargs)
            raise _QuotaError("429 RESOURCE_EXHAUSTED")

    gemini = module.GeminiTTSProvider(api_key="test-key", model="tts-model")
    gemini._client = type("C", (), {"interactions": FakeInteractions()})()
    monkeypatch.setattr(module.GeminiTTSProvider, "paused_until", 0.0)

    with pytest.raises(TTSError):
        gemini.synthesize("Happy birthday!", "woman_cheerful")
    with pytest.raises(TTSError, match="paused"):
        gemini.synthesize("Happy birthday!", "woman_cheerful")
    assert len(calls) == 1

    # A per-minute limit pauses for a minute only.
    assert 55 <= module.GeminiTTSProvider.paused_for() <= 60

    monkeypatch.setattr(module.GeminiTTSProvider, "paused_until", 0.0)
    assert module.is_quota_error(_QuotaError())
    assert not module.is_quota_error(ValueError("bad shape"))


def test_fixed_phrases_are_saved_for_everyone_and_survive_a_restart(client, headers, fake) -> None:
    body = {"text": "Remi is listening", "voice": "man_cheerful", "fixed": True}
    assert client.post("/api/v1/speech", headers=headers, json=body).status_code == 200
    audio_cache.clear()  # a restart or a new deploy forgets memory
    other = client.post(
        "/api/v1/auth/register",
        json={
            "email": "other@example.com",
            "password": "strong-password-123",
            "timezone": "UTC",
            "birth_date": "1995-05-17",
        },
    )
    other_headers = {"Authorization": f"Bearer {other.json()['tokens']['access_token']}"}
    again = client.post("/api/v1/speech", headers=other_headers, json=body)
    assert again.status_code == 200
    # Made once with Gemini, then read back from the database for another user.
    assert fake.calls == [("Remi is listening", "man_cheerful")]


def test_each_chosen_voice_gets_its_own_clip(client, headers, fake) -> None:
    for voice in ("woman_cheerful", "man_normal"):
        body = {"text": "Remi is listening", "voice": voice, "fixed": True}
        assert client.post("/api/v1/speech", headers=headers, json=body).status_code == 200
    assert [voice for _, voice in fake.calls] == ["woman_cheerful", "man_normal"]


def test_personal_replies_are_never_saved(client, headers, fake, db_session) -> None:
    from app.models import SpeechClip

    body = {"text": "Got it. Call mom, tomorrow at 5 PM. Should I save it?"}
    assert client.post("/api/v1/speech", headers=headers, json=body).status_code == 200
    assert db_session.query(SpeechClip).count() == 0
    audio_cache.clear()
    assert client.post("/api/v1/speech", headers=headers, json=body).status_code == 200
    assert len(fake.calls) == 2


def test_fixed_phrases_must_be_short(client, headers, fake) -> None:
    body = {"text": "word " * 60, "fixed": True}
    assert client.post("/api/v1/speech", headers=headers, json=body).status_code == 422


def test_the_daily_limit_pauses_until_midnight_pacific(monkeypatch) -> None:
    from datetime import UTC, datetime

    from app.speech import provider as module

    # 13:00 in Tashkent = midnight Pacific (winter): the daily quota just reset.
    just_reset = datetime(2026, 12, 22, 8, 0, 5, tzinfo=UTC)
    assert module.seconds_until_daily_reset(just_reset) == 24 * 3600 - 5
    # One hour before the reset.
    assert module.seconds_until_daily_reset(datetime(2026, 12, 22, 7, 0, tzinfo=UTC)) == 3600

    daily = _QuotaError("429 quotaId: GenerateRequestsPerDayPerProjectPerModel-FreeTier")
    assert module.quota_pause_seconds(daily) > 60
    assert module.quota_pause_seconds(_QuotaError("429 per minute")) == 60
