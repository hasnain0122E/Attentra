"""Proxy (public-dataset) rows: own source, filters, split, publish refusal."""

import json
from argparse import Namespace

import pytest

from attentra_ml import cli
from attentra_ml.extract import build_frame, eval_frame, filter_proxy
from attentra_ml.train import proxy_held_out, split


def line(item, model, score, split_name="train", proxy=True, tier="LIGHT"):
    r = {"itemId": f"sprout:{split_name}:{item}", "task": "REASONING", "difficulty": "hard", "modelId": model,
         "providerId": "openai", "success": True, "score": score}
    if proxy:
        r.update({"source": "proxy:sprout", "tier": tier})
    return r


def test_proxy_rows_get_their_own_source_and_tier():
    df = eval_frame([line("a", "m1", 5), line("b", "m1", 1, proxy=False)], models={}, run_id="run")
    assert sorted(df["source"]) == ["eval", "proxy"]
    assert df[df["source"] == "proxy"]["tier"].iloc[0] == "LIGHT"
    assert df[df["source"] == "eval"]["tier"].iloc[0] == "UNKNOWN"


def test_filter_proxy_modes():
    df = eval_frame([line("a", "m1", 5), line("b", "m1", 1, proxy=False)], models={}, run_id="run")
    assert len(filter_proxy(df, "include")) == 2
    assert set(filter_proxy(df, "exclude")["source"]) == {"eval"}
    assert set(filter_proxy(df, "only")["source"]) == {"proxy"}
    with pytest.raises(ValueError):
        filter_proxy(df, "maybe")


def test_split_keeps_the_dataset_split():
    assert proxy_held_out("run:sprout:test:abc") and proxy_held_out("run:sprout:validation:abc")
    assert not proxy_held_out("run:sprout:train:abc")
    rows = [line(f"i{k}", "m1", 5, s) for k, s in enumerate(["train", "test", "validation", "train"])]
    train, val = split(eval_frame(rows, models={}, run_id="run"))
    assert sorted(val["item_id"].str.split(":").str[2]) == ["test", "validation"]
    assert set(train["item_id"].str.split(":").str[2]) == {"train"}


def test_publish_refuses_proxy_rows_without_allow_proxy(tmp_path, capsys):
    f = tmp_path / "proxy-run" / "results.jsonl"
    f.parent.mkdir()
    f.write_text("\n".join(json.dumps(line(f"i{k}", "m1", 5 if k % 2 else 1)) for k in range(10)), encoding="utf8")
    args = Namespace(offline=True, days=90, evals=[str(f)], synthetic="include", proxy="include", allow_proxy=False, dry_run=True)
    assert cli.cmd_train(args, publish=True) == 1
    assert "Refused" in capsys.readouterr().err


def test_offline_models_come_from_the_catalog_snapshot():
    models = cli.offline_models()
    tiers = {m["model_identifier"]: m["tier"] for m in models.values()}
    assert tiers["gpt-5-nano"] == "LIGHT" and tiers["claude-opus-5"] == "HEAVY"
    # Gemini stays in the catalog.
    assert any(m["provider"] == "google" for m in models.values())


def test_build_frame_reads_proxy_files(tmp_path):
    f = tmp_path / "r.jsonl"
    f.write_text(json.dumps(line("a", "m1", 4.2)) + "\n", encoding="utf8")
    df = build_frame([], [], {}, [f])
    assert list(df["source"]) == ["proxy"] and df["label"].iloc[0] == 1.0
