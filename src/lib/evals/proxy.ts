/**
 * Attentra — Proxy eval runs (pure, no I/O)
 *
 * Turns public routing-dataset rows (per-model answers already scored by
 * the dataset's own judge) into results.jsonl lines in the EvalResult
 * schema, so the bandit simulator and the ML trainer read them unchanged.
 * Proxy lines carry `source: "proxy:<name>"` and are kept apart from real
 * eval runs everywhere (see filterBySource / isProxyLine).
 *
 * Task type and difficulty band come from Attentra's own keyword analyzer
 * and complexity scorer (offline, free). The dataset-based guess is kept
 * next to it as sourceTask / sourceBand.
 */

import { mulberry32 } from "@/lib/routing/bandit";
import type { RoutingTaskType } from "@/lib/routing/types";

import { normalizeText, parseNumber, type EvalCheck } from "./checkers";
import type { EvalDifficulty, EvalResult } from "./types";

// ── Types ──────────────────────────────────────────

export interface CatalogModel {
  modelId: string;
  modelIdentifier: string;
  providerId: string;
  tier: "LIGHT" | "MID" | "HEAVY";
  inputPricePer1k: number;
  outputPricePer1k: number;
}

export interface ModelMapping {
  proxySource: string;
  proxyModel: string;
  modelIdentifier: string;
  mappingKind: "same-family" | "stand-in";
}

export interface ModelMapFile {
  catalogSnapshot: { models: CatalogModel[] };
  mappings: ModelMapping[];
  unmapped?: Array<{ proxySource: string; proxyModel: string; why: string }>;
}

/** One model's answer inside a public dataset row. */
export interface ProxyAnswer {
  response?: string | null;
  num_input_tokens?: number | string | null;
  num_output_tokens?: number | string | null;
  score?: number | string | null;
}

/** One public dataset row (trimmed to what the importer needs). */
export interface ProxyRow {
  key: string;
  split: string;
  dataset: string;
  level?: string;
  prompt: string;
  goldenAnswer?: string;
  answers: Record<string, ProxyAnswer | null | undefined>;
}

export interface ProxyResult extends EvalResult {
  source: string;
  proxySource: string;
  proxyModel: string;
  mappingKind: string;
  /** Raw score from the dataset (0–1 for SPROUT). */
  proxyScore?: number;
  tier: string;
  split: string;
  sourceDataset: string;
  sourceTask?: RoutingTaskType;
  sourceBand?: EvalDifficulty;
}

export type ProxyFilter = "include" | "exclude" | "only";

// ── Mapping helpers ────────────────────────────────

/** Dataset judge score 0–1 → Attentra 1–5 (1 + 4s; pass ≥ 4 ⇔ s ≥ 0.75). */
export function proxyScoreToEval(s: number): number {
  const c = Math.min(1, Math.max(0, s));
  return Math.round((1 + 4 * c) * 100) / 100;
}

/** 0/1 exact-match sources → 5 or 1. */
export function binaryScoreToEval(correct: boolean): number {
  return correct ? 5 : 1;
}

const num = (v: unknown): number | undefined => {
  if (v === null || v === undefined || v === "") return undefined;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : undefined;
};

/** Cost at the mapped Attentra model's prices. */
export function priceTokens(model: Pick<CatalogModel, "inputPricePer1k" | "outputPricePer1k">, inputTokens?: number, outputTokens?: number): number | undefined {
  if (inputTokens === undefined || outputTokens === undefined) return undefined;
  return Math.round(((inputTokens / 1000) * model.inputPricePer1k + (outputTokens / 1000) * model.outputPricePer1k) * 1e8) / 1e8;
}

/** Resolve mappings of one source against the catalog snapshot. */
export function resolveMappings(map: ModelMapFile, source: string): Array<ModelMapping & { model: CatalogModel }> {
  const byIdentifier = new Map(map.catalogSnapshot.models.map((m) => [m.modelIdentifier, m]));
  return map.mappings
    .filter((m) => m.proxySource === source)
    .map((m) => {
      const model = byIdentifier.get(m.modelIdentifier);
      if (!model) throw new Error(`model-map: ${m.proxyModel} → ${m.modelIdentifier} is not in the catalog snapshot`);
      return { ...m, model };
    });
}

