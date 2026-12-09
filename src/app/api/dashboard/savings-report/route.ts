import { NextRequest } from "next/server";

import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { errorJson, savingsReportResponse } from "@/lib/insights/report-response";

export const dynamic = "force-dynamic";

/** Savings report for the signed-in user's personal (non-business) requests. */
export async function GET(request: NextRequest) {
  try {
    const session = await auth();
    const userId = session?.user?.id;
    if (!userId) return errorJson(401, "UNAUTHENTICATED", "Sign in to view this report");

    return await savingsReportResponse(prisma, { kind: "consumer", userId }, request.nextUrl.searchParams);
  } catch (error) {
    console.error("[savings-report] Failed to load consumer report", error);
    return errorJson(500, "SAVINGS_REPORT_ERROR", "Unable to load the savings report");
  }
}
