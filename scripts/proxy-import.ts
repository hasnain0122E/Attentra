/**
 * Attentra — Import public routing data as proxy eval runs (step 10)
 *
 * Free: downloads only the stratified sample it needs from the Hugging Face
 * datasets-server JSON API (no new dependency), caches it under
 * data/external/<source>/ (git-ignored), and writes results.jsonl files in
 * the EvalResult schema that bandit:simulate and the ML trainer read
 * unchanged. Calls no model provider and no database.
 *
 * Usage:
 *   npm run proxy:import -- --source sprout [--per-cell 60] [--seed 1] [--dry-run]
 *
 * Output:
 *   reports/evals/proxy-sprout-<date>/results.jsonl + summary.md
 *     (dataset judge scores, source "proxy:sprout")
 *   reports/evals/proxy-sprout-checked-<date>/results.jsonl + summary.md
 *     (the same answers graded by Attentra's number/choice checkers on the
 *     items with a clean golden answer, source "proxy:sprout-checked"),
 *     plus the checker-vs-judge agreement.
 *
 * Downloaded rows are data only: nothing from them is executed.
 * HF_TOKEN is sent only if it is set (public data needs none).
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import path from "path";

import { runCheck } from "../src/lib/evals/checkers";
import {
  goldenCheck,
  proxyItemId,
  resolveMappings,
  rowToResults,
  seededShuffle,
  sourceGuess,
  stratify,
  type ModelMapFile,
  type ProxyResult,
  type ProxyRow,
} from "../src/lib/evals/proxy";
import { PASS_SCORE } from "../src/lib/evals/types";
import { analyzeRequest } from "../src/lib/routing/analyzer";
import { hashSeed } from "../src/lib/routing/bandit";
import { difficultyBand } from "../src/lib/routing/quality";
import type { RoutingTaskType } from "../src/lib/routing/types";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i !== -1 ? process.argv[i + 1] : undefined;
}
const flag = (name: string) => process.argv.includes(`--${name}`);

// ── Sources ────────────────────────────────────────

interface Group {
  name: string;
  where: string;
  /** Rows to sample across all splits. */
  pool: number;
}

interface SourceConfig {
  repo: string;
  splits: Array<{ split: string; share: number }>;
  groups: Group[];
}

const RAG = ["finqa", "tatqa", "cuad", "covidqa", "pubmedqa", "techqa", "emanual", "delucionqa", "hotpotqa", "msmarco", "hagrid", "expertqa"];

const SOURCES: Record<string, SourceConfig> = {
  // SPROUT-o3mini carries every SPROUT column plus openai-o3-mini, so one
  // download covers both datasets (see evals/proxy/SOURCES.md).
  sprout: {
    repo: "CARROT-LLM-Routing/SPROUT-o3mini",
    splits: [
      { split: "train", share: 0.7 },
      { split: "validation", share: 0.15 },
      { split: "test", share: 0.15 },
    ],
    groups: [
      ...[1, 2, 3, 4, 5].map((l) => ({ name: `math-l${l}`, where: `"dataset" LIKE 'lighteval/MATH%' AND "dataset_level" = 'Level ${l}'`, pool: 60 })),
      { name: "gpqa", where: `"dataset" LIKE 'Idavidrein/gpqa%'`, pool: 80 },
      { name: "musr", where: `"dataset" LIKE 'TAUR-Lab/MuSR%'`, pool: 120 },
      { name: "mmlu-pro", where: `"dataset" = 'TIGER-Lab/MMLU-Pro'`, pool: 200 },
      ...RAG.map((r) => ({ name: `rag-${r}`, where: `"dataset" = 'rungalileo/ragbench/${r}'`, pool: 25 })),
      { name: "openhermes", where: `"dataset" LIKE 'openhermes%'`, pool: 600 },
    ],
  },
};

const SKIPPED: Record<string, string> = {
  routerbench: "withmartian/routerbench ships only Python pickle files (unsafe to load); no trusted non-pickle copy found.",
  routellm: "routellm/gpt4_dataset has one weak model's answers per prompt (no strong-model answer on the same item), so it gives no tier spread; skipped.",
};

// ── Download (cached) ──────────────────────────────

