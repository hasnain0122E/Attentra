"""python -m attentra_ml.cli <extract|train|publish|rollback> [--dry-run]

  extract              print row counts
  train                train + evaluate; write ml/reports/<ts>/ (never publishes)
  publish              train; write the artifact only if the gate passes
  rollback --to <v>    republish the payload of version v from a local report

--dry-run: no database writes (reads still happen).
"""

from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

from . import db
from .extract import build_frame, counts, fetch
from .export import ARTIFACT_NAME, build_payload, current_version, validate_payload, write_artifact
from .train import MIN_BRIER_GAIN, MIN_TRAIN_ROWS, train_and_evaluate

REPORTS = Path(__file__).resolve().parents[1] / "reports"


def _load(args):
    with db.connect(read_only=True) as conn:
        live, priors, models = fetch(conn, args.days)
    df = build_frame(live, priors, models, args.evals or [])
    return df, models


def _report_dir() -> Path:
    d = REPORTS / datetime.now(timezone.utc).strftime("%Y-%m-%dT%H-%M-%SZ")
    d.mkdir(parents=True, exist_ok=True)
    return d


def render_report(c: dict, result, published: str, calibration: str, model_kind: str) -> str:
    def row(name, m):
        f = lambda v: "n/a" if v is None else f"{v:.5f}"
        return f"| {name} | {f(m['brier'])} | {f(m['logLoss'])} | {f(m['auc'])} | {m['rows']} |"

    lines = [
        "# Quality model training report",
        "",
        f"Rows: {c['rows']} · by source: {json.dumps(c['bySource'])} · weight by source: {json.dumps(c['weightBySource'])} · models: {c['models']}",
        f"Train rows: {len(result.train)} · held-out rows: {len(result.val)} · candidate: {model_kind or 'none'} · calibration: {calibration}",
        "",
        "| Model | Brier | Log loss | AUC (label ≥ 0.75) | Held-out rows |",
        "|---|---|---|---|---|",
        row("Phase 4 baseline", result.baseline),
        row("Candidate", result.candidate),
        "",
        f"Gate (Brier ≥ {MIN_BRIER_GAIN:.0%} better, ≥ {MIN_TRAIN_ROWS} training rows): {'PASS' if result.passed else 'FAIL'}",
    ]
    lines += [f"- {r}" for r in result.reasons]
    lines += ["", f"Published: {published}", ""]
    return "\n".join(lines)


def cmd_extract(args) -> int:
    df, _ = _load(args)
    print(json.dumps(counts(df), indent=2))
    return 0


def cmd_train(args, publish: bool = False) -> int:
    df, models = _load(args)
    c = counts(df)
    print(f"Rows: {json.dumps(c)}")
    result = train_and_evaluate(df)
    out = _report_dir()
    payload, calibration = (None, "n/a")
    if result.model is not None:
        payload, calibration = build_payload(result, models, df)
        (out / "payload.json").write_text(json.dumps(payload, indent=2), encoding="utf8")
    metrics = {
        "baseline": result.baseline,
        "candidate": result.candidate,
        "rows": c,
        "trainRows": len(result.train),
        "heldOutRows": len(result.val),
        "candidateKind": result.model.kind if result.model else None,
        "calibration": calibration,
        "gate": {"passed": result.passed, "reasons": result.reasons},
        "gitSha": db.git_sha(),
        "featureVersion": 1,
    }
    (out / "metrics.json").write_text(json.dumps(metrics, indent=2), encoding="utf8")

    if not publish:
        published = "no (train never publishes)"
    elif not result.passed:
        published = "no (gate failed)"
    elif args.dry_run:
        published = "no (--dry-run)"
    else:
        with db.connect(read_only=False) as conn:
            version = write_artifact(conn, payload, metrics)
        (out / "published.json").write_text(json.dumps({"name": ARTIFACT_NAME, "version": version, "payload": payload, "metrics": metrics}, indent=2), encoding="utf8")
        published = f"yes, {ARTIFACT_NAME} v{version}"

    report = render_report(c, result, published, calibration, result.model.kind if result.model else "")
    (out / "report.md").write_text(report, encoding="utf8")
    print(report)
    print(f"Report: {out}")
    return 0  # a refused publish is not an error


def find_published(version: int, reports: Path = REPORTS) -> dict | None:
    for f in sorted(reports.glob("*/published.json"), reverse=True):
        data = json.loads(f.read_text(encoding="utf8"))
        if data.get("name") == ARTIFACT_NAME and data.get("version") == version:
            return data
    return None


def cmd_rollback(args) -> int:
    found = find_published(args.to)
    if not found:
        print(f"No local report with a published {ARTIFACT_NAME} v{args.to} under {REPORTS}.")
        return 1
    payload = found["payload"]
    validate_payload(payload)
    if args.dry_run:
        print(f"Would republish v{args.to} (trainedAt {payload.get('trainedAt')}) as a new version. --dry-run: nothing written.")
        return 0
    with db.connect(read_only=False) as conn:
        before = current_version(conn)
        version = write_artifact(conn, payload, {**found.get("metrics", {}), "rolledBackTo": args.to})
    print(f"Restored the payload of v{args.to} as v{version} (was v{before}).")
    return 0


def main(argv: list[str] | None = None) -> int:
    for stream in (sys.stdout, sys.stderr):  # Windows consoles default to cp1252
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8", errors="replace")
    ap = argparse.ArgumentParser(prog="attentra_ml.cli", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    for name in ("extract", "train", "publish", "rollback"):
        p = sub.add_parser(name)
        p.add_argument("--dry-run", action="store_true", help="no database writes")
        p.add_argument("--days", type=int, default=90, help="live window in days (default 90)")
        p.add_argument("--evals", nargs="*", help="results.jsonl files or eval run folders")
        if name == "rollback":
            p.add_argument("--to", type=int, required=True, help="version to restore")
    args = ap.parse_args(argv)
    if args.cmd == "extract":
        return cmd_extract(args)
    if args.cmd == "train":
        return cmd_train(args)
    if args.cmd == "publish":
        return cmd_train(args, publish=True)
    return cmd_rollback(args)


if __name__ == "__main__":
    sys.exit(main())
