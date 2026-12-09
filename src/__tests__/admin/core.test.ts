import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { randomBytes } from "node:crypto";
import type { PrismaClient } from "@prisma/client";

import {
  beginEnrolment,
  confirmEnrolment,
  createAdminSession,
  factorState,
  isAdminUser,
  LOCKOUT_MS,
  needsStepUp,
  revokeAllSessions,
  SESSION_IDLE_MS,
  SESSION_MAX_MS,
  STEP_UP_MS,
  useRecoveryCode,
  validateAdminSession,
  verifyFactorCode,
  writeAudit,
} from "@/lib/admin/core";
import { decryptSecret } from "@/lib/admin/crypto";
import { timeStep, totpAt } from "@/lib/admin/totp";

import { createFakeDb, type FakeDb } from "./fake-db";

let db: FakeDb;
const prisma = () => db as unknown as PrismaClient;
const USER = "user_admin";
const T0 = new Date("2026-12-09T12:00:00Z");
const at = (ms: number) => new Date(T0.getTime() + ms);

beforeAll(() => {
  process.env.ADMIN_TOTP_KEY = randomBytes(32).toString("base64");
});

beforeEach(() => {
  db = createFakeDb();
  process.env.ADMIN_EMAILS = "boss@example.com";
});

async function enrol(): Promise<{ secret: string; recovery: string[] }> {
  const secret = (await beginEnrolment(prisma(), USER))!;
  const result = await confirmEnrolment(prisma(), USER, totpAt(secret, timeStep(T0.getTime())), T0);
  if (!result.ok) throw new Error("enrol failed");
  return { secret, recovery: result.recoveryCodes };
}

describe("who is an admin", () => {
  it("bootstrap emails or PlatformAdmin rows only", async () => {
    expect(await isAdminUser(prisma(), { id: "x", email: "Boss@Example.com" })).toEqual({ admin: true, bootstrap: true });
    expect(await isAdminUser(prisma(), { id: "y", email: "member@example.com" })).toEqual({ admin: false, bootstrap: false });
    await db.platformAdmin.create({ data: { userId: "y" } });
    expect(await isAdminUser(prisma(), { id: "y", email: "member@example.com" })).toEqual({ admin: true, bootstrap: false });
    delete process.env.ADMIN_EMAILS;
    expect((await isAdminUser(prisma(), { id: "x", email: "boss@example.com" })).admin).toBe(false);
  });
});

describe("enrolment", () => {
  it("stores the secret encrypted, needs one valid code, and returns 10 recovery codes once", async () => {
    const secret = (await beginEnrolment(prisma(), USER))!;
    const row = db.adminFactor.rows[0]!;
    expect(row.secretEnc).not.toContain(secret);
    expect(decryptSecret(row.secretEnc)).toBe(secret);
    expect(await factorState(prisma(), USER)).toBe("pending");

    const bad = await confirmEnrolment(prisma(), USER, "000000", T0);
    expect(bad.ok).toBe(false);
    const good = await confirmEnrolment(prisma(), USER, totpAt(secret, timeStep(T0.getTime())), T0);
    expect(good.ok && good.recoveryCodes).toHaveLength(10);
    expect(db.adminFactor.rows[0]!.recoveryHashes).toHaveLength(10);
    expect(JSON.stringify(db.adminFactor.rows[0])).not.toContain(good.ok ? good.recoveryCodes[0] : "x");
    expect(await factorState(prisma(), USER, T0)).toBe("active");
  });

  it("cannot restart enrolment once a factor is active", async () => {
    await enrol();
    expect(await beginEnrolment(prisma(), USER)).toBeNull();
  });
});

