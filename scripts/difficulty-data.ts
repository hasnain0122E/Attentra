/**
 * Attentra — Labelled items and outcome labels for the difficulty scripts.
 *
 * Shared by difficulty-eval.ts, difficulty-fit.ts, simulate-bandit.ts and
 * routing-picks.ts. Reads local files only.
 *
 * Licensing: own eval prompts (prompts.jsonl, checkable.jsonl and
 * confirm-40.jsonl, whose items all come from the first two) may be used
 * for fitting. SPROUT items (data/external/sprout, no license) are for
 * evaluation only: loadSproutItems() marks them `evalOnly`, and the fit
 * script refuses them.
 */

import { existsSync, readdirSync, readFileSync } from "fs";
import path from "path";

import { parseEvalDataset } from "../src/lib/evals";
import { proxyItemId, sourceGuess } from "../src/lib/evals/proxy";
import { hashSeed } from "../src/lib/routing/bandit";
import { analyzeRequest } from "../src/lib/routing/analyzer";
import { difficultyV2 } from "../src/lib/routing/difficulty";
import { difficultyBand, type DifficultyBand } from "../src/lib/routing/quality";

export type ItemSource = "prompts" | "checkable" | "confirm-40" | "sprout";

export interface LabelledItem {
  id: string;
  source: ItemSource;
  prompt: string;
  /** Author label (own sets) or source guess (SPROUT); undefined if none. */
  task?: string;
  band?: DifficultyBand;
  evalOnly: boolean;
}

export const BANDS: DifficultyBand[] = ["easy", "medium", "hard"];

/** Fit/held-out split for own items: 70% train, by item id hash. */
export const HELD_OUT_SHARE = 0.3;
export const isHeldOut = (id: string) => hashSeed(`difficulty:${id}`) / 2 ** 32 < HELD_OUT_SHARE;

function readDataset(file: string, source: ItemSource): LabelledItem[] {
  if (!existsSync(file)) return [];
  const { items } = parseEvalDataset(readFileSync(file, "utf8"));
  return items.map((i) => ({ id: i.id, source, prompt: i.prompt, task: i.task, band: i.difficulty, evalOnly: false }));
}

/** Own eval items, unique by id (prompts, then checkable). */
export function loadOwnItems(): LabelledItem[] {
  const all = [
    ...readDataset("evals/routing/prompts.jsonl", "prompts"),
    ...readDataset("evals/routing/checkable.jsonl", "checkable"),
  ];
  return [...new Map(all.map((i) => [i.id, i])).values()];
}

/** Ids in confirm-40 (a subset of prompts + checkable). */
export function confirmIds(): Set<string> {
  return new Set(readDataset("evals/routing/confirm-40.jsonl", "confirm-40").map((i) => i.id));
}

/** Cached SPROUT rows (proxy:import). Evaluation only. */
export function loadSproutItems(cacheDir = path.join("data", "external", "sprout")): LabelledItem[] {
  if (!existsSync(cacheDir)) return [];
  const out = new Map<string, LabelledItem>();
  for (const split of readdirSync(cacheDir)) {
    const dir = path.join(cacheDir, split);
    for (const f of readdirSync(dir).filter((n) => n.endsWith(".json") && !n.endsWith(".meta.json"))) {
      // Data only: parsed as JSON, never executed.
      const rows = JSON.parse(readFileSync(path.join(dir, f), "utf8")) as Array<{
        key: string;
        dataset: string;
        level?: string;
        prompt: string;
      }>;
      for (const r of rows) {
        const id = proxyItemId("sprout", { split, key: r.key });
        const g = sourceGuess(r.dataset, r.level);
        out.set(id, { id, source: "sprout", prompt: r.prompt, task: g.task, band: g.band, evalOnly: true });
      }
    }
  }
  return [...out.values()];
}

// ── Outcome-based labels ───────────────────────────

export interface ResultLine {
  itemId: string;
  modelId: string;
  tier?: string;
  success: boolean;
  score?: number;
  source?: string;
}

export function readResults(files: string[]): ResultLine[] {
  return files
    .filter((f) => existsSync(f))
    .flatMap((f) =>
      readFileSync(f, "utf8")
        .split("\n")
        .filter(Boolean)
        .map((l) => JSON.parse(l) as ResultLine),
    );
}

/** modelId → tier from the catalog snapshot (own runs carry no tier). */
export function tierMap(): Map<string, string> {
  const file = "evals/proxy/model-map.json";
  if (!existsSync(file)) return new Map();
  const map = JSON.parse(readFileSync(file, "utf8")) as { catalogSnapshot: { models: Array<{ modelId: string; tier: string }> } };
  return new Map(map.catalogSnapshot.models.map((m) => [m.modelId, m.tier]));
}

/**
 * Empirical band per item: "hard" if LIGHT models pass < 50% and some
 * HEAVY model passes; "easy" if LIGHT passes ≥ 80%; else "medium".
 * Items without a graded LIGHT and HEAVY answer get no label.
 * Pass = produced answer with score ≥ 4; a failed call counts as a miss.
 */
