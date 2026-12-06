# Attentra ML: nightly quality-model training (routing step 6)

Python trains offline; TypeScript serves. This package learns how good each
model is per task type and difficulty band, from logged outcomes and eval
results, and publishes a **lookup table** to `RoutingArtifact` name
`quality-model`. The router loads that table only when
`ROUTING_QUALITY_ARTIFACT=on`. No Python runs on the request path, and no
model binary is shipped.

## Setup

```bash
python -m venv ml/.venv
# Windows: ml\.venv\Scripts\activate    macOS/Linux: source ml/.venv/bin/activate
pip install -r ml/requirements.txt
```

`DATABASE_URL` is read from the environment, then `.env`, then `.env.local`
(which wins). Prisma-only URL parameters (`pgbouncer`, `connection_limit`, …)
are dropped before connecting.

## Commands (run from `ml/`)

```bash
cd ml
python -m attentra_ml.cli extract                       # row counts
python -m attentra_ml.cli train --evals ../reports/evals/*   # train + report, never publishes
python -m attentra_ml.cli publish --evals ../reports/evals/* # publish only if the gate passes
python -m attentra_ml.cli rollback --to 3               # republish v3's payload as a new version
pytest tests                                            # from ml/, or `pytest ml/tests` from the root
```

Every command takes `--dry-run` (no database writes), `--days N` (live
window, default 90) and `--evals <results.jsonl or run folder ...>`.
Reports go to `ml/reports/<timestamp>/`: `report.md`, `metrics.json`,
`payload.json`, and `published.json` when a version was written (rollback
uses these only as a fallback; the nightly job uploads them as build artifacts).

## Files

| File | Purpose |
|---|---|
| `attentra_ml/labels.py` | `outcome_quality`: port of `computeOutcomeQuality` (the 0–1 label) |
| `attentra_ml/baseline.py` | Port of the Phase 4 `predictQuality` (tier prior + eval + live) |
| `attentra_ml/extract.py` | Read-only extraction: successful outcomes (errored rows never read), `ModelQualityPrior`, eval files |
| `attentra_ml/train.py` | Split (live by time, eval by item), baseline vs LightGBM candidate, metrics, gate |
| `attentra_ml/export.py` | Isotonic calibration, lookup-table payload, versioned upsert to `RoutingArtifact` |
| `attentra_ml/cli.py` | The commands above |
| `attentra_ml/db.py` | Env loading, connection, git sha |
| `tests/` | pytest; `fixtures/` are shared with Vitest (`src/__tests__/ml/parity.test.ts`) |

## Rules the trainer follows

- **Errors are not low quality.** Errored requests and failed eval answers
  are never training rows; Google/Gemini models are never excluded.
- **Never publish a worse model.** Publish only when the candidate's Brier
  score on held-out rows is ≥ 2% better than the Phase 4 baseline's *and*
  there are ≥ 200 training rows. Otherwise the report says why and the
  command exits 0.
- **Versioned.** Each publish is `version + 1` in one transaction;
  `metrics.previous` records the replaced version and `trainedAt`. The same
  transaction writes a history row `quality-model@v<N>` and keeps the newest
  20. `rollback --to <v>` reads that row from the database (falling back to
  a local `published.json` only if it is gone), so versions published by the
  nightly Action can be rolled back from any machine. Exit codes: rollback
  0 on success or `--dry-run`, 1 on any refusal; publish 1 if the database
  write fails; a failed gate is 0.
- **No double counting.** With `--evals`, `ModelQualityPrior` rows for any
  (model, taskType, difficulty) the files cover are skipped (the count is
  logged and in the report). The nightly CI has no local eval files, so its
  training rows come only from `ModelQualityPrior` plus live outcomes.

## Payload

```json
{ "schema": 1, "trainedAt": "...", "featureVersion": 1,
  "cells": { "<modelId>|<taskType>|<band>": { "p": 0.81, "n": 37 } },
  "fallback": { "<tier>|<band>": 0.7 } }
```

`n` is the weighted number of training rows in that cell (TypeScript uses
`min(n, 50)` as the prior's pseudo-count; `n = 0` cells are ignored).

## Nightly job

`.github/workflows/ml-nightly.yml` runs at 21:00 UTC (02:00 Pakistan time)
and on manual dispatch: tests, then `publish`, then uploads `ml/reports/`.

Add the secret once: GitHub → your repo → **Settings → Secrets and variables
→ Actions → New repository secret**, name `ML_DATABASE_URL`, value your
database connection string (a read/write role is needed for publish). Until
it exists, the job prints a message and succeeds without training.

Run it by hand: **Actions → ML nightly retraining → Run workflow**.
