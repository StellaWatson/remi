"""Admin API behind /admin: users, stats, birthdays and payments, and account actions.

Only accounts whose email is in ADMIN_EMAILS get in; they sign in with their normal
password. The page shows counts and account details, never task contents, wishes or
spoken text (privacy). Disabling or deleting an account is logged by id only.
"""

import logging
import uuid
from datetime import UTC, date, datetime, timedelta
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.config import admin_emails, get_settings
from app.db import get_db
from app.deps import get_current_user
from app.models import (
    Birthday,
    BirthdaySurprise,
    Order,
    OrderStatus,
    RefreshToken,
    SpeechClip,
    Task,
    TaskSource,
    TaskStatus,
    User,
)
from app.speech.provider import GeminiTTSProvider, get_tts_provider

logger = logging.getLogger("voicetodo.admin")
router = APIRouter(prefix="/admin", tags=["Admin"])

# Gemini's free tier for the speech model (requests per day, per project).
FREE_TIER_DAILY_VOICES = 10
SIGNUP_DAYS = 14


def require_admin(current_user: User = Depends(get_current_user)) -> User:
    """The signed-in user, if their email is in ADMIN_EMAILS; otherwise 403."""
    if current_user.email.lower() not in admin_emails(get_settings()):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Admins only")
    return current_user


# --- Response models -------------------------------------------------------------------


class DayCount(BaseModel):
    day: date
    count: int


class UserStats(BaseModel):
    total: int
    disabled: int
    # Signed in or kept a session going (token refresh) in the last 7 days.
    active_7d: int
    without_birth_date: int
    birthdays_today: int
    signups_by_day: list[DayCount]


class TaskStats(BaseModel):
    total: int
    by_voice: int
    done: int
    created_7d: int


class VoiceStats(BaseModel):
    natural_voice_on: bool
    # Made by this server since the daily reset (midnight Pacific); restarts reset it.
    made_today: int
    free_tier_daily_limit: int
    # Seconds until Gemini is asked again after a used-up quota (0 = not paused).
    paused_for_seconds: int
    saved_phrases: int


class AdminStats(BaseModel):
    users: UserStats
    tasks: TaskStats
    voice: VoiceStats


class AdminUser(BaseModel):
    id: uuid.UUID
    email: str
    display_name: str | None
    birth_date: date | None
    timezone: str
    created_at: datetime
    disabled: bool
    is_admin: bool
    tasks: int
    friends_birthdays: int
    paid_orders: int


class AdminUserPage(BaseModel):
    total: int
    items: list[AdminUser]


class AdminOrder(BaseModel):
    number: int
    user_email: str | None
    kind: str
    provider: str
    amount_tiyin: int
    status: str
    created_at: datetime
    paid_at: datetime | None


class SurpriseStats(BaseModel):
    friends_birthdays: int
    surprises: int
    by_style: dict[str, int]
    plays: int
    thanked: int


class PaymentStats(BaseModel):
    by_status: dict[str, int]
    revenue_tiyin: int
    recent: list[AdminOrder]


class AdminBirthdays(BaseModel):
    surprises: SurpriseStats
    payments: PaymentStats


class DeleteUserRequest(BaseModel):
    """Deleting is permanent, so the account's email must be typed again."""

    confirm_email: str = Field(..., min_length=3, max_length=320)


# --- Helpers ---------------------------------------------------------------------------


def _count(db: Session, statement) -> int:
    return int(db.scalar(statement) or 0)


def _local_today(timezone: str, now: datetime) -> date:
    try:
        return now.astimezone(ZoneInfo(timezone)).date()
    except (ZoneInfoNotFoundError, ValueError):
        return now.date()


def _is_birthday(birth: date, today: date) -> bool:
    # 29 February birthdays are celebrated on 28 February in other years.
    if birth.month == 2 and birth.day == 29 and not _is_leap(today.year):
        return (today.month, today.day) == (2, 28)
    return (birth.month, birth.day) == (today.month, today.day)


def _is_leap(year: int) -> bool:
    return year % 4 == 0 and (year % 100 != 0 or year % 400 == 0)


