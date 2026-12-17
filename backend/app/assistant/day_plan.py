"""Adaptive day plan for several tasks from one utterance.

A proposal only: the plan is returned to the app for review and nothing is
saved until the user confirms it there.

Ordering follows common productivity guidance: hard, focused work (math,
projects) at the start while energy is highest, steady practice (languages)
next, light admin in the after-lunch dip, physical errands in the late
afternoon and easy reading in the evening. Tasks the user gave a time keep it,
and the other blocks are placed around them.
"""

from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from zoneinfo import ZoneInfo

from app.assistant.categories import subject_category
from app.assistant.schemas import CognitiveLoad, DayPlan, DayPlanBlock, TaskPayload


@dataclass(frozen=True)
class _Energy:
    order: int
    earliest_hour: int  # earliest local start hour in a normal day
    default_minutes: int
    phase_label: str
    load: CognitiveLoad
    reason: str


_ENERGY = {
    "deep": _Energy(
        0, 9, 60, "Peak focus", "high", "Hard focus work, so it's in your morning peak."
    ),
    "routine": _Energy(
        1, 10, 30, "Steady work", "medium", "Steady practice, after the hardest work."
    ),
    "light": _Energy(
        2, 13, 30, "Light tasks", "low", "Light task for the after-lunch dip."
    ),
    "active": _Energy(
        3, 15, 60, "Get moving", "medium", "Active task for the late afternoon."
    ),
    "wind_down": _Energy(
        4, 19, 30, "Wind down", "low", "Easy reading to wind down in the evening."
    ),
}
_CATEGORY_ENERGY = {
    "Math": "deep",
    "Projects": "deep",
    "Study": "deep",
    "Languages": "routine",
    "Other": "routine",
    "Email & admin": "light",
    "Health": "active",
    "Errands": "active",
    "Home": "active",
    "Reading": "wind_down",
}
DAY_START_HOUR = 9
DAY_END_HOUR = 21
# From this hour on, the plan is for tomorrow.
PLAN_TOMORROW_FROM_HOUR = DAY_END_HOUR - 3
LATE_START_HOUR = 12
LATE_DEEP_REASON = "Hardest work first, while you're still fresh."
FIXED_REASON = "At the time you asked for."


def energy_for(task: TaskPayload) -> _Energy:
    category = task.category or subject_category(task.title)
    return _ENERGY[_CATEGORY_ENERGY.get(category, "routine")]


def _round_up(value: datetime, minutes: int = 30) -> datetime:
    value = value.replace(second=0, microsecond=0)
    remainder = value.minute % minutes
    return value if remainder == 0 else value + timedelta(minutes=minutes - remainder)


def _at(day: date, hour: int, tz: ZoneInfo) -> datetime:
    return datetime(day.year, day.month, day.day, hour, 0, tzinfo=tz)


def spoken_time(value: datetime) -> str:
    """'9:00 AM', '1:30 PM'."""
    hour = value.hour % 12 or 12
    return f"{hour}:{value.minute:02d} {'AM' if value.hour < 12 else 'PM'}"


def _past_fixed(start: datetime, minutes: int, fixed: list[tuple[datetime, datetime]]) -> datetime:
    """Moves ``start`` past every user-timed block it would overlap."""
    moved = True
    while moved:
        moved = False
        for fixed_start, fixed_end in fixed:
            if fixed_start < start + timedelta(minutes=minutes) and fixed_end > start:
                start = fixed_end
                moved = True
    return start


