/**
 * Attentra — Difficulty scorer v2 (pure, deterministic, no network)
 *
 * Phase 11. The keyword score in complexity.ts (promptDifficultyScore)
 * puts most short-but-hard prompts (a proof, a tricky bug, a
 * multiple-choice science question) in the "easy" band. This scorer reads
 * more surface features and combines them with learned weights:
 *
 *   score = sigmoid(bias + Σ weight_i · feature_i)   (0–1)
 *   band  = easy below thresholds.medium, hard at or above thresholds.hard
 *
 * Weights and thresholds live in difficulty-weights.json and are fitted by
 * `npm run difficulty:fit` on licensed data only (own eval prompts and the
 * MIT-licensed MATH / MMLU-Pro items among them).
 *
 * Controlled by ROUTING_DIFFICULTY_MODE:
 *   off    (default) — not computed; routing is exactly as before
 *   shadow — computed and recorded next to today's band; picks unchanged
 *   on     — its band replaces today's band for quality, bandit and
 *            output-token estimates (the complexity level is unchanged)
 */

import weightsFile from "./difficulty-weights.json";
import { promptDifficultyScore } from "./complexity";
import type { DifficultyBand } from "./quality";
import { settingRaw } from "@/lib/settings/runtime";

export type DifficultyMode = "off" | "shadow" | "on";

export interface DifficultyWeights {
  version: string;
  bias: number;
  weights: Record<string, number>;
  thresholds: { medium: number; hard: number };
}

export interface DifficultyV2 {
  score: number;
  band: DifficultyBand;
}

/** Recorded on the analysis when the mode is shadow or on. */
export interface DifficultyInfo {
  mode: Exclude<DifficultyMode, "off">;
  /** Band from today's scorer (complexity.ts). */
  legacyBand: DifficultyBand;
  /** v2 score and band. */
  v2Score: number;
  v2Band: DifficultyBand;
  version: string;
}

export const DIFFICULTY_WEIGHTS = weightsFile as DifficultyWeights;

/** ROUTING_DIFFICULTY_MODE → mode. Anything unknown (or unset) is "off". */
export function difficultyMode(raw = settingRaw("ROUTING_DIFFICULTY_MODE")): DifficultyMode {
  const v = (raw ?? "").trim().toLowerCase();
  return v === "shadow" || v === "on" ? v : "off";
}

const count = (text: string, re: RegExp) => (text.match(re) ?? []).length;
const clip = (n: number) => Math.max(0, Math.min(1, n));

const SCIENCE_VOCAB =
  /\b(quantum|electron|photon|orbital|isotope|enzyme|protein|genome|allele|mitochond\w*|catalys\w*|entropy|enthalpy|thermodynamic\w*|lagrangian|hamiltonian|eigen\w*|tensor|spin|molar|stoichiometr\w*|oxidation|redox|nucleophil\w*|wavelength|momentum|torque|relativistic|boson|fermion|hydrolysis|spectroscop\w*|kinetics|equilibrium constant|pka|ph of|ligand|chirality|osmo\w*|phenotype|transcription factor)\b/g;
const MATH_VOCAB =
  /\b(integer|integers|prime|primes|polynomial|modulo|mod \d|remainder|divisible|divisors?|factorial|combinat\w*|permutations?|probability|expected value|sequence|series|digits?|gcd|lcm|matrix|determinant|inequality|maximum value|minimum value|real numbers?|roots?|function f|geometric|arithmetic progression|triangle|circle|radius|area|perimeter|vertices|parabola|logarithm|log_|exponent)\b/g;
const CODE_EDGE =
  /\b(edge cases?|corner cases?|empty (input|list|array|string)|negative numbers?|overflow|in[- ]place|constant (extra )?space|o\([^)]*\)|time complexity|big[- ]o|without using|recursion|recursive|memoi[sz]\w*|dynamic programming|thread[- ]safe|race condition|deadlock|idempotent|stable sort|unicode)\b/g;
