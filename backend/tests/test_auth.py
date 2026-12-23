"""Authentication, JWT refresh rotation, logout, and config secret tests."""

from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import Settings
from app.models import RefreshToken, User
from app.security import hash_refresh_token


def test_register_and_login_flow(client: TestClient, db_session: Session) -> None:
    resp = client.post(
        "/api/v1/auth/register",
        json={
            "email": "  Alex@Example.com ",
            "password": "strong-password-123",
            "timezone": "Asia/Tashkent",
            "birth_date": "1995-05-17",
        },
    )
    assert resp.status_code == 201
    body = resp.json()
    assert body["user"]["email"] == "alex@example.com"
    assert body["user"]["timezone"] == "Asia/Tashkent"
    assert body["tokens"]["token_type"] == "bearer"
    assert body["tokens"]["access_token"]
    assert body["tokens"]["refresh_token"]

    stored_user = db_session.scalar(select(User).where(User.email == "alex@example.com"))
    assert stored_user is not None
    assert stored_user.password_hash.startswith("$argon2")
    assert stored_user.password_hash != "strong-password-123"

    dup_resp = client.post(
        "/api/v1/auth/register",
        json={
            "email": "alex@example.com",
            "password": "another-password-123",
            "timezone": "UTC",
            "birth_date": "1995-05-17",
        },
    )
    assert dup_resp.status_code == 409

    login_resp = client.post(
        "/api/v1/auth/login",
        json={"email": "alex@example.com", "password": "strong-password-123"},
    )
    assert login_resp.status_code == 200
    assert login_resp.json()["user"]["id"] == body["user"]["id"]

    bad_pw = client.post(
        "/api/v1/auth/login",
        json={"email": "alex@example.com", "password": "wrong-password"},
    )
    assert bad_pw.status_code == 401


def test_register_validation_errors(client: TestClient) -> None:
    bad_tz = client.post(
        "/api/v1/auth/register",
        json={
            "email": "u@example.com",
            "password": "strong-password-123",
            "timezone": "Mars/Phobos",
            "birth_date": "1995-05-17",
        },
    )
    assert bad_tz.status_code == 422

    short_pw = client.post(
        "/api/v1/auth/register",
        json={
            "email": "u@example.com",
            "password": "short",
            "timezone": "UTC",
            "birth_date": "1995-05-17",
        },
    )
    assert short_pw.status_code == 422


def test_refresh_rotation_and_reuse_detection(client: TestClient) -> None:
    reg = client.post(
        "/api/v1/auth/register",
        json={
            "email": "rotate@example.com",
            "password": "strong-password-123",
            "timezone": "UTC",
            "birth_date": "1995-05-17",
        },
    ).json()
    refresh_1 = reg["tokens"]["refresh_token"]

    rot = client.post("/api/v1/auth/refresh", json={"refresh_token": refresh_1})
    assert rot.status_code == 200
    refresh_2 = rot.json()["refresh_token"]
    assert refresh_2 != refresh_1

    # Reusing already-rotated refresh_1 must trigger family revocation.
    reuse = client.post("/api/v1/auth/refresh", json={"refresh_token": refresh_1})
    assert reuse.status_code == 401

    # Even the newer refresh_2 from the compromised family is now revoked.
    after_reuse = client.post("/api/v1/auth/refresh", json={"refresh_token": refresh_2})
    assert after_reuse.status_code == 401


def test_expired_and_invalid_refresh_tokens(client: TestClient, db_session: Session) -> None:
    invalid = client.post("/api/v1/auth/refresh", json={"refresh_token": "nonexistent"})
    assert invalid.status_code == 401

    reg = client.post(
        "/api/v1/auth/register",
        json={
            "email": "exp@example.com",
            "password": "strong-password-123",
            "timezone": "UTC",
            "birth_date": "1995-05-17",
        },
    ).json()
    raw_refresh = reg["tokens"]["refresh_token"]
    token_row = db_session.scalar(
        select(RefreshToken).where(RefreshToken.token_hash == hash_refresh_token(raw_refresh))
    )
    assert token_row is not None
    token_row.expires_at_utc = datetime.now(UTC) - timedelta(minutes=1)
    db_session.commit()

    resp = client.post("/api/v1/auth/refresh", json={"refresh_token": raw_refresh})
    assert resp.status_code == 401


def test_logout_revokes_own_family_only(client: TestClient) -> None:
    user_a = client.post(
        "/api/v1/auth/register",
        json={
            "email": "a@example.com",
            "password": "strong-password-123",
            "timezone": "UTC",
            "birth_date": "1995-05-17",
        },
    ).json()
    user_b = client.post(
        "/api/v1/auth/register",
        json={
            "email": "b@example.com",
            "password": "strong-password-123",
            "timezone": "UTC",
            "birth_date": "1995-05-17",
        },
    ).json()

    # Unauthenticated logout fails.
    assert (
        client.post(
            "/api/v1/auth/logout",
            json={"refresh_token": user_a["tokens"]["refresh_token"]},
        ).status_code
        == 401
    )

    # User B cannot revoke User A's refresh token.
    client.post(
        "/api/v1/auth/logout",
        headers={"Authorization": f"Bearer {user_b['tokens']['access_token']}"},
        json={"refresh_token": user_a["tokens"]["refresh_token"]},
    )
    still_valid = client.post(
        "/api/v1/auth/refresh",
        json={"refresh_token": user_a["tokens"]["refresh_token"]},
    )
    assert still_valid.status_code == 200
    new_a_refresh = still_valid.json()["refresh_token"]

    # User A logs out -> refresh token is revoked.
    out_resp = client.post(
        "/api/v1/auth/logout",
        headers={"Authorization": f"Bearer {user_a['tokens']['access_token']}"},
        json={"refresh_token": new_a_refresh},
    )
    assert out_resp.status_code == 204
    reuse_after_logout = client.post(
        "/api/v1/auth/refresh", json={"refresh_token": new_a_refresh}
    )
    assert reuse_after_logout.status_code == 401


def test_production_rejects_default_jwt_secret() -> None:
    with pytest.raises(ValueError, match="JWT_SECRET_KEY"):
        Settings(APP_ENV="production")

    prod_ok = Settings(
        APP_ENV="production",
        JWT_SECRET_KEY="a-real-production-secret-key-at-least-32-chars",
        DATABASE_URL="postgresql://user:pass@db.example:5432/voicetodo",
    )
    assert prod_ok.APP_ENV == "production"


@pytest.mark.parametrize("app_env", ["staging", "production"])
def test_production_needs_postgres(app_env: str) -> None:
    # A missing DATABASE_URL falls back to SQLite; say so instead of crash-looping.
    with pytest.raises(ValueError, match="DATABASE_URL is not set to PostgreSQL"):
        Settings(APP_ENV=app_env, JWT_SECRET_KEY="x" * 40, DATABASE_URL="sqlite:///./voicetodo.db")


@pytest.mark.parametrize(
    ("given", "expected"),
    [
        ("postgresql://u:p@host:5432/db", "postgresql+psycopg://u:p@host:5432/db"),
        ("postgres://u:p@host:5432/db", "postgresql+psycopg://u:p@host:5432/db"),
        ("postgresql+psycopg://u:p@host/db", "postgresql+psycopg://u:p@host/db"),
        ("sqlite:///./voicetodo.db", "sqlite:///./voicetodo.db"),
    ],
)
def test_hosted_postgres_urls_use_psycopg3(given: str, expected: str) -> None:
    settings = Settings(DATABASE_URL=given)
    assert expected == settings.DATABASE_URL
