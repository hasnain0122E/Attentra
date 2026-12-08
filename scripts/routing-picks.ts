/**
 * Attentra — Routing picks on the eval prompts (read-only, no provider calls).
 *
 * Usage: npx tsx --env-file-if-exists=.env --env-file-if-exists=.env.local \
 *          scripts/routing-picks.ts <out.json> [--policies balanced,cost_optimized,quality_first]
 *          [--datasets prompts,checkable] [--difficulty off|shadow|on] [--quality off|tier]
 *          [--catalog db|snapshot]
 *
 * Routes every prompt through the in-process router with the active model
 * catalog and writes the selected model, the output-token estimate and the
 * projected cost per prompt × policy. Compare two files to see how a
 * routing change moves picks.
 *
 * --datasets (default prompts): which own eval sets to route
 *   (prompts = evals/routing/prompts.jsonl, checkable = checkable.jsonl).
 * --difficulty (default: ROUTING_DIFFICULTY_MODE, i.e. off): difficulty-v2
 *   mode injected for this run only.
 * --quality tier: run the quality predictor in "on" mode with an empty
 *   table (tier priors only), as production does before eval priors and
 *   live outcomes exist; the band then drives the pick. Default off.
 * --catalog (default db): "snapshot" uses evals/proxy/model-map.json with
 *   capabilities from src/lib/catalog/profiles.ts; db falls back to it when
 *   the database is unreachable.
 */

import { readFileSync, writeFileSync } from "fs";

import { classifyModelProfile } from "../src/lib/catalog/profiles";
import { parseEvalDataset } from "../src/lib/evals";
import { difficultyMode, type DifficultyMode } from "../src/lib/routing/difficulty";
import { emptyQualityTable } from "../src/lib/routing/quality";
import { route } from "../src/lib/routing/router";
import type { ModelCandidate } from "../src/lib/routing/types";

const DATASETS: Record<string, string> = {
  prompts: "evals/routing/prompts.jsonl",
  checkable: "evals/routing/checkable.jsonl",
};

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i !== -1 ? process.argv[i + 1] : undefined;
}

/** Catalog snapshot (evals/proxy/model-map.json) with profile capabilities. */
function snapshotCandidates(): ModelCandidate[] {
  const map = JSON.parse(readFileSync("evals/proxy/model-map.json", "utf8")) as {
    catalogSnapshot: {
      models: Array<{ modelId: string; modelIdentifier: string; providerId: string; tier: string; inputPricePer1k: number; outputPricePer1k: number }>;
    };
  };
  return map.catalogSnapshot.models.map((m) => {
    const p = classifyModelProfile(m.providerId as Parameters<typeof classifyModelProfile>[0], m.modelIdentifier);
    return {
      modelId: m.modelId,
      providerId: m.providerId,
      providerName: m.providerId,
      modelIdentifier: m.modelIdentifier,
      displayName: m.modelIdentifier,
      capabilities: p.capabilities,
      tier: m.tier,
      contextWindow: p.contextWindow,
      expectedLatencyMs: p.expectedLatencyMs,
      inputPricePer1k: m.inputPricePer1k,
      outputPricePer1k: m.outputPricePer1k,
      active: true,
    } as ModelCandidate;
  });
}

async function loadCandidates(): Promise<{ candidates: ModelCandidate[]; source: string }> {
  if (arg("catalog") === "snapshot") return { candidates: snapshotCandidates(), source: "snapshot" };
  try {
    const { loadRoutingCandidates } = await import("../src/lib/routing/database");
    const load = await loadRoutingCandidates();
    if (!load.error && load.candidates.length) return { candidates: load.candidates, source: "database" };
    throw new Error(load.error ?? "no candidates");
  } catch (e) {
    const msg = (e instanceof Error ? e.message : String(e)).trim().split("\n").pop()!.slice(0, 120);
    console.log(`Database unavailable (${msg}); using the catalog snapshot in evals/proxy/model-map.json.`);
    return { candidates: snapshotCandidates(), source: "snapshot" };
  }
}

async function main() {
  const out = process.argv[2];
  if (!out || out.startsWith("--")) throw new Error("Usage: routing-picks.ts <out.json>");
  const policies = (arg("policies") ?? "balanced,cost_optimized,quality_first").split(",");
  const sets = (arg("datasets") ?? "prompts").split(",");
  const dMode: DifficultyMode = difficultyMode(arg("difficulty"));
  const quality = arg("quality") === "tier" ? emptyQualityTable() : undefined;

  const items = sets.flatMap((s) => {
    if (!DATASETS[s]) throw new Error(`Unknown dataset "${s}" (prompts, checkable)`);
    return parseEvalDataset(readFileSync(DATASETS[s], "utf8")).items.map((i) => ({ ...i, set: s }));
  });
  const { candidates, source } = await loadCandidates();
  const rows: Array<Record<string, unknown>> = [];
  for (const item of items) {
    for (const policy of policies) {
      // Eval prompts are sent without max_tokens here, like most API callers.
      const r = route(
        { messages: [{ role: "user", content: item.prompt }] },
        { models: candidates, policy, difficultyMode: dMode, ...(quality ? { quality, qualityMode: "on" as const } : {}) },
      );
      const d = r.decision;
      rows.push({
        id: item.id,
        set: item.set,
        task: item.task,
        difficulty: item.difficulty,
        policy,
        selected: d?.selected.candidate.modelIdentifier ?? null,
        tier: d?.selected.candidate.tier ?? null,
        outputTokens: d?.tokenEstimate.outputTokens ?? null,
        projectedCost: d?.selected.factors.projectedCost ?? null,
        complexity: d?.complexity.complexity ?? null,
        band: d?.quality?.band ?? null,
        ...(d?.quality?.difficulty ? { v2Band: d.quality.difficulty.v2Band, v2Score: d.quality.difficulty.v2Score } : {}),
      });
    }
  }
  writeFileSync(out, JSON.stringify(rows, null, 1));
  console.log(
    `Wrote ${rows.length} picks (${items.length} prompts × ${policies.length} policies, ${candidates.length} models from the ${source}; ` +
      `difficulty ${dMode}, quality ${quality ? "tier priors" : "off"}) to ${out}`,
  );
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
