/**
 * Attentra — Quality Table Store (self-improving routing, step 4)
 *
 * Loads the inputs of the quality predictor, cached in-process for
 * CACHE_TTL_MS. Never throws: on error it logs once and returns empty
 * maps flagged `unavailable`, and the router then behaves as mode "off".
 *
 *  - priors: every ModelQualityPrior row (offline eval, `--save`)
 *  - live:   RequestOutcome rows of the last LIVE_WINDOW_DAYS with
 *            errored = false and a known executed model, grouped by
 *            executedModelId × taskType. Errored rows are excluded on
 *            purpose: errors are availability, not answer quality.
 *
 * The per-row quality is computed in SQL with a CASE generated from
 * QUALITY_RULES, the same ordered rules as computeOutcomeQuality()
 * (src/lib/outcomes/signals.ts); quality-store.test.ts checks they agree.
 */

import { prisma } from "@/lib/prisma";
import { IMPLICIT_QUALITY } from "@/lib/outcomes/signals";

import { loadQualityArtifact, qualityArtifactMode } from "./quality-artifact";

import {
  emptyQualityTable,
  liveKey,
  priorKey,
  type DifficultyBand,
  type QualityTable,
} from "./quality";

export const LIVE_WINDOW_DAYS = 30;
export const CACHE_TTL_MS = 5 * 60_000;

/** Non-errored outcome fields that decide the quality label. */
export interface OutcomeRowSignals {
  rating: number | null;
  regenerated: boolean;
  contentFiltered: boolean;
  truncated: boolean;
}

/**
 * Ordered rules (first match wins), mirroring computeOutcomeQuality for
 * rows with errored = false. Each rule has its SQL condition and the TS
 * predicate it must agree with.
 */
export const QUALITY_RULES: ReadonlyArray<{
  sql: string;
  test: (o: OutcomeRowSignals) => boolean;
  value: number;
}> = [
  { sql: `"rating" = 1`, test: (o) => o.rating === 1, value: 1 },
  { sql: `"rating" = -1`, test: (o) => o.rating === -1, value: 0 },
  { sql: `"regenerated"`, test: (o) => o.regenerated, value: IMPLICIT_QUALITY.regenerated },
  { sql: `"contentFiltered"`, test: (o) => o.contentFiltered, value: IMPLICIT_QUALITY.contentFiltered },
  { sql: `"truncated"`, test: (o) => o.truncated, value: IMPLICIT_QUALITY.truncated },
];

export const QUALITY_ELSE = IMPLICIT_QUALITY.accepted;

/** Evaluate QUALITY_RULES in TS (what the SQL CASE computes per row). */
export function ruleQuality(o: OutcomeRowSignals): number {
  for (const r of QUALITY_RULES) if (r.test(o)) return r.value;
  return QUALITY_ELSE;
}

/** The SQL CASE expression built from QUALITY_RULES. */
export const QUALITY_SQL_CASE =
  "CASE " +
  QUALITY_RULES.map((r) => `WHEN ${r.sql} THEN ${r.value}`).join(" ") +
  ` ELSE ${QUALITY_ELSE} END`;

/** Live aggregate query; $1 = window start. Static text, parameterized. */
export const LIVE_QUALITY_SQL = `
  SELECT "executedModelId" AS "modelId",
         "taskType",
         COUNT(*)::int AS samples,
         AVG(${QUALITY_SQL_CASE})::float AS "meanQuality"
  FROM "RequestOutcome"
  WHERE "createdAt" >= $1
    AND "errored" = false
    AND "executedModelId" IS NOT NULL
    AND "taskType" IS NOT NULL
  GROUP BY "executedModelId", "taskType"
`;

/**
 * Band-level live aggregate; $1 = window start. Band from complexity:
 * LOW → easy, MEDIUM → medium, HIGH → hard (rows without complexity skipped).
 */