const API = "https://datasets-server.huggingface.co/filter";
const CHUNK = 10;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function fetchJson(params: Record<string, string>): Promise<any> {
  const url = `${API}?${new URLSearchParams(params)}`;
  const headers: Record<string, string> = { "User-Agent": "attentra-proxy-import" };
  if (process.env.HF_TOKEN) headers.Authorization = `Bearer ${process.env.HF_TOKEN}`;
  for (let attempt = 1; attempt <= 12; attempt++) {
    try {
      const res = await fetch(url, { headers });
      const body = await res.json().catch(() => ({}));
      if (res.ok && body.rows) return body;
      const err = String(body.error ?? res.status);
      if (res.status === 429 || /loading|try again|timeout|5\d\d/i.test(err) || res.status >= 500) {
        await sleep(Math.min(60_000, 5_000 * attempt));
        continue;
      }
      throw new Error(`datasets-server: ${err}`);
    } catch (e) {
      if (attempt === 12) throw e;
      await sleep(Math.min(60_000, 5_000 * attempt));
    }
  }
  throw new Error("datasets-server: retries exhausted");
}

type Trim = Omit<ProxyRow, "split">;

function trimRow(row: Record<string, any>, models: string[]): Trim {
  const answers: Trim["answers"] = {};
  for (const m of models) {
    if (!(m in row)) continue;
    const a = row[m];
    answers[m] = a
      ? {
          response: typeof a.response === "string" ? a.response : null,
          num_input_tokens: a.num_input_tokens ?? null,
          num_output_tokens: a.num_output_tokens ?? null,
          score: a.score ?? null,
          ...(typeof a.judge_response === "string" ? { judge: a.judge_response.slice(0, 300) } : {}),
        }
      : null;
  }
  return {
    key: String(row.key),
    dataset: String(row.dataset ?? ""),
    level: String(row.dataset_level ?? ""),
    prompt: String(row.prompt ?? ""),
    goldenAnswer: typeof row.golden_answer === "string" ? row.golden_answer : undefined,
    answers,
  };
}

async function sampleGroup(
  cfg: SourceConfig,
  cacheDir: string,
  group: Group,
  split: string,
  want: number,
  seed: number,
  models: string[],
  dryRun: boolean,
): Promise<{ rows: ProxyRow[]; fetched: number; cached: number; total: number }> {
  const metaFile = path.join(cacheDir, split, `${group.name}.meta.json`);
  let total: number;
  if (existsSync(metaFile)) total = JSON.parse(readFileSync(metaFile, "utf8")).total;
  else if (dryRun) return { rows: [], fetched: 0, cached: 0, total: -1 };
  else {
    const body = await fetchJson({ dataset: cfg.repo, config: "default", split, where: group.where, offset: "0", length: "1" });
    total = Number(body.num_rows_total ?? 0);
    mkdirSync(path.dirname(metaFile), { recursive: true });
    writeFileSync(metaFile, JSON.stringify({ total, where: group.where, repo: cfg.repo }));
  }
  const chunks = Math.ceil(total / CHUNK);
  const pickN = Math.min(chunks, Math.ceil(want / CHUNK));
  const order = seededShuffle(
    Array.from({ length: chunks }, (_, i) => i),
    hashSeed(`${seed}:${split}:${group.name}`),
  ).slice(0, pickN);
  const rows: ProxyRow[] = [];
  let fetched = 0;
  let cached = 0;
  for (const c of order.sort((a, b) => a - b)) {
    const offset = c * CHUNK;
    const file = path.join(cacheDir, split, `${group.name}-${offset}-${CHUNK}.json`);
    let trimmed: Trim[];
    if (existsSync(file)) {
      trimmed = JSON.parse(readFileSync(file, "utf8"));
      cached++;
    } else if (dryRun) {
      continue;
    } else {
      const body = await fetchJson({ dataset: cfg.repo, config: "default", split, where: group.where, offset: String(offset), length: String(CHUNK) });
      trimmed = (body.rows as Array<{ row: Record<string, any> }>).map((r) => trimRow(r.row, models));
      writeFileSync(file, JSON.stringify(trimmed));
      fetched++;
    }
    rows.push(...trimmed.map((t) => ({ ...t, split })));
  }
  return { rows: rows.slice(0, want), fetched, cached, total };
}

// ── Reports ────────────────────────────────────────

