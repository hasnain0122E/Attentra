/**
 * Attentra — Synthetic traffic (self-improving routing, step 9).
 *
 * Usage:
 *   npm run traffic:synthetic -- [--mode replay|live] [--rounds 1] [--seed 42]
 *     [--policy balanced] [--limit 100] [--budget 3] [--dry-run]
 *
 * Sends the eval prompts through the real in-process path: routeAndPersist
 * (Request + RoutingDecision) → ownership → prepareExecutionFlow →
 * ExecutionOrchestrator → recordExecutionOutcome → cost intelligence →
 * recordFeedback, so rows look exactly like API traffic. The bandit runs in
 * "on" mode for this run only (injected, environment untouched), so it
 * explores and learns from the outcomes between rounds.
 *
 * Every row is synthetic-marked (see src/lib/synthetic): request ids start
 * with "syn_" and Requests belong to the member-less Business
 * "synthetic-traffic".
 *
 * Modes:
 *   replay (default, free): candidates are restricted to the models with an
 *     eval result for the prompt; a stand-in provider returns that eval
 *     answer (or its failure, so Google's unpaid-key errors still exercise
 *     fallback). The eval judge's score becomes feedback: ≥ 4 thumbs up,
 *     ≤ 2 thumbs down, else no rating. Writes to the database.
 *   live (paid): real provider calls on LIGHT/MID models, graded by the eval
 *     judge; --limit requests (default 100), --budget USD hard stop.
 *
 * --dry-run prints the plan (and for live, the cost estimate) and writes
 * nothing.
 */

import { existsSync, readdirSync, readFileSync } from "fs";
import path from "path";

import { PrismaClient } from "@prisma/client";

import type { ApiKeyRequester } from "../src/lib/auth/resolve-requester";
import { persistRequestCostIntelligence } from "../src/lib/cost-intelligence";
import { buildJudgePrompt, JUDGE_SYSTEM_PROMPT, parseEvalDataset, parseJudgeVerdict } from "../src/lib/evals";
import type { EvalItem } from "../src/lib/evals/types";
import { ExecutionOrchestrator } from "../src/lib/execution";
import { NormalizedExecutionError } from "../src/lib/execution/errors";
import { createDefaultProviderRegistry, ProviderRegistry } from "../src/lib/execution/provider-registry";
import type { ExecutionProvider, ExecutionRequest } from "../src/lib/execution/types";
import type { ExecutionResult } from "../src/lib/routing/execution-plan";
import { recordExecutionOutcome, recordFeedback } from "../src/lib/outcomes";
import { prisma } from "../src/lib/prisma";
import { prepareExecutionFlow, routeAndPersist } from "../src/lib/routing";
import { loadGuardState } from "../src/lib/routing/bandit-guard";
import { loadRoutingCandidates } from "../src/lib/routing/database";
import { loadQualityTable, resetQualityTableCache } from "../src/lib/routing/quality-store";
import { route } from "../src/lib/routing/router";
import type { ModelCandidate, RoutingDecision } from "../src/lib/routing/types";
import { SYNTHETIC_BUSINESS_NAME, SYNTHETIC_REQUEST_PREFIX } from "../src/lib/synthetic";
import {
  addOutcome,
  buildReplayTable,
  emptyTally,
  feedbackFromScore,
  isPass,
  seededRandom,
  shuffle,
  simulateOrder,
  tallySummary,
  type PolicyTally,
  type ReplayEntry,
} from "../src/lib/synthetic/replay";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i !== -1 ? process.argv[i + 1] : undefined;
}
const flag = (name: string) => process.argv.includes(`--${name}`);

const JUDGE_ID = "claude-sonnet-5";
const JUDGE_MAX_TOKENS = 4000;
const LIVE_TIERS = new Set(["LIGHT", "MID"]);

function loadEvalRuns(): Array<{ name: string; rows: ReplayEntry[] }> {
  const root = path.join("reports", "evals");
  if (!existsSync(root)) return [];
  return readdirSync(root)
    .filter((d) => existsSync(path.join(root, d, "results.jsonl")))
    .map((d) => ({
      name: d,
      rows: readFileSync(path.join(root, d, "results.jsonl"), "utf8")
        .split("\n")
        .filter(Boolean)
        .map((l) => JSON.parse(l) as ReplayEntry),
    }));
}

