/**
 * Attentra — Routing Eval Types
 *
 * Self-improving routing, step 2: a graded eval set that measures real
 * quality per task type, difficulty and model.
 */

import type { ComplexityLevel, RoutingTaskType } from "@/lib/routing/types";

import type { EvalCheck } from "./checkers";

export type EvalDifficulty = "easy" | "medium" | "hard";

export const EVAL_DIFFICULTIES: readonly EvalDifficulty[] = ["easy", "medium", "hard"] as const;

/** Difficulty label → the router's complexity level it should map to. */
export const DIFFICULTY_TO_COMPLEXITY: Record<EvalDifficulty, ComplexityLevel> = {
  easy: "LOW",
  medium: "MEDIUM",
  hard: "HIGH",
};

/** One labelled prompt. */
export interface EvalItem {
  id: string;
  task: RoutingTaskType;
  difficulty: EvalDifficulty;
  prompt: string;
  /** What a 5/5 answer must contain or do. Read by the judge. */
  rubric: string;
  /** Optional exact or reference answer (math, extraction, translation). */
  reference?: string;
  /** Optional output cap; defaults to the runner's default. */
  maxTokens?: number;
  /** Optional code-graded check; such items skip the AI judge. */
  check?: EvalCheck;
  /** Optional origin of a seeded item (e.g. a public dataset row id). */
  sourceId?: string;
}

/** A single model's answer to one item, before or after grading. */
export interface EvalResult {
  itemId: string;
  task: RoutingTaskType;
  difficulty: EvalDifficulty;
  modelId: string;
  modelIdentifier: string;
  providerId: string;
  success: boolean;
  answer?: string;
  errorCode?: string;
  inputTokens?: number;
  outputTokens?: number;
  latencyMs?: number;
  costUsd?: number;
  /** Provider finish reason of the kept call (e.g. stop, length, max_tokens). */
  finishReason?: string;
  /** Set when the answer was truncated and retried once with this budget;
   *  costUsd then includes both calls. */
  retriedMaxTokens?: number;
  /** Final 1–5 score (mean of judges); undefined if ungraded. */
  score?: number;
  /** Individual judge scores, keyed by judge model identifier. */
  judgeScores?: Record<string, number>;
  judgeReason?: string;
  /** Judge tokens and cost for grading this answer (all judges summed). */
  judgeInputTokens?: number;
  judgeOutputTokens?: number;
  judgeCostUsd?: number;
  /** Origin of the line; "proxy:<name>" marks imported public-dataset data. */
  source?: string;
  /** Set when the score came from a code check instead of a judge. */
  checkKind?: string;
}

/** Score at or above which an answer counts as "good". */
export const PASS_SCORE = 4;
