"""Deterministic rules-based parser for spoken reminders and calendar commands.

This layer handles the common cases without any network call. It returns a
validated ``InterpretResponse`` plus a confidence score; low-confidence results
may be escalated to the LLM provider by ``app.assistant.service``.
"""

import re
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from dateparser.search import search_dates
from dateutil.relativedelta import relativedelta

from app.assistant.schemas import (
    MAX_TASKS_PER_UTTERANCE,
    AgendaPayload,
    EventPayload,
    InterpretRequest,
    InterpretResponse,
    TaskActionPayload,
    TaskPayload,
)

DEFAULT_EVENT_DURATION = timedelta(hours=1)
DEFAULT_RECURRING_HOUR = 9

# Confidence assigned to deterministic parses; must stay above the LLM fallback
# threshold in app.assistant.service for unambiguous commands.
CLEAR_CONFIDENCE = 0.9
VAGUE_CONFIDENCE = 0.55
AGENDA_CONFIDENCE = 0.92
AGENDA_DEFAULT_CONFIDENCE = 0.8
UNKNOWN_CONFIDENCE = 0.2
MULTI_CONFIDENCE = 0.85
NO_TITLE_QUESTION = "What should I remind you about?"

_WEEKDAYS = {
    "monday": 0,
    "tuesday": 1,
    "wednesday": 2,
    "thursday": 3,
    "friday": 4,
    "saturday": 5,
    "sunday": 6,
}
_WEEKDAY_NAMES = "|".join(_WEEKDAYS)

_AGENDA_PATTERNS = (
    re.compile(
        r"\bwhat(?:'s| is| do i have| have i got| does my (?:day|schedule))\b"
        r".*\b(?:calendar|agenda|schedule|day|week|weekend|month|today|tomorrow|tonight)\b",
        re.I,
    ),
    re.compile(
        r"\b(?:read|tell me|show me|list|walk me through)\b"
        r".*\b(?:my\s+)?(?:day|agenda|calendar|schedule)\b",
        re.I,
    ),
    re.compile(r"\b(?:agenda|schedule)\s+(?:for|this|next|today|tomorrow)\b", re.I),
    re.compile(
        r"\banything\s+(?:on|for|next|this)\s+"
        r"(?:today|tomorrow|tonight|week|weekend|month)\b",
        re.I,
    ),
    re.compile(
        r"\banything\b.*\b(?:today|tomorrow|tonight|this\s+week|next\s+week|"
        r"weekend|calendar|agenda|schedule)\b",
        re.I,
    ),
    re.compile(r"\bwhat does my (?:day|schedule) look like\b", re.I),
    re.compile(r"\bhow does my (?:day|schedule) look\b", re.I),
)

_SNOOZE_PATTERNS = (
    re.compile(
        r"\bsnooze\b(?P<target>.*?)\s+(?:for|by)\s+(?P<n>\d+)\s*"
        r"(?P<unit>seconds?|secs?|minutes?|mins?|hours?|hrs?)\b",
        re.I,
    ),
    re.compile(
        r"\bsnooze\b(?P<target>.*?)\s+(?P<n>\d+)\s*"
        r"(?P<unit>minutes?|mins?|hours?|hrs?)\b",
        re.I,
    ),
    re.compile(
        r"\bsnooze\b(?:(?!\bsnooze\b).)*?(?P<n>\d+)\s*"
        r"(?P<unit>seconds?|secs?|minutes?|mins?|hours?|hrs?)\b",
        re.I,
    ),
    re.compile(
        r"\bremind me again\s+(?:in|after)\s+(?P<n>\d+)\s*"
        r"(?P<unit>seconds?|secs?|minutes?|mins?|hours?|hrs?)\b",
        re.I,
    ),
)

_COMPLETE_PATTERNS = (
    re.compile(
        r"^(?:please\s+)?(?:mark|set)\s+(?P<target>.+?)\s+"
        r"(?:as\s+)?(?:done|complete|completed|finished)\b",
        re.I,
    ),
    re.compile(r"^(?:please\s+)?(?:complete|finish|check off)\s+(?P<target>.+)$", re.I),
    re.compile(r"^(?:i\s+)?(?:finished|completed|did)\s+(?P<target>.+)$", re.I),
    re.compile(r"^(?:done|finished)\s+with\s+(?P<target>.+)$", re.I),
)

_CALENDAR_MARKER = re.compile(
    r"\b(?:google\s+calendar|gcal|calendar\s+event|my\s+calendar|the\s+calendar)\b",
    re.I,
)
_EVENT_VERB = re.compile(r"\b(?:add|put|create|schedule|make|book|set\s+up)\b", re.I)
_EVENT_NOUN = re.compile(
    r"\b(?:event|meeting|appointment|conference|standup|stand-up|interview|"
    r"lunch|dinner|brunch|coffee\s+chat|call\s+with)\b",
    re.I,
)
_TASK_MARKER = re.compile(
    r"\b(?:remind(?:er)?|task|to-?do|remember|don'?t\s+forget|note\s+that|"
    r"jot\s+down|reminder)\b",
    re.I,
)
# A date alone is not enough to claim a task: the utterance must also open with
# an imperative verb ("call mom tomorrow at 5"). This keeps chit-chat out.
_IMPERATIVE_START = re.compile(
    r"^(?:call|buy|email|send|finish|pay|book|schedule|pick|take|make|do|clean|"
    r"water|feed|review|submit|pack|renew|check|return|order|fix|write|read|print|"
    r"update|prepare|plan|ask|tell|text|move|drop|refill|study|practice|exercise|"
    r"walk|run|get|grab|visit|file|post|ship|sign|go|shop|learn|cook|wash|attend)\b",
    re.I,
)

_EVERY_WEEKDAY = re.compile(
    rf"\bevery\s+(?P<day>{_WEEKDAY_NAMES})\b"
    r"(?:\s+at\s+(?P<time>\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)?))?",
    re.I,
)
_EVERY_DAY = re.compile(
    r"\b(?:every\s+day|every\s+single\s+day|daily)\b"
    r"(?:\s+at\s+(?P<time>\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)?))?",
    re.I,
)
_EVERY_WEEK = re.compile(r"\b(?:every\s+week|weekly)\b", re.I)
_EVERY_MONTH = re.compile(r"\b(?:every\s+month|monthly)\b", re.I)
_EVERY_WEEKDAY_PLURAL = re.compile(
    r"\b(?:every\s+)?weekdays?\b"
    r"(?:\s+at\s+(?P<time>\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)?))?",
    re.I,
)
_EVERY_DAYPART = re.compile(
    r"\bevery\s+(?P<part>morning|afternoon|evening|night)\b", re.I
)

