/**
 * Attentra — Savings and routing-quality aggregation (Phase 12)
 *
 * Pure functions over recorded request rows. No database access, no
 * pricing lookups, no estimates: every figure is a sum or ratio of values
 * already persisted on Request / RequestOutcome / ExecutionAttempt.
 *
 * Savings rules (match the cost-intelligence persistence semantics):
 * - baselineCost is the SAME recorded token usage priced at the baseline
 *   model (Business.baselineModelId, or CONSUMER_BASELINE_MODEL for
 *   personal requests).
 * - actualCost is the sum across every paid attempt of the request
 *   (retries and fallbacks included).
 * - Only "compared" requests count toward savings: answered successfully,
 *   non-empty answer, and both actualCost and baselineCost recorded.
 *   Failed or empty requests are reported in the error rate instead.
 */

import { computeOutcomeQuality } from "@/lib/outcomes/signals";

// ─────────────────────────────────────────────────────
// TYPES
// ─────────────────────────────────────────────────────

export type Band = "easy" | "medium" | "hard";

export interface InsightOutcome {
  rating: number | null;
  errored: boolean;
  fallbackUsed: boolean;
  truncated: boolean;
  contentFiltered: boolean;
  regenerated: boolean;
}

export interface InsightAttempt {
  attemptNumber?: number;
  modelId?: string;
  providerName: string;
  success: boolean;
  errorCode: string | null;
}

export interface InsightRow {
  id: string;
  createdAt: Date;
  status: string;
  userId?: string | null;
  businessId?: string | null;
  /** Answer text was empty or missing. */
  emptyResponse: boolean;
  actualCost: number | null;
  baselineCost: number | null;
  taskType: string | null;
  band: Band | null;
  /** Served (executed) model. */
  modelId: string | null;
  modelName: string | null;
  providerName: string | null;
  /** Model the router picked before any fallback. */
  routedModelId: string | null;
  outcome: InsightOutcome | null;
  attempts: InsightAttempt[];
  /** Shadow picks recorded on the routing decision (admin only). */
  banditPickModelId?: string | null;
  difficultyLegacyBand?: Band | null;
  difficultyV2Band?: Band | null;
}

export interface SavingsTotals {
  requestCount: number;
  answeredCount: number;
  answeredRate: number;
  /** Sum of recorded actualCost over every request in range. */
  actualCost: number;
  comparedCount: number;
  /** Actual cost of the compared requests only. */
  comparedActualCost: number;
  baselineCost: number;
  saved: number;
  savedPercentage: number;
}

export interface DailyPoint {
  date: string;
  requests: number;
  actualCost: number;
  baselineCost: number;
}

export interface MixRow {
  key: string;
  label: string;
  requests: number;
  requestShare: number;
  cost: number;
  costShare: number;
}

export interface QualityRates {
  ratedCount: number;
  thumbsUp: number;
  thumbsDown: number;
  thumbsUpRate: number;
  /** Fallbacks / requests with recorded attempts. */
  fallbackRate: number;
  fallbacks: number;
  /** Requests with recorded attempts (the fallback-rate denominator). */
  withAttempts: number;
  /** Requests without attempt rows: before attempt logging, fallback unknown. */
  fallbackUnknown: number;
  /** Requests with at least one empty-answer attempt / requests with attempts. */
  emptyAnswerRate: number;
  errorRate: number;
  truncatedRate: number;
  goodAnswers: number;
  /** Total recorded actual cost / number of good answers (null when none). */
  costPerGoodAnswer: number | null;
}

export interface SavingsReport {
  totals: SavingsTotals;
  daily: DailyPoint[];
  byModel: MixRow[];
  byProvider: MixRow[];
  quality: QualityRates;
}

/** Outcome quality at or above this counts as a good answer. */
export const GOOD_ANSWER_QUALITY = 0.75;

// ─────────────────────────────────────────────────────
// HELPERS
// ─────────────────────────────────────────────────────

const round = (value: number, places = 8) => Number(value.toFixed(places));

export function ratio(part: number, total: number): number {
  return total > 0 ? round(part / total, 4) : 0;
}

