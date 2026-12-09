import { readdirSync, statSync } from "fs";
import path from "path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { PrismaClient } from "@prisma/client";

import { compareMigrations, BUNDLED_MIGRATIONS, rollbackQualityModel, historyName, HISTORY_KEEP } from "@/lib/admin/maintenance";
import { confirmationOk } from "@/lib/admin/confirm";
import { banditMode } from "@/lib/routing/bandit";
import { qualityBar, qualityMode } from "@/lib/routing/quality";
import { holdExemptProviders } from "@/lib/catalog/availability";
import { assessChange } from "@/lib/settings/danger";
import { SECRET_ENV_NAMES, SETTINGS, isEditableSetting } from "@/lib/settings/registry";
import { clearOverrides, replaceOverrides, settingRaw, settingSource } from "@/lib/settings/runtime";
import { refreshSettings, saveSetting, resetSetting, validateSettingValue, effectiveSettings } from "@/lib/settings/store";

import { createFakeDb } from "./fake-db";

beforeEach(() => clearOverrides());
afterEach(() => {
  clearOverrides();
  delete process.env.ROUTING_BANDIT_MODE;
  delete process.env.ROUTING_QUALITY_MODE;
});

describe("settings resolution: console → env → default", () => {
  it("is exactly process.env when nothing is overridden", () => {
    process.env.ROUTING_BANDIT_MODE = "shadow";
    expect(settingRaw("ROUTING_BANDIT_MODE")).toBe("shadow");
    expect(banditMode()).toBe("shadow");
    expect(settingSource("ROUTING_BANDIT_MODE")).toBe("env");
    expect(qualityMode()).toBe("off");
    expect(settingSource("ROUTING_QUALITY_MODE")).toBe("default");
    expect(holdExemptProviders()).toEqual(new Set(["google"]));
    expect(qualityBar("balanced")).toBe(0.75);
  });

  it("a console override wins over env and flows through the existing parsers", () => {
    process.env.ROUTING_BANDIT_MODE = "shadow";
    replaceOverrides(new Map([["ROUTING_BANDIT_MODE", "on"], ["ROUTING_QUALITY_BAR", "0.6"]]));
    expect(banditMode()).toBe("on");
    expect(settingSource("ROUTING_BANDIT_MODE")).toBe("console");
    expect(qualityBar("balanced")).toBe(0.6);
  });

  it("loads from the database, ignores unknown keys, and never throws on failure", async () => {
    const db = createFakeDb();
    await db.appSetting.create({ data: { key: "ROUTING_QUALITY_MODE", value: "on" } });
    await db.appSetting.create({ data: { key: "DATABASE_URL", value: "postgres://evil" } });
    await refreshSettings(db as unknown as PrismaClient, { force: true });
    expect(qualityMode()).toBe("on");
    expect(settingRaw("DATABASE_URL")).toBe(process.env.DATABASE_URL);

    const broken = { appSetting: { findMany: async () => { throw new Error("down"); } } } as unknown as PrismaClient;
    await expect(refreshSettings(broken, { force: true })).resolves.toBeUndefined();
    // Recent overrides are kept through a short outage.
    expect(qualityMode()).toBe("on");
  });

  it("falls back to env after a failed first read", async () => {
    process.env.ROUTING_QUALITY_MODE = "shadow";
    const broken = { appSetting: { findMany: async () => { throw new Error("down"); } } } as unknown as PrismaClient;
    await refreshSettings(broken, { force: true });
    expect(qualityMode()).toBe("shadow");
  });

  it("save and reset invalidate the cache on this instance", async () => {
    const db = createFakeDb() as unknown as PrismaClient;
    await saveSetting(db, "ROUTING_BANDIT_MODE", "on", "u1");
    expect(banditMode()).toBe("on");
    await resetSetting(db, "ROUTING_BANDIT_MODE");
    expect(banditMode()).toBe("off");
  });

  it("effective settings report value and source for every registry key", () => {
    replaceOverrides(new Map([["ROUTING_DIFFICULTY_MODE", "shadow"]]));
    const eff = effectiveSettings();
    expect(eff).toHaveLength(SETTINGS.length);
    expect(eff.find((e) => e.key === "ROUTING_DIFFICULTY_MODE")).toMatchObject({ value: "shadow", source: "console" });
  });
});

