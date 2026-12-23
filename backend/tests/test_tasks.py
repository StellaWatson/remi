"""Tests for health checks, Task CRUD, user isolation, timezone today filter, and Alembic."""

import os
import uuid
from datetime import UTC, datetime, timedelta, timezone
from pathlib import Path

from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, inspect
from sqlalchemy.exc import SQLAlchemyError

from alembic import command
from app.db import get_db
from app.main import create_app


def _register_and_headers(
    client: TestClient, email: str, tz: str = "UTC"
) -> dict[str, str]:
    resp = client.post(
        "/api/v1/auth/register",
        json={
            "email": email,
            "password": "strong-password-123",
            "timezone": tz,
            "birth_date": "1995-05-17",
        },
    )
    assert resp.status_code == 201
    token = resp.json()["tokens"]["access_token"]
    return {"Authorization": f"Bearer {token}"}


def _future_iso(hours: int = 2, offset_hours: int = 0) -> str:
    tz = UTC if offset_hours == 0 else timezone(timedelta(hours=offset_hours))
    dt = datetime.now(UTC).astimezone(tz) + timedelta(hours=hours)
    return dt.isoformat()


def test_health_and_ready(client: TestClient) -> None:
    health_resp = client.get("/health")
    assert health_resp.status_code == 200
    assert health_resp.json()["status"] == "ok"

    ready_resp = client.get("/ready")
    assert ready_resp.status_code == 200
    assert ready_resp.json()["status"] == "ready"


def test_ready_returns_503_on_db_error() -> None:
    app = create_app()

    class BrokenSession:
        def execute(self, _stmt: object) -> None:
            raise SQLAlchemyError("connection failed")

    def broken_db():
        yield BrokenSession()

    app.dependency_overrides[get_db] = broken_db
    with TestClient(app) as test_client:
        resp = test_client.get("/ready")
    assert resp.status_code == 503
    assert resp.json()["error"]["code"] == "http_error"


def test_openapi_docs_load(client: TestClient) -> None:
    docs_resp = client.get("/docs")
    assert docs_resp.status_code == 200
    assert "Swagger UI" in docs_resp.text

    schema_resp = client.get("/openapi.json")
    assert schema_resp.status_code == 200
    paths = schema_resp.json()["paths"]
    assert "/api/v1/tasks" in paths
    assert "/api/v1/auth/register" in paths


def test_tasks_require_authentication(client: TestClient) -> None:
    assert client.get("/api/v1/tasks").status_code == 401
    assert client.post("/api/v1/tasks", json={"title": "No auth"}).status_code == 401
    bad_token = {"Authorization": "Bearer bad.jwt"}
    assert client.get("/api/v1/tasks", headers=bad_token).status_code == 401


def test_create_task_converts_timezone_to_utc(client: TestClient) -> None:
    headers = _register_and_headers(client, "tz@example.com", "Asia/Tashkent")
    payload = {
        "title": "  Call mom  ",
        "notes": "Ask about weekend",
        "due_at": "2026-12-08T17:00:00+05:00",
        "repeat_rule": "FREQ=WEEKLY;BYDAY=TU",
        "source": "voice",
        "original_utterance": "remind me to call mom tomorrow at 5 pm",
        "parse_confidence": 0.96,
    }
    resp = client.post("/api/v1/tasks", json=payload, headers=headers)
    assert resp.status_code == 201
    body = resp.json()
    assert body["title"] == "Call mom"
    assert body["status"] == "pending"
    assert body["source"] == "voice"
    assert body["due_at_utc"].startswith("2026-12-08T12:00:00")
    assert body["due_at_utc"].endswith("Z") or body["due_at_utc"].endswith("+00:00")


def test_create_task_rejects_naive_datetime_and_blank_title(client: TestClient) -> None:
    headers = _register_and_headers(client, "val@example.com")
    naive_resp = client.post(
        "/api/v1/tasks",
        json={"title": "Buy milk", "due_at": "2026-12-08T17:00:00"},
        headers=headers,
    )
    assert naive_resp.status_code == 422
    assert naive_resp.json()["error"]["code"] == "validation_error"

    blank_resp = client.post("/api/v1/tasks", json={"title": "   "}, headers=headers)
    assert blank_resp.status_code == 422


def test_get_update_delete_task_lifecycle(client: TestClient) -> None:
    headers = _register_and_headers(client, "crud@example.com")
    created = client.post(
        "/api/v1/tasks",
        json={"title": "Pay rent", "due_at": _future_iso(hours=5)},
        headers=headers,
    ).json()
    task_id = created["id"]

    fetched = client.get(f"/api/v1/tasks/{task_id}", headers=headers)
    assert fetched.status_code == 200
    assert fetched.json()["title"] == "Pay rent"

    updated = client.patch(
        f"/api/v1/tasks/{task_id}",
        json={"title": "Pay rent online", "notes": "Bank app"},
        headers=headers,
    )
    assert updated.status_code == 200
    assert updated.json()["title"] == "Pay rent online"
    assert updated.json()["notes"] == "Bank app"

    deleted = client.delete(f"/api/v1/tasks/{task_id}", headers=headers)
    assert deleted.status_code == 204

    missing = client.get(f"/api/v1/tasks/{task_id}", headers=headers)
    assert missing.status_code == 404


