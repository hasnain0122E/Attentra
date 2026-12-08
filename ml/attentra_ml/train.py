"""Train and evaluate: Phase 4 baseline vs a gradient-boosted candidate.

Validation: live rows split by time (last 20% by created_at); eval rows
split by item (a deterministic hash of item_id, about 20%), so one prompt
never sits on both sides. Both models only see the training part.

Gate: publish only when the candidate's Brier score is at least 2% better
than the baseline's on held-out rows and there are ≥ 200 training rows.
"""

from __future__ import annotations

import hashlib
import math
from dataclasses import dataclass, field

import numpy as np
import pandas as pd

from .baseline import predict_quality

VAL_SHARE = 0.2
MIN_TRAIN_ROWS = 200
MIN_BRIER_GAIN = 0.02
TE_SMOOTHING = 10.0
TE_FOLDS = 5
GOOD = 0.75
CAT_FEATURES = ["provider", "tier", "task_type", "band", "model_id"]


# ── Split ──────────────────────────────────────────

def _hash01(text: str) -> float:
    return int(hashlib.md5(text.encode("utf8")).hexdigest()[:8], 16) / 0xFFFFFFFF


def split(df: pd.DataFrame, val_share: float = VAL_SHARE) -> tuple[pd.DataFrame, pd.DataFrame]:
    is_val = pd.Series(False, index=df.index)
    live = df[df["source"] == "live"]
    if len(live):
        cut = live["created_at"].quantile(1 - val_share)
        is_val[live.index] = live["created_at"] > cut
    ev = df[df["source"] == "eval"]
    if len(ev):
        is_val[ev.index] = ev["item_id"].astype(str).map(lambda s: _hash01(s) < val_share)
    px = df[df["source"] == "proxy"]
    if len(px):
        # Proxy items keep the public dataset's own split (in the item id,
        # "<run>:<source>:<split>:<key>"): validation/test rows are held out,
        # so a model never trains on the dataset's held-out items, and two
        # runs of the same items (e.g. judge- and code-graded) agree.
        is_val[px.index] = px["item_id"].astype(str).map(proxy_held_out)
    return df[~is_val].copy(), df[is_val].copy()


def proxy_held_out(item_id: str) -> bool:
    parts = item_id.split(":")
    return len(parts) >= 4 and parts[2] in ("validation", "test")


# ── Baseline ───────────────────────────────────────

def _wmean(g: pd.DataFrame) -> float:
    return float(np.average(g["label"], weights=g["weight"]))


def baseline_tables(train: pd.DataFrame) -> dict:
    """What the TS store would load from the training rows only."""
    ev, lv = train[train["source"].isin(["eval", "proxy"])], train[train["source"] == "live"]
    t = {"eval": {}, "live": {}, "live_band": {}}
    for (m, task, band), g in ev.groupby(["model_id", "task_type", "band"]):
        t["eval"][(m, task, band)] = {"passRate": _wmean(g), "samples": float(g["weight"].sum())}
    for (m, task), g in lv.groupby(["model_id", "task_type"]):
        t["live"][(m, task)] = {"meanQuality": _wmean(g), "samples": float(g["weight"].sum())}
    for (m, task, band), g in lv.groupby(["model_id", "task_type", "band"]):
        t["live_band"][(m, task, band)] = {"meanQuality": _wmean(g), "samples": float(g["weight"].sum())}
    return t


def baseline_predict(rows: pd.DataFrame, tables: dict) -> np.ndarray:
    out = []
    for r in rows.itertuples(index=False):
        tier = None if r.tier == "UNKNOWN" else r.tier
        out.append(predict_quality(
            tier, r.band,
            tables["eval"].get((r.model_id, r.task_type, r.band)),
            tables["live"].get((r.model_id, r.task_type)),
            tables["live_band"].get((r.model_id, r.task_type, r.band)),
        )["p"])
    return np.asarray(out, dtype=float)


# ── Candidate features ─────────────────────────────

def _te_fit(train: pd.DataFrame, keys: list[str], prior: float) -> dict:
    g = train.assign(wl=train["label"] * train["weight"]).groupby(keys)[["wl", "weight"]].sum()
    return {k: (row.wl + TE_SMOOTHING * prior) / (row.weight + TE_SMOOTHING) for k, row in g.iterrows()}


def _te_apply(df: pd.DataFrame, keys: list[str], table: dict, prior: float) -> np.ndarray:
    idx = df[keys[0]] if len(keys) == 1 else pd.Series(list(zip(*[df[k] for k in keys])), index=df.index)
    return idx.map(lambda k: table.get(k, prior)).astype(float).to_numpy()


TE_KEYS = [["model_id"], ["model_id", "task_type"], ["model_id", "task_type", "band"]]


