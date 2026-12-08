/**
 * Attentra — Routing Eval Runner (self-improving routing, step 2)
 *
 * Runs every eval prompt on every candidate model, grades each answer
 * with an LLM judge, and reports measured quality and cost per task type,
 * difficulty and model, plus how Attentra's current router compares with
 * a fixed baseline model and with an oracle router.
 *
 * Usage:
 *   npm run eval:routing -- [options]
 *
 * Options:
 *   --dataset <path>     JSONL dataset (default evals/routing/prompts.jsonl)
 *   --models <ids>       Comma-separated model identifiers (default: all routable)
 *   --limit <n>          Only the first n items (smoke test)
 *   --per-task <n>       First n items of each task type, alternating
 *                        difficulty (easy, hard, medium, …); combines with
 *                        --tasks and replaces --limit when both are given
 *   --tasks <list>       Only these task types (e.g. CODING,REASONING)
 *   --concurrency <n>    Parallel provider calls (default 4)
 *   --judge <id>         Primary judge model identifier
 *                        (default: EVAL_JUDGE_MODEL, else priciest Anthropic model)
 *   --cross-judge <id>   Second judge for answers from the judge's own provider
 *                        (default: EVAL_CROSS_JUDGE_MODEL, else priciest Google model)
 *   --no-judge           Skip grading (collect answers, cost, latency only)
 *   --baseline <id>      Baseline model identifier (default: priciest candidate)
 *   --resume <dir>       Reuse answers/grades already in <dir>/results.jsonl
 *   --rerun-failed       With --resume only: re-run answers whose previous result
 *                        is EMPTY_ANSWER or TRUNCATED (never provider errors),
 *                        at the larger retry budget, then grade them
 *   --save               Upsert ModelQualityPrior rows from this run
 *   --holdout <f>        Fraction of items held out for the quality-predictor
 *                        row (default 0.5). Its priors are recomputed from the
 *                        other (training) items of this run when graded
 *                        results exist, else read from ModelQualityPrior.
 *   --with-fallback      Score routed policies as production serves them:
 *                        the first successful model in [selected, ...fallbacks],
 *                        paying for every attempt. Off by default.
 *   --dry-run            Validate dataset, print the plan and an approximate
 *                        cost range; call no provider
 *   --paid               Required (or EVAL_ALLOW_PAID=1) to really run the
 *                        code-graded sets evals/routing/checkable.jsonl and
 *                        confirm-40.jsonl; without it they only dry-run
 *
 * Items with a `check` field are graded by code (src/lib/evals/checkers.ts)
 * instead of the AI judge. Results files whose lines carry a "proxy:" source
 * (imported public data, npm run proxy:import) are never saved (--save).
 *
 * Output: reports/evals/<runId>/results.jsonl and summary.md
 *
 * Requires DATABASE_URL and provider API keys in the environment. The npm
 * script loads .env and .env.local (tsx --env-file-if-exists).
 * Spends real provider credits: run --dry-run and --limit first.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync } from "fs";
import path from "path";

import { PrismaClient } from "@prisma/client";

import {
  JUDGE_SYSTEM_PROMPT,
  buildJudgePrompt,
  buildQualityMatrix,
  datasetCoverage,
  estimateJobsCost,
  evaluatePolicy,
  evaluatePolicyWithFallback,
  judgesFor,
  oraclePick,
  parseEvalDataset,
  parseJudgeVerdict,
  renderEvalReport,
  isLengthFinish,
  isTruncated,
  planJob,
  retryBudget,
  selectPerTask,
  summarizeFailures,
  summarizeRunCosts,
  type EvalItem,
  type EvalResult,
} from "../src/lib/evals";
import { runCheck, isProxyLine } from "../src/lib/evals";
import { runCodeTests } from "../src/lib/evals/code-sandbox";
import { createDefaultProviderRegistry } from "../src/lib/execution/provider-registry";
import { loadRoutingCandidates } from "../src/lib/routing/database";
import { route } from "../src/lib/routing/router";
import { emptyQualityTable, priorKey, qualityBar, type QualityTable } from "../src/lib/routing/quality";
import type { ModelCandidate } from "../src/lib/routing/types";

// Reasoning models (gpt-5 family) spend part of the output budget on hidden
// reasoning; 1024 left some answers empty.
const DEFAULT_MAX_TOKENS = 4096;
// Reasoning judges spend budget before writing the verdict: 200 left 27 of
// 90 answers ungraded, 1500 still cut one off. A judge that returns no
// verdict at a length limit is retried once with JUDGE_RETRY_MAX_TOKENS.
const JUDGE_MAX_TOKENS = 4000;
const JUDGE_RETRY_MAX_TOKENS = 8000;

// ── CLI ────────────────────────────────────────────

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i !== -1 ? process.argv[i + 1] : undefined;
}
const flag = (name: string) => process.argv.includes(`--${name}`);

// ── Helpers ────────────────────────────────────────

function priciest(candidates: ModelCandidate[], providerId?: string): ModelCandidate | undefined {
  return candidates
    .filter((c) => !providerId || c.providerId === providerId)
    .sort((a, b) => b.outputPricePer1k + b.inputPricePer1k - (a.outputPricePer1k + a.inputPricePer1k))[0];
}

// Default judges are the provider's flagship, not its premium "pro" tier.
const DEFAULT_JUDGE_MAX_OUTPUT_PER_1K = 0.03; // $30 per 1M output tokens

function defaultJudge(candidates: ModelCandidate[], providerId: string): ModelCandidate | undefined {
  return priciest(candidates.filter((c) => c.outputPricePer1k <= DEFAULT_JUDGE_MAX_OUTPUT_PER_1K), providerId);
}

function byIdentifier(candidates: ModelCandidate[], id: string | undefined): ModelCandidate | undefined {
  if (!id) return undefined;
  const found = candidates.find((c) => c.modelIdentifier === id);
  if (!found) throw new Error(`Model "${id}" is not an active, priced model in the registry`);
  return found;
}

async function pool<T>(items: T[], size: number, worker: (item: T) => Promise<void>) {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.max(1, size) }, async () => {
      while (next < items.length) {
        const item = items[next++];
        await worker(item);
      }
    }),
  );
}

/** Deterministic 32-bit FNV-1a hash → [0, 1). Same item, same split. */
function unitHash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0) / 2 ** 32;
}