# Date/time expressions removed from the task title after parsing.
# Order matters: multi-token recurrence phrases must go before bare weekday words.
_DATE_SPAN_PATTERNS = (
    re.compile(
        r"\b(?:in|after)\s+\d+\s+(?:seconds?|secs?|minutes?|mins?|hours?|hrs?|"
        r"days?|weeks?|months?|years?)\b",
        re.I,
    ),
    re.compile(r"\b(?:in|after)\s+an?\s+(?:second|minute|hour|day|week|month)\b", re.I),
    re.compile(
        r"\bfor\s+\d+\s+(?:seconds?|secs?|minutes?|mins?|hours?|hrs?)\b",
        re.I,
    ),
    re.compile(
        rf"\bevery\s+(?:{_WEEKDAY_NAMES}|day|week|month|weekday|weekend)\b"
        r"(?:\s+at\s+\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)?)?",
        re.I,
    ),
    re.compile(r"\bevery\s+(?:morning|afternoon|evening|night)\b", re.I),
    re.compile(
        r"\b(?:daily|weekly|monthly)\b"
        r"(?:\s+at\s+\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)?)?",
        re.I,
    ),
    re.compile(
        r"\b(?:weekdays?)\b"
        r"(?:\s+at\s+\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)?)?",
        re.I,
    ),
    re.compile(r"\bat\s+\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)?\b", re.I),
    re.compile(r"\b\d{1,2}:\d{2}\s*(?:a\.?m\.?|p\.?m\.?)?\b", re.I),
    re.compile(r"\b\d{1,2}\s*(?:a\.?m\.?|p\.?m\.?)\b", re.I),
    re.compile(r"\b(?:high\s+noon|noon|midnight|midday)\b", re.I),
    re.compile(r"\b(?:today|tomorrow|tonight|yesterday|day\s+after\s+tomorrow)\b", re.I),
    re.compile(
        r"\b(?:this|next|coming|upcoming|last)\s+"
        rf"(?:{_WEEKDAY_NAMES}|week|month|weekend|year)\b",
        re.I,
    ),
    re.compile(
        rf"\b(?:on\s+)?(?:{_WEEKDAY_NAMES})(?:\s+(?:morning|afternoon|evening|night))?\b",
        re.I,
    ),
    re.compile(r"\b(?:this\s+)?(?:morning|afternoon|evening)\b", re.I),
    re.compile(
        r"\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*"
        r"\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s+\d{4})?\b",
        re.I,
    ),
    re.compile(r"\b\d{4}-\d{2}-\d{2}\b"),
    re.compile(r"\b\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?\b"),
    re.compile(r"\b(?:on\s+)?the\s+\d{1,2}(?:st|nd|rd|th)\b", re.I),
    re.compile(r"\b(?:by\s+|before\s+)?(?:the\s+)?end\s+of\s+(?:day|week|month)\b", re.I),
    re.compile(r"\bonce\s+(?:a|per)\s+(?:day|week|month)\b", re.I),
    re.compile(r"\b(?:sometime|some\s+time|soon|later|asap)\b", re.I),
)

_COMMAND_PREFIX_PATTERNS = (
    re.compile(r"^(?:hey|okay|ok|hi)\s+remi\b[,:]?\s*", re.I),
    re.compile(r"^remi\b[,:]?\s*", re.I),
    re.compile(
        r"^(?:please\s+)?(?:can|could|would)\s+you\s+(?:please\s+)?"
        r"(?:remind\s+me\s+to\s+|remind\s+me\s+|set\s+a\s+reminder\s+to\s+|"
        r"add\s+a\s+task\s+to\s+|create\s+a\s+task\s+to\s+)?",
        re.I,
    ),
    re.compile(
        r"^(?:please\s+)?(?:remind\s+me|remind\s+us)\b\s*(?:(?:to|that|about)\b)?\s*",
        re.I,
    ),
    re.compile(
        r"^(?:please\s+)?(?:remember|don'?t\s+forget|dont\s+forget)\b\s*(?:(?:to|that)\b)?\s*",
        re.I,
    ),
    re.compile(
        r"^(?:please\s+)?(?:add|create|make|set|schedule|put|book)\s+"
        r"(?:(?:a|an|the|my)\s+)?(?:new\s+)?"
        r"(?:task|reminder|to-?do)\b\s*(?:(?:to|for|about)\b)?\s*",
        re.I,
    ),
    re.compile(
        r"^(?:please\s+)?(?:add|create|make|set|schedule|put|book)\s+"
        r"(?:(?:a|an|the|my)\s+)?(?:new\s+)?"
        r"(?:event|appointment)\b\s*(?:(?:to|for|about|with)\b)?\s*",
        re.I,
    ),
    re.compile(
        r"^(?:please\s+)?(?:add|create|make|set|schedule|put|book)\s+"
        r"(?:(?:a|an|the|my)\s+)?(?:new\s+)?",
        re.I,
    ),
    re.compile(r"^(?:please\s+)?(?:i\s+)?(?:need|have)\s+to\s+", re.I),
    re.compile(
        r"^i\s+(?:also\s+)?(?:have|ave|need|must|should|gotta|want|'?ve\s+got|got)\s+"
        r"(?:got\s+)?(?:to\s+)?",
        re.I,
    ),
    re.compile(r"^i'?ve\s+got\s+(?:to\s+)?", re.I),
    re.compile(r"^do\s+(?=\w+ing\b)", re.I),
    re.compile(r"^(?:please\s+)?(?:note|jot\s+down|log)\s+(?:that\s+)?", re.I),
    re.compile(r"^(?:to-?do|task)\s*[:\-]\s*", re.I),
    re.compile(r"^[:\-,;]\s*"),
)

_CALENDAR_PHRASE_PATTERNS = (
    re.compile(
        r"\s+(?:on|in|to|onto|into)\s+(?:my|the|our|google)\s+calendar\b",
        re.I,
    ),
    re.compile(r"\b(?:on|in|to|onto|into)\s+(?:my|the|our)\s+calendar\b", re.I),
    re.compile(r"\b(?:google\s+calendar|gcal|calendar\s+event)\b", re.I),
    re.compile(r"\bas\s+(?:a|an)\s+(?:calendar\s+)?event\b", re.I),
    re.compile(r"^(?:an?\s+)?(?:event|meeting|appointment)\s+(?:about|for|to)\s+", re.I),
)

# Phrases whose exact calendar date is ambiguous must surface low confidence.
_AMBIGUOUS_DATE = re.compile(r"\b\d{1,2}/\d{1,2}(?:/\d{2,4})?\b")
_VAGUE_TIME = re.compile(
    r"\b(?:sometime|some\s+time|soon|later|asap|when\s+i\s+can|"
    r"next\s+(?:week|month))\b",
    re.I,
)

