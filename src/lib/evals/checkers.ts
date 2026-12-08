/**
 * Attentra — Code-graded eval checks (pure)
 *
 * Items with a `check` are graded by a program instead of the AI judge.
 * Every checker returns a 1–5 score in the EvalResult scale: 5 = pass,
 * 1 = fail. Partial checks (extraction, constraints, code_tests) give
 * 1 + 3 × fraction when anything is wrong, so a partial answer always stays
 * below the pass score (4); only a fully correct answer scores 5.
 *
 * code_tests needs a code runner (see code-sandbox.ts); it is injected so
 * this module stays pure. Without one the item is "needs manual review".
 */

export type JsonSchema = {
  type?: "object" | "array" | "string" | "number" | "integer" | "boolean" | "null";
  required?: string[];
  properties?: Record<string, JsonSchema>;
  /** false → no keys beyond `properties`. */
  additionalProperties?: boolean;
  items?: JsonSchema;
  enum?: unknown[];
  minItems?: number;
  maxItems?: number;
  pattern?: string;
  minimum?: number;
  maximum?: number;
};

export type CodeTest = { args: unknown[]; expected: unknown };

export type EvalCheck =
  | { kind: "number"; answer: number; tolerance?: number }
  | { kind: "choice"; answer: string }
  | { kind: "exact"; answer: string; aliases?: string[] }
  | { kind: "regex"; must?: string[]; mustNot?: string[]; flags?: string }
  | { kind: "json"; schema: JsonSchema }
  | { kind: "extraction"; fields: Record<string, string | number | boolean | null> }
  | {
      kind: "constraints";
      minWords?: number;
      maxWords?: number;
      minSentences?: number;
      maxSentences?: number;
      bullets?: number;
      required?: string[];
      forbidden?: string[];
      endsWith?: string;
      caseSensitive?: boolean;
    }
  | { kind: "code_tests"; functionName: string; tests: CodeTest[] };

export const CHECK_KINDS = ["number", "choice", "exact", "regex", "json", "extraction", "constraints", "code_tests"] as const;

export interface CheckOutcome {
  score: number;
  pass: boolean;
  reason: string;
  /** The answer could not be graded safely by code (e.g. no sandbox). */
  needsReview?: boolean;
}

export interface CodeRunResult {
  ok: boolean;
  passed: number;
  total: number;
  reason: string;
  /** The runner refused to run the code (no safe sandbox). */
  unavailable?: boolean;
}

export type CodeRunner = (code: string, functionName: string, tests: CodeTest[]) => CodeRunResult;

const PASS = 5;
const FAIL = 1;
const r2 = (n: number) => Math.round(n * 100) / 100;
const outcome = (pass: boolean, reason: string): CheckOutcome => ({ score: pass ? PASS : FAIL, pass, reason });
const partial = (fraction: number, reason: string): CheckOutcome =>
  fraction >= 1 ? { score: PASS, pass: true, reason } : { score: r2(1 + 3 * Math.max(0, fraction)), pass: false, reason };

// ── Validation (dataset loader) ────────────────────

/** Returns an error message, or null when `c` is a well-formed check. */
export function validateCheck(c: unknown): string | null {
  if (!c || typeof c !== "object") return "check must be an object";
  const o = c as Record<string, unknown>;
  switch (o.kind) {
    case "number":
      return typeof o.answer === "number" && Number.isFinite(o.answer) ? null : "number check needs a numeric answer";
    case "choice":
      return typeof o.answer === "string" && /^[A-Z]$/i.test(o.answer) ? null : "choice check needs a single letter";
    case "exact":
      return typeof o.answer === "string" ? null : "exact check needs an answer string";
    case "regex":
      if (!Array.isArray(o.must) && !Array.isArray(o.mustNot)) return "regex check needs must or mustNot";
      try {
        for (const p of [...((o.must as string[]) ?? []), ...((o.mustNot as string[]) ?? [])]) new RegExp(p, (o.flags as string) ?? "");
      } catch {
        return "regex check has an invalid pattern";
      }
      return null;
    case "json":
      return o.schema && typeof o.schema === "object" ? null : "json check needs a schema";
    case "extraction":
      return o.fields && typeof o.fields === "object" && Object.keys(o.fields).length ? null : "extraction check needs fields";
    case "constraints":
      return null;
    case "code_tests":
      return typeof o.functionName === "string" && Array.isArray(o.tests) && o.tests.length ? null : "code_tests needs functionName and tests";
    default:
      return `unknown check kind ${String(o.kind)}`;
  }
}

// ── Number ─────────────────────────────────────────