function tableFromCells(cells: Array<{ modelId: string; task: string; difficulty: "easy" | "medium" | "hard"; samples: number; passRate: number }>): QualityTable {
  const t = emptyQualityTable();
  for (const c of cells) t.priors.set(priorKey(c.modelId, c.task, c.difficulty), { passRate: c.passRate, samples: c.samples });
  return t;
}

async function tableFromDatabase(): Promise<QualityTable> {
  const prisma = new PrismaClient();
  try {
    const rows = await prisma.modelQualityPrior.findMany();
    return tableFromCells(
      rows
        .filter((r) => r.difficulty === "easy" || r.difficulty === "medium" || r.difficulty === "hard")
        .map((r) => ({ ...r, task: r.taskType, difficulty: r.difficulty as "easy" | "medium" | "hard" })),
    );
  } finally {
    await prisma.$disconnect();
  }
}

/** Code-graded sets: real runs need --paid or EVAL_ALLOW_PAID=1. */
const PAID_GUARDED = new Set(["checkable.jsonl", "confirm-40.jsonl"]);

/**
 * Offline catalog for dry-runs of the guarded sets when the database is
 * unreachable: the snapshot in evals/proxy/model-map.json (labelled).
 */
function snapshotCandidates(): ModelCandidate[] {
  const map = JSON.parse(readFileSync("evals/proxy/model-map.json", "utf8")) as {
    catalogSnapshot: { models: Array<{ modelId: string; modelIdentifier: string; providerId: string; tier: string; inputPricePer1k: number; outputPricePer1k: number }> };
  };
  return map.catalogSnapshot.models.map((m) => ({
    modelId: m.modelId,
    providerId: m.providerId,
    modelIdentifier: m.modelIdentifier,
    displayName: m.modelIdentifier,
    capabilities: [],
    inputPricePer1k: m.inputPricePer1k,
    outputPricePer1k: m.outputPricePer1k,
    active: true,
    tier: m.tier,
  })) as unknown as ModelCandidate[];
}

// ── Main ───────────────────────────────────────────

