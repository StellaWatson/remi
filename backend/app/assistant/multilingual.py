"""Russian and Uzbek requests for the English rules parser.

Remi listens in the app's language (uz / ru / en). Instead of a second and a
third parser, the command and time words of a Russian or Uzbek utterance are
rewritten into the English phrases the rules already understand, and the rest
(what to do) is kept as the user said it:

    "напомни завтра в 5 вечера позвонить маме"
        -> "remind me tomorrow at 5 pm позвонить маме"
    "ertaga soat 5 da onamga qo'ng'iroq qilishni eslat"
        -> "remind me tomorrow at 5 onamga qo'ng'iroq qilish"

Uzbek is read in the Latin script that speech recognition writes. Anything the
rules still cannot read gets low confidence and goes to the LLM, which is told
the language.

Remi's own questions are translated here too (``question``).
"""

import re
from typing import Literal

Language = Literal["en", "ru", "uz"]

# --- Shared bits -----------------------------------------------------------------

_I = re.I | re.U
# Speech recognition and keyboards write the Uzbek o‘ / g‘ / ’ in several ways.
_APOSTROPHES = re.compile(r"[\u2018\u2019\u02bb\u02bc`´]")


def _sub(patterns: list[tuple[str, str]], text: str) -> str:
    for pattern, replacement in patterns:
        text = re.sub(pattern, replacement, text, flags=_I)
    return text


def _squash(text: str) -> str:
    return re.sub(r"\s{2,}", " ", text).strip(" ,")


def _with_command_first(text: str, command: re.Pattern[str], english: str) -> str:
    """Moves the reminder verb to the front, where the English rules expect it.

    Russian often and Uzbek always put it elsewhere ("ertaga ... eslat").
    """
    match = command.search(text)
    if match is None:
        return text
    rest = _squash(text[: match.start()] + " " + text[match.end() :])
    return f"{english} {rest}".strip()


# --- Russian ---------------------------------------------------------------------

# Stem -> English; matched with the word's ending ("пятницу", "по пятницам").
_RU_WEEKDAYS = {
    r"понедельник\w*": "monday",
    r"вторник\w*": "tuesday",
    r"сред(?:а|у|ы|ам|е)": "wednesday",
    r"четверг\w*": "thursday",
    r"пятниц\w*": "friday",
    r"суббот\w*": "saturday",
    r"воскресень\w*": "sunday",
}
_WEEKDAY = "monday|tuesday|wednesday|thursday|friday|saturday|sunday"
_RU_MONTHS = {
    "январ": "january",
    "феврал": "february",
    "март": "march",
    "апрел": "april",
    "ма[йя]": "may",
    "июн": "june",
    "июл": "july",
    "август": "august",
    "сентябр": "september",
    "октябр": "october",
    "ноябр": "november",
    "декабр": "december",
}
# Hours spoken as words; recognisers mostly write digits, but not always.
_RU_NUMBERS = {
    "один": 1,
    "одну": 1,
    "два": 2,
    "две": 2,
    "три": 3,
    "четыре": 4,
    "пять": 5,
    "шесть": 6,
    "семь": 7,
    "восемь": 8,
    "девять": 9,
    "десять": 10,
    "одиннадцать": 11,
    "двенадцать": 12,
    "пятнадцать": 15,
    "двадцать": 20,
    "тридцать": 30,
    "сорок": 40,
}
_RU_NUMBER = "|".join(sorted(_RU_NUMBERS, key=len, reverse=True))

_RU_COMMAND = re.compile(
    r"\b(?:пожалуйста\s+)?(?:напомни(?:те)?|напоминай|не\s+забудь(?:те)?|"
    r"не\s+дай(?:те)?\s+(?:мне\s+)?забыть)"
    r"(?:\s+(?:мне|нам))?(?:\s+(?:о|об|про|что|чтобы))?\b",
    _I,
)
_RU_ADD = re.compile(
    r"\b(?:поставь(?:те)?|создай(?:те)?|добавь(?:те)?|сделай(?:те)?|запиши(?:те)?)\s+"
    r"(?:мне\s+)?(?:новое\s+|новую\s+)?(?:напоминание|задачу|дело)"
    r"(?:\s+(?:о|об|про|чтобы|на))?\b",
    _I,
)

