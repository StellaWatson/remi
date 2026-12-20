"""Carrots and levels, computed from the user's tasks.

A port of buildGarden/levelFor in mobile/src/progress/progress.ts (keep in step):
  +1 finish a task (not added and ticked off within 10 minutes)
  +1 finish half of the tasks due that day, +1 finish all of them (max 3 a day)
  +5 for each Monday-Sunday week with 5 days of 2+ carrots.
Days are the user's local days.
"""

from collections import defaultdict
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

from app.models import Task, TaskStatus

MAX_DAILY_CARROTS = 3
GOOD_DAY_CARROTS = 2
GOOD_DAYS_FOR_BONUS = 5
WEEKLY_BONUS = 5
QUICK_TASK = timedelta(minutes=10)

# (level, carrots needed)
LEVELS: tuple[tuple[int, int], ...] = ((1, 0), (2, 30), (3, 120), (4, 300), (5, 700))


@dataclass
class _DayFacts:
    planned: int = 0
    planned_done: int = 0
    counted_done: int = 0


def _completed_at(task: Task) -> datetime | None:
    if task.status != TaskStatus.DONE.value:
        return None
    return task.completed_at_utc or task.updated_at


def _counts_for_carrots(task: Task) -> bool:
    done = _completed_at(task)
    return done is not None and done - task.created_at >= QUICK_TASK


def _carrots_for_day(facts: _DayFacts) -> int:
    if facts.counted_done == 0:
        return 0
    carrots = 1
    if facts.planned > 0 and facts.planned_done * 2 >= facts.planned:
        carrots += 1
    if facts.planned > 0 and facts.planned_done >= facts.planned:
        carrots += 1
    return min(carrots, MAX_DAILY_CARROTS)


def total_carrots(tasks: Iterable[Task], timezone: str, now: datetime) -> int:
    """All-time carrots earned up to and including today."""
    zone = ZoneInfo(timezone)

    def local_day(moment: datetime) -> date:
        return moment.astimezone(zone).date()

    days: dict[date, _DayFacts] = defaultdict(_DayFacts)
    for task in tasks:
        if task.status == TaskStatus.CANCELLED.value:
            continue
        done = _completed_at(task)
        done_day = local_day(done) if done else None
        counts = _counts_for_carrots(task)
        if task.due_at_utc is not None:
            due_day = local_day(task.due_at_utc)
            days[due_day].planned += 1
            if done_day is not None and done_day <= due_day and counts:
                days[due_day].planned_done += 1
        if done_day is not None and counts:
            days[done_day].counted_done += 1

    today = local_day(now)
    daily = {day: _carrots_for_day(facts) for day, facts in days.items() if day <= today}

    good_days: dict[date, int] = defaultdict(int)
    for day, carrots in daily.items():
        if carrots >= GOOD_DAY_CARROTS:
            good_days[day - timedelta(days=day.weekday())] += 1
    bonus = sum(WEEKLY_BONUS for count in good_days.values() if count >= GOOD_DAYS_FOR_BONUS)
    return sum(daily.values()) + bonus


def level_for(carrots: int) -> int:
    """Highest level whose carrot threshold is reached."""
    return max(level for level, needed in LEVELS if carrots >= needed)
