import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { randomBytes } from "node:crypto";
import { NextRequest } from "next/server";

const h = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  jar: new Map<string, { value: string; options: Record<string, unknown> }>(),
  headerMap: new Map<string, string>(),
  db: null as unknown as ReturnType<typeof import("./fake-db").createFakeDb> & Record<string, unknown>,
  redirectError: new Error("NEXT_REDIRECT"),
}));

vi.mock("@/auth", () => ({ auth: h.mockAuth }));
vi.mock("next/headers", () => ({
  cookies: () => ({
    get: (name: string) => (h.jar.has(name) ? { name, value: h.jar.get(name)!.value } : undefined),
    set: (c: { name: string; value: string } & Record<string, unknown>) => {
      h.jar.set(c.name, { value: c.value, options: c });
    },
  }),
  headers: () => ({ get: (n: string) => h.headerMap.get(n.toLowerCase()) ?? null }),
}));
vi.mock("next/navigation", () => ({
  redirect: () => {
    throw h.redirectError;
  },
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));
vi.mock("@/lib/prisma", () => ({
  get prisma() {
    return h.db;
  },
}));

import { createFakeDb } from "./fake-db";
import { POST as authPost } from "@/app/(admin)/admin/api/auth/[action]/route";
import { POST as settingsPost } from "@/app/(admin)/admin/api/settings/route";
import { POST as actionPost } from "@/app/(admin)/admin/api/actions/[action]/route";
import { GET as exportGet } from "@/app/(admin)/admin/api/export/route";
import { GET as reportGet } from "@/app/(admin)/admin/api/report/[kind]/[id]/route";
import { ACTIONS } from "@/lib/admin/actions";
import { ADMIN_COOKIE, createAdminSession, STEP_UP_MS } from "@/lib/admin/core";
import { adminGate } from "@/lib/admin/gate";
import { resetAdminRateLimits } from "@/lib/admin/rate-limit";
import { requireAdminPage } from "@/lib/admin/request";
import { timeStep, totpAt } from "@/lib/admin/totp";
import { clearOverrides } from "@/lib/settings/runtime";

const SECRETS: Record<string, string> = {
  OPENAI_API_KEY: "sk-test-SECRET-openai-123",
  DATABASE_URL: "postgres://user:SECRET-db@host/db",
  DIRECT_URL: "postgres://user:SECRET-direct@host/db",
  CRON_SECRET: "SECRET-cron-456",
  GOOGLE_CLIENT_SECRET: "SECRET-oauth-789",
};

const ADMIN = { id: "u_admin", email: "boss@example.com" };
const MEMBER = { id: "u_member", email: "member@example.com" };

const req = (url: string, body?: unknown) =>
  new NextRequest(new URL(url, "http://localhost"), body === undefined ? undefined : { method: "POST", body: JSON.stringify(body) });

function freshDb() {
  const db = createFakeDb() as ReturnType<typeof createFakeDb> & Record<string, unknown>;
  Object.assign(db, {
    model: { findMany: async () => [], findUnique: async () => null, update: async () => ({}) },
    provider: { findMany: async () => [{ name: "google" }, { name: "openai" }] },
    user: { findUnique: async () => null },
    request: { findMany: async () => [] },
    business: { findUnique: async () => null },
    executionAttempt: { findMany: async () => [] },
    pricingSyncLog: { findFirst: async () => null },
  });
  return db;
}

let logged: string[] = [];

beforeAll(() => {
  process.env.ADMIN_TOTP_KEY = randomBytes(32).toString("base64");
});

beforeEach(() => {
  h.db = freshDb();
  h.jar.clear();
  h.headerMap.clear();
  h.headerMap.set("x-forwarded-for", "203.0.113.9");
  h.mockAuth.mockReset();
  process.env.ADMIN_EMAILS = ADMIN.email;
  Object.assign(process.env, SECRETS);
  resetAdminRateLimits();
  clearOverrides();
  logged = [];
  for (const level of ["log", "error", "warn", "info"] as const) {
    vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
      logged.push(args.map(String).join(" "));
    });
  }
});

afterEach(() => vi.restoreAllMocks());

async function signedInAdmin(lastFactorMsAgo = 0) {
  h.mockAuth.mockResolvedValue({ user: ADMIN });
  const { token } = await createAdminSession(h.db as never, { userId: ADMIN.id });
  if (lastFactorMsAgo) h.db.adminSession.rows[0]!.lastFactorAt = new Date(Date.now() - lastFactorMsAgo);
  h.jar.set(ADMIN_COOKIE, { value: token, options: {} });
  return token;
}

