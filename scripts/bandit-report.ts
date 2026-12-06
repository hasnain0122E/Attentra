/**
 * Attentra — Bandit report (self-improving routing, step 5). Read-only.
 *
 * Usage: npm run bandit:report -- [--days 7] [--synthetic include|exclude|only]
 *
 * For each task type × band seen in RoutingDecision.candidateModels->'bandit'
 * over the last N days: share of traffic per model (the bandit's pick),
 * exploration rate, and the current posterior mean per model from the
 * quality table (same computation as the router).
 *
 * Step 9: synthetic traffic (request ids "syn_…") is included by default and
 * the real / synthetic split is always printed. For mode "on" decisions it
 * also prints outcome quality, overrides of the quality pick and the drift
 * guard replayed over those outcomes.
 */

import { PrismaClient } from "@prisma/client";

import { banditPosterior } from "../src/lib/routing/bandit";
import { evaluateGuard } from "../src/lib/routing/bandit-guard";
import { loadRoutingCandidates } from "../src/lib/routing/database";
import { QUALITY_SQL_CASE } from "../src/lib/routing/quality-sql";
import { loadQualityTable } from "../src/lib/routing/quality-store";
import type { DifficultyBand } from "../src/lib/routing/quality";
import { parseSyntheticFilter, SYNTHETIC_LIKE } from "../src/lib/synthetic";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i !== -1 ? process.argv[i + 1] : undefined;
}

interface Row {
  taskType: string | null;
  band: string | null;
  picked: string | null;
  explored: boolean | null;
  mode: string | null;
  synthetic: boolean;
  qualityPick: string | null;
  bar: number | null;
  guardTripped: boolean | null;
  at: Date;
  outcomeQuality: number | null;
  errored: boolean | null;
  rating: number | null;
}

const OUTCOME_QUALITY = QUALITY_SQL_CASE.replace(/"(rating|regenerated|contentFiltered|truncated)"/g, 'o."$1"');

const SQL = `
  SELECT d."taskType",
         d."candidateModels"->'bandit'->>'band' AS band,
         d."candidateModels"->'bandit'->>'pickedModelId' AS picked,
         (d."candidateModels"->'bandit'->>'explored')::boolean AS explored,
         d."candidateModels"->'bandit'->>'mode' AS mode,
         (d."requestId" LIKE '${SYNTHETIC_LIKE}') AS synthetic,
         COALESCE(d."candidateModels"->'quality'->>'pickedModelId', d."candidateModels"->'scored'->0->>'modelId') AS "qualityPick",
         (d."candidateModels"->'quality'->>'bar')::float AS bar,
         (d."candidateModels"->'bandit'->'guard'->>'tripped')::boolean AS "guardTripped",
         d."createdAt" AS at,
         CASE WHEN o."requestId" IS NULL OR o."errored" THEN NULL ELSE (${OUTCOME_QUALITY})::float END AS "outcomeQuality",
         o."errored",
         o."rating"
  FROM "RoutingDecision" d
  LEFT JOIN "RequestOutcome" o ON o."requestId" = d."requestId"
  WHERE d."createdAt" >= $1
    AND d."candidateModels" ? 'bandit'
`;

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);

