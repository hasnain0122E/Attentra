/**
 * Attentra — Routing picks on the eval prompts (read-only, no provider calls).
 *
 * Usage: npx tsx --env-file-if-exists=.env --env-file-if-exists=.env.local \
 *          scripts/routing-picks.ts <out.json> [--policies balanced,cost_optimized,quality_first]
 *
 * Routes every prompt in evals/routing/prompts.jsonl through the in-process
 * router with the active model catalog and writes the selected model, the
 * output-token estimate and the projected cost per prompt × policy. Compare
 * two files to see how a routing change moves picks.
 */

import { readFileSync, writeFileSync } from "fs";

import { parseEvalDataset } from "../src/lib/evals";
import { loadRoutingCandidates } from "../src/lib/routing/database";
import { route } from "../src/lib/routing/router";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i !== -1 ? process.argv[i + 1] : undefined;
}

async function main() {
  const out = process.argv[2];
  if (!out || out.startsWith("--")) throw new Error("Usage: routing-picks.ts <out.json>");
  const policies = (arg("policies") ?? "balanced,cost_optimized,quality_first").split(",");
  const { items } = parseEvalDataset(readFileSync("evals/routing/prompts.jsonl", "utf8"));
  const { candidates } = await loadRoutingCandidates();
  const rows: Array<Record<string, unknown>> = [];
  for (const item of items) {
    for (const policy of policies) {
      // Eval prompts are sent without max_tokens here, like most API callers.
      const r = route({ messages: [{ role: "user", content: item.prompt }] }, { models: candidates, policy });
      const d = r.decision;
      rows.push({
        id: item.id,
        task: item.task,
        difficulty: item.difficulty,
        policy,
        selected: d?.selected.candidate.modelIdentifier ?? null,
        outputTokens: d?.tokenEstimate.outputTokens ?? null,
        projectedCost: d?.selected.factors.projectedCost ?? null,
        complexity: d?.complexity.complexity ?? null,
      });
    }
  }
  writeFileSync(out, JSON.stringify(rows, null, 1));
  console.log(`Wrote ${rows.length} picks (${items.length} prompts × ${policies.length} policies, ${candidates.length} models) to ${out}`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
