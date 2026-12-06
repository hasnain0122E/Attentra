"""Versioned publish, history rows, pruning and rollback (in-memory store, no database)."""

import contextlib
import json

import pytest

from attentra_ml import cli
from attentra_ml.export import ARTIFACT_NAME, HISTORY_KEEP, history_name, write_artifact


class MemoryStore:
    """Same contract as export.SqlStore; a failed transaction leaves nothing behind."""

    def __init__(self, fail_on_upsert=False):
        self.rows = {}
        self.fail = fail_on_upsert

    @contextlib.contextmanager
    def transaction(self):
        snapshot = json.loads(json.dumps(self.rows))
        try:
            yield
        except BaseException:
            self.rows = snapshot
            raise

    def get(self, name, lock=False):
        return self.rows.get(name)

    def upsert(self, name, version, payload, metrics):
        if self.fail:
            raise RuntimeError("write failed")
        self.rows[name] = {"version": version, "payload": payload, "metrics": metrics}

    def prune_history(self, keep):
        hist = sorted((n for n in self.rows if n.startswith(ARTIFACT_NAME + "@v")), key=lambda n: -self.rows[n]["version"])
        for n in hist[keep:]:
            del self.rows[n]
        return max(0, len(hist) - keep)


def payload(tag):
    return {"schema": 1, "trainedAt": tag, "featureVersion": 1, "cells": {"g|CODING|hard": {"p": 0.5, "n": 3}}, "fallback": {}}


def test_publish_writes_live_and_history_rows():
    s = MemoryStore()
    assert write_artifact(s, payload("t1"), {"m": 1}) == 1
    assert write_artifact(s, payload("t2"), {"m": 2}) == 2
    assert s.rows[ARTIFACT_NAME]["version"] == 2
    assert s.rows[ARTIFACT_NAME]["metrics"]["previous"] == {"version": 1, "trainedAt": "t1"}
    assert s.rows[history_name(1)]["payload"]["trainedAt"] == "t1"
    assert s.rows[history_name(2)] == s.rows[ARTIFACT_NAME]


def test_history_keeps_last_20():
    s = MemoryStore()
    for i in range(25):
        write_artifact(s, payload(f"t{i}"), {})
    hist = sorted(s.rows[n]["version"] for n in s.rows if n != ARTIFACT_NAME)
    assert hist == list(range(6, 26)) and len(hist) == HISTORY_KEEP


def test_rollback_from_database_only(tmp_path):
    """v1 was published elsewhere (e.g. the nightly Action): no local report exists."""
    s = MemoryStore()
    write_artifact(s, payload("night1"), {"gitSha": "a"})
    write_artifact(s, payload("night2"), {"gitSha": "b"})
    assert not list(tmp_path.iterdir())
    assert cli.rollback(s, 1, reports=tmp_path, log=lambda *_: None) == 0
    live = s.rows[ARTIFACT_NAME]
    assert live["version"] == 3 and live["payload"]["trainedAt"] == "night1"
    assert live["metrics"]["rolledBackFrom"] == 1
    assert live["metrics"]["previous"] == {"version": 2, "trainedAt": "night2"}
    assert s.rows[history_name(3)]["metrics"]["rolledBackFrom"] == 1


def test_rollback_dry_run_writes_nothing(tmp_path):
    s = MemoryStore()
    write_artifact(s, payload("a"), {})
    before = json.dumps(s.rows, sort_keys=True)
    assert cli.rollback(s, 1, dry_run=True, reports=tmp_path, log=lambda *_: None) == 0
    assert json.dumps(s.rows, sort_keys=True) == before


def test_rollback_refusals(tmp_path):
    s = MemoryStore()
    write_artifact(s, payload("a"), {})
    quiet = lambda *_: None
    assert cli.rollback(s, 9, reports=tmp_path, log=quiet) == 1  # missing version
    s.rows[history_name(1)]["payload"] = {"schema": 1, "cells": {"x|y|z": {"p": 7, "n": 1}}}
    assert cli.rollback(s, 1, reports=tmp_path, log=quiet) == 1  # invalid payload
    s.rows[history_name(1)]["payload"] = payload("a")
    s.fail = True
    assert cli.rollback(s, 1, reports=tmp_path, log=quiet) == 1  # write failed


def test_rollback_falls_back_to_local_report(tmp_path):
    (tmp_path / "r").mkdir()
    (tmp_path / "r" / "published.json").write_text(json.dumps({"name": ARTIFACT_NAME, "version": 4, "payload": payload("old"), "metrics": {}}))
    s = MemoryStore()
    write_artifact(s, payload("new"), {})
    assert cli.rollback(s, 4, reports=tmp_path, log=lambda *_: None) == 0
    assert s.rows[ARTIFACT_NAME]["payload"]["trainedAt"] == "old"


def test_failed_write_leaves_no_partial_rows():
    s = MemoryStore()
    write_artifact(s, payload("a"), {})
    s.fail = True
    with pytest.raises(RuntimeError):
        write_artifact(s, payload("b"), {})
    assert s.rows[ARTIFACT_NAME]["version"] == 1 and history_name(2) not in s.rows


def test_publish_exits_1_when_db_write_fails(monkeypatch, tmp_path):
    import sys

    sys.path.insert(0, str(__import__("pathlib").Path(__file__).parent))
    from test_pipeline import MODELS, synthetic

    df = synthetic()
    monkeypatch.setattr(cli, "_load", lambda args: (df, MODELS))
    monkeypatch.setattr(cli, "REPORTS", tmp_path)

    def boom(read_only=True):
        if read_only:
            raise AssertionError("unexpected read")
        raise RuntimeError("connection refused")

    monkeypatch.setattr(cli.db, "connect", boom)
    assert cli.main(["publish"]) == 1
    assert cli.main(["train"]) == 0  # train never writes