/** Stand-in providers that return the eval answer for the current item. */
function replayRegistry(current: () => Map<string, ReplayEntry>): ProviderRegistry {
  const registry = new ProviderRegistry();
  for (const providerId of ["openai", "anthropic", "google"]) {
    const provider: ExecutionProvider = {
      providerId,
      providerName: `${providerId} (eval replay)`,
      supports: () => true,
      async execute(req: ExecutionRequest): Promise<ExecutionResult> {
        const e = current().get(req.modelIdentifier);
        const timestamp = new Date().toISOString();
        if (!e || !e.success) {
          // Message deliberately does not match "model not found": a replayed
          // failure never puts a model on hold.
          return {
            success: false,
            providerId,
            modelId: req.modelId,
            error: { code: (e?.errorCode ?? "MODEL_UNAVAILABLE") as never, message: "replayed eval failure", retryable: true },
            latencyMs: e?.latencyMs ?? 0,
            timestamp,
          };
        }
        const usage = { inputTokens: e.inputTokens ?? 0, outputTokens: e.outputTokens ?? 0 };
        return {
          success: true,
          providerId,
          modelId: req.modelId,
          providerRequestId: `replay_${e.itemId}`,
          content: e.answer ?? "",
          usage: { ...usage, totalTokens: usage.inputTokens + usage.outputTokens },
          latencyMs: e.latencyMs ?? 0,
          timestamp,
          finishReason: e.finishReason ?? "stop",
        } as ExecutionResult;
      },
      normalizeError: (error: unknown) =>
        new NormalizedExecutionError("UNKNOWN" as never, error instanceof Error ? error.message : "replay error", { provider: providerId }),
    };
    registry.register(provider);
  }
  return registry;
}

async function ensureSyntheticBusiness(db: PrismaClient): Promise<string> {
  const found = await db.business.findFirst({ where: { name: SYNTHETIC_BUSINESS_NAME }, select: { id: true } });
  if (found) return found.id;
  const created = await db.business.create({ data: { name: SYNTHETIC_BUSINESS_NAME }, select: { id: true } });
  return created.id;
}

const fmt$ = (n: number | null) => (n === null ? "—" : `$${n.toFixed(5)}`);
const pct = (n: number) => `${(n * 100).toFixed(1)}%`;