describe("registry and validation", () => {
  it("never makes a secret editable", () => {
    for (const secret of SECRET_ENV_NAMES) expect(isEditableSetting(secret)).toBe(false);
    expect(isEditableSetting("ROUTING_EMBEDDING_MODEL")).toBe(false);
  });

  it("rejects unknown keys, bad enum values and out-of-range numbers", () => {
    expect(validateSettingValue("OPENAI_API_KEY", "x")).toEqual({ ok: false, error: "Unknown setting" });
    expect(validateSettingValue("ROUTING_BANDIT_MODE", "maybe").ok).toBe(false);
    expect(validateSettingValue("ROUTING_BANDIT_MODE", "on")).toEqual({ ok: true, value: "on" });
    expect(validateSettingValue("ROUTING_QUALITY_BAR", "1.5").ok).toBe(false);
    expect(validateSettingValue("ROUTING_QUALITY_BAR", 0.7)).toEqual({ ok: true, value: "0.7" });
    expect(validateSettingValue("ROUTING_LIVE_BAND_MIN_SAMPLES", "2.5").ok).toBe(false);
    expect(validateSettingValue("ROUTING_LIVE_BAND_MIN_SAMPLES", { evil: true }).ok).toBe(false);
  });

  it("checks pickers against real models and providers", () => {
    const ctx = { activeModelIdentifiers: ["claude-sonnet-5"], providerNames: ["google", "openai"] };
    expect(validateSettingValue("CONSUMER_BASELINE_MODEL", "gpt-x", ctx).ok).toBe(false);
    expect(validateSettingValue("CONSUMER_BASELINE_MODEL", "claude-sonnet-5", ctx).ok).toBe(true);
    expect(validateSettingValue("MODEL_HOLD_EXEMPT_PROVIDERS", "google, nope", ctx).ok).toBe(false);
    expect(validateSettingValue("MODEL_HOLD_EXEMPT_PROVIDERS", "google,openai,google", ctx)).toEqual({ ok: true, value: "google,openai" });
    expect(validateSettingValue("ROUTING_EXCLUDED_MODELS", "openai/gpt-4o; drop table").ok).toBe(false);
  });
});

describe("risk of a change", () => {
  const providerModels = { google: ["gemini-a", "gemini-b"], openai: ["gpt-a"] };

  it("escalates the dangerous cases", () => {
    expect(assessChange("ROUTING_QUALITY_MODE", "off", { current: "on" }).level).toBe("dangerous");
    expect(assessChange("ROUTING_QUALITY_MODE", "shadow", { current: "on" }).level).toBe("sensitive");
    expect(assessChange("ROUTING_QUALITY_BAR", "0.4").level).toBe("dangerous");
    expect(assessChange("ROUTING_QUALITY_BAR", "0.7").level).toBe("sensitive");
    expect(assessChange("ROUTING_EXCLUDED_MODELS", "gemini-a,google/gemini-b", { providerModels }).level).toBe("dangerous");
    expect(assessChange("ROUTING_EXCLUDED_MODELS", "gemini-a", { providerModels }).level).toBe("sensitive");
    expect(assessChange("ROUTING_QUALITY_ARTIFACT", "on", { artifactGatePassed: false }).level).toBe("dangerous");
    expect(assessChange("ROUTING_QUALITY_ARTIFACT", "on", { artifactGatePassed: true }).level).toBe("sensitive");
    expect(assessChange("ROUTING_LIVE_WEIGHT", "2").level).toBe("normal");
  });

  it("explains the bandit in plain words", () => {
    expect(assessChange("ROUTING_BANDIT_MODE", "on").warnings.join(" ")).toContain("override the quality predictor");
  });

  it("dangerous changes need the exact typed phrase", () => {
    expect(confirmationOk("normal", {}, "X")).toBe(true);
    expect(confirmationOk("sensitive", {}, "X")).toBe(false);
    expect(confirmationOk("sensitive", { confirmed: true }, "X")).toBe(true);
    expect(confirmationOk("dangerous", { confirmed: true }, "ROUTING_QUALITY_BAR")).toBe(false);
    expect(confirmationOk("dangerous", { confirmText: "routing_quality_bar" }, "ROUTING_QUALITY_BAR")).toBe(false);
    expect(confirmationOk("dangerous", { confirmText: "ROUTING_QUALITY_BAR" }, "ROUTING_QUALITY_BAR")).toBe(true);
  });
});