_RELATIVE_OFFSET = re.compile(
    r"\b(?:in|after)\s+(?P<n>\d+|an?)\s+"
    r"(?P<unit>seconds?|secs?|minutes?|mins?|hours?|hrs?|days?|weeks?|months?|years?)\b",
    re.I,
)
_DAYPART_WITH_DAY = re.compile(
    r"\b(?:(?P<day>today|tomorrow)\s+|this\s+)"
    r"(?P<part>morning|afternoon|evening|night)\b",
    re.I,
)
_TONIGHT = re.compile(r"\btonight\b", re.I)
_NOON = re.compile(r"\b(?P<when>high\s+noon|noon|midday|midnight)\b", re.I)
_WEEKEND = re.compile(r"\b(?P<which>this|next|coming)?\s*weekend\b", re.I)
_END_OF = re.compile(r"\bend\s+of\s+(?:the\s+)?(?P<unit>day|week|month)\b", re.I)
_ORDINAL_DAY = re.compile(r"\b(?:on\s+)?the\s+(?P<day>\d{1,2})(?:st|nd|rd|th)\b", re.I)
_CLOCK_AT = re.compile(
    r"\bat\s+(?P<h>\d{1,2})(?::(?P<m>\d{2}))?\s*(?P<mer>a\.?m\.?|p\.?m\.?)?\b", re.I
)
_CLOCK_COLON = re.compile(
    r"\b(?P<h>\d{1,2}):(?P<m>\d{2})\s*(?P<mer>a\.?m\.?|p\.?m\.?)?\b", re.I
)
_CLOCK_MERIDIEM = re.compile(r"\b(?P<h>\d{1,2})\s*(?P<mer>a\.?m\.?|p\.?m\.?)\b", re.I)


@dataclass
class _DateResult:
    value_utc: datetime | None
    matched_text: str | None
    ambiguous: bool = False


def _strip_patterns(text: str, patterns: tuple[re.Pattern[str], ...]) -> str:
    cleaned = text
    for pattern in patterns:
        cleaned = pattern.sub(" ", cleaned)
    return cleaned


def _clean_title(title: str) -> str:
    """Remove dangling connectors/date leftovers and collapse whitespace."""
    cleaned = re.sub(r"\s{2,}", " ", title)
    connectors = r"\b(?:to|for|about|on|at|by|in|and|with|before|after|sometime|some\s+time)\b"
    cleaned = re.sub(rf"^(?:[\s,;:.!?\-]|{connectors})+", "", cleaned, flags=re.I)
    cleaned = re.sub(rf"(?:[\s,;:\-]|{connectors})+$", "", cleaned, flags=re.I)
    cleaned = re.sub(r"^(?:the|a|an)\s+", "", cleaned, flags=re.I)
    return cleaned.strip(" .,;:!?-\u2013\u2014")


def _strip_command_prefixes(text: str) -> str:
    """Remove leading wake word and command phrases iteratively."""
    working = text.strip()
    changed = True
    while changed:
        changed = False
        for pattern in _COMMAND_PREFIX_PATTERNS:
            new_working, count = pattern.subn("", working, count=1)
            if count:
                working = new_working.strip()
                changed = True
    return working


def _extract_title(original: str) -> str:
    """Derive a human title from the utterance by removing commands and dates."""
    working = _strip_command_prefixes(original)
    working = _strip_patterns(working, _CALENDAR_PHRASE_PATTERNS)
    working = _strip_command_prefixes(working)
    working = _strip_patterns(working, _DATE_SPAN_PATTERNS)
    working = _TRAILING_TODO.sub("", working)
    title = _clean_title(working)
    if not title:
        fallback = _strip_patterns(original, _DATE_SPAN_PATTERNS)
        title = _clean_title(_strip_command_prefixes(fallback))
    return title if _is_meaningful_title(title) else ""


# "math homework to do", "Emerald project to finish" -> drop the filler verb.
_TRAILING_TODO = re.compile(
    r"\s+(?:that\s+i\s+(?:have|need)\s+)?to\s+(?:do|finish|complete|work\s+on|get\s+done)"
    r"(?:\s+(?:today|tomorrow|tonight))?\s*[.!?]*$",
    re.I,
)


# Words that say "a reminder" without saying what it is about.
_PLACEHOLDER_TITLES = {
    "reminder", "a reminder", "task", "a task", "todo", "to-do", "to do",
    "something", "it", "this", "that", "me", "one", "new",
}


def _is_meaningful_title(title: str) -> bool:
    """False for "", "6", "reminder" and other titles that name nothing."""
    if not re.search(r"[^\W\d_]{2,}", title):
        return False
    return title.strip().lower() not in _PLACEHOLDER_TITLES


def _local_now(now_utc: datetime, timezone: str) -> datetime:
    return now_utc.astimezone(ZoneInfo(timezone))


def _parse_wall_time(
    raw: str | None, default_hour: int, infer_pm: bool = True
) -> tuple[int, int]:
    """Parse "8", "8 pm", "15:30" into a 24-hour (hour, minute) pair."""
    if not raw:
        return default_hour, 0
    match = re.search(r"(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?", raw, re.I)
    if match is None:
        return default_hour, 0
    hour = int(match.group(1))
    minute = int(match.group(2) or 0)
    meridiem = (match.group(3) or "").lower().replace(".", "")
    if meridiem == "pm" and hour < 12:
        hour += 12
    elif meridiem == "am" and hour == 12:
        hour = 0
    elif infer_pm and not meridiem and hour < 8:
        # Spoken appointments ("dentist at 3") are daytime by default.
        hour += 12
    hour = min(max(hour, 0), 23)
    minute = min(max(minute, 0), 59)
    return hour, minute


def _next_weekly(
    local_now: datetime, weekday: int, hour: int, minute: int
) -> datetime:
    """Return the next occurrence of a local wall-clock weekday/time in UTC."""
    days_ahead = (weekday - local_now.weekday()) % 7
    candidate = local_now.replace(hour=hour, minute=minute, second=0, microsecond=0) + timedelta(
        days=days_ahead
    )
    if candidate <= local_now:
        candidate += timedelta(days=7)
    return candidate.astimezone(UTC)


def _next_weekday(local_now: datetime, hour: int, minute: int) -> datetime:
    """Return the next Monday-Friday occurrence of a local wall-clock time in UTC."""
    candidate = local_now.replace(hour=hour, minute=minute, second=0, microsecond=0)
    for _ in range(8):
        if candidate.weekday() < 5 and candidate > local_now:
            return candidate.astimezone(UTC)
        candidate += timedelta(days=1)
    return candidate.astimezone(UTC)


