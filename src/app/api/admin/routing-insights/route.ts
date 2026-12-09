import { NextRequest, NextResponse } from "next/server";

import { prisma } from "@/lib/prisma";
import { getAdminEmail, loadRoutingInsights } from "@/lib/insights/admin";
import { parseInsightRange } from "@/lib/insights/queries";
import { parseSyntheticFilter } from "@/lib/synthetic";

export const dynamic = "force-dynamic";

/** Admin-only routing insights. Everyone else gets a plain 404. */
export async function GET(request: NextRequest) {
  if (!(await getAdminEmail())) {
    return NextResponse.json({ success: false, error: { code: "NOT_FOUND", message: "Not found" } }, { status: 404 });
  }

  const params = request.nextUrl.searchParams;
  const parsed = parseInsightRange(params);
  if (!parsed.success) {
    return NextResponse.json({ success: false, error: { code: "INVALID_DATE_RANGE", message: parsed.error } }, { status: 400 });
  }

  try {
    const data = await loadRoutingInsights(
      prisma,
      parsed.range,
      parseSyntheticFilter(params.get("synthetic") ?? undefined, "exclude"),
    );
    return NextResponse.json({ success: true, data });
  } catch (error) {
    console.error("[admin-routing] Failed to load insights", error);
    return NextResponse.json({ success: false, error: { code: "INSIGHTS_ERROR", message: "Unable to load routing insights" } }, { status: 500 });
  }
}
