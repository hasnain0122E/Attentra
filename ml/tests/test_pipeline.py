"""Extract, gate, training and export on tiny in-memory data (no database)."""

from datetime import datetime, timedelta, timezone

import numpy as np
import pandas as pd
import pytest

from attentra_ml import cli
from attentra_ml.db import libpq_url
from attentra_ml.export import build_payload, validate_payload
from attentra_ml.extract import build_frame, counts, eval_frame, live_frame, prior_frame
from attentra_ml.train import gate, metrics, split, train_and_evaluate

T0 = datetime(2026, 10, 1, tzinfo=timezone.utc)
MODELS = {
    "g": {"provider": "google", "tier": "LIGHT", "active": True},
    "o": {"provider": "openai", "tier": "MID", "active": True},
    "a": {"provider": "anthropic", "tier": "HEAVY", "active": True},
    "old": {"provider": "openai", "tier": "MID", "active": False},
}


def live_row(i, model, **kw):
    r = {"created_at": T0 + timedelta(hours=i), "model_id": model, "task_type": "CODING", "complexity": "HIGH",
         "rating": None, "errored": False, "regenerated": False, "content_filtered": False, "truncated": False,
         "provider": MODELS[model]["provider"], "tier": MODELS[model]["tier"]}
    r.update(kw)
    return r


# ── extract ──

def test_live_frame_labels_bands_and_skips_errors():
    df = live_frame([
        live_row(0, "g"),
        live_row(1, "g", rating=1, complexity="LOW"),
        live_row(2, "o", truncated=True, complexity=None),
        live_row(3, "g", errored=True),  # never trained on
    ])
    assert list(df["label"]) == [0.75, 1.0, 0.4]
    assert list(df["band"]) == ["hard", "easy", "medium"]
    assert set(df["source"]) == {"live"}
    assert "g" in set(df["model_id"])  # Google kept


def test_eval_frame_pass_label_skips_failures():
    rows = [
        {"itemId": "i1", "task": "CODING", "difficulty": "hard", "modelId": "g", "success": True, "score": 4},
        {"itemId": "i1", "task": "CODING", "difficulty": "hard", "modelId": "o", "success": True, "score": 3},
        {"itemId": "i1", "task": "CODING", "difficulty": "hard", "modelId": "a", "success": False},
        {"itemId": "i2", "task": "CODING", "difficulty": "hard", "modelId": "a", "success": True},  # ungraded
    ]
    df = eval_frame(rows, MODELS, "run1")
    assert list(df["label"]) == [1.0, 0.0]
    assert list(df["score"]) == [4.0, 3.0]
    assert list(df["tier"]) == ["LIGHT", "MID"]
    assert df["item_id"].iloc[0] == "run1:i1"


def test_prior_frame_and_dedupe(tmp_path, capsys):
    prior = [{"model_id": "g", "task_type": "CODING", "difficulty": "easy", "samples": 6, "pass_rate": 0.5, "eval_run_id": "saved"},
             {"model_id": "o", "task_type": "CODING", "difficulty": "easy", "samples": 4, "pass_rate": 1.0, "eval_run_id": "saved"}]
    pf = prior_frame(prior, MODELS)
    assert list(pf["weight"]) == [6.0, 4.0] and list(pf["label"]) == [0.5, 1.0]
    # The file's run id differs from the prior's evalRunId (e.g. --save after a
    # resume): de-dup is by (model, taskType, difficulty), not run id.
    run = tmp_path / "run1"
    run.mkdir()
    (run / "results.jsonl").write_text('{"itemId":"x","task":"CODING","difficulty":"easy","modelId":"g","success":true,"score":5}\n')
    df = build_frame([live_row(0, "a")], prior, MODELS, [run])
    c = counts(df)
    assert c["bySource"] == {"eval": 2, "live": 1}
    assert c["weightBySource"] == {"eval": 5.0, "live": 1.0}  # g's prior (6) skipped, o's prior (4) kept
    assert c["priorsSkipped"] == 1
    assert "Skipped 1 ModelQualityPrior row(s)" in capsys.readouterr().err
    # No eval files (nightly CI): every prior row is used.
    assert counts(build_frame([], prior, MODELS))["priorsSkipped"] == 0


def test_libpq_url_drops_prisma_params():
    assert libpq_url("postgresql://u:p@h/db?sslmode=require&pgbouncer=true&connection_limit=1") == "postgresql://u:p@h/db?sslmode=require"


# ── gate ──

def test_gate_refuses_worse_model():
    ok, why = gate({"brier": 0.10}, {"brier": 0.12}, 500)
    assert not ok and "need ≥ 2% better" in why[0]


def test_gate_refuses_small_gain_and_small_data():
    assert not gate({"brier": 0.10}, {"brier": 0.0990}, 500)[0]  # 1% better
    ok, why = gate({"brier": 0.10}, {"brier": 0.05}, 199)
    assert not ok and "199 training rows" in why[0]
    assert not gate({"brier": None}, {"brier": None}, 500)[0]


def test_gate_accepts_clear_win():
    assert gate({"brier": 0.10}, {"brier": 0.098}, 200) == (True, [])


def test_metrics():
    m = metrics(np.array([1.0, 0.0]), np.array([0.8, 0.3]), np.array([1.0, 1.0]))
    assert m["brier"] == pytest.approx((0.04 + 0.09) / 2)
    assert m["auc"] == 1.0
    assert metrics(np.array([1.0]), np.array([0.5]), np.array([1.0]))["auc"] is None


