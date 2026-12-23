"""Account deletion (in-app API and web page) and the public privacy policy."""

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import RefreshToken, Task, User

PASSWORD = "strong-password-123"


def _register(client: TestClient, email: str) -> dict[str, str]:
    resp = client.post(
        "/api/v1/auth/register",
        json={
            "email": email,
            "password": PASSWORD,
            "timezone": "UTC",
            "birth_date": "1995-05-17",
        },
    )
    assert resp.status_code == 201, resp.text
    return {"Authorization": f"Bearer {resp.json()['tokens']['access_token']}"}


def _add_task(client: TestClient, headers: dict[str, str], title: str) -> None:
    resp = client.post(
        "/api/v1/tasks", headers=headers, json={"title": title, "due_at": "2030-01-01T09:00:00Z"}
    )
    assert resp.status_code == 201, resp.text


def test_delete_account_removes_user_tasks_and_sessions(
    client: TestClient, db_session: Session
) -> None:
    alice = _register(client, "alice@example.com")
    bob = _register(client, "bob@example.com")
    _add_task(client, alice, "Alice task")
    _add_task(client, bob, "Bob task")

    resp = client.post("/api/v1/me/delete", headers=alice, json={"password": PASSWORD})
    assert resp.status_code == 204

    emails = [user.email for user in db_session.query(User).all()]
    assert emails == ["bob@example.com"]
    assert [task.title for task in db_session.query(Task).all()] == ["Bob task"]
    bob_id = db_session.query(User).one().id
    assert all(token.user_id == bob_id for token in db_session.query(RefreshToken).all())
    # The old token no longer works and the email can be used again.
    assert client.get("/api/v1/me", headers=alice).status_code == 401
    _register(client, "alice@example.com")


def test_wrong_password_deletes_nothing(client: TestClient, db_session: Session) -> None:
    headers = _register(client, "carol@example.com")
    resp = client.post("/api/v1/me/delete", headers=headers, json={"password": "nope"})
    assert resp.status_code == 400
    assert resp.json()["detail"] == "Password is incorrect"
    assert db_session.query(User).count() == 1


def test_delete_requires_login_and_password(client: TestClient) -> None:
    assert client.post("/api/v1/me/delete", json={"password": PASSWORD}).status_code == 401
    headers = _register(client, "dan@example.com")
    assert client.post("/api/v1/me/delete", headers=headers, json={}).status_code == 422


def test_privacy_policy_is_public_and_covers_the_essentials(client: TestClient) -> None:
    resp = client.get("/privacy")
    assert resp.status_code == 200
    assert resp.headers["content-type"].startswith("text/html")
    page = resp.text
    for phrase in [
        "Privacy Policy",
        "We never receive or store recordings of your voice",
        "Google Gemini",
        "No ads, no selling",
        "Delete account",
        'href="/account/delete"',
        "not directed at children under 13",
    ]:
        assert phrase in page, phrase


def test_privacy_contact_email_is_shown_and_escaped(client: TestClient, monkeypatch) -> None:
    monkeypatch.setattr(get_settings(), "PRIVACY_CONTACT_EMAIL", "help+<x>@remi.app")
    page = client.get("/privacy").text
    assert "help+&lt;x&gt;@remi.app" in page
    assert "<x>" not in page


def test_account_deletion_page_is_public(client: TestClient) -> None:
    resp = client.get("/account/delete")
    assert resp.status_code == 200
    assert "Delete my account" in resp.text
    assert "/api/v1/me/delete" in resp.text