// ── Dataset-based task / band guess ───────────────

/** RAGBench sub-set → task and band (documented in evals/proxy/README.md). */
export const RAGBENCH_TASKS: Record<string, { task: RoutingTaskType; band: EvalDifficulty }> = {
  finqa: { task: "ANALYSIS", band: "hard" },
  tatqa: { task: "ANALYSIS", band: "hard" },
  cuad: { task: "EXTRACTION", band: "hard" },
  covidqa: { task: "EXTRACTION", band: "medium" },
  pubmedqa: { task: "EXTRACTION", band: "medium" },
  techqa: { task: "EXTRACTION", band: "medium" },
  emanual: { task: "EXTRACTION", band: "medium" },
  delucionqa: { task: "EXTRACTION", band: "medium" },
  hotpotqa: { task: "SUMMARIZATION", band: "medium" },
  msmarco: { task: "SUMMARIZATION", band: "easy" },
  hagrid: { task: "SUMMARIZATION", band: "medium" },
  expertqa: { task: "SUMMARIZATION", band: "hard" },
};

/** Source-based guess; undefined fields mean "the analyzer decides". */
export function sourceGuess(dataset: string, level?: string): { task?: RoutingTaskType; band?: EvalDifficulty } {
  const d = dataset.toLowerCase();
  if (d.startsWith("lighteval/math")) {
    const n = Number(/level\s*(\d)/i.exec(level ?? "")?.[1]);
    const band: EvalDifficulty | undefined = n <= 2 ? "easy" : n === 3 ? "medium" : n >= 4 ? "hard" : undefined;
    return { task: "REASONING", band: Number.isFinite(n) ? band : undefined };
  }
  if (d.includes("gpqa")) return { task: "REASONING", band: "hard" };
  if (d.includes("musr")) return { task: "REASONING", band: d.includes("object_placements") ? "medium" : "hard" };
  // MMLU-Pro rows in SPROUT carry no subject field: general knowledge.
  if (d.includes("mmlu-pro")) return { task: "GENERAL", band: "medium" };
  const rag = /ragbench\/([a-z]+)/.exec(d)?.[1];
  if (rag && RAGBENCH_TASKS[rag]) return RAGBENCH_TASKS[rag];
  return {};
}

// ── Rows → results ─────────────────────────────────

export interface Bucketed {
  task: RoutingTaskType;
  band: EvalDifficulty;
}

export function proxyItemId(source: string, row: Pick<ProxyRow, "split" | "key">): string {
  return `${source}:${row.split}:${row.key.slice(0, 16)}`;
}

/** One dataset row → one result per mapped model (unmapped/missing models skipped). */
export function rowToResults(
  row: ProxyRow,
  source: string,
  bucket: Bucketed,
  mappings: Array<ModelMapping & { model: CatalogModel }>,
): ProxyResult[] {
  const guess = sourceGuess(row.dataset, row.level);
  const itemId = proxyItemId(source, row);
  const out: ProxyResult[] = [];
  for (const m of mappings) {
    if (!(m.proxyModel in row.answers)) continue; // model absent from this dataset
    const a = row.answers[m.proxyModel] ?? {};
    const answer = typeof a.response === "string" ? a.response : undefined;
    const produced = Boolean(answer?.trim());
    const raw = num(a.score);
    const inputTokens = num(a.num_input_tokens);
    const outputTokens = num(a.num_output_tokens);
    out.push({
      itemId,
      task: bucket.task,
      difficulty: bucket.band,
      modelId: m.model.modelId,
      modelIdentifier: m.model.modelIdentifier,
      providerId: m.model.providerId,
      success: produced,
      ...(produced ? {} : { errorCode: "EMPTY_ANSWER" }),
      inputTokens,
      outputTokens,
      costUsd: priceTokens(m.model, inputTokens, outputTokens),
      ...(produced && raw !== undefined ? { score: proxyScoreToEval(raw) } : {}),
      ...(raw !== undefined ? { proxyScore: raw } : {}),
      source: `proxy:${source}`,
      proxySource: source,
      proxyModel: m.proxyModel,
      mappingKind: m.mappingKind,
      tier: m.model.tier,
      split: row.split,
      sourceDataset: row.dataset,
      ...(guess.task ? { sourceTask: guess.task } : {}),
      ...(guess.band ? { sourceBand: guess.band } : {}),
    });
  }
  return out;
}