_RU_EVENT_VERB = re.compile(r"\b(?:добавь|поставь|запиши|создай|внеси|запланируй)(?:те)?\b", _I)

_RU_PHRASES: list[tuple[str, str]] = [
    # Several to-dos: "... и ещё мне нужно ..." -> "... and i need to ...".
    (r"\s+(?:и\s+(?:ещ[её]\s+)?|ещ[её]\s+)(?=(?:мне\s+)?(?:нужно|надо)\b|напомни)", " and "),
    # "про стоматолога", "чтобы купить" -> the thing itself.
    (r"\b(?:про|чтобы)\b", " "),
    # Agenda questions.
    (r"\bчто\s+(?:у\s+меня\s+)?(?:запланировано|есть|по\s+планам)\b", " what do i have "),
    (r"\bчто\s+у\s+меня\b", " what do i have "),
    (r"\bкакие\s+(?:у\s+меня\s+)?(?:планы|дела|задачи|встречи)\b", " what do i have "),
    (r"\bкакой\s+у\s+меня\s+(?:план|день)\b", " what do i have "),
    (
        r"\b(?:прочитай|расскажи|покажи)\s+(?:мне\s+)?(?:мой\s+)?(?:день|план|расписание)\b",
        " read my day ",
    ),
    # Calendar.
    (r"\b(?:в|на)\s+(?:мой\s+|гугл\s+|google\s+)?календар[ьяе]\b", " to my calendar "),
    # Snooze and done.
    (
        r"\b(?:отложи(?:те)?|перенеси(?:те)?)\b(?:\s+(?:его|её|ее|это|напоминание))?\s+на\b",
        " snooze for ",
    ),
    (r"\b(?:отложи(?:те)?)\b", " snooze "),
    (
        r"\b(?:отметь(?:те)?)\s+(.+?)\s+как\s+(?:выполненн\w*|сделанн\w*|готов\w*)",
        r" mark \1 as done ",
    ),
    (r"\bя\s+(?:сделал|сделала|закончил|закончила|выполнил|выполнила)\b", " i finished "),
    # "I need to".
    (r"\b(?:мне\s+)?(?:нужно|надо|необходимо)\b", " i need to "),
    (r"\bя\s+(?:должен|должна)\b", " i need to "),
    # Relative times.
    (r"\bчерез\s+полчаса\b", " in 30 minutes "),
    (r"\bчерез\s+(?:один\s+)?час\b", " in 1 hour "),
    (r"\bчерез\s+минуту\b", " in 1 minute "),
    (r"\bчерез\s+(\d+)\s+(?:минут\w*|мин)\b", r" in \1 minutes "),
    (r"\bчерез\s+(\d+)\s+час\w*", r" in \1 hours "),
    (r"\bчерез\s+(\d+)\s+(?:дн(?:я|ей)|день)\b", r" in \1 days "),
    (r"\bчерез\s+(?:неделю|1\s+неделю)\b", " in 1 week "),
    (r"\bчерез\s+(\d+)\s+недел\w*", r" in \1 weeks "),
    # Durations ("займёт 2 часа").
    (r"\b(?:это\s+)?займ[её]т\s+(?:около\s+|примерно\s+)?(\d+)\s+час\w*", r" it takes \1 hours "),
    (
        r"\b(?:это\s+)?займ[её]т\s+(?:около\s+|примерно\s+)?(\d+)\s+минут\w*",
        r" it takes \1 minutes ",
    ),
    (r"\b(?:это\s+)?займ[её]т\s+(?:около\s+|примерно\s+)?час\b", " it takes 1 hours "),
    # Clock times: "в 9 утра", "в 7 вечера", "в 17:30", "в 5".
    (r"\bв\s+полдень\b", " at noon "),
    (r"\bв\s+полночь\b", " at midnight "),
    (r"\b(?:в\s+)?(\d{1,2})(?::(\d{2}))?\s*(?:час\w*\s+)?(?:утра)\b", r" at \1:\2 am "),
    (r"\b(?:в\s+)?(\d{1,2})(?::(\d{2}))?\s*(?:час\w*\s+)?(?:дня|вечера)\b", r" at \1:\2 pm "),
    (r"\b(?:в\s+)?(\d{1,2})(?::(\d{2}))?\s*(?:час\w*\s+)?(?:ночи)\b", r" at \1:\2 am "),
    (r"\bв\s+(\d{1,2}:\d{2})\b", r" at \1 "),
    (r"\bв\s+(\d{1,2})(?:\s+час\w*)?\b", r" at \1 "),
    # Recurrence.
    (rf"\b(?:каждый|каждую|каждое)\s+({_WEEKDAY})\b", r" every \1 "),
    (rf"\bпо\s+({_WEEKDAY})\b", r" every \1 "),
    (r"\b(?:каждый\s+день|ежедневно)\b", " every day "),
    (r"\b(?:каждую\s+неделю|еженедельно)\b", " every week "),
    (r"\b(?:каждый\s+месяц|ежемесячно)\b", " every month "),
    (r"\bпо\s+будням\b", " every weekday "),
    (r"\bкаждое\s+утро\b", " every morning "),
    (r"\bкаждый\s+вечер\b", " every evening "),
    # Days.
    (r"\bпослезавтра\b", " day after tomorrow "),
    (r"\bзавтра\b", " tomorrow "),
    (r"\bсегодня\s+вечером\b", " tonight "),
    (r"\bсегодня\b", " today "),
    (r"\bна\s+этой\s+неделе\b", " this week "),
    (r"\bна\s+следующей\s+неделе\b", " next week "),
    (r"\bна\s+выходных\b", " this weekend "),
    (r"\bв\s+этом\s+месяце\b", " this month "),
    (r"\b(?:на\s+)?(?:эту\s+)?неделю\b", " this week "),
    (rf"\b(?:во?\s+)?(?:следующ\w+\s+)({_WEEKDAY})\b", r" next \1 "),
    (rf"\b(?:во?\s+)?(?:эт(?:у|от|о))\s+({_WEEKDAY})\b", r" this \1 "),
    (rf"(?<!every )(?<!next )(?<!this )\b(?:во?\s+)?({_WEEKDAY})\b", r" on \1 "),
    # Parts of the day.
    # Units left over after "snooze for" etc.
    (r"\b(\d+)\s+минут\w*", r"\1 minutes"),
    (r"\b(\d+)\s+час\w*", r"\1 hours"),
    (r"\bутром\b", " morning "),
    (r"\bдн[её]м\b", " afternoon "),
    (r"\bвечером\b", " evening "),
    (r"\bночью\b", " night "),
]


