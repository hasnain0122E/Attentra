/**
 * Attentra — Eval cost estimate for --dry-run (pure, approximate).
 *
 * Per answer: input ≈ prompt characters / 4 tokens; output between 25% of
 * the call's max_tokens (low) and all of it (high). Each judge call is
 * priced as about 1.5 × one answer of the same size at the judge's prices.
 * A cross-family judge also grades answers from the primary judge's
 * provider (see judgesFor).
 *
 * Retries: a truncated answer is retried once at retryBudget(max_tokens).
 * The low end assumes no retries; the high end assumes every answer call is
 * retried at the full larger budget.
 */

import { judgesFor } from "./judge";
import { retryBudget } from "./truncation";
import type { EvalItem } from "./types";

export interface PricedModel {
  providerId: string;
  inputPricePer1k: number;
  outputPricePer1k: number;
}

type Range = { low: number; high: number };

export interface EvalCostEstimate {
  answers: Range;
  /** Possible cost of retrying truncated answers (low assumes none). */
  retries: Range;
  judges: Range;
  total: Range;
}

export interface EstimateJob<M extends PricedModel = PricedModel> {
  item: EvalItem;
  model: M;
  /** false → grade an existing answer only. */
  answer: boolean;
  /** Budget of the first call (default: the item's max_tokens). When it is
   *  already the retry budget, no further retry is possible. */
  startTokens?: number;
}

export const JUDGE_COST_FACTOR = 1.5;
export const LOW_OUTPUT_SHARE = 0.25;

const tokens = (text: string) => Math.ceil(text.length / 4);
const r6 = (n: number) => Math.round(n * 1e6) / 1e6;

export function estimateJobsCost(
  jobs: EstimateJob[],
  defaultMaxTokens: number,
  judge?: PricedModel,
  crossJudge?: PricedModel,
): EvalCostEstimate {
  const answers = { low: 0, high: 0 };
  const retries = { low: 0, high: 0 };
  const judges = { low: 0, high: 0 };
  const price = (m: PricedModel, input: number, output: number) =>
    (input / 1000) * m.inputPricePer1k + (output / 1000) * m.outputPricePer1k;

  for (const { item, model, answer, startTokens } of jobs) {
    const input = tokens(item.prompt);
    const max = item.maxTokens ?? defaultMaxTokens;
    if (answer) {
      const start = startTokens ?? max;
      answers.low += price(model, input, start * LOW_OUTPUT_SHARE);
      answers.high += price(model, input, start);
      const retry = retryBudget(max);
      if (retry > start) retries.high += price(model, input, retry);
    }
    if (judge) {
      for (const j of judgesFor(model.providerId, judge, crossJudge)) {
        judges.low += JUDGE_COST_FACTOR * price(j, input, max * LOW_OUTPUT_SHARE);
        judges.high += JUDGE_COST_FACTOR * price(j, input, max);
      }
    }
  }

  return {
    answers: { low: r6(answers.low), high: r6(answers.high) },
    retries: { low: 0, high: r6(retries.high) },
    judges: { low: r6(judges.low), high: r6(judges.high) },
    total: { low: r6(answers.low + judges.low), high: r6(answers.high + retries.high + judges.high) },
  };
}

/** Every item × model answered and graded. */
export function estimateEvalCost(
  items: EvalItem[],
  models: PricedModel[],
  defaultMaxTokens: number,
  judge?: PricedModel,
  crossJudge?: PricedModel,
): EvalCostEstimate {
  return estimateJobsCost(
    items.flatMap((item) => models.map((model) => ({ item, model, answer: true }))),
    defaultMaxTokens,
    judge,
    crossJudge,
  );
}