async function main() {
  const mode = arg("mode") ?? "replay";
  if (mode !== "replay" && mode !== "live") throw new Error(`--mode must be replay or live (got ${mode})`);
  const rounds = Math.max(1, Number(arg("rounds") ?? 1));
  const seed = Number(arg("seed") ?? 42);
  const policy = arg("policy") ?? "balanced";
  const limit = Number(arg("limit") ?? (mode === "live" ? 100 : Infinity));
  const budget = arg("budget") !== undefined ? Number(arg("budget")) : mode === "live" ? 3 : Infinity;
  const dryRun = flag("dry-run");

  const { items } = parseEvalDataset(readFileSync("evals/routing/prompts.jsonl", "utf8"));
  const byId = new Map(items.map((i) => [i.id, i]));
  const { table: replay, used, skipped } = buildReplayTable(loadEvalRuns());
  const load = await loadRoutingCandidates();
  const candidates = load.candidates;
  if (!candidates.length) throw new Error(`No active models loaded (${load.error ?? "empty catalog"}); is the database reachable?`);

  // Prompt pool per mode.
  const pool: EvalItem[] =
    mode === "replay" ? [...replay.keys()].map((id) => byId.get(id)).filter((i): i is EvalItem => !!i) : items;
  const replayModels = new Set([...replay.values()].flatMap((m) => [...m.keys()]));
  const liveFilter = (c: ModelCandidate) => LIVE_TIERS.has((c.tier ?? "").toUpperCase());

  const rand = seededRandom(seed);
  const schedule: EvalItem[] = [];
  for (let r = 0; r < rounds; r++) schedule.push(...shuffle(pool, rand));
  const planned = Math.min(schedule.length, limit);

  console.log(`Synthetic traffic · mode ${mode} · policy ${policy} · rounds ${rounds} · seed ${seed}`);
  if (mode === "replay") {
    console.log(`Eval runs used: ${used.join(", ")}${skipped.length ? ` (skipped, no successful answers: ${skipped.join(", ")})` : ""}`);
    console.log(`Prompts with eval results: ${pool.length} · models: ${[...replayModels].sort().join(", ")}`);
  } else {
    const live = candidates.filter(liveFilter);
    console.log(`Live candidates (LIGHT/MID): ${live.length} · judge ${JUDGE_ID}`);
    // Estimate from eval answers of the same models (median-sized answers), plus the judge.
    const evalRows = [...replay.values()].flatMap((m) => [...m.values()]).filter((e) => e.success);
    const liveIds = new Set(live.map((c) => c.modelIdentifier));
    const ans = evalRows.filter((e) => liveIds.has(e.modelIdentifier)).map((e) => e.costUsd ?? 0);
    const allRuns = loadEvalRuns().flatMap((r) => r.rows) as Array<ReplayEntry & { judgeCostUsd?: number }>;
    const judge = allRuns.map((r) => r.judgeCostUsd ?? 0).filter((x) => x > 0);
    const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
    const perReq = avg(ans) + avg(judge);
    console.log(
      `Cost estimate: ${planned} requests × ($${avg(ans).toFixed(5)} answer + $${avg(judge).toFixed(5)} judge) ≈ $${(planned * perReq).toFixed(2)} ` +
        `(high end ×2 for retries/long answers: $${(planned * perReq * 2).toFixed(2)}); hard stop at $${budget}.`,
    );
  }
  console.log(`Requests planned: ${planned}`);
  if (dryRun) {
    console.log("Dry run: nothing sent, nothing written.");
    return;
  }

  const businessId = await ensureSyntheticBusiness(prisma);
  const requester: ApiKeyRequester = { authType: "apiKey", userId: null, businessId, apiKeyId: "synthetic-traffic" };
  let currentEntries = new Map<string, ReplayEntry>();
  const registry = mode === "replay" ? replayRegistry(() => currentEntries) : createDefaultProviderRegistry();
  const orchestrator = new ExecutionOrchestrator(registry);
  const runTag = new Date().toISOString().replace(/[-:.TZ]/g, "").slice(0, 14);

  const tallies: Record<"bandit" | "balanced" | "quality_first", PolicyTally> = {
    bandit: emptyTally(),
    balanced: emptyTally(),
    quality_first: emptyTally(),
  };
  const perRound: Array<{ bandit: PolicyTally; balanced: PolicyTally; explored: number; overrides: number }> = [];
  let explored = 0;
  let overrides = 0;
  let guardTrippedRequests = 0;
  let written = 0;
  let spent = 0;
  let feedback = { up: 0, down: 0, none: 0 };
  let failed = 0;

  for (let n = 0; n < planned; n++) {
    const item = schedule[n];
    const round = Math.floor(n / pool.length);
    if (n > 0 && n % pool.length === 0) resetQualityTableCache(); // learn between rounds
    if (!perRound[round]) perRound[round] = { bandit: emptyTally(), balanced: emptyTally(), explored: 0, overrides: 0 };
    if (spent >= budget) {
      console.log(`Budget reached ($${spent.toFixed(4)} ≥ $${budget}); stopping.`);
      break;
    }

    currentEntries = replay.get(item.id) ?? new Map();
    const filter =
      mode === "replay" ? (c: ModelCandidate) => currentEntries.has(c.modelIdentifier) : liveFilter;
    const requestId = `${SYNTHETIC_REQUEST_PREFIX}${runTag}_${String(n).padStart(5, "0")}`;
    const messages = [{ role: "user", content: item.prompt }];

    const routing = await routeAndPersist(
      { messages, metadata: { requestId } },
      {
        policy,
        overrides: {
          qualityMode: "on",
          banditMode: "on",
          candidateFilter: filter,
          loadGuard: () => loadGuardState(Date.now(), { synthetic: true, noCache: true }),
        },
      },
    );
    if (!routing.success || !routing.decision || !routing.persisted?.success) {
      console.warn(`[${requestId}] routing/persistence failed: ${routing.error ?? "persistence failed"}`);
      failed++;
      continue;
    }
    if (!routing.decision.bandit) {
      // The quality table failed to load (the router then routes without
      // the predictor and the bandit, by design). Such a request tests
      // nothing here, so stop instead of diluting the run.
      throw new Error(
        `[${requestId}] routed without the bandit (quality table unavailable); stopping after ${written} request(s). Re-run to continue.`,
      );
    }
    await prisma.request.update({
      where: { id: requestId, userId: null, businessId: null, apiKeyId: null },
      data: { businessId },
    });
    const flow = prepareExecutionFlow(routing, requestId, routing.persisted?.decisionId);
    if (!flow.plan) {
      failed++;
      continue;
    }
    const result = await orchestrator.execute(flow.plan, messages, { prisma });
    await recordExecutionOutcome(prisma, {
      requestId,
      taskType: flow.plan.taskType,
      complexity: flow.plan.complexity,
      result,
    });
    if (result.success && result.usage && result.modelId) {
      await persistRequestCostIntelligence(prisma, {
        requestId,
        executedModelId: result.modelId,
        usage: { inputTokens: result.usage.inputTokens, outputTokens: result.usage.outputTokens },
        actualCost: result.actualCost,
      });
    }
    await prisma.request.update({
      where: { id: requestId },
      data: result.success
        ? { prompt: item.prompt, response: result.content ?? null, status: "SUCCESS", latencyMs: result.latencyMs ?? null }
        : { status: "FAILED", latencyMs: result.latencyMs ?? null },
    });
    written++;
    spent += Number(result.actualCost ?? 0);

    // Score the executed answer.
    const decision = routing.decision as RoutingDecision;
    const executed = decision.candidates.find((c) => c.candidate.modelId === result.modelId)?.candidate;
    let executedEntry: ReplayEntry | undefined;
    if (mode === "replay") {
      executedEntry = executed && result.success ? currentEntries.get(executed.modelIdentifier) : undefined;
    } else if (result.success && result.content && executed) {
      const judge = candidates.find((c) => c.modelIdentifier === JUDGE_ID);
      let score: number | undefined;
      if (judge) {
        const j = await registry.resolve(judge.providerId).execute({
          modelId: judge.modelId,
          providerId: judge.providerId,
          modelIdentifier: judge.modelIdentifier,
          messages: [
            { role: "system", content: JUDGE_SYSTEM_PROMPT },
            { role: "user", content: buildJudgePrompt(item, result.content) },
          ],
          maxTokens: JUDGE_MAX_TOKENS,
          temperature: 0,
          requestId: `${requestId}_judge`,
        });
        if (j.usage) spent += (j.usage.inputTokens / 1000) * judge.inputPricePer1k + (j.usage.outputTokens / 1000) * judge.outputPricePer1k;
        score = j.success ? parseJudgeVerdict(j.content)?.score : undefined;
      }
      executedEntry = {
        itemId: item.id,
        modelIdentifier: executed.modelIdentifier,
        providerId: executed.providerId,
        success: true,
        costUsd: Number(result.actualCost ?? 0),
        score,
      };
    }

    const rating = feedbackFromScore(executedEntry?.score);
    if (rating !== undefined) {
      await recordFeedback(prisma, requester, { requestId, rating, source: "api" });
      if (rating === 1) feedback.up++;
      else feedback.down++;
    } else feedback.none++;

    // Bandit stats.
    const b = decision.bandit;
    const qualityPickId = decision.quality?.pickedModelId ?? decision.candidates[0]?.candidate.modelId;
    if (b?.explored) {
      explored++;
      perRound[round].explored++;
    }
    if (b && b.pickedModelId !== qualityPickId) {
      overrides++;
      perRound[round].overrides++;
    }
    if (b?.guard?.tripped) guardTrippedRequests++;

    addOutcome(tallies.bandit, executedEntry);
    addOutcome(perRound[round].bandit, executedEntry);

    // Counterfactuals (replay only): what balanced (quality predictor, the
    // production pick) and quality_first would have produced.
    if (mode === "replay") {
      const idOf = (modelId: string) => decision.candidates.find((c) => c.candidate.modelId === modelId)?.candidate.modelIdentifier;
      const scoredOrder = decision.candidates.map((c) => c.candidate.modelIdentifier);
      const balancedFirst = qualityPickId ? idOf(qualityPickId) : undefined;
      const balancedEntry = simulateOrder(
        [balancedFirst, ...scoredOrder].filter((x): x is string => !!x),
        currentEntries,
      );
      addOutcome(tallies.balanced, balancedEntry);
      addOutcome(perRound[round].balanced, balancedEntry);

      const table = await loadQualityTable();
      const qf = route({ messages }, {
        models: candidates.filter(filter),
        policy: "quality_first",
        quality: table,
        qualityMode: "on",
      }).decision;
      const qfOrder = qf ? [qf.selected.candidate.modelIdentifier, ...qf.candidates.map((c) => c.candidate.modelIdentifier)] : [];
      addOutcome(tallies.quality_first, simulateOrder(qfOrder, currentEntries));
    }

    if ((n + 1) % 25 === 0) console.log(`  ${n + 1}/${planned} requests · spent $${spent.toFixed(4)}`);
  }

  const guard = await loadGuardState(Date.now(), { synthetic: true, noCache: true });

  console.log(`\nRows written: ${written} requests (each with RoutingDecision, ExecutionAttempt(s), RequestOutcome); failed before execution: ${failed}`);
  console.log(`Feedback: ${feedback.up} up · ${feedback.down} down · ${feedback.none} no rating`);
  console.log(`Recorded actual cost (catalog pricing): $${spent.toFixed(4)}`);
  console.log(`Bandit overrides of the quality pick: ${overrides} (${pct(overrides / Math.max(1, written))}) · explored: ${explored} (${pct(explored / Math.max(1, written))})`);
  console.log(`Guard: tripped on ${guardTrippedRequests} request(s); now ${guard.tripped ? `TRIPPED until ${guard.resumeAt}` : "ok"} · rolling override quality ${guard.rollingMean ?? "n/a"} vs floor ${guard.floor ?? "n/a"} (${guard.samples} samples)${guard.lastTripAt ? ` · last trip ${guard.lastTripAt}` : ""}`);

  const rows: Array<[string, PolicyTally]> = [["bandit (on)", tallies.bandit]];
  if (mode === "replay") rows.push(["balanced (quality pick)", tallies.balanced], ["quality_first", tallies.quality_first]);
  console.log(`\n${"policy".padEnd(26)} ${"requests".padStart(8)} ${"pass rate".padStart(10)} ${"cost/good".padStart(10)} ${"cost/req".padStart(10)}  (eval answer costs)`);
  for (const [name, t] of rows) {
    const s = tallySummary(t);
    console.log(`${name.padEnd(26)} ${String(t.requests).padStart(8)} ${pct(s.passRate).padStart(10)} ${fmt$(s.costPerGood).padStart(10)} ${fmt$(s.costPerRequest).padStart(10)}`);
  }
  if (mode === "replay" && perRound.length > 1) {
    console.log(`\nPer round: bandit pass / cost per good vs balanced · overrides · explored`);
    perRound.forEach((r, i) => {
      const bs = tallySummary(r.bandit);
      const qs = tallySummary(r.balanced);
      console.log(
        `  round ${i + 1}: ${pct(bs.passRate)} ${fmt$(bs.costPerGood)} vs ${pct(qs.passRate)} ${fmt$(qs.costPerGood)} · ${r.overrides} · ${r.explored}`,
      );
    });
  }
  void isPass;
}

main()
  .then(async () => {
    await prisma.$disconnect();
    process.exit(0);
  })
  .catch(async (error) => {
    console.error(error instanceof Error ? error.message : error);
    await prisma.$disconnect();
    process.exit(1);
  });
