/**
 * Attentra — Bandit report (self-improving routing, step 5). Read-only.
 *
 * Usage: npm run bandit:report -- [--days 7]
 *
 * For each task type × band seen in RoutingDecision.candidateModels->'bandit'
 * over the last N days: share of traffic per model (the bandit's pick),
 * exploration rate, and the current posterior mean per model from the
 * quality table (same computation as the router).
 */

import { PrismaClient } from "@prisma/client";

import { banditPosterior } from "../src/lib/routing/bandit";
import { loadRoutingCandidates } from "../src/lib/routing/database";
import { loadQualityTable } from "../src/lib/routing/quality-store";
import type { DifficultyBand } from "../src/lib/routing/quality";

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
}

async function main() {
  const days = Number(arg("days") ?? 7);
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const prisma = new PrismaClient();
  try {
    const rows = await prisma.$queryRaw<Row[]>`
      SELECT "taskType",
             "candidateModels"->'bandit'->>'band' AS band,
             "candidateModels"->'bandit'->>'pickedModelId' AS picked,
             ("candidateModels"->'bandit'->>'explored')::boolean AS explored,
             "candidateModels"->'bandit'->>'mode' AS mode
      FROM "RoutingDecision"
      WHERE "createdAt" >= ${since}
        AND "candidateModels" ? 'bandit'
    `;

    if (rows.length === 0) {
      console.log(`No bandit decisions in the last ${days} day(s). Set ROUTING_BANDIT_MODE=shadow and send traffic.`);
      return;
    }

    const load = await loadRoutingCandidates();
    const byId = new Map(load.candidates.map((c) => [c.modelId, c]));
    const name = (id: string) => byId.get(id)?.modelIdentifier ?? id;
    const table = await loadQualityTable();
    if (table.unavailable) console.log("(quality table unavailable: posterior means use tier priors only)");

    const groups = new Map<string, Row[]>();
    for (const r of rows) {
      const key = `${r.taskType ?? "?"}|${r.band ?? "?"}`;
      groups.set(key, [...(groups.get(key) ?? []), r]);
    }

    console.log(`Bandit decisions, last ${days} day(s): ${rows.length}\n`);
    for (const [key, list] of [...groups].sort()) {
      const [taskType, band] = key.split("|");
      const explored = list.filter((r) => r.explored).length;
      const modes = [...new Set(list.map((r) => r.mode))].join("/");
      console.log(`${taskType} · ${band} · ${list.length} decisions (${modes}) · exploration ${((explored / list.length) * 100).toFixed(1)}%`);

      const counts = new Map<string, number>();
      for (const r of list) if (r.picked) counts.set(r.picked, (counts.get(r.picked) ?? 0) + 1);
      const ids = new Set([...counts.keys(), ...load.candidates.map((c) => c.modelId)]);
      const lines = [...ids].map((id) => {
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