export function complexityToBand(value: string | null | undefined): Band | null {
  if (value === "LOW") return "easy";
  if (value === "MEDIUM") return "medium";
  if (value === "HIGH") return "hard";
  return null;
}

export function isAnswered(row: InsightRow): boolean {
  return row.status === "SUCCESS" && !row.emptyResponse;
}

export function isCompared(row: InsightRow): boolean {
  return isAnswered(row) && row.actualCost !== null && row.baselineCost !== null;
}

/**
 * A fallback happened: another model was attempted after the first one.
 * Counted only from ExecutionAttempt rows; null when the request has no
 * attempt rows (before attempt logging), i.e. unknown.
 */
export function usedFallback(row: InsightRow): boolean | null {
  if (row.attempts.length === 0) return null;
  const ordered = [...row.attempts].sort((a, b) => (a.attemptNumber ?? 0) - (b.attemptNumber ?? 0));
  const first = ordered[0]!.modelId;
  if (first === undefined) return ordered.length > 1;
  return ordered.some((a) => a.modelId !== undefined && a.modelId !== first);
}

/**
 * Outcome quality in [0, 1]. Uses the recorded outcome when there is one;
 * a request without an outcome row counts as accepted when it was
 * answered and as a failure otherwise.
 */
export function rowQuality(row: InsightRow): number {
  if (!isAnswered(row)) return 0;
  const none = { errored: false, fallbackUsed: false, truncated: false, contentFiltered: false, regenerated: false };
  if (!row.outcome) return computeOutcomeQuality(none);
  return computeOutcomeQuality({
    rating: row.outcome.rating === 1 ? 1 : row.outcome.rating === -1 ? -1 : null,
    errored: row.outcome.errored,
    fallbackUsed: row.outcome.fallbackUsed,
    truncated: row.outcome.truncated,
    contentFiltered: row.outcome.contentFiltered,
    regenerated: row.outcome.regenerated,
  });
}

function utcDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Every UTC day from `from` to `to` inclusive (empty days kept at zero). */
export function dayRange(from: Date, to: Date): string[] {
  const days: string[] = [];
  const cursor = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate()));
  const end = utcDay(to);
  for (let i = 0; i < 400; i += 1) {
    const key = utcDay(cursor);
    days.push(key);
    if (key >= end) break;
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return days;
}

function mix(
  rows: InsightRow[],
  keyOf: (row: InsightRow) => { key: string; label: string } | null,
): MixRow[] {
  const groups = new Map<string, { label: string; requests: number; cost: number }>();
  let totalRequests = 0;
  let totalCost = 0;

  for (const row of rows) {
    const id = keyOf(row);
    if (!id) continue;
    const cost = row.actualCost ?? 0;
    const group = groups.get(id.key) ?? { label: id.label, requests: 0, cost: 0 };
    group.requests += 1;
    group.cost += cost;
    groups.set(id.key, group);
    totalRequests += 1;
    totalCost += cost;
  }

  return [...groups.entries()]
    .map(([key, g]) => ({
      key,
      label: g.label,
      requests: g.requests,
      requestShare: ratio(g.requests, totalRequests),
      cost: round(g.cost),
      costShare: ratio(g.cost, totalCost),
    }))
    .sort((a, b) => b.requests - a.requests || b.cost - a.cost);
}

// ─────────────────────────────────────────────────────
// AGGREGATION
// ─────────────────────────────────────────────────────

export function computeTotals(rows: InsightRow[]): SavingsTotals {
  let actualCost = 0;
  let comparedActualCost = 0;
  let baselineCost = 0;
  let comparedCount = 0;
  let answeredCount = 0;

  for (const row of rows) {
    actualCost += row.actualCost ?? 0;
    if (isAnswered(row)) answeredCount += 1;
    if (isCompared(row)) {
      comparedCount += 1;
      comparedActualCost += row.actualCost!;
      baselineCost += row.baselineCost!;
    }
  }

  const saved = baselineCost - comparedActualCost;

  return {
    requestCount: rows.length,
    answeredCount,
    answeredRate: ratio(answeredCount, rows.length),
    actualCost: round(actualCost),
    comparedCount,
    comparedActualCost: round(comparedActualCost),
    baselineCost: round(baselineCost),
    saved: round(saved),
    savedPercentage: baselineCost > 0 ? round((saved / baselineCost) * 100, 2) : 0,
  };
}