const pct = (n: number, d: number) => (d ? `${((n / d) * 100).toFixed(1)}%` : "n/a");
const passes = (r: ProxyResult) => r.success && r.score !== undefined && r.score >= PASS_SCORE;
const TASKS: RoutingTaskType[] = ["GENERAL", "CODING", "REASONING", "WRITING", "SUMMARIZATION", "TRANSLATION", "ANALYSIS", "EXTRACTION"];
const BANDS = ["easy", "medium", "hard"] as const;

function tierSpread(results: ProxyResult[], filter: (r: ProxyResult) => boolean = () => true) {
  const out: Record<string, { pass: number; n: number }> = {};
  for (const r of results.filter(filter)) {
    if (r.success && r.score === undefined) continue;
    const e = (out[r.tier] ??= { pass: 0, n: 0 });
    e.n++;
    if (passes(r)) e.pass++;
  }
  return out;
}

/** Items where every LIGHT answer fails and at least one HEAVY answer passes. */
function lightFailsHeavyPasses(results: ProxyResult[]): number {
  const byItem = new Map<string, ProxyResult[]>();
  for (const r of results) byItem.set(r.itemId, [...(byItem.get(r.itemId) ?? []), r]);
  let n = 0;
  for (const rs of byItem.values()) {
    const light = rs.filter((r) => r.tier === "LIGHT");
    const heavy = rs.filter((r) => r.tier === "HEAVY");
    if (light.length && heavy.length && light.every((r) => !passes(r)) && heavy.some(passes)) n++;
  }
  return n;
}

function renderSummary(title: string, results: ProxyResult[], extra: string[]): string {
  const items = new Map<string, ProxyResult>();
  for (const r of results) if (!items.has(r.itemId)) items.set(r.itemId, r);
  const models = [...new Set(results.map((r) => `${r.modelIdentifier}|${r.tier}|${r.proxyModel}|${r.mappingKind}`))];
  const lines = [`# ${title}`, "", `Items: ${items.size} · result lines: ${results.length} · source: ${results[0]?.source ?? "n/a"}`, ""];
  lines.push("## Items per task × band (analyzer)", "", "| Task | easy | medium | hard |", "|---|---|---|---|");
  for (const t of TASKS) {
    const c = (b: string) => [...items.values()].filter((i) => i.task === t && i.difficulty === b).length;
    lines.push(`| ${t} | ${c("easy")} | ${c("medium")} | ${c("hard")} |`);
  }
  lines.push("", "## Pass rate per model (score ≥ 4)", "", "| Attentra model | Tier | Proxy model | Mapping | Answers | Empty | Pass rate | Pass rate (hard) | Mean cost |", "|---|---|---|---|---|---|---|---|---|");
  for (const m of models) {
    const [id, tier, proxy, kind] = m.split("|");
    const rs = results.filter((r) => r.modelIdentifier === id);
    const graded = rs.filter((r) => !(r.success && r.score === undefined));
    const hard = graded.filter((r) => r.difficulty === "hard");
    const cost = rs.reduce((a, r) => a + (r.costUsd ?? 0), 0) / Math.max(1, rs.length);
    lines.push(
      `| ${id} | ${tier} | ${proxy} | ${kind} | ${rs.length} | ${rs.filter((r) => !r.success).length} | ${pct(graded.filter(passes).length, graded.length)} | ${pct(hard.filter(passes).length, hard.length)} | $${cost.toFixed(6)} |`,
    );
  }
  const all = tierSpread(results);
  const hard = tierSpread(results, (r) => r.difficulty === "hard");
  lines.push("", "## Tier spread", "", "| Tier | Pass rate | Pass rate (hard cells) |", "|---|---|---|");
  for (const t of ["LIGHT", "MID", "HEAVY"]) lines.push(`| ${t} | ${pct(all[t]?.pass ?? 0, all[t]?.n ?? 0)} | ${pct(hard[t]?.pass ?? 0, hard[t]?.n ?? 0)} |`);
  lines.push("", `Items where every LIGHT model fails and a HEAVY model passes: ${lightFailsHeavyPasses(results)}`);
  lines.push("", "## Counts per task × band × model", "", "| Task | Band | " + models.map((m) => m.split("|")[0]).join(" | ") + " |", "|---|---|" + models.map(() => "---|").join(""));
  for (const t of TASKS)
    for (const b of BANDS) {
      const rs = results.filter((r) => r.task === t && r.difficulty === b);
      if (!rs.length) continue;
      lines.push(`| ${t} | ${b} | ` + models.map((m) => {
        const x = rs.filter((r) => r.modelIdentifier === m.split("|")[0]);
        return `${x.filter(passes).length}/${x.length}`;
      }).join(" | ") + " |");
    }
  lines.push("", ...extra, "");
  return lines.join("\n");
}

