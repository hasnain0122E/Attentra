/**
 * Attentra — Offline bandit simulation (pure, no I/O, no API calls)
 *
 * Self-improving routing, step 5.
 *
 * Replays an existing eval run: each round draws an item, lets a policy
 * pick one of the models that answered it, and reads the real judge score
 * and cost from the results. The bandit and the "quality" policy receive
 * the reward of their own picks as live evidence ("quality_static" does
 * not); failed answers give no quality evidence (as in production) but
 * still count as a miss for pass rate and cost.
 *
 * Regret per round is measured against the oracle (cheapest passing
 * model) on the bandit's own utility scale:
 *   u = quality − λ · cost / maxCostOfItem, quality = (score − 1) / 4,
 *   a failed answer has quality 0.
 *
 * Drift guard (step 10, optional, on by default in the CLI): the real
 * guard rule (evaluateGuard from bandit-guard-core.ts) watches rounds where
 * the bandit's pick differs from the quality predictor's pick. Each round
 * is GUARD_ROUND_MS of simulated time, so the 24 h cool-down lasts
 * GUARD_COOLDOWN_MS / GUARD_ROUND_MS rounds. While tripped, the round uses
 * the quality predictor's pick.
 */

import { runBandit, mulberry32 } from "./bandit";
import { evaluateGuard, type GuardSample } from "./bandit-guard-core";
import {
  emptyQualityTable,
  liveKey,
  predictQuality,
  priorKey,
  qualityBar,
  selectByQuality,
  type DifficultyBand,
  type LiveSettings,
  type QualityLiveEntry,
  type QualityPrediction,
  type QualityTable,
} from "./quality";
import type { ModelCandidate, ModelScore } from "./types";

/** Minimal eval result line (reports/evals/<runId>/results.jsonl). */
export interface SimResult {
  itemId: string;
  task: string;
  difficulty: DifficultyBand;
  modelId: string;
  modelIdentifier?: string;
  providerId?: string;
  /** Model tier (LIGHT/MID/HEAVY) when the line carries it (proxy runs). */
  tier?: string;
  success: boolean;
  score?: number;
  costUsd?: number;
}

export const SIM_PASS_SCORE = 4;

/**
 * "quality": the Phase 4 predictor learning from its own picks (live
 * evidence, as in production). "quality_static": the same predictor on
 * static priors only (the pre-Phase 11 simulator baseline).
 */
export type SimPolicy = "bandit" | "quality" | "quality_static" | "cheapest" | "oracle";

export interface SimSummary {
  policy: SimPolicy;
  rounds: number;
  passRate: number;
  meanCostUsd: number;
  costPerGoodAnswer: number | null;
  /** Cumulative regret vs the oracle at 10%, 50% and 100% of rounds. */
  regret: { at10: number; at50: number; at100: number };
  /** Bandit only: share of rounds where it explored (pick ≠ greedy). */
  explorationRate?: number;
  /** Bandit only: share of rounds where its pick ≠ the quality predictor's. */
  overrideRate?: number;
  /** Bandit with guard: trips, and rounds served by the quality pick while tripped. */
  guard?: { trips: number; trippedRounds: number };
}

/** Simulated time per round for the guard (one request per minute). */
export const GUARD_ROUND_MS = 60_000;

export interface SimOptions {
  rounds: number;
  seed: number;
  policyName?: string;
  /** Static eval priors for the quality baseline and the bandit's prior. */
  priors?: QualityTable["priors"];
  maxExplore?: number;
  /** Apply the drift guard to the bandit (default false here; the CLI defaults on). */
  guard?: boolean;
  /** Simulated milliseconds per round for the guard clock. */
  roundMs?: number;
  /** How fast live evidence counts (default: production constants). */
  liveSettings?: LiveSettings;
}

interface Item {
  itemId: string;
  task: string;
  difficulty: DifficultyBand;
  results: SimResult[];
}

