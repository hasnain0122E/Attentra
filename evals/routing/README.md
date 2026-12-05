# Routing eval set

`prompts.jsonl` holds the labelled prompts used to measure model quality
per task type and difficulty (self-improving routing, step 2).

Each line:

```json
{"id": "code-hard-01", "task": "CODING", "difficulty": "hard",
 "prompt": "...", "rubric": "what a 5/5 answer must do",
 "reference": "optional exact answer", "max_tokens": 2048}
```

- `task`: one of GENERAL, CODING, REASONING, WRITING, SUMMARIZATION,
  TRANSLATION, ANALYSIS, EXTRACTION.
- `difficulty`: easy, medium or hard (maps to LOW / MEDIUM / HIGH).
- `rubric` is read by the judge; keep it specific and checkable.
- Ids are stable: never reuse an id for a different prompt.

## Running

```bash
npm run eval:routing -- --dry-run          # validate + show the plan, no spend
npm run eval:routing -- --limit 10         # smoke test
npm run eval:routing                       # full run
npm run eval:routing -- --save             # also write ModelQualityPrior rows
npm run eval:routing -- --resume reports/evals/<runId>   # continue a run
```

Needs `DATABASE_URL` and provider keys. A full run makes
(items × models) answer calls plus one or two judge calls per answer.
Results land in `reports/evals/<runId>/` (`results.jsonl`, `summary.md`).

## Judge

The primary judge (`EVAL_JUDGE_MODEL` or `--judge`) grades every answer
1–5 against the rubric. Answers from the judge's own provider are also
graded by a cross-family judge (`EVAL_CROSS_JUDGE_MODEL` or
`--cross-judge`) and the scores are averaged. By default the judge is the
priciest Anthropic model and the cross-judge the priciest OpenAI model, both
capped at $30 per 1M output tokens so premium "pro" tiers are never picked.
Gemini is not a default judge because the Google key may be deliberately
unpaid (to demonstrate fallback). Gemini models still answer and stay in the
results; their failed answers count as failures. Before trusting a new judge,
grade ~50 answers by hand and check agreement.

## Embedding task classifier (step 3)

```bash
npm run classifier:train            # 80/20 holdout: keyword vs embedding accuracy
npm run classifier:train -- --save  # retrain on all prompts, store "task-classifier"
```

Then set `ROUTING_CLASSIFIER_MODE`:

- `off` (default): routing is unchanged.
- `shadow`: the classifier runs and logs `[routing] classifier shadow` next to
  the keyword result; routing is unchanged. Use this first to compare.
- `on`: the predicted task (when probability ≥
  `ROUTING_CLASSIFIER_MIN_CONFIDENCE`, default 0.5) and difficulty feed routing.

Embedding uses `ROUTING_EMBEDDING_MODEL` (default `text-embedding-3-small`)
with a 100 ms budget; any failure falls back to the keyword analyzer.

## Quality predictor (step 4)

The router normally picks the candidate with the best weighted score of
cost, latency and a capability guess. The quality predictor lets it pick
**the cheapest model predicted to answer well enough** instead.

For every scored candidate it predicts `p`, the probability of a good
answer for this task type and difficulty band (easy / medium / hard). `p`
is a Bayesian blend (`src/lib/routing/quality.ts`):

- a **tier prior** (LIGHT / MID / HEAVY; pseudo-count 5),
- **eval evidence**: `ModelQualityPrior.passRate × samples` for the same
  model, task and band,
- **live evidence**: the mean outcome quality of the last 30 days of
  successful requests (`computeOutcomeQuality` rules; at most 200 samples).

Errored requests never count: errors are availability, which the fallback
chain already handles. That keeps Gemini routable when its key is unpaid.

Among candidates with `p ≥ bar` it selects the lowest projected cost; if
none clears the bar, the highest `p`. Fallbacks are built exactly as
before from the remaining candidates. Explicit model requests ignore it.

**Modes** (`ROUTING_QUALITY_MODE`):

| Mode | Effect |
|---|---|
| `off` (default) | Routing is unchanged. |
| `shadow` | Selection is unchanged; the explanation ends with `Quality shadow: would pick …` and the predictions are stored in `RoutingDecision.candidateModels.quality`. |
| `on` | The quality pick is selected. |

**Bar**: `ROUTING_QUALITY_BAR` (0–1) when set; otherwise per policy:
`cost_optimized` 0.65, `balanced` 0.75, `speed_first` 0.70,
`quality_first` 0.85.

**Rollout**

1. Seed priors: `npm run eval:routing -- --save` (paid). Without priors the
   predictor uses the tier prior only and says so in the explanation.
2. Set `ROUTING_QUALITY_MODE=shadow`, send traffic and compare the
   `would pick` model and cost with the selected one in the stored decisions.
3. Check the eval's `attentra quality (…, holdout)` row against
   `attentra balanced (holdout)`: pass rate and cost per good answer.
4. Set `ROUTING_QUALITY_MODE=on`. Any load error falls back to `off`.

**Eval row.** `eval:routing` adds the quality row. Its priors are
recomputed from the training split of the current run (`--holdout 0.5` by
default, a deterministic split by item id) and it is evaluated on the
held-out items only, next to `balanced` and `oracle` on the same items. If
the run has no graded results, it uses `ModelQualityPrior` from the
database. Re-running with `--save` refreshes those priors, so the
predictor improves as the eval set grows.