export function computeDaily(rows: InsightRow[], from: Date, to: Date): DailyPoint[] {
  const points = new Map<string, DailyPoint>(
    dayRange(from, to).map((date) => [date, { date, requests: 0, actualCost: 0, baselineCost: 0 }]),
  );

  for (const row of rows) {
    const point = points.get(utcDay(row.createdAt));
    if (!point) continue;
    point.requests += 1;
    if (isCompared(row)) {
      point.actualCost += row.actualCost!;
      point.baselineCost += row.baselineCost!;
    }
  }

  return [...points.values()].map((p) => ({
    ...p,
    actualCost: round(p.actualCost),
    baselineCost: round(p.baselineCost),
  }));
}

export function computeQuality(rows: InsightRow[]): QualityRates {
  let thumbsUp = 0;
  let thumbsDown = 0;
  let fallbacks = 0;
  let withAttempts = 0;
  let fallbackUnknown = 0;
  let emptyAnswers = 0;
  let errors = 0;
  let truncated = 0;
  let goodAnswers = 0;
  let actualCost = 0;

  for (const row of rows) {
    actualCost += row.actualCost ?? 0;
    if (row.outcome?.rating === 1) thumbsUp += 1;
    if (row.outcome?.rating === -1) thumbsDown += 1;
    const fallback = usedFallback(row);
    if (fallback === null) fallbackUnknown += 1;
    else {
      withAttempts += 1;
      if (fallback) fallbacks += 1;
      if (row.attempts.some((a) => a.errorCode === "EMPTY_RESPONSE")) emptyAnswers += 1;
    }
    if (!isAnswered(row)) errors += 1;
    if (row.outcome?.truncated) truncated += 1;
    if (rowQuality(row) >= GOOD_ANSWER_QUALITY) goodAnswers += 1;
  }

  const rated = thumbsUp + thumbsDown;

  return {
    ratedCount: rated,
    thumbsUp,
    thumbsDown,
    thumbsUpRate: ratio(thumbsUp, rated),
    fallbackRate: ratio(fallbacks, withAttempts),
    fallbacks,
    withAttempts,
    fallbackUnknown,
    emptyAnswerRate: ratio(emptyAnswers, withAttempts),
    errorRate: ratio(errors, rows.length),
    truncatedRate: ratio(truncated, rows.length),
    goodAnswers,
    costPerGoodAnswer: goodAnswers > 0 ? round(actualCost / goodAnswers) : null,
  };
}

export function computeSavingsReport(rows: InsightRow[], from: Date, to: Date): SavingsReport {
  return {
    totals: computeTotals(rows),
    daily: computeDaily(rows, from, to),
    byModel: mix(rows, (r) =>
      r.modelId ? { key: r.modelId, label: r.modelName ?? r.modelId } : null,
    ),
    byProvider: mix(rows, (r) =>
      r.providerName ? { key: r.providerName, label: r.providerName } : null,
    ),
    quality: computeQuality(rows),
  };
}

// ─────────────────────────────────────────────────────
// ADMIN-ONLY BREAKDOWNS
// ─────────────────────────────────────────────────────

export interface ProviderReliability {
  provider: string;
  attempts: number;
  failed: number;
  empty: number;
  failedRate: number;
  emptyRate: number;
}

export function computeProviderReliability(rows: InsightRow[]): ProviderReliability[] {
  const groups = new Map<string, { attempts: number; failed: number; empty: number }>();
  for (const row of rows) {
    for (const attempt of row.attempts) {
      const g = groups.get(attempt.providerName) ?? { attempts: 0, failed: 0, empty: 0 };
      g.attempts += 1;
      if (!attempt.success) g.failed += 1;
      if (attempt.errorCode === "EMPTY_RESPONSE") g.empty += 1;
      groups.set(attempt.providerName, g);
    }
  }
  return [...groups.entries()]
    .map(([provider, g]) => ({
      provider,
      ...g,
      failedRate: ratio(g.failed, g.attempts),
      emptyRate: ratio(g.empty, g.attempts),
    }))
    .sort((a, b) => b.attempts - a.attempts);
}

