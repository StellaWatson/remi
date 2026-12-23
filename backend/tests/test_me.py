"""Profile endpoints: read, edit name/timezone, change password, and isolation."""

from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import RefreshToken


def _register(client: TestClient, email: str = "pat@example.com") -> dict:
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
    return resp.json()


def _auth(body: dict) -> dict[str, str]:
    return {"Authorization": f"Bearer {body['tokens']['access_token']}"}


def test_read_profile_requires_auth(client: TestClient) -> None:
    assert client.get("/api/v1/me").status_code == 401


def test_read_profile(client: TestClient) -> None:
    body = _register(client)
    resp = client.get("/api/v1/me", headers=_auth(body))
    assert resp.status_code == 200
    assert resp.json()["email"] == "pat@example.com"
    assert resp.json()["display_name"] is None
    assert resp.json()["timezone"] == "Asia/Tashkent"


def test_update_name_and_timezone(client: TestClient) -> None:
    body = _register(client)
    resp = client.patch(
        "/api/v1/me",
        headers=_auth(body),
        json={"display_name": "  Pat   Lee ", "timezone": "Europe/London"},
    )
    assert resp.status_code == 200
    assert resp.json()["display_name"] == "Pat Lee"
    assert resp.json()["timezone"] == "Europe/London"
    # persisted
    assert client.get("/api/v1/me", headers=_auth(body)).json()["timezone"] == "Europe/London"


def test_partial_update_keeps_other_fields(client: TestClient) -> None:
    body = _register(client)
    client.patch("/api/v1/me", headers=_auth(body), json={"display_name": "Pat"})
    resp = client.patch("/api/v1/me", headers=_auth(body), json={"timezone": "UTC"})
    assert resp.json()["display_name"] == "Pat"
    assert resp.json()["timezone"] == "UTC"


def test_empty_name_clears_it(client: TestClient) -> None:
    body = _register(client)
    client.patch("/api/v1/me", headers=_auth(body), json={"display_name": "Pat"})
    resp = client.patch("/api/v1/me", headers=_auth(body), json={"display_name": "   "})
    assert resp.json()["display_name"] is None


def test_update_rejects_bad_input(client: TestClient) -> None:
    body = _register(client)
    headers = _auth(body)
    assert (
        client.patch("/api/v1/me", headers=headers, json={"timezone": "Mars/Base"}).status_code
        == 422
    )
    assert client.patch("/api/v1/me", headers=headers, json={"timezone": None}).status_code == 422
    assert (
        client.patch("/api/v1/me", headers=headers, json={"display_name": "x" * 81}).status_code
        == 422
    )


def test_users_only_edit_themselves(client: TestClient) -> None:
    alice = _register(client, "alice@example.com")
    bob = _register(client, "bob@example.com")
    client.patch("/api/v1/me", headers=_auth(alice), json={"display_name": "Alice"})
    assert client.get("/api/v1/me", headers=_auth(bob)).json()["display_name"] is None


def test_change_password(client: TestClient, db_session: Session) -> None:
    body = _register(client)
    other_device = client.post(
        "/api/v1/auth/login", json={"email": "pat@example.com", "password": "first-password-1"}
    ).json()

    resp = client.post(
        "/api/v1/me/password",
        headers=_auth(body),
        json={"current_password": "first-password-1", "new_password": "second-password-2"},
    )
    assert resp.status_code == 200
    new_tokens = resp.json()
    assert new_tokens["access_token"] and new_tokens["refresh_token"]

    # old password no longer works, new one does
    old = client.post(
        "/api/v1/auth/login", json={"email": "pat@example.com", "password": "first-password-1"}
    )
    assert old.status_code == 401
    new = client.post(
        "/api/v1/auth/login", json={"email": "pat@example.com", "password": "second-password-2"}
    )
    assert new.status_code == 200

    # sessions from before the change are signed out; the returned one still works
    stale = client.post(
        "/api/v1/auth/refresh", json={"refresh_token": other_device["tokens"]["refresh_token"]}
    )
    assert stale.status_code == 401
    fresh = client.post("/api/v1/auth/refresh", json={"refresh_token": new_tokens["refresh_token"]})
    assert fresh.status_code == 200
    assert (
        db_session.scalar(select(RefreshToken).where(RefreshToken.revoked_at.is_(None))) is not None
    )


def test_change_password_rejects_wrong_or_same_password(client: TestClient) -> None:
    body = _register(client)
    headers = _auth(body)
    wrong = client.post(
        "/api/v1/me/password",
        headers=headers,
        json={"current_password": "nope", "new_password": "second-password-2"},
    )
    assert wrong.status_code == 400
    same = client.post(
        "/api/v1/me/password",
        headers=headers,
        json={"current_password": "first-password-1", "new_password": "first-password-1"},
    )
    assert same.status_code == 400
    short = client.post(
        "/api/v1/me/password",
        headers=headers,
        json={"current_password": "first-password-1", "new_password": "short"},
    )
    assert short.status_code == 422
