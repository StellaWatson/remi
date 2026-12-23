"""Birth date at sign-up, and the admin API and page (admins come from ADMIN_EMAILS)."""

import uuid
from datetime import UTC, date, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import Birthday, BirthdaySurprise, Order, OrderStatus, Task, User

ADMIN = "boss@example.com"
PASSWORD = "strong-password-123"


def _register(client: TestClient, email: str, birth_date: str | None = "1995-05-17", tz="UTC"):
    body = {"email": email, "password": PASSWORD, "timezone": tz}
    if birth_date is not None:
        body["birth_date"] = birth_date
    return client.post("/api/v1/auth/register", json=body)


def _headers(client: TestClient, email: str, **kwargs) -> dict[str, str]:
    resp = _register(client, email, **kwargs)
    assert resp.status_code == 201, resp.text
    return {"Authorization": f"Bearer {resp.json()['tokens']['access_token']}"}


@pytest.fixture
def admin(client: TestClient, monkeypatch) -> dict[str, str]:
    monkeypatch.setattr(get_settings(), "ADMIN_EMAILS", f" Other@Example.com , {ADMIN.upper()} ")
    return _headers(client, ADMIN)


# --- Birth date ------------------------------------------------------------------------


def test_sign_up_needs_a_birth_date(client: TestClient) -> None:
    assert _register(client, "a@example.com", birth_date=None).status_code == 422
    resp = _register(client, "b@example.com", birth_date="2000-02-29")
    assert resp.status_code == 201
    assert resp.json()["user"]["birth_date"] == "2000-02-29"


@pytest.mark.parametrize(
    "birth_date",
    [
        (datetime.now(UTC).date() + timedelta(days=1)).isoformat(),  # future
        (datetime.now(UTC).date() - timedelta(days=365 * 3)).isoformat(),  # 3 years old
        "1890-01-01",  # older than 120
        "1995-13-01",  # not a date
    ],
)
def test_impossible_birth_dates_are_refused(client: TestClient, birth_date: str) -> None:
    assert _register(client, "c@example.com", birth_date=birth_date).status_code == 422


def test_older_accounts_add_their_birth_date_once(client: TestClient, db_session: Session) -> None:
    headers = _headers(client, "old@example.com")
    user = db_session.query(User).filter_by(email="old@example.com").one()
    user.birth_date = None  # made before sign-up asked
    db_session.commit()
    assert client.get("/api/v1/me", headers=headers).json()["birth_date"] is None

    resp = client.patch("/api/v1/me", headers=headers, json={"birth_date": "1990-07-04"})
    assert resp.status_code == 200
    assert resp.json()["birth_date"] == "1990-07-04"
    removed = client.patch("/api/v1/me", headers=headers, json={"birth_date": None})
    assert removed.status_code == 422


# --- Who gets in -----------------------------------------------------------------------


def test_admin_api_needs_an_admin(client: TestClient, admin) -> None:
    assert client.get("/api/v1/admin/stats").status_code == 401
    someone = _headers(client, "someone@example.com")
    for path in ("/stats", "/users", "/birthdays"):
        assert client.get(f"/api/v1/admin{path}", headers=someone).status_code == 403
        assert client.get(f"/api/v1/admin{path}", headers=admin).status_code == 200


def test_nobody_is_admin_when_the_list_is_empty(client: TestClient, monkeypatch) -> None:
    monkeypatch.setattr(get_settings(), "ADMIN_EMAILS", "")
    headers = _headers(client, ADMIN)
    assert client.get("/api/v1/admin/stats", headers=headers).status_code == 403


def test_the_page_loads_with_strict_security_headers(client: TestClient) -> None:
    page = client.get("/admin")
    assert page.status_code == 200
    assert "Remi admin" in page.text
    assert "script-src 'self'" in page.headers["content-security-policy"]
    assert page.headers["x-frame-options"] == "DENY"
    assert "noindex" in page.headers["x-robots-tag"]
    assert client.get("/admin/admin.js").headers["content-type"].startswith("text/javascript")
    assert client.get("/admin/admin.css").status_code == 200


# --- Stats -----------------------------------------------------------------------------


def test_stats_count_users_tasks_and_birthdays_today(
    client: TestClient, admin, db_session: Session
) -> None:
    today = datetime.now(UTC).date()
    born_today = date(today.year - 30, today.month, min(today.day, 28))
    _headers(client, "cake@example.com", birth_date=born_today.isoformat())
    user = db_session.query(User).filter_by(email="cake@example.com").one()
    db_session.add_all(
        [
            Task(user_id=user.id, title="by voice", source="voice"),
            Task(user_id=user.id, title="typed", source="text", status="done"),
        ]
    )
    db_session.commit()

    stats = client.get("/api/v1/admin/stats", headers=admin).json()
    assert stats["users"]["total"] == 2
    assert stats["users"]["active_7d"] == 2
    assert stats["users"]["disabled"] == 0
    assert stats["users"]["birthdays_today"] == (1 if today.day <= 28 else 0)
    assert len(stats["users"]["signups_by_day"]) == 14
    assert stats["users"]["signups_by_day"][-1]["count"] == 2
    assert stats["tasks"] == {"total": 2, "by_voice": 1, "done": 1, "created_7d": 2}
    assert stats["voice"]["free_tier_daily_limit"] == 10


