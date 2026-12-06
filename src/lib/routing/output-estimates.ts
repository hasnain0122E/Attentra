/**
 * Attentra — Output-token estimates per task type × difficulty band (pure).
 *
 * Cost scoring needs an expected answer size. A flat 256 understated real
 * answers (reasoning models bill hidden thinking as output), so the router
 * uses the median output tokens of successful eval answers per task ×
 * difficulty, stored in output-token-estimates.json and regenerated with
 * `npm run estimates:output`.
 */

import table from "./output-token-estimates.json";

export interface OutputEstimateTable {
  generatedFrom: string[];
  /** Median over every cell's answers; used for unknown task/band. */
  default: number;
  /** Keyed `${task}|${band}`. */
  cells: Record<string, { tokens: number; samples: number }>;
}

/** Used only if the table is empty or missing a default. */
export const FALLBACK_OUTPUT_TOKENS = 256;

const TABLE = table as OutputEstimateTable;

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
}

/** Build the table from eval answers (successful, with outputTokens). */
export function buildOutputEstimates(
  rows: Array<{ task: string; difficulty: string; success: boolean; outputTokens?: number }>,
  runs: string[],
): OutputEstimateTable {
  const groups = new Map<string, number[]>();
  const all: number[] = [];
  for (const r of rows) {
    if (!r.success || typeof r.outputTokens !== "number" || r.outputTokens <= 0) continue;
    const k = `${r.task}|${r.difficulty}`;
    groups.set(k, [...(groups.get(k) ?? []), r.outputTokens]);
    all.push(r.outputTokens);
  }
  const cells: OutputEstimateTable["cells"] = {};
  for (const k of [...groups.keys()].sort()) {
    const xs = groups.get(k)!;
    cells[k] = { tokens: median(xs), samples: xs.length };
  }
  return { generatedFrom: [...runs].sort(), default: all.length ? median(all) : FALLBACK_OUTPUT_TOKENS, cells };
}

/**
 * Expected output tokens for a request. The caller's explicit max_tokens is
 * an upper bound. Unknown task/band → the table default.
 */
export function expectedOutputTokens(
  taskType: string | undefined,
  band: string | undefined,
  maxTokens?: number,
  t: OutputEstimateTable = TABLE,
): number {
  const cell = taskType && band ? t.cells[`${taskType}|${band}`] : undefined;
  const estimate = cell?.tokens ?? (t.default > 0 ? t.default : FALLBACK_OUTPUT_TOKENS);
  return maxTokens !== undefined && maxTokens > 0 ? Math.min(estimate, maxTokens) : estimate;
}
