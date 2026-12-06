/**
 * Attentra — Outcome quality label in SQL (pure, no I/O).
 *
 * The same ordered rules as computeOutcomeQuality() (src/lib/outcomes/
 * signals.ts) for rows with errored = false, as a SQL CASE. Shared by the
 * quality table store and the bandit drift guard; quality-store.test.ts
 * checks the rules agree with the TS function.
 */

import { IMPLICIT_QUALITY } from "@/lib/outcomes/signals";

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

