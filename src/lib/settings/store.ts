/**
 * Attentra — Console settings store (admin console)
 *
 * Loads AppSetting overrides into the in-memory cache (runtime.ts), saves
 * and resets them, and validates values against the registry.
 */

import type { PrismaClient } from "@prisma/client";

import { getSettingDefinition, SETTINGS } from "./registry";
import {
  clearOverrides,
  currentOverrides,
  overridesLoadedAt,
  replaceOverrides,
  settingRaw,
  settingSource,
} from "./runtime";

export const SETTINGS_CACHE_TTL_MS = 30_000;
/** After a failed read, keep the last good overrides this long, then use env. */
export const SETTINGS_STALE_LIMIT_MS = 5 * 60_000;

let inflight: Promise<void> | null = null;

/**
 * Refresh the override cache when it is older than 30 seconds.
 * Never throws: a failed read keeps recent overrides, and after the stale
 * limit falls back to env vars and code defaults.
 */
export async function refreshSettings(prisma: PrismaClient, options: { force?: boolean } = {}): Promise<void> {
  const age = Date.now() - overridesLoadedAt();
  if (!options.force && overridesLoadedAt() > 0 && age < SETTINGS_CACHE_TTL_MS) return;
  if (inflight) return inflight;

  inflight = (async () => {
    try {
      const rows = await prisma.appSetting.findMany({ select: { key: true, value: true } });
      const next = new Map<string, string>();
      for (const row of rows) {
        // Only registry keys can ever take effect.
        if (!getSettingDefinition(row.key)) continue;
        if (typeof row.value === "string") next.set(row.key, row.value);
      }
      replaceOverrides(next);
    } catch {
      if (overridesLoadedAt() > 0 && Date.now() - overridesLoadedAt() > SETTINGS_STALE_LIMIT_MS) {
        clearOverrides();
      }
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

export function invalidateSettings(): void {
  clearOverrides();
}

// ─────────────────────────────────────────────────────
// VALIDATION
// ─────────────────────────────────────────────────────

export type ValidationResult = { ok: true; value: string } | { ok: false; error: string };

const LIST_ITEM = /^[a-z0-9][a-z0-9._:/-]*$/i;

/**
 * Validate a submitted value for a registry key. Returns the normalised
 * raw string to store. Unknown keys are rejected.
 */
export function validateSettingValue(
  key: string,
  input: unknown,
  context: { activeModelIdentifiers?: string[]; providerNames?: string[] } = {},
): ValidationResult {
  const def = getSettingDefinition(key);
  if (!def) return { ok: false, error: "Unknown setting" };
  if (typeof input !== "string" && typeof input !== "number") return { ok: false, error: "Value must be text or a number" };
  const raw = String(input).trim();
  if (raw.length > 2000) return { ok: false, error: "Value is too long" };

  switch (def.type) {
    case "enum":
      return def.options.some((o) => o.value === raw)
        ? { ok: true, value: raw }
        : { ok: false, error: `Must be one of: ${def.options.map((o) => o.value).join(", ")}` };
    case "number": {
      if (raw === "") return { ok: false, error: "Enter a number" };
      const n = Number(raw);
      if (!Number.isFinite(n)) return { ok: false, error: "Enter a number" };
      if (def.integer && !Number.isInteger(n)) return { ok: false, error: "Enter a whole number" };
      if (n < def.min || n > def.max) return { ok: false, error: `Must be between ${def.min} and ${def.max}` };
      return { ok: true, value: String(n) };
    }
    case "model": {
      if (!LIST_ITEM.test(raw)) return { ok: false, error: "Pick a model" };
      if (context.activeModelIdentifiers && !context.activeModelIdentifiers.includes(raw)) {
        return { ok: false, error: "Pick an active model" };
      }
      return { ok: true, value: raw };
    }
    case "providers":
    case "models": {
      const items = raw
        .split(",")
        .map((p) => p.trim())
        .filter(Boolean);
      if (items.some((p) => !LIST_ITEM.test(p))) return { ok: false, error: "Use comma-separated names (letters, digits, . _ - / :)" };
      if (def.type === "providers" && context.providerNames) {
        const known = context.providerNames.map((p) => p.toLowerCase());
        const unknown = items.filter((p) => !known.includes(p.toLowerCase()));
        if (unknown.length) return { ok: false, error: `Unknown provider: ${unknown.join(", ")}` };
      }
      return { ok: true, value: [...new Set(items)].join(",") };
    }
  }
}

// ─────────────────────────────────────────────────────
// READ / WRITE
// ─────────────────────────────────────────────────────

export interface EffectiveSetting {
  key: string;
  value: string;
  source: "console" | "env" | "default";
  envValue: string | null;
}

/** Effective value and source for every registry key (call refresh first). */
export function effectiveSettings(): EffectiveSetting[] {
  return SETTINGS.map((def) => {
    const raw = settingRaw(def.key);
    const env = process.env[def.key];
    return {
      key: def.key,
      value: raw !== undefined && raw.trim() !== "" ? raw : def.defaultLabel,
      source: settingSource(def.key),
      envValue: env !== undefined && env.trim() !== "" ? env : null,
    };
  });
}

export function overriddenKeys(): string[] {
  return [...currentOverrides().keys()];
}

export async function saveSetting(prisma: PrismaClient, key: string, value: string, userId: string): Promise<void> {
  await prisma.appSetting.upsert({
    where: { key },
    create: { key, value, updatedBy: userId },
    update: { value, updatedBy: userId },
  });
  invalidateSettings();
  await refreshSettings(prisma, { force: true });
}

export async function resetSetting(prisma: PrismaClient, key: string): Promise<void> {
  await prisma.appSetting.deleteMany({ where: { key } });
  invalidateSettings();
  await refreshSettings(prisma, { force: true });
}
