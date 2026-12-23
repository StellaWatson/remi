"""Pydantic v2 request and response schemas for VoiceTodo."""

import uuid
from datetime import UTC, date, datetime
from typing import Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator, model_validator

from app.models import TaskSource, TaskStatus


def _ensure_tz_aware_utc(value: datetime | None) -> datetime | None:
    """Reject naive datetimes and normalize timezone-aware datetimes to UTC."""
    if value is None:
        return None
    if value.tzinfo is None or value.utcoffset() is None:
        raise ValueError("Datetime must be timezone-aware (include offset or 'Z')")
    return value.astimezone(UTC)


def _validate_iana_timezone(value: str) -> str:
    """Validate that the string is a recognized IANA timezone name."""
    cleaned = value.strip()
    try:
        ZoneInfo(cleaned)
    except (ZoneInfoNotFoundError, KeyError, ValueError) as exc:
        raise ValueError(f"Unknown IANA timezone: {cleaned!r}") from exc
    return cleaned


class HealthOut(BaseModel):
    """Response schema for liveness and readiness probes."""

    status: str
    environment: str


# Remi is for people aged 5 to 120; anything else is a typo.
MIN_AGE_YEARS = 5
MAX_AGE_YEARS = 120


def _validate_birth_date(value: date) -> date:
    """Reject future dates and impossible ages (a calendar date, no timezone)."""
    today = datetime.now(UTC).date()
    years = today.year - value.year - ((today.month, today.day) < (value.month, value.day))
    if value > today:
        raise ValueError("Birth date cannot be in the future")
    if years < MIN_AGE_YEARS or years > MAX_AGE_YEARS:
        raise ValueError(f"Age must be between {MIN_AGE_YEARS} and {MAX_AGE_YEARS} years")
    return value


class RegisterRequest(BaseModel):
    """Payload to register a new user account."""

    email: EmailStr
    password: str = Field(..., min_length=8, max_length=128)
    timezone: str = Field(default="UTC", max_length=64)
    # Required: Remi wishes the user a happy birthday on the day.
    birth_date: date

    @field_validator("birth_date")
    @classmethod
    def check_birth_date(cls, value: date) -> date:
        return _validate_birth_date(value)

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: EmailStr) -> str:
        return str(value).strip().lower()

    @field_validator("timezone")
    @classmethod
    def validate_timezone(cls, value: str) -> str:
        return _validate_iana_timezone(value)


class LoginRequest(BaseModel):
    """Payload to authenticate with email and password."""

    email: EmailStr
    password: str = Field(..., min_length=1, max_length=128)

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: EmailStr) -> str:
        return str(value).strip().lower()


class RefreshRequest(BaseModel):
    """Payload to rotate a refresh token."""

    refresh_token: str = Field(..., min_length=1)


class LogoutRequest(BaseModel):
    """Payload to revoke a refresh token when leaving an account."""

    refresh_token: str = Field(..., min_length=1)


class TokenPair(BaseModel):
    """JWT access token and opaque refresh token pair."""

    access_token: str
    refresh_token: str
    token_type: str = "bearer"