// ── Stratified sample ──────────────────────────────

/** Seeded Fisher–Yates shuffle (copy). */
export function seededShuffle<T>(xs: readonly T[], seed: number): T[] {
  const rand = mulberry32(seed);
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Up to perCell items per task × band, seeded; returns kept items in cell order. */
export function stratify<T extends Bucketed>(items: readonly T[], perCell: number, seed: number): T[] {
  const cells = new Map<string, T[]>();
  for (const it of items) {
    const k = `${it.task}/${it.band}`;
    cells.set(k, [...(cells.get(k) ?? []), it]);
  }
  const out: T[] = [];
  for (const k of [...cells.keys()].sort()) out.push(...seededShuffle(cells.get(k)!, seed).slice(0, perCell));
  return out;
}

// ── Keeping proxy data apart ───────────────────────

export function isProxyLine(r: { source?: unknown }): boolean {
  return typeof r.source === "string" && r.source.startsWith("proxy:");
}

export function parseProxyFilter(raw: string | undefined, fallback: ProxyFilter): ProxyFilter {
  if (raw === undefined) return fallback;
  if (raw === "include" || raw === "exclude" || raw === "only") return raw;
  throw new Error(`--proxy must be include, exclude or only (got "${raw}")`);
}

export function filterBySource<T extends { source?: unknown }>(rows: T[], mode: ProxyFilter): T[] {
  if (mode === "include") return rows;
  return rows.filter((r) => isProxyLine(r) === (mode === "only"));
}

/** Line count per source label ("eval" for lines without one). */
export function sourceCounts(rows: Array<{ source?: unknown }>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of rows) {
    const k = typeof r.source === "string" && r.source ? r.source : "eval";
    out[k] = (out[k] ?? 0) + 1;
  }
  return out;
}

// ── Clean golden answers (for code-graded validation) ─

/**
 * A code check for a dataset row whose golden answer is clean: MATH with a
 * numeric \boxed{} answer → number; MMLU-Pro "X: …" → choice; GPQA option
 * text that matches exactly one listed option → choice. Otherwise undefined.
 */
export function goldenCheck(row: Pick<ProxyRow, "dataset" | "prompt" | "goldenAnswer">): EvalCheck | undefined {
  const d = row.dataset.toLowerCase();
  const gold = (row.goldenAnswer ?? "").trim();
  if (!gold) return undefined;
  if (d.startsWith("lighteval/math")) {
    const boxed = /\\boxed\{((?:[^{}]|\{[^{}]*\})*)\}/.exec(gold)?.[1];
    if (boxed === undefined) return undefined;
    const v = parseNumber(boxed);
    return v === undefined ? undefined : { kind: "number", answer: v, tolerance: 1e-6 };
  }
  if (d.includes("mmlu-pro")) {
    const m = /^\(?([A-J])\)?\s*:/.exec(gold);
    return m ? { kind: "choice", answer: m[1] } : undefined;
  }
  if (d.includes("gpqa")) {
    const options = [...row.prompt.matchAll(/^\s*([A-D])\.\s*(.+?)\s*$/gm)];
    const hits = options.filter((o) => normalizeText(o[2]) === normalizeText(gold));
    return hits.length === 1 ? { kind: "choice", answer: hits[0][1] } : undefined;
  }
  return undefined;
}
