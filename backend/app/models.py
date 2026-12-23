"""SQLAlchemy ORM models with UTC-normalized datetimes."""

import enum
import uuid
from datetime import UTC, date, datetime

from sqlalchemy import (
    BigInteger,
    Boolean,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    LargeBinary,
    String,
    Text,
    TypeDecorator,
    UniqueConstraint,
    Uuid,
)
from sqlalchemy.orm import Mapped, deferred, mapped_column, relationship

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
    # Asked at sign-up (accounts made before that are asked once in the app), so
    # Remi can wish the user a happy birthday. A calendar date: no timezone.
    birth_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    # Set by an admin: the account can't sign in or use the API until re-enabled.
    disabled_at: Mapped[datetime | None] = mapped_column(UTCDateTime(), nullable=True)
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
    orders: Mapped[list["Order"]] = relationship(cascade="all, delete-orphan")
    push_subscriptions: Mapped[list["PushSubscription"]] = relationship(
        cascade="all, delete-orphan"
    )
    reminder_logs: Mapped[list["ReminderLog"]] = relationship(cascade="all, delete-orphan")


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
    # Remi saying the wish (WAV), made on the first play and reused for every
    # later one. Deleted with the surprise. Loaded only when asked for.
    audio: Mapped[bytes | None] = deferred(mapped_column(LargeBinary, nullable=True))
    # The Remi voice the sender picked; the friend hears the wish in it.
    voice: Mapped[str] = mapped_column(String(20), nullable=False, default="woman_cheerful")

    birthday: Mapped[Birthday] = relationship(back_populates="surprises")


class SpeechClip(Base):
    """One of Remi's fixed phrases ("Remi is listening") as natural speech.

    Shared by everyone and kept across restarts, so each phrase in each voice
    is made only once. Only phrases the app marks as fixed are stored here;
    personal replies are never kept. ``key`` is a hash of voice and text.
    """

    __tablename__ = "speech_clips"

    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    audio: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime(), nullable=False, default=utcnow)


class OrderStatus(enum.StrEnum):
    """Where an order is. An unpaid order past its expiry reads as expired."""

    PENDING = "pending"
    PAID = "paid"
    REFUNDED = "refunded"


class Order(Base):
    """Something the user is buying: one wardrobe item or one paid birthday surprise.

    The price is set by the server when the order is made. `number` is the short
    public order number the payment providers see (Payme's account.order_id,
    Click's merchant_trans_id). A surprise order carries the wish until it is paid,
    then the surprise is made and linked.
    """

    __tablename__ = "orders"

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    number: Mapped[int] = mapped_column(Integer, unique=True, nullable=False)
    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    kind: Mapped[str] = mapped_column(String(20), nullable=False)  # wardrobe_item | surprise
    provider: Mapped[str] = mapped_column(String(10), nullable=False)  # payme | click
    amount_tiyin: Mapped[int] = mapped_column(Integer, nullable=False)
    item_id: Mapped[str | None] = mapped_column(String(40), nullable=True)
    birthday_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("birthdays.id", ondelete="SET NULL"), nullable=True
    )
    style: Mapped[str | None] = mapped_column(String(20), nullable=True)
    wish: Mapped[str | None] = mapped_column(String(200), nullable=True)
    language: Mapped[str | None] = mapped_column(String(2), nullable=True)
    voice: Mapped[str | None] = mapped_column(String(20), nullable=True)
    surprise_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("birthday_surprises.id", ondelete="SET NULL"), nullable=True
    )
    status: Mapped[str] = mapped_column(String(12), nullable=False, default=OrderStatus.PENDING)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime(), nullable=False, default=utcnow)
    expires_at: Mapped[datetime] = mapped_column(UTCDateTime(), nullable=False)
    paid_at: Mapped[datetime | None] = mapped_column(UTCDateTime(), nullable=True)
    refunded_at: Mapped[datetime | None] = mapped_column(UTCDateTime(), nullable=True)


class PaymentTransaction(Base):
    """One payment attempt as a provider reports it (a Payme transaction, a Click prepare).

    States follow Payme: 1 created, 2 paid, -1 cancelled before paying, -2 refunded.
    Times are milliseconds since the epoch (UTC), the unit Payme uses.
    Kept when the account is deleted (order_id becomes null) so the shop's payment
    records still reconcile; nothing personal is stored here.
    """

    __tablename__ = "payment_transactions"
    __table_args__ = (
        UniqueConstraint("provider", "provider_txn_id", name="uq_payment_txn_provider_id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    provider: Mapped[str] = mapped_column(String(10), nullable=False)
    provider_txn_id: Mapped[str] = mapped_column(String(64), nullable=False)
    order_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("orders.id", ondelete="SET NULL"), index=True, nullable=True
    )
    order_number: Mapped[int] = mapped_column(Integer, nullable=False)
    amount_tiyin: Mapped[int] = mapped_column(Integer, nullable=False)
    state: Mapped[int] = mapped_column(Integer, nullable=False)
    reason: Mapped[int | None] = mapped_column(Integer, nullable=True)
    provider_time_ms: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    create_time_ms: Mapped[int] = mapped_column(BigInteger, nullable=False)
    perform_time_ms: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    cancel_time_ms: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)


class LivePing(Base):
    """A tiny table for the Neon Realtime live-query demo (``realtime/live-demo.mjs``).

    Realtime needs a stable replica identity, which the primary key gives. Holds no
    personal data.
    """

    __tablename__ = "live_pings"

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    message: Mapped[str] = mapped_column(String(200), nullable=False)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime(), nullable=False, default=utcnow)


class PushSubscription(Base):
    """A browser's web push address for one user (one row per installed app/browser).

    `endpoint` is the push service URL; `p256dh` and `auth` are the browser's keys
    that encrypt each message, so only that browser can read it.
    """

    __tablename__ = "push_subscriptions"

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    endpoint: Mapped[str] = mapped_column(String(1000), unique=True, nullable=False)
    p256dh: Mapped[str] = mapped_column(String(200), nullable=False)
    auth: Mapped[str] = mapped_column(String(100), nullable=False)
    # App language when the user turned reminders on: en, ru or uz.
    language: Mapped[str] = mapped_column(String(5), nullable=False, default="en")
    created_at: Mapped[datetime] = mapped_column(UTCDateTime(), nullable=False, default=utcnow)
    last_seen_at: Mapped[datetime] = mapped_column(UTCDateTime(), nullable=False, default=utcnow)


class ReminderLog(Base):
    """One notification that was sent (or tried), so it is never sent twice.

    `kind` is task, birthday or my_birthday; `ref_id` the task, birthday or user;
    `fire_key` the moment it is for (the task's due time, or the local date), so a
    snoozed task or next year's birthday gets a new row.
    """

    __tablename__ = "reminders_log"
    __table_args__ = (
        UniqueConstraint("kind", "ref_id", "fire_key", name="uq_reminders_log_once"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    kind: Mapped[str] = mapped_column(String(20), nullable=False)
    ref_id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), nullable=False)
    fire_key: Mapped[str] = mapped_column(String(40), nullable=False)
    fired_at: Mapped[datetime] = mapped_column(UTCDateTime(), nullable=False, default=utcnow)
    delivered: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    channel: Mapped[str] = mapped_column(String(20), nullable=False, default="webpush")
