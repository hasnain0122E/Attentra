/**
 * Attentra — Eval dataset loader / validator (pure).
 */

import { ROUTING_TASK_TYPES, type RoutingTaskType } from "@/lib/routing/types";

import { validateCheck, type EvalCheck } from "./checkers";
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
    if (obj.check != null) {
      const bad = validateCheck(obj.check);
      if (bad) return void errors.push(`${where} (${id}): ${bad}`);
    }

    seen.add(id);
    items.push({
      id,
      task: obj.task as RoutingTaskType,
      difficulty: obj.difficulty as EvalDifficulty,
      prompt: obj.prompt,
      rubric: obj.rubric,
      ...(typeof obj.reference === "string" && { reference: obj.reference }),
      ...(typeof obj.max_tokens === "number" && { maxTokens: obj.max_tokens }),
      ...(obj.check != null && { check: obj.check as EvalCheck }),
      ...(typeof obj.source_id === "string" && { sourceId: obj.source_id }),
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

/** Difficulty order used when sampling a few prompts per task. */
const PER_TASK_ORDER = ["easy", "hard", "medium"] as const;

/**
 * The first n items of each task type, alternating difficulty
 * (easy, hard, medium, easy, …) where possible. Within a difficulty the
 * dataset order is kept; when a difficulty runs out, the next one in the
 * cycle is used. Task order follows first appearance in `items`.
 */
export function selectPerTask(items: EvalItem[], n: number): EvalItem[] {
  if (!(n > 0)) return [];
  const tasks: string[] = [];
  const byTask = new Map<string, Map<string, EvalItem[]>>();
  for (const item of items) {
    if (!byTask.has(item.task)) {
      tasks.push(item.task);
      byTask.set(item.task, new Map());
    }
    const byDifficulty = byTask.get(item.task)!;
    byDifficulty.set(item.difficulty, [...(byDifficulty.get(item.difficulty) ?? []), item]);
  }

  const out: EvalItem[] = [];
  for (const task of tasks) {
    const queues = byTask.get(task)!;
    const picked: EvalItem[] = [];
    let turn = 0;
    while (picked.length < n) {
      let found: EvalItem | undefined;
      for (let k = 0; k < PER_TASK_ORDER.length && !found; k++) {
        found = queues.get(PER_TASK_ORDER[(turn + k) % PER_TASK_ORDER.length])?.shift();
      }
      if (!found) break;
      picked.push(found);
      turn++;
    }
    out.push(...picked);
  }
  return out;
}