def _next_daily(local_now: datetime, hour: int, minute: int) -> datetime:
    """Return the next daily occurrence of a local wall-clock time in UTC."""
    candidate = local_now.replace(hour=hour, minute=minute, second=0, microsecond=0)
    if candidate <= local_now:
        candidate += timedelta(days=1)
    return candidate.astimezone(UTC)


def _extract_recurrence(
    text: str, timezone: str, now_utc: datetime
) -> tuple[str | None, datetime | None]:
    """Detect a recurrence phrase and compute its next occurrence."""
    local_now = _local_now(now_utc, timezone)

    weekday_match = _EVERY_WEEKDAY.search(text)
    if weekday_match is not None:
        weekday = _WEEKDAYS[weekday_match.group("day").lower()]
        hour, minute = _parse_wall_time(
            weekday_match.group("time"), DEFAULT_RECURRING_HOUR, infer_pm=False
        )
        by_day = list(_WEEKDAYS)[weekday].upper()[:2]
        return f"FREQ=WEEKLY;BYDAY={by_day}", _next_weekly(local_now, weekday, hour, minute)

    daypart_match = _EVERY_DAYPART.search(text)
    if daypart_match is not None:
        part_hours = {"morning": 8, "afternoon": 14, "evening": 18, "night": 21}
        hour = part_hours[daypart_match.group("part").lower()]
        return "FREQ=DAILY", _next_daily(local_now, hour, 0)

    if _EVERY_WEEKDAY_PLURAL.search(text) is not None:
        plural_match = _EVERY_WEEKDAY_PLURAL.search(text)
        assert plural_match is not None
        hour, minute = _parse_wall_time(
            plural_match.group("time"), DEFAULT_RECURRING_HOUR, infer_pm=False
        )
        return "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR", _next_weekday(local_now, hour, minute)

    day_match = _EVERY_DAY.search(text)
    if day_match is not None:
        hour, minute = _parse_wall_time(
            day_match.group("time"), DEFAULT_RECURRING_HOUR, infer_pm=False
        )
        return "FREQ=DAILY", _next_daily(local_now, hour, minute)

    if _EVERY_WEEK.search(text) is not None:
        return "FREQ=WEEKLY", None

    if _EVERY_MONTH.search(text) is not None:
        return "FREQ=MONTHLY", None

    return None, None


def _parse_datetime(
    text: str, timezone: str, now_utc: datetime
) -> _DateResult:
    """Parse a datetime from an utterance.

    Clock times are extracted separately and recombined with a date because
    dateparser misreads bare times like "Friday at 3" or "next Tuesday at 11".
    """
    tz = ZoneInfo(timezone)
    local_now = now_utc.astimezone(tz)
    ambiguous = _AMBIGUOUS_DATE.search(text) is not None

    relative = _RELATIVE_OFFSET.search(text)
    if relative is not None:
        raw_amount = relative.group("n").lower()
        amount = 1 if raw_amount in {"a", "an"} else int(raw_amount)
        unit = relative.group("unit").lower()
        if unit.startswith(("second", "sec")):
            delta: relativedelta | timedelta = timedelta(seconds=amount)
        elif unit.startswith(("minute", "min")):
            delta = timedelta(minutes=amount)
        elif unit.startswith(("hour", "hr")):
            delta = timedelta(hours=amount)
        elif unit.startswith("day"):
            delta = timedelta(days=amount)
        elif unit.startswith("week"):
            delta = timedelta(weeks=amount)
        elif unit.startswith("month"):
            delta = relativedelta(months=amount)
        else:
            delta = relativedelta(years=amount)
        return _DateResult((now_utc + delta).astimezone(UTC), relative.group(0), ambiguous)

    if _TONIGHT.search(text) is not None:
        candidate = local_now.replace(hour=20, minute=0, second=0, microsecond=0)
        if candidate <= local_now:
            candidate = local_now + timedelta(hours=1)
        return _DateResult(candidate.astimezone(UTC), "tonight", ambiguous)

    daypart = _DAYPART_WITH_DAY.search(text)
    if daypart is not None:
        offset = 1 if (daypart.group("day") or "").lower() == "tomorrow" else 0
        part_hours = {"morning": 9, "afternoon": 14, "evening": 18, "night": 21}
        target_day = (local_now + timedelta(days=offset)).date()
        candidate = datetime(
            target_day.year,
            target_day.month,
            target_day.day,
            part_hours[daypart.group("part").lower()],
            0,
            tzinfo=tz,
        )
        if candidate <= local_now:
            candidate += timedelta(days=1)
        return _DateResult(candidate.astimezone(UTC), daypart.group(0), ambiguous)

    end_of = _END_OF.search(text)
    if end_of is not None:
        unit = end_of.group("unit").lower()
        if unit == "week":
            days_ahead = (4 - local_now.weekday()) % 7
            target_day = (local_now + timedelta(days=days_ahead)).date()
        elif unit == "month":
            next_month = local_now.replace(day=28) + timedelta(days=4)
            target_day = (next_month - timedelta(days=next_month.day)).date()
        else:
            target_day = local_now.date()
        candidate = datetime(
            target_day.year, target_day.month, target_day.day, 18, 0, tzinfo=tz
        )
        if candidate <= local_now:
            candidate += timedelta(days=1)
        return _DateResult(candidate.astimezone(UTC), end_of.group(0), ambiguous)

    ordinal = _ORDINAL_DAY.search(text)
    if ordinal is not None and 1 <= int(ordinal.group("day")) <= 31:
        day_number = int(ordinal.group("day"))
        year, month = local_now.year, local_now.month
        for _ in range(14):
            try:
                candidate = datetime(year, month, day_number, 9, 0, tzinfo=tz)
            except ValueError:
                candidate = None
            if candidate is not None and candidate > local_now:
                return _DateResult(candidate.astimezone(UTC), ordinal.group(0), ambiguous)
            month += 1
            if month > 12:
                month = 1
                year += 1

    weekend = _WEEKEND.search(text)
    if weekend is not None:
        which = (weekend.group("which") or "").lower()
        days_ahead = (5 - local_now.weekday()) % 7
        if which == "next":
            days_ahead += 7
        candidate = local_now.replace(hour=10, minute=0, second=0, microsecond=0) + timedelta(
            days=days_ahead
        )
        if candidate <= local_now:
            candidate += timedelta(days=7)
        return _DateResult(candidate.astimezone(UTC), weekend.group(0), ambiguous)

    noon = _NOON.search(text)
    if noon is not None:
        is_midnight = "midnight" in noon.group("when").lower()
        hour = 0 if is_midnight else 12
        date_text = text[: noon.start()] + " " + text[noon.end() :]
        date_local = _search_date_local(date_text, timezone, local_now)
        if date_local is None:
            candidate = local_now.replace(hour=hour, minute=0, second=0, microsecond=0)
        else:
            candidate = date_local.replace(hour=hour, minute=0, second=0, microsecond=0)
        if candidate <= local_now:
            candidate += timedelta(days=1)
        return _DateResult(candidate.astimezone(UTC), noon.group(0), ambiguous)

    clock_match = None
    for pattern in (_CLOCK_AT, _CLOCK_COLON, _CLOCK_MERIDIEM):
        clock_match = pattern.search(text)
        if clock_match is not None:
            break

    if clock_match is not None:
        hour, minute = _parse_wall_time(clock_match.group(0), DEFAULT_RECURRING_HOUR)
        date_text = text[: clock_match.start()] + " " + text[clock_match.end() :]
        date_local = _search_date_local(date_text, timezone, local_now)
        if date_local is None:
            candidate = local_now.replace(hour=hour, minute=minute, second=0, microsecond=0)
            if candidate <= local_now:
                candidate += timedelta(days=1)
        else:
            candidate = date_local.replace(hour=hour, minute=minute, second=0, microsecond=0)
        return _DateResult(candidate.astimezone(UTC), clock_match.group(0), ambiguous)

    date_local = _search_date_local(text, timezone, local_now)
    if date_local is None:
        return _DateResult(None, None, ambiguous)
    if date_local.hour == 0 and date_local.minute == 0:
        # Date-only phrases ("Friday", "March 3") default to 09:00 local.
        date_local = date_local.replace(hour=9)
    return _DateResult(date_local.astimezone(UTC), None, ambiguous)