def _ru_numbers(text: str) -> str:
    return re.sub(
        rf"\b({_RU_NUMBER})\b",
        lambda match: str(_RU_NUMBERS[match.group(1).lower()]),
        text,
        flags=_I,
    )


def _ru_names(text: str) -> str:
    for stem, english in _RU_WEEKDAYS.items():
        text = re.sub(rf"\b{stem}\b", english, text, flags=_I)
    for stem, english in _RU_MONTHS.items():
        # "5 марта" -> "march 5"
        text = re.sub(rf"\b(\d{{1,2}})\s+{stem}\w*", rf"{english} \1", text, flags=_I)
    return text


def russian_to_english(text: str) -> str:
    working = _ru_names(_ru_numbers(text))
    working = _with_command_first(working, _RU_ADD, "add a reminder")
    working = _with_command_first(working, _RU_COMMAND, "remind me")
    working = _sub(_RU_PHRASES, working)
    if "to my calendar" in working:
        working = _with_command_first(working, _RU_EVENT_VERB, "add")
    return _tidy(working)


# --- Uzbek (Latin) -----------------------------------------------------------------

_UZ_WEEKDAYS = {
    "dushanba": "monday",
    "seshanba": "tuesday",
    "chorshanba": "wednesday",
    "payshanba": "thursday",
    "juma": "friday",
    "shanba": "saturday",
    "yakshanba": "sunday",
}
_UZ_MONTHS = {
    "yanvar": "january",
    "fevral": "february",
    "mart": "march",
    "aprel": "april",
    "may": "may",
    "iyun": "june",
    "iyul": "july",
    "avgust": "august",
    "sentabr": "september",
    "oktabr": "october",
    "noyabr": "november",
    "dekabr": "december",
}
_UZ_MONTH = "|".join(_UZ_MONTHS)
_UZ_NUMBERS = {
    "bir": 1,
    "ikki": 2,
    "uch": 3,
    "to'rt": 4,
    "besh": 5,
    "olti": 6,
    "yetti": 7,
    "sakkiz": 8,
    "to'qqiz": 9,
    "o'n": 10,
    "o'n bir": 11,
    "o'n ikki": 12,
    "o'n besh": 15,
    "yigirma": 20,
    "o'ttiz": 30,
    "qirq": 40,
}
_UZ_NUMBER = "|".join(re.escape(word) for word in sorted(_UZ_NUMBERS, key=len, reverse=True))