// ── Main ───────────────────────────────────────────

async function main() {
  const source = arg("source") ?? "sprout";
  if (SKIPPED[source]) {
    console.log(`Source ${source} is skipped: ${SKIPPED[source]}`);
    return;
  }
  const cfg = SOURCES[source];
  if (!cfg) throw new Error(`Unknown source ${source}; known: ${Object.keys(SOURCES).join(", ")}`);
  const perCell = Number(arg("per-cell") ?? 60);
  const seed = Number(arg("seed") ?? 1);
  const dryRun = flag("dry-run");

  const map = JSON.parse(readFileSync("evals/proxy/model-map.json", "utf8")) as ModelMapFile;
  const mappings = resolveMappings(map, source);
  const models = mappings.map((m) => m.proxyModel);
  const cacheDir = path.join("data", "external", source);

  // 1. Sample (download or cache).
  const rows: ProxyRow[] = [];
  let fetched = 0;
  let cached = 0;
  for (const g of cfg.groups) {
    for (const s of cfg.splits) {
      const want = Math.max(1, Math.round(g.pool * s.share));
      const res = await sampleGroup(cfg, cacheDir, g, s.split, want, seed, models, dryRun);
      rows.push(...res.rows);
      fetched += res.fetched;
      cached += res.cached;
    }
    process.stdout.write(`  ${g.name}: ${rows.length} rows so far\n`);
  }
  const unique = [...new Map(rows.map((r) => [`${r.split}:${r.key}`, r])).values()];
  console.log(`Rows: ${unique.length} (${fetched} pages downloaded, ${cached} from cache${dryRun ? "; --dry-run downloads nothing" : ""})`);
  if (!unique.length) {
    console.log("Nothing cached yet. Run without --dry-run to download the sample.");
    return;
  }

  // 2. Bucket with Attentra's own analyzer (offline keyword analyzer + complexity scorer).
  const bucketed = unique.map((row) => {
    const a = analyzeRequest([{ role: "user", content: row.prompt }]);
    return { row, task: a.taskType, band: difficultyBand(a), guess: sourceGuess(row.dataset, row.level) };
  });
  const kept = stratify(bucketed, perCell, seed);

  // Agreement analyzer vs source guess (over the kept items).
  const withTask = kept.filter((k) => k.guess.task);
  const withBand = kept.filter((k) => k.guess.band);
  const taskAgree = withTask.filter((k) => k.guess.task === k.task).length;
  const bandAgree = withBand.filter((k) => k.guess.band === k.band).length;
  const confusion: Record<string, number> = {};
  for (const k of withTask) confusion[`${k.guess.task}→${k.task}`] = (confusion[`${k.guess.task}→${k.task}`] ?? 0) + 1;

  const results = kept.flatMap((k) => rowToResults(k.row, source, { task: k.task, band: k.band }, mappings));
  const empty = TASKS.flatMap((t) => BANDS.filter((b) => !kept.some((k) => k.task === t && k.band === b)).map((b) => `${t}/${b}`));
  const bySplit: Record<string, number> = {};
  for (const k of kept) bySplit[k.row.split] = (bySplit[k.row.split] ?? 0) + 1;
  const byDataset: Record<string, number> = {};
  for (const k of kept) {
    const d = k.row.dataset.replace(/^rungalileo\/ragbench\//, "ragbench/").replace(/^lighteval\/MATH.*/, "MATH");
    byDataset[d] = (byDataset[d] ?? 0) + 1;
  }

  // 3. Code-graded validation (B3): number/choice checkers on the same answers.
  const checkedResults: ProxyResult[] = [];
  const agreement = { both: 0, neither: 0, checkerOnly: 0, judgeOnly: 0 };
  const patterns: Record<string, number> = {};
  for (const k of kept) {
    const check = goldenCheck({ dataset: k.row.dataset, prompt: k.row.prompt, goldenAnswer: k.row.goldenAnswer });
    if (!check) continue;
    for (const r of rowToResults(k.row, `${source}-checked`, { task: k.task, band: k.band }, mappings)) {
      const out: ProxyResult = { ...r, itemId: proxyItemId(source, k.row) };
      delete out.score;
      if (r.success) {
        const answer = k.row.answers[r.proxyModel]?.response ?? "";
        const c = runCheck(check, answer);
        out.score = c.score;
        out.judgeReason = `check:${check.kind}: ${c.reason}`;
        out.checkKind = check.kind;
        if (r.proxyScore !== undefined) {
          const judgePass = r.proxyScore >= 0.75;
          if (c.pass && judgePass) agreement.both++;
          else if (!c.pass && !judgePass) agreement.neither++;
          else {
            const ds = /mmlu-pro/i.test(k.row.dataset) ? "MMLU-Pro" : /gpqa/i.test(k.row.dataset) ? "GPQA" : "MATH";
            const why = c.pass ? "checker pass, judge fail" : /no (numeric answer|choice letter) found/.test(c.reason) ? "checker found no final answer, judge pass" : "checker wrong value, judge pass";
            if (c.pass) agreement.checkerOnly++;
            else agreement.judgeOnly++;
            const key = `${ds}: ${why}`;
            patterns[key] = (patterns[key] ?? 0) + 1;
          }
        }
      }
      checkedResults.push(out);
    }
  }
  const compared = agreement.both + agreement.neither + agreement.checkerOnly + agreement.judgeOnly;

  const date = new Date().toISOString().slice(0, 10);
  const extra = [
    "## Sample",
    "",
    `Per-cell cap: ${perCell} · seed: ${seed} · downloaded rows: ${unique.length} · kept items: ${kept.length}`,
    `Items by split: ${JSON.stringify(bySplit)} (the split is part of every item id)`,
    `Items by source dataset: ${JSON.stringify(byDataset)}`,
    `Empty task × band cells: ${empty.length ? empty.join(", ") : "none"}`,
    "",
    "## Analyzer vs source-based guess",
    "",
    `Task agreement: ${taskAgree}/${withTask.length} (${pct(taskAgree, withTask.length)}) · band agreement: ${bandAgree}/${withBand.length} (${pct(bandAgree, withBand.length)})`,
    `Task confusion (source→analyzer): ${JSON.stringify(Object.fromEntries(Object.entries(confusion).sort((a, b) => b[1] - a[1])))}`,
    "",
    "Costs are recomputed from the dataset's token counts at the mapped Attentra model's prices (evals/proxy/model-map.json).",
  ];
  const agreeLines = [
    "## Checker vs dataset judge (pass = judge score ≥ 0.75)",
    "",
    `Compared answers: ${compared} · agreement: ${pct(agreement.both + agreement.neither, compared)} · both pass ${agreement.both} · both fail ${agreement.neither} · checker-only pass ${agreement.checkerOnly} · judge-only pass ${agreement.judgeOnly}`,
    `Disagreement patterns: ${JSON.stringify(Object.fromEntries(Object.entries(patterns).sort((a, b) => b[1] - a[1])))}`,
  ];

  console.log(`Kept ${kept.length} items → ${results.length} result lines; code-checked: ${new Set(checkedResults.map((r) => r.itemId)).size} items`);
  console.log(agreeLines.join("\n"));
  if (dryRun) {
    console.log("--dry-run: nothing written.");
    return;
  }

  const outDir = path.join("reports", "evals", `proxy-${source}-${date}`);
  mkdirSync(outDir, { recursive: true });
  writeFileSync(path.join(outDir, "results.jsonl"), results.map((r) => JSON.stringify(r)).join("\n") + "\n");
  const summary = renderSummary(`Proxy eval run: ${source} (${cfg.repo})`, results, [...extra, "", ...agreeLines]);
  writeFileSync(path.join(outDir, "summary.md"), summary);

  const checkedDir = path.join("reports", "evals", `proxy-${source}-checked-${date}`);
  mkdirSync(checkedDir, { recursive: true });
  writeFileSync(path.join(checkedDir, "results.jsonl"), checkedResults.map((r) => JSON.stringify(r)).join("\n") + "\n");
  writeFileSync(
    path.join(checkedDir, "summary.md"),
    renderSummary(`Code-checked proxy run: ${source} (number/choice checkers on clean golden answers)`, checkedResults, agreeLines),
  );
  console.log(`\n${summary}\nWrote ${outDir} and ${checkedDir}`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