def _search_date_local(
    text: str, timezone: str, local_now: datetime
) -> datetime | None:
    """Find the best date substring in text and return it in the user's timezone."""
    try:
        matches = search_dates(
            text,
            languages=["en"],
            settings={
                "RELATIVE_BASE": local_now.replace(tzinfo=None),
                "TIMEZONE": timezone,
                "TO_TIMEZONE": "UTC",
                "RETURN_AS_TIMEZONE_AWARE": True,
                "PREFER_DATES_FROM": "future",
                "DATE_ORDER": "MDY",
            },
        )
    except (ValueError, OverflowError, ZoneInfoNotFoundError):
        return None

    if not matches:
        return None
    best = max(matches, key=lambda match: len(match[0] or ""))
    parsed = best[1]
    if parsed is None:
        return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=UTC)
    return parsed.astimezone(ZoneInfo(timezone))


def _has_agenda_intent(text: str) -> bool:
    return any(pattern.search(text) is not None for pattern in _AGENDA_PATTERNS)


def _agenda_range(text: str, timezone: str, now_utc: datetime) -> tuple[datetime, datetime, bool]:
    """Resolve today/tomorrow/this-week ranges into UTC and report explicitness."""
    tz = ZoneInfo(timezone)
    local_now = now_utc.astimezone(tz)
    day_start = local_now.replace(hour=0, minute=0, second=0, microsecond=0)
    lowered = text.lower()

    if "day after tomorrow" in lowered:
        start = day_start + timedelta(days=2)
        return start.astimezone(UTC), (start + timedelta(days=1)).astimezone(UTC), True
    if "tomorrow" in lowered:
        start = day_start + timedelta(days=1)
        return start.astimezone(UTC), (start + timedelta(days=1)).astimezone(UTC), True
    if "next week" in lowered:
        days_until_monday = (7 - day_start.weekday()) % 7 or 7
        start = day_start + timedelta(days=days_until_monday)
        return start.astimezone(UTC), (start + timedelta(days=7)).astimezone(UTC), True
    if "weekend" in lowered:
        days_until_saturday = (5 - day_start.weekday()) % 7
        start = day_start + timedelta(days=days_until_saturday)
        return start.astimezone(UTC), (start + timedelta(days=2)).astimezone(UTC), True
    if "next month" in lowered:
        first_of_next = (day_start.replace(day=1) + timedelta(days=32)).replace(day=1)
        return first_of_next.astimezone(UTC), (first_of_next + timedelta(days=32)).replace(
            day=1
        ).astimezone(UTC), True
    if "this month" in lowered or "month" in lowered:
        first_of_month = day_start.replace(day=1)
        first_of_next = (first_of_month + timedelta(days=32)).replace(day=1)
        return first_of_month.astimezone(UTC), first_of_next.astimezone(UTC), True
    if "this week" in lowered or "week" in lowered:
        days_until_monday = (7 - day_start.weekday()) % 7 or 7
        end = day_start + timedelta(days=days_until_monday)
        return day_start.astimezone(UTC), end.astimezone(UTC), True
    if "tonight" in lowered:
        start = day_start.replace(hour=17)
        return start.astimezone(UTC), (day_start + timedelta(days=1)).astimezone(UTC), True
    if "today" in lowered:
        return day_start.astimezone(UTC), (day_start + timedelta(days=1)).astimezone(UTC), True
    return day_start.astimezone(UTC), (day_start + timedelta(days=1)).astimezone(UTC), False


def _parse_snooze(text: str) -> TaskActionPayload | None:
    for pattern in _SNOOZE_PATTERNS:
        match = pattern.search(text)
        if match is None:
            continue
        groups = match.groupdict()
        unit = groups.get("unit", "minute") or "minute"
        amount = int(groups["n"])
        unit = unit.lower()
        if unit.startswith(("hour", "hr")):
            minutes = amount * 60
        elif unit.startswith(("second", "sec")):
            minutes = max(1, round(amount / 60))
        else:
            minutes = amount
        target = _clean_title(groups.get("target") or "")
        if target.lower() in {"", "it", "this", "that", "the reminder", "this reminder"}:
            target = ""
        return TaskActionPayload(
            target_query=target or None,
            snooze_minutes=max(1, min(minutes, 10080)),
        )
    return None


def _parse_complete_target(text: str) -> str | None:
    for pattern in _COMPLETE_PATTERNS:
        match = pattern.search(text)
        if match is not None:
            target = _clean_title(match.group("target"))
            return target or None
    return None


def _is_event(text: str) -> bool:
    if _CALENDAR_MARKER.search(text) is not None:
        return True
    if _TASK_MARKER.search(text) is not None:
        return False
    return _EVENT_VERB.search(text) is not None and _EVENT_NOUN.search(text) is not None


# --- Durations ("study Russian for 1 hour") ------------------------------------

