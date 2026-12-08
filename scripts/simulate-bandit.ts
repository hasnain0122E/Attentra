/**
 * Attentra — Offline bandit simulation (self-improving routing, step 5)
 *
 * Free: replays an existing eval run, calls no provider and no database.
 *
 * Usage:
 *   npm run bandit:simulate -- --results reports/evals/<runId>/results.jsonl
 *     [--rounds 2000] [--seed 1] [--holdout 0.5] [--policy balanced]
 *     [--max-explore 0.15] [--guard on|off] [--proxy include|exclude|only]
 *
 * --guard (default on): the Phase 9 drift guard, replayed with one round
 *   per simulated minute (bandit-sim.ts GUARD_ROUND_MS).
 * --proxy (default include): lines imported from public datasets
 *   (source "proxy:<name>", npm run proxy:import) are counted per source
 *   and can be kept, dropped or used alone. Offline only.
 * --results may be given several times (or comma-separated) to combine runs.
 * --bands file|legacy|v2 (default file): band per item from the results
 *   file, from today's analyzer, or from difficulty-v2 (difficulty.ts),
 *   recomputed from the prompt text (own eval sets and the cached SPROUT
 *   rows; items whose prompt is not found keep the file band).
 * --live-min <n> --live-weight <w>: how fast live evidence counts
 *   (default: production constants, BAND_MIN_SAMPLES and weight 1).
 * --sweep-live: also print the quality-with-live policy over a grid of
 *   --live-min x --live-weight values.
 *
 * Rows: the bandit; the Phase 4 quality predictor learning from its own
 * picks (as in production); the same predictor on static priors only.
 *
 * Static priors for the Phase 4 baseline and the bandit's starting prior
 * come from the training split (items not held out); rounds draw only
 * held-out items, so no policy is scored on items its priors saw.
 * --holdout 1 → no priors (tier prior only) and all items are used.
 */

import { existsSync, readFileSync } from "fs";

import { filterBySource, parseProxyFilter, sourceCounts } from "../src/lib/evals/proxy";
import { hashSeed } from "../src/lib/routing/bandit";
import { priorsFromResults, simulate, type SimResult, type SimSummary } from "../src/lib/routing/bandit-sim";
import type { LiveSettings } from "../src/lib/routing/quality";
import { reband } from "./difficulty-data";


function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i !== -1 ? process.argv[i + 1] : undefined;
}

function argAll(name: string): string[] {
  const out: string[] = [];
  process.argv.forEach((a, i) => {
    if (a === `--${name}` && process.argv[i + 1]) out.push(...process.argv[i + 1].split(","));
  });
  return out;
}

