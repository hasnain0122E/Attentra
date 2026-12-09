import { NextRequest } from "next/server";

import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { errorJson, savingsReportResponse } from "@/lib/insights/report-response";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: { businessId: string };
}

/**
 * Savings report for one business. Membership is checked against the
 * session user in the database; the businessId in the URL is never trusted.
 */
export async function GET(request: NextRequest, context: RouteContext) {
  try {
    const session = await auth();
    const userId = session?.user?.id;
    if (!userId) return errorJson(401, "UNAUTHENTICATED", "Sign in to view this report");

    const businessId = context.params.businessId?.trim();
    if (!businessId) return errorJson(400, "INVALID_BUSINESS_ID", "Business ID is required");

    const membership = await prisma.membership.findUnique({
      where: { userId_businessId: { userId, businessId } },
      select: { id: true },
    });
    if (!membership) return errorJson(403, "BUSINESS_ACCESS_DENIED", "You do not have access to this business");

    return await savingsReportResponse(prisma, { kind: "business", businessId }, request.nextUrl.searchParams);
  } catch (error) {
    console.error("[savings-report] Failed to load business report", error);
    return errorJson(500, "SAVINGS_REPORT_ERROR", "Unable to load the savings report");
  }
}
