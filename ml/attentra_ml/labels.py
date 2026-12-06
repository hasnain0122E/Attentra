"""Quality label: port of computeOutcomeQuality (src/lib/outcomes/signals.ts).

Kept in step with the TypeScript function by a shared fixture
(tests/fixtures/outcome_quality_cases.json) checked by pytest and Vitest.
"""

from __future__ import annotations

from typing import Any, Mapping

IMPLICIT_QUALITY = {
    "errored": 0.0,
    "regenerated": 0.2,
    "contentFiltered": 0.3,
    "truncated": 0.4,
    "accepted": 0.75,
}


def _get(row: Mapping[str, Any], camel: str, snake: str) -> Any:
    if camel in row:
        return row[camel]
    return row.get(snake)


def outcome_quality(row: Mapping[str, Any]) -> float:
    """0–1 quality label. Explicit ratings win; else the worst implicit signal.

    Fallback use is not a penalty (it says the primary failed, not that the
    executed model's answer was bad). Accepts camelCase or snake_case keys.
    """
    rating = row.get("rating")
    if rating == 1:
        return 1.0
    if rating == -1:
        return 0.0
    if row.get("errored"):
        return IMPLICIT_QUALITY["errored"]
    if row.get("regenerated"):
        return IMPLICIT_QUALITY["regenerated"]
    if _get(row, "contentFiltered", "content_filtered"):
        return IMPLICIT_QUALITY["contentFiltered"]
    if row.get("truncated"):
        return IMPLICIT_QUALITY["truncated"]
    return IMPLICIT_QUALITY["accepted"]
