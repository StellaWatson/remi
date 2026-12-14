# VoiceTodo Backend (Phase 2)

FastAPI + SQLAlchemy 2.x + Alembic + Pydantic v2 backend with JWT/Argon2 auth,
refresh token rotation, per-user task isolation, and PostgreSQL support.

## Setup

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
```

> **Note:** Developed and verified with Python 3.13.3 (`python3` on host) while targeting Python 3.12+ syntax.

## Environment Variables

See `.env.example`:

- `APP_NAME` (default: `VoiceTodo API`)
- `APP_ENV` (`development` | `test` | `staging` | `production`, default: `development`)
- `LOG_LEVEL` (`DEBUG` | `INFO` | `WARNING` | `ERROR` | `CRITICAL`, default: `INFO`)
- `DATABASE_URL` (SQLite default `sqlite:///./voicetodo.db`, or PostgreSQL `postgresql+psycopg://...`)
- `CORS_ORIGINS` (JSON list of allowed origins)
- `JWT_SECRET_KEY` (`>= 32` chars; staging/production fail fast if left on dev fallback)
- `JWT_ALGORITHM` (default: `HS256`)
- `ACCESS_TOKEN_EXPIRE_MINUTES` (default: `15`)
- `REFRESH_TOKEN_EXPIRE_DAYS` (default: `30`)

## Commands

```bash
# Start PostgreSQL via Docker Compose (from repo root)
docker compose -f infra/docker-compose.yml up -d

# If host port 5432 is busy, pick another port and keep URLs in sync:
POSTGRES_PORT=55433 docker compose -f infra/docker-compose.yml up -d

# Run database migrations
alembic upgrade head

# Start API server
uvicorn app.main:app --reload

# Lint
ruff check .

# Run tests on SQLite (default)
pytest

# Run the same test suite on PostgreSQL
TEST_DATABASE_URL=postgresql+psycopg://voicetodo:voicetodo@localhost:5432/voicetodo pytest
# Match TEST_DATABASE_URL's port to POSTGRES_PORT if you changed it, e.g. 55433
```

## Verification (Manual)

1. Apply migrations (`alembic upgrade head`) on an empty SQLite or PostgreSQL database.
2. Start the server (`uvicorn app.main:app --reload`) and open `http://127.0.0.1:8000/docs`.
3. Register User A (`POST /api/v1/auth/register`) with `timezone: "Asia/Tashkent"` and User B with `"America/New_York"`.
4. Create a task as User A (`POST /api/v1/tasks` with Bearer token), then verify User B receives `[]` on `GET /api/v1/tasks` and `404` when requesting User A's task ID.
5. Call `POST /api/v1/auth/refresh` twice with the same refresh token and confirm the second reuse attempt returns `401` and revokes the session family.

## Known Limitations (Phase 2)

- Assistant natural-language parsing (`/api/v1/assistant/interpret`) is not implemented yet (Phase 3).
- Docker is not installed on the current macOS dev machine, so the PostgreSQL test run was verified against local PostgreSQL 18.3 binaries (`initdb` / `pg_ctl`) alongside `infra/docker-compose.yml` for Docker environments.
