"""python -m attentra_ml.cli <extract|train|publish|rollback> [--dry-run]

  extract              print row counts
  train                train + evaluate; write ml/reports/<ts>/ (never publishes)
  publish              train; write the artifact only if the gate passes
  rollback --to <v>    republish the payload of version v from a local report

--dry-run: no database writes (reads still happen).
--proxy include|exclude|only: rows imported from public datasets (results
  lines with source "proxy:<name>"); default include for extract/train.
  publish refuses any proxy row unless --allow-proxy is given.
--offline: no database at all (no live or ModelQualityPrior rows; models
  and tiers from the catalog snapshot in evals/proxy/model-map.json).
  Only for extract/train.
"""

from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

from . import db
from .extract import PROXY_MODES, SYNTHETIC_MODES, build_frame, counts, fetch, filter_proxy, filter_synthetic
from .export import ARTIFACT_NAME, build_payload, read_history, validate_payload, write_artifact
from .train import MIN_BRIER_GAIN, MIN_TRAIN_ROWS, train_and_evaluate

REPORTS = Path(__file__).resolve().parents[1] / "reports"
MODEL_MAP = Path(__file__).resolve().parents[2] / "evals" / "proxy" / "model-map.json"


def offline_models(path: Path = MODEL_MAP) -> dict[str, dict]:
    """Models by id from the catalog snapshot (no database)."""
    snap = json.loads(path.read_text(encoding="utf8"))["catalogSnapshot"]["models"]
    return {m["modelId"]: {"id": m["modelId"], "provider": m["providerId"], "model_identifier": m["modelIdentifier"], "tier": m["tier"], "active": True} for m in snap}


def _load(args):
    if getattr(args, "offline", False):
        live, priors, models = [], [], offline_models()
    else:
        with db.connect(read_only=True) as conn:
            live, priors, models = fetch(conn, args.days)
    live, split = filter_synthetic(live, getattr(args, "synthetic", "include"))
    df = build_frame(live, priors, models, args.evals or [])
    attrs = dict(df.attrs)
    df = filter_proxy(df, getattr(args, "proxy", "include"))
    df.attrs.update(attrs)
    df.attrs["liveSplit"] = split
    df.attrs["proxyMode"] = getattr(args, "proxy", "include")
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
        f"Eval files: {c.get('evalFiles', 0)}"
        + (" (none: training rows are ModelQualityPrior + live outcomes only, as in the nightly CI)" if not c.get("evalFiles") else f" · ModelQualityPrior rows skipped as already covered: {c.get('priorsSkipped', 0)}"),
        f"Train rows: {len(result.train)} · held-out rows: {len(result.val)} · candidate: {model_kind or 'none'} · calibration: {calibration}",
        "",
        "| Model | Brier | Log loss | AUC (label ≥ 0.75) | Held-out rows |",
        "|---|---|---|---|---|",
        row("Phase 4 baseline", result.baseline),
        row("Candidate", result.candidate),
        "",
    ]
    hard = band_metrics(result, "hard")
    if hard:
        lines += [
            "Hard band only (held-out rows with band = hard):",
            "",
            "| Model | Brier | Log loss | AUC (label ≥ 0.75) | Held-out rows |",
            "|---|---|---|---|---|",
            row("Phase 4 baseline (hard)", hard["baseline"]),
            row("Candidate (hard)", hard["candidate"]),
            "",
        ]
    lines += [
        f"Gate (Brier ≥ {MIN_BRIER_GAIN:.0%} better, ≥ {MIN_TRAIN_ROWS} training rows): {'PASS' if result.passed else 'FAIL'}",
    ]
    lines += [f"- {r}" for r in result.reasons]
    lines += ["", f"Published: {published}", ""]
    return "\n".join(lines)


