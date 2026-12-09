/**
 * Attentra — Internal Pricing Sync API Route
 *
 * POST /api/internal/pricing-sync  — manual invocation
 * GET  /api/internal/pricing-sync  — Vercel Cron (vercel.json crons send GET)
 *
 * Secured by CRON_SECRET environment variable.
 *
 * Architecture: Deployment-compatible scheduler.
 * Vercel cron → GET/POST this route with Authorization: Bearer <CRON_SECRET>
 */

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { syncAllPricing } from "@/lib/pricing/sync-service";
import { syncAllCatalogs } from "@/lib/catalog/sync";
import { refreshSettings } from "@/lib/settings/store";

export const dynamic = "force-dynamic";
// Pricing pages plus three model listings can take longer than the default.
export const maxDuration = 120;

async function handlePricingSync(request: NextRequest) {
  // Verify authorization
  const authHeader = request.headers.get("authorization");
  const cronSecret = process.env.CRON_SECRET;

  if (cronSecret && authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json(
      { error: "Unauthorized" },
      { status: 401 }
    );
  }

  await refreshSettings(prisma);

  try {
    const results = await syncAllPricing(prisma, "cron");

    // Then refresh availability from the providers' model listings: models
    // that left a listing are deactivated, held models stay out. Pricing
    // must run first (spec order). A failed listing writes nothing.
    let catalog: Awaited<ReturnType<typeof syncAllCatalogs>> = [];
    try {
      catalog = await syncAllCatalogs(prisma);
    } catch (error) {
      console.error(
        "[pricing-sync-cron] Catalog sync failed:",
        error instanceof Error ? error.message : "unknown"
      );
    }

    const totalModelsSynced = results.reduce((sum, r) => sum + r.modelsSynced, 0);
    const totalPricesUpdated = results.reduce((sum, r) => sum + r.pricesUpdated, 0);
    const hasFailures = results.some((r) => r.status === "FAILED");

    return NextResponse.json({
      success: !hasFailures,
      providers: results.map((r) => ({
        provider: r.providerName,
        status: r.status,
        modelsSynced: r.modelsSynced,
        pricesUpdated: r.pricesUpdated,
        error: r.error ?? null,
      })),
      catalog: catalog.map((c) => ({
        provider: c.providerName,
        status: c.status,
        discovered: c.discovered,
        deactivated: c.deactivated,
        error: c.error ?? null,
      })),
      summary: {
        totalModelsSynced,
        totalPricesUpdated,
        providersProcessed: results.length,
      },
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    console.error("[pricing-sync-cron] Failed:", message);

    return NextResponse.json(
      { error: message, success: false },
      { status: 500 }
    );
  }
}

// Vercel Cron Jobs send GET requests; manual invocations use POST.
export async function GET(request: NextRequest) {
  return handlePricingSync(request);
}

export async function POST(request: NextRequest) {
  return handlePricingSync(request);
}
