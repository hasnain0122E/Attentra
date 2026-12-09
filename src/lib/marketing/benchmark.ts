/**
 * Attentra — Measured benchmark results used on the marketing site.
 *
 * Every number shown on the landing page or in the docs comes from here.
 * Source: eval run 2026-12-06T12-39-52-472Z (reports/evals/…/results.jsonl
 * and summary.md). Totals for the "always" policies were recomputed from
 * results.jsonl; the Attentra total is the routed-policy total from the
 * run summary.
 */

export const BENCHMARK_RUN = {
  id: "2026-12-06T12-39-52-472Z",
  measuredOn: "2026-12-06",
  measuredOnLabel: "6 December 2026",
  tasks: 24,
  taskTypes: 8,
  difficultyLevels: 3,
  judges: ["claude-sonnet-5", "gpt-5.5"],
  goodAnswerMinScore: 4,
  maxScore: 5,
  method:
    "24 tasks across 8 task types and 3 difficulty levels, real API calls, every answer graded by two AI judges, retries and fallbacks paid for.",
} as const;

export type BenchmarkPolicy = {
  key: "attentra" | "opus" | "sonnet" | "gpt54";
  label: string;
  /** Share of answers scoring ≥ 4/5, 0..1. */
  goodAnswerRate: number;
  /** Total answer cost for all 24 tasks, USD. */
  totalCostUsd: number;
};

export const ATTENTRA_BALANCED: BenchmarkPolicy = {
  key: "attentra",
  label: "Attentra (balanced)",
  goodAnswerRate: 1,
  totalCostUsd: 0.090095,
};

export const BASELINES: readonly BenchmarkPolicy[] = [
  { key: "opus", label: "Always Claude Opus 5", goodAnswerRate: 23 / 24, totalCostUsd: 0.78365 },
  { key: "sonnet", label: "Always Claude Sonnet 5", goodAnswerRate: 23 / 24, totalCostUsd: 0.15965 },
  { key: "gpt54", label: "Always GPT-5.4", goodAnswerRate: 1, totalCostUsd: 0.129395 },
];

export function baseline(key: BenchmarkPolicy["key"]): BenchmarkPolicy {
  const found = BASELINES.find((b) => b.key === key);
  if (!found) throw new Error(`Unknown baseline ${key}`);
  return found;
}

export function goodAnswers(p: BenchmarkPolicy): number {
  return Math.round(p.goodAnswerRate * BENCHMARK_RUN.tasks);
}

export function costPerGoodAnswer(p: BenchmarkPolicy): number {
  return p.totalCostUsd / goodAnswers(p);
}

/** How much cheaper Attentra was than this baseline, in whole percent. */
export function savingVs(key: BenchmarkPolicy["key"]): number {
  return Math.round((1 - ATTENTRA_BALANCED.totalCostUsd / baseline(key).totalCostUsd) * 100);
}

/** Rounded figures used in headlines and stat tiles. */
export const HEADLINE = {
  vsSonnetPct: savingVs("sonnet"),
  vsOpusPct: savingVs("opus"),
  vsGpt54Pct: savingVs("gpt54"),
  goodAnswerPct: Math.round(ATTENTRA_BALANCED.goodAnswerRate * 100),
} as const;

export const formatUsd = (v: number, digits = 3) => `$${v.toFixed(digits)}`;
