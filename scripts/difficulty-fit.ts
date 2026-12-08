/**
 * Attentra — Regenerate src/lib/routing/difficulty-weights.json.
 *
 * Usage: npm run difficulty:fit [-- --max-false-hard 0.05] [--dry-run]
 *
 * Free: local files only. Fits difficulty-v2 (difficulty.ts) on licensed
 * data only: own eval prompts (prompts.jsonl, checkable.jsonl; confirm-40
 * items are a subset), which include the MIT-licensed MATH / MMLU-Pro
 * seeded items. SPROUT (no license) is never read here.
 *
 * Target: the author difficulty labels (easy 0, medium 0.5, hard 1). The
 * outcome-based labels (difficulty-eval.ts) cover too few own items to fit
 * on; they are reported there as a check instead.
 *
 * 1. Split own items 70/30 by id hash (difficulty-data.ts isHeldOut). The
 *    held-out 30% is looked at once, after everything is chosen.
 * 2. Model: logistic regression with soft targets and band-balanced
 *    weights, L2, plain gradient descent from zero (deterministic).
 * 3. Thresholds: grid search for the best mean per-band recall subject to
 *    false-hard (true easy → hard) ≤ --max-false-hard, on out-of-fold
 *    scores (step 4), which are less optimistic than in-sample scores.
 * 4. L2 strength: 5-fold cross-validation inside the training split; the
 *    value with the best mean recall whose cross-validated false-hard stays
 *    ≤ 8% wins (the held-out limit is 10%).
 * 5. Refit on the whole training split, report both splits, write JSON.
 */

import { writeFileSync } from "fs";

import { hashSeed } from "../src/lib/routing/bandit";
import { bandOf, difficultyFeatures, scoreWith, type DifficultyWeights } from "../src/lib/routing/difficulty";
import type { DifficultyBand } from "../src/lib/routing/quality";
import { bandMetrics, isHeldOut, loadOwnItems, metricLine, type BandMetrics } from "./difficulty-data";

const OUT = "src/lib/routing/difficulty-weights.json";
const TARGET: Record<DifficultyBand, number> = { easy: 0, medium: 0.5, hard: 1 };
const L2_GRID = [0.005, 0.01, 0.02, 0.05, 0.1, 0.2];
const CV_FOLDS = 5;
const CV_MAX_FALSE_HARD = 0.08;
const ITERATIONS = 3000;
const LEARNING_RATE = 0.5;

type Row = { id: string; source: string; band: DifficultyBand; f: Record<string, number> };
type Model = { bias: number; weights: Record<string, number> };
type Thresholds = DifficultyWeights["thresholds"];

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i !== -1 ? process.argv[i + 1] : undefined;
}

function fit(rows: Row[], names: string[], l2: number): Model {
  const classN: Record<string, number> = {};
  for (const r of rows) classN[r.band] = (classN[r.band] ?? 0) + 1;
  const cw = (b: string) => rows.length / (3 * classN[b]);
  let bias = 0;
  const w = Object.fromEntries(names.map((n) => [n, 0])) as Record<string, number>;
  for (let it = 0; it < ITERATIONS; it++) {
    let gb = 0;
    let wsum = 0;
    const g = Object.fromEntries(names.map((n) => [n, 0])) as Record<string, number>;
    for (const r of rows) {
      const err = (scoreWith(r.f, { bias, weights: w }) - TARGET[r.band]) * cw(r.band);
      wsum += cw(r.band);
      gb += err;
      for (const n of names) g[n] += err * r.f[n];
    }
    bias -= (LEARNING_RATE * gb) / wsum;
    for (const n of names) w[n] -= LEARNING_RATE * (g[n] / wsum + l2 * w[n]);
  }
  return { bias, weights: w };
}

const meanRecall = (m: BandMetrics) =>
  (["easy", "medium", "hard"] as const)
    .map((b) => {
      const row = m.confusion[b];
      const total = Object.values(row).reduce((a, c) => a + c, 0);
      return total ? row[b] / total : 0;
    })
    .reduce((a, c) => a + c, 0) / 3;

const evaluate = (rows: Row[], model: Model, th: Thresholds) =>
  bandMetrics(rows.map((r) => ({ truth: r.band, pred: bandOf(scoreWith(r.f, model), th) })));

function chooseThresholds(rows: Row[], model: Model, maxFalseHard: number): { th: Thresholds; objective: number } {
  return chooseThresholdsOn(rows.map((r) => ({ band: r.band, s: scoreWith(r.f, model) })), maxFalseHard);
}

