"""Adaptive day plan returned with multi-task results (a preview, never saved)."""

from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.assistant.day_plan import build_day_plan
from app.assistant.provider import FakeLLMProvider, get_llm_provider
from app.assistant.schemas import DayPlanBlock, InterpretRequest, TaskPayload
from app.assistant.service import interpret_text
from app.main import app
from app.models import Task

TZ = "Asia/Tashkent"  # UTC+5, no DST
MORNING = datetime(2026, 12, 16, 3, 0, tzinfo=UTC)  # 08:00 local
AFTERNOON = datetime(2026, 12, 16, 8, 0, tzinfo=UTC)  # 13:00 local
EVENING = datetime(2026, 12, 16, 14, 0, tzinfo=UTC)  # 19:00 local

BRAIN_DUMP = (
    "I have to read my book, i have to finish my ML project, I have to practice my "
    "french for 2 hours, i have to do my math hw and it might take an hour"
)


def _plan(text: str = BRAIN_DUMP, now: datetime = MORNING, tz: str = TZ):
    result = interpret_text(InterpretRequest(text=text, timezone=tz, now=now))
    assert result.intent == "create_tasks"
    assert result.day_plan is not None
    return result, result.day_plan


def _hm(value: datetime, tz: str = TZ) -> str:
    return value.astimezone(ZoneInfo(tz)).strftime("%a %H:%M")


def test_morning_brain_dump_puts_hard_work_first() -> None:
    _, plan = _plan()
    rows = [(_hm(b.start_at), b.title, b.estimated_minutes, b.is_duration_estimated)
            for b in plan.blocks]
    assert rows == [
        ("Wed 09:00", "finish my ML project", 60, True),
        ("Wed 10:00", "do my math hw", 60, False),
        ("Wed 11:00", "practice my french", 120, False),
        ("Wed 19:00", "read my book", 30, True),
    ]
    assert [b.phase_label for b in plan.blocks] == [
        "Peak focus", "Peak focus", "Steady work", "Wind down",
    ]
    assert [b.cognitive_load for b in plan.blocks] == ["high", "high", "medium", "low"]
    assert "I guessed how long 2 tasks take. Adjust them if needed." in plan.assumptions
    assert plan.summary_spoken.startswith("I planned 4 tasks from 9:00 AM to 7:30 PM.")
    assert plan.summary_spoken.endswith("Should I save the plan?")


def test_blocks_never_overlap_and_end_after_start() -> None:
    _, plan = _plan()
    for block in plan.blocks:
        assert block.end_at - block.start_at == timedelta(minutes=block.estimated_minutes)
    for earlier, later in zip(plan.blocks, plan.blocks[1:], strict=False):
        assert earlier.end_at <= later.start_at


def test_late_start_shifts_the_plan_and_says_so() -> None:
    _, plan = _plan(now=AFTERNOON)
    assert _hm(plan.blocks[0].start_at) == "Wed 13:30"
    assert plan.blocks[0].cognitive_load == "high"
    assert plan.blocks[0].reason == "Hardest work first, while you're still fresh."
    assert plan.assumptions[0] == "You're starting at 1:30 PM, so the hardest work goes first."


def test_evening_plans_tomorrow() -> None:
    _, plan = _plan(now=EVENING)
    assert _hm(plan.blocks[0].start_at) == "Thu 09:00"
    assert plan.assumptions[0] == "It's late, so I planned tomorrow from 9:00 AM."
    assert "tomorrow from 9:00 AM" in plan.summary_spoken


def test_task_with_a_time_is_kept_and_others_move_around_it() -> None:
    tasks = [
        TaskPayload(title="Math homework", duration_minutes=90),
        TaskPayload(title="Dentist", due_at=datetime(2026, 12, 16, 4, 30, tzinfo=UTC)),
    ]
    plan = build_day_plan(tasks, TZ, MORNING)
    by_title = {b.title: b for b in plan.blocks}
    assert by_title["Dentist"].is_time_fixed is True
    assert _hm(by_title["Dentist"].start_at) == "Wed 09:30"
    assert by_title["Dentist"].reason == "At the time you asked for."
    assert by_title["Dentist"].estimated_minutes == 60  # Health default
    # 09:00 + 90 min would overlap the 09:30-10:30 dentist, so math starts after it.
    assert _hm(by_title["Math homework"].start_at) == "Wed 10:30"
    assert "I kept the times you gave and planned around them." in plan.assumptions