export function outcomeLabels(lines: ResultLine[], tiers = tierMap()): Map<string, DifficultyBand> {
  const by = new Map<string, { light: number[]; heavyPass: boolean; heavy: number }>();
  for (const r of lines) {
    if (r.success && r.score === undefined) continue; // ungraded
    const tier = (r.tier ?? tiers.get(r.modelId) ?? "").toUpperCase();
    const pass = r.success && (r.score ?? 0) >= 4 ? 1 : 0;
    const e = by.get(r.itemId) ?? { light: [], heavyPass: false, heavy: 0 };
    if (tier === "LIGHT") e.light.push(pass);
    if (tier === "HEAVY") {
      e.heavy++;
      if (pass) e.heavyPass = true;
    }
    by.set(r.itemId, e);
  }
  const out = new Map<string, DifficultyBand>();
  for (const [id, e] of by) {
    if (!e.light.length || !e.heavy) continue;
    const rate = e.light.reduce((a, b) => a + b, 0) / e.light.length;
    out.set(id, rate < 0.5 && e.heavyPass ? "hard" : rate >= 0.8 ? "easy" : "medium");
  }
  return out;
}

export const OWN_RUNS = () =>
  existsSync("reports/evals")
    ? readdirSync("reports/evals")
        .filter((d) => !d.startsWith("proxy-"))
        .map((d) => path.join("reports", "evals", d, "results.jsonl"))
        .filter((f) => existsSync(f))
    : [];

export const PROXY_RUNS = () =>
  existsSync("reports/evals")
    ? readdirSync("reports/evals")
        .filter((d) => d.startsWith("proxy-sprout-") && !d.startsWith("proxy-sprout-checked"))
        .map((d) => path.join("reports", "evals", d, "results.jsonl"))
        .filter((f) => existsSync(f))
    : [];

/** Re-band result lines from prompt text (legacy analyzer or difficulty-v2). */
export function reband<T extends { itemId: string; difficulty: DifficultyBand }>(lines: T[], mode: string): { lines: T[]; found: number; items: number } {
  if (mode === "file") return { lines, found: 0, items: 0 };
  const prompts = new Map([...loadOwnItems(), ...loadSproutItems()].map((i) => [i.id, i.prompt]));
  const cache = new Map<string, DifficultyBand>();
  const band = (id: string, fallback: DifficultyBand) => {
    const p = prompts.get(id);
    if (p === undefined) return fallback;
    if (!cache.has(id)) {
      cache.set(
        id,
        mode === "v2" ? difficultyV2(p).band : difficultyBand(analyzeRequest([{ role: "user", content: p }])),
      );
    }
    return cache.get(id)!;
  };
  const out = lines.map((l) => ({ ...l, difficulty: band(l.itemId, l.difficulty) }));
  return { lines: out, found: cache.size, items: new Set(lines.map((l) => l.itemId)).size };
}

// ── Metrics ────────────────────────────────────────

export interface BandMetrics {
  n: number;
  accuracy: number;
  hardRecall: number | null;
  /** Share of true-easy items predicted hard. */
  falseHard: number | null;
  /** Share of true-easy items predicted medium or hard. */
  easyUpgraded: number | null;
  confusion: Record<string, Record<string, number>>;
}

export function bandMetrics(rows: Array<{ truth: string; pred: string }>, labels: string[] = BANDS): BandMetrics {
  const confusion: Record<string, Record<string, number>> = {};
  for (const t of labels) confusion[t] = Object.fromEntries(labels.map((p) => [p, 0]));
  for (const r of rows) {
    confusion[r.truth] ??= {};
    confusion[r.truth][r.pred] = (confusion[r.truth][r.pred] ?? 0) + 1;
  }
  const n = rows.length;
  const correct = rows.filter((r) => r.truth === r.pred).length;
  const hard = rows.filter((r) => r.truth === "hard");
  const easy = rows.filter((r) => r.truth === "easy");
  return {
    n,
    accuracy: n ? correct / n : 0,
    hardRecall: hard.length ? hard.filter((r) => r.pred === "hard").length / hard.length : null,
    falseHard: easy.length ? easy.filter((r) => r.pred === "hard").length / easy.length : null,
    easyUpgraded: easy.length ? easy.filter((r) => r.pred !== "easy").length / easy.length : null,
    confusion,
  };
}

const pct = (x: number | null) => (x === null ? "n/a" : `${(x * 100).toFixed(1)}%`);

export function printConfusion(title: string, m: BandMetrics, labels: string[] = BANDS) {
  const cols = labels.filter((l) => Object.values(m.confusion).some((row) => row[l]) || BANDS.includes(l as DifficultyBand));
  console.log(`\n${title}  (n=${m.n})`);
  console.log(`| truth \\ predicted | ${cols.join(" | ")} |`);
  console.log(`|---|${cols.map(() => "---").join("|")}|`);
  for (const t of Object.keys(m.confusion)) {
    if (!Object.values(m.confusion[t]).some((v) => v)) continue;
    console.log(`| ${t} | ${cols.map((c) => m.confusion[t][c] ?? 0).join(" | ")} |`);
  }
}

export function metricLine(m: BandMetrics): string {
  return `accuracy ${pct(m.accuracy)} · hard recall ${pct(m.hardRecall)} · false-hard ${pct(m.falseHard)} · easy upgraded ${pct(m.easyUpgraded)}`;
}

export { pct };
