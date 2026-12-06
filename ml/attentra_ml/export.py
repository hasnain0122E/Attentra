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


HISTORY_KEEP = 20


def history_name(version: int) -> str:
    """History rows sit next to the live row; TypeScript only reads ARTIFACT_NAME."""
    return f"{ARTIFACT_NAME}@v{version}"


class SqlStore:
    """RoutingArtifact access through a psycopg connection (one transaction per call site)."""

    def __init__(self, conn):
        self.conn = conn

    def transaction(self):
        return self.conn.transaction()

    def get(self, name: str, lock: bool = False):
        with self.conn.cursor() as cur:
            cur.execute(
                'SELECT version, payload, metrics FROM "RoutingArtifact" WHERE name = %s' + (" FOR UPDATE" if lock else ""),
                (name,),
            )
            row = cur.fetchone()
        return None if row is None else {"version": row[0], "payload": row[1], "metrics": row[2]}

    def upsert(self, name: str, version: int, payload: dict, metrics: dict) -> None:
        with self.conn.cursor() as cur:
            cur.execute(
                'INSERT INTO "RoutingArtifact" (id, name, version, payload, metrics, "createdAt", "updatedAt") '
                "VALUES (%s, %s, %s, %s::jsonb, %s::jsonb, now(), now()) "
                'ON CONFLICT (name) DO UPDATE SET version = EXCLUDED.version, payload = EXCLUDED.payload, '
                'metrics = EXCLUDED.metrics, "updatedAt" = now()',
                (f"qm_{uuid.uuid4().hex}", name, version, json.dumps(payload), json.dumps(metrics)),
            )

    def prune_history(self, keep: int) -> int:
        """Delete all but the newest `keep` history rows; returns how many went."""
        with self.conn.cursor() as cur:
            cur.execute(
                'DELETE FROM "RoutingArtifact" WHERE name LIKE %s AND name NOT IN ('
                '  SELECT name FROM "RoutingArtifact" WHERE name LIKE %s ORDER BY version DESC LIMIT %s)',
                (f"{ARTIFACT_NAME}@v%", f"{ARTIFACT_NAME}@v%", keep),
            )
            return cur.rowcount or 0


def write_artifact(store, payload: dict, metrics: dict) -> int:
    """Publish a payload as the live row at version + 1, in one transaction.

    Same transaction: a history row "quality-model@v<N>" with the same
    payload and metrics (so any machine can roll back), and pruning to the
    newest HISTORY_KEEP history rows. metrics.previous records the replaced
    live version and its trainedAt. Accepts a connection or a store.
    """
    validate_payload(payload)
    if not hasattr(store, "upsert"):
        store = SqlStore(store)
    with store.transaction():
        live = store.get(ARTIFACT_NAME, lock=True)
        if live:
            prev = {"version": live["version"], "trainedAt": (live["payload"] or {}).get("trainedAt")}
            version = live["version"] + 1
        else:
            prev, version = None, 1
        full = {**metrics, "previous": prev}
        store.upsert(ARTIFACT_NAME, version, payload, full)
        store.upsert(history_name(version), version, payload, full)
        store.prune_history(HISTORY_KEEP)
    return version


def read_history(store, version: int):
    if not hasattr(store, "upsert"):
        store = SqlStore(store)
    return store.get(history_name(version))


def current_version(conn) -> int | None:
    with conn.cursor() as cur:
        cur.execute('SELECT version FROM "RoutingArtifact" WHERE name = %s', (ARTIFACT_NAME,))
        row = cur.fetchone()
    return row[0] if row else None
