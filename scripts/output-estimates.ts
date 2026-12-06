/**
 * Attentra — Regenerate src/lib/routing/output-token-estimates.json.
 *
 * Usage: npm run estimates:output -- [--runs <dir> <dir> ...]
 *
 * Median outputTokens of successful answers per task × difficulty across
 * eval runs (default: every reports/evals/<runId> with at least one
 * successful answer; runs where everything failed carry no output sizes).
 * Output tokens are what providers bill, hidden reasoning included, so
 * this is the right size for cost scoring. Free: reads local files only.
 */

import { existsSync, readdirSync, readFileSync, writeFileSync } from "fs";
import path from "path";

import { buildOutputEstimates } from "../src/lib/routing/output-estimates";

const OUT = "src/lib/routing/output-token-estimates.json";

function runsFromArgs(): string[] {
  const i = process.argv.indexOf("--runs");
  if (i !== -1) return process.argv.slice(i + 1).filter((a) => !a.startsWith("--"));
  const root = path.join("reports", "evals");
  return existsSync(root) ? readdirSync(root).map((d) => path.join(root, d)) : [];
}

function main() {
  const used: string[] = [];
  const rows: Array<{ task: string; difficulty: string; success: boolean; outputTokens?: number }> = [];
  for (const dir of runsFromArgs()) {
    const file = path.join(dir, "results.jsonl");
    if (!existsSync(file)) continue;
    const lines = readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
    // Last line per item × model wins (resumed runs append).
    const last = new Map<string, (typeof rows)[number]>();
    for (const r of lines) last.set(`${r.itemId}|${r.modelId}`, r);
    const ok = [...last.values()].filter((r) => r.success && typeof r.outputTokens === "number");
    if (!ok.length) {
      console.log(`skip ${path.basename(dir)} (no successful answers)`);
      continue;
    }
    used.push(path.basename(dir));
    rows.push(...ok);
  }
  if (!rows.length) throw new Error("No successful eval answers found; nothing to estimate from.");
  const table = buildOutputEstimates(rows, used);
  writeFileSync(OUT, JSON.stringify(table, null, 2) + "\n");
  console.log(`Wrote ${OUT} from ${rows.length} answers in ${used.length} run(s): ${used.join(", ")}`);
  for (const [k, v] of Object.entries(table.cells)) console.log(`  ${k.padEnd(22)} ${String(v.tokens).padStart(5)}  (n=${v.samples})`);
  console.log(`  default                ${table.default}`);
}

main();
