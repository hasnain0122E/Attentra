/**
 * Attentra — Bandit drift guard (self-improving routing, step 9)
 *
 * Circuit breaker for ROUTING_BANDIT_MODE=on. It watches the requests where
 * the bandit overrode the quality predictor (bandit pick ≠ quality pick)
 * and their outcome quality labels (errored requests excluded: errors are
 * availability, not quality). When the rolling mean of the last
 * GUARD_WINDOW such requests drops below the safety floor (bar − 0.10, the
 * same floor the bandit uses for its arms), the bandit stops overriding for
 * GUARD_COOLDOWN_MS and the router uses the quality predictor's pick. After
 * the cool-down it resumes with a fresh window.
 *
 * The state is derived from the database on every (cached) load, so every
 * serverless instance agrees without shared memory. Never throws: on error
 * the guard reports "ok" (the bandit's own safety floor still applies).
 *
 * ROUTING_BANDIT_GUARD: on by default; "off" disables it.
 */

import { prisma } from "@/lib/prisma";

import { SYNTHETIC_LIKE } from "@/lib/synthetic";

import { QUALITY_SQL_CASE } from "./quality-sql";

export {
  GUARD_WINDOW,
  GUARD_MIN_SAMPLES,
  GUARD_COOLDOWN_MS,
  GUARD_CACHE_TTL_MS,
  GUARD_LOOKBACK_ROWS,
  banditGuardEnabled,
  evaluateGuard,
} from "./bandit-guard-core";
export type { GuardSample, GuardState } from "./bandit-guard-core";
import { GUARD_CACHE_TTL_MS, GUARD_LOOKBACK_ROWS, evaluateGuard, type GuardState } from "./bandit-guard-core";

/**
 * Override outcomes, newest first: decisions where the bandit ran in "on"
 * mode and picked a different model than the quality predictor (or, without
 * quality details, than the top-scored candidate), joined to successful
 * outcomes. $2 = true → only synthetic requests, false → only real ones
 * (production never lets synthetic traffic trip or clear its guard).
 */
export const GUARD_SQL = `
  SELECT d."createdAt" AS at,
         ${QUALITY_SQL_CASE.replace(/"(rating|regenerated|contentFiltered|truncated)"/g, 'o."$1"')}::float AS quality,
         COALESCE((d."candidateModels"->'quality'->>'bar')::float, 0.75) AS bar
  FROM "RoutingDecision" d
  JOIN "RequestOutcome" o ON o."requestId" = d."requestId"
  WHERE d."candidateModels"->'bandit'->>'mode' = 'on'
    AND o."errored" = false
    AND d."candidateModels"->'bandit'->>'pickedModelId' IS DISTINCT FROM
        COALESCE(d."candidateModels"->'quality'->>'pickedModelId', d."candidateModels"->'scored'->0->>'modelId')
    AND (d."requestId" LIKE '${SYNTHETIC_LIKE}') = $2
  ORDER BY d."createdAt" DESC
  LIMIT $1
`;

const cache = new Map<string, { at: number; state: GuardState }>();
let warned = false;

/**
 * Cached guard state. Never throws (errors → not tripped). `synthetic`
 * selects which traffic the guard watches (real traffic by default).
 */
export async function loadGuardState(
  now: number = Date.now(),
  opts: { synthetic?: boolean; noCache?: boolean } = {},
): Promise<GuardState> {
  const key = opts.synthetic ? "synthetic" : "real";
  const hit = cache.get(key);
  if (!opts.noCache && hit && now - hit.at < GUARD_CACHE_TTL_MS) return hit.state;
  let state: GuardState;
  try {
    const rows = await prisma.$queryRawUnsafe<Array<{ at: Date; quality: number; bar: number }>>(
      GUARD_SQL,
      GUARD_LOOKBACK_ROWS,
      Boolean(opts.synthetic),
    );
    state = evaluateGuard(
      rows.map((r) => ({ at: new Date(r.at), quality: Number(r.quality), bar: Number(r.bar) })),
      new Date(now),
    );
    if (state.tripped) {
      console.warn(
        `[routing] Bandit guard tripped: rolling quality below the safety floor; ` +
          `using the quality predictor's pick until ${state.resumeAt}.`,
      );
    }
  } catch (error) {
    if (!warned) {
      warned = true;
      console.warn("[routing] Bandit guard unavailable; not tripping.", error instanceof Error ? error.message : "unknown");
    }
    state = { tripped: false, rollingMean: null, floor: null, samples: 0 };
  }
  cache.set(key, { at: now, state });
  return state;
}

export function resetGuardCache(): void {
  cache.clear();
  warned = false;
}