# "eslat", "eslatib qo'y", "eslatgin", "eslatma qo'sh", "esingda tut"... and the
# polite "menga" around it.
_UZ_COMMAND = re.compile(
    r"\b(?:iltimos\s+)?(?:menga\s+)?(?:"
    r"eslat(?:ib\s+qo'y(?:ing|gin)?|ib\s+qoy|ing|gin|asan|ma\s+qo'sh|ma\s+qo'y|ma\s+yarat)?"
    r"|esla(?:b\s+qol)?|esingda\s+tut|unutma(?:ng|gin)?|unutib\s+qo'yma(?:y(?:in)?|sin)?)"
    r"(?:\s+menga)?\b",
    _I,
)
_UZ_ADD = re.compile(
    r"\b(?:yangi\s+)?(?:vazifa|eslatma|ish)\s+(?:qo'sh|yarat|qo'y)(?:ing|gin)?\b", _I
)

_UZ_PHRASES: list[tuple[str, str]] = [
    # Agenda: "bugun nima ishlarim bor", "ertaga rejalarim qanday", "kun tartibim".
    (
        r"\b(?:mening\s+)?(?:rejalarim|ishlarim|vazifalarim|kun\s+tartibim)\b(?:\s+(?:qanday|nima))?"
        r"(?:\s+bor)?\b",
        " what do i have ",
    ),
    (r"\bnima\s+(?:ishlar(?:im)?|rejalar(?:im)?|vazifalar(?:im)?)?\s*bor\b", " what do i have "),
    (r"\b(?:kunimni|rejamni)\s+o'qi(?:b\s+ber)?\b", " read my day "),
    # Calendar.
    (r"\b(?:google\s+)?(?:kalendar|taqvim)(?:im)?(?:ga|da)\b", " to my calendar "),
    # Snooze and done.
    (
        r"\b(\d+)\s+(?:daqiqa|minut)(?:ga)?\s+(?:keyinga\s+)?(?:qoldir|surib\s+qo'y|kechiktir)\w*",
        r" snooze for \1 minutes ",
    ),
    (r"\b(?:qoldir|kechiktir)\w*", " snooze "),
    (r"\b(.+?)\s+(?:ni\s+)?bajarildi\s+deb\s+belgila\w*", r" mark \1 as done "),
    # "I need to": "... qilishim kerak" -> "i need to ... qilish".
    (r"\b(\w+?)(?:ishim|shim)\s+kerak\b", r"\1ish NEEDTO"),
    (r"\bkerak\b", " NEEDTO "),
    # Relative times: "20 daqiqadan keyin", "1 soatdan so'ng", "yarim soatdan keyin".
    (r"\byarim\s+soat(?:dan)?\s+(?:keyin|so'ng)\b", " in 30 minutes "),
    (r"\b(\d+)\s+(?:daqiqa|minut)(?:dan)?\s+(?:keyin|so'ng)\b", r" in \1 minutes "),
    (r"\b(\d+)\s+soat(?:dan)?\s+(?:keyin|so'ng)\b", r" in \1 hours "),
    (r"\b(\d+)\s+kun(?:dan)?\s+(?:keyin|so'ng)\b", r" in \1 days "),
    (r"\b(\d+)\s+hafta(?:dan)?\s+(?:keyin|so'ng)\b", r" in \1 weeks "),
    # Durations: "2 soat vaqt oladi", "1 soat davom etadi".
    (r"\b(\d+)\s+soat\s+(?:vaqt\s+)?(?:oladi|davom\s+etadi|ketadi)\b", r" it takes \1 hours "),
    (
        r"\b(\d+)\s+(?:daqiqa|minut)\s+(?:vaqt\s+)?(?:oladi|davom\s+etadi|ketadi)\b",
        r" it takes \1 minutes ",
    ),
    # Clock times: "ertalab soat 9 da", "kechqurun soat 7da", "soat 17:30 da".
    (r"\b(?:ertalab|tongda)\s+soat\s+(\d{1,2})(?::(\d{2}))?\s*(?:da|larda)?\b", r" at \1:\2 am "),
    (
        r"\b(?:kechqurun|kechki|kechasi|tushdan\s+keyin|kunduzi)\s+soat\s+(\d{1,2})(?::(\d{2}))?"
        r"\s*(?:da|larda)?\b",
        r" at \1:\2 pm ",
    ),
    (r"\bsoat\s+(\d{1,2})\s+yarim(?:da|ga)?\b", r" at \1:30 "),
    (r"\bsoat\s+(\d{1,2}:\d{2})\s*(?:da|larda)?\b", r" at \1 "),
    (r"\bsoat\s+(\d{1,2})\s*(?:da|larda|ga)?\b", r" at \1 "),
    (r"\b(\d{1,2}:\d{2})\s*(?:da|larda)\b", r" at \1 "),
    # "ertaga 5 da" (no "soat"): a number with -da is a clock time.
    (r"\b(\d{1,2})\s*-?\s*(?:da|larda)\b", r" at \1 "),
    (r"\btushda\b", " at noon "),
    (r"\byarim\s+tunda\b", " at midnight "),
    # Recurrence.
    (rf"\bhar\s+({_WEEKDAY})(?:\s+kuni)?\b", r" every \1 "),
    (r"\bhar\s+kuni\b", " every day "),
    (r"\bhar\s+hafta(?:da)?\b", " every week "),
    (r"\bhar\s+oy(?:da)?\b", " every month "),
    (r"\bhar\s+(?:kuni\s+)?ertalab\b", " every morning "),
    (r"\bhar\s+(?:kuni\s+)?kechqurun\b", " every evening "),
    (r"\bish\s+kunlari\b", " every weekday "),
    # Days.
    (r"\bindinga\b", " day after tomorrow "),
    (r"\bertaga(?:gi)?\b", " tomorrow "),
    (r"\bbugun\s+kechqurun\b", " tonight "),
    (r"\bbugun(?:gi)?\b", " today "),
    (r"\bshu\s+hafta(?:da)?\b", " this week "),
    (r"\bkelasi\s+hafta(?:da)?\b", " next week "),
    (r"\bdam\s+olish\s+kunlari\b", " this weekend "),
    (r"\bshu\s+oy(?:da)?\b", " this month "),
    (rf"\bkelasi\s+({_WEEKDAY})(?:\s+kuni)?\b", r" next \1 "),
    (rf"(?<!every )(?<!next )(?<!this )\b({_WEEKDAY})(?:\s+kuni)?\b", r" on \1 "),
    # "5-mart kuni", "5 martda"
    (rf"\b(\d{{1,2}})(?:-|\s+)({_UZ_MONTH})(?:\s+kuni)?\b", r" \2 \1 "),
    # "menga" (to me) is part of the request, not of the task.
    (r"\bmenga\b", " "),
    # Parts of the day.
    (r"\bertalab\b", " morning "),
    (r"\btushdan\s+keyin\b", " afternoon "),
    (r"\bkechqurun\b", " evening "),
    (r"\bkechasi\b", " night "),
]