def _admin_user(user: User, counts: dict[str, dict[uuid.UUID, int]], admins: frozenset[str]):
    return AdminUser(
        id=user.id,
        email=user.email,
        display_name=user.display_name,
        birth_date=user.birth_date,
        timezone=user.timezone,
        created_at=user.created_at,
        disabled=user.disabled_at is not None,
        is_admin=user.email.lower() in admins,
        tasks=counts["tasks"].get(user.id, 0),
        friends_birthdays=counts["birthdays"].get(user.id, 0),
        paid_orders=counts["orders"].get(user.id, 0),
    )


def _per_user(db: Session, model, user_ids: list[uuid.UUID], *where) -> dict[uuid.UUID, int]:
    if not user_ids:
        return {}
    rows = db.execute(
        select(model.user_id, func.count())
        .where(model.user_id.in_(user_ids), *where)
        .group_by(model.user_id)
    )
    return {user_id: count for user_id, count in rows}


def _target(db: Session, user_id: uuid.UUID, admin: User) -> User:
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "User not found")
    if user.id == admin.id:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "You can't do this to your own account")
    return user


def _single_user(db: Session, user: User) -> AdminUser:
    ids = [user.id]
    counts = {
        "tasks": _per_user(db, Task, ids),
        "birthdays": _per_user(db, Birthday, ids),
        "orders": _per_user(db, Order, ids, Order.status == OrderStatus.PAID),
    }
    return _admin_user(user, counts, admin_emails(get_settings()))


# --- Endpoints -------------------------------------------------------------------------


@router.get("/stats", response_model=AdminStats)
def stats(_: User = Depends(require_admin), db: Session = Depends(get_db)) -> AdminStats:
    """Totals for users, tasks and Remi's voice."""
    now = datetime.now(UTC)
    week_ago = now - timedelta(days=7)
    first_day = now.date() - timedelta(days=SIGNUP_DAYS - 1)

    signups: dict[date, int] = {first_day + timedelta(days=i): 0 for i in range(SIGNUP_DAYS)}
    recent = db.scalars(
        select(User.created_at).where(
            User.created_at >= datetime.combine(first_day, datetime.min.time(), UTC)
        )
    )
    for created in recent:
        day = created.astimezone(UTC).date()
        if day in signups:
            signups[day] += 1

    # Birthdays are checked in each user's own timezone.
    birthdays_today = sum(
        1
        for birth, timezone in db.execute(
            select(User.birth_date, User.timezone).where(User.birth_date.is_not(None))
        )
        if _is_birthday(birth, _local_today(timezone, now))
    )

    return AdminStats(
        users=UserStats(
            total=_count(db, select(func.count()).select_from(User)),
            disabled=_count(
                db, select(func.count()).select_from(User).where(User.disabled_at.is_not(None))
            ),
            active_7d=_count(
                db,
                select(func.count(func.distinct(RefreshToken.user_id))).where(
                    RefreshToken.created_at >= week_ago
                ),
            ),
            without_birth_date=_count(
                db, select(func.count()).select_from(User).where(User.birth_date.is_(None))
            ),
            birthdays_today=birthdays_today,
            signups_by_day=[DayCount(day=day, count=count) for day, count in signups.items()],
        ),
        tasks=TaskStats(
            total=_count(db, select(func.count()).select_from(Task)),
            by_voice=_count(
                db, select(func.count()).select_from(Task).where(Task.source == TaskSource.VOICE)
            ),
            done=_count(
                db, select(func.count()).select_from(Task).where(Task.status == TaskStatus.DONE)
            ),
            created_7d=_count(
                db, select(func.count()).select_from(Task).where(Task.created_at >= week_ago)
            ),
        ),
        voice=VoiceStats(
            natural_voice_on=get_tts_provider() is not None,
            made_today=GeminiTTSProvider.count_made(),
            free_tier_daily_limit=FREE_TIER_DAILY_VOICES,
            paused_for_seconds=GeminiTTSProvider.paused_for(),
            saved_phrases=_count(db, select(func.count()).select_from(SpeechClip)),
        ),
    )


