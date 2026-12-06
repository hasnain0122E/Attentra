/**
 * Attentra — Eval answer truncation (pure).
 *
 * Reasoning models can spend the whole max_tokens budget before writing an
 * answer and come back empty. That is an eval-setup limit, not a bad
 * answer, so the eval retries once with a bigger budget and only a model
 * that still cannot finish is recorded as TRUNCATED (a real failure).
 */

import type { EvalResult } from "./types";

/** Finish reasons that mean "stopped at the output token limit", lower-cased.
 *  OpenAI chat: "length"; OpenAI responses: "max_output_tokens";
 *  Anthropic: "max_tokens"; Google: "MAX_TOKENS". */
export const LENGTH_FINISH_REASONS = new Set(["length", "max_tokens", "max_output_tokens"]);

/** Retry budget cap. */
export const MAX_RETRY_TOKENS = 16_384;

/** Error codes worth re-running with --rerun-failed (never provider errors). */
export const RERUNNABLE_ERROR_CODES = new Set(["EMPTY_ANSWER", "TRUNCATED"]);

/** Share of max_tokens at which an empty answer counts as truncated. */
export const EMPTY_TRUNCATION_SHARE = 0.9;

export function isLengthFinish(finishReason: string | undefined | null): boolean {
  return LENGTH_FINISH_REASONS.has((finishReason ?? "").trim().toLowerCase());
}

/**
 * True when the answer stopped at the token limit: a length finish reason,
 * or an empty answer that used ≥ 90% of maxTokens.
 */
export function isTruncated(
  result: Pick<EvalResult, "finishReason" | "answer" | "outputTokens">,
  maxTokens: number,
): boolean {
  if (isLengthFinish(result.finishReason)) return true;
  const empty = !result.answer?.trim();
  return empty && result.outputTokens !== undefined && result.outputTokens >= EMPTY_TRUNCATION_SHARE * maxTokens;
}

/** Budget for the single retry: min(maxTokens × 4, 16384). */
export function retryBudget(maxTokens: number): number {
  return Math.min(maxTokens * 4, MAX_RETRY_TOKENS);
}

export type JobPlan = "skip" | "answer" | "rerun" | "grade";

/**
 * What to do for one item × model given its previous result (resume).
 *  answer: no previous result · rerun: previous failed with a rerunnable
 *  code and --rerun-failed · grade: answered but ungraded · skip: otherwise
 *  (provider errors are never re-run).
 */
export function planJob(
  previous: EvalResult | undefined,
  opts: { noJudge: boolean; rerunFailed: boolean },
): JobPlan {
  if (!previous) return "answer";
  if (!previous.success) {
    return opts.rerunFailed && RERUNNABLE_ERROR_CODES.has(previous.errorCode ?? "") ? "rerun" : "skip";
  }
  return opts.noJudge || previous.score !== undefined ? "skip" : "grade";
}

export interface FailureSummaryRow {
  modelIdentifier: string;
  failed: number;
  byCode: Record<string, number>;
  /** Answers that needed the larger budget (retried), whatever the outcome. */
  retried: number;
  answers: number;
}

/** Failures by error code per model, plus how many answers were retried. */
export function summarizeFailures(results: EvalResult[]): FailureSummaryRow[] {
  const rows = new Map<string, FailureSummaryRow>();
  for (const r of results) {
    const row = rows.get(r.modelIdentifier) ?? { modelIdentifier: r.modelIdentifier, failed: 0, byCode: {}, retried: 0, answers: 0 };
    row.answers++;
    if (r.retriedMaxTokens) row.retried++;
    if (!r.success) {
      row.failed++;
      const code = r.errorCode ?? "UNKNOWN";
      row.byCode[code] = (row.byCode[code] ?? 0) + 1;
    }
    rows.set(r.modelIdentifier, row);
  }
  return [...rows.values()].sort((a, b) => a.modelIdentifier.localeCompare(b.modelIdentifier));
}
