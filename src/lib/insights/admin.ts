/**
 * Attentra — Admin access and routing-insights data (Phase 12)
 *
 * Read-only loaders shared by the admin console. Access control lives in
 * src/lib/admin (two-step admin sign-in); nothing here checks it.
 */

import type { PrismaClient } from "@prisma/client";

import { settingRaw } from "@/lib/settings/runtime";
import type { SyntheticFilter } from "@/lib/synthetic";

import { loadInsightRows, type InsightRange } from "./queries";
import {
  computeProviderReliability,
  computeSavingsReport,
  computeShadowComparison,
  computeTaskBandMix,
} from "./savings";

/** Routing switches shown on the admin page: values only, never secrets. */
export const ROUTING_SETTING_NAMES = [
  "ROUTING_QUALITY_MODE",
  "ROUTING_BANDIT_MODE",
  "ROUTING_DIFFICULTY_MODE",
  "ROUTING_QUALITY_ARTIFACT",
  "ROUTING_LIVE_SYNTHETIC",
] as const;

export function readRoutingSettings(read: (key: string) => string | undefined = settingRaw): Array<{ name: string; value: string }> {
  return ROUTING_SETTING_NAMES.map((name) => ({ name, value: read(name)?.trim() || "(unset)" }));
}

// ─────────────────────────────────────────────────────
// QUALITY MODEL ARTIFACT
// ─────────────────────────────────────────────────────

export const QUALITY_ARTIFACT_NAME = "quality-model";

export interface ArtifactSummary {
  name: string;
  version: number;
  trainedAt: string | null;
  updatedAt: string;
  gate: string | null;
  metrics: Array<{ key: string; value: string }>;
}

function pickScalarMetrics(metrics: unknown): Array<{ key: string; value: string }> {
  if (!metrics || typeof metrics !== "object") return [];
  const out: Array<{ key: string; value: string }> = [];
  const visit = (obj: Record<string, unknown>, prefix: string, depth: number) => {
    for (const [key, value] of Object.entries(obj)) {
      if (key === "previous" || key === "reasons") continue;
      const path = prefix ? `${prefix}.${key}` : key;
      if (typeof value === "number") out.push({ key: path, value: Number.isInteger(value) ? String(value) : value.toFixed(4) });
      else if (typeof value === "string" || typeof value === "boolean") out.push({ key: path, value: String(value) });
      else if (value && typeof value === "object" && !Array.isArray(value) && depth < 2) {
        visit(value as Record<string, unknown>, path, depth + 1);
      }
      if (out.length >= 40) return;
    }
  };
  visit(metrics as Record<string, unknown>, "", 0);
  return out;
}

function findString(obj: unknown, keys: string[]): string | null {
  if (!obj || typeof obj !== "object") return null;
  const record = obj as Record<string, unknown>;
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string") return value;
    if (typeof value === "boolean") return value ? "passed" : "failed";
    if (value && typeof value === "object") {
      const nested = value as Record<string, unknown>;
      if (typeof nested.passed === "boolean") return nested.passed ? "passed" : "failed";
      if (typeof nested.result === "string") return nested.result;
    }
  }
  return null;
}

export function summarizeArtifact(row: {
  name: string;
  version: number;
  metrics: unknown;
  payload?: unknown;
  updatedAt: Date;
}): ArtifactSummary {
  return {
    name: row.name,
    version: row.version,
    trainedAt:
      findString(row.payload, ["trainedAt", "trained_at"]) ??
      findString(row.metrics, ["trainedAt", "trained_at"]),
    updatedAt: row.updatedAt.toISOString(),
    gate: findString(row.metrics, ["gate", "gatePassed", "gate_passed", "passed"]),
    metrics: pickScalarMetrics(row.metrics),
  };
}

