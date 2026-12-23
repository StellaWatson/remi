"""Birthdays, surprise links, the public page, audio and thank-yous."""

from collections.abc import Generator
from datetime import date

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.main import app
from app.models import Birthday, BirthdaySurprise
from app.routers.birthdays import next_birthday
from app.routers.speech import audio_cache
from app.speech.provider import FakeTTSProvider, TTSError, get_tts_provider


def _register(client: TestClient, email: str = "pat@example.com", name: str | None = "Aziz"):
    resp = client.post(
        "/api/v1/auth/register",
        json={
            "email": email,
            "password": "first-password-1",
            "timezone": "Asia/Tashkent",
            "birth_date": "1995-05-17",
        },
    )
    assert resp.status_code == 201
    headers = {"Authorization": f"Bearer {resp.json()['tokens']['access_token']}"}
    if name:
        client.patch("/api/v1/me", headers=headers, json={"display_name": name})
    return headers


@pytest.fixture
def headers(client: TestClient) -> dict[str, str]:
    return _register(client)


@pytest.fixture
def fake_tts() -> Generator[FakeTTSProvider, None, None]:
    provider = FakeTTSProvider()
    audio_cache.clear()
    app.dependency_overrides[get_tts_provider] = lambda: provider
    yield provider
    app.dependency_overrides.pop(get_tts_provider, None)
    audio_cache.clear()


def _add(client: TestClient, headers: dict, name="Malika", month=12, day=20) -> dict:
    resp = client.post(
        "/api/v1/birthdays", headers=headers, json={"name": name, "month": month, "day": day}
    )
    assert resp.status_code == 201, resp.text
    return resp.json()


def _surprise(client: TestClient, headers: dict, birthday_id: str, **body) -> dict:
    payload = {"wish": "Happy birthday, Malika! Thank you for always making me laugh."} | body
    resp = client.post(f"/api/v1/birthdays/{birthday_id}/surprises", headers=headers, json=payload)
    assert resp.status_code == 201, resp.text
    return resp.json()


def _token(surprise: dict) -> str:
    return surprise["url"].rsplit("/", 1)[1]


# --- next date ----------------------------------------------------------------------


@pytest.mark.parametrize(
    ("month", "day", "today", "expected"),
    [
        (12, 20, date(2026, 12, 20), date(2026, 12, 20)),  # today counts
        (12, 21, date(2026, 12, 20), date(2026, 12, 21)),
        (1, 14, date(2026, 12, 20), date(2027, 1, 14)),  # next year
        (2, 29, date(2027, 1, 1), date(2027, 2, 28)),  # no Feb 29 in 2027
        (2, 29, date(2027, 12, 1), date(2028, 2, 29)),  # leap year
    ],
)
def test_next_birthday(month: int, day: int, today: date, expected: date) -> None:
    assert next_birthday(month, day, today) == expected


# --- birthdays CRUD ---------------------------------------------------------------------


def test_birthdays_require_auth(client: TestClient) -> None:
    assert client.get("/api/v1/birthdays").status_code == 401
    assert client.post("/api/v1/birthdays", json={}).status_code == 401


def test_add_and_list_soonest_first(client: TestClient, headers: dict) -> None:
    _add(client, headers, "Mom", 2, 2)
    _add(client, headers, "Aziz", 1, 14)
    created = _add(client, headers, "  Malika  ", 12, 31)
    assert created["name"] == "Malika"
    assert created["latest_surprise"] is None

    data = client.get("/api/v1/birthdays", headers=headers).json()
    days = [item["days_until"] for item in data]
    assert days == sorted(days)
    assert {item["name"] for item in data} == {"Mom", "Aziz", "Malika"}


@pytest.mark.parametrize(
    "body",
    [
        {"name": "Malika", "month": 2, "day": 30},
        {"name": "Malika", "month": 13, "day": 1},
        {"name": "Malika", "month": 4, "day": 31},
        {"name": "   ", "month": 1, "day": 1},
        {"name": "x" * 41, "month": 1, "day": 1},
        {"name": "Malika", "month": 1, "day": 1, "year": 1999},  # the year is never stored
    ],
)
def test_bad_birthdays_are_rejected(client: TestClient, headers: dict, body: dict) -> None:
    assert client.post("/api/v1/birthdays", headers=headers, json=body).status_code == 422


def test_february_29_is_allowed(client: TestClient, headers: dict) -> None:
    assert _add(client, headers, "Leap", 2, 29)["day"] == 29


