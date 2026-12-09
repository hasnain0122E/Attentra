/**
 * Attentra — Admin console maintenance actions.
 *
 * Each function does one job and returns plain data; the API layer checks
 * admin access, confirmation, step-up and writes the audit log.
 */

import type { Prisma, PrismaClient } from "@prisma/client";

import { UNAVAILABLE_HOLD_MS } from "@/lib/catalog/availability";
import { syncAllCatalogs } from "@/lib/catalog/sync";
import { syncAllPricing } from "@/lib/pricing/sync-service";
import { SYNTHETIC_REQUEST_PREFIX } from "@/lib/synthetic";

import bundledMigrations from "./migrations.generated.json";

// ─────────────────────────────────────────────────────
// PRICE AND CATALOG SYNC
// ─────────────────────────────────────────────────────

export const SYNC_COOLDOWN_MS = 5 * 60_000;

/** When the next console sync is allowed, or null when allowed now. */
export async function syncCooldown(prisma: PrismaClient, now = new Date()): Promise<Date | null> {
  const last = await prisma.pricingSyncLog.findFirst({
    where: { triggeredBy: { startsWith: "admin" } },
    orderBy: { startedAt: "desc" },
    select: { startedAt: true },
  });
  if (!last) return null;
  const next = new Date(last.startedAt.getTime() + SYNC_COOLDOWN_MS);
  return next > now ? next : null;
}

/** Same functions the cron route runs: pricing first, then catalog. */
export async function runPricingAndCatalogSync(prisma: PrismaClient) {
  const pricing = await syncAllPricing(prisma, "admin");
  let catalog: Awaited<ReturnType<typeof syncAllCatalogs>> = [];
  let catalogError: string | null = null;
  try {
    catalog = await syncAllCatalogs(prisma);
  } catch (error) {
    catalogError = error instanceof Error ? error.message : "Catalog sync failed";
  }
  return {
    pricing: pricing.map((r) => ({
      provider: r.providerName,
      status: r.status,
      modelsSynced: r.modelsSynced,
      pricesUpdated: r.pricesUpdated,
      error: r.error ?? null,
    })),
    catalog: catalog.map((c) => ({
      provider: c.providerName,
      status: c.status,
      discovered: c.discovered,
      deactivated: c.deactivated,
      error: c.error ?? null,
    })),
    catalogError,
  };
}

export async function runCatalogSyncOnly(prisma: PrismaClient) {
  const catalog = await syncAllCatalogs(prisma);
  return catalog.map((c) => ({
    provider: c.providerName,
    status: c.status,
    discovered: c.discovered,
    deactivated: c.deactivated,
    error: c.error ?? null,
  }));
}

// ─────────────────────────────────────────────────────
// DATABASE STATUS (read-only)
// ─────────────────────────────────────────────────────

export const BUNDLED_MIGRATIONS: string[] = bundledMigrations.migrations;

export function compareMigrations(
  bundled: string[],
  applied: Array<{ migration_name: string; finished_at: Date | null; rolled_back_at: Date | null }>,
) {
  const done = new Set(applied.filter((m) => m.finished_at && !m.rolled_back_at).map((m) => m.migration_name));
  const failed = applied.filter((m) => !m.finished_at && !m.rolled_back_at).map((m) => m.migration_name);
  const pending = bundled.filter((name) => !done.has(name));
  const unknown = [...done].filter((name) => !bundled.includes(name));
  return { upToDate: pending.length === 0 && failed.length === 0, pending, failed, unknown, applied: done.size };
}

export async function databaseStatus(prisma: PrismaClient) {
  const started = Date.now();
  await prisma.$queryRaw`SELECT 1`;
  const latencyMs = Date.now() - started;

  let migrations: ReturnType<typeof compareMigrations> | { error: string };
  try {
    const applied = await prisma.$queryRaw<
      Array<{ migration_name: string; finished_at: Date | null; rolled_back_at: Date | null }>
    >`SELECT migration_name, finished_at, rolled_back_at FROM "_prisma_migrations"`;
    migrations = compareMigrations(BUNDLED_MIGRATIONS, applied);
  } catch (error) {
    migrations = { error: error instanceof Error ? error.message.slice(0, 200) : "Could not read migrations" };
  }

  const [users, businesses, requests, decisions, attempts, outcomes, models, settings, audit] = await Promise.all([
    prisma.user.count(),
    prisma.business.count(),
    prisma.request.count(),
    prisma.routingDecision.count(),
    prisma.executionAttempt.count(),
    prisma.requestOutcome.count(),
    prisma.model.count(),
    prisma.appSetting.count(),
    prisma.adminAuditLog.count(),
  ]);

  return {
    latencyMs,
    migrations,
    command: "npx prisma migrate deploy",
    counts: { users, businesses, requests, decisions, attempts, outcomes, models, settings, audit },
  };
}

// ─────────────────────────────────────────────────────
// MODELS
// ─────────────────────────────────────────────────────

