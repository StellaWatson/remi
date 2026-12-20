"""Pydantic v2 request and response schemas for VoiceTodo."""

import uuid
from datetime import UTC, datetime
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


class RegisterRequest(BaseModel):
    """Payload to register a new user account."""

    email: EmailStr
    password: str = Field(..., min_length=8, max_length=128)
    timezone: str = Field(default="UTC", max_length=64)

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
    created_at: datetime


class ProfileUpdate(BaseModel):
    """Partial profile edit. Omitted fields stay as they are; an empty name clears it."""

    display_name: str | None = Field(default=None, max_length=80)
    timezone: str | None = Field(default=None, max_length=64)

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