/** Parse one numeric token: 1,234.5 · -3 · 3/4 · \frac{3}{4} · 45% (→ 45). */
export function parseNumber(raw: string): number | undefined {
  let s = raw.trim().replace(/^\$|\$$/g, "").replace(/\\[,!;: ]/g, "").replace(/\\(?:text|mathrm)\{[^}]*\}/g, "");
  s = s.replace(/\\[dt]?frac\{([^{}]+)\}\{([^{}]+)\}/g, "($1)/($2)").replace(/[{}]/g, "").replace(/\\left|\\right/g, "");
  s = s.replace(/(\d),(?=\d{3}\b)/g, "$1").replace(/%$/, "").replace(/\s+/g, "");
  const m = /^\(?(-?\d*\.?\d+)\)?(?:\/\(?(-?\d*\.?\d+)\)?)?$/.exec(s);
  if (!m) return undefined;
  const a = Number(m[1]);
  const b = m[2] !== undefined ? Number(m[2]) : 1;
  return b === 0 ? undefined : a / b;
}

function lastBoxed(text: string): string | undefined {
  const i = text.lastIndexOf("\\boxed{");
  if (i === -1) return undefined;
  let depth = 0;
  for (let j = i + 7; j < text.length; j++) {
    if (text[j] === "{") depth++;
    else if (text[j] === "}") {
      if (depth === 0) return text.slice(i + 7, j);
      depth--;
    }
  }
  return undefined;
}

const NUMBER_TOKEN = /-?\$?\d[\d,]*(?:\.\d+)?(?:\s*\/\s*\d+(?:\.\d+)?)?%?|\\[dt]?frac\{[^{}]+\}\{[^{}]+\}/g;

/** Final numeric answer: \boxed{}, else after "answer is"/"Answer:", else the last number. */
export function extractFinalNumber(raw: string): number | undefined {
  const text = raw.replace(/[−–]/g, "-");
  const boxed = lastBoxed(text);
  if (boxed !== undefined) {
    const v = parseNumber(boxed);
    if (v !== undefined) return v;
  }
  const marker = [...text.matchAll(/(?:final answer|answer)\s*(?:is|:)\s*\**\s*([^\n]*)/gi)].pop();
  const scopes = marker ? [marker[1], text] : [text];
  for (const scope of scopes) {
    const tokens = scope.match(NUMBER_TOKEN);
    if (!tokens) continue;
    const pick = scope === text ? tokens[tokens.length - 1] : tokens[0];
    const v = parseNumber(pick);
    if (v !== undefined) return v;
  }
  return undefined;
}

export function checkNumber(answer: string, expected: number, tolerance = 1e-6): CheckOutcome {
  const got = extractFinalNumber(answer);
  if (got === undefined) return outcome(false, "no numeric answer found");
  const tol = Math.max(tolerance, Math.abs(expected) * 1e-9);
  const ok = Math.abs(got - expected) <= tol;
  return outcome(ok, ok ? `number ${got} matches` : `number ${got} ≠ ${expected}`);
}

// ── Choice ─────────────────────────────────────────

/** Final multiple-choice letter, or undefined. */
export function extractChoice(text: string): string | undefined {
  const patterns = [
    /answer\s*(?:is|:)\s*\**\s*\(?([A-J])\)?(?![a-z])/gi,
    /\\boxed\{\s*\(?([A-J])\)?\s*\}/g,
    /^\s*\**\(?([A-J])\)?\**[.):]?\s*$/gm,
  ];
  for (const p of patterns) {
    const m = [...text.matchAll(p)].pop();
    if (m) return m[1].toUpperCase();
  }
  return undefined;
}

export function checkChoice(answer: string, expected: string): CheckOutcome {
  const got = extractChoice(answer);
  if (!got) return outcome(false, "no choice letter found");
  const ok = got === expected.toUpperCase();
  return outcome(ok, ok ? `choice ${got} matches` : `choice ${got} ≠ ${expected.toUpperCase()}`);
}

// ── Exact ──────────────────────────────────────────

export const normalizeText = (s: string) =>
  s.normalize("NFKC").toLowerCase().replace(/[\p{P}\p{S}]+/gu, " ").replace(/\s+/g, " ").trim();

export function checkExact(answer: string, expected: string, aliases: string[] = []): CheckOutcome {
  const accepted = new Set([expected, ...aliases].map(normalizeText));
  const lines = answer.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const marker = [...answer.matchAll(/answer\s*(?:is|:)\s*([^\n]*)/gi)].pop()?.[1];
  const candidates = [answer, marker, lines[lines.length - 1]].filter((x): x is string => typeof x === "string");
  const ok = candidates.some((c) => accepted.has(normalizeText(c)));
  return outcome(ok, ok ? "exact match" : "no exact match");
}

// ── Regex ──────────────────────────────────────────

