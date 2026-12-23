"""Find what is due right now and push it, each notification exactly once.

Called every minute: by the in-process loop while the server is awake, and by an
outside timer (POST /api/v1/notifications/run) that also wakes the server on
Render's free plan. Both may run at the same time: the unique row in
reminders_log is claimed before sending, so only one of them sends.
"""

import logging
import uuid
from collections import defaultdict
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import Birthday, PushSubscription, ReminderLog, Task, TaskStatus, User
from app.notifications.sender import Outcome, PushSender
from app.notifications.texts import text

logger = logging.getLogger("voicetodo.notifications")

# A task that came due while the server was asleep is still sent if it is at most
# this late; older ones are skipped (the app shows them as overdue anyway).
TASK_LATE_WINDOW = timedelta(hours=2)
TASK_TTL_SECONDS = 60 * 60
BIRTHDAY_TTL_SECONDS = 12 * 60 * 60
_ACTIVE = (TaskStatus.PENDING.value, TaskStatus.SNOOZED.value)


@dataclass
class RunResult:
    sent: int = 0
    failed: int = 0
    removed: int = 0


def falls_on(month: int, day: int, today: date) -> bool:
    """True when a birthday on month/day is celebrated `today`.

    29 February birthdays are celebrated on 28 February in other years.
    """
    if month == 2 and day == 29 and not _is_leap(today.year):
        return today.month == 2 and today.day == 28
    return today.month == month and today.day == day


def _is_leap(year: int) -> bool:
    return year % 4 == 0 and (year % 100 != 0 or year % 400 == 0)


def _local_now(user: User, now: datetime) -> datetime:
    try:
        return now.astimezone(ZoneInfo(user.timezone))
    except (ZoneInfoNotFoundError, ValueError):
        return now.astimezone(UTC)


def _claim(
    db: Session, user_id: uuid.UUID, kind: str, ref_id: uuid.UUID, key: str
) -> ReminderLog | None:
    """Write the log row first; None when this notification was already sent."""
    row = ReminderLog(user_id=user_id, kind=kind, ref_id=ref_id, fire_key=key)
    db.add(row)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        return None
    return row


def _deliver(
    db: Session,
    sender: PushSender,
    subscriptions: list[PushSubscription],
    payload_for: Any,
    ttl: int,
    result: RunResult,
) -> bool:
    """Send to each of the user's browsers; forget the ones that are gone."""
    delivered = False
    for sub in subscriptions:
        outcome = sender.send(sub, payload_for(sub.language), ttl)
        if outcome is Outcome.SENT:
            delivered = True
            result.sent += 1
        elif outcome is Outcome.GONE:
            db.execute(delete(PushSubscription).where(PushSubscription.id == sub.id))
            result.removed += 1
        else:
            result.failed += 1
    return delivered


def task_payload(task: Task, language: str) -> dict[str, Any]:
    return {
        "kind": "task",
        "title": f"⏰ {task.title}",
        "body": text(language, "task_body"),
        "tag": f"task-{task.id}",
        "url": f"/task/{task.id}",
        "speak": text(language, "task_speak", title=task.title),
    }


def birthday_payload(birthday: Birthday, language: str) -> dict[str, Any]:
    return {
        "kind": "birthday",
        "title": text(language, "birthday_title", name=birthday.name),
        "body": text(language, "birthday_body"),
        "tag": f"birthday-{birthday.id}",
        "url": "/birthdays",
    }


def my_birthday_payload(user: User, language: str) -> dict[str, Any]:
    name = f", {user.display_name}" if user.display_name else ""
    title = text(language, "my_birthday_title", name=name)
    return {
        "kind": "my_birthday",
        "title": title,
        "body": text(language, "my_birthday_body"),
        "tag": "my-birthday",
        "url": "/",
    }


def test_payload(language: str) -> dict[str, Any]:
    return {
        "kind": "test",
        "title": text(language, "test_title"),
        "body": text(language, "test_body"),
        "tag": "test",
        "url": "/",
        "speak": text(language, "test_body"),
    }


def run_due(db: Session, sender: PushSender, now: datetime | None = None) -> RunResult:
    """Send every task reminder and birthday notice that is due at `now`."""
    now = now or datetime.now(UTC)
    result = RunResult()

    by_user: dict[uuid.UUID, list[PushSubscription]] = defaultdict(list)
    active_subs = select(PushSubscription).join(User).where(User.disabled_at.is_(None))
    for sub in db.scalars(active_subs):
        by_user[sub.user_id].append(sub)
    if not by_user:
        return result

    # Task reminders: due now (or a little late), still to do.
    tasks = db.scalars(
        select(Task).where(
            Task.user_id.in_(by_user),
            Task.status.in_(_ACTIVE),
            Task.due_at_utc.is_not(None),
            Task.due_at_utc <= now,
            Task.due_at_utc > now - TASK_LATE_WINDOW,
        )
    ).all()
    for task in tasks:
        assert task.due_at_utc is not None
        row = _claim(db, task.user_id, "task", task.id, task.due_at_utc.isoformat())
        if row is None:
            continue
        row.delivered = _deliver(
            db,
            sender,
            by_user[task.user_id],
            lambda lang, t=task: task_payload(t, lang),
            TASK_TTL_SECONDS,
            result,
        )
        db.commit()

    # Birthdays: at the notify hour of the user's own day.
    hour = get_settings().BIRTHDAY_NOTIFY_HOUR
    users = db.scalars(select(User).where(User.id.in_(by_user))).all()
    for user in users:
        local = _local_now(user, now)
        if local.hour < hour:
            continue
        today = local.date()
        subs = by_user[user.id]

        for birthday in db.scalars(select(Birthday).where(Birthday.user_id == user.id)):
            if not falls_on(birthday.month, birthday.day, today):
                continue
            row = _claim(db, user.id, "birthday", birthday.id, today.isoformat())
            if row is None:
                continue
            row.delivered = _deliver(
                db,
                sender,
                subs,
                lambda lang, b=birthday: birthday_payload(b, lang),
                BIRTHDAY_TTL_SECONDS,
                result,
            )
            db.commit()

        birth = user.birth_date
        if birth and falls_on(birth.month, birth.day, today):
            row = _claim(db, user.id, "my_birthday", user.id, today.isoformat())
            if row is not None:
                row.delivered = _deliver(
                    db,
                    sender,
                    subs,
                    lambda lang, u=user: my_birthday_payload(u, lang),
                    BIRTHDAY_TTL_SECONDS,
                    result,
                )
                db.commit()

    if result.sent or result.failed or result.removed:
        # Counts only: no titles, names or addresses in the logs.
        logger.info(
            "Notifications: sent=%s failed=%s removed=%s",
            result.sent,
            result.failed,
            result.removed,
        )
    return result
