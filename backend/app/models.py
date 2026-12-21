"""SQLAlchemy ORM models with UTC-normalized datetimes."""

import enum
import uuid
from datetime import UTC, datetime

from sqlalchemy import (
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    TypeDecorator,
    UniqueConstraint,
    Uuid,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base


def utcnow() -> datetime:
    """Return current timezone-aware UTC datetime."""
    return datetime.now(UTC)


class UTCDateTime(TypeDecorator[datetime]):
    """Store datetimes in UTC and guarantee tz-aware UTC on retrieval (SQLite-safe)."""

    impl = DateTime(timezone=True)
    cache_ok = True

    def process_bind_param(self, value: datetime | None, dialect: object) -> datetime | None:
        if value is None:
            return None
        if value.tzinfo is None or value.utcoffset() is None:
            raise ValueError("Naive datetime cannot be persisted; provide timezone-aware datetime.")
        return value.astimezone(UTC)

    def process_result_value(self, value: datetime | None, dialect: object) -> datetime | None:
        if value is None:
            return None
        if value.tzinfo is None:
            return value.replace(tzinfo=UTC)
        return value.astimezone(UTC)


class TaskStatus(enum.StrEnum):
    """Supported lifecycle statuses for tasks."""

    PENDING = "pending"
    DONE = "done"
    SNOOZED = "snoozed"
    CANCELLED = "cancelled"


class TaskSource(enum.StrEnum):
    """Input source for a task."""

    VOICE = "voice"
    TEXT = "text"


class User(Base):
    """Application user storing credentials and IANA timezone."""

    __tablename__ = "users"

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    email: Mapped[str] = mapped_column(String(320), unique=True, index=True, nullable=False)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    display_name: Mapped[str | None] = mapped_column(String(80), nullable=True)
    timezone: Mapped[str] = mapped_column(String(64), nullable=False, default="UTC")
    created_at: Mapped[datetime] = mapped_column(UTCDateTime(), nullable=False, default=utcnow)

    tasks: Mapped[list["Task"]] = relationship(
        back_populates="user",
        cascade="all, delete-orphan",
    )
    refresh_tokens: Mapped[list["RefreshToken"]] = relationship(
        back_populates="user",
        cascade="all, delete-orphan",
    )
    owned_items: Mapped[list["OwnedWardrobeItem"]] = relationship(cascade="all, delete-orphan")
    outfit: Mapped["RemiOutfit | None"] = relationship(cascade="all, delete-orphan")
    birthdays: Mapped[list["Birthday"]] = relationship(cascade="all, delete-orphan")


class RefreshToken(Base):
    """Hashed refresh token record supporting rotation and reuse detection."""

    __tablename__ = "refresh_tokens"

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    family_id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), index=True, nullable=False)
    expires_at_utc: Mapped[datetime] = mapped_column(UTCDateTime(), nullable=False)
    revoked_at: Mapped[datetime | None] = mapped_column(UTCDateTime(), nullable=True)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime(), nullable=False, default=utcnow)

    user: Mapped[User] = relationship(back_populates="refresh_tokens")


class Task(Base):
    """Reminder/todo task scoped to a user and stored with UTC timestamps."""

    __tablename__ = "tasks"
    __table_args__ = (Index("ix_tasks_user_due", "user_id", "due_at_utc"),)

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
    )
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    due_at_utc: Mapped[datetime | None] = mapped_column(UTCDateTime(), nullable=True)
    repeat_rule: Mapped[str | None] = mapped_column(String(255), nullable=True)
    status: Mapped[str] = mapped_column(
        String(20), nullable=False, default=TaskStatus.PENDING.value
    )
    source: Mapped[str] = mapped_column(
        String(20), nullable=False, default=TaskSource.TEXT.value
    )
    original_utterance: Mapped[str | None] = mapped_column(Text, nullable=True)
    parse_confidence: Mapped[float | None] = mapped_column(Float, nullable=True)
    # Subject group ("Math", "Languages", ...); filled from the title when not given.
    category: Mapped[str | None] = mapped_column(String(40), nullable=True)
    # When the task was marked done (null while it is not done); drives progress stats.
    completed_at_utc: Mapped[datetime | None] = mapped_column(UTCDateTime(), nullable=True)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime(), nullable=False, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(
        UTCDateTime(), nullable=False, default=utcnow, onupdate=utcnow
    )

    user: Mapped[User] = relationship(back_populates="tasks")


class OwnedWardrobeItem(Base):
    """A shop item a user owns (bought, gifted or from a promotion)."""

    __tablename__ = "owned_wardrobe_items"
    __table_args__ = (UniqueConstraint("user_id", "item_id", name="uq_owned_item_user_item"),)

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    item_id: Mapped[str] = mapped_column(String(40), nullable=False)
    # How the item was got: "purchase", "gift" or "promo".
    source: Mapped[str] = mapped_column(String(20), nullable=False)
    acquired_at: Mapped[datetime] = mapped_column(UTCDateTime(), nullable=False, default=utcnow)


class RemiOutfit(Base):
    """The look a user picked for Remi; no row means Remi wears the level look."""

    __tablename__ = "remi_outfits"

    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        primary_key=True,
    )
    head: Mapped[str | None] = mapped_column(String(40), nullable=True)
    face: Mapped[str | None] = mapped_column(String(40), nullable=True)
    neck: Mapped[str | None] = mapped_column(String(40), nullable=True)
    updated_at: Mapped[datetime] = mapped_column(
        UTCDateTime(), nullable=False, default=utcnow, onupdate=utcnow
    )


class Birthday(Base):
    """A friend's birthday: name, day and month only (never the year)."""

    __tablename__ = "birthdays"

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    name: Mapped[str] = mapped_column(String(40), nullable=False)
    month: Mapped[int] = mapped_column(Integer, nullable=False)
    day: Mapped[int] = mapped_column(Integer, nullable=False)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime(), nullable=False, default=utcnow)

    surprises: Mapped[list["BirthdaySurprise"]] = relationship(
        back_populates="birthday",
        cascade="all, delete-orphan",
        order_by="BirthdaySurprise.created_at",
    )


class BirthdaySurprise(Base):
    """A birthday wish shared by link; the friend opens it without an account.

    `token` is the secret in the link. The wish and the thank-you are written by
    people, so they are untrusted text: escaped on the page, never sent to the LLM.
    """

    __tablename__ = "birthday_surprises"

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    birthday_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("birthdays.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    token: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    sender_name: Mapped[str | None] = mapped_column(String(40), nullable=True)
    wish: Mapped[str] = mapped_column(String(200), nullable=False)
    style: Mapped[str] = mapped_column(String(20), nullable=False, default="simple")
    language: Mapped[str] = mapped_column(String(2), nullable=False, default="uz")
    play_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    thank_text: Mapped[str | None] = mapped_column(String(80), nullable=True)
    thanked_at: Mapped[datetime | None] = mapped_column(UTCDateTime(), nullable=True)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime(), nullable=False, default=utcnow)

    birthday: Mapped[Birthday] = relationship(back_populates="surprises")