def band_metrics(result, band: str) -> dict | None:
    """Baseline vs candidate metrics on the held-out rows of one band."""
    from .train import baseline_predict, baseline_tables, metrics

    if result.model is None or not len(result.val):
        return None
    mask = (result.val["band"] == band).to_numpy()
    if not mask.any():
        return None
    v = result.val[mask]
    y, w = v["label"].to_numpy(), v["weight"].to_numpy()
    return {
        "baseline": metrics(y, baseline_predict(v, baseline_tables(result.train)), w),
        "candidate": metrics(y, result.val_pred[mask], w),
    }


def cmd_extract(args) -> int:
    df, _ = _load(args)
    print(json.dumps(counts(df), indent=2))
    return 0


def cmd_train(args, publish: bool = False) -> int:
    df, models = _load(args)
    c = {**counts(df), "evalFiles": len(args.evals or []), "proxyMode": df.attrs.get("proxyMode", "include")}
    print(f"Rows: {json.dumps(c)}")
    proxy_rows = int((df["source"] == "proxy").sum()) if len(df) else 0
    if publish and proxy_rows and not getattr(args, "allow_proxy", False):
        print(
            f"Refused: {proxy_rows} training row(s) come from proxy (public-dataset) results. "
            "Publishing never uses proxy data unless --allow-proxy is given; use --proxy exclude to publish without them.",
            file=sys.stderr,
        )
        return 1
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
        "hardBand": band_metrics(result, "hard"),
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
        try:
            with db.connect(read_only=False) as conn:
                version = write_artifact(conn, payload, metrics)
        except Exception as e:
            print(f"Publish failed: database write error: {e}", file=sys.stderr)
            (out / "report.md").write_text(render_report(c, result, f"no (database write failed: {e})", calibration, result.model.kind), encoding="utf8")
            return 1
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


def rollback(store, version: int, dry_run: bool = False, reports: Path = REPORTS, log=print) -> int:
    """Restore version `version` as a new live version. 0 ok/dry-run, 1 refused."""
    source = "database"
    found = None
    try:
        found = read_history(store, version) if store is not None else None
    except Exception as e:
        log(f"Could not read history row: {e}")
    if not found:
        found = find_published(version, reports)
        source = "local report"
    if not found:
        log(f"Refused: no history row {ARTIFACT_NAME}@v{version} in the database and no local report for it.")
        return 1
    payload = found.get("payload")
    try:
        validate_payload(payload or {})
    except (ValueError, KeyError, TypeError) as e:
        log(f"Refused: the stored payload of v{version} is invalid ({e}).")
        return 1
    if dry_run:
        log(f"Would restore v{version} (trainedAt {payload.get('trainedAt')}, from {source}) as a new version. --dry-run: nothing written.")
        return 0
    metrics = {k: v for k, v in (found.get("metrics") or {}).items() if k != "previous"}
    try:
        new = write_artifact(store, payload, {**metrics, "rolledBackFrom": version})
    except Exception as e:
        log(f"Refused: database write failed ({e}).")
        return 1
    log(f"Restored v{version} (from {source}) as v{new}.")
    return 0


def cmd_rollback(args) -> int:
    try:
        conn = db.connect(read_only=args.dry_run)
    except BaseException as e:  # missing URL raises SystemExit
        print(f"Database unavailable ({e}); trying local reports only.")
        if not args.dry_run:
            print("Refused: a real rollback needs the database.")
            return 1
        return rollback(None, args.to, dry_run=True)
    with conn:
        return rollback(conn, args.to, dry_run=args.dry_run)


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
        p.add_argument("--synthetic", choices=SYNTHETIC_MODES, default="include",
                       help="live rows from synthetic traffic (request ids syn_...): include (default), exclude, only")
        p.add_argument("--proxy", choices=PROXY_MODES, default="include",
                       help="rows from proxy (public-dataset) eval files: include (default), exclude, only")
        if name in ("extract", "train"):
            p.add_argument("--offline", action="store_true", help="no database: eval files only, catalog snapshot for models")
        if name == "publish":
            p.add_argument("--allow-proxy", action="store_true", help="allow proxy rows in a published artifact (refused by default)")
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
