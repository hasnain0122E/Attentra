"""Phase 4 baseline: port of predictQuality (src/lib/routing/quality.ts).

Tier prior (pseudo-count 5) + eval evidence (passRate × samples) + live
evidence (band-level at ≥ 10 samples, else task-level; capped at 200).
Parity with TypeScript: tests/fixtures/predict_quality_cases.json.
"""

from __future__ import annotations

import math
from typing import Mapping, Optional

TIER_PRIOR_WEIGHT = 5
LIVE_SAMPLE_CAP = 200
BAND_MIN_SAMPLES = 10

TIER_PRIORS = {
    "LIGHT": {"easy": 0.8, "medium": 0.6, "hard": 0.4},
    "MID": {"easy": 0.88, "medium": 0.75, "hard": 0.58},
    "HEAVY": {"easy": 0.93, "medium": 0.85, "hard": 0.75},
}
UNKNOWN_TIER_PRIOR = {"easy": 0.8, "medium": 0.65, "hard": 0.5}


def round4(x: float) -> float:
    """JavaScript Math.round(x * 1e4) / 1e4 (half up, not banker's)."""
    return math.floor(x * 10_000 + 0.5) / 10_000


def _usable(e: Optional[Mapping[str, float]], key: str) -> bool:
    return bool(e) and e["samples"] > 0 and math.isfinite(e[key])


def predict_quality(
    tier: Optional[str],
    band: str,
    eval_entry: Optional[Mapping[str, float]] = None,
    live: Optional[Mapping[str, float]] = None,
    live_band: Optional[Mapping[str, float]] = None,
) -> dict:
    """Returns {"p", "samples", "sources"} exactly like the TS function."""
    prior = TIER_PRIORS.get(tier.upper()) if tier else None
    prior = prior or UNKNOWN_TIER_PRIOR
    num = prior[band] * TIER_PRIOR_WEIGHT
    den = float(TIER_PRIOR_WEIGHT)
    samples = 0
    sources = ["tier"]

    if _usable(eval_entry, "passRate"):
        num += eval_entry["passRate"] * eval_entry["samples"]
        den += eval_entry["samples"]
        samples += eval_entry["samples"]
        sources.append(f"eval:{_fmt(eval_entry['samples'])}")

    chosen = None
    if _usable(live_band, "meanQuality") and live_band["samples"] >= BAND_MIN_SAMPLES:
        n = min(live_band["samples"], LIVE_SAMPLE_CAP)
        chosen = (live_band["meanQuality"], n, f"live-band:{_fmt(n)}")
    elif _usable(live, "meanQuality"):
        n = min(live["samples"], LIVE_SAMPLE_CAP)
        chosen = (live["meanQuality"], n, f"live:{_fmt(n)}")
    if chosen:
        q, n, src = chosen
        num += q * n
        den += n
        samples += n
        sources.append(src)

    return {"p": round4(num / den), "samples": samples, "sources": sources}


def _fmt(n: float) -> str:
    return str(int(n)) if float(n).is_integer() else str(n)