async function main() {
  const datasetPath = arg("dataset") ?? "evals/routing/prompts.jsonl";
  const parsed = parseEvalDataset(readFileSync(datasetPath, "utf8"));
  if (parsed.errors.length) {
    console.error("Dataset errors:\n  " + parsed.errors.join("\n  "));
    process.exit(1);
  }

  let items: EvalItem[] = parsed.items;
  const tasks = arg("tasks")?.split(",").map((t) => t.trim().toUpperCase());
  if (tasks) items = items.filter((i) => tasks.includes(i.task));
  const perTask = Number(arg("per-task") ?? 0);
  const limit = Number(arg("limit") ?? 0);
  if (perTask > 0) {
    items = selectPerTask(items, perTask);
    if (limit > 0) console.log("--per-task given: ignoring --limit");
  } else if (limit > 0) {
    items = items.slice(0, limit);
  }

  console.log(`Dataset: ${parsed.items.length} items (${items.length} selected)`);
  console.log("Coverage:", datasetCoverage(items));

  const guarded = PAID_GUARDED.has(path.basename(datasetPath));
  const paid = flag("paid") || process.env.EVAL_ALLOW_PAID === "1";
  const dryRun = flag("dry-run") || (guarded && !paid);
  if (guarded && !paid) {
    console.log(`${path.basename(datasetPath)} is a paid set: printing the dry-run plan only. Pass --paid (or EVAL_ALLOW_PAID=1) to run it.`);
  }
  const checked = items.filter((i) => i.check).length;
  if (checked) console.log(`Code-graded items (no judge): ${checked}`);

  let load = await loadRoutingCandidates();
  if (load.error && guarded && dryRun) {
    console.log(`Database unavailable (${load.error.trim().split("\n").pop()!.trim().slice(0, 120)}); using the catalog snapshot in evals/proxy/model-map.json for the estimate.`);
    load = { ...load, error: undefined, candidates: snapshotCandidates() } as typeof load;
  }
  if (load.error) throw new Error(`Could not load candidates: ${load.error}`);

  const modelFilter = arg("models")?.split(",").map((m) => m.trim());
  const models = modelFilter
    ? modelFilter.map((id) => byIdentifier(load.candidates, id)!)
    : load.candidates;

  const noJudge = flag("no-judge");
  const judge = noJudge
    ? undefined
    : byIdentifier(load.candidates, arg("judge") ?? process.env.EVAL_JUDGE_MODEL) ??
      defaultJudge(load.candidates, "anthropic");
  const crossJudge = noJudge
    ? undefined
    : byIdentifier(load.candidates, arg("cross-judge") ?? process.env.EVAL_CROSS_JUDGE_MODEL) ??
      // OpenAI, not Gemini: the Google key may be deliberately unpaid so that
      // Gemini failures demonstrate fallback, which would leave answers ungraded.
      defaultJudge(load.candidates.filter((c) => c.providerId !== judge?.providerId), "openai");
  const baseline = byIdentifier(load.candidates, arg("baseline")) ?? priciest(models);

  console.log(`Models (${models.length}): ${models.map((m) => m.modelIdentifier).join(", ")}`);
  console.log(`Judge: ${judge?.modelIdentifier ?? "none"} · Cross-judge: ${crossJudge?.modelIdentifier ?? "none"}`);
  console.log(`Baseline: ${baseline?.modelIdentifier ?? "none"}`);
  console.log(`Answer calls: ${items.length * models.length}`);

  const rerunFailed = flag("rerun-failed");
  if (rerunFailed && !arg("resume")) throw new Error("--rerun-failed is only valid with --resume <dir>");

  const runId = arg("resume")
    ? path.basename(arg("resume")!)
    : new Date().toISOString().replace(/[:.]/g, "-");
  const outDir = arg("resume") ?? path.join("reports", "evals", runId);
  const resultsPath = path.join(outDir, "results.jsonl");

  // Resume: keep finished results (read-only; also used by --dry-run).
  const done = new Map<string, EvalResult>();
  if (existsSync(resultsPath)) {
    for (const line of readFileSync(resultsPath, "utf8").split("\n").filter(Boolean)) {
      const r = JSON.parse(line) as EvalResult;
      done.set(`${r.itemId}|${r.modelId}`, r);
    }
    console.log(`Resuming with ${done.size} finished results`);
  }
  if (flag("save") && [...done.values()].some(isProxyLine)) {
    throw new Error(`Refusing --save: ${resultsPath} contains proxy (imported public-dataset) lines. Proxy data never writes ModelQualityPrior.`);
  }

  const jobs = items
    .flatMap((item) => models.map((model) => ({ item, model })))
    .map((j) => ({ ...j, plan: planJob(done.get(`${j.item.id}|${j.model.modelId}`), { noJudge, rerunFailed }) }))
    .filter((j) => j.plan !== "skip");
  const planCount = (p: string) => jobs.filter((j) => j.plan === p).length;
  console.log(`Planned: ${planCount("answer")} new answers · ${planCount("rerun")} re-runs · ${planCount("grade")} grade-only`);

  if (dryRun) {
    for (const j of jobs.filter((j) => j.plan === "rerun")) {
      const prev = done.get(`${j.item.id}|${j.model.modelId}`)!;
      console.log(
        `  re-run ${j.model.modelIdentifier} · ${j.item.task}/${j.item.difficulty} · ${j.item.id} ` +
          `(was ${prev.errorCode}, ${prev.outputTokens ?? "?"} output tokens; new budget ${retryBudget(j.item.maxTokens ?? DEFAULT_MAX_TOKENS)})`,
      );
    }
    const toEstimate = (subset: typeof jobs) =>
      subset.map((j) => ({
        item: j.item,
        model: j.model,
        answer: j.plan !== "grade",
        startTokens: j.plan === "rerun" ? retryBudget(j.item.maxTokens ?? DEFAULT_MAX_TOKENS) : undefined,
      }));
    const judged = jobs.filter((j) => !j.item.check);
    const codeGraded = jobs.filter((j) => j.item.check);
    const estJudged = estimateJobsCost(toEstimate(judged), DEFAULT_MAX_TOKENS, noJudge ? undefined : judge, noJudge ? undefined : crossJudge);
    // Code-graded items never call a judge.
    const estChecked = estimateJobsCost(toEstimate(codeGraded), DEFAULT_MAX_TOKENS);
    const addRange = (a: { low: number; high: number }, b: { low: number; high: number }) => ({ low: a.low + b.low, high: a.high + b.high });
    const est = codeGraded.length
      ? {
          answers: addRange(estJudged.answers, estChecked.answers),
          retries: addRange(estJudged.retries, estChecked.retries),
          judges: estJudged.judges,
          total: addRange(estJudged.total, estChecked.total),
        }
      : estJudged;
    const u = (n: number) => `$${n.toFixed(4)}`;
    if (guarded || flag("per-model-cost")) {
      console.log("Estimated answer cost per model (judges excluded):");
      for (const m of models) {
        const e = estimateJobsCost(toEstimate(jobs.filter((j) => j.model.modelId === m.modelId)), DEFAULT_MAX_TOKENS);
        console.log(`  ${m.modelIdentifier.padEnd(28)} ${m.providerId.padEnd(10)} ${u(e.answers.low)}–${u(e.total.high)}`);
      }
    }
    console.log(
      `Estimated cost (approximate; output 25–100% of max_tokens, judges ≈1.5× an answer; ` +
        `retries: none at the low end, every answer retried at the larger budget at the high end):\n` +
        `  answers ${u(est.answers.low)}–${u(est.answers.high)} · retries ${u(est.retries.low)}–${u(est.retries.high)} · ` +
        `judges ${u(est.judges.low)}–${u(est.judges.high)} · total ${u(est.total.low)}–${u(est.total.high)}`,
    );
    return;
  }
  if (guarded && !paid) throw new Error("unreachable: paid set without --paid");
  if (!noJudge && !judge) throw new Error("No judge model available; pass --judge or --no-judge");
  mkdirSync(outDir, { recursive: true });

  const registry = createDefaultProviderRegistry();

  async function call(model: ModelCandidate, messages: Array<{ role: string; content: string }>, maxTokens: number) {
    return registry.resolve(model.providerId).execute({
      modelId: model.modelId,
      providerId: model.providerId,
      modelIdentifier: model.modelIdentifier,
      messages,
      maxTokens,
      temperature: 0,
      requestId: `eval_${runId}`,
    });
  }

  const warnedJudges = new Set<string>();
  const warnedUnparsed = new Set<string>();

  async function grade(item: EvalItem, r: EvalResult): Promise<void> {
    if (item.check) {
      // Code-graded: no judge call, no judge cost.
      if (!r.success || !r.answer) return;
      const c = runCheck(item.check, r.answer, { codeRunner: runCodeTests });
      if (c.needsReview) {
        r.judgeReason = c.reason;
        return;
      }
      r.score = c.score;
      r.judgeReason = `check:${item.check.kind}: ${c.reason}`;
      r.checkKind = item.check.kind;
      return;
    }
    if (!judge || !r.success || !r.answer) return;
    const scores: Record<string, number> = {};
    const reasons: string[] = [];
    let judgeIn = 0;
    let judgeOut = 0;
    let judgeCost = 0;
    for (const j of judgesFor(r.providerId, judge, crossJudge)) {
      const judgeOnce = async (maxTokens: number) => {
        const res = await call(
          j,
          [
            { role: "system", content: JUDGE_SYSTEM_PROMPT },
            { role: "user", content: buildJudgePrompt(item, r.answer!) },
          ],
          maxTokens,
        );
        // Every call is paid, the retried one included.
        if (res.usage) {
          judgeIn += res.usage.inputTokens;
          judgeOut += res.usage.outputTokens;
          judgeCost += (res.usage.inputTokens / 1000) * j.inputPricePer1k + (res.usage.outputTokens / 1000) * j.outputPricePer1k;
        }
        return { res, verdict: res.success ? parseJudgeVerdict(res.content) : null };
      };
      let { res, verdict } = await judgeOnce(JUDGE_MAX_TOKENS);
      if (res.success && !verdict && isLengthFinish(res.finishReason)) {
        ({ res, verdict } = await judgeOnce(JUDGE_RETRY_MAX_TOKENS));
      }
      if (!res.success && !warnedJudges.has(j.modelIdentifier)) {
        warnedJudges.add(j.modelIdentifier);
        console.warn(`Judge ${j.modelIdentifier} failed: ${res.error?.code ?? "unknown"} ${res.error?.message ?? ""}`);
      }
      if (res.success && !verdict && !warnedUnparsed.has(j.modelIdentifier)) {
        warnedUnparsed.add(j.modelIdentifier);
        console.warn(
          `Judge ${j.modelIdentifier} gave an ${res.content?.trim() ? "unparseable" : "empty"} verdict ` +
            `(finish reason: ${res.finishReason ?? "unknown"}, output tokens: ${res.usage?.outputTokens ?? "?"})`,
        );
      }
      if (verdict) {
        scores[j.modelIdentifier] = verdict.score;
        reasons.push(verdict.reason);
      }
    }
    if (judgeIn || judgeOut) {
      r.judgeInputTokens = (r.judgeInputTokens ?? 0) + judgeIn;
      r.judgeOutputTokens = (r.judgeOutputTokens ?? 0) + judgeOut;
      r.judgeCostUsd = Math.round(((r.judgeCostUsd ?? 0) + judgeCost) * 1e8) / 1e8;
    }
    const values = Object.values(scores);
    if (values.length) {
      r.judgeScores = scores;
      r.score = Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 100) / 100;
      r.judgeReason = reasons.join(" | ");
    }
  }

  const priceOf = (model: ModelCandidate, inputTokens?: number, outputTokens?: number) =>
    inputTokens !== undefined && outputTokens !== undefined
      ? (inputTokens / 1000) * model.inputPricePer1k + (outputTokens / 1000) * model.outputPricePer1k
      : undefined;

  /** One answer call → result (success needs a non-empty answer). */
  async function answerOnce(item: EvalItem, model: ModelCandidate, maxTokens: number): Promise<EvalResult> {
    const res = await call(model, [{ role: "user", content: item.prompt }], maxTokens);
    const inputTokens = res.usage?.inputTokens;
    const outputTokens = res.usage?.outputTokens;
    return {
      itemId: item.id,
      task: item.task,
      difficulty: item.difficulty,
      modelId: model.modelId,
      modelIdentifier: model.modelIdentifier,
      providerId: model.providerId,
      // An empty answer is a failure, not an ungradable success.
      success: res.success && Boolean(res.content?.trim()),
      answer: res.content,
      errorCode: res.error?.code ?? (res.success && !res.content?.trim() ? "EMPTY_ANSWER" : undefined),
      inputTokens,
      outputTokens,
      latencyMs: res.latencyMs,
      costUsd: priceOf(model, inputTokens, outputTokens),
      finishReason: res.finishReason,
    };
  }

  /**
   * Answer, retrying once at retryBudget() when truncated. Both calls' cost
   * is kept (plus `priorCostUsd`, e.g. the failed call being re-run). Still
   * truncated after the larger budget → TRUNCATED (a real failure).
   */
  async function answer(item: EvalItem, model: ModelCandidate, startTokens: number, priorCostUsd = 0): Promise<EvalResult> {
    const max = item.maxTokens ?? DEFAULT_MAX_TOKENS;
    const bigger = retryBudget(max);
    let r = await answerOnce(item, model, startTokens);
    let spent = priorCostUsd + (r.costUsd ?? 0);
    let budget = startTokens;
    if (isTruncated(r, startTokens) && bigger > startTokens) {
      r = await answerOnce(item, model, bigger);
      spent += r.costUsd ?? 0;
      budget = bigger;
    }
    if (budget > max) r.retriedMaxTokens = budget;
    r.costUsd = Math.round(spent * 1e8) / 1e8;
    if (isTruncated(r, budget)) {
      r.success = false;
      r.errorCode = "TRUNCATED";
    }
    return r;
  }

  let finished = 0;
  const truncationLog = { retried: 0, fixed: 0, truncated: 0 };

  await pool(jobs, Number(arg("concurrency") ?? 4), async ({ item, model, plan }) => {
    const key = `${item.id}|${model.modelId}`;
    const previous = done.get(key);

    let r: EvalResult;
    if (plan === "grade") {
      r = previous!;
    } else if (plan === "rerun") {
      // The previous call ran out of budget: go straight to the larger one.
      // Its cost was spent, so it stays in costUsd.
      r = await answer(item, model, retryBudget(item.maxTokens ?? DEFAULT_MAX_TOKENS), previous!.costUsd ?? 0);
    } else {
      r = await answer(item, model, item.maxTokens ?? DEFAULT_MAX_TOKENS);
    }
    if (r.retriedMaxTokens) {
      truncationLog.retried++;
      if (r.success) truncationLog.fixed++;
      else if (r.errorCode === "TRUNCATED") truncationLog.truncated++;
    }

    await grade(item, r);
    done.set(key, r);
    appendFileSync(resultsPath, JSON.stringify(r) + "\n");
    finished++;
    if (finished % 20 === 0) console.log(`  ${finished}/${jobs.length}`);
  });

  if (truncationLog.retried) {
    console.log(
      `Larger token budget: ${truncationLog.retried} answer(s) · ${truncationLog.fixed} answered · ${truncationLog.truncated} still TRUNCATED`,
    );
  }

  // Last line per key wins (resume appends).
  const results = [...done.values()];

  if (judge) {
    const answered = results.filter((r) => r.success);
    const graded = answered.filter((r) => r.score !== undefined);
    console.log(`Graded ${graded.length}/${answered.length} successful answers`);
    if (answered.length > 0 && graded.length === 0) {
      writeFileSync(resultsPath, results.map((r) => JSON.stringify(r)).join("\n") + "\n");
      console.error("No answer was graded: every judge call failed. Check the judge models and their API keys.");
      process.exit(1);
    }
  }
  writeFileSync(resultsPath, results.map((r) => JSON.stringify(r)).join("\n") + "\n");

  // ── Policies ──
  const itemsById = new Map(items.map((i) => [i.id, i]));
  const routeChain = (itemId: string, policy: string, quality?: QualityTable) => {
    const item = itemsById.get(itemId);
    if (!item) return undefined;
    const routed = route(
      { messages: [{ role: "user", content: item.prompt }], maxTokens: item.maxTokens ?? DEFAULT_MAX_TOKENS },
      { models, policy, quality },
    );
    const d = routed.decision;
    return d ? [d.selected, ...d.fallbacks].map((s) => s.candidate.modelId) : undefined;
  };
  const routeItem = (itemId: string, policy: string, quality?: QualityTable) =>
    routeChain(itemId, policy, quality)?.[0];

  // Routed policies: with --with-fallback, scored like production (first
  // successful model in the chain, every attempt paid); otherwise the pick.
  const withFallback = flag("with-fallback");
  const routedPolicy = (name: string, subset: EvalResult[], policy: string, quality?: QualityTable) =>
    withFallback
      ? evaluatePolicyWithFallback(name, subset, (itemId) => routeChain(itemId, policy, quality))
      : evaluatePolicy(name, subset, (itemId) => routeItem(itemId, policy, quality));
  if (withFallback) console.log("Routed policies scored with fallback (--with-fallback)");

  // Quality predictor row (step 4), evaluated on a held-out split so its
  // priors never come from the items it is scored on.
  const holdout = Math.min(1, Math.max(0, Number(arg("holdout") ?? 0.5)));
  const isHeldOut = (itemId: string) => unitHash(itemId) < holdout;
  const trainResults = results.filter((r) => !isHeldOut(r.itemId));
  const testResults = results.filter((r) => isHeldOut(r.itemId));
  const trainGraded = trainResults.some((r) => r.score !== undefined);
  const qualityTable = trainGraded ? tableFromCells(buildQualityMatrix(trainResults)) : await tableFromDatabase();
  const qualitySource = trainGraded
    ? `training split of this run (${new Set(trainResults.map((r) => r.itemId)).size} items)`
    : `ModelQualityPrior in the database (${qualityTable.priors.size} rows${qualityTable.priors.size === 0 ? ": tier prior only" : ""})`;
  const bar = qualityBar("balanced");
  console.log(
    `Quality row: priors from ${qualitySource}; evaluated on ${new Set(testResults.map((r) => r.itemId)).size} held-out items (--holdout ${holdout})`,
  );

  const policies = [
    baseline && evaluatePolicy(`baseline (${baseline.modelIdentifier})`, results, () => baseline.modelId),
    ...["balanced", "cost_optimized", "quality_first"].map((policy) =>
      routedPolicy(`attentra ${policy}`, results, policy),
    ),
    evaluatePolicy("oracle (cheapest passing)", results, (_id, byModel) => oraclePick(byModel)),
    // Same held-out items for a like-for-like comparison with the quality row.
    routedPolicy("attentra balanced (holdout)", testResults, "balanced"),
    routedPolicy(`attentra quality (bar ${bar.toFixed(2)}, holdout)`, testResults, "balanced", qualityTable),
    evaluatePolicy("oracle (holdout)", testResults, (_id, byModel) => oraclePick(byModel)),
  ].filter((p): p is NonNullable<typeof p> => Boolean(p));

  const matrix = buildQualityMatrix(results);
  const costs = summarizeRunCosts(results);
  console.log(`Answer cost: $${costs.answerCostUsd.toFixed(6)} · Judge cost: $${costs.judgeCostUsd.toFixed(6)}`);
  const report = renderEvalReport({
    costs,
    runId,
    itemCount: items.length,
    models: models.map((m) => m.modelIdentifier),
    judges: [judge?.modelIdentifier, crossJudge?.modelIdentifier].filter((x): x is string => Boolean(x)),
    policies,
    baselineName: policies[0]?.name ?? "",
    matrix,
    failures: summarizeFailures(results),
  });
  writeFileSync(path.join(outDir, "summary.md"), report);
  console.log("\n" + report);
  console.log(`Wrote ${outDir}`);

  if (flag("save") && !noJudge) {
    const prisma = new PrismaClient();
    try {
      for (const c of matrix) {
        const data = {
          samples: c.samples,
          meanScore: c.meanScore,
          passRate: c.passRate,
          meanCostUsd: c.meanCostUsd,
          meanLatencyMs: c.meanLatencyMs,
          evalRunId: runId,
        };
        await prisma.modelQualityPrior.upsert({
          where: { modelId_taskType_difficulty: { modelId: c.modelId, taskType: c.task, difficulty: c.difficulty } },
          create: { modelId: c.modelId, taskType: c.task, difficulty: c.difficulty, ...data },
          update: data,
        });
      }
      console.log(`Saved ${matrix.length} ModelQualityPrior rows`);
    } finally {
      await prisma.$disconnect();
    }
  }
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