@router.get("/users", response_model=AdminUserPage)
def list_users(
    q: str | None = Query(default=None, max_length=100, description="Part of an email or name"),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    _: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> AdminUserPage:
    """Accounts, newest first, with how much each has used Remi."""
    where = []
    if q and q.strip():
        pattern = f"%{q.strip().lower()}%"
        where.append(
            or_(func.lower(User.email).like(pattern), func.lower(User.display_name).like(pattern))
        )
    total = _count(db, select(func.count()).select_from(User).where(*where))
    users = list(
        db.scalars(
            select(User).where(*where).order_by(User.created_at.desc()).limit(limit).offset(offset)
        )
    )
    ids = [user.id for user in users]
    counts = {
        "tasks": _per_user(db, Task, ids),
        "birthdays": _per_user(db, Birthday, ids),
        "orders": _per_user(db, Order, ids, Order.status == OrderStatus.PAID),
    }
    admins = admin_emails(get_settings())
    return AdminUserPage(total=total, items=[_admin_user(u, counts, admins) for u in users])


@router.post("/users/{user_id}/disable", response_model=AdminUser)
def disable_user(
    user_id: uuid.UUID, admin: User = Depends(require_admin), db: Session = Depends(get_db)
) -> AdminUser:
    """Block sign-in and every API call for this account, and end its sessions."""
    user = _target(db, user_id, admin)
    now = datetime.now(UTC)
    if user.disabled_at is None:
        user.disabled_at = now
    for token in user.refresh_tokens:
        if token.revoked_at is None:
            token.revoked_at = now
    db.commit()
    logger.info("admin_disabled_user admin_id=%s user_id=%s", admin.id, user.id)
    return _single_user(db, user)


@router.post("/users/{user_id}/enable", response_model=AdminUser)
def enable_user(
    user_id: uuid.UUID, admin: User = Depends(require_admin), db: Session = Depends(get_db)
) -> AdminUser:
    """Let a disabled account sign in again."""
    user = _target(db, user_id, admin)
    user.disabled_at = None
    db.commit()
    logger.info("admin_enabled_user admin_id=%s user_id=%s", admin.id, user.id)
    return _single_user(db, user)


@router.delete("/users/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_user(
    user_id: uuid.UUID,
    payload: DeleteUserRequest,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> Response:
    """Delete the account and everything in it. The email must be typed to confirm."""
    user = _target(db, user_id, admin)
    if payload.confirm_email.strip().lower() != user.email.lower():
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "The email doesn't match this account")
    db.delete(user)
    db.commit()
    logger.info("admin_deleted_user admin_id=%s user_id=%s", admin.id, user_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/birthdays", response_model=AdminBirthdays)
def birthdays(_: User = Depends(require_admin), db: Session = Depends(get_db)) -> AdminBirthdays:
    """Surprises sent and payments. No wishes or names: counts and order details only."""
    by_style = {
        style: count
        for style, count in db.execute(
            select(BirthdaySurprise.style, func.count()).group_by(BirthdaySurprise.style)
        )
    }
    by_status = {
        state: count
        for state, count in db.execute(select(Order.status, func.count()).group_by(Order.status))
    }
    recent = db.execute(
        select(Order, User.email)
        .join(User, User.id == Order.user_id, isouter=True)
        .order_by(Order.created_at.desc())
        .limit(50)
    )
    return AdminBirthdays(
        surprises=SurpriseStats(
            friends_birthdays=_count(db, select(func.count()).select_from(Birthday)),
            surprises=_count(db, select(func.count()).select_from(BirthdaySurprise)),
            by_style={str(k): int(v) for k, v in by_style.items()},
            plays=_count(db, select(func.coalesce(func.sum(BirthdaySurprise.play_count), 0))),
            thanked=_count(
                db,
                select(func.count())
                .select_from(BirthdaySurprise)
                .where(BirthdaySurprise.thanked_at.is_not(None)),
            ),
        ),
        payments=PaymentStats(
            by_status={str(k): int(v) for k, v in by_status.items()},
            revenue_tiyin=_count(
                db,
                select(func.coalesce(func.sum(Order.amount_tiyin), 0)).where(
                    Order.status == OrderStatus.PAID
                ),
            ),
            recent=[
                AdminOrder(
                    number=order.number,
                    user_email=email,
                    kind=order.kind,
                    provider=order.provider,
                    amount_tiyin=order.amount_tiyin,
                    status=order.status,
                    created_at=order.created_at,
                    paid_at=order.paid_at,
                )
                for order, email in recent
            ],
        ),
    )
