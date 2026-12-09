import { NextRequest, NextResponse } from "next/server";

import { prisma } from "@/lib/prisma";
import { confirmationOk } from "@/lib/admin/confirm";
import { needsStepUp } from "@/lib/admin/core";
import { audit, errorJson, guardAdminApi } from "@/lib/admin/request";
import { loadSettingsContext } from "@/lib/admin/settings-context";
import { assessChange } from "@/lib/settings/danger";
import { isEditableSetting } from "@/lib/settings/registry";
import { settingRaw, settingSource } from "@/lib/settings/runtime";
import { refreshSettings, resetSetting, saveSetting, validateSettingValue } from "@/lib/settings/store";

export const dynamic = "force-dynamic";

/**
 * Save or reset one console setting.
 * Body: { key, value } or { key, reset: true }, plus confirmed / confirmText.
 * Sensitive changes need confirmed; dangerous ones need the key typed and a
 * fresh 6-digit code.
 */
export async function POST(request: NextRequest) {
  const guard = await guardAdminApi({ rateLimit: true });
  if (guard.response) return guard.response;
  const { ctx } = guard;

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return errorJson(400, "INVALID_BODY", "Send JSON.");
  }

  const key = typeof body.key === "string" ? body.key : "";
  if (!isEditableSetting(key)) return errorJson(400, "UNKNOWN_SETTING", "That setting can't be edited here.");

  await refreshSettings(prisma, { force: true });
  const settingsContext = await loadSettingsContext(prisma);
  const reset = body.reset === true;

  let value: string | null = null;
  if (!reset) {
    const validated = validateSettingValue(key, body.value, {
      activeModelIdentifiers: settingsContext.models.map((m) => m.identifier),
      providerNames: settingsContext.providerNames,
    });
    if (!validated.ok) return errorJson(400, "INVALID_VALUE", validated.error);
    value = validated.value;
  }

  const before = { value: settingRaw(key) ?? null, source: settingSource(key) };
  const risk = assessChange(key, value, {
    current: before.value ?? undefined,
    providerModels: settingsContext.providerModels,
    artifactGatePassed: settingsContext.artifactGatePassed,
  });

  if (!confirmationOk(risk.level, body, key)) {
    return errorJson(409, "CONFIRMATION_REQUIRED", "Confirm this change.", { risk: { ...risk, phrase: key } });
  }
  if (risk.level === "dangerous" && needsStepUp(ctx.session)) {
    return errorJson(428, "STEP_UP_REQUIRED", "Enter a fresh 6-digit code to continue.", { stepUp: true, risk: { ...risk, phrase: key } });
  }

  if (reset) await resetSetting(prisma, key);
  else await saveSetting(prisma, key, value!, ctx.userId);

  const after = { value: settingRaw(key) ?? null, source: settingSource(key) };
  await audit(ctx, { action: reset ? "setting.reset" : "setting.update", target: key, before, after, note: risk.level });
  return NextResponse.json({ success: true, key, after, risk });
}