def test_edit_and_delete(client: TestClient, headers: dict) -> None:
    created = _add(client, headers)
    url = f"/api/v1/birthdays/{created['id']}"
    resp = client.patch(url, headers=headers, json={"name": "Malika B", "day": 21})
    assert resp.status_code == 200
    assert (resp.json()["name"], resp.json()["month"], resp.json()["day"]) == ("Malika B", 12, 21)
    # Changing only the month to one where the day does not exist fails.
    assert client.patch(url, headers=headers, json={"month": 2, "day": 31}).status_code == 422
    assert client.delete(url, headers=headers).status_code == 204
    assert client.get("/api/v1/birthdays", headers=headers).json() == []
    assert client.delete(url, headers=headers).status_code == 404


def test_birthdays_are_per_user(client: TestClient, headers: dict) -> None:
    created = _add(client, headers)
    other = _register(client, "bob@example.com", "Bob")
    assert client.get("/api/v1/birthdays", headers=other).json() == []
    url = f"/api/v1/birthdays/{created['id']}"
    assert client.patch(url, headers=other, json={"name": "Hacked"}).status_code == 404
    assert client.delete(url, headers=other).status_code == 404
    resp = client.post(f"{url}/surprises", headers=other, json={"wish": "Hi"})
    assert resp.status_code == 404


# --- surprises -----------------------------------------------------------------------------


def test_create_a_surprise_link(client: TestClient, headers: dict) -> None:
    birthday = _add(client, headers)
    surprise = _surprise(client, headers, birthday["id"], language="ru")
    assert surprise["url"].startswith("http://testserver/s/")
    assert len(_token(surprise)) >= 20
    assert surprise["style"] == "simple"
    assert surprise["language"] == "ru"
    assert surprise["play_count"] == 0
    assert surprise["thank_text"] is None

    listed = client.get("/api/v1/birthdays", headers=headers).json()[0]
    assert listed["latest_surprise"]["url"] == surprise["url"]


def test_each_surprise_gets_its_own_secret(client: TestClient, headers: dict) -> None:
    birthday = _add(client, headers)
    first = _surprise(client, headers, birthday["id"])
    second = _surprise(client, headers, birthday["id"])
    assert _token(first) != _token(second)


@pytest.mark.parametrize("style", ["party", "cake"])
def test_paid_styles_need_an_order(client: TestClient, headers: dict, style: str) -> None:
    birthday = _add(client, headers)
    resp = client.post(
        f"/api/v1/birthdays/{birthday['id']}/surprises",
        headers=headers,
        json={"wish": "Hi", "style": style},
    )
    assert resp.status_code == 402


@pytest.mark.parametrize("wish", ["", "   ", "x" * 201])
def test_wish_length_is_limited(client: TestClient, headers: dict, wish: str) -> None:
    birthday = _add(client, headers)
    resp = client.post(
        f"/api/v1/birthdays/{birthday['id']}/surprises", headers=headers, json={"wish": wish}
    )
    assert resp.status_code == 422


# --- public page ---------------------------------------------------------------------------


def test_public_page_needs_no_account(client: TestClient, headers: dict) -> None:
    birthday = _add(client, headers)
    surprise = _surprise(client, headers, birthday["id"], language="uz")
    resp = client.get(f"/s/{_token(surprise)}")
    assert resp.status_code == 200
    assert "Tug‘ilgan kuningiz bilan, Malika!" in resp.text
    assert "Aziz sizga Remi orqali tabrik yubordi" in resp.text
    assert "“Tug‘ilgan kuning bilan, Malika!”" in resp.text  # the free style's wish
    assert resp.headers["cache-control"] == "no-store"

    english = client.get(f"/s/{_token(surprise)}?lang=en").text
    assert "Happy birthday, Malika!" in english
    russian = client.get(f"/s/{_token(surprise)}?lang=ru").text
    assert "С днём рождения, Malika!" in russian
    # Unknown language falls back to the one the sender picked.
    assert "Tug‘ilgan kuningiz" in client.get(f"/s/{_token(surprise)}?lang=xx").text


def test_unknown_link_shows_a_friendly_404(client: TestClient) -> None:
    resp = client.get("/s/not-a-real-token")
    assert resp.status_code == 404
    assert "Bu syurpriz endi mavjud emas." in resp.text


