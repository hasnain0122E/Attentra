/**
 * Attentra — Quality Predictor (pure, no I/O)
 *
 * Self-improving routing, step 4.
 *
 * Predicts the probability that a candidate model answers a request well
 * enough, as a Bayesian blend of:
 *   1. a tier prior (pseudo-count TIER_PRIOR_WEIGHT),
 *   2. offline eval evidence (ModelQualityPrior: passRate × samples),
 *   3. live evidence from successful outcomes (meanQuality × samples,
 *      samples capped at LIVE_SAMPLE_CAP).
 *
 * Errored requests are never evidence here: they are availability, which
 * fallback handles, not answer quality.
 *
 * selectByQuality() then picks the cheapest candidate predicted to clear
 * the policy's quality bar.
 */

import type { QualityArtifact } from "./quality-artifact";
import type { ModelCandidate, ModelScore, RoutingTaskType } from "./types";
import { settingRaw } from "@/lib/settings/runtime";

export type DifficultyBand = "easy" | "medium" | "hard";

export type QualityMode = "off" | "shadow" | "on";

export interface QualityPriorEntry {
  passRate: number;
  samples: number;
}

export interface QualityLiveEntry {
  meanQuality: number;
  samples: number;
}

export interface QualityTable {
  /** Keyed `${modelId}|${taskType}|${band}` (from ModelQualityPrior). */
  priors: Map<string, QualityPriorEntry>;
  /** Keyed `${modelId}|${taskType}` (successful outcomes only). */
  live: Map<string, QualityLiveEntry>;
  /**
   * Keyed `${modelId}|${taskType}|${band}` (successful outcomes, band from
   * RequestOutcome.complexity). Preferred over `live` at ≥ BAND_MIN_SAMPLES.
   */
  liveBand: Map<string, QualityLiveEntry>;
  /** Set when loading failed: the router then behaves as mode "off". */
  unavailable?: boolean;
  /**
   * Trained lookup table (step 6), attached only when
   * ROUTING_QUALITY_ARTIFACT=on. A matching cell replaces the tier prior
   * and the eval prior (the trainer already learned from eval results).
   */
  artifact?: QualityArtifact | null;
  /**
   * How fast live evidence counts (Phase 11). Absent → today's behaviour
   * (BAND_MIN_SAMPLES, weight 1). Set only by the simulator or, in
   * production, by ROUTING_LIVE_BAND_MIN_SAMPLES / ROUTING_LIVE_WEIGHT.
   */
  liveSettings?: LiveSettings;
}

export interface LiveSettings {
  /** Band-level live evidence is used from this many samples (default BAND_MIN_SAMPLES). */
  bandMinSamples?: number;
  /** Pseudo-count per live sample (default 1). */
  weight?: number;
}

export interface QualityPrediction {
  /** Predicted probability of a good-enough answer (0–1, 4 decimals). */
  p: number;
  /** Real evidence samples used (eval + capped live; tier prior excluded). */
  samples: number;
  /** What was used, e.g. ["tier", "eval:12", "live:40"]. */
  sources: string[];
}

/** Pseudo-count of the tier prior. */
export const TIER_PRIOR_WEIGHT = 5;

/** Largest pseudo-count of a trained artifact cell (step 6). */
export const ARTIFACT_PRIOR_MAX_WEIGHT = 50;

/** Live samples beyond this are ignored so old data cannot dominate. */
export const LIVE_SAMPLE_CAP = 200;

/** Band-level live evidence is used once it has at least this many samples. */
export const BAND_MIN_SAMPLES = 10;

/** Tier prior: probability of a good-enough answer per tier × band. */
export const TIER_PRIORS: Record<string, Record<DifficultyBand, number>> = {
  LIGHT: { easy: 0.8, medium: 0.6, hard: 0.4 },
  MID: { easy: 0.88, medium: 0.75, hard: 0.58 },
  HEAVY: { easy: 0.93, medium: 0.85, hard: 0.75 },
};

export const UNKNOWN_TIER_PRIOR: Record<DifficultyBand, number> = {
  easy: 0.8,
  medium: 0.65,
  hard: 0.5,
};

/** Default bar per policy when ROUTING_QUALITY_BAR is unset. */
export const POLICY_QUALITY_BARS: Record<string, number> = {
  cost_optimized: 0.65,
  balanced: 0.75,
  speed_first: 0.7,
  quality_first: 0.85,
};

