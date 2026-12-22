"""Friends' birthdays and the surprises sent for them.

Only the name, day and month are stored, never the year. A surprise is a wish
Remi says for the user; it gets a secret link the friend opens without an
account (see app/routers/surprise_page.py). Paid styles are bought as orders
(app/routers/payments.py); the surprise is made when the payment arrives.
"""

import logging
import secrets
import uuid
from datetime import UTC, date, datetime
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.db import get_db
from app.deps import get_current_user
from app.models import Birthday, BirthdaySurprise, User
from app.routers.surprise_page import TEXT
from app.schemas import (
    BirthdayCreate,
    BirthdayOut,
    BirthdayUpdate,
    SurpriseCreate,
    SurpriseOut,
)

logger = logging.getLogger("voicetodo.birthdays")
router = APIRouter(prefix="/birthdays", tags=["Birthdays"])

FREE_STYLES = {"simple"}
MAX_BIRTHDAYS = 300


def next_birthday(month: int, day: int, today: date) -> date:
    """The next time this day comes round, today included.

    February 29 falls on February 28 in years without it.
    """
    for year in (today.year, today.year + 1):
        if month == 2 and day == 29:
            try:
                candidate = date(year, 2, 29)
            except ValueError:
                candidate = date(year, 2, 28)
        else:
            candidate = date(year, month, day)
        if candidate >= today:
            return candidate
    raise AssertionError("unreachable")  # pragma: no cover


def public_url(request: Request, token: str) -> str:
    base = get_settings().PUBLIC_BASE_URL or str(request.base_url)
    return f"{base.rstrip('/')}/s/{token}"


def _surprise_out(request: Request, surprise: BirthdaySurprise) -> SurpriseOut:
    return SurpriseOut(
        id=surprise.id,
        url=public_url(request, surprise.token),
        wish=surprise.wish,
        style=surprise.style,
        language=surprise.language,
        voice=surprise.voice,
        play_count=surprise.play_count,
        thank_text=surprise.thank_text,
        thanked_at=surprise.thanked_at,
        created_at=surprise.created_at,
    )


def _birthday_out(request: Request, birthday: Birthday, today: date) -> BirthdayOut:
    upcoming = next_birthday(birthday.month, birthday.day, today)
    latest = birthday.surprises[-1] if birthday.surprises else None
    return BirthdayOut(
        id=birthday.id,
        name=birthday.name,
        month=birthday.month,
        day=birthday.day,
        next_date=upcoming,
        days_until=(upcoming - today).days,
        latest_surprise=_surprise_out(request, latest) if latest else None,
    )


def _today(user: User) -> date:
    return datetime.now(UTC).astimezone(ZoneInfo(user.timezone)).date()


def _get_owned(db: Session, user: User, birthday_id: uuid.UUID) -> Birthday:
    birthday = db.get(Birthday, birthday_id)
    if birthday is None or birthday.user_id != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Birthday not found")
    return birthday


@router.get("", response_model=list[BirthdayOut])
def list_birthdays(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[BirthdayOut]:
    """All birthdays, soonest first (today's first)."""
    today = _today(current_user)
    birthdays = db.scalars(select(Birthday).where(Birthday.user_id == current_user.id)).all()
    out = [_birthday_out(request, birthday, today) for birthday in birthdays]
    return sorted(out, key=lambda item: (item.days_until, item.name.lower()))


@router.post("", response_model=BirthdayOut, status_code=status.HTTP_201_CREATED)
def create_birthday(
    payload: BirthdayCreate,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> BirthdayOut:
    """Save a friend's birthday (name, month, day)."""
    count = len(db.scalars(select(Birthday.id).where(Birthday.user_id == current_user.id)).all())
    if count >= MAX_BIRTHDAYS:
        raise HTTPException(status.HTTP_409_CONFLICT, "That is a lot of birthdays already")
    birthday = Birthday(
        user_id=current_user.id, name=payload.name, month=payload.month, day=payload.day
    )
    db.add(birthday)
    db.commit()
    db.refresh(birthday)
    return _birthday_out(request, birthday, _today(current_user))


@router.patch("/{birthday_id}", response_model=BirthdayOut)
def update_birthday(
    birthday_id: uuid.UUID,
    payload: BirthdayUpdate,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> BirthdayOut:
    """Change the name or the date."""
    birthday = _get_owned(db, current_user, birthday_id)
    month = payload.month if payload.month is not None else birthday.month
    day = payload.day if payload.day is not None else birthday.day
    try:
        date(2024, month, day)
    except ValueError as exc:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT, "Not a real day of the year"
        ) from exc
    if payload.name is not None:
        birthday.name = payload.name
    birthday.month, birthday.day = month, day
    db.commit()
    db.refresh(birthday)
    return _birthday_out(request, birthday, _today(current_user))


@router.delete("/{birthday_id}", status_code=status.HTTP_204_NO_CONTENT, response_class=Response)
def delete_birthday(
    birthday_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    """Delete a birthday and its surprises (their links stop working)."""
    birthday = _get_owned(db, current_user, birthday_id)
    db.delete(birthday)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/{birthday_id}/surprises",
    response_model=SurpriseOut,
    status_code=status.HTTP_201_CREATED,
)
def create_surprise(
    birthday_id: uuid.UUID,
    payload: SurpriseCreate,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> SurpriseOut:
    """Make a free surprise link. Paid styles go through POST /orders instead."""
    birthday = _get_owned(db, current_user, birthday_id)
    if payload.style not in FREE_STYLES:
        raise HTTPException(status.HTTP_402_PAYMENT_REQUIRED, "Paid styles need an order")
    # The free style says just "Happy birthday"; own words come with the paid styles.
    wish = (
        TEXT[payload.language]["simple_wish"].format(name=birthday.name)
        if payload.style == "simple"
        else payload.wish
    )
    surprise = BirthdaySurprise(
        birthday_id=birthday.id,
        token=secrets.token_urlsafe(16),
        sender_name=current_user.display_name,
        wish=wish,
        style=payload.style,
        language=payload.language,
        voice=payload.voice,
    )
    db.add(surprise)
    db.commit()
    db.refresh(surprise)
    logger.info(
        "surprise_created user_id=%s style=%s chars=%s", current_user.id, payload.style, len(wish)
    )
    return _surprise_out(request, surprise)
