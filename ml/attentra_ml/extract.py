"""Read-only extraction of the training frame.

Sources:
  live  successful RequestOutcome rows (errored = false, executed model
        known) of the last N days, joined to Model. Errored rows are never
        read: errors are availability (fallback handles them), not quality.
  eval  results.jsonl answers from local eval runs (--evals): label
        1 if score >= 4 else 0; failed answers are skipped for the same
        reason. ModelQualityPrior rows are added as aggregate eval rows
        (label = passRate, weight = samples), except for any
        (model, taskType, difficulty) the --evals files already cover, so
        an eval saved with --save is not counted twice. The nightly CI has
        no local eval files: there, rows come from priors + live only.
  proxy results.jsonl lines imported from public datasets (source
        "proxy:<name>", npm run proxy:import). Same labels as eval rows,
        but their own source, so they can be included, excluded or used
        alone (--proxy) and never reach a published artifact unless
        publish is given --allow-proxy.

Frame columns: source, model_id, provider, tier, task_type, band, label,
weight, created_at, item_id, score.
"""

from __future__ import annotations

import json
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Iterable, Mapping

import pandas as pd

from .labels import outcome_quality

COLUMNS = ["source", "model_id", "provider", "tier", "task_type", "band", "label", "weight", "created_at", "item_id", "score"]
COMPLEXITY_TO_BAND = {"LOW": "easy", "MEDIUM": "medium", "HIGH": "hard"}
BANDS = ("easy", "medium", "hard")
PASS_SCORE = 4

LIVE_SQL = """
SELECT o."createdAt" AS created_at, o."executedModelId" AS model_id, o."taskType" AS task_type,
       o."complexity"::text AS complexity, o.rating, o.errored, o.regenerated,
       o."contentFiltered" AS content_filtered, o.truncated,
       m."providerId" AS provider, m.tier::text AS tier,
       (o."requestId" LIKE 'syn\\_%%') AS synthetic
FROM "RequestOutcome" o
JOIN "Model" m ON m.id = o."executedModelId"
WHERE o.errored = false
  AND o."executedModelId" IS NOT NULL
  AND o."taskType" IS NOT NULL
  AND o."createdAt" >= now() - make_interval(days => %s)
"""

PRIOR_SQL = """
SELECT "modelId" AS model_id, "taskType" AS task_type, difficulty, samples, "passRate" AS pass_rate,
       "evalRunId" AS eval_run_id, "updatedAt" AS updated_at
FROM "ModelQualityPrior"
"""

MODELS_SQL = """
SELECT id, "providerId" AS provider, "modelIdentifier" AS model_identifier, tier::text AS tier, active
FROM "Model"
"""


def _frame(rows: list[dict]) -> pd.DataFrame:
    df = pd.DataFrame(rows, columns=COLUMNS)
    df["label"] = df["label"].astype(float)
    df["weight"] = df["weight"].astype(float)
    df["score"] = pd.to_numeric(df["score"], errors="coerce").astype(float)
    df["created_at"] = pd.to_datetime(df["created_at"], utc=True)
    return df


def live_frame(rows: Iterable[Mapping]) -> pd.DataFrame:
    out = []
    for r in rows:
        if r.get("errored") or not r.get("model_id") or not r.get("task_type"):
            continue  # never train on errors
        out.append({
            "source": "live",
            "model_id": r["model_id"],
            "provider": r.get("provider") or "unknown",
            "tier": r.get("tier") or "UNKNOWN",
            "task_type": r["task_type"],
            "band": COMPLEXITY_TO_BAND.get(r.get("complexity") or "", "medium"),
            "label": outcome_quality(r),
            "weight": 1.0,
            "created_at": r["created_at"],
            "item_id": None,
            "score": None,
        })
    return _frame(out)


def is_proxy(r: Mapping) -> bool:
    return str(r.get("source") or "").startswith("proxy:")


def eval_frame(results: Iterable[Mapping], models: Mapping[str, Mapping], run_id: str = "") -> pd.DataFrame:
    """results.jsonl lines → rows. Failed or ungraded answers are skipped.
    Proxy lines get source "proxy" (and their own tier when the model is unknown)."""
    out = []
    for r in results:
        if not r.get("success") or r.get("score") is None or r.get("difficulty") not in BANDS:
            continue
        m = models.get(r["modelId"], {})
        out.append({
            "source": "proxy" if is_proxy(r) else "eval",
            "model_id": r["modelId"],
            "provider": m.get("provider") or r.get("providerId") or "unknown",
            "tier": m.get("tier") or (r.get("tier") if is_proxy(r) else None) or "UNKNOWN",
            "task_type": r["task"],
            "band": r["difficulty"],
            "label": 1.0 if float(r["score"]) >= PASS_SCORE else 0.0,
            "weight": 1.0,
            "created_at": r.get("createdAt") or datetime.now(timezone.utc),
            "item_id": f"{run_id}:{r['itemId']}",
            "score": float(r["score"]),
        })
    return _frame(out)


