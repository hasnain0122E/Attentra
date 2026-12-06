/**
 * Attentra — Synthetic traffic replay helpers (pure, no I/O).
 *
 * Replay mode answers a routed request with the eval result for the same
 * (prompt, model) instead of calling a provider, and turns the eval judge's
 * score into the feedback a user would have given.
 */

import type { OutcomeRating } from "@/lib/outcomes/signals";

/** One eval answer, as stored in reports/evals/<run>/results.jsonl. */
export interface ReplayEntry {
  itemId: string;
  modelIdentifier: string;
  providerId: string;
  success: boolean;
  answer?: string;
  inputTokens?: number;
  outputTokens?: number;
  latencyMs?: number;
  costUsd?: number;
  score?: number;
  errorCode?: string;
  finishReason?: string;
}

/** itemId → modelIdentifier → entry. */
export type ReplayTable = Map<string, Map<string, ReplayEntry>>;

/**
 * Build the replay table from eval runs, oldest run first: a later run's
 * answer for the same (item, model) replaces an earlier one, and within a
 * run the last line wins (resumed runs append). Runs with no successful
 * answer are skipped (nothing to replay; the caller passes them anyway).
 */
export function buildReplayTable(runs: Array<{ name: string; rows: ReplayEntry[] }>): {
  table: ReplayTable;
  used: string[];
  skipped: string[];
} {
  const table: ReplayTable = new Map();
  const used: string[] = [];
  const skipped: string[] = [];
  for (const run of [...runs].sort((a, b) => a.name.localeCompare(b.name))) {
    if (!run.rows.some((r) => r.success)) {
      skipped.push(run.name);
      continue;
    }
    used.push(run.name);
    for (const r of run.rows) {
      const byModel = table.get(r.itemId) ?? new Map<string, ReplayEntry>();
      byModel.set(r.modelIdentifier, r);
      table.set(r.itemId, byModel);
    }
  }
  return { table, used, skipped };
}

/** Score ≥ 4 → thumbs up, ≤ 2 → thumbs down, otherwise no rating. */
export function feedbackFromScore(score: number | undefined): OutcomeRating | undefined {
  if (typeof score !== "number" || !Number.isFinite(score)) return undefined;
  if (score >= 4) return 1;
  if (score <= 2) return -1;
  return undefined;
}

/** A good answer: graded and score ≥ 4 (the eval pass threshold). */
export const isPass = (e: ReplayEntry | undefined): boolean =>
  !!e && e.success && typeof e.score === "number" && e.score >= 4;

/**
 * What a policy's pick would have produced: the first model in `order`
 * whose replayed answer succeeded (provider failures fall through, like
 * fallback). Undefined when every model failed.
 */
export function simulateOrder(order: string[], byModel: Map<string, ReplayEntry>): ReplayEntry | undefined {
  for (const id of order) {
    const e = byModel.get(id);
    if (e?.success) return e;
  }
  return undefined;
}

export interface PolicyTally {
  requests: number;
  passes: number;
  costUsd: number;
}

export const emptyTally = (): PolicyTally => ({ requests: 0, passes: 0, costUsd: 0 });

export function addOutcome(t: PolicyTally, e: ReplayEntry | undefined): void {
  t.requests += 1;
  if (isPass(e)) t.passes += 1;
  if (e?.success) t.costUsd += e.costUsd ?? 0;
}

export function tallySummary(t: PolicyTally): { passRate: number; costPerGood: number | null; costPerRequest: number } {
  return {
    passRate: t.requests ? t.passes / t.requests : 0,
    costPerGood: t.passes ? t.costUsd / t.passes : null,
    costPerRequest: t.requests ? t.costUsd / t.requests : 0,
  };
}

/** Deterministic PRNG (mulberry32) and Fisher–Yates shuffle. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffle<T>(xs: T[], rand: () => number): T[] {
  const out = [...xs];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
