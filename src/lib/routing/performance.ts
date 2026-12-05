/**
 * Attentra — Observed Model Performance (pure)
 *
 * Self-improving routing, step 1.
 *
 * Replaces hardcoded per-family latency with real rolling statistics.
 * The catalog latency becomes a prior worth PRIOR_WEIGHT observations,
 * so a model with a handful of samples moves slowly while a
 * well-sampled model is scored on its measured latency.
 */

import type { ModelCandidate } from "./types";

/** Rolling statistics for one model. */
export interface ModelPerformanceStats {
  modelId: string;
  attempts: number;
  successes: number;
  medianLatencyMs?: number;
}

/** How many observations the catalog prior is worth. */
export const PRIOR_WEIGHT = 10;

/** Minimum successful samples before observed latency is used with no prior. */
export const MIN_SAMPLES_WITHOUT_PRIOR = 3;

/**
 * Blend a prior latency with observed median latency.
 *
 *   blended = (prior × PRIOR_WEIGHT + median × n) / (PRIOR_WEIGHT + n)
 *
 * n = successful samples. Returns the prior unchanged when there is no
 * observed data, and undefined only when neither is available.
 */
export function blendLatency(
  priorMs: number | undefined,
  stats: ModelPerformanceStats | undefined,
): number | undefined {
  const n = stats?.successes ?? 0;
  const median = stats?.medianLatencyMs;

  if (!median || median <= 0 || n <= 0) return priorMs;

  if (!priorMs || priorMs <= 0) {
    return n >= MIN_SAMPLES_WITHOUT_PRIOR ? Math.round(median) : undefined;
  }

  return Math.round((priorMs * PRIOR_WEIGHT + median * n) / (PRIOR_WEIGHT + n));
}

/**
 * Attach observed statistics to candidates and replace their expected
 * latency with the blended value. Candidates without stats are returned
 * unchanged.
 */
export function applyObservedPerformance(
  candidates: ModelCandidate[],
  stats: Map<string, ModelPerformanceStats>,
): ModelCandidate[] {
  if (stats.size === 0) return candidates;

  return candidates.map((candidate) => {
    const s = stats.get(candidate.modelId);
    if (!s || s.attempts <= 0) return candidate;

    return {
      ...candidate,
      expectedLatencyMs: blendLatency(candidate.expectedLatencyMs, s),
      observed: {
        attempts: s.attempts,
        successes: s.successes,
        medianLatencyMs: s.medianLatencyMs,
        errorRate: Math.round(((s.attempts - s.successes) / s.attempts) * 10000) / 10000,
      },
    };
  });
}
