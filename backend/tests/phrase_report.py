"""Shared evaluator for the golden phrase table (tests + report script)."""

from dataclasses import dataclass, field
from typing import Any

from app.assistant.rules import parse_with_rules
from app.assistant.schemas import InterpretRequest

CLEAR_CONFIDENCE = 0.9


@dataclass
class PhraseResult:
    text: str
    expected_intent: str
    actual_intent: str
    confidence: float
    failures: list[str] = field(default_factory=list)

    @property
    def passed(self) -> bool:
        return not self.failures


def _render(value: Any) -> str:
    return "<none>" if value is None else str(value)


def evaluate_case(case: dict[str, Any]) -> PhraseResult:
    request = InterpretRequest(
        text=case["text"], timezone=case["timezone"], now=case["now"]
    )
    result = parse_with_rules(request)
    failures: list[str] = []

    if result.intent != case["intent"]:
        failures.append(f"intent={result.intent} expected {case['intent']}")

    task = result.task
    event = result.event
    agenda = result.agenda_query
    action = result.task_action

    if case["title"] is not None:
        actual_title = (task.title if task else None) or (event.title if event else None)
        if actual_title is None or actual_title.lower() != case["title"].lower():
            failures.append(f"title={_render(actual_title)} expected {case['title']}")

    if case["title_contains"] is not None:
        actual_title = ((task.title if task else None) or (event.title if event else "") or "")
        if case["title_contains"].lower() not in actual_title.lower():
            failures.append(
                f"title={_render(actual_title)} missing {case['title_contains']}"
            )

    if case["due_at"] is not None:
        actual_due = (task.due_at if task else None) or (event.start if event else None)
        if actual_due != case["due_at"]:
            failures.append(f"due_at={_render(actual_due)} expected {case['due_at']}")

    if case["rrule"] is not None:
        actual_rule = task.repeat_rule if task else None
        if actual_rule != case["rrule"]:
            failures.append(f"rrule={_render(actual_rule)} expected {case['rrule']}")

    if case["agenda_from"] is not None:
        actual_from = agenda.from_utc if agenda else None
        if actual_from != case["agenda_from"]:
            failures.append(f"agenda_from={_render(actual_from)} expected {case['agenda_from']}")

    if case["agenda_to"] is not None:
        actual_to = agenda.to_utc if agenda else None
        if actual_to != case["agenda_to"]:
            failures.append(f"agenda_to={_render(actual_to)} expected {case['agenda_to']}")

    if case["snooze_minutes"] is not None:
        actual_minutes = action.snooze_minutes if action else None
        if actual_minutes != case["snooze_minutes"]:
            failures.append(
                f"snooze_minutes={_render(actual_minutes)} expected {case['snooze_minutes']}"
            )

    if case["target_query"] is not None:
        actual_target = (action.target_query if action else None) or ""
        if case["target_query"].lower() not in actual_target.lower():
            failures.append(
                f"target_query={_render(actual_target)} missing {case['target_query']}"
            )

    if case["low_confidence"]:
        if result.confidence >= CLEAR_CONFIDENCE:
            failures.append(
                f"confidence={result.confidence:.2f} expected below {CLEAR_CONFIDENCE}"
            )
    elif case["intent"] == "unknown":
        # Unknown intents are always reported as low confidence by design.
        if result.confidence >= CLEAR_CONFIDENCE:
            failures.append(
                f"confidence={result.confidence:.2f} expected below {CLEAR_CONFIDENCE}"
            )
    elif result.confidence < CLEAR_CONFIDENCE:
        failures.append(
            f"confidence={result.confidence:.2f} expected at least {CLEAR_CONFIDENCE}"
        )

    return PhraseResult(
        text=case["text"],
        expected_intent=case["intent"],
        actual_intent=result.intent,
        confidence=result.confidence,
        failures=failures,
    )


def evaluate_all(cases: list[dict[str, Any]]) -> list[PhraseResult]:
    return [evaluate_case(case) for case in cases]


def per_intent_accuracy(
    results: list[PhraseResult], expected_intents: list[str]
) -> dict[str, tuple[int, int]]:
    """Return {intent: (passed, total)} in the table's declared intent order."""
    stats: dict[str, tuple[int, int]] = {}
    for intent in expected_intents:
        relevant = [row for row in results if row.expected_intent == intent]
        stats[intent] = (sum(row.passed for row in relevant), len(relevant))
    return stats


def format_report(
    stats: dict[str, tuple[int, int]], results: list[PhraseResult]
) -> str:
    lines = ["| Intent | Passed | Total | Accuracy |", "| --- | --- | --- | --- |"]
    total_passed = total = 0
    for intent, (passed, count) in stats.items():
        total_passed += passed
        total += count
        accuracy = 100.0 * passed / count if count else 0.0
        lines.append(f"| {intent} | {passed} | {count} | {accuracy:.1f}% |")
    overall = 100.0 * total_passed / total if total else 0.0
    lines.append(f"| **overall** | **{total_passed}** | **{total}** | **{overall:.1f}%** |")
    return "\n".join(lines)


def format_failures(results: list[PhraseResult]) -> str:
    failures = [row for row in results if not row.passed]
    if not failures:
        return "No mismatches."
    lines = []
    for row in failures:
        lines.append(f"- {row.text!r}: " + "; ".join(row.failures))
    return "\n".join(lines)
