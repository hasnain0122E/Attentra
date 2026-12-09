/**
 * Attentra — Savings report response builder (Phase 12)
 *
 * Shared by the business and consumer savings-report routes. The caller
 * has already authorised the scope from the server session.
 */

import { NextResponse } from "next/server";
import type { PrismaClient } from "@prisma/client";

import {
  loadInsightRows,
  parseInsightRange,
  parseSyntheticParam,
  resolveBaselineLabel,
  type InsightScope,
} from "./queries";
import { computeSavingsReport, toCsv } from "./savings";
import { refreshSettings } from "@/lib/settings/store";

export function errorJson(status: number, code: string, message: string) {
  return NextResponse.json({ success: false, error: { code, message } }, { status });
}

export async function savingsReportResponse(
  prisma: PrismaClient,
  scope: InsightScope,
  params: URLSearchParams,
): Promise<NextResponse> {
  await refreshSettings(prisma);
  const parsed = parseInsightRange(params);
  if (!parsed.success) return errorJson(400, "INVALID_DATE_RANGE", parsed.error);

  const synthetic = parseSyntheticParam(params.get("synthetic"));
  const { range } = parsed;
  const { rows, truncated } = await loadInsightRows(prisma, scope, range, synthetic);

  if (params.get("format") === "csv") {
    const name = `attentra-requests-${range.from.toISOString().slice(0, 10)}-to-${range.to.toISOString().slice(0, 10)}.csv`;
    return new NextResponse(toCsv(rows), {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${name}"`,
        "Cache-Control": "no-store",
      },
    });
  }

  return NextResponse.json({
    success: true,
    data: {
      range: { from: range.from.toISOString(), to: range.to.toISOString() },
      synthetic,
      baselineModel: await resolveBaselineLabel(prisma, scope),
      rowLimitReached: truncated,
      ...computeSavingsReport(rows, range.from, range.to),
    },
  });
}