def _uz_numbers(text: str) -> str:
    def number(match: re.Match[str]) -> str:
        return str(_UZ_NUMBERS[match.group(1).lower()])

    # "yigirma daqiqadan keyin", "bir soatdan keyin".
    text = re.sub(
        rf"\b({_UZ_NUMBER})\b(?=\s+(?:soat|daqiqa|minut|kun|hafta))", number, text, flags=_I
    )
    # Clock times said as words: "soat beshda", "soat o'n ikkida", "soat to'rt yarimda".
    return re.sub(
        rf"\b(soat\s+)({_UZ_NUMBER})(?=(?:da|ga|larda)?\b|\s+yarim)",
        lambda match: match.group(1) + str(_UZ_NUMBERS[match.group(2).lower()]),
        text,
        flags=_I,
    )


def _uz_names(text: str) -> str:
    # "juma" and "jumada" (on Friday), "dushanbaga"...
    for word, english in _UZ_WEEKDAYS.items():
        text = re.sub(rf"\b{word}(?:da|ga)?\b", english, text, flags=_I)
    return text


def _uz_month_names(text: str) -> str:
    for word, english in _UZ_MONTHS.items():
        text = re.sub(rf"\b{word}\b", english, text, flags=_I)
    return text


def _uz_need_to(text: str) -> str:
    """ "... o'qishim kerak" was marked NEEDTO; English wants "i need to" in front."""
    if "NEEDTO" not in text:
        return text
    return "i need to " + _squash(text.replace("NEEDTO", " "))


