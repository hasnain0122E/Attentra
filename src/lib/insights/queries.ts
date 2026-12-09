/**
 * Attentra — Insight queries (Phase 12)
 *
 * Loads recorded request rows for a scope (one business, one consumer, or
 * the whole platform for admins) and maps them to InsightRow. Read-only.
 *
 * The scope is always decided by the caller from the server session; this
 * module never takes a business or user id from the client unchecked.
 */

import type { Prisma, PrismaClient } from "@prisma/client";

import { SYNTHETIC_REQUEST_PREFIX, type SyntheticFilter } from "@/lib/synthetic";

import { complexityToBand, type Band, type InsightRow } from "./savings";
import { settingRaw } from "@/lib/settings/runtime";

// ─────────────────────────────────────────────────────
// DATE RANGE
// ─────────────────────────────────────────────────────

export const RANGE_PRESETS = [7, 30, 90] as const;
export const DEFAULT_RANGE_DAYS = 30;
/** Hard cap so one request can't load an unbounded history. */
export const MAX_RANGE_DAYS = 366;

export interface InsightRange {
  from: Date;
  to: Date;
}

export type RangeParse =
  | { success: true; range: InsightRange }
  | { success: false; error: string };

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Parse ?days=7|30|90 or ?from=&to= (ISO dates). Defaults to the last
 * 30 days. A bare YYYY-MM-DD `to` covers the whole of that UTC day.
 */
export function parseInsightRange(params: URLSearchParams, now = new Date()): RangeParse {
  const fromRaw = params.get("from");
  const toRaw = params.get("to");

  if (fromRaw || toRaw) {
    const from = fromRaw ? new Date(fromRaw) : new Date(now.getTime() - DEFAULT_RANGE_DAYS * DAY_MS);
    let to = toRaw ? new Date(toRaw) : now;
    if (Number.isNaN(from.getTime())) return { success: false, error: "Invalid 'from' date" };
    if (Number.isNaN(to.getTime())) return { success: false, error: "Invalid 'to' date" };
    if (toRaw && /^\d{4}-\d{2}-\d{2}$/.test(toRaw)) to = new Date(to.getTime() + DAY_MS - 1);
    if (from > to) return { success: false, error: "'from' date cannot be after 'to' date" };
    if (to.getTime() - from.getTime() > MAX_RANGE_DAYS * DAY_MS) {
      return { success: false, error: `Range cannot exceed ${MAX_RANGE_DAYS} days` };
    }
    return { success: true, range: { from, to } };
  }

  const daysRaw = params.get("days");
  const days = daysRaw ? Number(daysRaw) : DEFAULT_RANGE_DAYS;
  if (!(RANGE_PRESETS as readonly number[]).includes(days)) {
    return { success: false, error: "days must be 7, 30 or 90" };
  }
  return { success: true, range: { from: new Date(now.getTime() - days * DAY_MS), to: now } };
}

/** Business dashboards default to real traffic only. */
export function parseSyntheticParam(raw: string | null): SyntheticFilter {
  return raw === "include" || raw === "only" ? raw : "exclude";
}

// ─────────────────────────────────────────────────────
// SCOPE
// ─────────────────────────────────────────────────────

export type InsightScope =
  | { kind: "business"; businessId: string }
  | { kind: "consumer"; userId: string }
  | { kind: "platform" };

export function buildInsightWhere(
  scope: InsightScope,
  range: InsightRange,
  synthetic: SyntheticFilter,
): Prisma.RequestWhereInput {
  const where: Prisma.RequestWhereInput = {
    createdAt: { gte: range.from, lte: range.to },
    // Requests still in flight have no outcome yet.
    status: { not: "PENDING" },
  };

  if (scope.kind === "business") where.businessId = scope.businessId;
  if (scope.kind === "consumer") {
    where.userId = scope.userId;
    where.businessId = null;
  }

  if (synthetic === "exclude") where.NOT = { id: { startsWith: SYNTHETIC_REQUEST_PREFIX } };
  if (synthetic === "only") where.id = { startsWith: SYNTHETIC_REQUEST_PREFIX };

  return where;
}

// ─────────────────────────────────────────────────────
// ROW MAPPING
// ─────────────────────────────────────────────────────

const insightSelect = {
  id: true,
  userId: true,
  businessId: true,
  createdAt: true,
  status: true,
  response: true,
  taskType: true,
  complexity: true,
  actualCost: true,
  baselineCost: true,
  selectedModelId: true,
  selectedModel: {
    select: { displayName: true, provider: { select: { name: true } } },
  },
  routingDecision: {
    select: { selectedModelId: true, taskType: true, complexity: true, candidateModels: true },
  },
  outcome: {
    select: {
      rating: true,
      errored: true,
      fallbackUsed: true,
      truncated: true,
      contentFiltered: true,
      regenerated: true,
    },
  },
} satisfies Prisma.RequestSelect;

type InsightRecord = Prisma.RequestGetPayload<{ select: typeof insightSelect }>;