function main() {
  const files = argAll("results");
  const file = files.find((f) => !existsSync(f)) ?? files[0];
  if (!file || !existsSync(file)) {
    console.log(
      `No eval results file${file ? ` at ${file}` : ""}.\n` +
        "Produce one (paid) with:  npm run eval:routing -- --limit 20\n" +
        "then run:                 npm run bandit:simulate -- --results reports/evals/<runId>/results.jsonl",
    );
    return;
  }

  const all = files.flatMap((f) =>
    readFileSync(f, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l) as SimResult & { source?: string }),
  );
  const proxyMode = parseProxyFilter(arg("proxy"), "include");
  const bandsMode = arg("bands") ?? "file";
  const rb = reband(filterBySource(all, proxyMode), bandsMode);
  const results = rb.lines;
  if (bandsMode !== "file") {
    const dist = ["easy", "medium", "hard"]
      .map((b) => `${b} ${new Set(results.filter((r) => r.difficulty === b).map((r) => r.itemId)).size}`)
      .join(" / ");
    console.log(`Bands: ${bandsMode} (prompt found for ${rb.found}/${rb.items} items) -> ${dist}`);
  }
  const guard = (arg("guard") ?? "on") !== "off";
  console.log(`Sources: ${JSON.stringify(sourceCounts(all))} · --proxy ${proxyMode} → ${results.length} lines · guard ${guard ? "on" : "off"}`);

  const rounds = Number(arg("rounds") ?? 2000);
  const seed = Number(arg("seed") ?? 1);
  const holdout = Math.min(1, Math.max(0, Number(arg("holdout") ?? 0.5)));
  const policyName = arg("policy") ?? "balanced";
  const maxExplore = arg("max-explore") !== undefined ? Number(arg("max-explore")) : undefined;

  const heldOut = (id: string) => hashSeed(id) / 2 ** 32 < holdout;
  const train = results.filter((r) => !heldOut(r.itemId));
  const test = results.filter((r) => heldOut(r.itemId));
  const priors = priorsFromResults(train);

  console.log(
    `Results: ${results.length} lines · held-out items: ${new Set(test.map((r) => r.itemId)).size} · ` +
      `prior cells from training split: ${priors.size}${priors.size === 0 ? " (tier prior only)" : ""}`,
  );
  if (test.length === 0) {
    console.log("No held-out items; raise --holdout.");
    return;
  }

  const liveSettings: LiveSettings | undefined =
    arg("live-min") !== undefined || arg("live-weight") !== undefined
      ? {
          ...(arg("live-min") !== undefined ? { bandMinSamples: Number(arg("live-min")) } : {}),
          ...(arg("live-weight") !== undefined ? { weight: Number(arg("live-weight")) } : {}),
        }
      : undefined;
  if (liveSettings) console.log(`Live evidence: ${JSON.stringify(liveSettings)}`);
  const opts = { rounds, seed, policyName, priors, maxExplore, guard, liveSettings };
  const rows: Array<SimSummary & { label: string }> = [
    { label: `bandit (${policyName})`, ...simulate(test, "bandit", opts) },
    { label: `${policyName} quality, learning live`, ...simulate(test, "quality", opts) },
    { label: `${policyName} quality, static priors`, ...simulate(test, "quality_static", opts) },
    ...(policyName !== "quality_first"
      ? [{ label: "quality_first quality, learning live", ...simulate(test, "quality", { ...opts, policyName: "quality_first" }) }]
      : []),
    { label: "cheapest", ...simulate(test, "cheapest", opts) },
    { label: "oracle", ...simulate(test, "oracle", opts) },
  ];

  const usd = (n: number | null) => (n === null ? "n/a" : `$${n.toFixed(6)}`);
  console.log(`\nRounds: ${rounds} · seed ${seed} · policy ${policyName}\n`);
  console.log("| Policy | Pass rate | Mean cost | Cost per good answer | Regret @10% | @50% | @100% |");
  console.log("|---|---|---|---|---|---|---|");
  for (const r of rows) {
    console.log(
      `| ${r.label} | ${(r.passRate * 100).toFixed(1)}% | ${usd(r.meanCostUsd)} | ${usd(r.costPerGoodAnswer)} | ` +
        `${r.regret.at10} | ${r.regret.at50} | ${r.regret.at100} |`,
    );
  }
  const b = rows[0];
  console.log(
    `\nBandit: exploration ${((b.explorationRate ?? 0) * 100).toFixed(1)}% of rounds · overrides of the quality pick ${((b.overrideRate ?? 0) * 100).toFixed(1)}%` +
      (b.guard ? ` · guard trips ${b.guard.trips} · rounds served by the quality pick while tripped ${b.guard.trippedRounds}` : ""),
  );
  console.log("\nRegret: cumulative oracle utility minus policy utility (quality − 0.3·cost/maxCost per item).");

  if (process.argv.includes("--sweep-live")) {
    console.log(`\nLive-evidence sweep (${policyName} quality, learning live):`);
    console.log("| live-min | live-weight | Pass rate | Cost per good answer | Regret @100% |");
    console.log("|---|---|---|---|---|");
    for (const min of [1, 3, 5, 10, 20]) {
      for (const weight of [0.5, 1, 2, 4]) {
        const r = simulate(test, "quality", { ...opts, liveSettings: { bandMinSamples: min, weight } });
        console.log(`| ${min} | ${weight} | ${(r.passRate * 100).toFixed(1)}% | ${usd(r.costPerGoodAnswer)} | ${r.regret.at100} |`);
      }
    }
  }
}

main();
