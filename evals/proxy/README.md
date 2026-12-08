# Proxy eval runs (offline, free)

Phase 9 could not show whether the bandit helps, because nearly every eval
answer scored 4 or more. A proxy run reuses public routing datasets that
already contain many models' answers to the same prompts, scored for
correctness. It turns them into `results.jsonl` lines in Attentra's own
`EvalResult` schema, so `bandit:simulate` and the ML trainer read them
unchanged. Making one costs nothing: no model call, no judge call, no
database read or write.

```
npm run proxy:import -- --source sprout [--per-cell 60] [--seed 1] [--dry-run]
```

The import writes two runs:

- `reports/evals/proxy-sprout-<date>/` holds the dataset's own judge
  scores (`source: "proxy:sprout"`).
- `reports/evals/proxy-sprout-checked-<date>/` holds the same answers on
  the items with a clean golden answer, graded instead by Attentra's
  `number` / `choice` checkers (`source: "proxy:sprout-checked"`). Its
  `summary.md` also gives the checker-vs-judge agreement.

Sources, licenses and why RouterBench and RouteLLM were skipped:
[SOURCES.md](SOURCES.md).

## How a row becomes eval lines

1. **Sample.** A seeded sample is drawn per source group (MATH levels
   1–5, GPQA, MuSR, MMLU-Pro, each RAGBench subset, OpenHermes) from all
   three dataset splits, 70/15/15. Only those rows are downloaded, 10 at a
   time through the datasets-server JSON API. They are cached in
   `data/external/sprout/`, so re-runs read the cache.
2. **Bucket with Attentra's own analyzer.** `analyzeRequest` (the keyword
   task classifier and the complexity scorer the router uses, offline) sets
   the task type, and `difficultyBand` sets the band. The paid embedding
   classifier is not used. A guess based on the source dataset is kept
   next to them as `sourceTask` / `sourceBand`, and the summary reports how
   often the two agree.
3. **Stratify.** Up to `--per-cell` items (default 60) are kept per task ×
   band, seeded.
4. **Map models** (`model-map.json`). Each proxy model is mapped to the
   nearest routable Attentra model by provider and tier. The mapping is
   marked `same-family` or `stand-in`. `modelId` / `modelIdentifier` /
   `providerId` / `tier` are the Attentra model's, and the line also keeps
   `proxySource`, `proxyModel` and `mappingKind`.
5. **Score.** SPROUT's judge score s (0–1) becomes `1 + 4s`, so a pass
   (≥ 4) means s ≥ 0.75. The raw value is kept as `proxyScore`. A 0/1
   source would give 5 or 1.
6. **Success.** A line counts as successful only if the model produced a
   non-empty response. An empty response is a failed answer (`EMPTY_ANSWER`,
   no score, no quality evidence), as in live evals.
7. **Cost.** Cost is the dataset's input/output token counts × the mapped
   Attentra model's current prices (see `catalogSnapshot` in
   `model-map.json` for where each price came from).
8. **Split.** The dataset split is part of every item id
   (`sprout:<split>:<key>`). The ML trainer holds out the dataset's
   validation and test items, so it never trains on them, and a judge-graded
   run and a code-graded run of the same item land on the same side.

### Model mapping

| Attentra model (tier) | Proxy model | Kind |
|---|---|---|
| gpt-5-nano (LIGHT) | openai-gpt-4o-mini | same-family |
| gpt-5-mini (MID) | openai-o3-mini | same-family |
| gpt-5.4 (HEAVY) | openai-gpt-4o | same-family |
| claude-haiku-4-5 (LIGHT) | wxai-mixtral-8x7b-instruct-v01 | stand-in |
| claude-sonnet-5 (MID) | wxai-llama-3-3-70b-instruct | stand-in |
| claude-opus-5 (HEAVY) | aws-claude-3-5-sonnet-v1 | same-family |
| gemini-2.5-flash-lite (LIGHT) | wxai-llama-3-1-8b-instruct | stand-in |
| gemini-3.1-pro-preview (HEAVY) | wxai-llama-3-405b-instruct | stand-in |