def build_day_plan(tasks: list[TaskPayload], timezone: str, now_utc: datetime) -> DayPlan:
    """Schedule ``tasks`` into blocks in the user's local day (pure, no I/O)."""
    tz = ZoneInfo(timezone)
    local_now = now_utc.astimezone(tz)
    day = local_now.date()
    planning_tomorrow = local_now.hour >= PLAN_TOMORROW_FROM_HOUR
    if planning_tomorrow:
        day = day + timedelta(days=1)
    cursor = max(_at(day, DAY_START_HOUR, tz), _round_up(local_now + timedelta(minutes=5)))
    late_start = not planning_tomorrow and cursor.hour >= LATE_START_HOUR

    fixed: list[tuple[datetime, datetime]] = []
    for task in tasks:
        if task.due_at is not None:
            minutes = task.duration_minutes or energy_for(task).default_minutes
            start = task.due_at.astimezone(tz)
            fixed.append((start, start + timedelta(minutes=minutes)))

    order = sorted(range(len(tasks)), key=lambda i: (energy_for(tasks[i]).order, i))
    blocks: list[DayPlanBlock] = []
    overflowed = False
    for index in order:
        task = tasks[index]
        energy = energy_for(task)
        minutes = task.duration_minutes or energy.default_minutes
        if task.due_at is not None:
            start = task.due_at.astimezone(tz)
            reason = FIXED_REASON
        else:
            start = max(cursor, cursor.replace(hour=energy.earliest_hour, minute=0))
            start = _past_fixed(start, minutes, fixed)
            if start.hour >= DAY_END_HOUR:
                overflowed = True
                start = _at(start.date() + timedelta(days=1), DAY_START_HOUR, tz)
                start = _past_fixed(start, minutes, fixed)
            cursor = start + timedelta(minutes=minutes)
            reason = LATE_DEEP_REASON if late_start and energy.load == "high" else energy.reason
        blocks.append(
            DayPlanBlock(
                task_index=index,
                title=task.title,
                start_at=start.astimezone(UTC),
                end_at=(start + timedelta(minutes=minutes)).astimezone(UTC),
                phase_label=energy.phase_label,
                cognitive_load=energy.load,
                estimated_minutes=minutes,
                is_duration_estimated=task.duration_minutes is None,
                is_time_fixed=task.due_at is not None,
                reason=reason,
                category=task.category or subject_category(task.title),
                repeat_rule=task.repeat_rule,
            )
        )
    blocks.sort(key=lambda block: (block.start_at, block.task_index))

    assumptions: list[str] = []
    first_flexible = next((b for b in blocks if not b.is_time_fixed), None)
    if planning_tomorrow:
        assumptions.append(
            f"It's late, so I planned tomorrow from {spoken_time(_at(day, DAY_START_HOUR, tz))}."
        )
    elif late_start and first_flexible is not None:
        assumptions.append(
            f"You're starting at {spoken_time(first_flexible.start_at.astimezone(tz))}, "
            "so the hardest work goes first."
        )
    estimated = sum(1 for b in blocks if b.is_duration_estimated and not b.is_time_fixed)
    if estimated:
        if estimated == 1:
            assumptions.append("I guessed how long one task takes. Adjust it if needed.")
        else:
            assumptions.append(f"I guessed how long {estimated} tasks take. Adjust them if needed.")
    if any(b.is_time_fixed for b in blocks):
        assumptions.append("I kept the times you gave and planned around them.")
    if overflowed:
        assumptions.append(
            f"Some tasks didn't fit before {spoken_time(_at(day, DAY_END_HOUR, tz))}, "
            "so they're on the next morning."
        )

    return DayPlan(
        blocks=blocks,
        assumptions=assumptions,
        summary_spoken=_summary(blocks, tz, planning_tomorrow, estimated),
    )


def _summary(blocks: list[DayPlanBlock], tz: ZoneInfo, tomorrow: bool, estimated: int) -> str:
    first, last = blocks[0], max(blocks, key=lambda b: b.end_at)
    when = "tomorrow " if tomorrow else ""
    start = spoken_time(first.start_at.astimezone(tz))
    end = spoken_time(last.end_at.astimezone(tz))
    count = "one task" if len(blocks) == 1 else f"{len(blocks)} tasks"
    parts = [f"I planned {count} {when}from {start} to {end}."]
    title = first.title[:80]
    lead = f"First, {title}"
    if first.cognitive_load == "high" and not first.is_time_fixed:
        lead += ", while your focus is sharpest"
    parts.append(lead + ".")
    if estimated:
        parts.append("I guessed some durations, so check them.")
    parts.append("Should I save the plan?")
    return " ".join(parts)


def organized_tasks(tasks: list[TaskPayload], plan: DayPlan) -> list[TaskPayload]:
    """Tasks timed by ``plan`` (for clients that read ``tasks`` of an organized list)."""
    result = []
    for block in plan.blocks:
        task = tasks[block.task_index]
        if block.is_time_fixed:
            result.append(task.model_copy(update={"notes": task.notes or energy_for(task).reason}))
            continue
        result.append(
            task.model_copy(
                update={
                    "due_at": block.start_at,
                    "duration_minutes": block.estimated_minutes,
                    "notes": task.notes or block.reason,
                }
            )
        )
    return result