# Uzbek grammar marks the object of "remind me to ..." with -ni / -ini at the end:
# "onamga qo'ng'iroq qilishni" -> "onamga qo'ng'iroq qilish".
_UZ_OBJECT_SUFFIX = re.compile(r"(\w{3,}?(?:ish|sh|moq))ni\b", _I)


# The thing to be reminded of, right before the verb, takes -ni after a vowel:
# "internet to'lovini eslat" -> "internet to'lovi".
_UZ_BEFORE_COMMAND = re.compile(
    r"\b(\w{2,}[aeiou])ni(?=\s+(?:menga\s+)?(?:eslat|esla|unutma|unutib))", _I
)
_UZ_EVENT_VERB = re.compile(r"\b(?:qo'sh|qo'y|yoz|kirit)(?:ib\s+qo'y)?(?:ing|gin)?\b", _I)


# Uzbek is also written in Cyrillic (older keyboards, some recognizers).
_UZ_CYRILLIC = {
    "а": "a", "б": "b", "в": "v", "г": "g", "д": "d", "е": "e", "ё": "yo", "ж": "j",
    "з": "z", "и": "i", "й": "y", "к": "k", "л": "l", "м": "m", "н": "n", "о": "o",
    "п": "p", "р": "r", "с": "s", "т": "t", "у": "u", "ф": "f", "х": "x", "ц": "ts",
    "ч": "ch", "ш": "sh", "щ": "sh", "ъ": "'", "ь": "", "ы": "i", "э": "e", "ю": "yu",
    "я": "ya", "ў": "o'", "қ": "q", "ғ": "g'", "ҳ": "h",
}  # fmt: skip


def uzbek_latin(text: str) -> str:
    """Spells Cyrillic Uzbek in the Latin alphabet ("эртага соат 5 да" -> "ertaga soat 5 da")."""
    if not re.search("[а-яёўқғҳ]", text, _I):
        return text
    # "е" at the start of a word (or after a vowel) is "ye": "ерга" -> "yerga".
    text = re.sub(r"(?<![а-яёўқғҳ])е|(?<=[аеёиоуэюяў])е", "ye", text, flags=_I)
    text = re.sub(r"(?<![а-яёўқғҳ])Е", "Ye", text)
    out = []
    for char in text:
        latin = _UZ_CYRILLIC.get(char.lower())
        if latin is None:
            out.append(char)
        else:
            out.append(latin.capitalize() if char.isupper() else latin)
    return "".join(out)


def uzbek_to_english(text: str) -> str:
    working = _APOSTROPHES.sub("'", uzbek_latin(text))
    working = _uz_names(_uz_numbers(working))
    working = _UZ_BEFORE_COMMAND.sub(r"\1", working)
    working = _with_command_first(working, _UZ_ADD, "add a reminder")
    working = _with_command_first(working, _UZ_COMMAND, "remind me")
    working = _sub(_UZ_PHRASES, working)
    if "to my calendar" in working:
        # "uchrashuvni qo'sh" -> "add ... uchrashuv"
        working = re.sub(r"\b(\w{3,})ni(?=\s+(?:qo'sh|qo'y|yoz|kirit))", r"\1", working, flags=_I)
        working = _with_command_first(working, _UZ_EVENT_VERB, "add")
    working = _uz_need_to(working)
    working = _UZ_OBJECT_SUFFIX.sub(r"\1", working)
    working = _uz_month_names(working)
    return _tidy(working)