def test_tasks_that_do_not_fit_move_to_the_next_morning() -> None:
    tasks = [TaskPayload(title=f"Math set {n}", duration_minutes=240) for n in range(4)]
    plan = build_day_plan(tasks, TZ, MORNING)
    assert [_hm(b.start_at) for b in plan.blocks] == [
        "Wed 09:00", "Wed 13:00", "Wed 17:00", "Thu 09:00",
    ]
    assert any("didn't fit before 9:00 PM" in text for text in plan.assumptions)


def test_dst_day_keeps_local_wall_clock_times() -> None:
    # America/New_York springs forward on 2026-03-08 at 02:00.
    now = datetime(2026, 3, 8, 12, 0, tzinfo=UTC)  # 08:00 EDT
    _, plan = _plan(now=now, tz="America/New_York")
    assert _hm(plan.blocks[0].start_at, "America/New_York") == "Sun 09:00"
    assert plan.blocks[0].start_at == datetime(2026, 3, 8, 13, 0, tzinfo=UTC)


def test_task_index_points_back_at_tasks() -> None:
    result, plan = _plan()
    assert result.tasks is not None
    for block in plan.blocks:
        assert result.tasks[block.task_index].title == block.title


def test_plain_list_keeps_untimed_tasks_but_proposes_a_plan() -> None:
    result, plan = _plan()
    assert result.organized is False
    assert result.tasks is not None
    assert all(task.due_at is None for task in result.tasks)
    assert len(plan.blocks) == len(result.tasks)


def test_llm_multi_task_answer_gets_a_plan_too() -> None:
    fake = FakeLLMProvider(
        default={
            "intent": "create_tasks",
            "confidence": 0.9,
            "items": [
                {"title": "Groceries"},
                {"title": "Algebra worksheet", "duration_minutes": 45},
            ],
        }
    )
    request = InterpretRequest(text="mmm groceries algebra stuff", timezone=TZ, now=MORNING)
    result = interpret_text(request, fake)
    assert result.parser_source == "gemini"
    assert result.day_plan is not None
    assert [b.title for b in result.day_plan.blocks] == ["Algebra worksheet", "Groceries"]


def test_single_task_has_no_plan() -> None:
    result = interpret_text(
        InterpretRequest(text="remind me to call mom at 5 pm", timezone=TZ, now=MORNING)
    )
    assert result.day_plan is None


def test_block_end_must_be_after_start() -> None:
    at = datetime(2026, 12, 16, 4, 0, tzinfo=UTC)
    with pytest.raises(ValidationError):
        DayPlanBlock(
            task_index=0, title="x", start_at=at, end_at=at, phase_label="Peak focus",
            cognitive_load="high", estimated_minutes=30, is_duration_estimated=True,
            reason="r",
        )


def test_endpoint_returns_plan_and_saves_nothing(client: TestClient, db_session) -> None:
    resp = client.post(
        "/api/v1/auth/register",
        json={
            "email": "plan@example.com",
            "password": "strong-password-123",
            "timezone": TZ,
            "birth_date": "1995-05-17",
        },
    )
    headers = {"Authorization": f"Bearer {resp.json()['tokens']['access_token']}"}
    app.dependency_overrides[get_llm_provider] = lambda: None
    try:
        resp = client.post(
            "/api/v1/assistant/interpret",
            headers=headers,
            json={"text": BRAIN_DUMP, "timezone": TZ, "now": "2026-12-16T08:00:00Z"},
        )
    finally:
        app.dependency_overrides.pop(get_llm_provider, None)
    assert resp.status_code == 200
    plan = resp.json()["day_plan"]
    assert len(plan["blocks"]) == 4
    first = plan["blocks"][0]
    assert first["start_at"] == "2026-12-16T08:30:00Z"
    assert first["end_at"] == "2026-12-16T09:30:00Z"
    assert set(first) >= {
        "title", "start_at", "end_at", "phase_label", "cognitive_load",
        "estimated_minutes", "is_duration_estimated", "reason",
    }
    assert plan["summary_spoken"]
    assert db_session.query(Task).count() == 0
