/**
 * Attentra — Regenerate src/lib/routing/output-token-estimates.json.
 *
 * Usage: npm run estimates:output -- [--runs <dir> <dir> ...] [--allow-proxy]
 *
 * Median outputTokens of successful answers per task × difficulty across
 * eval runs (default: every reports/evals/<runId> with at least one
 * successful answer; runs where everything failed carry no output sizes).
 * Own eval runs only: proxy runs (imported public data such as SPROUT) are
 * skipped in the default scan and refused when named with --runs, unless
 * --allow-proxy is passed. Proxy data must never reach the shipped JSON.
 * Output tokens are what providers bill, hidden reasoning included, so
 * this is the right size for cost scoring. Free: reads local files only.
 */

import { existsSync, readdirSync, readFileSync, writeFileSync } from "fs";
import path from "path";

import { classifyEstimateRun } from "../src/lib/evals/estimate-runs";
import { buildOutputEstimates } from "../src/lib/routing/output-estimates";

const OUT = "src/lib/routing/output-token-estimates.json";

const allowProxy = process.argv.includes("--allow-proxy");

function runsFromArgs(): { dirs: string[]; explicit: boolean } {
  const i = process.argv.indexOf("--runs");
  if (i !== -1) {
    const dirs: string[] = [];
    for (const a of process.argv.slice(i + 1)) {
      if (a.startsWith("--")) break;
      dirs.push(a);
    }
    return { dirs, explicit: true };
  }
  const root = path.join("reports", "evals");
  return { dirs: existsSync(root) ? readdirSync(root).map((d) => path.join(root, d)) : [], explicit: false };
}

function main() {
  const used: string[] = [];
  const rows: Array<{ task: string; difficulty: string; success: boolean; outputTokens?: number }> = [];
  const { dirs, explicit } = runsFromArgs();
  if (allowProxy) console.warn("--allow-proxy: proxy runs included. Do not commit the result as the shipped estimates.");
  for (const dir of dirs) {
    const file = path.join(dir, "results.jsonl");
    if (!existsSync(file)) continue;
    const lines = readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
    const verdict = classifyEstimateRun(path.basename(dir), lines, { explicit, allowProxy });
    if (!verdict.use && verdict.reason === "proxy-refused") {
      throw new Error(`Refusing ${path.basename(dir)}: proxy (imported public-data) run. Pass --allow-proxy to include it.`);
    }
    if (!verdict.use) {
      console.log(`skip ${path.basename(dir)} (proxy run; own eval runs only)`);
      continue;
    }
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