export interface TaskBandMixRow {
  taskType: string;
  band: string;
  requests: number;
  models: Array<{ label: string; requests: number; share: number }>;
}

export function computeTaskBandMix(rows: InsightRow[]): TaskBandMixRow[] {
  const groups = new Map<string, { taskType: string; band: string; models: Map<string, number>; requests: number }>();
  for (const row of rows) {
    if (!row.modelId) continue;
    const taskType = row.taskType ?? "UNKNOWN";
    const band = row.band ?? "unknown";
    const key = `${taskType}|${band}`;
    const g = groups.get(key) ?? { taskType, band, models: new Map(), requests: 0 };
    const label = row.modelName ?? row.modelId;
    g.models.set(label, (g.models.get(label) ?? 0) + 1);
    g.requests += 1;
    groups.set(key, g);
  }
  return [...groups.values()]
    .map((g) => ({
      taskType: g.taskType,
      band: g.band,
      requests: g.requests,
      models: [...g.models.entries()]
        .map(([label, requests]) => ({ label, requests, share: ratio(requests, g.requests) }))
        .sort((a, b) => b.requests - a.requests),
    }))
    .sort((a, b) => a.taskType.localeCompare(b.taskType) || a.band.localeCompare(b.band));
}

export interface ShadowComparison {
  banditCompared: number;
  banditDiffers: number;
  banditDiffersRate: number;
  difficultyCompared: number;
  difficultyDiffers: number;
  difficultyDiffersRate: number;
}

/**
 * How often the shadow signals disagree with what was served:
 * the bandit's pick vs the served model, and the difficulty-v2 band vs
 * the legacy band routing used.
 */
export function computeShadowComparison(rows: InsightRow[]): ShadowComparison {
  let banditCompared = 0;
  let banditDiffers = 0;
  let difficultyCompared = 0;
  let difficultyDiffers = 0;

  for (const row of rows) {
    if (row.banditPickModelId && row.modelId) {
      banditCompared += 1;
      if (row.banditPickModelId !== row.modelId) banditDiffers += 1;
    }
    if (row.difficultyV2Band && row.difficultyLegacyBand) {
      difficultyCompared += 1;
      if (row.difficultyV2Band !== row.difficultyLegacyBand) difficultyDiffers += 1;
    }
  }

  return {
    banditCompared,
    banditDiffers,
    banditDiffersRate: ratio(banditDiffers, banditCompared),
    difficultyCompared,
    difficultyDiffers,
    difficultyDiffersRate: ratio(difficultyDiffers, difficultyCompared),
  };
}

// ─────────────────────────────────────────────────────
// CSV
// ─────────────────────────────────────────────────────

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const text = String(value);
  // Neutralise spreadsheet formulas and quote anything with separators.
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export const CSV_COLUMNS = [
  "created_at",
  "request_id",
  "status",
  "answered",
  "task_type",
  "band",
  "provider",
  "model",
  "actual_cost_usd",
  "baseline_cost_usd",
  "saved_usd",
  "counted_in_savings",
  "rating",
  "fallback",
  "truncated",
] as const;

export function toCsv(rows: InsightRow[]): string {
  const lines = [CSV_COLUMNS.join(",")];
  for (const row of rows) {
    const compared = isCompared(row);
    lines.push(
      [
        row.createdAt.toISOString(),
        row.id,
        row.status,
        isAnswered(row) ? "yes" : "no",
        row.taskType,
        row.band,
        row.providerName,
        row.modelName,
        row.actualCost,
        row.baselineCost,
        compared ? round(row.baselineCost! - row.actualCost!) : null,
        compared ? "yes" : "no",
        row.outcome?.rating === 1 ? "up" : row.outcome?.rating === -1 ? "down" : null,
        usedFallback(row) === null ? "unknown" : usedFallback(row) ? "yes" : "no",
        row.outcome?.truncated ? "yes" : "no",
      ]
        .map(csvCell)
        .join(","),
    );
  }
  return lines.join("\n") + "\n";
}