describe("a signed-in non-admin gets 404 everywhere", () => {
  beforeEach(() => {
    h.mockAuth.mockResolvedValue({ user: MEMBER });
    // Even with a (stolen or forged) cookie value.
    h.jar.set(ADMIN_COOKIE, { value: "forged", options: {} });
  });

  it("settings, every action, export and drill-down APIs", async () => {
    expect((await settingsPost(req("/admin/api/settings", { key: "ROUTING_BANDIT_MODE", value: "on" }))).status).toBe(404);
    for (const action of [...Object.keys(ACTIONS), "does-not-exist"]) {
      const res = await actionPost(req(`/admin/api/actions/${action}`, {}), { params: { action } });
      expect(res.status, action).toBe(404);
    }
    expect((await exportGet(req("/admin/api/export?table=users"))).status).toBe(404);
    expect((await reportGet(req("/admin/api/report/user/u1"), { params: { kind: "user", id: "u1" } })).status).toBe(404);
  });

  it("console session endpoints", async () => {
    expect((await authPost(req("/admin/api/auth/step-up", { code: "123456" }), { params: { action: "step-up" } })).status).toBe(404);
    expect((await authPost(req("/admin/api/auth/logout-all", {}), { params: { action: "logout-all" } })).status).toBe(404);
  });

  it("login steps answer with the same generic message and log the attempt", async () => {
    for (const action of ["enrol-start", "verify", "recover"]) {
      const res = await authPost(req(`/admin/api/auth/${action}`, { code: "123456" }), { params: { action } });
      expect(res.status).toBe(404);
      expect((await res.json()).error.message).toBe("Not authorised.");
    }
    expect(h.db.adminAuditLog.rows.some((r) => r.action === "login.denied" && r.actorEmail === MEMBER.email)).toBe(true);
  });

  it("pages redirect to the admin login", async () => {
    await expect(requireAdminPage()).rejects.toBe(h.redirectError);
  });

  it("a product session alone is not enough for the real admin either", async () => {
    h.jar.clear();
    h.mockAuth.mockResolvedValue({ user: ADMIN });
    expect((await settingsPost(req("/admin/api/settings", { key: "ROUTING_BANDIT_MODE", value: "on" }))).status).toBe(404);
    await expect(requireAdminPage()).rejects.toBe(h.redirectError);
  });
});

describe("two-step login", () => {
  it("enrols, signs in with a scoped cookie, and never leaks the secret afterwards", async () => {
    h.mockAuth.mockResolvedValue({ user: ADMIN });
    const start = await authPost(req("/admin/api/auth/enrol-start", {}), { params: { action: "enrol-start" } });
    const { secret } = await start.json();
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);

    const code = totpAt(secret, timeStep());
    const confirm = await authPost(req("/admin/api/auth/enrol-confirm", { code }), { params: { action: "enrol-confirm" } });
    const confirmed = await confirm.json();
    expect(confirmed.recoveryCodes).toHaveLength(10);

    const cookie = h.jar.get(ADMIN_COOKIE)!;
    expect(cookie.options).toMatchObject({ httpOnly: true, sameSite: "strict", path: "/admin" });

    // The secret is stored encrypted, never logged, and not in the audit log.
    expect(JSON.stringify(h.db.adminFactor.rows)).not.toContain(secret);
    expect(JSON.stringify(h.db.adminAuditLog.rows)).not.toContain(secret);
    expect(logged.join("\n")).not.toContain(secret);
    expect(JSON.stringify(confirmed)).not.toContain(secret);

    // Enrolment can't be restarted to read a new secret.
    const again = await authPost(req("/admin/api/auth/enrol-start", {}), { params: { action: "enrol-start" } });
    expect(again.status).toBe(409);
  });

  it("refuses to work without ADMIN_TOTP_KEY and says why", async () => {
    const key = process.env.ADMIN_TOTP_KEY;
    delete process.env.ADMIN_TOTP_KEY;
    h.mockAuth.mockResolvedValue({ user: ADMIN });
    const res = await authPost(req("/admin/api/auth/verify", { code: "123456" }), { params: { action: "verify" } });
    expect(res.status).toBe(503);
    expect((await res.json()).error.message).toContain("ADMIN_TOTP_KEY");
    process.env.ADMIN_TOTP_KEY = key;
  });

  it("rate-limits code attempts per IP", async () => {
    h.mockAuth.mockResolvedValue({ user: MEMBER });
    const statuses: number[] = [];
    for (let i = 0; i < 12; i += 1) {
      statuses.push((await authPost(req("/admin/api/auth/verify", { code: "000000" }), { params: { action: "verify" } })).status);
    }
    expect(statuses.slice(-2)).toEqual([429, 429]);
  });
});