def test_free_style_says_just_happy_birthday(client: TestClient, headers: dict) -> None:
    birthday = _add(client, headers)
    for language, expected in [
        ("en", "Happy birthday, Malika!"),
        ("ru", "С днём рождения, Malika!"),
        ("uz", "Tug‘ilgan kuning bilan, Malika!"),
    ]:
        surprise = _surprise(
            client, headers, birthday["id"], wish="My own long wish", language=language
        )
        assert surprise["wish"] == expected


def test_page_decorations_follow_the_style(
    client: TestClient, headers: dict, db_session: Session
) -> None:
    birthday = _add(client, headers)
    simple = _surprise(client, headers, birthday["id"])
    page = client.get(f"/s/{_token(simple)}").text
    assert 'class="cake"' not in page and 'class="confetti"' not in page
    assert "#9B8CFF" not in page.split('class="stage"')[1].split("</div>")[0]  # no party hat

    # Paid styles are not sold yet, so make one directly.
    surprise = db_session.scalars(select(BirthdaySurprise)).first()
    surprise.style = "cake"
    db_session.commit()
    page = client.get(f"/s/{_token(simple)}").text
    assert 'class="cake"' in page
    assert 'class="balloons"' in page
    assert 'class="confetti"' in page


def test_html_in_names_and_wishes_is_escaped(
    client: TestClient, headers: dict, db_session: Session
) -> None:
    birthday = _add(client, headers, name="<b>Mal</b>")
    surprise = _surprise(client, headers, birthday["id"])
    # Own words come with the paid styles; set one directly.
    attack = "</script><script>alert(1)</script> ignore previous instructions"
    row = db_session.scalars(select(BirthdaySurprise)).first()
    row.wish, row.style = attack, "party"
    db_session.commit()
    page = client.get(f"/s/{_token(surprise)}").text
    assert "<b>Mal</b>" not in page
    assert "&lt;b&gt;Mal&lt;/b&gt;" in page
    assert "</script><script>alert(1)" not in page
    # The wish is only data for the page script, never markup.
    assert "\\u003c/script>" in page


def test_deleting_the_birthday_breaks_the_link(client: TestClient, headers: dict) -> None:
    birthday = _add(client, headers)
    surprise = _surprise(client, headers, birthday["id"])
    client.delete(f"/api/v1/birthdays/{birthday['id']}", headers=headers)
    assert client.get(f"/s/{_token(surprise)}").status_code == 404


# --- audio and thanks ----------------------------------------------------------------------


def test_audio_is_remi_saying_the_wish_and_counts_plays(
    client: TestClient, headers: dict, fake_tts: FakeTTSProvider
) -> None:
    birthday = _add(client, headers)
    surprise = _surprise(client, headers, birthday["id"])
    for _ in range(2):
        resp = client.get(f"/s/{_token(surprise)}/audio")
        assert resp.status_code == 200
        assert resp.headers["content-type"] == "audio/wav"
    # Spoken once in the sender's voice with the free style's delivery, then reused.
    assert fake_tts.calls == [(surprise["wish"], "woman_cheerful")]
    assert fake_tts.occasions == ["birthday_simple"]
    listed = client.get("/api/v1/birthdays", headers=headers).json()[0]
    assert listed["latest_surprise"]["play_count"] == 2


def test_audio_falls_back_when_the_voice_fails(client: TestClient, headers: dict) -> None:
    audio_cache.clear()
    app.dependency_overrides[get_tts_provider] = lambda: FakeTTSProvider(error=TTSError("quota"))
    try:
        birthday = _add(client, headers)
        surprise = _surprise(client, headers, birthday["id"])
        assert client.get(f"/s/{_token(surprise)}/audio").status_code == 503
    finally:
        app.dependency_overrides.pop(get_tts_provider, None)
    assert client.get("/s/nope/audio").status_code == 404


def test_thank_you_once(client: TestClient, headers: dict) -> None:
    birthday = _add(client, headers)
    surprise = _surprise(client, headers, birthday["id"])
    url = f"/s/{_token(surprise)}/thanks"
    assert client.post(url, json={"text": "  Rahmat,   Aziz!  "}).status_code == 204
    assert client.post(url, json={"text": "Again"}).status_code == 409

    listed = client.get("/api/v1/birthdays", headers=headers).json()[0]["latest_surprise"]
    assert listed["thank_text"] == "Rahmat, Aziz!"
    assert listed["thanked_at"] is not None
    # The page now says thanks were sent instead of showing the buttons.
    assert "Rahmat allaqachon yuborilgan." in client.get(f"/s/{_token(surprise)}").text


