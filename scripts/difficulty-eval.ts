/**
 * Attentra — Difficulty and task-type accuracy of the request analyzer.
 *
 * Usage: npm run difficulty:eval [-- --source prompts|checkable|confirm-40|sprout] [--quiet]
 *
 * Free: local files only, no provider calls, no database.
 *
 * Per source, compares with the author labels (own eval sets) or the
 * dataset-based guess (SPROUT, evaluation only):
 *   1. today's analyzer band (complexity.ts difficulty score → quality.ts band)
 *   2. difficulty-v2 (difficulty.ts); for own sets, held-out items only
 *      (the rest trained the weights); SPROUT was never used for fitting
 *   3. task type from the keyword analyzer
 * Then the outcome-based labels (Part B): hard = LIGHT passes < 50% and a
 * HEAVY model passes; easy = LIGHT passes ≥ 80%; else medium, from own
 * eval runs and the SPROUT proxy run, against author / source labels.
 *
 * The embedding classifier's difficulty is reported only when a trained
 * classifier artifact is available locally; it is stored in the database
 * (RoutingArtifact), so nothing is embedded or fetched here.
 */


import { analyzeRequest } from "../src/lib/routing/analyzer";
import { difficultyV2, DIFFICULTY_WEIGHTS } from "../src/lib/routing/difficulty";
import { difficultyBand } from "../src/lib/routing/quality";
import {
  bandMetrics,
  confirmIds,
  isHeldOut,
  loadOwnItems,
  loadSproutItems,
  metricLine,
  outcomeLabels,
  OWN_RUNS,
  pct,
  printConfusion,
  PROXY_RUNS,
  readResults,
  type LabelledItem,
} from "./difficulty-data";

const TASKS = ["GENERAL", "CODING", "REASONING", "WRITING", "SUMMARIZATION", "TRANSLATION", "ANALYSIS", "EXTRACTION"];

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i !== -1 ? process.argv[i + 1] : undefined;
}

function legacy(item: LabelledItem) {
  const a = analyzeRequest([{ role: "user", content: item.prompt }]);
  return { band: difficultyBand(a), task: a.taskType as string };
}

function report(name: string, items: LabelledItem[], quiet: boolean) {
  const withBand = items.filter((i) => i.band);
  const withTask = items.filter((i) => i.task);
  console.log(`\n══ ${name}: ${items.length} items (${withBand.length} with a band label, ${withTask.length} with a task label)`);

  const legacyRows = withBand.map((i) => ({ truth: i.band!, pred: legacy(i).band }));
  const lm = bandMetrics(legacyRows);
  console.log(`Today's analyzer band:  ${metricLine(lm)}`);
  if (!quiet) printConfusion("Band confusion (today)", lm);

  const scope = items[0]?.evalOnly ? withBand : withBand.filter((i) => isHeldOut(i.id));
  const v2m = bandMetrics(scope.map((i) => ({ truth: i.band!, pred: difficultyV2(i.prompt).band })));
  const v2Today = bandMetrics(scope.map((i) => ({ truth: i.band!, pred: legacy(i).band })));
  const label = items[0]?.evalOnly ? "all items, evaluation only" : "held-out items";
  console.log(`difficulty-v2 (${label}, weights ${DIFFICULTY_WEIGHTS.version}): ${metricLine(v2m)}`);
  console.log(`  today's analyzer on the same items:            ${metricLine(v2Today)}`);
  if (!quiet) printConfusion(`Band confusion (difficulty-v2, ${label})`, v2m);

  const tm = bandMetrics(
    withTask.map((i) => ({ truth: i.task!, pred: legacy(i).task })),
    TASKS,
  );
  console.log(`Task type (keyword analyzer): accuracy ${pct(tm.accuracy)}`);
  if (!quiet) printConfusion("Task confusion", tm, TASKS);

  const counts = (pred: (i: LabelledItem) => string) =>
    ["easy", "medium", "hard"].map((b) => `${b} ${items.filter((i) => pred(i) === b).length}`).join(" / ");
  console.log(`Band distribution: today ${counts((i) => legacy(i).band)} → v2 ${counts((i) => difficultyV2(i.prompt).band)}`);
}

function outcomeSection(own: LabelledItem[], sprout: LabelledItem[]) {
  console.log("\n══ Outcome-based labels (hard = LIGHT < 50% and a HEAVY pass; easy = LIGHT ≥ 80%)");
  const sets: Array<[string, string[], LabelledItem[]]> = [
    ["own eval runs", OWN_RUNS(), own],
    ["SPROUT proxy run (evaluation only)", PROXY_RUNS(), sprout],
  ];
  for (const [name, files, items] of sets) {
    const labels = outcomeLabels(readResults(files));
    const byId = new Map(items.map((i) => [i.id, i]));
    const rows = [...labels]
      .filter(([id]) => byId.get(id)?.band)
      .map(([id, band]) => ({ truth: byId.get(id)!.band!, pred: band }));
    const dist = ["easy", "medium", "hard"].map((b) => `${b} ${[...labels.values()].filter((v) => v === b).length}`).join(" / ");
    console.log(`\n${name}: ${files.length} file(s), ${labels.size} items labelled (${dist})`);
    if (!rows.length) continue;
    const m = bandMetrics(rows);
    console.log(`Agreement with ${name.startsWith("own") ? "author labels" : "source guess"}: ${pct(m.accuracy)} on ${m.n} items`);
    printConfusion("author/source label (rows) vs outcome label (columns)", m);

    const today = bandMetrics(
      [...labels].filter(([id]) => byId.has(id)).map(([id, band]) => ({ truth: band, pred: legacy(byId.get(id)!).band })),
    );
    const v2 = bandMetrics(
      [...labels].filter(([id]) => byId.has(id)).map(([id, band]) => ({ truth: band, pred: difficultyV2(byId.get(id)!.prompt).band })),
    );
    console.log(`Against outcome labels: today ${metricLine(today)}`);
    console.log(`                        v2    ${metricLine(v2)}`);
  }
}

function main() {
  const only = arg("source");
  const quiet = process.argv.includes("--quiet");
  const own = loadOwnItems();
  const confirm = confirmIds();
  const sprout = loadSproutItems();

  const sources: Array<[string, LabelledItem[]]> = [
    ["prompts", own.filter((i) => i.source === "prompts")],
    ["checkable", own.filter((i) => i.source === "checkable")],
    ["confirm-40", own.filter((i) => confirm.has(i.id))],
    ["sprout (evaluation only; never used for fitting)", sprout],
  ];
  for (const [name, items] of sources) {
    if (only && !name.startsWith(only)) continue;
    if (!items.length) {
      console.log(`\n══ ${name}: no items found locally${name.startsWith("sprout") ? " (run npm run proxy:import first)" : ""}`);
      continue;
    }
    report(name, items, quiet);
  }

  console.log(
    "\nEmbedding classifier difficulty: not measured. The trained classifier is stored in the database " +
      `(RoutingArtifact "task-classifier") and no local copy exists; ` +
      "measuring it would need the database and the embeddings API (paid), so it was skipped.",
  );

  if (!only) outcomeSection(own, sprout);
}

main();