# ── training + export ──

TASKS = ["GENERAL", "CODING", "REASONING", "WRITING", "SUMMARIZATION", "TRANSLATION", "ANALYSIS", "EXTRACTION"]


def synthetic(n_items=120, seed=0):
    """Sparse cells: each model's quality is the same across tasks and bands.

    The Google LIGHT model is excellent; the tier prior says otherwise. With
    ~4 samples per cell the baseline leans on the tier prior, while the
    candidate can share the model effect across cells.
    """
    rng = np.random.default_rng(seed)
    rows = []
    for i in range(n_items):
        task, band = TASKS[i % 8], ("easy", "medium", "hard")[(i // 8) % 3]
        for m, p in (("g", 0.95), ("o", 0.3), ("a", 0.8)):
            rows.append({"itemId": f"i{i}", "task": task, "difficulty": band, "modelId": m,
                         "success": True, "score": 5 if rng.random() < p else 2})
    return eval_frame(rows, MODELS, "syn")


def test_split_groups_items():
    df = synthetic()
    tr, va = split(df)
    assert len(va) > 0 and set(tr["item_id"]).isdisjoint(set(va["item_id"]))


def test_split_live_by_time():
    df = live_frame([live_row(i, "g") for i in range(10)])
    tr, va = split(df)
    assert tr["created_at"].max() < va["created_at"].min()


def test_candidate_beats_tier_baseline_and_exports():
    df = synthetic()
    res = train_and_evaluate(df)
    assert res.passed, res.reasons
    assert res.candidate["brier"] < res.baseline["brier"]
    payload, method = build_payload(res, MODELS, df, now=T0)
    validate_payload(payload)
    assert payload["schema"] == 1 and payload["featureVersion"] == 1 and payload["trainedAt"] == "2026-10-01T00:00:00Z"
    assert len(payload["cells"]) == 3 * 8 * 3  # active models × task types × bands (inactive left out)
    assert "old|CODING|hard" not in payload["cells"]
    g = payload["cells"]["g|CODING|hard"]
    assert g["n"] > 0 and g["p"] > payload["cells"]["o|CODING|hard"]["p"]
    assert payload["cells"]["g|CODING|hard"]["p"] > 0.8  # Google learned as good despite LIGHT tier
    assert len(set(payload["fallback"])) == 9
    assert method == "isotonic"


def test_no_real_gain_does_not_publish():
    """One dense cell per model: the baseline already has the evidence, so the
    candidate cannot be 2% better and the gate refuses it."""
    rng = np.random.default_rng(5)
    rows = [{"itemId": f"i{i}", "task": "CODING", "difficulty": "hard", "modelId": m, "success": True,
             "score": 5 if rng.random() < p else 2}
            for i in range(200) for m, p in (("g", 0.9), ("o", 0.5), ("a", 0.8))]
    res = train_and_evaluate(eval_frame(rows, MODELS, "dense"))
    assert not res.passed
    assert any("need ≥ 2% better" in r for r in res.reasons)


def test_too_little_data_does_not_publish():
    res = train_and_evaluate(synthetic(n_items=40))
    assert not res.passed
    assert any("training rows" in r for r in res.reasons)


def test_validate_payload_rejects_bad_cells():
    with pytest.raises(ValueError):
        validate_payload({"schema": 1, "cells": {"a|b|c": {"p": 1.2, "n": 1}}})
    with pytest.raises(ValueError):
        validate_payload({"schema": 2, "cells": {}})


def test_find_published(tmp_path):
    (tmp_path / "r1").mkdir()
    (tmp_path / "r1" / "published.json").write_text('{"name":"quality-model","version":4,"payload":{"schema":1,"cells":{}}}')
    assert cli.find_published(4, tmp_path)["version"] == 4
    assert cli.find_published(5, tmp_path) is None


def test_failed_eval_rows_never_become_training_rows(tmp_path):
    """EMPTY_ANSWER / TRUNCATED / provider errors in results.jsonl are skipped
    (availability or eval-setup limits, not quality) — Google rows included."""
    import json as _json

    run = tmp_path / "run7"
    run.mkdir()
    rows = [
        {"itemId": "h1", "task": "CODING", "difficulty": "hard", "modelId": "a", "success": False, "errorCode": "EMPTY_ANSWER",
         "outputTokens": 2048, "costUsd": 0.05, "score": 1},
        {"itemId": "h1", "task": "CODING", "difficulty": "hard", "modelId": "o", "success": False, "errorCode": "TRUNCATED",
         "retriedMaxTokens": 8192, "costUsd": 0.01},
        {"itemId": "h1", "task": "CODING", "difficulty": "hard", "modelId": "g", "success": False, "errorCode": "AUTHENTICATION_ERROR"},
        {"itemId": "h2", "task": "CODING", "difficulty": "hard", "modelId": "g", "success": True, "score": 5, "costUsd": 0.0001},
        {"itemId": "h2", "task": "CODING", "difficulty": "hard", "modelId": "a", "success": True, "score": 4, "retriedMaxTokens": 8192},
    ]
    (run / "results.jsonl").write_text("\n".join(_json.dumps(r) for r in rows) + "\n")
    df = build_frame([], [], MODELS, [run])
    assert len(df) == 2
    assert set(df["item_id"]) == {"run7:h2"}
    assert sorted(df["model_id"]) == ["a", "g"]  # Google kept when it answered
    assert list(df["label"]) == [1.0, 1.0]
