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

## Self-tuning router (step 5)

A contextual bandit (Thompson sampling, `src/lib/routing/bandit.ts`) keeps
learning from real outcomes and shifts traffic towards the model with the
best quality for the money in each context (task type × difficulty band).

**How it learns.** Each candidate's answer quality is `Beta(a, b)`:

- prior from the Phase 4 prediction `p` (tier prior + eval priors):
  `a0 = p·10`, `b0 = (1 − p)·10`;
- live evidence as fractional successes: `a += q̄·n`, `b += (1 − q̄)·n`, with
  `n ≤ 200`. The band-level live entry is used once it has ≥ 10 samples,
  otherwise the task-level one. Live evidence is added here only, never
  also inside `p`, so it is not counted twice.

Errored requests are never evidence (errors are availability, handled by
fallback), so Gemini stays routable with an unpaid key.

For each request it samples `θ` per candidate and picks the highest
`θ − λ · projectedCost / maxProjectedCost`. The **greedy** pick uses the
posterior mean instead of a sample; the request **explored** when the two
differ. Randomness is seeded from the request id (`metadata.requestId`;
without one, the last user message plus the current minute), so a request
always routes the same way.

**Safety floor.** Only candidates whose posterior mean is at least
`qualityBar(policy) − 0.10` can be picked. If none qualifies, the Phase 4
quality pick is used. Fallbacks are built exactly as before from the
remaining candidates. Explicit model requests ignore the bandit.

**Modes** (`ROUTING_BANDIT_MODE`):

| Mode | Effect |
|---|---|
| `off` (default) | Routing is unchanged (including Phase 4 behaviour). |
| `shadow` | Selection is unchanged; the explanation ends with `Bandit shadow: would pick …` and the arms are stored in `RoutingDecision.candidateModels.bandit`. |
| `on` | The bandit pick is selected; the explanation says whether it was exploration. |

**Knobs**

- `ROUTING_BANDIT_COST_WEIGHT` (λ, 0–2): unset → `cost_optimized` 0.5,
  `balanced` 0.3, `speed_first` 0.3, `quality_first` 0.1.
- `ROUTING_BANDIT_MAX_EXPLORE` (0–1, default 0.15): the largest share of
  requests allowed to explore; the rest go to the greedy pick.

**Rollout**

1. `off` (default).
2. `shadow`: watch `npm run bandit:report -- --days 7` (traffic share per
   model, exploration rate and posterior means per task × band).
3. `on` with a small cap, e.g. `ROUTING_BANDIT_MAX_EXPLORE=0.05`.
4. Raise the cap towards 0.15 once the report looks healthy.

**Offline simulation (free).**
`npm run bandit:simulate -- --results reports/evals/<runId>/results.jsonl`
replays an eval run without any API call: each round draws a held-out
item, the bandit picks a model, and the real judge score (`(score − 1)/4`)
is fed back as live evidence. Failed answers give no evidence. It prints
pass rate, mean cost, cost per good answer and cumulative regret against
the oracle for the bandit, the Phase 4 quality pick, always-cheapest and
the oracle.

## Eval tooling options (step 5.1)

- **Env files.** `eval:routing`, `classifier:train`, `bandit:simulate` and
  `bandit:report` run `tsx --env-file-if-exists=.env --env-file-if-exists=.env.local`,
  so keys in `.env.local` are loaded (`.env.local` wins over `.env`).
- **`--per-task <n>`.** The first n prompts of each task type, alternating
  difficulty (easy, hard, medium, …) where possible. Combines with
  `--tasks`; replaces `--limit` when both are given.
- **`--with-fallback`** (off by default). Routed policies are scored the way
  production serves them: the first model in `[selected, ...fallbacks]`
  whose answer succeeded is scored, and every attempted model's cost
  counts, failed ones included. The policy table gains a *Fallback rate*
  column. Without the flag, scoring is unchanged (the pick only), so older
  runs stay comparable. Baseline and oracle rows are never routed.
- **Judge cost.** Each result records `judgeInputTokens`,
  `judgeOutputTokens` and `judgeCostUsd`. The console and `summary.md`
  show total answer cost and total judge cost separately. Judges get up to
  1500 output tokens (reasoning judges ran out at 200), the prompt asks for
  the JSON verdict only, and an empty or unparseable verdict logs the
  finish reason once per judge.
