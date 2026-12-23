"""completed_at_utc and category on tasks (they feed the Progress tab)."""

from fastapi.testclient import TestClient


def _headers(client: TestClient, email: str = "progress@example.com") -> dict[str, str]:
    resp = client.post(
        "/api/v1/auth/register",
        json={
            "email": email,
            "password": "strong-password-123",
            "timezone": "UTC",
            "birth_date": "1995-05-17",
        },
    )
    return {"Authorization": f"Bearer {resp.json()['tokens']['access_token']}"}


def _create(client: TestClient, headers: dict[str, str], **body) -> dict:
    resp = client.post("/api/v1/tasks", headers=headers, json=body)
    assert resp.status_code == 201, resp.text
    return resp.json()


def test_category_is_derived_from_title_when_missing(client: TestClient) -> None:
    headers = _headers(client)
    assert _create(client, headers, title="Math homework")["category"] == "Math"
    assert _create(client, headers, title="practice my French")["category"] == "Languages"
    assert _create(client, headers, title="Water the plants")["category"] == "Other"
    assert _create(client, headers, title="Emerald", category="Projects")["category"] == "Projects"


def test_category_can_be_edited(client: TestClient) -> None:
    headers = _headers(client)
    task = _create(client, headers, title="Emerald")
    resp = client.patch(
        f"/api/v1/tasks/{task['id']}", headers=headers, json={"category": "Projects"}
    )
    assert resp.json()["category"] == "Projects"


def test_completed_at_follows_status(client: TestClient) -> None:
    headers = _headers(client)
    task = _create(client, headers, title="Read my book")
    assert task["completed_at_utc"] is None

    done = client.post(f"/api/v1/tasks/{task['id']}/complete", headers=headers).json()
    assert done["status"] == "done"
    assert done["completed_at_utc"] is not None

    # Completing again keeps the original completion time.
    again = client.post(f"/api/v1/tasks/{task['id']}/complete", headers=headers).json()
    assert again["completed_at_utc"] == done["completed_at_utc"]

    reopened = client.patch(
        f"/api/v1/tasks/{task['id']}", headers=headers, json={"status": "pending"}
    ).json()
    assert reopened["completed_at_utc"] is None

    via_patch = client.patch(
        f"/api/v1/tasks/{task['id']}", headers=headers, json={"status": "done"}
    ).json()
    assert via_patch["completed_at_utc"] is not None

    snoozed = client.post(
        f"/api/v1/tasks/{task['id']}/snooze", headers=headers, json={"minutes": 10}
    ).json()
    assert snoozed["status"] == "snoozed"
    assert snoozed["completed_at_utc"] is None
