/**
 * Attentra — Compare routing with the trained quality artifact off vs on
 * (step 8). Read-only: no database writes, no provider calls.
 *
 * Usage: npm run artifact:compare -- [--days 14] [--limit 500] [--synthetic include|exclude|only]
 *          [--results <results.jsonl>[,<more>] [--proxy include|exclude|only] [--bands file|legacy|v2]]
 *
 * Decisions from synthetic traffic (request ids "syn_", step 9) are
 * excluded by default (production picks only); the split is always printed.
 *
 * Source 1: recent RoutingDecision rows that carry quality-predictor details
 * (band, bar and the scored candidates; written when ROUTING_QUALITY_MODE is
 * shadow or on). Each is re-scored with the artifact off and on.
 * Source 2 (when decisions are too few): the eval prompts in
 * evals/routing/prompts.jsonl, run through the analyzer and router in
 * process (balanced policy), then re-scored the same way.
 *
 * Source 3 (--results): the items of eval results files, one case per item
 * with the models that answered it (cost = the answer's cost). Proxy lines
 * imported from public datasets (source "proxy:<name>") are excluded by
 * default; --proxy include|only keeps them. The source split is printed.
 *
 * The artifact is the live RoutingArtifact row "quality-model", injected
 * into the quality table directly (not via ROUTING_QUALITY_ARTIFACT).
 */

import { readFileSync } from "fs";

import { PrismaClient } from "@prisma/client";

import { filterBySource, parseEvalDataset, parseProxyFilter, sourceCounts } from "../src/lib/evals";
import {
  compareCase,
  compareTables,
  decisionToCase,
  renderCompare,
  summarize,
  type CompareCase,
} from "../src/lib/routing/artifact-compare";
import { loadRoutingCandidates } from "../src/lib/routing/database";
import { difficultyBand, qualityBar } from "../src/lib/routing/quality";
import { reband } from "./difficulty-data";
import { loadQualityArtifact } from "../src/lib/routing/quality-artifact";
import { loadQualityTable } from "../src/lib/routing/quality-store";
import { route } from "../src/lib/routing/router";
import type { ModelCandidate } from "../src/lib/routing/types";
import { parseSyntheticFilter, SYNTHETIC_REQUEST_PREFIX, type SyntheticFilter } from "../src/lib/synthetic";

/** Below this many usable decisions, the eval prompts are replayed instead. */
const MIN_DECISIONS = 20;

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i !== -1 ? process.argv[i + 1] : undefined;
}

async function fromDecisions(
  prisma: PrismaClient,
  days: number,
  limit: number,
  catalog: Map<string, ModelCandidate>,
  synthetic: SyntheticFilter,
) {
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const [total, synth] = await Promise.all([
    prisma.routingDecision.count({ where: { createdAt: { gte: since } } }),
    prisma.routingDecision.count({ where: { createdAt: { gte: since }, requestId: { startsWith: SYNTHETIC_REQUEST_PREFIX } } }),
  ]);
  console.log(`Decisions in window: ${total - synth} real · ${synth} synthetic (using: ${synthetic})`);
  const idFilter =
    synthetic === "include" ? {} : synthetic === "only" ? { requestId: { startsWith: SYNTHETIC_REQUEST_PREFIX } } : { NOT: { requestId: { startsWith: SYNTHETIC_REQUEST_PREFIX } } };
  const rows = await prisma.routingDecision.findMany({
    where: { createdAt: { gte: since }, ...idFilter },
    select: { taskType: true, candidateModels: true, requestId: true },
    orderBy: { createdAt: "desc" },
    take: limit,
  });
  const cases = rows.map((r) => decisionToCase(r, catalog)).filter((c): c is CompareCase => c !== null);
  return { read: rows.length, cases };
}

function fromEvalPrompts(models: ModelCandidate[], limit: number): CompareCase[] {
  const parsed = parseEvalDataset(readFileSync("evals/routing/prompts.jsonl", "utf8"));
  const cases: CompareCase[] = [];
  for (const item of parsed.items.slice(0, limit)) {
    const r = route({ messages: [{ role: "user", content: item.prompt }], maxTokens: item.maxTokens }, { models, policy: "balanced" });
    const d = r.decision;
    if (!d) continue;
    cases.push({
      taskType: d.taskType,
      band: difficultyBand({ complexity: d.complexity }),
      bar: qualityBar("balanced"),
      candidates: d.candidates.map((s) => ({
        modelId: s.candidate.modelId,
        providerId: s.candidate.providerId,
        modelIdentifier: s.candidate.modelIdentifier,
        tier: s.candidate.tier ?? null,
        projectedCost: s.factors.projectedCost,
      })),
    });
  }
  return cases;
}

