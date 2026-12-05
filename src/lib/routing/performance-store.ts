/**
 * Attentra — Observed Model Performance Store
 *
 * Loads rolling per-model statistics from ExecutionAttempt with one
 * grouped query, cached in-process for CACHE_TTL_MS. Failures return an
 * empty map so routing falls back to catalog priors.
 */

import { prisma } from "@/lib/prisma";

import type { ModelPerformanceStats } from "./performance";

/** Rolling window for statistics. */
export const STATS_WINDOW_DAYS = 7;

/** In-process cache lifetime. */
export const CACHE_TTL_MS = 60_000;

let cache: { at: number; stats: Map<string, ModelPerformanceStats> } | null = null;

interface StatsRow {
  modelId: string;
  attempts: number | bigint;
  successes: number | bigint;
  p50: number | string | null;
}

/** Convert raw rows to a stats map (exported for tests). */
export function rowsToStats(rows: StatsRow[]): Map<string, ModelPerformanceStats> {
  const map = new Map<string, ModelPerformanceStats>();
  for (const row of rows) {
    const p50 = row.p50 === null ? undefined : Number(row.p50);
    map.set(row.modelId, {
      modelId: row.modelId,
      attempts: Number(row.attempts),
      successes: Number(row.successes),
      medianLatencyMs: p50 !== undefined && Number.isFinite(p50) ? Math.round(p50) : undefined,
    });
  }
  return map;
}

/**
 * Rolling per-model statistics over the last STATS_WINDOW_DAYS.
 * Never throws.
 */
export async function loadModelPerformanceStats(
  now: number = Date.now(),
): Promise<Map<string, ModelPerformanceStats>> {
  if (cache && now - cache.at < CACHE_TTL_MS) return cache.stats;

  try {
    const since = new Date(now - STATS_WINDOW_DAYS * 24 * 60 * 60 * 1000);
    const rows = await prisma.$queryRaw<StatsRow[]>`
      SELECT "modelId",
             COUNT(*)::int AS attempts,
             COUNT(*) FILTER (WHERE success)::int AS successes,
             percentile_cont(0.5) WITHIN GROUP (ORDER BY "latencyMs")
               FILTER (WHERE success) AS p50
      FROM "ExecutionAttempt"
      WHERE "createdAt" >= ${since}
      GROUP BY "modelId"
    `;
    const stats = rowsToStats(rows);
    cache = { at: now, stats };
    return stats;
  } catch (error) {
    console.warn(
      "[routing] Observed performance unavailable; using catalog priors.",
      error instanceof Error ? error.message : "unknown",
    );
    // Cache the empty result briefly so an outage does not add a failing
    // query to every request.
    cache = { at: now, stats: new Map() };
    return cache.stats;
  }
}

/** Clear the in-process cache (tests). */
export function resetModelPerformanceCache(): void {
  cache = null;
}
