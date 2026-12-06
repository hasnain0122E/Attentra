"""Export the trained model as a lookup table and publish it.

The model binary never leaves Python. TypeScript gets, for every active
model × task type × band, a calibrated p and an effective sample size n
(weighted training rows in that cell; 0 means TS ignores the cell).
Calibration: isotonic regression fitted on the validation fold.
"""

from __future__ import annotations

import json
import uuid
from datetime import datetime, timezone

import numpy as np
import pandas as pd

from .baseline import round4
from .extract import BANDS

SCHEMA = 1
FEATURE_VERSION = 1
ARTIFACT_NAME = "quality-model"
MIN_CALIBRATION_ROWS = 20
TASK_TYPES = ["GENERAL", "CODING", "REASONING", "WRITING", "SUMMARIZATION", "TRANSLATION", "ANALYSIS", "EXTRACTION"]


class Calibrator:
    def __init__(self):
        self.iso = None

    def fit(self, raw: np.ndarray, y: np.ndarray, w: np.ndarray) -> "Calibrator":
        if len(raw) >= MIN_CALIBRATION_ROWS and len(np.unique(raw)) > 1:
            from sklearn.isotonic import IsotonicRegression

            self.iso = IsotonicRegression(y_min=0.0, y_max=1.0, out_of_bounds="clip").fit(raw, y, sample_weight=w)
        return self

    def __call__(self, raw: np.ndarray) -> np.ndarray:
        return np.clip(self.iso.predict(raw) if self.iso is not None else raw, 0.0, 1.0)

    @property
    def method(self) -> str:
        return "isotonic" if self.iso is not None else "none (too few validation rows)"


def build_payload(result, models: dict[str, dict], df: pd.DataFrame, now: datetime | None = None) -> tuple[dict, str]:
    """(payload, calibration method)."""
    cal = Calibrator().fit(result.val_pred, result.val["label"].to_numpy(), result.val["weight"].to_numpy())
    active = [(mid, m) for mid, m in models.items() if m.get("active", True)]
    tasks = sorted(set(TASK_TYPES) | set(df["task_type"].dropna().astype(str)))
    grid = pd.DataFrame(
        [
            {"model_id": mid, "provider": m.get("provider") or "unknown", "tier": m.get("tier") or "UNKNOWN", "task_type": t, "band": b}
            for mid, m in active for t in tasks for b in BANDS
        ],
        columns=["model_id", "provider", "tier", "task_type", "band"],
    )
    n_by_cell = df.groupby(["model_id", "task_type", "band"])["weight"].sum().to_dict() if len(df) else {}
    cells = {}
    if len(grid):
        p = cal(result.model.predict(grid))
        for row, pi in zip(grid.itertuples(index=False), p):
            n = int(round(n_by_cell.get((row.model_id, row.task_type, row.band), 0.0)))
            cells[f"{row.model_id}|{row.task_type}|{row.band}"] = {"p": round4(float(pi)), "n": n}
    fallback = {}
    if len(df):
        for (tier, band), g in df.groupby(["tier", "band"]):
            fallback[f"{tier}|{band}"] = round4(float(np.average(g["label"], weights=g["weight"])))
    payload = {
        "schema": SCHEMA,
        "trainedAt": (now or datetime.now(timezone.utc)).isoformat().replace("+00:00", "Z"),
        "featureVersion": FEATURE_VERSION,
        "cells": cells,
        "fallback": fallback,
    }
    return payload, cal.method


def validate_payload(payload: dict) -> None:
    """Same rules as the TS loader; raises ValueError."""
    if payload.get("schema") != SCHEMA or not isinstance(payload.get("cells"), dict):
        raise ValueError("bad schema or cells")
    for key, c in payload["cells"].items():
        if len(key.split("|")) != 3:
            raise ValueError(f"bad key {key}")
        if not (0.0 <= c["p"] <= 1.0) or c["n"] < 0:
            raise ValueError(f"bad cell {key}")


def write_artifact(conn, payload: dict, metrics: dict) -> int:
    """Upsert RoutingArtifact 'quality-model' at version + 1 in one transaction.

    The previous version and trainedAt go into metrics.previous so the
    payload can be restored (rollback) from the local report of that run.
    """
    validate_payload(payload)
    with conn.transaction():
        with conn.cursor() as cur:
            cur.execute('SELECT version, payload FROM "RoutingArtifact" WHERE name = %s FOR UPDATE', (ARTIFACT_NAME,))
            row = cur.fetchone()
            if row:
                prev_version, prev_payload = row
                prev = {"version": prev_version, "trainedAt": (prev_payload or {}).get("trainedAt")}
                version = prev_version + 1
                cur.execute(
                    'UPDATE "RoutingArtifact" SET version = %s, payload = %s::jsonb, metrics = %s::jsonb, "updatedAt" = now() WHERE name = %s',
                    (version, json.dumps(payload), json.dumps({**metrics, "previous": prev}), ARTIFACT_NAME),
                )
            else:
                version = 1
                cur.execute(
                    'INSERT INTO "RoutingArtifact" (id, name, version, payload, metrics, "createdAt", "updatedAt") '
                    "VALUES (%s, %s, 1, %s::jsonb, %s::jsonb, now(), now())",
                    (f"qm_{uuid.uuid4().hex}", ARTIFACT_NAME, json.dumps(payload), json.dumps({**metrics, "previous": None})),
                )
    return version


def current_version(conn) -> int | None:
    with conn.cursor() as cur:
        cur.execute('SELECT version FROM "RoutingArtifact" WHERE name = %s', (ARTIFACT_NAME,))
        row = cur.fetchone()
    return row[0] if row else None