@dataclass
class Featurizer:
    columns: list[str] = field(default_factory=list)
    prior: float = 0.75
    te_tables: list = field(default_factory=list)

    def fit_transform(self, train: pd.DataFrame) -> pd.DataFrame:
        """One-hot + out-of-fold target encodings (computed inside folds only)."""
        self.prior = _wmean(train) if len(train) else 0.75
        onehot = pd.get_dummies(train[CAT_FEATURES].astype(str), dtype=float)
        self.columns = list(onehot.columns)
        self.te_tables = [_te_fit(train, k, self.prior) for k in TE_KEYS]
        te = np.zeros((len(train), len(TE_KEYS)))
        fold = np.arange(len(train)) % TE_FOLDS
        for f in range(TE_FOLDS):
            inside, outside = train[fold != f], train[fold == f]
            if not len(outside):
                continue
            for j, keys in enumerate(TE_KEYS):
                te[fold == f, j] = _te_apply(outside, keys, _te_fit(inside, keys, self.prior), self.prior)
        return self._join(onehot, te, train.index)

    def transform(self, df: pd.DataFrame) -> pd.DataFrame:
        onehot = pd.get_dummies(df[CAT_FEATURES].astype(str), dtype=float).reindex(columns=self.columns, fill_value=0.0)
        te = np.column_stack([_te_apply(df, k, t, self.prior) for k, t in zip(TE_KEYS, self.te_tables)]) if len(df) else np.zeros((0, len(TE_KEYS)))
        return self._join(onehot, te, df.index)

    @staticmethod
    def _join(onehot: pd.DataFrame, te: np.ndarray, index) -> pd.DataFrame:
        te_df = pd.DataFrame(te, columns=[f"te_{'_'.join(k)}" for k in TE_KEYS], index=index)
        out = pd.concat([onehot.set_index(index), te_df], axis=1)
        out.columns = [c.replace(" ", "_") for c in out.columns]
        return out


class Candidate:
    """LightGBM (cross-entropy on 0–1 labels); sklearn HGB when unavailable."""

    def __init__(self, seed: int = 7):
        self.seed = seed
        self.kind = ""
        self.model = None
        self.feat = Featurizer()

    def fit(self, train: pd.DataFrame) -> "Candidate":
        X = self.feat.fit_transform(train)
        y, w = train["label"].to_numpy(), train["weight"].to_numpy()
        try:
            import lightgbm as lgb

            self.model = lgb.LGBMRegressor(
                objective="cross_entropy", n_estimators=150, learning_rate=0.03, num_leaves=7, reg_lambda=1.0,
                min_child_samples=20, subsample=0.9, subsample_freq=1, colsample_bytree=0.9,
                random_state=self.seed, verbose=-1,
            )
            self.kind = "lightgbm"
        except ImportError:
            from sklearn.ensemble import HistGradientBoostingRegressor

            self.model = HistGradientBoostingRegressor(max_iter=150, learning_rate=0.03, max_leaf_nodes=7, min_samples_leaf=20, random_state=self.seed)
            self.kind = "sklearn-hgb"
        self.model.fit(X, y, sample_weight=w)
        return self

    def predict(self, df: pd.DataFrame) -> np.ndarray:
        return np.clip(self.model.predict(self.feat.transform(df)), 0.0, 1.0)


# ── Metrics and gate ───────────────────────────────

def metrics(y: np.ndarray, p: np.ndarray, w: np.ndarray) -> dict:
    if len(y) == 0:
        return {"brier": None, "logLoss": None, "auc": None, "rows": 0}
    pc = np.clip(p, 1e-6, 1 - 1e-6)
    brier = float(np.average((p - y) ** 2, weights=w))
    ll = float(np.average(-(y * np.log(pc) + (1 - y) * np.log(1 - pc)), weights=w))
    good = (y >= GOOD).astype(int)
    auc = None
    if 0 < good.sum() < len(good):
        from sklearn.metrics import roc_auc_score

        auc = float(roc_auc_score(good, p, sample_weight=w))
    r = lambda v: None if v is None else round(v, 5)
    return {"brier": r(brier), "logLoss": r(ll), "auc": r(auc), "rows": int(len(y))}


def gate(baseline: dict, candidate: dict, train_rows: int) -> tuple[bool, list[str]]:
    """(publish?, reasons). Refuses a worse or not-clearly-better model."""
    reasons = []
    if train_rows < MIN_TRAIN_ROWS:
        reasons.append(f"only {train_rows} training rows (need ≥ {MIN_TRAIN_ROWS})")
    b, c = baseline.get("brier"), candidate.get("brier")
    if b is None or c is None or not math.isfinite(b) or not math.isfinite(c):
        reasons.append("no held-out rows to compare on")
    elif c > b * (1 - MIN_BRIER_GAIN):
        gain = (b - c) / b if b > 0 else 0.0
        reasons.append(f"candidate Brier {c:.5f} vs baseline {b:.5f} ({gain:+.1%}; need ≥ {MIN_BRIER_GAIN:.0%} better)")
    return (not reasons), reasons


@dataclass
class TrainResult:
    train: pd.DataFrame
    val: pd.DataFrame
    baseline: dict
    candidate: dict
    passed: bool
    reasons: list[str]
    model: Candidate | None
    val_pred: np.ndarray


def train_and_evaluate(df: pd.DataFrame, seed: int = 7) -> TrainResult:
    train, val = split(df)
    empty = {"brier": None, "logLoss": None, "auc": None, "rows": 0}
    base, cand = dict(empty), dict(empty)
    model, pred, notes = None, np.zeros(0), []
    if len(train):
        try:
            model = Candidate(seed).fit(train)
        except Exception as e:  # tiny or degenerate data
            notes.append(f"candidate could not be trained: {e}")
    else:
        notes.append("no training data")
    if len(val):
        y, w = val["label"].to_numpy(), val["weight"].to_numpy()
        base = metrics(y, baseline_predict(val, baseline_tables(train)), w)
        if model is not None:
            pred = model.predict(val)
            cand = metrics(y, pred, w)
    passed, reasons = gate(base, cand, len(train))
    reasons += notes
    passed = passed and model is not None
    return TrainResult(train, val, base, cand, passed, reasons, model, pred)
