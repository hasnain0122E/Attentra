import { NextRequest, NextResponse } from "next/server";

import { prisma } from "@/lib/prisma";
import { loadPlatformAnalysis } from "@/lib/admin/analysis";
import { listModels } from "@/lib/admin/maintenance";
import { toCsvTable } from "@/lib/admin/csv";
import { audit, errorJson, guardAdminApi } from "@/lib/admin/request";
import { parseInsightRange } from "@/lib/insights/queries";
import { parseSyntheticFilter } from "@/lib/synthetic";

export const dynamic = "force-dynamic";

const TABLES = ["users", "businesses", "models", "providers", "signups", "daily", "catalog"] as const;

/** CSV export of one console table. GET ?table=users&days=30&synthetic=exclude */
export async function GET(request: NextRequest) {
  const guard = await guardAdminApi({ rateLimit: true });
  if (guard.response) return guard.response;

  const params = request.nextUrl.searchParams;
  const table = params.get("table") as (typeof TABLES)[number];
  if (!TABLES.includes(table)) return errorJson(400, "UNKNOWN_TABLE", "Unknown table.");

  let csv: string;
  if (table === "catalog") {
    const models = await listModels(prisma);
    csv = toCsvTable(
      ["provider", "model", "tier", "active", "input_per_1k", "output_per_1k", "on_hold", "hold_reason", "last_price_change"],
      models.map((m) => [m.provider, m.modelIdentifier, m.tier, m.active, m.inputPricePer1k, m.outputPricePer1k, !!m.hold, m.hold?.reason, m.lastPriceChange]),
    );
  } else {
    const parsed = parseInsightRange(params);
    if (!parsed.success) return errorJson(400, "INVALID_DATE_RANGE", parsed.error);
    const data = await loadPlatformAnalysis(prisma, parsed.range, parseSyntheticFilter(params.get("synthetic") ?? undefined, "exclude"));
    const leader = (rows: typeof data.topUsers) =>
      toCsvTable(["id", "name", "detail", "requests", "spend_usd", "saved_usd", "error_rate"], rows.map((r) => [r.id, r.name, r.detail, r.requests, r.spend, r.saved, r.errorRate]));
    const mix = (rows: typeof data.byModel) =>
      toCsvTable(["name", "requests", "request_share", "cost_usd", "cost_share"], rows.map((r) => [r.label, r.requests, r.requestShare, r.cost, r.costShare]));
    csv =
      table === "users" ? leader(data.topUsers)
      : table === "businesses" ? leader(data.topBusinesses)
      : table === "models" ? mix(data.byModel)
      : table === "providers" ? mix(data.byProvider)
      : table === "signups" ? toCsvTable(["date", "signups"], data.signups.map((s) => [s.date, s.signups]))
      : toCsvTable(["date", "requests", "spend_usd"], data.daily.map((d) => [d.date, d.requests, d.spend]));
  }

  await audit(guard.ctx, { action: "export.csv", target: table });
  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="attentra-admin-${table}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
