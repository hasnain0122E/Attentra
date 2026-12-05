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
 *   --tasks <list>       Only these task types (e.g. CODING,REASONING)
 *   --concurrency <n>    Parallel provider calls (default 4)
 *   --judge <id>         Primary judge model identifier
 *                        (default: EVAL_JUDGE_MODEL, else priciest Anthropic model)
 *   --cross-judge <id>   Second judge for answers from the judge's own provider
 *                        (default: EVAL_CROSS_JUDGE_MODEL, else priciest Google model)
 *   --no-judge           Skip grading (collect answers, cost, latency only)
 *   --baseline <id>      Baseline model identifier (default: priciest candidate)
 *   --resume <dir>       Reuse answers/grades already in <dir>/results.jsonl
 *   --save               Upsert ModelQualityPrior rows from this run
 *   --holdout <f>        Fraction of items held out for the quality-predictor
 *                        row (default 0.5). Its priors are recomputed from the
 *                        other (training) items of this run when graded
 *                        results exist, else read from ModelQualityPrior.
 *   --dry-run            Validate dataset and print the plan; call no provider
 *
 * Output: reports/evals/<runId>/results.jsonl and summary.md
 *
 * Requires DATABASE_URL and provider API keys in the environment.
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
  evaluatePolicy,
  judgesFor,
  oraclePick,
  parseEvalDataset,
  parseJudgeVerdict,
  renderEvalReport,
  type EvalItem,
  type EvalResult,
} from "../src/lib/evals";
import { createDefaultProviderRegistry } from "../src/lib/execution/provider-registry";
import { loadRoutingCandidates } from "../src/lib/routing/database";
import { route } from "../src/lib/routing/router";
import { emptyQualityTable, priorKey, qualityBar, type QualityTable } from "../src/lib/routing/quality";
import type { ModelCandidate } from "../src/lib/routing/types";

// Reasoning models (gpt-5 family) spend part of the output budget on hidden
// reasoning; 1024 left some answers empty.
const DEFAULT_MAX_TOKENS = 4096;
const JUDGE_MAX_TOKENS = 200;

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
  const limit = Number(arg("limit") ?? 0);
  if (limit > 0) items = items.slice(0, limit);

  console.log(`Dataset: ${parsed.items.length} items (${items.length} selected)`);
  console.log("Coverage:", datasetCoverage(items));

  const load = await loadRoutingCandidates();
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

  if (flag("dry-run")) return;
  if (!noJudge && !judge) throw new Error("No judge model available; pass --judge or --no-judge");

  const runId = arg("resume")
    ? path.basename(arg("resume")!)
    : new Date().toISOString().replace(/[:.]/g, "-");
  const outDir = arg("resume") ?? path.join("reports", "evals", runId);
  mkdirSync(outDir, { recursive: true });
  const resultsPath = path.join(outDir, "results.jsonl");

  // Resume: keep finished results.
  const done = new Map<string, EvalResult>();
  if (existsSync(resultsPath)) {
    for (const line of readFileSync(resultsPath, "utf8").split("\n").filter(Boolean)) {
      const r = JSON.parse(line) as EvalResult;
      done.set(`${r.itemId}|${r.modelId}`, r);
    }
    console.log(`Resuming with ${done.size} finished results`);
  }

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

  async function grade(item: EvalItem, r: EvalResult): Promise<void> {
    if (!judge || !r.success || !r.answer) return;
    const scores: Record<string, number> = {};
    const reasons: string[] = [];
    for (const j of judgesFor(r.providerId, judge, crossJudge)) {
      const res = await call(
        j,
        [
          { role: "system", content: JUDGE_SYSTEM_PROMPT },
          { role: "user", content: buildJudgePrompt(item, r.answer) },
        ],
        JUDGE_MAX_TOKENS,
      );
      if (!res.success && !warnedJudges.has(j.modelIdentifier)) {
        warnedJudges.add(j.modelIdentifier);
        console.warn(`Judge ${j.modelIdentifier} failed: ${res.error?.code ?? "unknown"} ${res.error?.message ?? ""}`);
      }
      const verdict = res.success ? parseJudgeVerdict(res.content) : null;
      if (verdict) {
        scores[j.modelIdentifier] = verdict.score;
        reasons.push(verdict.reason);
      }
    }
    const values = Object.values(scores);
    if (values.length) {
      r.judgeScores = scores;
      r.score = Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 100) / 100;
      r.judgeReason = reasons.join(" | ");
    }
  }

  const jobs = items.flatMap((item) => models.map((model) => ({ item, model })));
  let finished = 0;

  await pool(jobs, Number(arg("concurrency") ?? 4), async ({ item, model }) => {
    const key = `${item.id}|${model.modelId}`;
    const previous = done.get(key);
    if (previous && (noJudge || previous.score !== undefined || !previous.success)) return;

    let r: EvalResult;
    if (previous) {
      r = previous;
    } else {
      const res = await call(model, [{ role: "user", content: item.prompt }], item.maxTokens ?? DEFAULT_MAX_TOKENS);
      const inputTokens = res.usage?.inputTokens;
      const outputTokens = res.usage?.outputTokens;
      r = {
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
        costUsd:
          inputTokens !== undefined && outputTokens !== undefined
            ? (inputTokens / 1000) * model.inputPricePer1k + (outputTokens / 1000) * model.outputPricePer1k
            : undefined,
      };
    }

    await grade(item, r);
    done.set(key, r);
    appendFileSync(resultsPath, JSON.stringify(r) + "\n");
    finished++;
    if (finished % 20 === 0) console.log(`  ${finished}/${jobs.length}`);
  });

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
  const routeItem = (itemId: string, policy: string, quality?: QualityTable) => {
    const item = itemsById.get(itemId);
    if (!item) return undefined;
    const routed = route(
      { messages: [{ role: "user", content: item.prompt }], maxTokens: item.maxTokens ?? DEFAULT_MAX_TOKENS },
      { models, policy, quality },
    );
    return routed.decision?.selected.candidate.modelId;
  };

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
      evaluatePolicy(`attentra ${policy}`, results, (itemId) => {
        const item = itemsById.get(itemId);
        if (!item) return undefined;
        const routed = route(
          { messages: [{ role: "user", content: item.prompt }], maxTokens: item.maxTokens ?? DEFAULT_MAX_TOKENS },
          { models, policy },
        );
        return routed.decision?.selected.candidate.modelId;
      }),
    ),
    evaluatePolicy("oracle (cheapest passing)", results, (_id, byModel) => oraclePick(byModel)),
    // Same held-out items for a like-for-like comparison with the quality row.
    evaluatePolicy("attentra balanced (holdout)", testResults, (itemId) => routeItem(itemId, "balanced")),
    evaluatePolicy(`attentra quality (bar ${bar.toFixed(2)}, holdout)`, testResults, (itemId) =>
      routeItem(itemId, "balanced", qualityTable),
    ),
    evaluatePolicy("oracle (holdout)", testResults, (_id, byModel) => oraclePick(byModel)),
  ].filter((p): p is NonNullable<typeof p> => Boolean(p));

  const matrix = buildQualityMatrix(results);
  const report = renderEvalReport({
    runId,
    itemCount: items.length,
    models: models.map((m) => m.modelIdentifier),
    judges: [judge?.modelIdentifier, crossJudge?.modelIdentifier].filter((x): x is string => Boolean(x)),
    policies,
    baselineName: policies[0]?.name ?? "",
    matrix,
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
