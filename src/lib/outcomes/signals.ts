/**
 * Attentra — Routing Outcome Signals (pure)
 *
 * Self-improving routing, step 1.
 *
 * Turns what happened to a request into (a) implicit outcome flags and
 * (b) a single 0–1 quality label. Later routing steps (quality predictor,
 * contextual bandit) train on this label, so the mapping is kept in one
 * place and covered by tests.
 *
 * No database or provider access here.
 */

/** Explicit rating values accepted from Playground and API callers. */
export type OutcomeRating = 1 | -1;

/** Implicit + explicit signals recorded for a request. */
export interface OutcomeSignals {
  rating?: OutcomeRating | null;
  errored: boolean;
  fallbackUsed: boolean;
  truncated: boolean;
  contentFiltered: boolean;
  regenerated: boolean;
}

/** Minimal shape of a provider attempt needed to derive signals. */
export interface AttemptLike {
  success: boolean;
}

/** Minimal shape of an orchestrator result needed to derive signals. */
export interface ExecutionLike {
  success: boolean;
  /** Final answer text; an empty answer is treated as an error. */
  content?: string;
  finishReason?: string;
  fallback?: { used?: boolean };
  executionAttempts: AttemptLike[];
}

export const TRUNCATION_REASONS = new Set(["length", "max_tokens", "max_output_tokens"]);

const CONTENT_FILTER_REASONS = new Set([
  "content_filter",
  "refusal",
  "safety",
  "recitation",
  "blocklist",
  "prohibited_content",
  "spii",
  "image_safety",
]);

/**
 * Derive implicit signals from an execution result.
 *
 * - errored:         no attempt succeeded, or the final answer is empty
 * - fallbackUsed:    the primary failed and a later candidate answered
 * - truncated:       the answer stopped at the token limit
 * - contentFiltered: the provider refused or filtered the answer
 */
export function deriveImplicitSignals(result: ExecutionLike): Omit<OutcomeSignals, "rating" | "regenerated"> {
  const reason = (result.finishReason ?? "").toLowerCase();
  // A "successful" call with no text gave the user nothing: an error, never
  // "accepted" or "truncated". `content` absent (older callers) → unchanged.
  const empty = result.content !== undefined && !result.content.trim();
  const answered = result.success && !empty;
  const fallbackUsed =
    result.fallback?.used === true ||
    (answered && result.executionAttempts.length > 1);

  return {
    errored: !answered,
    fallbackUsed,
    truncated: answered && TRUNCATION_REASONS.has(reason),
    contentFiltered: answered && CONTENT_FILTER_REASONS.has(reason),
  };
}

/**
 * Quality label weights for implicit outcomes.
 *
 * Explicit ratings always win. Without one, the worst implicit signal
 * decides. An answer that was accepted with no complaint is 0.75, not 1:
 * silence is weak evidence of a good answer.
 */
export const IMPLICIT_QUALITY = {
  errored: 0,
  regenerated: 0.2,
  contentFiltered: 0.3,
  truncated: 0.4,
  accepted: 0.75,
} as const;

/**
 * Map outcome signals to a 0–1 quality label for the executed model.
 *
 * Fallback use is deliberately NOT a penalty here: it says the primary
 * model failed (recorded per attempt), not that the executed model's
 * answer was bad.
 */
export function computeOutcomeQuality(signals: OutcomeSignals): number {
  if (signals.rating === 1) return 1;
  if (signals.rating === -1) return 0;
  if (signals.errored) return IMPLICIT_QUALITY.errored;
  if (signals.regenerated) return IMPLICIT_QUALITY.regenerated;
  if (signals.contentFiltered) return IMPLICIT_QUALITY.contentFiltered;
  if (signals.truncated) return IMPLICIT_QUALITY.truncated;
  return IMPLICIT_QUALITY.accepted;
}

/**
 * Parse a client-supplied rating.
 * Accepts "up" / "down", 1 / -1, true / false. Anything else → null.
 */
export function parseRating(value: unknown): OutcomeRating | null {
  if (value === "up" || value === 1 || value === true) return 1;
  if (value === "down" || value === -1 || value === false) return -1;
  return null;
}