export const LIVE_BAND_QUALITY_SQL = `
  SELECT "executedModelId" AS "modelId",
         "taskType",
         "complexity"::text AS "complexity",
         COUNT(*)::int AS samples,
         AVG(${QUALITY_SQL_CASE})::float AS "meanQuality"
  FROM "RequestOutcome"
  WHERE "createdAt" >= $1
    AND "errored" = false
    AND "executedModelId" IS NOT NULL
    AND "taskType" IS NOT NULL
    AND "complexity" IS NOT NULL
  GROUP BY "executedModelId", "taskType", "complexity"
`;

const COMPLEXITY_TO_BAND: Record<string, DifficultyBand> = {
  LOW: "easy",
  MEDIUM: "medium",
  HIGH: "hard",
};

interface LiveBandRow {
  modelId: string;
  taskType: string;
  complexity: string | null;
  samples: number | bigint;
  meanQuality: number | string | null;
}

interface LiveRow {
  modelId: string;
  taskType: string;
  samples: number | bigint;
  meanQuality: number | string | null;
}

interface PriorRow {
  modelId: string;
  taskType: string;
  difficulty: string;
  samples: number;
  passRate: number;
}

const BANDS = new Set(["easy", "medium", "hard"]);

/** Build a table from raw rows (exported for tests). */
export function rowsToQualityTable(
  priorRows: PriorRow[],
  liveRows: LiveRow[],
  bandRows: LiveBandRow[] = [],
): QualityTable {
  const table = emptyQualityTable();
  for (const r of priorRows) {
    if (!BANDS.has(r.difficulty)) continue;
    table.priors.set(priorKey(r.modelId, r.taskType, r.difficulty as DifficultyBand), {
      passRate: Number(r.passRate),
      samples: Number(r.samples),
    });
  }
  for (const r of liveRows) {
    const meanQuality = r.meanQuality === null ? NaN : Number(r.meanQuality);
    const samples = Number(r.samples);
    if (!Number.isFinite(meanQuality) || samples <= 0) continue;
    table.live.set(liveKey(r.modelId, r.taskType), { meanQuality, samples });
  }
  for (const r of bandRows) {
    const band = r.complexity ? COMPLEXITY_TO_BAND[r.complexity] : undefined;
    const meanQuality = r.meanQuality === null ? NaN : Number(r.meanQuality);
    const samples = Number(r.samples);
    if (!band || !Number.isFinite(meanQuality) || samples <= 0) continue;
    table.liveBand.set(priorKey(r.modelId, r.taskType, band), { meanQuality, samples });
  }
  return table;
}

let cache: { at: number; table: QualityTable } | null = null;
let warned = false;

/** Cached quality table. Never throws. */
export async function loadQualityTable(now: number = Date.now()): Promise<QualityTable> {
  if (cache && now - cache.at < CACHE_TTL_MS) return cache.table;

  try {
    const since = new Date(now - LIVE_WINDOW_DAYS * 24 * 60 * 60 * 1000);
    const [priorRows, liveRows, bandRows] = await Promise.all([
      prisma.modelQualityPrior.findMany({
        select: { modelId: true, taskType: true, difficulty: true, samples: true, passRate: true },
      }),
      prisma.$queryRawUnsafe<LiveRow[]>(LIVE_QUALITY_SQL, since),
      prisma.$queryRawUnsafe<LiveBandRow[]>(LIVE_BAND_QUALITY_SQL, since),
    ]);
    const table = rowsToQualityTable(priorRows, liveRows, bandRows);
    // Step 6: trained prior, only when ROUTING_QUALITY_ARTIFACT=on.
    // loadQualityArtifact never throws; null leaves today's logic.
    if (qualityArtifactMode() === "on") {
      const artifact = await loadQualityArtifact(now);
      if (artifact) table.artifact = artifact;
    }
    cache = { at: now, table };
    return table;
  } catch (error) {
    if (!warned) {
      warned = true;
      console.warn(
        "[routing] Quality table unavailable; quality predictor disabled for this window.",
        error instanceof Error ? error.message : "unknown",
      );
    }
    cache = { at: now, table: { ...emptyQualityTable(), unavailable: true } };
    return cache.table;
  }
}

/** Clear the in-process cache (tests). */
export function resetQualityTableCache(): void {
  cache = null;
  warned = false;
}
