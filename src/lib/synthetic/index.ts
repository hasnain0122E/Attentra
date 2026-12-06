/**
 * Attentra — Synthetic traffic marking (step 9).
 *
 * Synthetic requests (scripts/synthetic-traffic.ts) are written through the
 * real routing, execution and outcome code. They are marked two ways, with
 * no schema change:
 *   1. the request id starts with SYNTHETIC_REQUEST_PREFIX — RoutingDecision,
 *      ExecutionAttempt and RequestOutcome all carry requestId, so one
 *      `requestId LIKE 'syn\_%'` filter works on every table without a join;
 *   2. the Request belongs to the Business named SYNTHETIC_BUSINESS_NAME,
 *      which has no members, so no user dashboard ever shows it.
 * Real request ids are server-generated as `req_…`, so they never match.
 */

export const SYNTHETIC_REQUEST_PREFIX = "syn_";
export const SYNTHETIC_BUSINESS_NAME = "synthetic-traffic";

/** SQL LIKE pattern for synthetic request ids (underscore escaped). */
export const SYNTHETIC_LIKE = "syn\_%";

export function isSyntheticRequestId(id: string | null | undefined): boolean {
  return typeof id === "string" && id.startsWith(SYNTHETIC_REQUEST_PREFIX);
}

/** Include / exclude / only synthetic rows (reports and training). */
export type SyntheticFilter = "include" | "exclude" | "only";

export function parseSyntheticFilter(raw: string | undefined, fallback: SyntheticFilter): SyntheticFilter {
  return raw === "include" || raw === "exclude" || raw === "only" ? raw : fallback;
}