def prior_frame(rows: Iterable[Mapping], models: Mapping[str, Mapping], covered: set[tuple] = frozenset()) -> pd.DataFrame:
    """ModelQualityPrior rows; rows whose (model, taskType, difficulty) is in
    `covered` (already in the --evals files) are skipped. The count of skipped
    rows is in .attrs["skipped"]."""
    out = []
    skipped = 0
    for r in rows:
        if (r["model_id"], r["task_type"], r["difficulty"]) in covered:
            skipped += 1
            continue
        if r["difficulty"] not in BANDS or not r["samples"]:
            continue
        m = models.get(r["model_id"], {})
        out.append({
            "source": "eval",
            "model_id": r["model_id"],
            "provider": m.get("provider") or "unknown",
            "tier": m.get("tier") or "UNKNOWN",
            "task_type": r["task_type"],
            "band": r["difficulty"],
            "label": float(r["pass_rate"]),
            "weight": float(r["samples"]),
            "created_at": r.get("updated_at") or datetime.now(timezone.utc),
            "item_id": f"prior:{r['model_id']}|{r['task_type']}|{r['difficulty']}",
            "score": None,
        })
    df = _frame(out)
    df.attrs["skipped"] = skipped
    return df


def read_eval_file(path: str | Path) -> tuple[str, list[dict]]:
    """(runId, rows) for one results.jsonl; runId is its folder name."""
    p = Path(path)
    if p.is_dir():
        p = p / "results.jsonl"
    rows = [json.loads(line) for line in p.read_text(encoding="utf8").splitlines() if line.strip()]
    return p.parent.name, rows


def build_frame(live_rows, prior_rows, models: Mapping[str, Mapping], eval_files: Iterable[str | Path] = ()) -> pd.DataFrame:
    frames = [live_frame(live_rows)]
    covered: set[tuple] = set()
    for f in eval_files:
        run_id, rows = read_eval_file(f)
        ef = eval_frame(rows, models, run_id)
        covered |= set(zip(ef["model_id"], ef["task_type"], ef["band"]))
        frames.append(ef)
    pf = prior_frame(prior_rows, models, covered)
    skipped = pf.attrs.get("skipped", 0)
    if covered:
        print(f"Skipped {skipped} ModelQualityPrior row(s) already covered by --evals files.", file=sys.stderr)
    frames.append(pf)
    frames = [f for f in frames if len(f)]
    df = pd.concat(frames, ignore_index=True) if frames else _frame([])
    df.attrs["priorsSkipped"] = skipped
    return df


def fetch(conn, days: int = 90) -> tuple[list[dict], list[dict], dict[str, dict]]:
    """(live rows, prior rows, models by id) from the database, read-only."""
    from psycopg.rows import dict_row

    with conn.cursor(row_factory=dict_row) as cur:
        cur.execute(LIVE_SQL, (days,))
        live = cur.fetchall()
        cur.execute(PRIOR_SQL)
        priors = cur.fetchall()
        cur.execute(MODELS_SQL)
        models = {m["id"]: m for m in cur.fetchall()}
    return live, priors, models


SYNTHETIC_MODES = ("include", "exclude", "only")
PROXY_MODES = ("include", "exclude", "only")


def filter_proxy(df: pd.DataFrame, mode: str = "include") -> pd.DataFrame:
    """Keep frame rows per mode: proxy rows (source "proxy") included, excluded or alone."""
    if mode not in PROXY_MODES:
        raise ValueError(f"proxy mode must be one of {PROXY_MODES}")
    if mode == "include" or not len(df):
        return df
    keep = (df["source"] == "proxy") if mode == "only" else (df["source"] != "proxy")
    out = df[keep].copy()
    out.attrs.update(df.attrs)
    return out


def filter_synthetic(rows: Iterable[Mapping], mode: str = "include") -> tuple[list[Mapping], dict]:
    """Keep live rows per mode; synthetic rows have request ids "syn_..." (step 9).

    Returns the kept rows and the real/synthetic split of all rows.
    """
    if mode not in SYNTHETIC_MODES:
        raise ValueError(f"synthetic mode must be one of {SYNTHETIC_MODES}")
    rows = list(rows)
    synth = [r for r in rows if r.get("synthetic")]
    split = {"real": len(rows) - len(synth), "synthetic": len(synth), "mode": mode}
    if mode == "include":
        return rows, split
    keep_synth = mode == "only"
    return [r for r in rows if bool(r.get("synthetic")) == keep_synth], split


def counts(df: pd.DataFrame) -> dict:
    return {
        "rows": int(len(df)),
        "bySource": {k: int(v) for k, v in df["source"].value_counts().items()} if len(df) else {},
        "weightBySource": {k: round(float(v), 1) for k, v in df.groupby("source")["weight"].sum().items()} if len(df) else {},
        "models": int(df["model_id"].nunique()) if len(df) else 0,
        "priorsSkipped": int(df.attrs.get("priorsSkipped", 0)),
        "liveSplit": df.attrs.get("liveSplit", {}),
    }
