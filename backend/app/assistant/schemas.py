"""Strict Pydantic contracts for natural-language intent interpretation.

The LLM never executes anything: its output is validated against these models
before the backend can act on it.
"""

from datetime import UTC, datetime, timedelta
from typing import Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

IntentName = Literal[
    "create_task",
    "create_tasks",
    "create_event",
    "query_agenda",
    "snooze",
    "complete",
    "unknown",
]
ParserSource = Literal["rules", "gemma", "gemini"]

MAX_UTTERANCE_LENGTH = 500
# Upper bound on how many tasks one utterance may propose.
MAX_TASKS_PER_UTTERANCE = 10


def ensure_aware_utc(value: datetime | None) -> datetime | None:
    """Reject naive datetimes and normalize aware datetimes to UTC."""
    if value is None:
        return None
    if value.tzinfo is None or value.utcoffset() is None:
        raise ValueError("Datetime must be timezone-aware (include offset or 'Z')")
    return value.astimezone(UTC)


def validate_iana_timezone(value: str) -> str:
    """Validate that a string is a recognized IANA timezone name."""
    cleaned = value.strip()
    try:
        ZoneInfo(cleaned)
    except (ZoneInfoNotFoundError, KeyError, ValueError) as exc:
        raise ValueError(f"Unknown IANA timezone: {cleaned!r}") from exc
    return cleaned


