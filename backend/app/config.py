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
    # Where the "Start with Remi" button on surprise pages leads (store link).
    APP_DOWNLOAD_URL: str | None = None

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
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
        return self


@lru_cache
def get_settings() -> Settings:
    """Return cached application settings instance."""
    return Settings()
