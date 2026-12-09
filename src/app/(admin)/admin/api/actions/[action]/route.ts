import { NextRequest, NextResponse } from "next/server";

import { prisma } from "@/lib/prisma";
import { ACTIONS } from "@/lib/admin/actions";
import { confirmationOk } from "@/lib/admin/confirm";
import { isBootstrapEmail, needsStepUp, resetFactor, revokeAllSessions } from "@/lib/admin/core";
import {
  clearModelHold,
  databaseStatus,
  deleteSyntheticData,
  rollbackQualityModel,
  RollbackError,
  runCatalogSyncOnly,
  runPricingAndCatalogSync,
  setModelActive,
  syncCooldown,
  syntheticCounts,
} from "@/lib/admin/maintenance";
import { audit, errorJson, guardAdminApi, notFoundJson } from "@/lib/admin/request";
import { refreshSettings, invalidateSettings } from "@/lib/settings/store";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

interface Context {
  params: { action: string };
}

const str = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : "");

export async function POST(request: NextRequest, { params }: Context) {
  const spec = ACTIONS[params.action];
  // Unknown actions look exactly like a missing page.
  const guard = await guardAdminApi({ rateLimit: true, bootstrapOnly: spec?.bootstrapOnly });
  if (guard.response) return guard.response;
  if (!spec) return notFoundJson();
  const { ctx } = guard;

  let body: Record<string, unknown> = {};
  try {
    body = ((await request.json()) as Record<string, unknown>) ?? {};
  } catch {
    body = {};
  }

  if (!confirmationOk(spec.level, body, spec.phrase ?? params.action)) {
    return errorJson(409, "CONFIRMATION_REQUIRED", spec.phrase ? `Type "${spec.phrase}" to confirm.` : "Confirm this action.", {
      risk: { level: spec.level, warnings: [spec.label], phrase: spec.phrase ?? params.action },
    });
  }
  if (spec.level === "dangerous" && needsStepUp(ctx.session)) {
    return errorJson(428, "STEP_UP_REQUIRED", "Enter a fresh 6-digit code to continue.", { stepUp: true });
  }

  const done = async (result: unknown, entry: { target?: string; before?: unknown; after?: unknown } = {}) => {
    await audit(ctx, { action: `action.${params.action}`, ...entry, after: entry.after ?? result });
    return NextResponse.json({ success: true, result });
  };

  try {
    switch (params.action) {
      case "price-sync":
      case "catalog-sync": {
        const wait = await syncCooldown(prisma);
        if (wait) return errorJson(429, "COOLDOWN", `A sync ran recently. Try again after ${wait.toISOString().slice(11, 16)} UTC.`);
        await refreshSettings(prisma);
        if (params.action === "price-sync") return done(await runPricingAndCatalogSync(prisma));
        return done({ catalog: await runCatalogSyncOnly(prisma) });
      }
      case "db-status":
        return NextResponse.json({ success: true, result: await databaseStatus(prisma) });
      case "reload-settings":
        invalidateSettings();
        await refreshSettings(prisma, { force: true });
        return done({ reloaded: true });
      case "model-active": {
        const changed = await setModelActive(prisma, str(body.modelId), body.active === true);
        if (!changed) return errorJson(404, "MODEL_NOT_FOUND", "Model not found.");
        return done(changed, { target: changed.modelIdentifier, before: { active: changed.before }, after: { active: changed.after } });
      }
      case "clear-hold": {
        const changed = await clearModelHold(prisma, str(body.modelId));
        if (!changed) return errorJson(404, "MODEL_NOT_FOUND", "Model not found.");
        return done(changed, { target: changed.modelIdentifier, before: changed.before, after: { unavailableAt: null } });
      }
      case "quality-rollback": {
        const version = Number(body.version);
        if (!Number.isInteger(version) || version < 1) return errorJson(400, "INVALID_VERSION", "Pick a version.");
        const result = await rollbackQualityModel(prisma, version);
        return done(result, { target: "quality-model", before: { version: result.from }, after: { version: result.newVersion, restored: version } });
      }
      case "synthetic-counts":
        return NextResponse.json({ success: true, result: await syntheticCounts(prisma) });
      case "synthetic-delete": {
        const before = await syntheticCounts(prisma);
        const deleted = await deleteSyntheticData(prisma);
        return done(deleted, { target: "syn_*", before, after: deleted });
      }
      case "admin-add": {
        const email = str(body.email).toLowerCase();
        const user = await prisma.user.findUnique({ where: { email }, select: { id: true } });
        if (!user) return errorJson(404, "USER_NOT_FOUND", "No user with that email has signed in to Attentra yet.");
        await prisma.platformAdmin.upsert({ where: { userId: user.id }, create: { userId: user.id, addedBy: ctx.userId }, update: {} });
        return done({ added: email }, { target: email });
      }
      case "admin-remove": {
        const email = str(body.email).toLowerCase();
        if (isBootstrapEmail(email)) return errorJson(400, "BOOTSTRAP_ADMIN", "Bootstrap admins are managed with ADMIN_EMAILS.");
        const user = await prisma.user.findUnique({ where: { email }, select: { id: true } });
        if (!user) return errorJson(404, "USER_NOT_FOUND", "User not found.");
        await prisma.platformAdmin.deleteMany({ where: { userId: user.id } });
        await revokeAllSessions(prisma, user.id);
        return done({ removed: email }, { target: email });
      }
      case "factor-reset": {
        const email = str(body.email).toLowerCase();
        const user = await prisma.user.findUnique({ where: { email }, select: { id: true } });
        if (!user) return errorJson(404, "USER_NOT_FOUND", "User not found.");
        await resetFactor(prisma, user.id);
        return done({ reset: email }, { target: email });
      }
      case "sessions-revoke-user": {
        const email = str(body.email).toLowerCase();
        const user = await prisma.user.findUnique({ where: { email }, select: { id: true } });
        if (!user) return errorJson(404, "USER_NOT_FOUND", "User not found.");
        const revoked = await revokeAllSessions(prisma, user.id);
        return done({ revoked }, { target: email });
      }
      default:
        return notFoundJson();
    }
  } catch (error) {
    if (error instanceof RollbackError) return errorJson(400, "ROLLBACK_FAILED", error.message);
    console.error(`[admin-action] ${params.action} failed:`, error instanceof Error ? error.message : "unknown");
    await audit(ctx, { action: `action.${params.action}.failed`, note: error instanceof Error ? error.message.slice(0, 300) : null });
    return errorJson(500, "ACTION_FAILED", "The action failed. Details are in the server log.");
  }
}