export async function listModels(prisma: PrismaClient) {
  const [models, lastSnapshots] = await Promise.all([
    prisma.model.findMany({
      orderBy: [{ providerId: "asc" }, { modelIdentifier: "asc" }],
      select: {
        id: true,
        modelIdentifier: true,
        displayName: true,
        tier: true,
        active: true,
        inputPricePer1k: true,
        outputPricePer1k: true,
        unavailableAt: true,
        unavailableReason: true,
        provider: { select: { name: true } },
      },
    }),
    prisma.pricingSnapshot.groupBy({ by: ["modelId"], _max: { effectiveFrom: true } }),
  ]);
  const lastChange = new Map(lastSnapshots.map((s) => [s.modelId, s._max.effectiveFrom]));
  return models.map((m) => ({
    id: m.id,
    provider: m.provider.name,
    modelIdentifier: m.modelIdentifier,
    displayName: m.displayName,
    tier: m.tier,
    active: m.active,
    inputPricePer1k: Number(m.inputPricePer1k),
    outputPricePer1k: Number(m.outputPricePer1k),
    hold: m.unavailableAt
      ? {
          since: m.unavailableAt.toISOString(),
          until: new Date(m.unavailableAt.getTime() + UNAVAILABLE_HOLD_MS).toISOString(),
          reason: m.unavailableReason,
        }
      : null,
    lastPriceChange: lastChange.get(m.id)?.toISOString() ?? null,
  }));
}

export async function setModelActive(prisma: PrismaClient, modelId: string, active: boolean) {
  const before = await prisma.model.findUnique({ where: { id: modelId }, select: { modelIdentifier: true, active: true } });
  if (!before) return null;
  await prisma.model.update({ where: { id: modelId }, data: { active } });
  return { modelIdentifier: before.modelIdentifier, before: before.active, after: active };
}

export async function clearModelHold(prisma: PrismaClient, modelId: string) {
  const before = await prisma.model.findUnique({
    where: { id: modelId },
    select: { modelIdentifier: true, unavailableAt: true, unavailableReason: true },
  });
  if (!before) return null;
  await prisma.model.update({ where: { id: modelId }, data: { unavailableAt: null, unavailableReason: null } });
  return {
    modelIdentifier: before.modelIdentifier,
    before: { unavailableAt: before.unavailableAt?.toISOString() ?? null, reason: before.unavailableReason },
  };
}

// ─────────────────────────────────────────────────────
// QUALITY MODEL ROLLBACK
// ─────────────────────────────────────────────────────

export const QUALITY_ARTIFACT = "quality-model";
/** Same as the Python CLI (ml/attentra_ml/export.py HISTORY_KEEP). */
export const HISTORY_KEEP = 20;

export const historyName = (version: number) => `${QUALITY_ARTIFACT}@v${version}`;

type Json = Record<string, unknown>;

/**
 * Restore a history version as a new live version (live + 1), exactly as
 * `attentra_ml.cli rollback` does: copy the history payload, keep its
 * metrics (minus "previous"), add rolledBackFrom and previous, write the
 * matching history row and prune history to the newest 20.
 */
export async function rollbackQualityModel(prisma: PrismaClient, version: number) {
  return prisma.$transaction(async (tx) => {
    const source = await tx.routingArtifact.findUnique({ where: { name: historyName(version) } });
    if (!source) throw new RollbackError(`Version ${version} is not in the history.`);
    const live = await tx.routingArtifact.findUnique({ where: { name: QUALITY_ARTIFACT } });

    const payload = source.payload as Prisma.InputJsonValue;
    const sourceMetrics = { ...((source.metrics as Json | null) ?? {}) };
    delete sourceMetrics.previous;
    const previous = live
      ? { version: live.version, trainedAt: ((live.payload as Json | null) ?? {}).trainedAt ?? null }
      : null;
    const next = (live?.version ?? 0) + 1;
    const metrics = { ...sourceMetrics, rolledBackFrom: version, previous } as Prisma.InputJsonValue;

    await tx.routingArtifact.upsert({
      where: { name: QUALITY_ARTIFACT },
      create: { name: QUALITY_ARTIFACT, version: next, payload, metrics },
      update: { version: next, payload, metrics },
    });
    await tx.routingArtifact.upsert({
      where: { name: historyName(next) },
      create: { name: historyName(next), version: next, payload, metrics },
      update: { version: next, payload, metrics },
    });

    const history = await tx.routingArtifact.findMany({
      where: { name: { startsWith: `${QUALITY_ARTIFACT}@v` } },
      orderBy: { version: "desc" },
      select: { name: true },
    });
    const prune = history.slice(HISTORY_KEEP).map((h) => h.name);
    if (prune.length) await tx.routingArtifact.deleteMany({ where: { name: { in: prune } } });

    return { from: live?.version ?? null, restored: version, newVersion: next, pruned: prune.length };
  });
}

export class RollbackError extends Error {}

// ─────────────────────────────────────────────────────
// SYNTHETIC DATA
// ─────────────────────────────────────────────────────

const syntheticWhere = { id: { startsWith: SYNTHETIC_REQUEST_PREFIX } };
const syntheticChild = { requestId: { startsWith: SYNTHETIC_REQUEST_PREFIX } };

export async function syntheticCounts(prisma: PrismaClient) {
  const [requests, decisions, attempts, outcomes] = await Promise.all([
    prisma.request.count({ where: syntheticWhere }),
    prisma.routingDecision.count({ where: syntheticChild }),
    prisma.executionAttempt.count({ where: syntheticChild }),
    prisma.requestOutcome.count({ where: syntheticChild }),
  ]);
  return { requests, decisions, attempts, outcomes };
}

/** Children first, then requests, in one transaction. Only `syn_` ids. */
export async function deleteSyntheticData(prisma: PrismaClient) {
  const [attempts, outcomes, decisions, requests] = await prisma.$transaction([
    prisma.executionAttempt.deleteMany({ where: syntheticChild }),
    prisma.requestOutcome.deleteMany({ where: syntheticChild }),
    prisma.routingDecision.deleteMany({ where: syntheticChild }),
    prisma.request.deleteMany({ where: syntheticWhere }),
  ]);
  return { attempts: attempts.count, outcomes: outcomes.count, decisions: decisions.count, requests: requests.count };
}