def test_leap_day_birthdays_are_celebrated_on_28_february() -> None:
    from app.routers.admin import _is_birthday

    assert _is_birthday(date(2000, 2, 29), date(2027, 2, 28))
    assert not _is_birthday(date(2000, 2, 29), date(2028, 2, 28))
    assert _is_birthday(date(2000, 2, 29), date(2028, 2, 29))


# --- Users -----------------------------------------------------------------------------


def test_users_are_listed_newest_first_and_searchable(client: TestClient, admin) -> None:
    _headers(client, "malika@example.com")
    _headers(client, "aziz@example.com")
    page = client.get("/api/v1/admin/users", headers=admin).json()
    assert page["total"] == 3
    assert [u["email"] for u in page["items"]][0] == "aziz@example.com"
    me = next(u for u in page["items"] if u["email"] == ADMIN)
    assert me["is_admin"] and not me["disabled"]

    found = client.get("/api/v1/admin/users?q=MALI", headers=admin).json()
    assert [u["email"] for u in found["items"]] == ["malika@example.com"]
    second = client.get("/api/v1/admin/users?limit=1&offset=1", headers=admin).json()
    assert len(second["items"]) == 1 and second["total"] == 3


def test_a_disabled_account_is_locked_out_until_enabled(client: TestClient, admin) -> None:
    resp = _register(client, "spam@example.com")
    user_id = resp.json()["user"]["id"]
    headers = {"Authorization": f"Bearer {resp.json()['tokens']['access_token']}"}
    refresh = resp.json()["tokens"]["refresh_token"]

    out = client.post(f"/api/v1/admin/users/{user_id}/disable", headers=admin)
    assert out.status_code == 200 and out.json()["disabled"] is True
    # Every way back in is closed: the current token, a refresh, a new sign-in.
    assert client.get("/api/v1/tasks", headers=headers).status_code == 403
    assert client.post("/api/v1/auth/refresh", json={"refresh_token": refresh}).status_code in (
        401,
        403,
    )
    login = {"email": "spam@example.com", "password": PASSWORD}
    assert client.post("/api/v1/auth/login", json=login).status_code == 403

    back = client.post(f"/api/v1/admin/users/{user_id}/enable", headers=admin)
    assert back.json()["disabled"] is False
    assert client.post("/api/v1/auth/login", json=login).status_code == 200


def test_admins_cannot_lock_out_or_delete_themselves(client: TestClient, admin) -> None:
    me = client.get("/api/v1/me", headers=admin).json()["id"]
    assert client.post(f"/api/v1/admin/users/{me}/disable", headers=admin).status_code == 400
    body = {"confirm_email": ADMIN}
    resp = client.request("DELETE", f"/api/v1/admin/users/{me}", headers=admin, json=body)
    assert resp.status_code == 400
    missing = uuid.uuid4()
    assert client.post(f"/api/v1/admin/users/{missing}/disable", headers=admin).status_code == 404


def test_deleting_needs_the_email_typed_again(
    client: TestClient, admin, db_session: Session
) -> None:
    user_id = _register(client, "gone@example.com").json()["user"]["id"]
    url = f"/api/v1/admin/users/{user_id}"
    wrong = client.request("DELETE", url, headers=admin, json={"confirm_email": "other@x.com"})
    assert wrong.status_code == 400
    ok = client.request("DELETE", url, headers=admin, json={"confirm_email": " GONE@example.com"})
    assert ok.status_code == 204
    assert db_session.query(User).filter_by(email="gone@example.com").count() == 0


# --- Birthdays and payments -------------------------------------------------------------


def test_birthdays_and_payments_show_counts_not_wishes(
    client: TestClient, admin, db_session: Session
) -> None:
    _headers(client, "payer@example.com")
    payer = db_session.query(User).filter_by(email="payer@example.com").one()
    friend = Birthday(user_id=payer.id, name="Malika", month=5, day=1)
    db_session.add(friend)
    db_session.flush()
    db_session.add(
        BirthdaySurprise(
            birthday_id=friend.id, token="t" * 20, wish="Secret wish", style="cake", play_count=3
        )
    )
    now = datetime.now(UTC)
    db_session.add_all(
        [
            Order(
                number=1001,
                user_id=payer.id,
                kind="surprise",
                provider="click",
                amount_tiyin=500_000,
                status=OrderStatus.PAID,
                expires_at=now + timedelta(minutes=30),
                paid_at=now,
                wish="Secret wish",
            ),
            Order(
                number=1002,
                user_id=payer.id,
                kind="wardrobe_item",
                provider="payme",
                amount_tiyin=300_000,
                status=OrderStatus.PENDING,
                expires_at=now + timedelta(minutes=30),
            ),
        ]
    )
    db_session.commit()

    resp = client.get("/api/v1/admin/birthdays", headers=admin)
    data = resp.json()
    assert data["surprises"] == {
        "friends_birthdays": 1,
        "surprises": 1,
        "by_style": {"cake": 1},
        "plays": 3,
        "thanked": 0,
    }
    assert data["payments"]["by_status"] == {"paid": 1, "pending": 1}
    assert data["payments"]["revenue_tiyin"] == 500_000
    assert [o["number"] for o in data["payments"]["recent"]] == [1002, 1001]
    assert data["payments"]["recent"][0]["user_email"] == "payer@example.com"
    # Privacy: no wishes or friends' names on the admin page.
    assert "Secret wish" not in resp.text and "Malika" not in resp.text

    users = client.get("/api/v1/admin/users?q=payer", headers=admin).json()["items"][0]
    assert users["friends_birthdays"] == 1 and users["paid_orders"] == 1