function toNumber(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function asBand(value: unknown): Band | null {
  return value === "easy" || value === "medium" || value === "hard" ? value : null;
}

/** Shadow picks recorded in RoutingDecision.candidateModels (additive JSON). */
export function readShadowDetails(candidateModels: unknown): {
  banditPickModelId: string | null;
  difficultyLegacyBand: Band | null;
  difficultyV2Band: Band | null;
} {
  const json = candidateModels && typeof candidateModels === "object" ? (candidateModels as Record<string, unknown>) : {};
  const bandit = json.bandit && typeof json.bandit === "object" ? (json.bandit as Record<string, unknown>) : null;
  const quality = json.quality && typeof json.quality === "object" ? (json.quality as Record<string, unknown>) : null;
  const difficulty =
    quality?.difficulty && typeof quality.difficulty === "object"
      ? (quality.difficulty as Record<string, unknown>)
      : null;
  return {
    banditPickModelId: typeof bandit?.pickedModelId === "string" ? bandit.pickedModelId : null,
    difficultyLegacyBand: asBand(difficulty?.legacyBand),
    difficultyV2Band: asBand(difficulty?.v2Band),
  };
}

export function toInsightRow(
  record: InsightRecord,
  attempts: InsightRow["attempts"] = [],
): InsightRow {
  const rd = record.routingDecision;
  return {
    id: record.id,
    createdAt: record.createdAt,
    status: record.status,
    userId: record.userId,
    businessId: record.businessId,
    emptyResponse: !record.response?.trim(),
    actualCost: toNumber(record.actualCost),
    baselineCost: toNumber(record.baselineCost),
    taskType: rd?.taskType ?? record.taskType ?? null,
    band: complexityToBand(rd?.complexity ?? record.complexity),
    modelId: record.selectedModelId,
    modelName: record.selectedModel?.displayName ?? null,
    providerName: record.selectedModel?.provider.name ?? null,
    routedModelId: rd?.selectedModelId ?? null,
    outcome: record.outcome,
    attempts,
    ...readShadowDetails(rd?.candidateModels),
  };
}

export interface LoadOptions {
  /** Load ExecutionAttempt rows (fallback rate, provider reliability). Default true. */
  withAttempts?: boolean;
}

/** Hard cap on rows per report; the report says when it was hit. */
export const MAX_ROWS = 20_000;

export async function loadInsightRows(
  prisma: PrismaClient,
  scope: InsightScope,
  range: InsightRange,
  synthetic: SyntheticFilter,
  options: LoadOptions = {},
): Promise<{ rows: InsightRow[]; truncated: boolean }> {
  const records = await prisma.request.findMany({
    where: buildInsightWhere(scope, range, synthetic),
    orderBy: { createdAt: "asc" },
    take: MAX_ROWS + 1,
    select: insightSelect,
  });

  const truncated = records.length > MAX_ROWS;
  const kept = truncated ? records.slice(0, MAX_ROWS) : records;

  const attemptsByRequest = new Map<string, InsightRow["attempts"]>();
  if (options.withAttempts !== false && kept.length > 0) {
    const ids = kept.map((r) => r.id);
    const providers = await prisma.provider.findMany({ select: { id: true, name: true } });
    const providerName = new Map(providers.map((p) => [p.id, p.name]));
    for (let i = 0; i < ids.length; i += 1000) {
      const attempts = await prisma.executionAttempt.findMany({
        where: { requestId: { in: ids.slice(i, i + 1000) } },
        select: { requestId: true, attemptNumber: true, modelId: true, providerId: true, success: true, errorCode: true },
      });
      for (const a of attempts) {
        const list = attemptsByRequest.get(a.requestId) ?? [];
        list.push({
          attemptNumber: a.attemptNumber,
          modelId: a.modelId,
          providerName: providerName.get(a.providerId) ?? a.providerId,
          success: a.success,
          errorCode: a.errorCode,
        });
        attemptsByRequest.set(a.requestId, list);
      }
    }
  }

  return {
    rows: kept.map((r) => toInsightRow(r, attemptsByRequest.get(r.id) ?? [])),
    truncated,
  };
}

// ─────────────────────────────────────────────────────
// BASELINE LABEL
// ─────────────────────────────────────────────────────

/** Display name of the model savings are compared against, if any. */
export async function resolveBaselineLabel(
  prisma: PrismaClient,
  scope: InsightScope,
): Promise<string | null> {
  if (scope.kind === "business") {
    const business = await prisma.business.findUnique({
      where: { id: scope.businessId },
      select: { baselineModel: { select: { displayName: true } } },
    });
    return business?.baselineModel?.displayName ?? null;
  }
  const identifier = settingRaw("CONSUMER_BASELINE_MODEL")?.trim();
  if (!identifier) return scope.kind === "platform" ? "each request's own baseline" : null;
  const model = await prisma.model.findFirst({
    where: { modelIdentifier: identifier },
    select: { displayName: true },
  });
  const name = model?.displayName ?? identifier;
  return scope.kind === "platform" ? `each request's own baseline (consumer: ${name})` : name;
}
