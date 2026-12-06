"""Synthetic traffic filter for live rows (step 9)."""

import pytest

from attentra_ml.extract import LIVE_SQL, filter_synthetic

ROWS = [{"model_id": "a", "synthetic": False}, {"model_id": "b", "synthetic": True}, {"model_id": "c"}]


def test_include_keeps_all_and_reports_split():
    kept, split = filter_synthetic(ROWS)
    assert len(kept) == 3
    assert split == {"real": 2, "synthetic": 1, "mode": "include"}


def test_exclude_and_only():
    assert [r["model_id"] for r in filter_synthetic(ROWS, "exclude")[0]] == ["a", "c"]
    assert [r["model_id"] for r in filter_synthetic(ROWS, "only")[0]] == ["b"]


def test_bad_mode():
    with pytest.raises(ValueError):
        filter_synthetic(ROWS, "maybe")


def test_sql_marks_synthetic_by_request_id_prefix():
    # %% is psycopg's escape for a literal %; \_ escapes LIKE's underscore.
    assert "LIKE 'syn\\_%%') AS synthetic" in LIVE_SQL
