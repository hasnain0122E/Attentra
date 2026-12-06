/**
 * Attentra — Eval cost estimate for --dry-run (pure, approximate).
 *
 * Per answer: input ≈ prompt characters / 4 tokens; output between 25% of
 * the item's max_tokens (low) and all of it (high). Each judge call is
 * priced as about 1.5 × one answer of the same size at the judge's prices.
 * A cross-family judge also grades answers from the primary judge's
 * provider (see judgesFor).
 */

import { judgesFor } from "./judge";
import type { EvalItem } from "./types";

export interface PricedModel {
  providerId: string;
  inputPricePer1k: number;
  outputPricePer1k: number;
}

export interface EvalCostEstimate {
  answers: { low: number; high: number };
  judges: { low: number; high: number };
  total: { low: number; high: number };
}

export const JUDGE_COST_FACTOR = 1.5;
export const LOW_OUTPUT_SHARE = 0.25;

const tokens = (text: string) => Math.ceil(text.length / 4);
const r6 = (n: number) => Math.round(n * 1e6) / 1e6;

export function estimateEvalCost(
  items: EvalItem[],
  models: PricedModel[],
  defaultMaxTokens: number,
  judge?: PricedModel,
  crossJudge?: PricedModel,
): EvalCostEstimate {
  const answers = { low: 0, high: 0 };
  const judges = { low: 0, high: 0 };
  const price = (m: PricedModel, input: number, output: number) =>
    (input / 1000) * m.inputPricePer1k + (output / 1000) * m.outputPricePer1k;

  for (const item of items) {
    const input = tokens(item.prompt);
    const max = item.maxTokens ?? defaultMaxTokens;
    for (const model of models) {
      for (const [key, out] of [["low", max * LOW_OUTPUT_SHARE], ["high", max]] as const) {
        answers[key] += price(model, input, out);
        if (judge) {
          for (const j of judgesFor(model.providerId, judge, crossJudge)) {
            judges[key] += JUDGE_COST_FACTOR * price(j, input, out);
          }
        }
      }
    }
  }

  return {
    answers: { low: r6(answers.low), high: r6(answers.high) },
    judges: { low: r6(judges.low), high: r6(judges.high) },
    total: { low: r6(answers.low + judges.low), high: r6(answers.high + judges.high) },
  };
}
