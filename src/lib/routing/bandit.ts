/**
 * Attentra — Self-tuning router: contextual bandit (pure, no I/O)
 *
 * Self-improving routing, step 5.
 *
 * Thompson sampling over the scored candidates of one request. Context is
 * (taskType, difficulty band). Each arm's answer quality is Beta(a, b):
 *
 *   prior:  a0 = p·S, b0 = (1 − p)·S        (S = PRIOR_STRENGTH)
 *   live:   a  = a0 + q̄·n, b = b0 + (1 − q̄)·n   (n ≤ LIVE_SAMPLE_CAP)
 *
 * p is the Phase 4 prediction computed from the tier prior and eval
 * priors only. Live evidence is added here once instead of inside p, so it
 * is not counted twice; eval evidence is not added again either.
 *
 * Errored requests are never evidence (the loader excludes them): errors
 * are availability, which the fallback chain handles.
 *
 * utility = θ − λ · projectedCost / maxProjectedCost, θ ~ Beta(a, b).
 * Only arms whose posterior mean clears qualityBar − SAFETY_MARGIN can be
 * picked. Randomness is a seeded PRNG, so one request id always routes the
 * same way.
 */

import {
  liveEvidence,
  predictQuality,
  qualityBar,
  selectByQuality,
  type DifficultyBand,
  type QualityPrediction,
  type QualityTable,
} from "./quality";
import type { ModelScore } from "./types";
import { settingRaw } from "@/lib/settings/runtime";

export type BanditMode = "off" | "shadow" | "on";

/** Pseudo-count given to the Phase 4 prediction. */
export const PRIOR_STRENGTH = 10;

/** Arms must have posterior mean ≥ qualityBar − SAFETY_MARGIN. */
export const SAFETY_MARGIN = 0.1;

export const DEFAULT_MAX_EXPLORE = 0.15;

export const POLICY_COST_WEIGHTS: Record<string, number> = {
  cost_optimized: 0.5,
  balanced: 0.3,
  speed_first: 0.3,
  quality_first: 0.1,
};

export const DEFAULT_COST_WEIGHT = 0.3;

export interface BanditArm {
  modelId: string;
  a: number;
  b: number;
  mean: number;
  sample: number;
  utility: number;
}

export interface BanditResult {
  pick: ModelScore;
  greedy: ModelScore;
  explored: boolean;
  cappedToGreedy: boolean;
  /** True when no arm cleared the safety floor and the Phase 4 pick was used. */
  floorFallback: boolean;
  costWeight: number;
  maxExplore: number;
  arms: BanditArm[];
}

const round4 = (n: number) => Math.round(n * 10_000) / 10_000;

// ── Config ─────────────────────────────────────────

/** ROUTING_BANDIT_MODE → mode. Anything unknown (or unset) is "off". */
export function banditMode(raw = settingRaw("ROUTING_BANDIT_MODE")): BanditMode {
  const v = (raw ?? "").trim().toLowerCase();
  return v === "shadow" || v === "on" ? v : "off";
}

/** λ: ROUTING_BANDIT_COST_WEIGHT (0–2) when valid, else per policy. */
export function banditCostWeight(policy: string, raw = settingRaw("ROUTING_BANDIT_COST_WEIGHT")): number {
  if (raw !== undefined && raw.trim() !== "") {
    const v = Number(raw);
    if (Number.isFinite(v) && v >= 0 && v <= 2) return v;
  }
  return POLICY_COST_WEIGHTS[policy] ?? DEFAULT_COST_WEIGHT;
}

/** ROUTING_BANDIT_MAX_EXPLORE (0–1) when valid, else 0.15. */
export function banditMaxExplore(raw = settingRaw("ROUTING_BANDIT_MAX_EXPLORE")): number {
  if (raw !== undefined && raw.trim() !== "") {
    const v = Number(raw);
    if (Number.isFinite(v) && v >= 0 && v <= 1) return v;
  }
  return DEFAULT_MAX_EXPLORE;
}

// ── Randomness ─────────────────────────────────────

