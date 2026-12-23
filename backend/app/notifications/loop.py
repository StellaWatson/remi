"""Check for due notifications every minute while the server is awake."""

import asyncio
import logging

from app.config import get_settings
from app.db import SessionLocal
from app.notifications.dispatch import run_due
from app.notifications.sender import WebPushSender

logger = logging.getLogger("voicetodo.notifications")


def run_once() -> None:
    db = SessionLocal()
    try:
        run_due(db, WebPushSender())
    finally:
        db.close()


async def reminder_loop() -> None:
    seconds = get_settings().REMINDER_LOOP_SECONDS
    while True:
        try:
            # The database and push calls block: keep them off the event loop.
            await asyncio.to_thread(run_once)
        except Exception:  # keep checking next minute even after an error
            logger.exception("Reminder check failed")
        await asyncio.sleep(seconds)


def start_reminder_loop() -> asyncio.Task[None] | None:
    """Start the loop when push is set up and the loop is on; None otherwise."""
    settings = get_settings()
    if not settings.push_ready or settings.REMINDER_LOOP_SECONDS <= 0:
        return None
    return asyncio.create_task(reminder_loop())
