"""Notification wording in the app's three languages.

Task titles and names are the user's own text: they are shown by the phone's
notification system only, never sent to the LLM or written to logs.
"""

from typing import Literal

Language = Literal["en", "ru", "uz"]
LANGUAGES: tuple[Language, ...] = ("en", "ru", "uz")

TEXT: dict[str, dict[str, str]] = {
    "en": {
        "task_body": "Reminder from Remi. Tap and Remi will say it.",
        "task_speak": "It's time: {title}",
        "birthday_title": "🎂 Today is {name}'s birthday!",
        "birthday_body": "Don't forget to wish them a happy birthday.",
        "my_birthday_title": "🎉 Happy birthday{name}!",
        "my_birthday_body": "Remi wishes you a wonderful day.",
        "test_title": "🔔 Reminders are on",
        "test_body": "This is how Remi will remind you.",
    },
    "ru": {
        "task_body": "Напоминание от Реми. Нажмите, и Реми скажет его вслух.",
        "task_speak": "Пора: {title}",
        "birthday_title": "🎂 Сегодня день рождения: {name}!",
        "birthday_body": "Не забудьте поздравить.",
        "my_birthday_title": "🎉 С днём рождения{name}!",
        "my_birthday_body": "Реми желает вам чудесного дня.",
        "test_title": "🔔 Напоминания включены",
        "test_body": "Так Реми будет вам напоминать.",
    },
    "uz": {
        "task_body": "Remidan eslatma. Bosing, Remi uni aytib beradi.",
        "task_speak": "Vaqt bo'ldi: {title}",
        "birthday_title": "🎂 Bugun tug'ilgan kun: {name}!",
        "birthday_body": "Tabriklashni unutmang.",
        "my_birthday_title": "🎉 Tug'ilgan kuningiz bilan{name}!",
        "my_birthday_body": "Remi sizga ajoyib kun tilaydi.",
        "test_title": "🔔 Eslatmalar yoqildi",
        "test_body": "Remi sizga shunday eslatadi.",
    },
}


def text(language: str, key: str, **values: str) -> str:
    """The wording for `key` in `language` (English when the language is unknown)."""
    table = TEXT.get(language, TEXT["en"])
    return table[key].format(**values)