class InterpretRequest(BaseModel):
    """Request body for ``POST /api/v1/assistant/interpret``."""

    text: str = Field(..., min_length=1, max_length=MAX_UTTERANCE_LENGTH)
    timezone: str = Field(..., max_length=64)
    now: datetime = Field(..., description="Timezone-aware reference timestamp")
    language: Literal["en", "ru", "uz"] = Field(
        default="en",
        description="The app's language: Remi listened in it and answers in it.",
    )
    previous_text: str | None = Field(
        default=None,
        max_length=MAX_UTTERANCE_LENGTH,
        description=(
            "The user's previous utterance when ``text`` answers Remi's clarifying "
            "question (for example previous 'remind me tomorrow at 5', text 'call mom')."
        ),
    )

    @field_validator("text")
    @classmethod
    def strip_text(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("text must not be blank")
        return cleaned

    @field_validator("previous_text")
    @classmethod
    def strip_previous_text(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return value.strip() or None

    @field_validator("timezone")
    @classmethod
    def validate_timezone(cls, value: str) -> str:
        return validate_iana_timezone(value)

    @field_validator("now")
    @classmethod
    def validate_now(cls, value: datetime) -> datetime:
        normalized = ensure_aware_utc(value)
        assert normalized is not None
        return normalized


class TaskPayload(BaseModel):
    """Payload for a ``create_task`` intent."""

    title: str = Field(..., min_length=1, max_length=200)
    due_at: datetime | None = None
    repeat_rule: str | None = Field(default=None, max_length=255)
    notes: str | None = Field(default=None, max_length=2000)
    duration_minutes: int | None = Field(
        default=None, ge=1, le=1440, description="How long the task takes, if said"
    )
    category: str | None = Field(
        default=None, max_length=40, description="Subject group, e.g. Math or Languages"
    )

    @field_validator("due_at")
    @classmethod
    def validate_due_at(cls, value: datetime | None) -> datetime | None:
        return ensure_aware_utc(value)


class EventPayload(BaseModel):
    """Payload for a ``create_event`` intent."""

    title: str = Field(..., min_length=1, max_length=200)
    start: datetime
    end: datetime
    timezone: str = Field(..., max_length=64)
    location: str | None = Field(default=None, max_length=300)

    @field_validator("start", "end")
    @classmethod
    def validate_bounds(cls, value: datetime) -> datetime:
        normalized = ensure_aware_utc(value)
        assert normalized is not None
        return normalized

    @field_validator("timezone")
    @classmethod
    def validate_timezone(cls, value: str) -> str:
        return validate_iana_timezone(value)

    @model_validator(mode="after")
    def end_after_start(self) -> "EventPayload":
        if self.end <= self.start:
            raise ValueError("Event end must be after start")
        return self


class AgendaPayload(BaseModel):
    """Payload for a ``query_agenda`` intent (UTC range)."""

    from_utc: datetime
    to_utc: datetime

    @field_validator("from_utc", "to_utc")
    @classmethod
    def validate_bounds(cls, value: datetime) -> datetime:
        normalized = ensure_aware_utc(value)
        assert normalized is not None
        return normalized

    @model_validator(mode="after")
    def range_is_positive(self) -> "AgendaPayload":
        if self.to_utc <= self.from_utc:
            raise ValueError("Agenda range must be positive")
        return self


class TaskActionPayload(BaseModel):
    """Payload for ``snooze`` / ``complete`` intents."""

    target_query: str | None = Field(default=None, max_length=200)
    snooze_minutes: int | None = Field(default=None, ge=1, le=10080)


CognitiveLoad = Literal["high", "medium", "low"]


class DayPlanBlock(BaseModel):
    """One proposed time block of a day plan (nothing is saved until confirmed)."""

    task_index: int = Field(..., ge=0, description="Index of the task in ``tasks``")
    title: str = Field(..., min_length=1, max_length=200)
    start_at: datetime
    end_at: datetime
    phase_label: str = Field(..., max_length=40, description="e.g. 'Peak focus', 'Wind down'")
    cognitive_load: CognitiveLoad
    estimated_minutes: int = Field(..., ge=1, le=1440)
    is_duration_estimated: bool = Field(
        ..., description="True when Remi guessed the duration (the user did not say it)"
    )
    is_time_fixed: bool = Field(
        default=False, description="True when the user gave this task a time; it is kept"
    )
    reason: str = Field(..., max_length=200)
    category: str | None = Field(default=None, max_length=40)
    repeat_rule: str | None = Field(default=None, max_length=255)

    @field_validator("start_at", "end_at")
    @classmethod
    def validate_bounds(cls, value: datetime) -> datetime:
        normalized = ensure_aware_utc(value)
        assert normalized is not None
        return normalized

    @model_validator(mode="after")
    def end_after_start(self) -> "DayPlanBlock":
        if self.end_at <= self.start_at:
            raise ValueError("Block end must be after start")
        return self


class DayPlan(BaseModel):
    """An adaptive schedule for the tasks of a ``create_tasks`` result."""

    blocks: list[DayPlanBlock] = Field(..., max_length=MAX_TASKS_PER_UTTERANCE)
    assumptions: list[str] = Field(default_factory=list, max_length=6)
    summary_spoken: str = Field(..., max_length=500)


class InterpretResponse(BaseModel):
    """Validated interpretation returned to the mobile confirmation card."""

    intent: IntentName
    confidence: float = Field(..., ge=0.0, le=1.0)
    parser_source: ParserSource
    task: TaskPayload | None = None
    tasks: list[TaskPayload] | None = Field(
        default=None,
        max_length=MAX_TASKS_PER_UTTERANCE,
        description="Several tasks from one utterance (intent ``create_tasks``)",
    )
    organized: bool = Field(
        default=False,
        description="True when ``tasks`` were ordered and timed by energy level on request",
    )
    day_plan: DayPlan | None = Field(
        default=None,
        description="Proposed schedule for ``tasks`` (intent ``create_tasks``); a preview only",
    )
    event: EventPayload | None = None
    agenda_query: AgendaPayload | None = None
    task_action: TaskActionPayload | None = None
    clarifying_question: str | None = None


DEFAULT_LLM_EVENT_DURATION = timedelta(hours=1)


class LLMTaskItem(BaseModel):
    """One task inside a ``create_tasks`` LLM answer (extra fields forbidden)."""

    model_config = ConfigDict(extra="forbid")

    title: str = Field(..., min_length=1, max_length=200)
    due_at: datetime | None = None
    notes: str | None = Field(default=None, max_length=2000)
    duration_minutes: int | None = Field(default=None, ge=1, le=1440)
    category: str | None = Field(default=None, max_length=40)

    @field_validator("due_at")
    @classmethod
    def validate_due_at(cls, value: datetime | None) -> datetime | None:
        return ensure_aware_utc(value)

    @field_validator("title")
    @classmethod
    def strip_title(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("task title must not be blank")
        return cleaned


class LLMIntent(BaseModel):
    """Strict schema for raw LLM output.

    ``extra='forbid'`` is a security control: injected instructions cannot smuggle
    extra action fields (for example ``"action": "delete_all"``) through validation.
    """

    model_config = ConfigDict(extra="forbid")

    intent: IntentName
    confidence: float = Field(..., ge=0.0, le=1.0)
    title: str | None = Field(default=None, max_length=200)
    due_at: datetime | None = None
    repeat_rule: str | None = Field(default=None, max_length=255)
    notes: str | None = Field(default=None, max_length=2000)
    start: datetime | None = None
    end: datetime | None = None
    timezone: str | None = Field(default=None, max_length=64)
    location: str | None = Field(default=None, max_length=300)
    from_utc: datetime | None = None
    to_utc: datetime | None = None
    target_query: str | None = Field(default=None, max_length=200)
    snooze_minutes: int | None = Field(default=None, ge=1, le=10080)
    items: list[LLMTaskItem] | None = Field(default=None, max_length=MAX_TASKS_PER_UTTERANCE)
    organized: bool | None = None
    clarifying_question: str | None = Field(default=None, max_length=500)

    @field_validator("due_at", "start", "end", "from_utc", "to_utc")
    @classmethod
    def validate_datetimes(cls, value: datetime | None) -> datetime | None:
        return ensure_aware_utc(value)

    @field_validator("title")
    @classmethod
    def strip_title(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None

    @model_validator(mode="after")
    def validate_by_intent(self) -> "LLMIntent":
        """Require the fields each intent needs; reject incoherent payloads."""
        if self.intent == "create_task" and not self.title:
            raise ValueError("create_task requires title")
        if self.intent == "create_tasks" and not self.items:
            raise ValueError("create_tasks requires items")
        if self.intent == "create_event":
            # Models often leave out the end or the timezone; those get safe
            # defaults in to_response(). Title and start are what we cannot guess.
            if not self.title or self.start is None:
                raise ValueError("create_event requires title and start")
            if self.timezone:
                validate_iana_timezone(self.timezone)
            if self.end is not None and self.end <= self.start:
                raise ValueError("create_event end must be after start")
        if self.intent == "query_agenda":
            if self.from_utc is None or self.to_utc is None:
                raise ValueError("query_agenda requires from_utc and to_utc")
            if self.to_utc <= self.from_utc:
                raise ValueError("query_agenda range must be positive")
        if self.intent == "snooze" and self.target_query is None and self.snooze_minutes is None:
            raise ValueError("snooze requires target_query or snooze_minutes")
        return self

    def to_response(
        self, parser_source: ParserSource, default_timezone: str = "UTC"
    ) -> InterpretResponse:
        """Map validated LLM output onto the public response contract.

        A ``create_event`` without an end lasts one hour; without a timezone it
        uses the user's (``default_timezone``).
        """
        task = None
        tasks = None
        event = None
        agenda = None
        action = None

        if self.intent == "create_task":
            task = TaskPayload(
                title=self.title or "",
                due_at=self.due_at,
                repeat_rule=self.repeat_rule,
                notes=self.notes,
            )
        elif self.intent == "create_tasks":
            tasks = [
                TaskPayload(
                    title=item.title,
                    due_at=item.due_at,
                    notes=item.notes,
                    duration_minutes=item.duration_minutes,
                    category=item.category,
                )
                for item in self.items or []
            ]
        elif self.intent == "create_event":
            assert self.start is not None  # validated as required above
            event = EventPayload(
                title=self.title or "",
                start=self.start,
                end=self.end or self.start + DEFAULT_LLM_EVENT_DURATION,
                timezone=self.timezone or default_timezone,
                location=self.location,
            )
        elif self.intent == "query_agenda":
            agenda = AgendaPayload(from_utc=self.from_utc, to_utc=self.to_utc)  # type: ignore[arg-type]
        elif self.intent in ("snooze", "complete"):
            action = TaskActionPayload(
                target_query=self.target_query,
                snooze_minutes=self.snooze_minutes,
            )

        return InterpretResponse(
            intent=self.intent,
            confidence=min(max(self.confidence, 0.0), 1.0),
            parser_source=parser_source,
            task=task,
            tasks=tasks,
            organized=bool(self.organized) and tasks is not None,
            event=event,
            agenda_query=agenda,
            task_action=action,
            clarifying_question=self.clarifying_question,
        )