- **`--dry-run`** prints an approximate cost range: items × models ×
  (prompt tokens ≈ chars/4 + 25–100% of the item's max_tokens) at each
  model's prices, plus judges at about 1.5× one answer.

## ML training pipeline (step 6)

Training happens offline in Python (`ml/`); serving stays in TypeScript.
The trainer reads successful outcomes, `ModelQualityPrior` and local eval
results, compares a LightGBM candidate against the Phase 4 predictor on
held-out data, and — only if it is ≥ 2% better on Brier score with ≥ 200
training rows — publishes a calibrated lookup table to `RoutingArtifact`
`quality-model` at `version + 1`.

Why the split: Python has the right tools for training and evaluation;
the request path stays TypeScript-only, with no model binary and no extra
latency (a cached table lookup); and every artifact is versioned, so a bad
night can be rolled back (`python -m attentra_ml.cli rollback --to <v>`)
or switched off instantly with `ROUTING_QUALITY_ARTIFACT=off`.

With `ROUTING_QUALITY_ARTIFACT=on`, `predictQuality` uses a cell's `p` as
the prior (pseudo-count `min(n, 50)`) in place of the tier prior and the
eval prior, then adds live evidence as before; `sources` shows
`artifact:v<version>`. The bandit's Beta prior inherits it. Contexts
without a cell use today's logic. Errored requests are never training
rows, and Google models are trained and served like any other.

Rollout:

1. `cd ml && python -m attentra_ml.cli train --evals ../reports/evals/*` and read `ml/reports/<ts>/report.md`.
2. `python -m attentra_ml.cli publish --evals ../reports/evals/*` (writes only if the gate passes).
3. Set `ROUTING_QUALITY_ARTIFACT=on` (with `ROUTING_QUALITY_MODE` or `ROUTING_BANDIT_MODE` at `shadow`/`on`; the artifact only feeds those).
4. Watch `npm run bandit:report`; roll back or set the flag `off` if quality drops.

Rollback works from any machine: every publish also writes a history row
`quality-model@v<N>` (newest 20 kept) in the same transaction, and
`rollback --to <v>` restores it from the database as a new version
(`metrics.rolledBackFrom`). The router only ever reads the row named exactly
`quality-model`.

The nightly CI has no local eval files, so there the training rows come
only from `ModelQualityPrior` and live outcomes. Locally, `--evals` files
replace the `ModelQualityPrior` rows they cover (same model, task type and
difficulty), so an eval saved with `--save` is not counted twice.

Deploys: `vercel-build` runs `node scripts/vercel-build.mjs`. It runs
`prisma migrate deploy` only when `VERCEL_ENV=production` (previews share
the production database, so an unmerged PR's migration must not run), stops
the deploy if the migration fails, and always runs `next build`.

See `ml/README.md` for setup, the nightly GitHub Action and the secret.

## Truncated answers (step 7)

Reasoning models can spend the whole `max_tokens` budget before writing
anything and return an empty answer. That is an eval-setup limit, not a bad
answer, so the eval records every answer's `finishReason` and, when an
answer is truncated (a length finish reason, or an empty answer that used
≥ 90% of the budget), retries it once with `min(max_tokens × 4, 16384)`.
Both calls are paid and both count in `costUsd`; the answer gets
`retriedMaxTokens`. Still truncated after that → `TRUNCATED`, a real
failure that scores 1 like any other failure.

`--rerun-failed` (with `--resume <dir>` only) re-runs the `EMPTY_ANSWER` and
`TRUNCATED` answers of an existing run at the larger budget and grades
them. Provider errors (missing keys, unavailable models, Gemini on the
unpaid key) are never re-run. With `--save`, the corrected cells overwrite
the old `ModelQualityPrior` rows (same model × task × difficulty key).
`--dry-run` lists the re-runs and includes the possible retry cost.

The report's "Failures" section lists failures by error code per model and
how many answers needed the larger budget; mean latency shows "—" when a
cell has no successful answer.

## Empty answers, judge cut-offs and artifact comparison (step 8)

Production: an answer that comes back successful but empty is a failed
attempt (`EMPTY_RESPONSE`, retryable). If it stopped at the output limit
and the caller set no `max_tokens`, the same model is retried once with
`min(budget × 4, 16384)` (one attempt against the cap); otherwise, or if the
retry is empty too, the next fallback runs. An explicit caller limit is
never exceeded. Every attempt's tokens are costed, empty ones included. An
empty final answer is recorded as `errored`, never "accepted" or
"truncated". Without a caller limit the provider gets the adapter default
(Anthropic and Google 4096; OpenAI no limit, so the model's own default);
the router's output-token estimate is used for cost only.

Judges: `JUDGE_MAX_TOKENS` is 4000; a judge that returns no verdict at a
length limit is retried once with 8000 (both calls count in judge cost).

Before switching on `ROUTING_QUALITY_ARTIFACT`, run
`npm run artifact:compare -- --days 14` (read-only). It re-scores recent
routing decisions with the live `quality-model` artifact off and on (or the
eval prompts, when fewer than 20 decisions carry quality details) and prints
how many picks change, the top switches, cost per request, tier shares, how
many predictions came from artifact cells, and guardrail warnings (a task
moving > 50% of picks to a light-tier model; Google losing or taking all of
a task's share).

## Output estimates, synthetic traffic and the bandit guard (step 9)

**Output-token estimates.** Cost scoring uses the median output tokens of
successful eval answers per task × difficulty
(`src/lib/routing/output-token-estimates.json`), capped by the caller's
`max_tokens`. Regenerate with `npm run estimates:output` (free; reads
`reports/evals/*/results.jsonl` and skips runs with no successful answer).
Complexity scoring still sees only the caller's `max_tokens`. The context
window check uses input + the caller's full `max_tokens` when one is given.
`scripts/routing-picks.ts <out.json>` writes the picks on the eval prompts,
for comparing two versions of the router.

**Synthetic traffic.** `npm run traffic:synthetic -- --mode replay|live
--rounds N --seed 42 [--limit] [--budget] [--dry-run]` sends eval prompts
through the real router → orchestrator → outcome path, with the bandit in
"on" mode for the run only.
- Replay (free) answers with the eval result for (prompt, model) and turns
  the judge score into feedback: ≥ 4 is a thumbs up, ≤ 2 a thumbs down.
- Live (paid) calls LIGHT/MID models, and the eval judge grades the answers.

It stops if the quality table fails to load, because a request routed
without the bandit tests nothing.

Synthetic rows are marked with no schema change:
- request ids start with `syn_`, and every table carries `requestId`;
- Requests belong to the member-less Business `synthetic-traffic`.

Filters:
- `bandit:report --synthetic include|exclude|only` (default include);
- `artifact:compare --synthetic …` (default exclude);
- `python -m attentra_ml.cli … --synthetic …` (default include);
- for the router's live evidence, `ROUTING_LIVE_SYNTHETIC=include|exclude|only`
  (default include: SQL unchanged).

Every report prints the real/synthetic split. To delete synthetic rows,
delete the Requests whose id starts with `syn\_` together with their
dependent rows.

**Drift guard.** With `ROUTING_BANDIT_MODE=on`, the router replays the
outcomes of requests where the bandit overrode the quality pick. These are
non-errored outcomes, real traffic only. If the mean of the last 50 (with at
least 10) falls below bar − 0.10, the quality pick is used for 24 hours,
after which a fresh window starts. The guard state is recorded in the
decision's `bandit.guard`. Set `ROUTING_BANDIT_GUARD=off` to disable it.

## Step 10: code-graded sets and the paid confirmation run

**Checks.** An item may carry a `check`. Such items are graded by code
(`src/lib/evals/checkers.ts`), not by the AI judge, so they cost no judge
tokens. Items without `check` behave exactly as before. Kinds:

| Kind | Passes when |
|---|---|
| `number` | the final number (`\boxed{}`, "Answer:", or the last number) is within `tolerance` |
| `choice` | the final multiple-choice letter matches |
| `exact` | normalized text (case, whitespace, punctuation) matches the answer or an alias |
| `regex` | every `must` pattern matches and no `mustNot` pattern does |
| `json` | the answer (or one fenced block) is JSON valid against an in-house schema subset (type, required, properties, additionalProperties, items, enum, minItems/maxItems, pattern, minimum/maximum) |
| `extraction` | a JSON object whose fields equal the expected values (normalized) |
| `constraints` | word/sentence limits, exact bullet count, required and forbidden terms, required ending |
| `code_tests` | the JavaScript function passes the unit tests in the sandbox |

Scores stay on the 1–5 scale: pass = 5, fail = 1. If part of an
`extraction`, `constraints` or `code_tests` check is wrong, the score is
1 + 3 × (fraction correct), which always stays below the pass score 4.

**code_tests sandbox** (`src/lib/evals/code-sandbox.ts`): it runs in a
separate Node child process started with `--permission` (no file system,
child processes, workers or addons), `--max-old-space-size=64`, an empty
environment and a hard kill. The code runs in a `node:vm` context with a
null-prototype global. No host objects are passed in, and string code
generation and WebAssembly are disabled, so the code has no `require`,
`process`, `fetch`, `eval` or `new Function`. There is a 2 s timeout. Node's
permission model blocks network access only from Node 25 on. On Node 24
(this repository's Windows machine) the code is therefore marked "needs
manual review" unless `EVAL_CODE_SANDBOX=vm` accepts vm-only network
isolation. `EVAL_CODE_SANDBOX=off` always refuses.

**`checkable.jsonl`** has 168 items (`chk-<task>-<band>-NN`): 160 written
for Attentra, 20 per task type (4 easy, 6 medium and 10 hard), plus 8 hard
items seeded from MATH and MMLU-Pro. They include exact arithmetic, date
and unit arithmetic, code with edge cases (empty input, surrogate pairs,
quoted CSV), strict nested JSON, extraction with distractors, writing
under several constraints at once, length-limited summaries with required
facts, and translations with required glossary terms. Every numeric answer
was computed by a script. Every code item's tests were run against a
reference solution, and a wrong solution was checked to fail. Items seeded
from public benchmark questions (through SPROUT) keep `source_id`; they are
listed in `evals/proxy/README.md`.

**Paid runs stay off.** `eval:routing` on `checkable.jsonl` or
`confirm-40.jsonl` only prints the dry-run plan and cost estimate (exit 0)
unless `--paid` or `EVAL_ALLOW_PAID=1` is given. Behaviour on
`prompts.jsonl` is unchanged. When the database is unreachable, the
dry-run of these two sets falls back to the catalog snapshot in
`evals/proxy/model-map.json` and says so.

**`confirm-40.jsonl` / `npm run eval:confirm`** has 40 items, 5 per task
type (32 hard, 8 medium). 34 are code-graded items from `checkable.jsonl`.
The other 6 are hard items from `prompts.jsonl` that a cheap model already
failed in an earlier run (anal-hard-01, code-hard-01, gen-hard-01,
sum-hard-01, trans-hard-01, write-hard-01), and only these 6 need the
judge. `npm run eval:confirm` prints the cost per model and in total for
every routable model, Gemini included. `npm run eval:confirm -- --paid`
runs it for real.

What it is for: confirming on today's real models that the offline proxy
results hold:
1. the LIGHT tier fails clearly more often than MID/HEAVY on the hard items;
2. the hard items where LIGHT fails and HEAVY passes are the same kind of
   items the proxy data showed (multi-step math, strict formats, constraints);
3. the bandit's offline gain over balanced, if any, does not come from the
   stand-in mappings (re-run `bandit:simulate` on the confirm run and
   compare with the proxy run);
4. code grading agrees with the judge on the 6 judge-graded items' tier
   ordering, and Gemini failures are still served by fallback.

## Step 11: difficulty bands and live learning

**Why.** Today's analyzer puts almost every prompt in the "easy" band (the
keyword difficulty score in `complexity.ts` rarely reaches the 0.34 / 0.67
cut-offs), so band-level priors and live evidence for "hard" stay empty.

**Measuring (free).** `npm run difficulty:eval` prints, per source, the band
confusion matrix, accuracy, hard recall, false-hard rate (true easy →
predicted hard) and task-type accuracy for today's analyzer and for
difficulty-v2, plus the outcome-based labels: an item is *hard* when
LIGHT-tier models pass less than 50% and a HEAVY model passes, *easy* when
LIGHT passes at least 80%, otherwise *medium*. SPROUT items are shown for
evaluation only.

**difficulty-v2** (`src/lib/routing/difficulty.ts`) is a logistic score over
17 surface features (proof requests, math notation and vocabulary, science
vocabulary, multiple choice, code tasks and edge cases, constraints,
multi-step wording, "explain why" chains, instruction length and numbers,
short factual questions, and today's keyword score). Output-format lines
("End with a line of the form …") and pasted material (a passage, a record,
a table) are ignored. Weights and thresholds are in
`difficulty-weights.json`, regenerated by `npm run difficulty:fit` from own
eval prompts only (`prompts.jsonl`, `checkable.jsonl`); SPROUT has no
license and is never used for fitting. The fit uses a fixed 70/30 split by
item id, picks the L2 strength by 5-fold cross-validation on the training
split, and sets the thresholds on out-of-fold scores with a 5% false-hard
cap.

`ROUTING_DIFFICULTY_MODE=off|shadow|on` (default off). Off: not computed,
routing byte-identical. Shadow: `quality.difficulty` in the decision holds
`legacyBand`, `v2Score`, `v2Band`. On: the v2 band drives the quality
predictor, the bandit and the output-token estimate (a classifier
difficulty hint keeps priority; the complexity level is unchanged).

**Simulator.** `bandit:simulate` now lets the quality predictor learn from
its own picks, as it does in production, and keeps a "static priors" row.
`--bands legacy|v2` re-bands items from their prompt text,
`--live-min` / `--live-weight` change how fast live evidence counts, and
`--sweep-live` prints a grid. The same settings exist in production as the
opt-in `ROUTING_LIVE_BAND_MIN_SAMPLES` / `ROUTING_LIVE_WEIGHT` (unset =
today's behaviour). `artifact:compare --bands legacy|v2` and
`routing-picks.ts --difficulty off|on --quality tier --datasets
prompts,checkable` show how picks move.