_DURATION_WORDS = {
    "a": 1, "an": 1, "one": 1, "two": 2, "three": 3, "four": 4, "five": 5,
    "ten": 10, "fifteen": 15, "twenty": 20, "thirty": 30, "forty": 40,
    "forty five": 45, "forty-five": 45, "ninety": 90,
}
_DURATION_AMOUNT = (
    r"(?:(?P<half>half\s+an?\s+hour)|"
    r"(?P<n>\d+(?:\.\d+)?|an?|one|two|three|four|five|ten|fifteen|twenty|thirty|"
    r"forty(?:[\s-]five)?|ninety)\s+(?P<unit>hours?|hrs?|minutes?|mins?)"
    r"(?P<and_half>\s+and\s+a\s+half)?)"
)
_DURATION_PATTERNS = (
    # "and it might take 2 hours to finish", "which takes about 30 minutes"
    re.compile(
        r"(?:\b(?:and|but|,)\s+)?\b(?:(?:it|that|which|this|they)(?:'ll)?\s+)?"
        r"(?:(?:might|will|would|could|should|may|can|usually|probably|normally)\s+)*"
        r"(?:takes?|taking|lasts?|needs?)\s+(?:me\s+|us\s+)?"
        r"(?:about\s+|around\s+|like\s+|roughly\s+|maybe\s+|at\s+least\s+)?"
        + _DURATION_AMOUNT
        + r"(?:\s+to\s+(?:finish|do|complete|get\s+done))?\b",
        re.I,
    ),
    # "study Russian for 1 hour"
    re.compile(r"\b(?:for|about|around)\s+" + _DURATION_AMOUNT + r"\b", re.I),
)


def _extract_duration(text: str) -> tuple[str, int | None]:
    """Remove "for 1 hour" / "it might take 2 hours" and return it in minutes.

    A duration says how long a task takes, not when it is due, so it must not
    reach the date parser (which would read "2 hours" as "in 2 hours").
    """
    match = None
    for pattern in _DURATION_PATTERNS:
        match = pattern.search(text)
        if match is not None:
            break
    if match is None:
        return text, None
    if match.group("half"):
        minutes = 30.0
    else:
        raw = match.group("n").lower()
        amount = float(_DURATION_WORDS.get(raw, 0) or raw)
        if match.group("and_half"):
            amount += 0.5
        unit = match.group("unit").lower()
        minutes = amount * 60 if unit.startswith(("hour", "hr")) else amount
    remaining = (text[: match.start()] + " " + text[match.end() :]).strip()
    return re.sub(r"\s{2,}", " ", remaining), max(1, min(int(round(minutes)), 1440))


# --- Several tasks in one breath -----------------------------------------------

# Where one spoken item may end and the next begin. ("also" is not here: it
# belongs to the next item, as in "and I also have to ...".)
_ITEM_SPLIT = re.compile(r"(\s*[,;]\s*|\.\s+|\s+(?:and|then|plus)\s+)", re.I)
_TRAILING_JOINERS = re.compile(r"(?:[\s,]+(?:and|then|plus|also|so))+[\s,]*$", re.I)
_LEADING_JOINERS = re.compile(r"^(?:(?:and|also|then|plus|so|oh)\b[\s,]*)+", re.I)
# Openers that start a new to-do item ("I have to", "I need to", "I have a ...").
_ITEM_STARTER = re.compile(
    r"^(?:i\s+(?:also\s+)?(?:have|ave|need|must|should|gotta|want\s+to|'?ve\s+got|got)\b"
    r"|i'?ve\s+(?:also\s+)?got\b|i'?m\s+going\s+to\b|i\s+will\b|i'?ll\b"
    r"|(?:please\s+)?remind\s+me\b|don'?t\s+forget\b|remember\s+to\b)",
    re.I,
)
# Speech recognition rarely adds punctuation, so "read my book I have a project"
# arrives as one run. These openers mark a new item even mid-sentence...
_MID_SENTENCE_STARTER = re.compile(
    r"\s+(?=(?:i\s+(?:also\s+)?(?:have|need|must|should|gotta|'ve\s+got|got)\b"
    r"|i'?ve\s+(?:also\s+)?got\b"
    r"|i\s+(?:want|need|would\s+like)\s+you\b|(?:can|could|would)\s+you\b))",
    re.I,
)
# ...unless the previous word makes them part of the same thought
# ("remind me to tell Sam I have to leave", "call mom because I need to").
_NO_BREAK_BEFORE = re.compile(
    r"\b(?:that|because|since|if|when|while|so|as|until|before|after|cause|cuz)$"
    r"|\b(?:tell|told|say|said|ask|asked|let|remind|warn|text|message)\b(?:\s+[\w']+){0,2}$",
    re.I,
)
# "...organize my to-do list based on productivity" is a request about the list.
_ORGANIZE_REQUEST = re.compile(
    r"\b(?:organi[sz]e|prioriti[sz]e|categori[sz]e|group|sort|order|arrange|plan|"
    r"schedule|rank|separate)\b.*"
    r"\b(?:list|tasks?|to-?dos?|day|them|everything|these|those|it|"
    r"productiv\w*|energy|categor\w*|sections?|groups?)\b"
    r"|\bcategori[sz]e\b"
    r"|\bbased\s+on\b.*\b(?:productiv\w*|energy|focus)\b"
    r"|\b(?:productiv\w*|energy)\s+levels?\b",
    re.I,
)


def _starts_item(segment: str) -> bool:
    cleaned = _LEADING_JOINERS.sub("", segment).strip()
    return (
        _ITEM_STARTER.search(cleaned) is not None
        or _IMPERATIVE_START.search(cleaned) is not None
    )


def _mark_mid_sentence_items(text: str) -> str:
    """Insert "; " before mid-sentence openers so the splitter can see them."""
    pieces: list[str] = []
    last = 0
    for match in _MID_SENTENCE_STARTER.finditer(text):
        before = text[last : match.start()]
        if _NO_BREAK_BEFORE.search(text[: match.start()]) or not before.strip():
            continue
        # "...to finish and I also have" -> "...to finish; I also have"
        pieces.append(_TRAILING_JOINERS.sub("", text[last : match.start()]))
        pieces.append("; ")
        last = match.end()
    pieces.append(text[last:])
    return "".join(pieces)


def _split_items(text: str) -> tuple[list[str], bool]:
    """Split "I have to X I need to Y and I have to Z" into item clauses.

    A segment only starts a new item when it opens like a to-do ("I have to",
    "buy ...", "remind me ..."). Anything else stays with the previous item, so
    "buy eggs, milk and bread" remains one task. Clauses that ask Remi to
    organize the list are dropped and reported via the second return value.
    """
    parts = _ITEM_SPLIT.split(_mark_mid_sentence_items(text))
    items: list[str] = []
    current = ""
    organize = False
    in_meta = False
    for index in range(0, len(parts), 2):
        segment = parts[index].strip()
        separator = parts[index - 1] if index else ""
        if not segment:
            continue
        if _ORGANIZE_REQUEST.search(segment):
            organize = True
            in_meta = True
            continue
        starts = _starts_item(segment)
        if in_meta and not starts:
            continue  # still part of the "organize it like this" request
        in_meta = False
        if current and starts:
            items.append(current)
            current = _LEADING_JOINERS.sub("", segment).strip()
        elif current:
            current = f"{current}{separator}{segment}"
        else:
            current = _LEADING_JOINERS.sub("", segment).strip()
    if current:
        items.append(current)
    return [_TRAILING_JOINERS.sub("", item).strip() for item in items], organize