class UserOut(BaseModel):
    """Public user profile returned after authentication."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    email: str
    display_name: str | None = None
    timezone: str
    # None only for accounts made before sign-up asked for it.
    birth_date: date | None = None
    created_at: datetime


class ProfileUpdate(BaseModel):
    """Partial profile edit. Omitted fields stay as they are; an empty name clears it."""

    display_name: str | None = Field(default=None, max_length=80)
    timezone: str | None = Field(default=None, max_length=64)
    # Can be set or corrected, not removed.
    birth_date: date | None = None

    @field_validator("birth_date")
    @classmethod
    def check_birth_date(cls, value: date | None) -> date | None:
        return None if value is None else _validate_birth_date(value)

    @field_validator("display_name")
    @classmethod
    def clean_display_name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = " ".join(value.split())
        return cleaned or None

    @field_validator("timezone")
    @classmethod
    def validate_timezone(cls, value: str | None) -> str | None:
        return None if value is None else _validate_iana_timezone(value)


class PasswordChangeRequest(BaseModel):
    """Change the password; the current one must be supplied again."""

    current_password: str = Field(..., min_length=1, max_length=128)
    new_password: str = Field(..., min_length=8, max_length=128)


class AccountDeleteRequest(BaseModel):
    """Deleting the account is permanent, so the password must be entered again."""

    password: str = Field(..., min_length=1, max_length=128)


class AuthResponse(BaseModel):
    """Combined user profile and issued token pair."""

    user: UserOut
    tokens: TokenPair


class TaskCreate(BaseModel):
    """Payload to create a new task."""

    title: str = Field(..., min_length=1, max_length=200)
    notes: str | None = None
    due_at: datetime | None = Field(
        default=None,
        description="Timezone-aware timestamp; naive datetimes are rejected with 422.",
    )
    repeat_rule: str | None = Field(default=None, max_length=255)
    source: TaskSource = TaskSource.TEXT
    original_utterance: str | None = None
    parse_confidence: float | None = Field(default=None, ge=0.0, le=1.0)
    category: str | None = Field(
        default=None,
        max_length=40,
        description="Subject group such as 'Math'; derived from the title when omitted.",
    )

    @field_validator("title")
    @classmethod
    def strip_title(cls, value: str) -> str:
        """Trim surrounding whitespace and reject blank titles."""
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Title must not be blank")
        return cleaned

    @field_validator("due_at")
    @classmethod
    def validate_due_at(cls, value: datetime | None) -> datetime | None:
        return _ensure_tz_aware_utc(value)


class TaskUpdate(BaseModel):
    """Payload to partially update an existing task."""

    title: str | None = Field(default=None, min_length=1, max_length=200)
    notes: str | None = None
    due_at: datetime | None = None
    repeat_rule: str | None = Field(default=None, max_length=255)
    status: TaskStatus | None = None
    category: str | None = Field(default=None, max_length=40)

    @field_validator("title")
    @classmethod
    def strip_title(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Title must not be blank")
        return cleaned

    @field_validator("due_at")
    @classmethod
    def validate_due_at(cls, value: datetime | None) -> datetime | None:
        return _ensure_tz_aware_utc(value)


class TaskSnoozeRequest(BaseModel):
    """Payload to snooze a task by relative minutes or until a specific timestamp."""

    minutes: int | None = Field(default=None, ge=1, le=10080)
    until: datetime | None = None

    @field_validator("until")
    @classmethod
    def validate_until(cls, value: datetime | None) -> datetime | None:
        return _ensure_tz_aware_utc(value)

    @model_validator(mode="after")
    def check_exactly_one_target(self) -> "TaskSnoozeRequest":
        """Require either `minutes` or `until`, not both or neither."""
        has_minutes = self.minutes is not None
        has_until = self.until is not None
        if has_minutes == has_until:
            raise ValueError("Provide exactly one of 'minutes' or 'until'")
        return self


class TaskOut(BaseModel):
    """Serialized task returned by the API (all timestamps in UTC)."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    user_id: uuid.UUID
    title: str
    notes: str | None
    due_at_utc: datetime | None
    repeat_rule: str | None
    status: TaskStatus
    source: TaskSource
    original_utterance: str | None
    parse_confidence: float | None
    category: str | None = None
    completed_at_utc: datetime | None = None
    created_at: datetime
    updated_at: datetime


# --- Wardrobe ---------------------------------------------------------------------


class WardrobeItemOut(BaseModel):
    """One catalog item; price is null for earned items."""

    id: str
    slot: str
    tier: str
    price_uzs: int | None
    level: int


class OutfitBody(BaseModel):
    """One item id per slot; null means Remi wears nothing there."""

    model_config = ConfigDict(extra="forbid")

    head: str | None = None
    face: str | None = None
    neck: str | None = None


class WardrobeOut(BaseModel):
    """Everything the wardrobe screen needs.

    `outfit` is the user's saved pick, or null when Remi wears the level look.
    """

    level: int
    carrots: int
    owned: list[str]
    outfit: OutfitBody | None
    items: list[WardrobeItemOut]


# --- Birthdays --------------------------------------------------------------------

SurpriseLanguage = Literal["uz", "ru", "en"]
SurpriseStyle = Literal["simple", "party", "cake"]
RemiVoice = Literal["woman_cheerful", "woman_normal", "man_cheerful", "man_normal"]


def _clean_text(value: str) -> str:
    cleaned = " ".join(value.split())
    if not cleaned:
        raise ValueError("must not be blank")
    return cleaned


def _check_day(month: int, day: int) -> None:
    # 2024 is a leap year, so February 29 is allowed.
    try:
        date(2024, month, day)
    except ValueError as exc:
        raise ValueError("Not a real day of the year") from exc


class BirthdayCreate(BaseModel):
    """A friend's name and birthday; the year is never asked for."""

    model_config = ConfigDict(extra="forbid")

    name: str = Field(..., min_length=1, max_length=40)
    month: int = Field(..., ge=1, le=12)
    day: int = Field(..., ge=1, le=31)

    @field_validator("name")
    @classmethod
    def clean_name(cls, value: str) -> str:
        return _clean_text(value)

    @model_validator(mode="after")
    def real_day(self) -> "BirthdayCreate":
        _check_day(self.month, self.day)
        return self


class BirthdayUpdate(BaseModel):
    """Change the name and/or the date. Only fields in the body change."""

    model_config = ConfigDict(extra="forbid")

    name: str | None = Field(default=None, min_length=1, max_length=40)
    month: int | None = Field(default=None, ge=1, le=12)
    day: int | None = Field(default=None, ge=1, le=31)

    @field_validator("name")
    @classmethod
    def clean_name(cls, value: str | None) -> str | None:
        return None if value is None else _clean_text(value)


