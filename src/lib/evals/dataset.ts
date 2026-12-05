/**
 * Attentra — Eval dataset loader / validator (pure).
 */

import { ROUTING_TASK_TYPES, type RoutingTaskType } from "@/lib/routing/types";

import { EVAL_DIFFICULTIES, type EvalDifficulty, type EvalItem } from "./types";

export interface DatasetParseResult {
  items: EvalItem[];
  errors: string[];
}

/** Parse and validate a JSONL eval dataset. Invalid lines are reported, not thrown. */
export function parseEvalDataset(jsonl: string): DatasetParseResult {
  const items: EvalItem[] = [];
  const errors: string[] = [];
  const seen = new Set<string>();

  jsonl.split(/\r?\n/).forEach((raw, index) => {
    const line = raw.trim();
    if (!line || line.startsWith("//")) return;
    const where = `line ${index + 1}`;

    let obj: Record<string, unknown>;
    try {
      obj = JSON.parse(line);
    } catch {
      errors.push(`${where}: invalid JSON`);
      return;
    }

    const id = obj.id;
    if (typeof id !== "string" || !id) return void errors.push(`${where}: missing id`);
    if (seen.has(id)) return void errors.push(`${where}: duplicate id ${id}`);
    if (!ROUTING_TASK_TYPES.includes(obj.task as RoutingTaskType))
      return void errors.push(`${where} (${id}): invalid task ${String(obj.task)}`);
    if (!EVAL_DIFFICULTIES.includes(obj.difficulty as EvalDifficulty))
      return void errors.push(`${where} (${id}): invalid difficulty ${String(obj.difficulty)}`);
    if (typeof obj.prompt !== "string" || obj.prompt.trim().length < 2)
      return void errors.push(`${where} (${id}): missing prompt`);
    if (typeof obj.rubric !== "string" || obj.rubric.trim().length < 2)
      return void errors.push(`${where} (${id}): missing rubric`);
    if (obj.reference != null && typeof obj.reference !== "string")
      return void errors.push(`${where} (${id}): reference must be a string`);
    if (obj.max_tokens != null && (typeof obj.max_tokens !== "number" || obj.max_tokens <= 0))
      return void errors.push(`${where} (${id}): max_tokens must be a positive number`);

    seen.add(id);
    items.push({
      id,
      task: obj.task as RoutingTaskType,
      difficulty: obj.difficulty as EvalDifficulty,
      prompt: obj.prompt,
      rubric: obj.rubric,
      ...(typeof obj.reference === "string" && { reference: obj.reference }),
      ...(typeof obj.max_tokens === "number" && { maxTokens: obj.max_tokens }),
    });
  });

  return { items, errors };
}

/** Count items per task × difficulty (for coverage checks). */
export function datasetCoverage(items: EvalItem[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const item of items) {
    const key = `${item.task}/${item.difficulty}`;
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
}