# --- Categories and energy ------------------------------------------------------

# Checked in order: the first match wins ("math homework" is Math, not Study).
_CATEGORIES: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("Math", re.compile(
        r"\b(?:math\w*|maths|algebra|calculus|geometry|statistics|trigonometry|equations?)\b",
        re.I,
    )),
    ("Projects", re.compile(
        r"\b(?:projects?|ml|machine\s+learning|ai|models?|datasets?|code|coding|"
        r"program\w*|app|website|thesis|research|prototype)\b",
        re.I,
    )),
    ("Languages", re.compile(
        r"\b(?:french|russian|english|spanish|german|italian|chinese|japanese|korean|"
        r"arabic|turkish|uzbek|languages?|vocabulary|grammar|duolingo|speaking)\b",
        re.I,
    )),
    ("Reading", re.compile(r"\b(?:read\w*|books?|novels?|chapters?|articles?)\b", re.I)),
    ("Study", re.compile(
        r"\b(?:stud\w*|learn\w*|homework|exams?|tests?|quiz|essays?|lessons?|lectures?|"
        r"courses?|revis\w*|physics|chemistry|biology|history|assignments?)\b",
        re.I,
    )),
    ("Email & admin", re.compile(
        r"\b(?:e-?mails?|inbox|calls?|phone|messages?|texts?|reply|respond|pay|bills?|"
        r"invoices?|forms?|paperwork|admin|slack|chats?)\b",
        re.I,
    )),
    ("Health", re.compile(
        r"\b(?:gym|workout|work\s+out|exercise|run|running|jog\w*|yoga|walk\w*|"
        r"doctor|dentist|meditat\w*|swim\w*|stretch\w*)\b",
        re.I,
    )),
    ("Errands", re.compile(
        r"\b(?:shop\w*|grocer\w*|buy|store|market|mall|errands?|pick\s+up|drop\s+off|"
        r"post\s+office|bank|pharmacy)\b",
        re.I,
    )),
    ("Home", re.compile(
        r"\b(?:clean\w*|laundry|wash\w*|cook\w*|dishes|tidy|vacuum\w*|chores?)\b", re.I
    )),
)
_DEFAULT_CATEGORY = "Other"


def subject_category(title: str) -> str:
    """Group a task title into a subject ("Math", "Languages", ... or "Other")."""
    for name, pattern in _CATEGORIES:
        if pattern.search(title):
            return name
    return _DEFAULT_CATEGORY


_subject_category = subject_category