export function checkRegex(answer: string, must: string[] = [], mustNot: string[] = [], flags = ""): CheckOutcome {
  const missing = must.filter((p) => !new RegExp(p, flags).test(answer));
  const present = mustNot.filter((p) => new RegExp(p, flags).test(answer));
  const ok = !missing.length && !present.length;
  return outcome(ok, ok ? "regex ok" : [missing.length && `missing /${missing.join("/, /")}/`, present.length && `forbidden /${present.join("/, /")}/`].filter(Boolean).join("; "));
}

// ── JSON ───────────────────────────────────────────

/** Parse the answer as JSON: the whole text, or exactly one fenced block. */
export function extractJson(text: string): { ok: true; value: unknown } | { ok: false; reason: string } {
  const t = text.trim();
  try {
    return { ok: true, value: JSON.parse(t) };
  } catch {
    /* try a fenced block */
  }
  const blocks = [...t.matchAll(/```[a-zA-Z]*\s*\n?([\s\S]*?)```/g)];
  if (blocks.length !== 1) return { ok: false, reason: blocks.length ? "more than one fenced block" : "not valid JSON" };
  const outside = t.replace(blocks[0][0], "").trim();
  if (outside.length > 0 && outside.length > 200) return { ok: false, reason: "too much text outside the JSON block" };
  try {
    return { ok: true, value: JSON.parse(blocks[0][1]) };
  } catch {
    return { ok: false, reason: "fenced block is not valid JSON" };
  }
}

const typeOf = (v: unknown): string => (v === null ? "null" : Array.isArray(v) ? "array" : typeof v);

/** Validate against the in-house JSON-schema subset; returns error paths. */
export function validateSchema(value: unknown, schema: JsonSchema, at = "$"): string[] {
  const errors: string[] = [];
  const t = typeOf(value);
  if (schema.type) {
    const ok =
      schema.type === t ||
      (schema.type === "integer" && t === "number" && Number.isInteger(value)) ||
      (schema.type === "number" && t === "number");
    if (!ok) return [`${at}: expected ${schema.type}, got ${t}`];
  }
  if (schema.enum && !schema.enum.some((e) => JSON.stringify(e) === JSON.stringify(value))) errors.push(`${at}: not in enum`);
  if (t === "string" && schema.pattern && !new RegExp(schema.pattern).test(value as string)) errors.push(`${at}: does not match ${schema.pattern}`);
  if (t === "number") {
    if (schema.minimum !== undefined && (value as number) < schema.minimum) errors.push(`${at}: below minimum`);
    if (schema.maximum !== undefined && (value as number) > schema.maximum) errors.push(`${at}: above maximum`);
  }
  if (t === "array") {
    const a = value as unknown[];
    if (schema.minItems !== undefined && a.length < schema.minItems) errors.push(`${at}: fewer than ${schema.minItems} items`);
    if (schema.maxItems !== undefined && a.length > schema.maxItems) errors.push(`${at}: more than ${schema.maxItems} items`);
    if (schema.items) a.forEach((v, i) => errors.push(...validateSchema(v, schema.items!, `${at}[${i}]`)));
  }
  if (t === "object") {
    const o = value as Record<string, unknown>;
    for (const k of schema.required ?? []) if (!(k in o)) errors.push(`${at}.${k}: required`);
    for (const [k, s] of Object.entries(schema.properties ?? {})) if (k in o) errors.push(...validateSchema(o[k], s, `${at}.${k}`));
    if (schema.additionalProperties === false) {
      for (const k of Object.keys(o)) if (!(k in (schema.properties ?? {}))) errors.push(`${at}.${k}: not allowed`);
    }
  }
  return errors;
}

export function checkJson(answer: string, schema: JsonSchema): CheckOutcome {
  const parsed = extractJson(answer);
  if (!parsed.ok) return outcome(false, parsed.reason);
  const errors = validateSchema(parsed.value, schema);
  return outcome(!errors.length, errors.length ? errors.slice(0, 3).join("; ") : "valid JSON");
}

// ── Extraction ─────────────────────────────────────

function sameValue(got: unknown, want: unknown): boolean {
  if (want === null) return got === null || (typeof got === "string" && /^(null|none|n\/a|)$/i.test(got.trim()));
  if (typeof want === "number") {
    const g = typeof got === "number" ? got : typeof got === "string" ? parseNumber(got.replace(/[^\d.,/\-]/g, "")) : undefined;
    return g !== undefined && Math.abs(g - want) <= Math.max(1e-6, Math.abs(want) * 1e-9);
  }
  if (typeof want === "boolean") return got === want || (typeof got === "string" && got.trim().toLowerCase() === String(want));
  return typeof got === "string" || typeof got === "number" ? normalizeText(String(got)) === normalizeText(String(want)) : false;
}