export async function loadQualityArtifacts(prisma: PrismaClient): Promise<{
  live: ArtifactSummary | null;
  history: ArtifactSummary[];
}> {
  const rows = await prisma.routingArtifact.findMany({
    where: { name: { startsWith: QUALITY_ARTIFACT_NAME } },
    select: { name: true, version: true, metrics: true, payload: true, updatedAt: true },
  });
  const live = rows.find((r) => r.name === QUALITY_ARTIFACT_NAME);
  return {
    live: live ? summarizeArtifact(live) : null,
    history: rows
      .filter((r) => r.name.startsWith(`${QUALITY_ARTIFACT_NAME}@v`))
      .map(summarizeArtifact)
      .sort((a, b) => b.version - a.version),
  };
}

// ─────────────────────────────────────────────────────
// PRICING SYNC + MODEL HOLDS
// ─────────────────────────────────────────────────────

export async function loadPricingSyncStatus(prisma: PrismaClient) {
  const providers = await prisma.provider.findMany({
    orderBy: { name: "asc" },
    select: {
      name: true,
      lastPricingSyncAt: true,
      pricingSyncs: {
        orderBy: { startedAt: "desc" },
        take: 1,
        select: { status: true, startedAt: true, completedAt: true, modelsSynced: true, pricesUpdated: true, triggeredBy: true },
      },
    },
  });
  return providers.map((p) => ({
    provider: p.name,
    lastPricingSyncAt: p.lastPricingSyncAt?.toISOString() ?? null,
    latest: p.pricingSyncs[0]
      ? {
          ...p.pricingSyncs[0],
          startedAt: p.pricingSyncs[0].startedAt.toISOString(),
          completedAt: p.pricingSyncs[0].completedAt?.toISOString() ?? null,
        }
      : null,
  }));
}

export async function loadUnavailableModels(prisma: PrismaClient) {
  const models = await prisma.model.findMany({
    where: { unavailableAt: { not: null } },
    orderBy: { unavailableAt: "desc" },
    select: {
      modelIdentifier: true,
      displayName: true,
      unavailableAt: true,
      unavailableReason: true,
      provider: { select: { name: true } },
    },
  });
  return models.map((m) => ({
    provider: m.provider.name,
    model: m.displayName,
    modelIdentifier: m.modelIdentifier,
    since: m.unavailableAt!.toISOString(),
    reason: m.unavailableReason,
  }));
}

export async function loadQualityPriorSummary(prisma: PrismaClient) {
  const agg = await prisma.modelQualityPrior.aggregate({ _count: { _all: true }, _max: { updatedAt: true } });
  return { rows: agg._count._all, lastUpdated: agg._max.updatedAt?.toISOString() ?? null };
}

// ─────────────────────────────────────────────────────
// FULL ADMIN REPORT
// ─────────────────────────────────────────────────────

export async function loadRoutingInsights(
  prisma: PrismaClient,
  range: InsightRange,
  synthetic: SyntheticFilter,
) {
  const [{ rows, truncated }, artifacts, pricing, holds, priors] = await Promise.all([
    loadInsightRows(prisma, { kind: "platform" }, range, synthetic, { withAttempts: true }),
    loadQualityArtifacts(prisma),
    loadPricingSyncStatus(prisma),
    loadUnavailableModels(prisma),
    loadQualityPriorSummary(prisma),
  ]);

  const report = computeSavingsReport(rows, range.from, range.to);

  return {
    range: { from: range.from.toISOString(), to: range.to.toISOString() },
    synthetic,
    rowLimitReached: truncated,
    settings: readRoutingSettings(),
    artifacts,
    // Eval runs are written to local report files, not the database; the
    // page never reads local files at runtime.
    evalRun: null as null,
    qualityPriors: priors,
    totals: report.totals,
    quality: report.quality,
    byProvider: report.byProvider,
    providerReliability: computeProviderReliability(rows),
    taskBandMix: computeTaskBandMix(rows),
    shadow: computeShadowComparison(rows),
    pricing,
    holds,
  };
}

export type RoutingInsights = Awaited<ReturnType<typeof loadRoutingInsights>>;