describe("quality-model rollback", () => {
  it("copies the history payload into the live row as version + 1, like the Python CLI", async () => {
    const db = createFakeDb();
    await db.routingArtifact.create({ data: { name: "quality-model", version: 3, payload: { trainedAt: "t3", w: 3 }, metrics: { auc: 0.6 } } });
    await db.routingArtifact.create({ data: { name: historyName(2), version: 2, payload: { trainedAt: "t2", w: 2 }, metrics: { auc: 0.7, previous: { version: 1 } } } });
    await db.routingArtifact.create({ data: { name: historyName(3), version: 3, payload: { trainedAt: "t3", w: 3 }, metrics: { auc: 0.6 } } });

    const result = await rollbackQualityModel(db as unknown as PrismaClient, 2);
    expect(result).toMatchObject({ from: 3, restored: 2, newVersion: 4 });

    const live = db.routingArtifact.rows.find((r) => r.name === "quality-model")!;
    expect(live.version).toBe(4);
    expect(live.payload).toEqual({ trainedAt: "t2", w: 2 });
    expect(live.metrics).toEqual({ auc: 0.7, rolledBackFrom: 2, previous: { version: 3, trainedAt: "t3" } });
    expect(db.routingArtifact.rows.find((r) => r.name === historyName(4))?.payload).toEqual({ trainedAt: "t2", w: 2 });
  });

  it("refuses a version that isn't in the history and prunes to the newest 20", async () => {
    const db = createFakeDb();
    await expect(rollbackQualityModel(db as unknown as PrismaClient, 9)).rejects.toThrow("not in the history");
    for (let v = 1; v <= HISTORY_KEEP + 2; v += 1) {
      await db.routingArtifact.create({ data: { name: historyName(v), version: v, payload: { v }, metrics: {} } });
    }
    await db.routingArtifact.create({ data: { name: "quality-model", version: HISTORY_KEEP + 2, payload: {}, metrics: {} } });
    const result = await rollbackQualityModel(db as unknown as PrismaClient, 5);
    expect(result.pruned).toBe(3);
    expect(db.routingArtifact.rows.filter((r) => r.name.startsWith("quality-model@v"))).toHaveLength(HISTORY_KEEP);
  });
});

describe("database status", () => {
  it("bundled migration list matches prisma/migrations (run npm run admin:migrations)", () => {
    const dir = path.join("prisma", "migrations");
    const onDisk = readdirSync(dir).filter((d) => statSync(path.join(dir, d)).isDirectory()).sort();
    expect(BUNDLED_MIGRATIONS).toEqual(onDisk);
  });

  it("reports pending and failed migrations", () => {
    const ok = { finished_at: new Date(), rolled_back_at: null };
    expect(compareMigrations(["a", "b"], [{ migration_name: "a", ...ok }, { migration_name: "b", ...ok }]).upToDate).toBe(true);
    const status = compareMigrations(["a", "b", "c"], [
      { migration_name: "a", ...ok },
      { migration_name: "b", finished_at: null, rolled_back_at: null },
    ]);
    expect(status).toMatchObject({ upToDate: false, pending: ["b", "c"], failed: ["b"] });
  });
});