def test_user_data_isolation(client: TestClient) -> None:
    headers_a = _register_and_headers(client, "usera@example.com")
    headers_b = _register_and_headers(client, "userb@example.com")

    task_a = client.post(
        "/api/v1/tasks",
        json={"title": "User A secret task", "due_at": _future_iso(hours=2)},
        headers=headers_a,
    ).json()
    task_a_id = task_a["id"]

    # User B cannot see User A's task in lists or access/mutate it directly.
    assert client.get("/api/v1/tasks", headers=headers_b).json() == []
    assert client.get(f"/api/v1/tasks/{task_a_id}", headers=headers_b).status_code == 404
    assert (
        client.patch(
            f"/api/v1/tasks/{task_a_id}", json={"title": "Hijacked"}, headers=headers_b
        ).status_code
        == 404
    )
    assert client.delete(f"/api/v1/tasks/{task_a_id}", headers=headers_b).status_code == 404
    assert client.post(f"/api/v1/tasks/{task_a_id}/complete", headers=headers_b).status_code == 404
    assert (
        client.post(
            f"/api/v1/tasks/{task_a_id}/snooze", json={"minutes": 5}, headers=headers_b
        ).status_code
        == 404
    )

    # User A still owns the task untouched.
    still_a = client.get(f"/api/v1/tasks/{task_a_id}", headers=headers_a)
    assert still_a.status_code == 200
    assert still_a.json()["title"] == "User A secret task"


def test_404_for_missing_task(client: TestClient) -> None:
    headers = _register_and_headers(client, "missing@example.com")
    missing_id = uuid.uuid4()
    assert client.get(f"/api/v1/tasks/{missing_id}", headers=headers).status_code == 404
    patch_resp = client.patch(
        f"/api/v1/tasks/{missing_id}", json={"title": "x"}, headers=headers
    )
    assert patch_resp.status_code == 404
    assert client.delete(f"/api/v1/tasks/{missing_id}", headers=headers).status_code == 404
    assert client.post(f"/api/v1/tasks/{missing_id}/complete", headers=headers).status_code == 404
    assert (
        client.post(
            f"/api/v1/tasks/{missing_id}/snooze", json={"minutes": 10}, headers=headers
        ).status_code
        == 404
    )


def test_complete_and_snooze_task(client: TestClient) -> None:
    headers = _register_and_headers(client, "snooze@example.com")
    created = client.post(
        "/api/v1/tasks",
        json={"title": "Drink water", "due_at": _future_iso(hours=1)},
        headers=headers,
    ).json()
    task_id = created["id"]

    snoozed_min = client.post(
        f"/api/v1/tasks/{task_id}/snooze", json={"minutes": 15}, headers=headers
    )
    assert snoozed_min.status_code == 200
    assert snoozed_min.json()["status"] == "snoozed"

    target = _future_iso(hours=3, offset_hours=5)
    snoozed_until = client.post(
        f"/api/v1/tasks/{task_id}/snooze", json={"until": target}, headers=headers
    )
    assert snoozed_until.status_code == 200
    assert snoozed_until.json()["status"] == "snoozed"

    bad_snooze = client.post(
        f"/api/v1/tasks/{task_id}/snooze",
        json={"minutes": 10, "until": target},
        headers=headers,
    )
    assert bad_snooze.status_code == 422

    naive_snooze = client.post(
        f"/api/v1/tasks/{task_id}/snooze",
        json={"until": "2026-12-08T10:00:00"},
        headers=headers,
    )
    assert naive_snooze.status_code == 422

    completed = client.post(f"/api/v1/tasks/{task_id}/complete", headers=headers)
    assert completed.status_code == 200
    assert completed.json()["status"] == "done"


