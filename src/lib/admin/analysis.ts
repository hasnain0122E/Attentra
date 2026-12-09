/**
 * Attentra — Platform-wide analysis for the admin console (all users).
 *
 * Built on the Phase 12 insight rows; adds per-user / per-business
 * leaderboards, daily requests and spend, and signups per day.
 */

import type { PrismaClient } from "@prisma/client";

import type { SyntheticFilter } from "@/lib/synthetic";
import { loadInsightRows, type InsightRange } from "@/lib/insights/queries";
import {
  computeProviderReliability,
  computeSavingsReport,
  computeShadowComparison,
  computeTaskBandMix,
  dayRange,
  isAnswered,
  isCompared,
  ratio,
  type InsightRow,
} from "@/lib/insights/savings";

export interface LeaderRow {
  id: string;
  name: string;
  detail: string;
  requests: number;
  spend: number;
  saved: number;
  errorRate: number;
}

export function leaderboard(
  rows: InsightRow[],
  keyOf: (row: InsightRow) => string | null | undefined,
  names: Map<string, { name: string; detail: string }>,
  limit = 50,
): LeaderRow[] {
  const groups = new Map<string, { requests: number; spend: number; saved: number; errors: number }>();
  for (const row of rows) {
    const key = keyOf(row);
    if (!key) continue;
    const g = groups.get(key) ?? { requests: 0, spend: 0, saved: 0, errors: 0 };
    g.requests += 1;
    g.spend += row.actualCost ?? 0;
    if (isCompared(row)) g.saved += row.baselineCost! - row.actualCost!;
    if (!isAnswered(row)) g.errors += 1;
    groups.set(key, g);
  }
  return [...groups.entries()]
    .map(([id, g]) => ({
      id,
      name: names.get(id)?.name ?? id,
      detail: names.get(id)?.detail ?? "",
      requests: g.requests,
      spend: Number(g.spend.toFixed(8)),
      saved: Number(g.saved.toFixed(8)),
      errorRate: ratio(g.errors, g.requests),
    }))
    .sort((a, b) => b.requests - a.requests || b.spend - a.spend)
    .slice(0, limit);
}

export function dailyRequestsAndSpend(rows: InsightRow[], from: Date, to: Date) {
  const days = new Map(dayRange(from, to).map((d) => [d, { date: d, requests: 0, spend: 0 }]));
  for (const row of rows) {
    const point = days.get(row.createdAt.toISOString().slice(0, 10));
    if (!point) continue;
    point.requests += 1;
    point.spend += row.actualCost ?? 0;
  }
  return [...days.values()].map((p) => ({ ...p, spend: Number(p.spend.toFixed(8)) }));
}

export async function signupsPerDay(prisma: PrismaClient, range: InsightRange) {
  const users = await prisma.user.findMany({
    where: { createdAt: { gte: range.from, lte: range.to } },
    select: { createdAt: true },
  });
  const days = new Map(dayRange(range.from, range.to).map((d) => [d, 0]));
  for (const u of users) {
    const key = u.createdAt.toISOString().slice(0, 10);
    if (days.has(key)) days.set(key, days.get(key)! + 1);
  }
  return [...days.entries()].map(([date, signups]) => ({ date, signups }));
}

async function nameMaps(prisma: PrismaClient, rows: InsightRow[]) {
  const userIds = [...new Set(rows.map((r) => r.userId).filter((v): v is string => !!v))];
  const businessIds = [...new Set(rows.map((r) => r.businessId).filter((v): v is string => !!v))];
  const [users, businesses] = await Promise.all([
    userIds.length
      ? prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true, email: true } })
      : Promise.resolve([]),
    businessIds.length
      ? prisma.business.findMany({
          where: { id: { in: businessIds } },
          select: { id: true, name: true, _count: { select: { memberships: true } } },
        })
      : Promise.resolve([]),
  ]);
  return {
    users: new Map(users.map((u) => [u.id, { name: u.name ?? u.email, detail: u.email }])),
    businesses: new Map(businesses.map((b) => [b.id, { name: b.name, detail: `${b._count.memberships} members` }])),
  };
}

export async function loadPlatformAnalysis(prisma: PrismaClient, range: InsightRange, synthetic: SyntheticFilter) {
  const [{ rows, truncated }, signups] = await Promise.all([
    loadInsightRows(prisma, { kind: "platform" }, range, synthetic),
    signupsPerDay(prisma, range),
  ]);
  const report = computeSavingsReport(rows, range.from, range.to);
  const names = await nameMaps(prisma, rows);

  const activeUsers = new Set(rows.map((r) => r.userId).filter(Boolean)).size;
  const activeBusinesses = new Set(rows.map((r) => r.businessId).filter(Boolean)).size;

  return {
    range: { from: range.from.toISOString(), to: range.to.toISOString() },
    synthetic,
    rowLimitReached: truncated,
    totals: {
      ...report.totals,
      activeUsers,
      activeBusinesses,
      goodAnswerRate: ratio(report.quality.goodAnswers, report.totals.requestCount),
    },
    quality: report.quality,
    daily: dailyRequestsAndSpend(rows, range.from, range.to),
    byModel: report.byModel,
    byProvider: report.byProvider,
    providerReliability: computeProviderReliability(rows),
    taskBandMix: computeTaskBandMix(rows),
    shadow: computeShadowComparison(rows),
    topUsers: leaderboard(rows, (r) => r.userId, names.users),
    topBusinesses: leaderboard(rows, (r) => r.businessId, names.businesses),
    signups,
  };
}

export type PlatformAnalysis = Awaited<ReturnType<typeof loadPlatformAnalysis>>;