describe("codes, lockout and reuse", () => {
  it("rejects a wrong code and accepts a right one", async () => {
    const { secret } = await enrol();
    expect(await verifyFactorCode(prisma(), USER, "123456", { now: at(60_000) })).toEqual({ ok: false, reason: "invalid" });
    expect(await verifyFactorCode(prisma(), USER, totpAt(secret, timeStep(at(60_000).getTime())), { now: at(60_000) })).toEqual({ ok: true });
  });

  it("refuses the same code twice", async () => {
    const { secret } = await enrol();
    const now = at(90_000);
    const code = totpAt(secret, timeStep(now.getTime()));
    expect((await verifyFactorCode(prisma(), USER, code, { now })).ok).toBe(true);
    expect((await verifyFactorCode(prisma(), USER, code, { now })).ok).toBe(false);
  });

  it("locks for 15 minutes after 5 wrong codes, then unlocks", async () => {
    const { secret } = await enrol();
    for (let i = 0; i < 4; i += 1) expect((await verifyFactorCode(prisma(), USER, "000000", { now: at(60_000) })).ok).toBe(false);
    const fifth = await verifyFactorCode(prisma(), USER, "000000", { now: at(60_000) });
    expect(fifth).toMatchObject({ ok: false, reason: "locked" });
    expect(await factorState(prisma(), USER, at(61_000))).toBe("locked");

    // Even a correct code is refused while locked.
    const during = at(10 * 60_000);
    expect(await verifyFactorCode(prisma(), USER, totpAt(secret, timeStep(during.getTime())), { now: during })).toMatchObject({ reason: "locked" });

    const after = at(60_000 + LOCKOUT_MS + 1000);
    expect(await verifyFactorCode(prisma(), USER, totpAt(secret, timeStep(after.getTime())), { now: after })).toEqual({ ok: true });
  });

  it("uses each recovery code once", async () => {
    const { recovery } = await enrol();
    const first = await useRecoveryCode(prisma(), USER, recovery[0]!, at(1000));
    expect(first).toMatchObject({ ok: true, remaining: 9 });
    expect((await useRecoveryCode(prisma(), USER, recovery[0]!, at(2000))).ok).toBe(false);
    expect((await useRecoveryCode(prisma(), USER, recovery[1]!.toLowerCase(), at(3000))).ok).toBe(true);
  });
});

describe("admin sessions", () => {
  it("stores only the token hash", async () => {
    const { token } = await createAdminSession(prisma(), { userId: USER, now: T0 });
    expect(JSON.stringify(db.adminSession.rows)).not.toContain(token);
  });

  it("is valid for the same product user and refreshes lastSeen", async () => {
    const { token } = await createAdminSession(prisma(), { userId: USER, now: T0 });
    const check = await validateAdminSession(prisma(), token, USER, at(5 * 60_000));
    expect(check.ok).toBe(true);
    expect(db.adminSession.rows[0]!.lastSeenAt).toEqual(at(5 * 60_000));
  });

  it("ends after 30 minutes idle", async () => {
    const { token } = await createAdminSession(prisma(), { userId: USER, now: T0 });
    expect(await validateAdminSession(prisma(), token, USER, at(SESSION_IDLE_MS + 1000))).toEqual({ ok: false, reason: "idle" });
    expect(await validateAdminSession(prisma(), token, USER, at(SESSION_IDLE_MS + 2000))).toEqual({ ok: false, reason: "revoked" });
  });

  it("ends after 8 hours even when active", async () => {
    const { token } = await createAdminSession(prisma(), { userId: USER, now: T0 });
    for (let t = 20; t < 8 * 60; t += 20) {
      expect((await validateAdminSession(prisma(), token, USER, at(t * 60_000))).ok).toBe(true);
    }
    expect(await validateAdminSession(prisma(), token, USER, at(SESSION_MAX_MS))).toEqual({ ok: false, reason: "expired" });
  });

  it("ends when the product session is gone or belongs to someone else", async () => {
    const a = await createAdminSession(prisma(), { userId: USER, now: T0 });
    expect(await validateAdminSession(prisma(), a.token, null, at(1000))).toEqual({ ok: false, reason: "user-mismatch" });
    const b = await createAdminSession(prisma(), { userId: USER, now: T0 });
    expect(await validateAdminSession(prisma(), b.token, "someone_else", at(1000))).toEqual({ ok: false, reason: "user-mismatch" });
  });

  it("sign out everywhere revokes all of a user's sessions", async () => {
    const a = await createAdminSession(prisma(), { userId: USER, now: T0 });
    await createAdminSession(prisma(), { userId: USER, now: T0 });
    expect(await revokeAllSessions(prisma(), USER, at(1000))).toBe(2);
    expect((await validateAdminSession(prisma(), a.token, USER, at(2000))).ok).toBe(false);
  });

  it("needs a fresh code after 10 minutes for step-up", () => {
    expect(needsStepUp({ lastFactorAt: T0 }, at(STEP_UP_MS - 1000))).toBe(false);
    expect(needsStepUp({ lastFactorAt: T0 }, at(STEP_UP_MS + 1000))).toBe(true);
  });
});

describe("audit", () => {
  it("never throws when the write fails", async () => {
    const broken = { adminAuditLog: { create: async () => { throw new Error("db down"); } } } as unknown as PrismaClient;
    await expect(writeAudit(broken, { action: "x" })).resolves.toBeUndefined();
  });
});
