"""Application configuration validated at startup via pydantic-settings."""

from functools import lru_cache
from typing import Literal

from pydantic import field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

_DEV_JWT_FALLBACK = "dev-only-insecure-secret-change-in-production-32chars"


class Settings(BaseSettings):
    """Typed runtime settings loaded from environment variables and `.env`."""

    APP_NAME: str = "VoiceTodo API"
    APP_ENV: Literal["development", "test", "staging", "production"] = "development"
    LOG_LEVEL: str = "INFO"
    DATABASE_URL: str = "sqlite:///./voicetodo.db"
    CORS_ORIGINS: list[str] = ["http://localhost:8081", "http://localhost:3000"]

    JWT_SECRET_KEY: str = _DEV_JWT_FALLBACK
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 15
    REFRESH_TOKEN_EXPIRE_DAYS: int = 30

    # LLM (Google Gemini API; Gemma default per project policy). No key means
    # the assistant runs rules-only, which is the development/test default.
    GEMINI_API_KEY: str | None = None
    LLM_MODEL: str = "gemma-4-26b-a4b-it"
    LLM_TIMEOUT_SECONDS: float = 10.0
    LLM_MAX_RETRIES: int = 1

    # Remi's spoken voice (Gemini text-to-speech). Needs GEMINI_API_KEY; without
    # it, or with TTS_ENABLED=false, the app uses the phone's built-in voice.
    TTS_ENABLED: bool = True
    TTS_MODEL: str = "gemini-3.8-flash-lite-tts"
    TTS_TIMEOUT_SECONDS: float = 20.0

    # Public privacy policy (GET /privacy). Shown as the contact for privacy questions
    # and deletion requests; leave empty until a support address exists.
    PRIVACY_CONTACT_EMAIL: str | None = None
    APP_DISPLAY_NAME: str = "Remi"
    # Public address used in surprise links (e.g. https://remi.uz). When unset,
    # links use the address the request came in on.
    PUBLIC_BASE_URL: str | None = None
    # Comma-separated emails of the accounts that may open /admin (they sign in with
    # their normal Remi password). Empty: nobody can.
    ADMIN_EMAILS: str = ""
    # Where the "Start with Remi" button on surprise pages leads (store link).
    APP_DOWNLOAD_URL: str | None = None
    # Link scheme of the mobile app, used by the "back to Remi" button after paying.
    APP_SCHEME: str = "voicetodo"

    # Payme Business (merchant API). PAYME_KEY is the cashbox key Payme signs its
    # calls with: use TEST_KEY with PAYME_TEST_MODE=true, the real key in production.
    PAYME_MERCHANT_ID: str | None = None
    PAYME_KEY: str | None = None
    PAYME_TEST_MODE: bool = True
    # Receipt (fiscal) details for each item; sent to Payme only when both are set.
    PAYME_IKPU_CODE: str | None = None
    PAYME_PACKAGE_CODE: str | None = None
    PAYME_VAT_PERCENT: int = 0

    # CLICK (SHOP API). The secret key signs every Prepare/Complete call.
    CLICK_SERVICE_ID: int | None = None
    CLICK_MERCHANT_ID: int | None = None
    CLICK_SECRET_KEY: str | None = None
    CLICK_MERCHANT_USER_ID: int | None = None

    # Development only: a pretend checkout page on this server, so the whole
    # pay flow can be tried without merchant accounts. Refused in staging/production.
    PAYMENTS_FAKE_CHECKOUT: bool = False

    # Web push (notifications for the installable web app). Make the key pair once
    # with `python -m app.notifications.keys`; the private key is a secret.
    VAPID_PUBLIC_KEY: str | None = None
    VAPID_PRIVATE_KEY: str | None = None
    # Contact the push services may use about this sender: mailto: or https: URL.
    VAPID_SUBJECT: str = "https://remi-api-4nv8.onrender.com"
    # A free outside timer calls POST /api/v1/notifications/run with this secret
    # every minute; that also wakes the server on Render's free plan.
    CRON_SECRET: str | None = None
    # While the server is awake it also checks for due reminders every N seconds
    # (0 turns the in-process check off; tests use 0).
    REMINDER_LOOP_SECONDS: int = 60
    # Local hour (in each user's timezone) birthday notifications are sent at.
    BIRTHDAY_NOTIFY_HOUR: int = 9

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        # Startup errors land in host logs: never echo the settings (secrets) back.
        hide_input_in_errors=True,
    )

    @field_validator("DATABASE_URL")
    @classmethod
    def validate_database_url(cls, value: str) -> str:
        """Ensure DATABASE_URL is a non-empty connection string."""
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("DATABASE_URL must not be empty")
        # Hosts such as Railway and Heroku hand out "postgres://" or "postgresql://" URLs.
        # SQLAlchemy maps those to psycopg2, but this project ships psycopg 3.
        for prefix in ("postgres://", "postgresql://"):
            if cleaned.startswith(prefix):
                return "postgresql+psycopg://" + cleaned[len(prefix) :]
        return cleaned

    @field_validator(
        "PAYME_MERCHANT_ID",
        "PAYME_KEY",
        "PAYME_IKPU_CODE",
        "PAYME_PACKAGE_CODE",
        "CLICK_SERVICE_ID",
        "CLICK_MERCHANT_ID",
        "CLICK_SECRET_KEY",
        "CLICK_MERCHANT_USER_ID",
        mode="before",
    )
    @classmethod
    def blank_means_unset(cls, value: object) -> object:
        """`.env.example` lists these empty; an empty value means "not set"."""
        if isinstance(value, str) and not value.strip():
            return None
        return value

    @field_validator("LOG_LEVEL")
    @classmethod
    def validate_log_level(cls, value: str) -> str:
        """Normalize and validate logging level."""
        level = value.strip().upper()
        allowed = {"DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"}
        if level not in allowed:
            raise ValueError(f"LOG_LEVEL must be one of {sorted(allowed)}")
        return level

    @field_validator("JWT_SECRET_KEY")
    @classmethod
    def validate_jwt_secret_length(cls, value: str) -> str:
        """Enforce minimum key length for HS256 JWT signing."""
        cleaned = value.strip()
        if len(cleaned) < 32:
            raise ValueError("JWT_SECRET_KEY must be at least 32 characters long")
        return cleaned

    @field_validator("LLM_MODEL")
    @classmethod
    def validate_llm_model(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("LLM_MODEL must not be empty")
        return cleaned

    @field_validator("LLM_TIMEOUT_SECONDS")
    @classmethod
    def validate_llm_timeout(cls, value: float) -> float:
        if not 0.5 <= value <= 60:
            raise ValueError("LLM_TIMEOUT_SECONDS must be between 0.5 and 60")
        return value

    @field_validator("LLM_MAX_RETRIES")
    @classmethod
    def validate_llm_retries(cls, value: int) -> int:
        if not 0 <= value <= 3:
            raise ValueError("LLM_MAX_RETRIES must be between 0 and 3")
        return value

    @model_validator(mode="after")
    def reject_default_secret_in_prod(self) -> "Settings":
        """Fail fast if staging/production uses the development fallback secret."""
        if self.APP_ENV in ("staging", "production") and self.JWT_SECRET_KEY == _DEV_JWT_FALLBACK:
            raise ValueError("JWT_SECRET_KEY must be explicitly set in staging/production")
        if self.APP_ENV in ("staging", "production") and self.PAYMENTS_FAKE_CHECKOUT:
            raise ValueError("PAYMENTS_FAKE_CHECKOUT must be off in staging/production")
        if self.APP_ENV in ("staging", "production") and self.DATABASE_URL.startswith("sqlite"):
            # Without this the app falls back to a SQLite file the container cannot write,
            # the startup migration fails, and the host just reports a crash loop.
            raise ValueError(
                "DATABASE_URL is not set to PostgreSQL in staging/production. "
                "On Railway, add the variable DATABASE_URL = ${{Postgres.DATABASE_URL}}."
            )
        return self

    @property
    def payme_ready(self) -> bool:
        return bool(self.PAYME_MERCHANT_ID and self.PAYME_KEY)

    @property
    def push_ready(self) -> bool:
        return bool(self.VAPID_PUBLIC_KEY and self.VAPID_PRIVATE_KEY)

    @property
    def click_ready(self) -> bool:
        return bool(self.CLICK_SERVICE_ID and self.CLICK_MERCHANT_ID and self.CLICK_SECRET_KEY)


def admin_emails(settings: "Settings") -> frozenset[str]:
    """The ADMIN_EMAILS list, lower-cased."""
    return frozenset(
        email.strip().lower() for email in settings.ADMIN_EMAILS.split(",") if email.strip()
    )


@lru_cache
def get_settings() -> Settings:
    """Return cached application settings instance."""
    return Settings()