Unmapped (listed, not used): aws-titan-text-premier-v1, both Granite
models, llama-3.2-1b/3b and llama-3.1-70b (same tier as llama-3.3-70b).
Gemini models stay in the mapping. Live, they may fail on purpose (an
unpaid key, to show fallback). In proxy data they stand for the quality of
their tier.

The catalog snapshot was taken without the database, which was
unreachable when this was built. The ids and observed prices come from the
latest local eval runs, and the Gemini prices from
`src/lib/pricing/sources/google.ts`. `gemini-3.1-pro-preview` has no static
price in the repository, so the snapshot uses Google's public list price.
Check it against `PricingSnapshot` before relying on Gemini cost numbers.

### Task and band from the source (the guess the analyzer is compared with)

| Source | Task | Band |
|---|---|---|
| MATH level 1–2 / 3 / 4–5 | REASONING | easy / medium / hard |
| GPQA | REASONING | hard |
| MuSR object placements / murder mysteries, team allocation | REASONING | medium / hard |
| MMLU-Pro (no subject field in SPROUT) | GENERAL | medium |
| RAGBench finqa, tatqa | ANALYSIS | hard |
| RAGBench cuad | EXTRACTION | hard |
| RAGBench covidqa, pubmedqa, techqa, emanual, delucionqa | EXTRACTION | medium |
| RAGBench hotpotqa, hagrid / msmarco / expertqa | SUMMARIZATION | medium / easy / hard |
| OpenHermes | (analyzer decides) | (analyzer decides) |

## What proxy numbers mean, and what they do not

The proxy models are one to two generations older than the routable
models: gpt-4o-mini for gpt-5-nano, Llama and Mixtral for Claude and
Gemini tiers. Their **absolute pass rates will not match today's models**:
today's LIGHT models are much stronger than gpt-4o-mini or Llama-8B,
especially on math. A stand-in also shares nothing with the provider it
stands for. The value of proxy runs is:

- the **relative spread between tiers**: how much more often LIGHT fails
  than HEAVY, per task × band;
- the **hard items where cheap models fail and strong ones pass**: the
  situations where routing decisions matter, which Phase 9's eval data did
  not contain;
- a **free stress test** for the bandit, its drift guard and the quality
  model on data with real failures.

Proxy data never reaches production tables: `eval:routing --save` refuses
results with proxy lines, and `python -m attentra_ml.cli publish` refuses
proxy rows unless `--allow-proxy` is given. `bandit:simulate`,
`artifact:compare` and the ML `extract`/`train` show proxy rows as their
own source and accept `--proxy include|exclude|only`.
`artifact:compare` excludes them by default, and the others include them
because those runs are offline only.

## Items seeded into `evals/routing/checkable.jsonl`

Eight items in `evals/routing/checkable.jsonl` reuse public benchmark
questions found in the SPROUT sample (train split). Each golden answer was
re-derived by a script before it was used. GPQA was not used (see
SOURCES.md).

| Item | Source row (`source_id`) | Origin | Check |
|---|---|---|---|
| chk-reasoning-hard-11 | sprout:train:9f3da52bc9f496b6 | MATH Level 4 | number 23 |
| chk-reasoning-hard-12 | sprout:train:aba6102432de595a | MATH Level 4 | number 26 |
| chk-reasoning-hard-13 | sprout:train:5f859b34e126ce18 | MATH Level 4 | number 2 |
| chk-reasoning-hard-14 | sprout:train:40001ac88cbf02da | MATH Level 4 | number 962 |
| chk-general-hard-11 | sprout:train:151946a4668c156a | MMLU-Pro | choice G |
| chk-general-hard-12 | sprout:train:8dc1a958b8702d95 | MMLU-Pro | choice D |
| chk-general-hard-13 | sprout:train:6161f5924a59a2f7 | MMLU-Pro | choice E |
| chk-general-hard-14 | sprout:train:2eed00021aebd9d5 | MMLU-Pro | choice E |