export const DEFAULT_QUALITY_BAR = 0.75;

const round4 = (n: number) => Math.round(n * 10_000) / 10_000;

/** Empty table (no priors, no live data). */
export function emptyQualityTable(): QualityTable {
  return { priors: new Map(), live: new Map(), liveBand: new Map() };
}

export const priorKey = (modelId: string, taskType: string, band: DifficultyBand) =>
  `${modelId}|${taskType}|${band}`;

export const liveKey = (modelId: string, taskType: string) => `${modelId}|${taskType}`;

/**
 * Opt-in live-evidence settings (Phase 11):
 *   ROUTING_LIVE_BAND_MIN_SAMPLES  integer 1–1000 (default BAND_MIN_SAMPLES)
 *   ROUTING_LIVE_WEIGHT            number 0.1–10 (default 1)
 * Unset or invalid → undefined, i.e. today's behaviour.
 */
export function liveSettingsFromEnv(
  minRaw = settingRaw("ROUTING_LIVE_BAND_MIN_SAMPLES"),
  weightRaw = settingRaw("ROUTING_LIVE_WEIGHT"),
): LiveSettings | undefined {
  const out: LiveSettings = {};
  const min = Number(minRaw);
  if (minRaw !== undefined && minRaw.trim() !== "" && Number.isInteger(min) && min >= 1 && min <= 1000) out.bandMinSamples = min;
  const weight = Number(weightRaw);
  if (weightRaw !== undefined && weightRaw.trim() !== "" && Number.isFinite(weight) && weight >= 0.1 && weight <= 10) out.weight = weight;
  return Object.keys(out).length ? out : undefined;
}

/**
 * ROUTING_QUALITY_MODE → mode. Anything unknown (or unset) is "off".
 */
export function qualityMode(raw = settingRaw("ROUTING_QUALITY_MODE")): QualityMode {
  const v = (raw ?? "").trim().toLowerCase();
  return v === "shadow" || v === "on" ? v : "off";
}

/**
 * Difficulty band from the request analysis: the 0–1 difficulty score when
 * present (<0.34 easy, <0.67 medium, else hard), else the complexity level.
 * When the analysis carries a difficulty-v2 result (ROUTING_DIFFICULTY_MODE
 * shadow/on), its routing band is used (today's band in shadow).
 */
export function difficultyBand(analysis: {
  complexity: { complexity: string; signals?: { difficultyScore?: number } };
  difficulty?: { band: DifficultyBand };
}): DifficultyBand {
  if (analysis.difficulty) return analysis.difficulty.band;
  const d = analysis.complexity.signals?.difficultyScore;
  if (typeof d === "number" && Number.isFinite(d)) {
    if (d < 0.34) return "easy";
    if (d < 0.67) return "medium";
    return "hard";
  }
  switch (analysis.complexity.complexity) {
    case "LOW":
      return "easy";
    case "HIGH":
      return "hard";
    default:
      return "medium";
  }
}

/**
 * Bayesian blend of tier prior, eval evidence and live evidence.
 */
export function predictQuality(
  candidate: Pick<ModelCandidate, "modelId" | "tier">,
  taskType: RoutingTaskType | string,
  band: DifficultyBand,
  table: QualityTable,
): QualityPrediction {
  let num: number;
  let den: number;
  let samples = 0;
  const sources: string[] = [];

  const cell = table.artifact?.cells.get(priorKey(candidate.modelId, taskType, band));
  const cellWeight = cell ? Math.min(cell.n, ARTIFACT_PRIOR_MAX_WEIGHT) : 0;
  if (cell && cellWeight > 0) {
    num = cell.p * cellWeight;
    den = cellWeight;
    sources.push(`artifact:v${table.artifact!.version}`);
  } else {
    const tierPrior = (candidate.tier && TIER_PRIORS[candidate.tier.toUpperCase()]) || UNKNOWN_TIER_PRIOR;
    num = tierPrior[band] * TIER_PRIOR_WEIGHT;
    den = TIER_PRIOR_WEIGHT;
    sources.push("tier");
  }

  const evalEntry = sources[0] === "tier" ? table.priors.get(priorKey(candidate.modelId, taskType, band)) : undefined;
  if (evalEntry && evalEntry.samples > 0 && Number.isFinite(evalEntry.passRate)) {
    num += evalEntry.passRate * evalEntry.samples;
    den += evalEntry.samples;
    samples += evalEntry.samples;
    sources.push(`eval:${evalEntry.samples}`);
  }

  const live = liveEvidence(candidate.modelId, taskType, band, table);
  if (live) {
    num += live.meanQuality * live.n;
    den += live.n;
    samples += live.n;
    sources.push(live.source);
  }

  return { p: round4(num / den), samples, sources };
}