# energy -> (order, earliest local start hour, default minutes, note)
_ENERGY_PLAN = {
    "deep": (0, 9, 60, "Hard focus work, so it's in your morning peak."),
    "routine": (1, 10, 30, "Steady practice, after the hardest work."),
    "light": (2, 13, 30, "Light task for the after-lunch dip."),
    "active": (3, 15, 60, "Active task for the late afternoon."),
    "wind_down": (4, 19, 30, "Easy reading to wind down in the evening."),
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
_DAY_END_HOUR = 21


def _energy_category(title: str) -> str:
    return _CATEGORY_ENERGY[_subject_category(title)]


def _round_up(value: datetime, minutes: int = 30) -> datetime:
    value = value.replace(second=0, microsecond=0)
    remainder = value.minute % minutes
    return value if remainder == 0 else value + timedelta(minutes=minutes - remainder)


def _organize_by_energy(
    tasks: list[TaskPayload], timezone: str, now_utc: datetime
) -> list[TaskPayload]:
    """Order tasks by energy need and give untimed ones a slot.

    Common productivity guidance: hard, focused work (math, projects) in the
    morning peak, steady practice (languages) next, light admin in the
    after-lunch dip, physical errands in the late afternoon and easy reading
    in the evening. Tasks the user already gave a time keep it.
    """
    tz = ZoneInfo(timezone)
    local_now = now_utc.astimezone(tz)
    day = local_now.date()
    if local_now.hour >= _DAY_END_HOUR - 3:
        day = day + timedelta(days=1)
    cursor = datetime(day.year, day.month, day.day, 9, 0, tzinfo=tz)
    cursor = max(cursor, _round_up(local_now + timedelta(minutes=5)))

    indexed = sorted(
        enumerate(tasks),
        key=lambda pair: (_ENERGY_PLAN[_energy_category(pair[1].title)][0], pair[0]),
    )
    planned: list[TaskPayload] = []
    for _, task in indexed:
        _, start_hour, default_minutes, note = _ENERGY_PLAN[_energy_category(task.title)]
        minutes = task.duration_minutes or default_minutes
        if task.due_at is not None:
            planned.append(task.model_copy(update={"notes": task.notes or note}))
            continue
        earliest = cursor.replace(hour=start_hour, minute=0)
        start = max(cursor, earliest)
        if start.hour >= _DAY_END_HOUR:
            next_day = start.date() + timedelta(days=1)
            start = datetime(next_day.year, next_day.month, next_day.day, 9, 0, tzinfo=tz)
        cursor = start + timedelta(minutes=minutes)
        planned.append(
            task.model_copy(
                update={
                    "due_at": start.astimezone(UTC),
                    "duration_minutes": minutes,
                    "notes": task.notes or note,
                }
            )
        )
    return sorted(planned, key=lambda task: task.due_at or datetime.max.replace(tzinfo=UTC))


def _parse_task_clause(clause: str, timezone: str, now_utc: datetime) -> TaskPayload | None:
    """Parse one spoken to-do item; None when it names nothing to do."""
    text, duration = _extract_duration(clause)
    title = _extract_title(text)
    if not title:
        return None
    repeat_rule, recurring_due = _extract_recurrence(text, timezone, now_utc)
    date_result = _parse_datetime(text, timezone, now_utc)
    return TaskPayload(
        title=title,
        due_at=recurring_due or date_result.value_utc,
        repeat_rule=repeat_rule,
        duration_minutes=duration,
        category=_subject_category(title),
    )


def _parse_many(compact: str, request: InterpretRequest) -> InterpretResponse | None:
    """Return a ``create_tasks`` result when the user listed several to-dos."""
    if _CALENDAR_MARKER.search(compact):
        return None
    items, organize = _split_items(compact)
    # Every item must open like a to-do; "disregard X and return Y" is not a list.
    if len(items) < 2 or not all(_starts_item(item) for item in items):
        return None
    tasks = [_parse_task_clause(item, request.timezone, request.now) for item in items]
    found = [task for task in tasks if task is not None]
    if len(found) < 2:
        return None
    found = found[:MAX_TASKS_PER_UTTERANCE]
    if organize:
        found = _organize_by_energy(found, request.timezone, request.now)
    return InterpretResponse(
        intent="create_tasks",
        confidence=MULTI_CONFIDENCE if len(found) == len(tasks) else VAGUE_CONFIDENCE,
        parser_source="rules",
        tasks=found,
        organized=organize,
    )


# Hesitations that speech recognition writes down ("um", "uh") carry no meaning.
_FILLERS = re.compile(r"(?<![\w'])(?:u+m+|u+h+m*|e+r+m*|h+m+|m{2,}|a+h+)(?![\w'])[,.]?\s*", re.I)
# Polite openings in front of the actual request.
_POLITE_PREFIX = re.compile(
    r"^(?:(?:ok(?:ay)?|so|well|please|hey)[\s,]+|(?:can|could|would|will)\s+you\s+(?:please\s+)?)+",
    re.I,
)


def strip_speech_fillers(text: str) -> str:
    """Remove hesitations and polite openings: "um can you remind me" -> "remind me"."""
    cleaned = _FILLERS.sub("", text)
    cleaned = re.sub(r"\s{2,}", " ", cleaned).strip()
    stripped = _POLITE_PREFIX.sub("", cleaned).strip()
    # Never turn an utterance into nothing; let the parser report low confidence.
    return stripped or cleaned or text.strip()


def parse_with_rules(request: InterpretRequest) -> InterpretResponse:
    """Interpret an utterance deterministically, without any network access."""
    text = strip_speech_fillers(request.text)
    compact = re.sub(r"\s{2,}", " ", text.strip())

    if _has_agenda_intent(compact):
        from_utc, to_utc, explicit = _agenda_range(compact, request.timezone, request.now)
        return InterpretResponse(
            intent="query_agenda",
            confidence=AGENDA_CONFIDENCE if explicit else AGENDA_DEFAULT_CONFIDENCE,
            parser_source="rules",
            agenda_query=AgendaPayload(from_utc=from_utc, to_utc=to_utc),
        )

    snooze = _parse_snooze(compact)
    if snooze is not None:
        return InterpretResponse(
            intent="snooze",
            confidence=CLEAR_CONFIDENCE,
            parser_source="rules",
            task_action=snooze,
        )
    if re.search(r"\bsnooze\b", compact, re.I):
        return InterpretResponse(
            intent="snooze",
            confidence=VAGUE_CONFIDENCE,
            parser_source="rules",
            task_action=TaskActionPayload(),
            clarifying_question="How long should I snooze it for?",
        )

    complete_target = _parse_complete_target(compact)
    if complete_target is not None:
        return InterpretResponse(
            intent="complete",
            confidence=CLEAR_CONFIDENCE,
            parser_source="rules",
            task_action=TaskActionPayload(target_query=complete_target),
        )
    if re.match(
        r"^(?:i\s+)?(?:finished|completed|done\s+with)\b|^mark\b.*\b(?:done|complete)\b",
        compact,
        re.I,
    ):
        return InterpretResponse(
            intent="complete",
            confidence=VAGUE_CONFIDENCE,
            parser_source="rules",
            task_action=TaskActionPayload(),
            clarifying_question="Which reminder should I mark as done?",
        )

    many = _parse_many(compact, request)
    if many is not None:
        return many
    items, organize = _split_items(compact)
    if organize and len(items) == 1:
        compact = items[0]  # "I have to study, organize my day" -> one task

    compact, duration = _extract_duration(compact)
    title = _extract_title(compact)
    repeat_rule, recurring_due = _extract_recurrence(compact, request.timezone, request.now)
    date_result = _parse_datetime(compact, request.timezone, request.now)
    due_at = recurring_due or date_result.value_utc
    vague = _VAGUE_TIME.search(compact) is not None

    if _is_event(compact):
        if not title:
            return InterpretResponse(
                intent="unknown",
                confidence=VAGUE_CONFIDENCE,
                parser_source="rules",
                clarifying_question="What should I put on your calendar?",
            )
        start = due_at
        if start is None:
            return InterpretResponse(
                intent="create_event",
                confidence=0.5,
                parser_source="rules",
                event=EventPayload(
                    title=title,
                    start=request.now,
                    end=request.now + DEFAULT_EVENT_DURATION,
                    timezone=request.timezone,
                ),
                clarifying_question="When should I put this on your calendar?",
            )
        return InterpretResponse(
            intent="create_event",
            confidence=CLEAR_CONFIDENCE,
            parser_source="rules",
            event=EventPayload(
                title=title,
                start=start,
                end=start + DEFAULT_EVENT_DURATION,
                timezone=request.timezone,
            ),
        )

    looks_like_task = (
        _TASK_MARKER.search(compact) is not None
        or re.match(r"^(?:please\s+)?(?:i\s+)?(?:need|have)\s+to\b", compact, re.I) is not None
        or (
            due_at is not None
            and not compact.rstrip().endswith("?")
            and _IMPERATIVE_START.search(compact) is not None
        )
        # "I have math homework, it might take 2 hours": an opener plus a stated
        # duration or time is a to-do even without "remind me".
        or (
            (due_at is not None or duration is not None)
            and not compact.rstrip().endswith("?")
            and _starts_item(compact)
        )
    )
    if looks_like_task and not title:
        # "Remind me tomorrow at 5" says when, but not what.
        return InterpretResponse(
            intent="unknown",
            confidence=VAGUE_CONFIDENCE,
            parser_source="rules",
            clarifying_question=NO_TITLE_QUESTION,
        )
    if looks_like_task:
        needs_time = due_at is None
        is_vague = needs_time or vague or date_result.ambiguous
        confidence = VAGUE_CONFIDENCE if is_vague else CLEAR_CONFIDENCE
        clarifying = None
        if date_result.ambiguous:
            clarifying = "Which date did you mean? Please say the month and day."
        elif needs_time:
            clarifying = "When should I remind you?"
        return InterpretResponse(
            intent="create_task",
            confidence=confidence,
            parser_source="rules",
            task=TaskPayload(
                title=title,
                due_at=due_at,
                repeat_rule=repeat_rule,
                duration_minutes=duration,
            ),
            clarifying_question=clarifying,
        )

    return InterpretResponse(
        intent="unknown",
        confidence=UNKNOWN_CONFIDENCE,
        parser_source="rules",
        clarifying_question=(
            "I did not catch a reminder or calendar request. Could you say it again?"
        ),
    )
