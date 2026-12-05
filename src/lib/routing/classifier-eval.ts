/**
 * Attentra — Classifier evaluation helpers (pure)
 *
 * Stratified train/holdout split and accuracy metrics used by the
 * training script to compare the embedding classifier with the keyword
 * analyzer on the same held-out prompts.
 */

import type { DifficultyLabel } from "./classifier";
import type { RoutingTaskType } from "./types";

export interface LabelledItem {
  id: string;
  task: RoutingTaskType;
  difficulty: DifficultyLabel;
}

/** Deterministic hash → [0, 1) for stable splits. */
function unitHash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 100000) / 100000;
}

/**
 * Stratified split by task × difficulty: within each group, items are
 * ordered by a stable hash of their id and the first `holdoutShare` go to
 * the holdout set (at least one per group with 3+ items).
 */
export function stratifiedSplit<T extends LabelledItem>(
  items: T[],
  holdoutShare = 0.2,
): { train: T[]; holdout: T[] } {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = `${item.task}/${item.difficulty}`;
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  const train: T[] = [];
  const holdout: T[] = [];
  for (const list of groups.values()) {
    const sorted = [...list].sort((a, b) => unitHash(a.id) - unitHash(b.id));
    const n = list.length >= 3 ? Math.max(1, Math.round(list.length * holdoutShare)) : 0;
    holdout.push(...sorted.slice(0, n));
    train.push(...sorted.slice(n));
  }
  return { train, holdout };
}

export interface AccuracyReport {
  total: number;
  correct: number;
  accuracy: number;
  perTask: Record<string, { total: number; correct: number; accuracy: number }>;
}

/** Accuracy overall and per true task. */
export function taskAccuracy(
  rows: Array<{ truth: RoutingTaskType; predicted: RoutingTaskType }>,
): AccuracyReport {
  const perTask: AccuracyReport["perTask"] = {};
  let correct = 0;
  for (const { truth, predicted } of rows) {
    const t = (perTask[truth] ??= { total: 0, correct: 0, accuracy: 0 });
    t.total++;
    if (truth === predicted) {
      t.correct++;
      correct++;
    }
  }
  for (const t of Object.values(perTask)) t.accuracy = t.total ? t.correct / t.total : 0;
  return {
    total: rows.length,
    correct,
    accuracy: rows.length ? correct / rows.length : 0,
    perTask,
  };
}

/**
 * Difficulty agreement: share of items whose 0–1 difficulty lands in the
 * right band (easy < 1/3 ≤ medium < 2/3 ≤ hard).
 */
export function difficultyBandAccuracy(
  rows: Array<{ truth: DifficultyLabel; predicted: number }>,
): number {
  if (!rows.length) return 0;
  const band = (x: number): DifficultyLabel => (x < 1 / 3 ? "easy" : x < 2 / 3 ? "medium" : "hard");
  return rows.filter((r) => band(r.predicted) === r.truth).length / rows.length;
}
