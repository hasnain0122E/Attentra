/**
 * Attentra — Admin access and routing-insights data (Phase 12)
 *
 * Admins are the emails listed in ADMIN_EMAILS (comma-separated,
 * case-insensitive). Empty or unset means nobody is an admin.
 */

import type { PrismaClient } from "@prisma/client";

import { notFound } from "next/navigation";

import { auth } from "@/auth";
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

export function parseAdminEmails(raw: string | undefined): Set<string> {
  return new Set(
    (raw ?? "")
      .split(",")
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean),
  );
}

export function isAdminEmail(email: string | null | undefined, raw = process.env.ADMIN_EMAILS): boolean {
  if (!email) return false;
  return parseAdminEmails(raw).has(email.trim().toLowerCase());
}

/**
 * The signed-in admin's email, or null for anyone else (signed out
 * included). Callers turn null into a 404 so the page's existence is not
 * revealed.
 */
export async function getAdminEmail(): Promise<string | null> {
  const session = await auth();
  const email = session?.user?.email ?? null;
  return isAdminEmail(email) ? email : null;
}

/** Page guard: a 404 for anyone who is not an admin. */
export async function requireAdminOrNotFound(): Promise<string> {
  const email = await getAdminEmail();
  if (!email) notFound();
  return email;
}

export function readRoutingSettings(env: NodeJS.ProcessEnv = process.env): Array<{ name: string; value: string }> {
  return ROUTING_SETTING_NAMES.map((name) => ({ name, value: env[name]?.trim() || "(unset)" }));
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
