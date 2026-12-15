"""Unit tests for the deterministic rules parser."""

from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

import pytest

from app.assistant.rules import parse_with_rules, strip_speech_fillers
from app.assistant.schemas import InterpretRequest

TZ = "Asia/Tashkent"  # UTC+5 all year (no DST)
NOW = datetime(2026, 12, 14, 9, 0, tzinfo=UTC)  # Monday 14:00 in Tashkent


def _request(text: str, timezone: str = TZ, now: datetime = NOW) -> InterpretRequest:
    return InterpretRequest(text=text, timezone=timezone, now=now)


def _local_to_utc(dt: datetime, tz: str) -> datetime:
    return dt.replace(tzinfo=ZoneInfo(tz)).astimezone(UTC)


@pytest.mark.parametrize(
    ("text", "expected_title"),
    [
        ("remind me to call mom tomorrow at 5 pm", "call mom"),
        ("Remind me to buy milk.", "buy milk"),
        ("add a task to review the PR", "review the PR"),
        ("please remember to water the plants", "water the plants"),
        ("i need to finish the report by Friday", "finish the report"),
        ("todo: send the invoice", "send the invoice"),
    ],
)
def test_title_extraction(text: str, expected_title: str) -> None:
    result = parse_with_rules(_request(text))
    assert result.task is not None
    assert result.task.title == expected_title


def test_create_task_parses_relative_time_in_user_timezone() -> None:
    result = parse_with_rules(_request("remind me to call mom tomorrow at 5 pm"))
    assert result.intent == "create_task"
    assert result.task is not None
    assert result.task.due_at == _local_to_utc(
        datetime(2026, 12, 15, 17, 0), TZ
    )


def test_create_task_without_time_is_low_confidence_and_asks_when() -> None:
    result = parse_with_rules(_request("remind me to buy milk"))
    assert result.intent == "create_task"
    assert result.confidence < 0.65
    assert result.clarifying_question is not None
    assert "when" in result.clarifying_question.lower()


def test_relative_minutes() -> None:
    result = parse_with_rules(_request("remind me to drink water in 20 minutes"))
    assert result.task is not None
    assert result.task.due_at is not None
    delta = result.task.due_at - NOW
    assert timedelta(minutes=19) < delta < timedelta(minutes=21)


def test_recurring_weekday_builds_rrule_and_next_occurrence() -> None:
    result = parse_with_rules(_request("remind me to water the plants every Monday at 8 am"))
    assert result.task is not None
    assert result.task.repeat_rule == "FREQ=WEEKLY;BYDAY=MO"
    # Monday 8:00 Tashkent = 03:00 UTC the same day (now is 09:00 UTC, so next Monday).
    assert result.task.due_at == _local_to_utc(datetime(2026, 12, 21, 8, 0), TZ)


def test_recurring_daily() -> None:
    result = parse_with_rules(_request("remind me to stretch every day at 7 am"))
    assert result.task is not None
    assert result.task.repeat_rule == "FREQ=DAILY"
    assert result.task.due_at is not None


def test_recurring_every_morning() -> None:
    result = parse_with_rules(_request("remind me to feed the cat every morning"))
    assert result.task is not None
    assert result.task.repeat_rule == "FREQ=DAILY"
    assert result.task.due_at is not None


def test_calendar_command_creates_event_with_default_duration() -> None:
    result = parse_with_rules(_request("put dentist on my calendar Friday at 3"))
    assert result.intent == "create_event"
    assert result.event is not None
    assert result.event.title == "dentist"
    assert result.event.start == _local_to_utc(datetime(2026, 12, 18, 15, 0), TZ)
    assert result.event.end - result.event.start == timedelta(hours=1)
    assert result.event.timezone == TZ


def test_meeting_command_is_event_not_task() -> None:
    result = parse_with_rules(_request("schedule a meeting with Bob Friday at 3 pm"))
    assert result.intent == "create_event"
    assert result.event is not None
    assert "meeting with Bob" in result.event.title


def test_event_without_time_is_ambiguous() -> None:
    result = parse_with_rules(_request("put dentist on my calendar"))
    assert result.intent == "create_event"
    assert result.confidence < 0.65
    assert result.clarifying_question is not None


@pytest.mark.parametrize(
    ("text", "days"),
    [
        ("what's on my calendar today?", 1),
        ("what do I have tomorrow?", 1),
        ("what's on my schedule next week?", 7),
    ],
)
def test_agenda_ranges(text: str, days: int) -> None:
    result = parse_with_rules(_request(text))
    assert result.intent == "query_agenda"
    assert result.agenda_query is not None
    span = result.agenda_query.to_utc - result.agenda_query.from_utc
    assert span == timedelta(days=days)