interface ResultLine {
  itemId: string;
  task: string;
  difficulty: "easy" | "medium" | "hard";
  modelId: string;
  modelIdentifier?: string;
  providerId?: string;
  tier?: string;
  costUsd?: number;
  source?: string;
}

function fromResults(files: string[], catalog: Map<string, ModelCandidate>, limit: number): { cases: CompareCase[]; label: string } {
  const all = files.flatMap((f) =>
    readFileSync(f, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l) as ResultLine),
  );
  const mode = parseProxyFilter(arg("proxy"), "exclude");
  const bandsMode = arg("bands") ?? "file";
  const rb = reband(filterBySource(all, mode), bandsMode);
  const lines = rb.lines;
  if (bandsMode !== "file") console.log(`Bands: ${bandsMode} (prompt found for ${rb.found}/${rb.items} items)`);
  console.log(`Result lines by source: ${JSON.stringify(sourceCounts(all))} (using: --proxy ${mode}, ${lines.length} lines)`);
  const byItem = new Map<string, ResultLine[]>();
  for (const r of lines) byItem.set(r.itemId, [...(byItem.get(r.itemId) ?? []), r]);
  const cases: CompareCase[] = [...byItem.values()].slice(0, limit).map((rs) => ({
    taskType: rs[0].task,
    band: rs[0].difficulty,
    bar: qualityBar("balanced"),
    candidates: rs.map((r) => ({
      modelId: r.modelId,
      providerId: r.providerId ?? catalog.get(r.modelId)?.providerId ?? "unknown",
      modelIdentifier: r.modelIdentifier ?? catalog.get(r.modelId)?.modelIdentifier ?? r.modelId,
      tier: r.tier ?? catalog.get(r.modelId)?.tier ?? null,
      projectedCost: r.costUsd ?? 0,
    })),
  }));
  return { cases, label: `${cases.length} items from ${files.length} results file(s), --proxy ${mode}, bands ${bandsMode}` };
}

async function main() {
  const days = Number(arg("days") ?? 14);
  const limit = Number(arg("limit") ?? 500);
  const prisma = new PrismaClient();
  try {
    const load = await loadRoutingCandidates();
    const catalog = new Map(load.candidates.map((c) => [c.modelId, c]));
    const base = await loadQualityTable();
    if (base.unavailable) console.log("(quality table unavailable: tier priors only)");
    const artifact = await loadQualityArtifact();
    if (!artifact) {
      console.log("No valid quality-model artifact found; nothing to compare.");
      return;
    }
    console.log(`Artifact: quality-model v${artifact.version} (trained ${artifact.trainedAt}, ${artifact.cells.size} cells)`);

    const resultFiles = arg("results")?.split(",").filter(Boolean);
    if (resultFiles?.length) {
      const { cases, label } = fromResults(resultFiles, catalog, limit);
      const { off, on } = compareTables(base, artifact);
      console.log(renderCompare(summarize(cases.map((c) => compareCase(c, off, on))), label));
      return;
    }

    const { read, cases: decisionCases } = await fromDecisions(
      prisma,
      days,
      limit,
      catalog,
      parseSyntheticFilter(arg("synthetic"), "exclude"),
    );
    let cases = decisionCases;
    let source = `${decisionCases.length} of ${read} RoutingDecision rows from the last ${days} day(s)`;
    if (decisionCases.length < MIN_DECISIONS) {
      console.log(
        `Only ${decisionCases.length} decision(s) with quality details (need ${MIN_DECISIONS}); replaying evals/routing/prompts.jsonl instead.`,
      );
      cases = fromEvalPrompts(load.candidates, limit);
      source = `${cases.length} eval prompts replayed in process, balanced policy, ${load.candidates.length} active models`;
    }

    const { off, on } = compareTables(base, artifact);
    console.log(renderCompare(summarize(cases.map((c) => compareCase(c, off, on))), source));
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