class SurpriseCreate(BaseModel):
    """The wish Remi says, the look, and the page language for the friend."""

    model_config = ConfigDict(extra="forbid")

    wish: str = Field(..., min_length=1, max_length=200)
    style: SurpriseStyle = "simple"
    language: SurpriseLanguage = "uz"
    # The Remi voice the sender picked in the app; the friend hears it.
    voice: RemiVoice = "woman_cheerful"

    @field_validator("wish")
    @classmethod
    def clean_wish(cls, value: str) -> str:
        return _clean_text(value)


class SurpriseOut(BaseModel):
    """A surprise as its sender sees it: the link, plays and the thank-you."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    url: str
    wish: str
    style: str
    language: str
    voice: str
    play_count: int
    thank_text: str | None
    thanked_at: datetime | None
    created_at: datetime


class BirthdayOut(BaseModel):
    """A birthday with its next date in the user's timezone."""

    id: uuid.UUID
    name: str
    month: int
    day: int
    next_date: date
    days_until: int
    latest_surprise: SurpriseOut | None


class ThanksCreate(BaseModel):
    """A short thank-you from the friend who got the surprise."""

    model_config = ConfigDict(extra="forbid")

    text: str = Field(..., min_length=1, max_length=80)

    @field_validator("text")
    @classmethod
    def clean_text(cls, value: str) -> str:
        return _clean_text(value)


PaymentProvider = Literal["payme", "click"]


class OrderCreate(BaseModel):
    """Buy one wardrobe item, or one paid birthday surprise (party or cake).

    The price is never sent: the server sets it from the catalog.
    """

    model_config = ConfigDict(extra="forbid")

    kind: Literal["wardrobe_item", "surprise"]
    provider: PaymentProvider
    # Language of the provider's checkout page.
    ui_language: SurpriseLanguage = "uz"
    item_id: str | None = Field(default=None, max_length=40)
    birthday_id: uuid.UUID | None = None
    style: Literal["party", "cake"] | None = None
    wish: str | None = Field(default=None, min_length=1, max_length=200)
    language: SurpriseLanguage | None = None
    voice: RemiVoice = "woman_cheerful"

    @field_validator("wish")
    @classmethod
    def clean_wish(cls, value: str | None) -> str | None:
        return None if value is None else _clean_text(value)

    @model_validator(mode="after")
    def fields_for_kind(self) -> "OrderCreate":
        if self.kind == "wardrobe_item" and not self.item_id:
            raise ValueError("item_id is required for a wardrobe item")
        if self.kind == "surprise" and not (self.birthday_id and self.style and self.wish):
            raise ValueError("birthday_id, style and wish are required for a surprise")
        return self


class OrderOut(BaseModel):
    """An order as its buyer sees it; poll it until `status` leaves "pending"."""

    id: uuid.UUID
    number: int
    kind: str
    provider: str
    # pending | paid | refunded | expired
    status: str
    amount_uzs: int
    item_id: str | None
    # The surprise made once a surprise order is paid.
    surprise: SurpriseOut | None
    # Where to pay; only while the order is pending.
    pay_url: str | None
    expires_at: datetime
    created_at: datetime


class PaymentProvidersOut(BaseModel):
    """Which providers can take payments right now."""

    providers: list[PaymentProvider]
    # True while payments go to test environments or the pretend checkout.
    test_mode: bool


# The server posts to the push address a browser gives it, so only the real push
# services are accepted (no requests to other hosts on the browser's say-so).
PUSH_SERVICE_HOSTS = (
    "fcm.googleapis.com",  # Chrome, Edge on Android, Samsung Internet
    "updates.push.services.mozilla.com",  # Firefox
    "push.services.mozilla.com",
    "web.push.apple.com",  # Safari and iPhone home-screen apps
    "notify.windows.com",  # Edge on Windows
)


class PushKeys(BaseModel):
    p256dh: str = Field(min_length=16, max_length=200)
    auth: str = Field(min_length=8, max_length=100)


class PushSubscriptionIn(BaseModel):
    """A browser's PushSubscription (from pushManager.subscribe), plus the app language."""

    endpoint: str = Field(max_length=1000)
    keys: PushKeys
    language: Literal["en", "ru", "uz"] = "en"

    @field_validator("endpoint")
    @classmethod
    def known_push_service(cls, value: str) -> str:
        from urllib.parse import urlsplit

        parts = urlsplit(value)
        host = (parts.hostname or "").lower()
        allowed = any(host == h or host.endswith("." + h) for h in PUSH_SERVICE_HOSTS)
        if parts.scheme != "https" or not allowed or parts.port not in (None, 443):
            raise ValueError("Not a supported push service address")
        return value


class PushUnsubscribeIn(BaseModel):
    endpoint: str = Field(max_length=1000)


class PushConfigOut(BaseModel):
    """Whether the server can send notifications, and the key browsers subscribe with."""

    enabled: bool
    public_key: str | None


class PushStatusOut(BaseModel):
    """How many browsers this account gets reminders in."""

    subscriptions: int


class PushTestOut(BaseModel):
    sent: int


class NotificationRunOut(BaseModel):
    sent: int
    failed: int
    removed: int