const quality = (r: SimResult) => (r.success && r.score !== undefined ? (r.score - 1) / 4 : 0);
const passes = (r: SimResult) => r.success && r.score !== undefined && r.score >= SIM_PASS_SCORE;

/** Group results by item; keep items with at least one graded or failed answer. */
export function groupItems(results: SimResult[]): Item[] {
  const byItem = new Map<string, Item>();
  for (const r of results) {
    if (r.success && r.score === undefined) continue; // ungraded success: unknown
    const item = byItem.get(r.itemId) ?? { itemId: r.itemId, task: r.task, difficulty: r.difficulty, results: [] };
    item.results.push(r);
    byItem.set(r.itemId, item);
  }
  return [...byItem.values()].sort((a, b) => a.itemId.localeCompare(b.itemId));
}

function toScored(results: SimResult[]): ModelScore[] {
  return results.map((r) => ({
    candidate: {
      modelId: r.modelId,
      providerId: r.providerId ?? "unknown",
      modelIdentifier: r.modelIdentifier ?? r.modelId,
      displayName: r.modelIdentifier ?? r.modelId,
      capabilities: [],
      ...(r.tier ? { tier: r.tier } : {}),
      inputPricePer1k: 0,
      outputPricePer1k: 0,
      active: true,
    } as ModelCandidate,
    score: 0,
    factors: { costScore: 0, latencyScore: 0, capabilityScore: 0, projectedCost: r.costUsd ?? 0 },
    explanation: "",
  }));
}

function addLive(map: Map<string, QualityLiveEntry>, key: string, q: number) {
  const e = map.get(key) ?? { meanQuality: 0, samples: 0 };
  const samples = e.samples + 1;
  map.set(key, { meanQuality: e.meanQuality + (q - e.meanQuality) / samples, samples });
}

/**
 * Simulate one policy. Every policy sees the same item sequence (seeded).
 */