async function main() {
  const days = Number(arg("days") ?? 7);
  const filter = parseSyntheticFilter(arg("synthetic"), "include");
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const prisma = new PrismaClient();
  try {
    const all = await prisma.$queryRawUnsafe<Row[]>(SQL, since);
    const synth = all.filter((r) => r.synthetic).length;
    console.log(`Split: ${all.length - synth} real · ${synth} synthetic (showing: ${filter})`);
    const rows = all.filter((r) => (filter === "include" ? true : filter === "only" ? r.synthetic : !r.synthetic));

    if (rows.length === 0) {
      console.log(`No bandit decisions in the last ${days} day(s). Set ROUTING_BANDIT_MODE=shadow and send traffic.`);
      return;
    }

    const load = await loadRoutingCandidates();
    const byId = new Map(load.candidates.map((c) => [c.modelId, c]));
    const name = (id: string) => byId.get(id)?.modelIdentifier ?? id;
    const table = await loadQualityTable();
    if (table.unavailable) console.log("(quality table unavailable: posterior means use tier priors only)");

    console.log(`Bandit decisions, last ${days} day(s): ${rows.length}\n`);

    const on = rows.filter((r) => r.mode === "on");
    if (on.length) {
      const graded = on.filter((r) => r.outcomeQuality !== null);
      const over = graded.filter((r) => r.picked !== r.qualityPick);
      console.log(
        `Mode "on": ${on.length} decisions · outcome quality ${mean(graded.map((r) => r.outcomeQuality!)).toFixed(3)} (n=${graded.length}) · ` +
          `errored ${on.filter((r) => r.errored).length} · ratings ${on.filter((r) => r.rating === 1).length} up / ${on.filter((r) => r.rating === -1).length} down`,
      );
      console.log(
        `  Overrides of the quality pick: ${on.filter((r) => r.picked !== r.qualityPick).length} · ` +
          `their outcome quality ${mean(over.map((r) => r.outcomeQuality!)).toFixed(3)} (n=${over.length}) · ` +
          `guard tripped on ${on.filter((r) => r.guardTripped).length} decision(s)`,
      );
      for (const kind of [false, true]) {
        const g = evaluateGuard(
          over.filter((r) => r.synthetic === kind).map((r) => ({ at: new Date(r.at), quality: r.outcomeQuality!, bar: r.bar ?? 0.75 })),
        );
        if (g.samples || g.lastTripAt) {
          console.log(
            `  Guard (${kind ? "synthetic" : "real"} traffic): ${g.tripped ? `TRIPPED until ${g.resumeAt}` : "ok"} · ` +
              `rolling ${g.rollingMean ?? "n/a"} vs floor ${g.floor ?? "n/a"} (${g.samples} samples)` +
              (g.lastTripAt ? ` · last trip ${g.lastTripAt}` : ""),
          );
        }
      }
      console.log("");
    }

    const groups = new Map<string, Row[]>();
    for (const r of rows) {
      const key = `${r.taskType ?? "?"}|${r.band ?? "?"}`;
      groups.set(key, [...(groups.get(key) ?? []), r]);
    }

    for (const [key, list] of [...groups].sort()) {
      const [taskType, band] = key.split("|");
      const explored = list.filter((r) => r.explored).length;
      const modes = [...new Set(list.map((r) => r.mode))].join("/");
      const s = list.filter((r) => r.synthetic).length;
      console.log(
        `${taskType} · ${band} · ${list.length} decisions (${modes}; ${list.length - s} real, ${s} synthetic) · exploration ${((explored / list.length) * 100).toFixed(1)}%`,
      );

      const counts = new Map<string, number>();
      for (const r of list) if (r.picked) counts.set(r.picked, (counts.get(r.picked) ?? 0) + 1);
      // Models that were picked, plus the top posterior means (keeps output short).
      const lines = [...new Set([...counts.keys(), ...load.candidates.map((c) => c.modelId)])].map((id) => {
        const c = byId.get(id);
        const mean =
          c && (band === "easy" || band === "medium" || band === "hard")
            ? (() => {
                const { a, b } = banditPosterior(c, taskType, band as DifficultyBand, table);
                return a / (a + b);
              })()
            : undefined;
        return { id, share: (counts.get(id) ?? 0) / list.length, mean };
      });
      for (const l of lines.sort((x, y) => y.share - x.share || (y.mean ?? 0) - (x.mean ?? 0))) {
        if (l.share === 0 && process.argv.includes("--picked-only")) continue;
        console.log(
          `  ${name(l.id).padEnd(36)} share ${(l.share * 100).toFixed(1).padStart(5)}%  posterior mean ${l.mean === undefined ? "n/a" : l.mean.toFixed(3)}`,
        );
      }
      console.log("");
    }
  } finally {
    await prisma.$disconnect();
  }
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
