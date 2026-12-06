/**
 * Attentra — Offline bandit simulation (self-improving routing, step 5)
 *
 * Free: replays an existing eval run, calls no provider and no database.
 *
 * Usage:
 *   npm run bandit:simulate -- --results reports/evals/<runId>/results.jsonl
 *     [--rounds 2000] [--seed 1] [--holdout 0.5] [--policy balanced]
 *     [--max-explore 0.15]
 *
 * Static priors for the Phase 4 baseline and the bandit's starting prior
 * come from the training split (items not held out); rounds draw only
 * held-out items, so no policy is scored on items its priors saw.
 * --holdout 1 → no priors (tier prior only) and all items are used.
 */

import { existsSync, readFileSync } from "fs";

import { hashSeed } from "../src/lib/routing/bandit";
import { priorsFromResults, simulate, type SimResult, type SimSummary } from "../src/lib/routing/bandit-sim";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i !== -1 ? process.argv[i + 1] : undefined;
}

function main() {
  const file = arg("results");
  if (!file || !existsSync(file)) {
    console.log(
      `No eval results file${file ? ` at ${file}` : ""}.\n` +
        "Produce one (paid) with:  npm run eval:routing -- --limit 20\n" +
        "then run:                 npm run bandit:simulate -- --results reports/evals/<runId>/results.jsonl",
    );
    return;
  }

  const results = readFileSync(file, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as SimResult);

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

  const opts = { rounds, seed, policyName, priors, maxExplore };
  const rows: SimSummary[] = (["bandit", "quality", "cheapest", "oracle"] as const).map((p) => simulate(test, p, opts));

  const usd = (n: number | null) => (n === null ? "n/a" : `$${n.toFixed(6)}`);
  console.log(`\nRounds: ${rounds} · seed ${seed} · policy ${policyName}\n`);
  console.log("| Policy | Pass rate | Mean cost | Cost per good answer | Regret @10% | @50% | @100% |");
  console.log("|---|---|---|---|---|---|---|");
  for (const r of rows) {
    console.log(
      `| ${r.policy} | ${(r.passRate * 100).toFixed(1)}% | ${usd(r.meanCostUsd)} | ${usd(r.costPerGoodAnswer)} | ` +
        `${r.regret.at10} | ${r.regret.at50} | ${r.regret.at100} |`,
    );
  }
  console.log("\nRegret: cumulative oracle utility minus policy utility (quality − 0.3·cost/maxCost per item).");
}

main();