export function checkExtraction(answer: string, fields: Record<string, unknown>): CheckOutcome {
  const parsed = extractJson(answer);
  if (!parsed.ok || typeOf(parsed.value) !== "object") return outcome(false, parsed.ok ? "not a JSON object" : parsed.reason);
  const o = parsed.value as Record<string, unknown>;
  const keys = Object.keys(fields);
  const wrong = keys.filter((k) => !sameValue(o[k], fields[k]));
  return partial((keys.length - wrong.length) / keys.length, wrong.length ? `wrong fields: ${wrong.join(", ")}` : "all fields correct");
}

// ── Constraints ────────────────────────────────────

export const countWords = (s: string) => (s.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu) ?? []).length;
export const countSentences = (s: string) =>
  s
    .replace(/^\s*([-*•]|\d+[.)])\s+/gm, "")
    .split(/(?<=[.!?])\s+|\n+/)
    .filter((x) => countWords(x) > 0).length;
export const countBullets = (s: string) => (s.match(/^\s*([-*•]|\d+[.)])\s+\S/gm) ?? []).length;

export function checkConstraints(answer: string, c: Extract<EvalCheck, { kind: "constraints" }>): CheckOutcome {
  const text = answer.trim();
  const fold = (s: string) => (c.caseSensitive ? s : s.toLowerCase());
  const results: Array<[boolean, string]> = [];
  const words = countWords(text);
  const sentences = countSentences(text);
  if (c.minWords !== undefined) results.push([words >= c.minWords, `≥${c.minWords} words (${words})`]);
  if (c.maxWords !== undefined) results.push([words <= c.maxWords, `≤${c.maxWords} words (${words})`]);
  if (c.minSentences !== undefined) results.push([sentences >= c.minSentences, `≥${c.minSentences} sentences (${sentences})`]);
  if (c.maxSentences !== undefined) results.push([sentences <= c.maxSentences, `≤${c.maxSentences} sentences (${sentences})`]);
  if (c.bullets !== undefined) {
    const b = countBullets(text);
    results.push([b === c.bullets, `${c.bullets} bullets (${b})`]);
  }
  for (const term of c.required ?? []) results.push([fold(text).includes(fold(term)), `contains "${term}"`]);
  for (const term of c.forbidden ?? []) results.push([!fold(text).includes(fold(term)), `avoids "${term}"`]);
  if (c.endsWith !== undefined) results.push([fold(text).endsWith(fold(c.endsWith.trim())), `ends with "${c.endsWith}"`]);
  if (!results.length) return outcome(true, "no constraints");
  const failed = results.filter(([ok]) => !ok).map(([, why]) => why);
  return partial((results.length - failed.length) / results.length, failed.length ? `failed: ${failed.join("; ")}` : "all constraints met");
}

// ── Code tests ─────────────────────────────────────

/** JavaScript source from an answer: the fenced block defining the function, else the whole answer. */
export function extractCode(answer: string, functionName: string): string {
  const blocks = [...answer.matchAll(/```(?:javascript|js|typescript|ts|jsx)?\s*\n([\s\S]*?)```/gi)].map((m) => m[1]);
  const code = blocks.find((b) => b.includes(functionName)) ?? blocks[0] ?? answer;
  return code.replace(/^\s*export\s+default\s+/gm, "").replace(/^\s*export\s+/gm, "");
}

export function checkCodeTests(answer: string, functionName: string, tests: CodeTest[], runner?: CodeRunner): CheckOutcome {
  if (!runner) return { score: FAIL, pass: false, reason: "needs manual review: no code sandbox configured", needsReview: true };
  const res = runner(extractCode(answer, functionName), functionName, tests);
  if (res.unavailable) return { score: FAIL, pass: false, reason: `needs manual review: ${res.reason}`, needsReview: true };
  if (!res.ok) return outcome(false, res.reason);
  return partial(res.total ? res.passed / res.total : 0, `${res.passed}/${res.total} tests passed${res.reason ? `; ${res.reason}` : ""}`);
}

// ── Dispatcher ─────────────────────────────────────

export function runCheck(check: EvalCheck, answer: string, opts: { codeRunner?: CodeRunner } = {}): CheckOutcome {
  switch (check.kind) {
    case "number":
      return checkNumber(answer, check.answer, check.tolerance);
    case "choice":
      return checkChoice(answer, check.answer);
    case "exact":
      return checkExact(answer, check.answer, check.aliases);
    case "regex":
      return checkRegex(answer, check.must, check.mustNot, check.flags);
    case "json":
      return checkJson(answer, check.schema);
    case "extraction":
      return checkExtraction(answer, check.fields);
    case "constraints":
      return checkConstraints(answer, check);
    case "code_tests":
      return checkCodeTests(answer, check.functionName, check.tests, opts.codeRunner);
  }
}
