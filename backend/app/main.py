"""FastAPI application entrypoint for VoiceTodo."""

import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, HTTPException, status
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.config import get_settings
from app.db import get_db
from app.errors import register_exception_handlers
from app.logging_config import configure_logging
from app.notifications.loop import start_reminder_loop
from app.routers import (
    admin,
    admin_page,
    assistant,
    auth,
    birthdays,
    legal,
    me,
    notifications,
    payments,
    speech,
    surprise_page,
    tasks,
    wardrobe,
)
from app.schemas import HealthOut

logger = logging.getLogger("voicetodo.main")


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    """Validate configuration and initialize logging at startup (schema via Alembic)."""
    settings = get_settings()
    configure_logging(settings.LOG_LEVEL)
    logger.info("Starting %s in %s mode", settings.APP_NAME, settings.APP_ENV)
    reminders = start_reminder_loop()
    yield
    if reminders is not None:
        reminders.cancel()
    logger.info("Shutting down %s", settings.APP_NAME)


def create_app() -> FastAPI:
    """Build and configure the FastAPI application instance."""
    settings = get_settings()
    application = FastAPI(
        title=settings.APP_NAME,
        version="0.2.0",
        lifespan=lifespan,
    )

    application.add_middleware(
        CORSMiddleware,
        allow_origins=settings.CORS_ORIGINS,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    register_exception_handlers(application)

    @application.get("/health", response_model=HealthOut, tags=["Health"])
    def health() -> HealthOut:
        """Liveness check."""
        return HealthOut(status="ok", environment=settings.APP_ENV)

    @application.get("/ready", response_model=HealthOut, tags=["Health"])
    def ready(db: Session = Depends(get_db)) -> HealthOut:
        """Readiness check verifying database connectivity."""
        try:
            db.execute(text("SELECT 1"))
        except SQLAlchemyError as exc:
            logger.exception("Readiness check failed", exc_info=exc)
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Database unavailable",
            ) from exc
        return HealthOut(status="ready", environment=settings.APP_ENV)

    application.include_router(auth.router, prefix="/api/v1")
    application.include_router(tasks.router, prefix="/api/v1")
    application.include_router(assistant.router, prefix="/api/v1")
    application.include_router(me.router, prefix="/api/v1")
    application.include_router(speech.router, prefix="/api/v1")
    application.include_router(wardrobe.router, prefix="/api/v1")
    application.include_router(birthdays.router, prefix="/api/v1")
    application.include_router(payments.router, prefix="/api/v1")
    application.include_router(notifications.router, prefix="/api/v1")
    application.include_router(payments.callbacks)
    # Public pages for the app stores (no /api prefix, no login).
    application.include_router(legal.router)
    application.include_router(surprise_page.router)
    # Admin: JSON API (admins only) and the web page that uses it.
    application.include_router(admin.router, prefix="/api/v1")
    application.include_router(admin_page.router)
    return application


app = create_app()
