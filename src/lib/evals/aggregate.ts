/**
 * Attentra — Eval aggregation (pure).
 *
 * Turns graded results into (a) a quality table per task × difficulty ×
 * model and (b) a comparison of routing policies against a baseline.
 */

import { PASS_SCORE, type EvalDifficulty, type EvalResult } from "./types";

export interface QualityCell {
  modelId: string;
  modelIdentifier: string;
  task: string;
  difficulty: EvalDifficulty;
  samples: number;
  meanScore: number;
  passRate: number;
  meanCostUsd: number;
  meanLatencyMs: number;
  /** Successful answers behind meanLatencyMs (0 → no latency to show). */
  latencySamples?: number;
}

const round = (n: number, d = 4) => Math.round(n * 10 ** d) / 10 ** d;

/**
 * Quality per model × task × difficulty. Failed calls count as score 1
 * (the user got nothing). Ungraded successes are skipped.
 */
export function buildQualityMatrix(results: EvalResult[]): QualityCell[] {
  const groups = new Map<string, EvalResult[]>();
  for (const r of results) {
    if (r.success && r.score === undefined) continue;
    const key = `${r.modelId}|${r.task}|${r.difficulty}`;
    const list = groups.get(key) ?? [];
    list.push(r);
    groups.set(key, list);
  }

  const cells: QualityCell[] = [];
  for (const list of groups.values()) {
    const first = list[0];
    const scores = list.map((r) => (r.success ? r.score! : 1));
    const costs = list.map((r) => r.costUsd ?? 0);
    const latencies = list.filter((r) => r.success && r.latencyMs).map((r) => r.latencyMs!);
    cells.push({
      modelId: first.modelId,
      modelIdentifier: first.modelIdentifier,
      task: first.task,
      difficulty: first.difficulty,
      samples: list.length,
      meanScore: round(scores.reduce((a, b) => a + b, 0) / scores.length, 3),
      passRate: round(scores.filter((s) => s >= PASS_SCORE).length / scores.length, 3),
      meanCostUsd: round(costs.reduce((a, b) => a + b, 0) / costs.length, 8),
      meanLatencyMs: latencies.length
        ? Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length)
        : 0,
      latencySamples: latencies.length,
    });
  }

  return cells.sort(
    (a, b) =>
      a.task.localeCompare(b.task) ||
      a.difficulty.localeCompare(b.difficulty) ||
      b.meanScore - a.meanScore,
  );
}

export interface PolicyOutcome {
  name: string;
  items: number;
  totalCostUsd: number;
  meanScore: number;
  passRate: number;
  /** Total cost divided by number of passing answers (north-star metric). */
  costPerGoodAnswer: number | null;
  /** Share of items served by a fallback (only with --with-fallback). */
  fallbackRate?: number;
}

/** Index results by item → model. */
export function indexResults(results: EvalResult[]): Map<string, Map<string, EvalResult>> {
  const byItem = new Map<string, Map<string, EvalResult>>();
  for (const r of results) {
    const m = byItem.get(r.itemId) ?? new Map<string, EvalResult>();
    m.set(r.modelId, r);
    byItem.set(r.itemId, m);
  }
  return byItem;
}

/**
 * Evaluate a policy that picks one model per item.
 * Items whose pick has no graded result are skipped.
 */
export function evaluatePolicy(
  name: string,
  results: EvalResult[],
  pick: (itemId: string, byModel: Map<string, EvalResult>) => string | undefined,
): PolicyOutcome {
  const byItem = indexResults(results);
  let items = 0;
  let cost = 0;
  let scoreSum = 0;
  let passes = 0;

  for (const [itemId, byModel] of byItem) {
    const modelId = pick(itemId, byModel);
    const r = modelId ? byModel.get(modelId) : undefined;
    if (!r || (r.success && r.score === undefined)) continue;
    const score = r.success ? r.score! : 1;
    items++;
    cost += r.costUsd ?? 0;
    scoreSum += score;
    if (score >= PASS_SCORE) passes++;
  }

  return {
    name,
    items,
    totalCostUsd: round(cost, 6),
    meanScore: items ? round(scoreSum / items, 3) : 0,
    passRate: items ? round(passes / items, 3) : 0,
    costPerGoodAnswer: passes ? round(cost / passes, 6) : null,
  };
}

/**
 * Oracle pick: the cheapest model that passed this item, else the
 * best-scoring one. Upper bound on what a perfect router could save.
 */
export function oraclePick(byModel: Map<string, EvalResult>): string | undefined {
  const graded = [...byModel.values()].filter((r) => r.success && r.score !== undefined);
  const passing = graded.filter((r) => r.score! >= PASS_SCORE);
  if (passing.length) {
    return passing.sort((a, b) => (a.costUsd ?? 0) - (b.costUsd ?? 0))[0].modelId;
  }
  return graded.sort((a, b) => b.score! - a.score!)[0]?.modelId;
}

/**
 * Evaluate a routed policy the way production serves it: walk the
 * decision's [selected, ...fallbacks] and score the first model whose
 * answer succeeded. The cost of every attempted model counts, failed
 * attempts included. Models with no result for the item are skipped (not
 * attempted). If no attempt succeeded, the item scores 1. An item whose
 * served answer is ungraded is skipped, as in evaluatePolicy.
 */
export function evaluatePolicyWithFallback(
  name: string,
  results: EvalResult[],
  chain: (itemId: string, byModel: Map<string, EvalResult>) => string[] | undefined,
): PolicyOutcome {
  const byItem = indexResults(results);
  let items = 0;
  let cost = 0;
  let scoreSum = 0;
  let passes = 0;
  let fallbacks = 0;

  for (const [itemId, byModel] of byItem) {
    const order = chain(itemId, byModel) ?? [];
    let itemCost = 0;
    let attempts = 0;
    let served: EvalResult | undefined;
    for (const modelId of order) {
      const r = byModel.get(modelId);
      if (!r) continue;
      attempts++;
      itemCost += r.costUsd ?? 0;
      if (r.success) {
        served = r;
        break;
      }
    }
    if (attempts === 0) continue;
    if (served && served.score === undefined) continue;

    const score = served ? served.score! : 1;
    items++;
    cost += itemCost;
    scoreSum += score;
    if (score >= PASS_SCORE) passes++;
    if (served && attempts > 1) fallbacks++;
  }

  return {
    name,
    items,
    totalCostUsd: round(cost, 6),
    meanScore: items ? round(scoreSum / items, 3) : 0,
    passRate: items ? round(passes / items, 3) : 0,
    costPerGoodAnswer: passes ? round(cost / passes, 6) : null,
    fallbackRate: items ? round(fallbacks / items, 3) : 0,
  };
}

/** Total answer cost and total judge cost of a run. */
export function summarizeRunCosts(results: EvalResult[]): { answerCostUsd: number; judgeCostUsd: number } {
  let answer = 0;
  let judge = 0;
  for (const r of results) {
    answer += r.costUsd ?? 0;
    judge += r.judgeCostUsd ?? 0;
  }
  return { answerCostUsd: round(answer, 6), judgeCostUsd: round(judge, 6) };
}
