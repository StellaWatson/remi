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
    key: str
    order: int
    earliest_hour: int  # earliest local start hour in a normal day
    default_minutes: int
    load: CognitiveLoad

    # English labels, kept for callers that don't pass a language.
    @property
    def phase_label(self) -> str:
        return TEXT["en"]["phase"][self.key]

    @property
    def reason(self) -> str:
        return TEXT["en"]["reason"][self.key]


_ENERGY = {
    "deep": _Energy("deep", 0, 9, 60, "high"),
    "routine": _Energy("routine", 1, 10, 30, "medium"),
    "light": _Energy("light", 2, 13, 30, "low"),
    "active": _Energy("active", 3, 15, 60, "medium"),
    "wind_down": _Energy("wind_down", 4, 19, 30, "low"),
}

# Everything the plan says, in the user's language ({time}, {n}, {title}, {when}).
TEXT: dict[str, dict] = {
    "en": {
        "phase": {
            "deep": "Peak focus",
            "routine": "Steady work",
            "light": "Light tasks",
            "active": "Get moving",
            "wind_down": "Wind down",
        },
        "reason": {
            "deep": "Hard focus work, so it's in your morning peak.",
            "routine": "Steady practice, after the hardest work.",
            "light": "Light task for the after-lunch dip.",
            "active": "Active task for the late afternoon.",
            "wind_down": "Easy reading to wind down in the evening.",
            "late_deep": "Hardest work first, while you're still fresh.",
            "fixed": "At the time you asked for.",
        },
        "late_tomorrow": "It's late, so I planned tomorrow from {time}.",
        "late_start": "You're starting at {time}, so the hardest work goes first.",
        "guessed_one": "I guessed how long one task takes. Adjust it if needed.",
        "guessed_many": "I guessed how long {n} tasks take. Adjust them if needed.",
        "kept_times": "I kept the times you gave and planned around them.",
        "overflow": "Some tasks didn't fit before {time}, so they're on the next morning.",
        "one_task": "one task",
        "n_tasks": "{n} tasks",
        "tomorrow": "tomorrow ",
        "planned": "I planned {count} {when}from {start} to {end}.",
        "first": "First, {title}",
        "first_focus": "First, {title}, while your focus is sharpest",
        "check": "I guessed some durations, so check them.",
        "save": "Should I save the plan?",
    },
    "ru": {
        "phase": {
            "deep": "Пик концентрации",
            "routine": "Спокойная работа",
            "light": "Лёгкие дела",
            "active": "В движении",
            "wind_down": "Отдых",
        },
        "reason": {
            "deep": "Сложная работа, поэтому утром, на пике сил.",
            "routine": "Спокойная практика после самой сложной работы.",
            "light": "Лёгкое дело для спада после обеда.",
            "active": "Активное дело на вторую половину дня.",
            "wind_down": "Лёгкое чтение, чтобы расслабиться вечером.",
            "late_deep": "Сначала самое сложное, пока вы полны сил.",
            "fixed": "В то время, которое вы назвали.",
        },
        "late_tomorrow": "Уже поздно, поэтому я спланировал завтра с {time}.",
        "late_start": "Вы начинаете в {time}, поэтому сначала самое сложное.",
        "guessed_one": "Я предположил, сколько займёт одно дело. Поправьте, если нужно.",
        "guessed_many": "Я предположил, сколько займут {count}. Поправьте, если нужно.",
        "kept_times": "Я оставил названное вами время и спланировал остальное вокруг.",
        "overflow": "Некоторые дела не поместились до {time}, они перенесены на утро.",
        "one_task": "одно дело",
        "n_tasks": ("{n} дело", "{n} дела", "{n} дел"),
        "tomorrow": "на завтра ",
        "planned": "Я спланировал {count} {when}с {start} до {end}.",
        "first": "Сначала: {title}",
        "first_focus": "Сначала: {title}, пока вы лучше всего сосредоточены",
        "check": "Длительность я угадал, проверьте её.",
        "save": "Сохранить план?",
    },
    "uz": {
        "phase": {
            "deep": "Eng yuqori diqqat",
            "routine": "Bir maromdagi ish",
            "light": "Yengil ishlar",
            "active": "Harakat vaqti",
            "wind_down": "Dam olish",
        },
        "reason": {
            "deep": "Qiyin ish, shuning uchun ertalab, kuch to‘la paytda.",
            "routine": "Eng qiyin ishdan keyin bir maromdagi mashq.",
            "light": "Tushlikdan keyingi sustlik uchun yengil ish.",
            "active": "Kunning ikkinchi yarmi uchun faol ish.",
            "wind_down": "Kechqurun dam olish uchun yengil o‘qish.",
            "late_deep": "Avval eng qiyini, hali charchamagan paytingizda.",
            "fixed": "Siz aytgan vaqtda.",
        },
        "late_tomorrow": "Kech bo‘ldi, shuning uchun ertangi kunni {time} dan rejaladim.",
        "late_start": "Siz {time} da boshlayapsiz, shuning uchun avval eng qiyin ish.",
        "guessed_one": "Bitta ish qancha vaqt olishini taxmin qildim. Kerak bo‘lsa, o‘zgartiring.",
        "guessed_many": (
            "{n} ta ish qancha vaqt olishini taxmin qildim. Kerak bo‘lsa, o‘zgartiring."
        ),
        "kept_times": "Siz aytgan vaqtlarni saqladim va qolganini ular atrofida rejaladim.",
        "overflow": "Ba’zi ishlar {time} gacha sig‘madi, ular ertangi tongga o‘tdi.",
        "one_task": "bitta ish",
        "n_tasks": "{n} ta ish",
        "tomorrow": "ertaga ",
        "planned": "{when}{start} dan {end} gacha {count} rejaladim.",
        "first": "Avval: {title}",
        "first_focus": "Avval: {title}, diqqatingiz eng o‘tkir paytda",
        "check": "Davomiylikni taxmin qildim, tekshirib chiqing.",
        "save": "Rejani saqlaymi?",
    },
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


def energy_for(task: TaskPayload) -> _Energy:
    category = task.category or subject_category(task.title)
    return _ENERGY[_CATEGORY_ENERGY.get(category, "routine")]


def _round_up(value: datetime, minutes: int = 30) -> datetime:
    value = value.replace(second=0, microsecond=0)
    remainder = value.minute % minutes
    return value if remainder == 0 else value + timedelta(minutes=minutes - remainder)


def _at(day: date, hour: int, tz: ZoneInfo) -> datetime:
    return datetime(day.year, day.month, day.day, hour, 0, tzinfo=tz)


def _count(n: int, language: str) -> str:
    """'3 tasks', '3 дела', '5 дел', '3 ta ish'."""
    forms = TEXT.get(language, TEXT["en"])["n_tasks"]
    if isinstance(forms, str):
        return forms.format(n=n)
    one, few, many = forms
    if n % 10 == 1 and n % 100 != 11:
        return one.format(n=n)
    if 2 <= n % 10 <= 4 and not 12 <= n % 100 <= 14:
        return few.format(n=n)
    return many.format(n=n)


def spoken_time(value: datetime, language: str = "en") -> str:
    """'9:00 AM', '1:30 PM'; Russian and Uzbek use the 24-hour clock ('13:30')."""
    if language != "en":
        return f"{value.hour}:{value.minute:02d}"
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


def build_day_plan(
    tasks: list[TaskPayload], timezone: str, now_utc: datetime, language: str = "en"
) -> DayPlan:
    """Schedule ``tasks`` into blocks in the user's local day (pure, no I/O)."""
    text = TEXT.get(language, TEXT["en"])

    def time(value: datetime) -> str:
        return spoken_time(value, language)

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
            reason = text["reason"]["fixed"]
        else:
            start = max(cursor, cursor.replace(hour=energy.earliest_hour, minute=0))
            start = _past_fixed(start, minutes, fixed)
            if start.hour >= DAY_END_HOUR:
                overflowed = True
                start = _at(start.date() + timedelta(days=1), DAY_START_HOUR, tz)
                start = _past_fixed(start, minutes, fixed)
            cursor = start + timedelta(minutes=minutes)
            late = late_start and energy.load == "high"
            reason = text["reason"]["late_deep" if late else energy.key]
        blocks.append(
            DayPlanBlock(
                task_index=index,
                title=task.title,
                start_at=start.astimezone(UTC),
                end_at=(start + timedelta(minutes=minutes)).astimezone(UTC),
                phase_label=text["phase"][energy.key],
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
        assumptions.append(text["late_tomorrow"].format(time=time(_at(day, DAY_START_HOUR, tz))))
    elif late_start and first_flexible is not None:
        assumptions.append(
            text["late_start"].format(time=time(first_flexible.start_at.astimezone(tz)))
        )
    estimated = sum(1 for b in blocks if b.is_duration_estimated and not b.is_time_fixed)
    if estimated:
        key = "guessed_one" if estimated == 1 else "guessed_many"
        assumptions.append(text[key].format(n=estimated, count=_count(estimated, language)))
    if any(b.is_time_fixed for b in blocks):
        assumptions.append(text["kept_times"])
    if overflowed:
        assumptions.append(text["overflow"].format(time=time(_at(day, DAY_END_HOUR, tz))))

    return DayPlan(
        blocks=blocks,
        assumptions=assumptions,
        summary_spoken=_summary(blocks, tz, planning_tomorrow, estimated, language),
    )


def _summary(
    blocks: list[DayPlanBlock], tz: ZoneInfo, tomorrow: bool, estimated: int, language: str
) -> str:
    text = TEXT.get(language, TEXT["en"])
    first, last = blocks[0], max(blocks, key=lambda b: b.end_at)
    count = text["one_task"] if len(blocks) == 1 else _count(len(blocks), language)
    planned = text["planned"].format(
        count=count,
        when=text["tomorrow"] if tomorrow else "",
        start=spoken_time(first.start_at.astimezone(tz), language),
        end=spoken_time(last.end_at.astimezone(tz), language),
    )
    parts = [planned[0].upper() + planned[1:]]
    focus = first.cognitive_load == "high" and not first.is_time_fixed
    parts.append(text["first_focus" if focus else "first"].format(title=first.title[:80]) + ".")
    if estimated:
        parts.append(text["check"])
    parts.append(text["save"])
    return " ".join(parts)


def organized_tasks(tasks: list[TaskPayload], plan: DayPlan) -> list[TaskPayload]:
    """Tasks timed by ``plan`` (for clients that read ``tasks`` of an organized list)."""
    result = []
    for block in plan.blocks:
        task = tasks[block.task_index]
        if block.is_time_fixed:
            result.append(task.model_copy(update={"notes": task.notes or block.reason}))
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