# --- Common clean-up -----------------------------------------------------------------


def _tidy(text: str) -> str:
    # "at 9: am" when a time had no minutes.
    text = re.sub(r"(\d):(?=\s)", r"\1", text)
    return _squash(text)


# The English command phrases the rewrite produces when it recognised a request.
_KNOWN_COMMAND = re.compile(
    r"^(?:remind me|add a reminder|add|i need to|snooze|mark|i finished)\b|what do i have|"
    r"read my day",
    re.I,
)


# A clock word the rewrite could not read ("soat qachon"): the time would be a guess.
_UNREAD_TIME = re.compile(r"\bsoat\b|\bчас(?:а|ов)?\b", _I)


def has_unread_time(english: str) -> bool:
    """True when the rewrite left a Russian/Uzbek clock word it could not turn into a time."""
    return _UNREAD_TIME.search(english) is not None


def understood_command(english: str) -> bool:
    """True when the rewrite found a Russian/Uzbek request verb ("напомни", "eslat")."""
    return _KNOWN_COMMAND.search(english) is not None


def to_english(text: str, language: Language) -> str:
    """Rewrites a Russian or Uzbek request for the English rules; English is unchanged."""
    if language == "ru":
        return russian_to_english(text)
    if language == "uz":
        return uzbek_to_english(text)
    return text


# Speech recognition writes no "?", so questions are told by their words.
_QUESTION_WORDS = {
    "ru": re.compile(
        r"^(?:а\s+)?(?:что|какая|какой|какое|какие|когда|где|сколько|почему|зачем|как|кто|ли)\b"
        r"|\b(?:какая|какой|какое|какие|сколько|почему)\b",
        _I,
    ),
    "uz": re.compile(
        r"\b(?:qanday|nima|qachon|qayer(?:da|ga)?|necha|nega|nimaga|kim|qaysi)\b|\w+mi\b\s*$",
        _I,
    ),
}


def is_question(text: str, language: Language) -> bool:
    pattern = _QUESTION_WORDS.get(language)
    return bool(pattern and pattern.search(_APOSTROPHES.sub("'", text)))


# --- Remi's questions ------------------------------------------------------------------

QuestionKey = Literal[
    "no_title",
    "when",
    "which_date",
    "calendar_what",
    "calendar_when",
    "snooze_how_long",
    "which_done",
    "not_caught",
]

QUESTIONS: dict[Language, dict[QuestionKey, str]] = {
    "en": {
        "no_title": "What should I remind you about?",
        "when": "When should I remind you?",
        "which_date": "Which date did you mean? Please say the month and day.",
        "calendar_what": "What should I put on your calendar?",
        "calendar_when": "When should I put this on your calendar?",
        "snooze_how_long": "How long should I snooze it for?",
        "which_done": "Which reminder should I mark as done?",
        "not_caught": "I did not catch a reminder or calendar request. Could you say it again?",
    },
    "ru": {
        "no_title": "О чём вам напомнить?",
        "when": "Когда вам напомнить?",
        "which_date": "Какую дату вы имели в виду? Назовите день и месяц.",
        "calendar_what": "Что добавить в календарь?",
        "calendar_when": "Когда это поставить в календарь?",
        "snooze_how_long": "На сколько отложить?",
        "which_done": "Какое напоминание отметить выполненным?",
        "not_caught": "Я не расслышал напоминание. Повторите, пожалуйста.",
    },
    "uz": {
        "no_title": "Nimani eslatay?",
        "when": "Qachon eslatay?",
        "which_date": "Qaysi sanani nazarda tutdingiz? Kun va oyni ayting.",
        "calendar_what": "Kalendarga nimani qo‘shay?",
        "calendar_when": "Buni kalendarga qachonga qo‘shay?",
        "snooze_how_long": "Qancha vaqtga qoldiray?",
        "which_done": "Qaysi eslatmani bajarildi deb belgilay?",
        "not_caught": "Eslatmani tushunmadim. Iltimos, yana bir bor ayting.",
    },
}


def question(key: QuestionKey, language: Language) -> str:
    return QUESTIONS[language][key]