function chooseThresholdsOn(
  scores: Array<{ band: DifficultyBand; s: number }>,
  maxFalseHard: number,
): { th: Thresholds; objective: number } {
  const scored = scores.map((x) => ({ truth: x.band, s: x.s }));
  let best = { th: { medium: 0.34, hard: 0.67 }, objective: -1 };
  for (let m = 5; m < 95; m++) {
    for (let h = m + 1; h < 99; h++) {
      const th = { medium: m / 100, hard: h / 100 };
      const met = bandMetrics(scored.map((x) => ({ truth: x.truth, pred: bandOf(x.s, th) })));
      if ((met.falseHard ?? 0) > maxFalseHard) continue;
      const objective = meanRecall(met);
      if (objective > best.objective + 1e-9) best = { th, objective };
    }
  }
  return best;
}

function main() {
  const maxFalseHard = Number(arg("max-false-hard") ?? 0.05);
  const items = loadOwnItems().filter((i) => i.band && !i.evalOnly);
  const rows: Row[] = items.map((i) => ({ id: i.id, source: i.source, band: i.band!, f: difficultyFeatures(i.prompt) }));
  const names = Object.keys(rows[0].f);
  const train = rows.filter((r) => !isHeldOut(r.id));
  const test = rows.filter((r) => isHeldOut(r.id));
  console.log(`Own labelled items: ${rows.length} (train ${train.length}, held out ${test.length}); features: ${names.length}`);

  // Cross-validate L2 inside the training split.
  const fold = (id: string) => hashSeed(`difficulty-cv:${id}`) % CV_FOLDS;
  console.log(`\n${CV_FOLDS}-fold cross-validation on the training split:`);
  let chosen = { l2: L2_GRID[0], recall: -1, oof: [] as Array<{ band: DifficultyBand; s: number }> };
  for (const l2 of L2_GRID) {
    const preds: Array<{ truth: string; pred: string }> = [];
    const oof: Array<{ band: DifficultyBand; s: number }> = [];
    for (let k = 0; k < CV_FOLDS; k++) {
      const tr = train.filter((r) => fold(r.id) !== k);
      const va = train.filter((r) => fold(r.id) === k);
      const model = fit(tr, names, l2);
      const { th } = chooseThresholds(tr, model, maxFalseHard);
      for (const r of va) {
        const s = scoreWith(r.f, model);
        preds.push({ truth: r.band, pred: bandOf(s, th) });
        oof.push({ band: r.band, s });
      }
    }
    const m = bandMetrics(preds);
    const recall = meanRecall(m);
    const ok = (m.falseHard ?? 0) <= CV_MAX_FALSE_HARD;
    console.log(`  l2 ${String(l2).padEnd(6)} mean recall ${recall.toFixed(3)} · ${metricLine(m)}${ok ? "" : "  (false-hard too high)"}`);
    if (ok && recall > chosen.recall + 1e-9) chosen = { l2, recall, oof };
  }
  if (chosen.recall < 0) throw new Error("No L2 value kept cross-validated false-hard within the limit.");
  console.log(`Chosen l2 = ${chosen.l2}`);

  // Final weights from the whole training split; thresholds from the
  // out-of-fold scores (in-sample scores would understate false-hard).
  const model = fit(train, names, chosen.l2);
  const { th, objective } = chooseThresholdsOn(chosen.oof, maxFalseHard);
  const r2 = (n: number) => Math.round(n * 100) / 100;
  const r4 = (n: number) => Math.round(n * 10_000) / 10_000;
  const out: DifficultyWeights = {
    version: `v2-${new Date().toISOString().slice(0, 10)}`,
    bias: r4(model.bias),
    weights: Object.fromEntries(names.map((n) => [n, r4(model.weights[n])])),
    thresholds: { medium: r2(th.medium), hard: r2(th.hard) },
  };

  console.log(`\nWeights (sorted):`);
  for (const [n, v] of Object.entries(out.weights).sort((a, b) => b[1] - a[1])) console.log(`  ${n.padEnd(16)} ${v}`);
  console.log(`  bias             ${out.bias}`);
  console.log(`Thresholds: medium ≥ ${out.thresholds.medium}, hard ≥ ${out.thresholds.hard} (out-of-fold mean recall ${objective.toFixed(3)}, max false-hard ${maxFalseHard})\n`);
  for (const [name, set] of [["Train", train], ["Held out", test]] as const) {
    console.log(`${name.padEnd(28)} ${metricLine(evaluate(set, out, out.thresholds))}`);
    for (const src of ["prompts", "checkable"]) {
      const sub = set.filter((r) => r.source === src);
      if (sub.length) console.log(`  ${src.padEnd(26)} ${metricLine(evaluate(sub, out, out.thresholds))} (n=${sub.length})`);
    }
  }

  if (process.argv.includes("--dry-run")) {
    console.log("\n--dry-run: not written.");
    return;
  }
  writeFileSync(OUT, JSON.stringify(out, null, 2) + "\n");
  console.log(`\nWrote ${OUT}`);
}

main();