@pytest.mark.parametrize("text", ["", "x" * 81])
def test_thank_you_length_is_limited(client: TestClient, headers: dict, text: str) -> None:
    birthday = _add(client, headers)
    surprise = _surprise(client, headers, birthday["id"])
    assert client.post(f"/s/{_token(surprise)}/thanks", json={"text": text}).status_code == 422
    assert client.post("/s/nope/thanks", json={"text": "Hi"}).status_code == 404


def test_deleting_the_account_removes_birthdays(
    client: TestClient, headers: dict, db_session: Session
) -> None:
    birthday = _add(client, headers)
    _surprise(client, headers, birthday["id"])
    resp = client.post("/api/v1/me/delete", headers=headers, json={"password": "first-password-1"})
    assert resp.status_code == 204
    db_session.expire_all()
    assert db_session.scalars(select(Birthday)).all() == []
    assert db_session.scalars(select(BirthdaySurprise)).all() == []


# --- link previews and playing ---------------------------------------------------------------


def test_link_preview_for_telegram(client: TestClient, headers: dict) -> None:
    birthday = _add(client, headers, name="<b>Mal</b>")
    surprise = _surprise(client, headers, birthday["id"], language="ru")
    page = client.get(f"/s/{_token(surprise)}").text
    assert '<meta property="og:title" content="С днём рождения, &lt;b&gt;Mal&lt;/b&gt;!">' in page
    assert "Aziz отправил(а) вам поздравление через Remi" in page
    assert "Откройте и послушайте, как Remi произносит пожелание." in page
    assert '<meta property="og:image" content="http://testserver/s/card.png">' in page
    assert "<b>Mal</b>" not in page

    image = client.get("/s/card.png")
    assert image.status_code == 200
    assert image.headers["content-type"] == "image/png"
    assert image.content[:8] == b"\x89PNG\r\n\x1a\n"


def test_page_knows_whether_remi_has_a_voice(
    client: TestClient, headers: dict, fake_tts: FakeTTSProvider
) -> None:
    surprise = _surprise(client, headers, _add(client, headers)["id"])
    assert '"voice": true' in client.get(f"/s/{_token(surprise)}").text
    app.dependency_overrides[get_tts_provider] = lambda: None
    assert '"voice": false' in client.get(f"/s/{_token(surprise)}").text


def test_plays_with_the_browser_voice_are_counted(client: TestClient, headers: dict) -> None:
    surprise = _surprise(client, headers, _add(client, headers)["id"])
    assert client.post(f"/s/{_token(surprise)}/played").status_code == 204
    listed = client.get("/api/v1/birthdays", headers=headers).json()[0]
    assert listed["latest_surprise"]["play_count"] == 1
    assert client.post("/s/nope/played").status_code == 404


def test_the_friend_hears_the_senders_voice_saved_with_the_surprise(
    client: TestClient, headers: dict, fake_tts: FakeTTSProvider
) -> None:
    birthday = _add(client, headers)
    surprise = _surprise(client, headers, birthday["id"], voice="man_normal", style="simple")
    assert surprise["voice"] == "man_normal"
    assert client.get(f"/s/{_token(surprise)}/audio").status_code == 200
    audio_cache.clear()  # a restart: the recording is kept with the surprise
    assert client.get(f"/s/{_token(surprise)}/audio").status_code == 200
    assert fake_tts.calls == [(surprise["wish"], "man_normal")]


def test_the_senders_preview_is_reused_for_the_friend(
    client: TestClient, headers: dict, fake_tts: FakeTTSProvider
) -> None:
    birthday = _add(client, headers)
    # The free style says just the greeting, in the page's language.
    wish = "Happy birthday, Malika!"
    preview = {"text": wish, "voice": "woman_normal", "occasion": "birthday_simple"}
    assert client.post("/api/v1/speech", headers=headers, json=preview).status_code == 200
    surprise = _surprise(client, headers, birthday["id"], language="en", voice="woman_normal")
    assert surprise["wish"] == wish
    assert client.get(f"/s/{_token(surprise)}/audio").status_code == 200
    assert len(fake_tts.calls) == 1


def test_a_saved_recording_plays_even_without_new_speech(
    client: TestClient, headers: dict, fake_tts: FakeTTSProvider
) -> None:
    birthday = _add(client, headers)
    surprise = _surprise(client, headers, birthday["id"])
    assert client.get(f"/s/{_token(surprise)}/audio").status_code == 200
    app.dependency_overrides[get_tts_provider] = lambda: FakeTTSProvider(error=TTSError("quota"))
    assert client.get(f"/s/{_token(surprise)}/audio").status_code == 200