def test_agenda_defaults_to_today_with_lower_confidence() -> None:
    result = parse_with_rules(_request("show me my agenda"))
    assert result.intent == "query_agenda"
    assert result.confidence < 0.92


def test_agenda_today_respects_user_timezone_boundary() -> None:
    result = parse_with_rules(_request("what's on my calendar today?"))
    assert result.agenda_query is not None
    # Midnight in Tashkent is 19:00 UTC on the previous day.
    assert result.agenda_query.from_utc == datetime(2026, 12, 13, 19, 0, tzinfo=UTC)


@pytest.mark.parametrize(
    ("text", "minutes"),
    [
        ("snooze it for 10 minutes", 10),
        ("snooze the water reminder for 1 hour", 60),
        ("snooze my alarm 15 minutes", 15),
        ("remind me again in 20 minutes", 20),
    ],
)
def test_snooze_minutes(text: str, minutes: int) -> None:
    result = parse_with_rules(_request(text))
    assert result.intent == "snooze"
    assert result.task_action is not None
    assert result.task_action.snooze_minutes == minutes


def test_snooze_keeps_target_query() -> None:
    result = parse_with_rules(_request("snooze the dentist reminder for 30 minutes"))
    assert result.task_action is not None
    assert result.task_action.target_query is not None
    assert "dentist" in result.task_action.target_query


@pytest.mark.parametrize(
    ("text", "target_fragment"),
    [
        ("mark the dentist task as done", "dentist"),
        ("complete call mom", "call mom"),
        ("check off buy milk", "buy milk"),
        ("i finished the laundry", "laundry"),
        ("done with the taxes", "taxes"),
    ],
)
def test_complete_targets(text: str, target_fragment: str) -> None:
    result = parse_with_rules(_request(text))
    assert result.intent == "complete"
    assert result.task_action is not None
    assert result.task_action.target_query is not None
    assert target_fragment in result.task_action.target_query


def test_ambiguous_numeric_date_is_low_confidence() -> None:
    result = parse_with_rules(_request("remind me to call the bank on 5/6"))
    assert result.intent == "create_task"
    assert result.confidence < 0.65
    assert result.clarifying_question is not None


@pytest.mark.parametrize(
    "text",
    ["hello", "tell me a joke", "what's the weather like?", "play some music"],
)
def test_non_actionable_input_is_unknown(text: str) -> None:
    result = parse_with_rules(_request(text))
    assert result.intent == "unknown"


def test_all_rules_results_are_sourced_from_rules() -> None:
    result = parse_with_rules(_request("remind me to call mom tomorrow at 5 pm"))
    assert result.parser_source == "rules"


def test_dst_spring_forward_uses_correct_offset() -> None:
    # 2026-03-08 is the US spring-forward date; 5 pm is EDT (UTC-4).
    ny_now = datetime(2026, 3, 7, 17, 0, tzinfo=UTC)
    result = parse_with_rules(
        _request("remind me to call mom tomorrow at 5 pm", timezone="America/New_York", now=ny_now)
    )
    assert result.task is not None
    assert result.task.due_at == datetime(2026, 3, 8, 21, 0, tzinfo=UTC)


def test_dst_recurrence_keeps_wall_clock_time() -> None:
    # Every Monday at 9 am New York: Mar 9 is EDT (13:00 UTC), Mar 2 was EST (14:00 UTC).
    ny_now = datetime(2026, 3, 2, 15, 0, tzinfo=UTC)  # Monday 10:00 EST
    result = parse_with_rules(
        _request(
            "remind me to stand up every Monday at 9 am",
            timezone="America/New_York",
            now=ny_now,
        )
    )
    assert result.task is not None
    assert result.task.due_at == datetime(2026, 3, 9, 13, 0, tzinfo=UTC)


@pytest.mark.parametrize(
    ("spoken", "expected"),
    [
        ("um can you remind me to call mom", "remind me to call mom"),
        ("remind me uh to drink water", "remind me to drink water"),
        ("Could you please remind me to pay rent", "remind me to pay rent"),
        ("hmm, buy milk tomorrow", "buy milk tomorrow"),
        ("okay so remind me to stretch", "remind me to stretch"),
        ("remind me about the umbrella", "remind me about the umbrella"),
        ("call Uma at 5", "call Uma at 5"),
        ("um", "um"),
    ],
)
def test_strip_speech_fillers(spoken: str, expected: str) -> None:
    assert strip_speech_fillers(spoken) == expected


def test_fillers_do_not_end_up_in_titles() -> None:
    result = parse_with_rules(
        InterpretRequest(
            text="um can you put my dentist appointment on friday at 3",
            timezone="Asia/Tashkent",
            now=datetime(2026, 12, 15, 7, 0, tzinfo=UTC),
        )
    )
    assert result.intent == "create_event"
    assert result.event is not None
    assert result.event.title == "dentist appointment"
