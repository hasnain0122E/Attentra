import { NextRequest } from "next/server";

import { prisma } from "@/lib/prisma";
import { guardAdminApi, notFoundJson } from "@/lib/admin/request";
import { savingsReportResponse } from "@/lib/insights/report-response";

export const dynamic = "force-dynamic";

interface Context {
  params: { kind: string; id: string };
}

/** Drill-down: one user's personal requests or one business's requests. */
export async function GET(request: NextRequest, { params }: Context) {
  const guard = await guardAdminApi();
  if (guard.response) return guard.response;
  if (params.kind === "user") {
    return savingsReportResponse(prisma, { kind: "consumer", userId: params.id }, request.nextUrl.searchParams);
  }
  if (params.kind === "business") {
    return savingsReportResponse(prisma, { kind: "business", businessId: params.id }, request.nextUrl.searchParams);
  }
  return notFoundJson();
}
