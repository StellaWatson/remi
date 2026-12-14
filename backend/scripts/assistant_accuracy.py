"""Print per-intent accuracy for the assistant golden phrase table.

Usage (from backend/):
    .venv/bin/python scripts/assistant_accuracy.py
"""

import sys
from pathlib import Path

BACKEND_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND_ROOT))

from tests.assistant_phrase_table import PHRASES  # noqa: E402
from tests.phrase_report import (  # noqa: E402
    evaluate_all,
    format_failures,
    format_report,
    per_intent_accuracy,
)

EXPECTED_INTENTS = [
    "create_task",
    "create_event",
    "query_agenda",
    "snooze",
    "complete",
    "unknown",
]


def main() -> int:
    results = evaluate_all(PHRASES)
    stats = per_intent_accuracy(results, EXPECTED_INTENTS)
    print(f"Phrases: {len(PHRASES)}")
    print()
    print(format_report(stats, results))
    print()
    print("Mismatches:")
    print(format_failures(results))
    return 0 if all(row.passed for row in results) else 1


if __name__ == "__main__":
    raise SystemExit(main())