/** 32-bit FNV-1a hash of a string. */
export function hashSeed(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** mulberry32: small seeded PRNG returning uniforms in [0, 1). */
export function mulberry32(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function normal(rand: () => number): number {
  // Box–Muller
  const u = Math.max(rand(), 1e-12);
  const v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/** Gamma(shape, 1) by Marsaglia–Tsang (shape < 1 via the boost trick). */
export function sampleGamma(shape: number, rand: () => number): number {
  if (shape < 1) {
    const u = Math.max(rand(), 1e-12);
    return sampleGamma(shape + 1, rand) * Math.pow(u, 1 / shape);
  }
  const d = shape - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  for (;;) {
    let x: number;
    let v: number;
    do {
      x = normal(rand);
      v = 1 + c * x;
    } while (v <= 0);
    v = v * v * v;
    const u = rand();
    if (u < 1 - 0.0331 * x ** 4) return d * v;
    if (Math.log(Math.max(u, 1e-300)) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v;
  }
}

/** Beta(a, b) from two Gamma draws. */
export function sampleBeta(a: number, b: number, rand: () => number): number {
  const x = sampleGamma(a, rand);
  const y = sampleGamma(b, rand);
  return x + y === 0 ? a / (a + b) : x / (x + y);
}

// ── Posterior ──────────────────────────────────────

/** Table with live evidence removed (prior p uses tier/artifact + eval only). */
function withoutLive(table: QualityTable): QualityTable {
  const stripped: QualityTable = { priors: table.priors, live: new Map(), liveBand: new Map() };
  if (table.artifact) stripped.artifact = table.artifact;
  return stripped;
}

/**
 * Beta posterior for one candidate in a context.
 */
export function banditPosterior(
  candidate: ModelScore["candidate"],
  taskType: string,
  band: DifficultyBand,
  table: QualityTable,
): { a: number; b: number; prior: QualityPrediction } {
  const prior = predictQuality(candidate, taskType, band, withoutLive(table));
  let a = prior.p * PRIOR_STRENGTH;
  let b = (1 - prior.p) * PRIOR_STRENGTH;
  const live = liveEvidence(candidate.modelId, taskType, band, table);
  if (live) {
    a += live.meanQuality * live.n;
    b += (1 - live.meanQuality) * live.n;
  }
  return { a: round4(a), b: round4(b), prior };
}

// ── Selection ──────────────────────────────────────

export interface BanditInput {
  scored: ModelScore[];
  table: QualityTable;
  taskType: string;
  band: DifficultyBand;
  policyName: string;
  seed: string;
  costWeight?: number;
  maxExplore?: number;
}

/**
 * Thompson-sampling pick among `scored` (non-empty).
 */
export function runBandit(input: BanditInput): BanditResult {
  const { scored, table, taskType, band, policyName } = input;
  const costWeight = input.costWeight ?? banditCostWeight(policyName);
  const maxExplore = input.maxExplore ?? banditMaxExplore();
  const bar = qualityBar(policyName);
  const rand = mulberry32(hashSeed(input.seed));

  const maxCost = Math.max(...scored.map((s) => s.factors.projectedCost), 0);
  const costTerm = (s: ModelScore) =>
    maxCost > 0 ? costWeight * (s.factors.projectedCost / maxCost) : 0;

  const rows = scored.map((s, index) => {
    const { a, b } = banditPosterior(s.candidate, taskType, band, table);
    const mean = a / (a + b);
    const sample = sampleBeta(a, b, rand);
    return {
      s,
      index,
      arm: {
        modelId: s.candidate.modelId,
        a,
        b,
        mean: round4(mean),
        sample: round4(sample),
        utility: round4(sample - costTerm(s)),
      },
      greedyUtility: mean - costTerm(s),
      eligible: mean >= bar - SAFETY_MARGIN,
    };
  });

  const eligible = rows.filter((r) => r.eligible);
  const arms = rows.map((r) => r.arm);

  if (eligible.length === 0) {
    // No arm is safe to explore: use the Phase 4 pick.
    const predictions = new Map(
      rows.map((r) => [r.s.candidate.modelId, { p: r.arm.mean, samples: 0, sources: [] as string[] }]),
    );
    const phase4 = selectByQuality(scored, predictions, bar).selected;
    return { pick: phase4, greedy: phase4, explored: false, cappedToGreedy: false, floorFallback: true, costWeight, maxExplore, arms };
  }

  const order = (key: (r: (typeof rows)[number]) => number) => (x: (typeof rows)[number], y: (typeof rows)[number]) =>
    key(y) - key(x) || x.s.factors.projectedCost - y.s.factors.projectedCost || x.index - y.index;

  const pick = [...eligible].sort(order((r) => r.arm.sample - costTerm(r.s)))[0];
  const greedy = [...eligible].sort(order((r) => r.greedyUtility))[0];
  const explored = pick !== greedy;
  const cappedToGreedy = explored && rand() >= maxExplore;

  return {
    pick: cappedToGreedy ? greedy.s : pick.s,
    greedy: greedy.s,
    explored: explored && !cappedToGreedy,
    cappedToGreedy,
    floorFallback: false,
    costWeight,
    maxExplore,
    arms,
  };
}