export function simulate(results: SimResult[], policy: SimPolicy, opts: SimOptions): SimSummary {
  const items = groupItems(results);
  const policyName = opts.policyName ?? "balanced";
  const lambda = 0.3;
  const table: QualityTable = {
    ...emptyQualityTable(),
    priors: opts.priors ?? new Map(),
    ...(opts.liveSettings ? { liveSettings: opts.liveSettings } : {}),
  };
  const draw = mulberry32(opts.seed);
  const bar = qualityBar(policyName, undefined);

  let picks = 0;
  let good = 0;
  let cost = 0;
  let regret = 0;
  const checkpoints = { at10: 0, at50: 0, at100: 0 };
  const c10 = Math.max(1, Math.round(opts.rounds * 0.1));
  const c50 = Math.max(1, Math.round(opts.rounds * 0.5));
  let explored = 0;
  let overrides = 0;
  const guardSamples: GuardSample[] = [];
  const roundMs = opts.roundMs ?? GUARD_ROUND_MS;
  let trips = 0;
  let trippedRounds = 0;
  let lastTrip: string | undefined;
  const qualityPick = (scored: ModelScore[], item: Item) => {
    const preds = new Map<string, QualityPrediction>(
      scored.map((s) => [s.candidate.modelId, predictQuality(s.candidate, item.task, item.difficulty, table)]),
    );
    return selectByQuality(scored, preds, bar).selected.candidate.modelId;
  };

  if (items.length === 0) {
    return { policy, rounds: 0, passRate: 0, meanCostUsd: 0, costPerGoodAnswer: null, regret: checkpoints };
  }

  for (let round = 1; round <= opts.rounds; round++) {
    const item = items[Math.floor(draw() * items.length)];
    const scored = toScored(item.results);
    const byModel = new Map(item.results.map((r) => [r.modelId, r]));
    const maxCost = Math.max(...item.results.map((r) => r.costUsd ?? 0), 0);
    const utility = (r: SimResult) => quality(r) - (maxCost > 0 ? lambda * ((r.costUsd ?? 0) / maxCost) : 0);

    const oracle = oracleOf(item.results);
    let chosen: SimResult;
    if (policy === "oracle") {
      chosen = oracle;
    } else if (policy === "cheapest") {
      chosen = [...item.results].sort((a, b) => (a.costUsd ?? 0) - (b.costUsd ?? 0) || a.modelId.localeCompare(b.modelId))[0];
    } else if (policy === "quality" || policy === "quality_static") {
      chosen = byModel.get(qualityPick(scored, item))!;
    } else {
      const res = runBandit({
        scored,
        table,
        taskType: item.task,
        band: item.difficulty,
        policyName,
        seed: `sim:${opts.seed}:${round}`,
        costWeight: lambda,
        maxExplore: opts.maxExplore,
      });
      const qPick = qualityPick(scored, item);
      const banditPick = res.pick.candidate.modelId;
      const now = new Date(round * roundMs);
      let tripped = false;
      if (opts.guard) {
        const state = evaluateGuard(guardSamples, now);
        tripped = state.tripped;
        if (state.lastTripAt && state.lastTripAt !== lastTrip) {
          trips++;
          lastTrip = state.lastTripAt;
        }
      }
      if (tripped) trippedRounds++;
      const overriding = !tripped && banditPick !== qPick;
      if (res.explored && !tripped) explored++;
      if (overriding) overrides++;
      chosen = byModel.get(tripped ? qPick : banditPick)!;
      // The guard watches overrides with a produced answer (errors excluded).
      if (opts.guard && overriding && chosen.success && chosen.score !== undefined) {
        guardSamples.push({ at: now, quality: quality(chosen), bar });
      }
    }
    // Live evidence from the policy's own picks (bandit and quality); only
    // produced answers are evidence, as in production.
    if ((policy === "bandit" || policy === "quality") && chosen.success && chosen.score !== undefined) {
      const q = quality(chosen);
      addLive(table.live, liveKey(chosen.modelId, item.task), q);
      addLive(table.liveBand, priorKey(chosen.modelId, item.task, item.difficulty), q);
    }

    picks++;
    cost += chosen.costUsd ?? 0;
    if (passes(chosen)) good++;
    regret += Math.max(0, utility(oracle) - utility(chosen));
    if (round === c10) checkpoints.at10 = regret;
    if (round === c50) checkpoints.at50 = regret;
    if (round === opts.rounds) checkpoints.at100 = regret;
  }

  const r4 = (n: number) => Math.round(n * 10_000) / 10_000;
  return {
    policy,
    rounds: picks,
    passRate: r4(good / picks),
    meanCostUsd: cost / picks,
    costPerGoodAnswer: good ? cost / good : null,
    regret: { at10: r4(checkpoints.at10), at50: r4(checkpoints.at50), at100: r4(checkpoints.at100) },
    ...(policy === "bandit"
      ? {
          explorationRate: r4(explored / picks),
          overrideRate: r4(overrides / picks),
          ...(opts.guard ? { guard: { trips, trippedRounds } } : {}),
        }
      : {}),
  };
}

/** Cheapest passing answer, else the best-scoring, else the first. */
export function oracleOf(results: SimResult[]): SimResult {
  const passing = results.filter(passes).sort((a, b) => (a.costUsd ?? 0) - (b.costUsd ?? 0));
  if (passing.length) return passing[0];
  return [...results].sort((a, b) => quality(b) - quality(a) || (a.costUsd ?? 0) - (b.costUsd ?? 0))[0];
}

/** Static priors (passRate per model × task × band) from results. */
export function priorsFromResults(results: SimResult[]): QualityTable["priors"] {
  const acc = new Map<string, { pass: number; n: number }>();
  for (const r of results) {
    if (r.success && r.score === undefined) continue;
    const k = priorKey(r.modelId, r.task, r.difficulty);
    const e = acc.get(k) ?? { pass: 0, n: 0 };
    e.n++;
    if (passes(r)) e.pass++;
    acc.set(k, e);
  }
  return new Map([...acc].map(([k, e]) => [k, { passRate: e.pass / e.n, samples: e.n }]));
}