def test_task_filters_and_timezone_today_boundary(
    client: TestClient, monkeypatch
) -> None:
    # Freeze "now" to 2026-12-07 20:00:00 UTC:
    # - In Asia/Tashkent (UTC+5), local time is 2026-12-08 01:00 -> local day is Dec 8.
    #   Dec 8 local day in UTC is [2026-12-07T19:00Z, 2026-12-08T19:00Z).
    # - In America/New_York (UTC-5), local time is 2026-12-07 15:00 -> local day is Dec 7.
    #   Dec 7 local day in UTC is [2026-12-07T05:00Z, 2026-12-08T05:00Z).
    frozen_now = datetime(2026, 12, 7, 20, 0, tzinfo=UTC)

    class FrozenDateTime(datetime):
        @classmethod
        def now(cls, tz=None):
            return frozen_now if tz is None else frozen_now.astimezone(tz)

    monkeypatch.setattr("app.routers.tasks.datetime", FrozenDateTime)

    tashkent_headers = _register_and_headers(client, "tashkent@example.com", "Asia/Tashkent")
    ny_headers = _register_and_headers(client, "ny@example.com", "America/New_York")

    # 2026-12-08T10:00:00Z is 15:00 Dec 8 in Tashkent (TODAY) and 05:00 Dec 8 in NY (TOMORROW).
    shared_due = "2026-12-08T10:00:00Z"
    overdue_due = "2026-12-07T18:00:00Z"  # Dec 7 23:00 in Tashkent (yesterday), 13:00 Dec 7 in NY
    later_due = "2026-12-10T10:00:00Z"

    client.post(
        "/api/v1/tasks",
        json={"title": "Tashkent today", "due_at": shared_due},
        headers=tashkent_headers,
    )
    client.post(
        "/api/v1/tasks",
        json={"title": "Tashkent overdue", "due_at": overdue_due},
        headers=tashkent_headers,
    )
    client.post(
        "/api/v1/tasks",
        json={"title": "Tashkent later", "due_at": later_due},
        headers=tashkent_headers,
    )
    done_task = client.post(
        "/api/v1/tasks",
        json={"title": "Tashkent done", "due_at": shared_due},
        headers=tashkent_headers,
    ).json()
    client.post(f"/api/v1/tasks/{done_task['id']}/complete", headers=tashkent_headers)

    client.post(
        "/api/v1/tasks",
        json={"title": "NY tomorrow", "due_at": shared_due},
        headers=ny_headers,
    )
    client.post(
        "/api/v1/tasks",
        json={"title": "NY earlier today", "due_at": overdue_due},
        headers=ny_headers,
    )

    assert [
        t["title"]
        for t in client.get("/api/v1/tasks?filter=today", headers=tashkent_headers).json()
    ] == ["Tashkent today"]
    assert [
        t["title"] for t in client.get("/api/v1/tasks?filter=today", headers=ny_headers).json()
    ] == ["NY earlier today"]
    assert [
        t["title"]
        for t in client.get("/api/v1/tasks?filter=overdue", headers=tashkent_headers).json()
    ] == ["Tashkent overdue"]
    assert [
        t["title"]
        for t in client.get("/api/v1/tasks?filter=upcoming", headers=tashkent_headers).json()
    ] == ["Tashkent today", "Tashkent later"]
    assert [
        t["title"] for t in client.get("/api/v1/tasks?filter=done", headers=tashkent_headers).json()
    ] == ["Tashkent done"]


def test_global_error_handler_hides_traceback() -> None:
    app = create_app()

    @app.get("/boom")
    def boom() -> None:
        raise RuntimeError("sensitive internal detail")

    with TestClient(app, raise_server_exceptions=False) as test_client:
        resp = test_client.get("/boom")
    assert resp.status_code == 500
    body = resp.json()
    assert body["error"]["code"] == "internal_server_error"
    assert "sensitive internal detail" not in resp.text


def test_alembic_migration_creates_schema_on_empty_db(tmp_path: Path, monkeypatch) -> None:
    test_db_url = os.getenv("TEST_DATABASE_URL")
    if test_db_url:
        # Against Postgres, reset a clean schema; against SQLite the temp file is fresh.
        engine = create_engine(test_db_url)
        with engine.begin() as conn:
            conn.exec_driver_sql("DROP TABLE IF EXISTS tasks CASCADE")
            conn.exec_driver_sql("DROP TABLE IF EXISTS refresh_tokens CASCADE")
            conn.exec_driver_sql("DROP TABLE IF EXISTS users CASCADE")
            conn.exec_driver_sql("DROP TABLE IF EXISTS alembic_version CASCADE")
        db_url = test_db_url
        engine.dispose()
    else:
        db_file = tmp_path / "alembic_test.db"
        db_url = f"sqlite:///{db_file}"

    monkeypatch.setenv("DATABASE_URL", db_url)
    backend_dir = Path(__file__).resolve().parents[1]
    alembic_cfg = Config(str(backend_dir / "alembic.ini"))
    alembic_cfg.set_main_option("script_location", str(backend_dir / "alembic"))
    alembic_cfg.set_main_option("sqlalchemy.url", db_url)

    command.upgrade(alembic_cfg, "head")

    engine = create_engine(db_url)
    inspector = inspect(engine)
    tables = set(inspector.get_table_names())
    assert {"users", "refresh_tokens", "tasks", "alembic_version"}.issubset(tables)

    task_columns = {col["name"] for col in inspector.get_columns("tasks")}
    assert "user_id" in task_columns
    engine.dispose()