/**
 * Live evidence for a model in a context: the band-level entry when it has
 * at least BAND_MIN_SAMPLES samples (table.liveSettings may change this),
 * else the task-level entry. Samples are capped at LIVE_SAMPLE_CAP, then
 * multiplied by the live weight (default 1). Undefined when there is none.
 */
export function liveEvidence(
  modelId: string,
  taskType: string,
  band: DifficultyBand,
  table: QualityTable,
): { meanQuality: number; n: number; source: string } | undefined {
  const usable = (e?: QualityLiveEntry) => e && e.samples > 0 && Number.isFinite(e.meanQuality);
  const minSamples = table.liveSettings?.bandMinSamples ?? BAND_MIN_SAMPLES;
  const weight = table.liveSettings?.weight ?? 1;
  // weight 1 → n is exactly the capped sample count, as before.
  const scaled = (samples: number) => {
    const capped = Math.min(samples, LIVE_SAMPLE_CAP);
    return weight === 1 ? capped : Math.round(capped * weight * 100) / 100;
  };
  const bandEntry = table.liveBand?.get(priorKey(modelId, taskType, band));
  if (usable(bandEntry) && bandEntry!.samples >= minSamples) {
    const n = scaled(bandEntry!.samples);
    return { meanQuality: bandEntry!.meanQuality, n, source: `live-band:${n}` };
  }
  const taskEntry = table.live.get(liveKey(modelId, taskType));
  if (usable(taskEntry)) {
    const n = scaled(taskEntry!.samples);
    return { meanQuality: taskEntry!.meanQuality, n, source: `live:${n}` };
  }
  return undefined;
}

/**
 * Quality bar for a policy. ROUTING_QUALITY_BAR (0–1) overrides.
 */
export function qualityBar(policy: string, raw = settingRaw("ROUTING_QUALITY_BAR")): number {
  if (raw !== undefined && raw.trim() !== "") {
    const v = Number(raw);
    if (Number.isFinite(v) && v >= 0 && v <= 1) return v;
  }
  return POLICY_QUALITY_BARS[policy] ?? DEFAULT_QUALITY_BAR;
}

const usd = (n: number) => `$${n.toFixed(5)}`;

/**
 * Among scored candidates with p ≥ bar, pick the lowest projected cost
 * (ties: higher p, then original score order). If none clears the bar,
 * pick the highest p (ties: lower cost, then score order).
 *
 * `scored` must be non-empty; `predictions` is keyed by modelId.
 */
export function selectByQuality(
  scored: ModelScore[],
  predictions: Map<string, QualityPrediction>,
  bar: number,
): { selected: ModelScore; reason: string } {
  const rows = scored.map((s, index) => ({
    s,
    index,
    p: predictions.get(s.candidate.modelId)?.p ?? 0,
    cost: s.factors.projectedCost,
  }));

  const qualified = rows.filter((r) => r.p >= bar);

  if (qualified.length > 0) {
    qualified.sort((a, b) => a.cost - b.cost || b.p - a.p || a.index - b.index);
    const best = qualified[0];
    return {
      selected: best.s,
      reason:
        `${best.s.candidate.displayName} is the cheapest of ${qualified.length} model(s) ` +
        `predicted to clear the quality bar (p=${best.p.toFixed(2)} ≥ bar ${bar.toFixed(2)}, ${usd(best.cost)})`,
    };
  }

  rows.sort((a, b) => b.p - a.p || a.cost - b.cost || a.index - b.index);
  const best = rows[0];
  return {
    selected: best.s,
    reason:
      `no model is predicted to clear the quality bar ${bar.toFixed(2)}; ` +
      `${best.s.candidate.displayName} has the highest predicted quality (p=${best.p.toFixed(2)}, ${usd(best.cost)})`,
  };
}