describe("console actions", () => {
  it("normal settings save without confirmation and are audited with before/after", async () => {
    await signedInAdmin();
    const res = await settingsPost(req("/admin/api/settings", { key: "ROUTING_LIVE_WEIGHT", value: "2" }));
    expect(res.status).toBe(200);
    const entry = h.db.adminAuditLog.rows.find((r) => r.action === "setting.update")!;
    expect(entry).toMatchObject({ target: "ROUTING_LIVE_WEIGHT", after: { value: "2", source: "console" } });
    expect(entry.before).toMatchObject({ source: "default" });
  });

  it("sensitive settings need confirmation; unknown keys and bad values are rejected", async () => {
    await signedInAdmin();
    const first = await settingsPost(req("/admin/api/settings", { key: "ROUTING_BANDIT_MODE", value: "on" }));
    expect(first.status).toBe(409);
    expect((await first.json()).risk.warnings.join(" ")).toContain("override the quality predictor");
    expect((await settingsPost(req("/admin/api/settings", { key: "ROUTING_BANDIT_MODE", value: "on", confirmed: true }))).status).toBe(200);
    expect((await settingsPost(req("/admin/api/settings", { key: "CRON_SECRET", value: "x", confirmed: true }))).status).toBe(400);
    expect((await settingsPost(req("/admin/api/settings", { key: "ROUTING_QUALITY_BAR", value: "7", confirmed: true }))).status).toBe(400);
  });

  it("dangerous changes need the typed key and a fresh code", async () => {
    await signedInAdmin(STEP_UP_MS + 60_000);
    const body = { key: "ROUTING_QUALITY_BAR", value: "0.3" };
    expect((await settingsPost(req("/admin/api/settings", { ...body, confirmed: true }))).status).toBe(409);
    const stale = await settingsPost(req("/admin/api/settings", { ...body, confirmText: "ROUTING_QUALITY_BAR" }));
    expect(stale.status).toBe(428);
    h.db.adminSession.rows[0]!.lastFactorAt = new Date();
    expect((await settingsPost(req("/admin/api/settings", { ...body, confirmText: "ROUTING_QUALITY_BAR" }))).status).toBe(200);
  });

  it("dangerous actions need step-up; bootstrap-only actions are hidden from other admins", async () => {
    await signedInAdmin(STEP_UP_MS + 60_000);
    const res = await actionPost(req("/admin/api/actions/synthetic-delete", { confirmText: "delete synthetic data" }), { params: { action: "synthetic-delete" } });
    expect(res.status).toBe(428);

    h.db.platformAdmin.rows.push({ id: "p1", userId: MEMBER.id });
    h.mockAuth.mockResolvedValue({ user: MEMBER });
    const { token } = await createAdminSession(h.db as never, { userId: MEMBER.id });
    h.jar.set(ADMIN_COOKIE, { value: token, options: {} });
    const hidden = await actionPost(req("/admin/api/actions/admin-add", { email: "x@y.z", confirmText: "add admin" }), { params: { action: "admin-add" } });
    expect(hidden.status).toBe(404);
  });

  it("rate-limits console actions per admin", async () => {
    await signedInAdmin();
    const statuses: number[] = [];
    for (let i = 0; i < 32; i += 1) {
      statuses.push((await actionPost(req("/admin/api/actions/reload-settings", {}), { params: { action: "reload-settings" } })).status);
    }
    expect(statuses.at(-1)).toBe(429);
  });

  it("no secret value appears in any response or log", async () => {
    await signedInAdmin();
    const bodies: string[] = [];
    const collect = async (p: Promise<Response>) => bodies.push(await (await p).text());
    await collect(settingsPost(req("/admin/api/settings", { key: "ROUTING_LIVE_WEIGHT", value: "3" })));
    await collect(settingsPost(req("/admin/api/settings", { key: "ROUTING_BANDIT_MODE", value: "on" })));
    await collect(actionPost(req("/admin/api/actions/reload-settings", {}), { params: { action: "reload-settings" } }));
    await collect(actionPost(req("/admin/api/actions/synthetic-delete", {}), { params: { action: "synthetic-delete" } }));
    const everything = bodies.join("\n") + logged.join("\n") + JSON.stringify(h.db.adminAuditLog.rows);
    for (const value of Object.values(SECRETS)) expect(everything).not.toContain(value);
  });
});

describe("middleware gate", () => {
  const gate = (path: string, cookie?: string) => {
    const r = new NextRequest(new URL(path, "http://localhost"));
    if (cookie) r.cookies.set(ADMIN_COOKIE, cookie);
    return adminGate(r);
  };

  it("leaves product routes alone", () => {
    expect(gate("/dashboard")).toBeNull();
    expect(gate("/administrator")).toBeNull();
  });

  it("without an admin cookie: APIs 404, pages go to the admin login, login stays reachable", () => {
    expect(gate("/admin/api/settings")!.status).toBe(404);
    const page = gate("/admin/settings")!;
    expect(page.status).toBe(307);
    expect(page.headers.get("location")).toBe("http://localhost/admin/login");
    expect(gate("/admin/login")!.headers.get("x-middleware-next")).toBe("1");
    expect(gate("/admin/api/auth/verify")!.headers.get("x-middleware-next")).toBe("1");
  });

  it("enforces ADMIN_IP_ALLOWLIST before anything else", () => {
    process.env.ADMIN_IP_ALLOWLIST = "198.51.100.0/24";
    try {
      expect(gate("/admin/login")!.status).toBe(404);
    } finally {
      delete process.env.ADMIN_IP_ALLOWLIST;
    }
  });
});
