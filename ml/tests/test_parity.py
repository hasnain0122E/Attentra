"""Label and baseline parity with TypeScript (same fixtures as src/__tests__/ml/parity.test.ts)."""

import json
from pathlib import Path

import pytest

from attentra_ml.baseline import predict_quality, round4
from attentra_ml.labels import outcome_quality

FIX = Path(__file__).parent / "fixtures"
OQ = json.loads((FIX / "outcome_quality_cases.json").read_text())
PQ = json.loads((FIX / "predict_quality_cases.json").read_text())


@pytest.mark.parametrize("case", OQ)
def test_outcome_quality(case):
    assert outcome_quality(case["input"]) == case["expected"]


def test_snake_case_keys():
    assert outcome_quality({"content_filtered": True}) == 0.3


@pytest.mark.parametrize("case", PQ)
def test_predict_quality(case):
    i = case["input"]
    got = predict_quality(i["tier"], i["band"], i.get("eval"), i.get("live"), i.get("liveBand"))
    assert got == case["expected"]


def test_round4_is_half_up_like_js():
    assert round4(0.00005) == 0.0001