const CODE_TASK =
  /\b(write|implement|fix|debug|refactor)\b[^.?!\n]{0,40}\b(function|class|method|program|script|code|query|regex|algorithm)\b|\bdef \w+\(|\bfunction \w+\(|=>|\bSELECT\b/gi;
const CONSTRAINTS =
  /\b(must|must not|exactly|at most|at least|no more than|no fewer than|without|only|do not|don't|never|each|every|all of|in order|ensure)\b/g;
const EXPLAIN_WHY = /\b(explain why|why does|why do|why is|justify|reason about|what would happen if|how would you|walk me through|trade-?offs?|pros and cons|critique|evaluate)\b/g;
const MULTI_STEP = /\b(then|after that|first|second|third|finally|next|step \d|steps|followed by|subsequently|given that|suppose|assume)\b/g;
const PROOF = /\b(prove|proof|show that|derive|derivation|demonstrate that|rigorous\w*|formally)\b/g;
const EASY_PHRASES =
  /^(what is|what's|who is|who was|when did|when was|where is|how many|what does|define|name|list|translate|convert|spell|what are)\b/;
const MCQ_LINE = /^\s*(\(?[A-J][).:]|[A-J]\s*[-–]\s)\s*\S/gm;

/**
 * Output-format instructions ("End with a line of the form 'Answer: …'",
 * "Reply with only the letter", "Return JSON") say how to answer, not how
 * hard the question is; they are removed before reading features.
 */
const FORMAT_SENTENCE =
  /[^.!?\n]*\b(end with a line|end your (answer|reply|response)|reply with only|respond with only|answer with only|return only|output only|give only|in the form|of the form|format:|as json|in json|valid json|json object)\b[^.!?\n]*[.!?]?/gi;

export function stripFormatInstructions(text: string): string {
  return (text ?? "").replace(FORMAT_SENTENCE, " ").replace(/[ \t]+/g, " ").trim();
}

const INSTRUCTION_START =
  /^\s*(write|implement|extract|summari[sz]e|translate|explain|compute|calculate|find|prove|show|give|list|describe|compare|classify|rewrite|draft|solve|determine|how|what|which|why|who|when|where|is|are|does|do|can|should|if|suppose|given)\b/i;

/**
 * The instruction part of a prompt: paragraphs that ask something (a
 * question mark or an instruction verb at the start). With one paragraph,
 * or none matching, the whole text.
 */
export function instructionText(text: string): string {
  const paras = text.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  if (paras.length <= 1) return text;
  const asks = paras.filter((p) => p.includes("?") || INSTRUCTION_START.test(p));
  return asks.length ? asks.join("\n\n") : text;
}

/**
 * Named 0–1 features. Stable names: the weights file is keyed by them.
 */
export function difficultyFeatures(text: string): Record<string, number> {
  const t = stripFormatInstructions(text ?? "");
  const lower = t.toLowerCase();
  // Pasted material (a passage to summarize, a record to extract from, a
  // table) is context, not difficulty: length and numbers are read from the
  // instruction text only.
  const instruction = instructionText(t);
  const words = Math.max(1, count(instruction, /\S+/g));
  const numbers = count(instruction, /\b\d+(\.\d+)?\b/g);
  const mcqLines = count(t, MCQ_LINE);

  return {
    legacy: promptDifficultyScore(t),
    proof: clip(count(lower, PROOF) / 2),
    mathNotation: clip(count(t, /\\(frac|sum|int|sqrt|binom|cdot|le|ge|pi|theta|alpha)|[∑∫√≤≥≠π∞]|\^\{?\d|\$[^$]+\$|\b[a-z]\s*\^\s*\d|\b\d+\s*[a-z]\s*[+\-=]/g) / 3),
    mathVocab: clip(count(lower, MATH_VOCAB) / 4),
    scienceVocab: clip(count(lower, SCIENCE_VOCAB) / 3),
    multipleChoice: mcqLines >= 3 || /\b(options?|choices?)\s*:/.test(lower) ? 1 : 0,
    codeTask: clip(count(t, CODE_TASK) / 2),
    codeBlock: /```/.test(t) ? 1 : 0,
    codeEdge: clip(count(lower, CODE_EDGE) / 2),
    constraints: clip(count(lower, CONSTRAINTS) / 6),
    listItems: clip(count(t, /^\s*(\d+[.)]|[-*•])\s+\S/gm) / 5),
    explainWhy: clip(count(lower, EXPLAIN_WHY) / 2),
    multiStep: clip(count(lower, MULTI_STEP) / 4),
    numbers: clip(numbers / 8),
    questions: clip((count(t, /\?/g) - 1) / 3),
    length: clip(Math.log10(words) / 3),
    shortFactual: EASY_PHRASES.test(lower.trim()) && words <= 20 ? 1 : 0,
  };
}

const sigmoid = (z: number) => 1 / (1 + Math.exp(-z));

/** Raw 0–1 score with the given weights. */
export function scoreWith(features: Record<string, number>, w: Pick<DifficultyWeights, "bias" | "weights">): number {
  let z = w.bias;
  for (const [name, value] of Object.entries(features)) z += (w.weights[name] ?? 0) * value;
  return sigmoid(z);
}

export function bandOf(score: number, thresholds: DifficultyWeights["thresholds"]): DifficultyBand {
  if (score >= thresholds.hard) return "hard";
  if (score >= thresholds.medium) return "medium";
  return "easy";
}

/** difficulty-v2 for a prompt (4-decimal score). */
export function difficultyV2(text: string, w: DifficultyWeights = DIFFICULTY_WEIGHTS): DifficultyV2 {
  const score = Math.round(scoreWith(difficultyFeatures(text), w) * 10_000) / 10_000;
  return { score, band: bandOf(score, w.thresholds) };
}
