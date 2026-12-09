/**
 * Attentra — Admin access core: who is an admin, second factor, sessions.
 *
 * Pure of request context (no cookies / headers) so it can be tested with
 * a fake Prisma client and an injected clock.
 */

import type { Prisma, PrismaClient } from "@prisma/client";

import {
  decryptSecret,
  encryptSecret,
  generateRecoveryCodes,
  hashRecoveryCode,
  randomToken,
  sha256,
} from "./crypto";
import { generateTotpSecret, verifyTotp } from "./totp";

// ─────────────────────────────────────────────────────
// CONSTANTS
// ─────────────────────────────────────────────────────

export { ADMIN_COOKIE_NAME as ADMIN_COOKIE } from "./gate";
/** Pages and admin API routes both live under /admin. */
export const ADMIN_COOKIE_PATH = "/admin";
export const SESSION_IDLE_MS = 30 * 60_000;
export const SESSION_MAX_MS = 8 * 60 * 60_000;
export const STEP_UP_MS = 10 * 60_000;
export const MAX_FAILED_CODES = 5;
export const LOCKOUT_MS = 15 * 60_000;
/** Don't write lastSeenAt on every request. */
const TOUCH_INTERVAL_MS = 60_000;

// ─────────────────────────────────────────────────────
// WHO IS AN ADMIN
// ─────────────────────────────────────────────────────

export function bootstrapEmails(raw = process.env.ADMIN_EMAILS): Set<string> {
  return new Set(
    (raw ?? "")
      .split(",")
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean),
  );
}

export function isBootstrapEmail(email: string | null | undefined, raw = process.env.ADMIN_EMAILS): boolean {
  return !!email && bootstrapEmails(raw).has(email.trim().toLowerCase());
}

export async function isAdminUser(
  prisma: PrismaClient,
  user: { id: string; email?: string | null },
): Promise<{ admin: boolean; bootstrap: boolean }> {
  if (isBootstrapEmail(user.email)) return { admin: true, bootstrap: true };
  try {
    const row = await prisma.platformAdmin.findUnique({ where: { userId: user.id }, select: { id: true } });
    return { admin: !!row, bootstrap: false };
  } catch {
    return { admin: false, bootstrap: false };
  }
}

// ─────────────────────────────────────────────────────
// AUDIT
// ─────────────────────────────────────────────────────

export interface AuditEntry {
  actorId?: string | null;
  actorEmail?: string | null;
  action: string;
  target?: string | null;
  before?: unknown;
  after?: unknown;
  ip?: string | null;
  note?: string | null;
}

const json = (v: unknown) => (v === undefined ? undefined : (v as Prisma.InputJsonValue));

/** Append to the audit log. Never throws; never given secrets. */
export async function writeAudit(prisma: PrismaClient, entry: AuditEntry): Promise<void> {
  try {
    await prisma.adminAuditLog.create({
      data: {
        actorId: entry.actorId ?? null,
        actorEmail: entry.actorEmail ?? null,
        action: entry.action,
        target: entry.target ?? null,
        before: json(entry.before),
        after: json(entry.after),
        ip: entry.ip ?? null,
        note: entry.note ?? null,
      },
    });
  } catch (error) {
    console.error("[admin-audit] write failed:", error instanceof Error ? error.message : "unknown");
  }
}

// ─────────────────────────────────────────────────────
// SECOND FACTOR
// ─────────────────────────────────────────────────────

export type FactorState = "none" | "pending" | "active" | "locked";

export async function factorState(prisma: PrismaClient, userId: string, now = new Date()): Promise<FactorState> {
  const factor = await prisma.adminFactor.findUnique({
    where: { userId },
    select: { confirmedAt: true, lockedUntil: true },
  });
  if (!factor) return "none";
  if (!factor.confirmedAt) return "pending";
  if (factor.lockedUntil && factor.lockedUntil > now) return "locked";
  return "active";
}

/**
 * Start enrolment for an admin with no confirmed factor. Returns the new
 * base32 secret to show once. Refuses when a factor is already active.
 */
export async function beginEnrolment(prisma: PrismaClient, userId: string): Promise<string | null> {
  const existing = await prisma.adminFactor.findUnique({ where: { userId }, select: { confirmedAt: true } });
  if (existing?.confirmedAt) return null;
  const secret = generateTotpSecret();
  const secretEnc = encryptSecret(secret);
  await prisma.adminFactor.upsert({
    where: { userId },
    create: { userId, secretEnc, recoveryHashes: [] },
    update: { secretEnc, failedAttempts: 0, lockedUntil: null, lastUsedStep: null, recoveryHashes: [] },
  });
  return secret;
}

export type CodeResult =
  | { ok: true }
  | { ok: false; reason: "invalid" | "locked" | "no-factor"; lockedUntil?: Date };

async function registerFailure(prisma: PrismaClient, userId: string, failed: number, now: Date): Promise<CodeResult> {
  const attempts = failed + 1;
  if (attempts >= MAX_FAILED_CODES) {
    const lockedUntil = new Date(now.getTime() + LOCKOUT_MS);
    await prisma.adminFactor.update({ where: { userId }, data: { failedAttempts: 0, lockedUntil } });
    return { ok: false, reason: "locked", lockedUntil };
  }
  await prisma.adminFactor.update({ where: { userId }, data: { failedAttempts: attempts } });
  return { ok: false, reason: "invalid" };
}

/**
 * Check a 6-digit code against the admin's factor. Pending factors are
 * accepted only with `allowPending` (enrolment confirmation).
 * Five wrong codes lock the factor for 15 minutes.
 */
export async function verifyFactorCode(
  prisma: PrismaClient,
  userId: string,
  code: string,
  options: { now?: Date; allowPending?: boolean } = {},
): Promise<CodeResult> {
  const now = options.now ?? new Date();
  const factor = await prisma.adminFactor.findUnique({
    where: { userId },
    select: { secretEnc: true, confirmedAt: true, lastUsedStep: true, failedAttempts: true, lockedUntil: true },
  });
  if (!factor || (!factor.confirmedAt && !options.allowPending)) return { ok: false, reason: "no-factor" };
  if (factor.lockedUntil && factor.lockedUntil > now) return { ok: false, reason: "locked", lockedUntil: factor.lockedUntil };

  const step = verifyTotp(decryptSecret(factor.secretEnc), code, {
    nowMs: now.getTime(),
    lastUsedStep: factor.lastUsedStep,
  });
  if (step === null) return registerFailure(prisma, userId, factor.failedAttempts, now);

  await prisma.adminFactor.update({
    where: { userId },
    data: { lastUsedStep: step, failedAttempts: 0, lockedUntil: null },
  });
  return { ok: true };
}

/** Confirm enrolment with one valid code; returns recovery codes to show once. */
export async function confirmEnrolment(
  prisma: PrismaClient,
  userId: string,
  code: string,
  now = new Date(),
): Promise<{ ok: true; recoveryCodes: string[] } | Exclude<CodeResult, { ok: true }>> {
  const result = await verifyFactorCode(prisma, userId, code, { now, allowPending: true });
  if (!result.ok) return result;
  const recoveryCodes = generateRecoveryCodes();
  await prisma.adminFactor.update({
    where: { userId },
    data: { confirmedAt: now, recoveryHashes: recoveryCodes.map(hashRecoveryCode) },
  });
  return { ok: true, recoveryCodes };
}

/** Use a one-time recovery code instead of the authenticator. */
export async function useRecoveryCode(
  prisma: PrismaClient,
  userId: string,
  code: string,
  now = new Date(),
): Promise<CodeResult & { remaining?: number }> {
  const factor = await prisma.adminFactor.findUnique({
    where: { userId },
    select: { confirmedAt: true, recoveryHashes: true, failedAttempts: true, lockedUntil: true },
  });
  if (!factor?.confirmedAt) return { ok: false, reason: "no-factor" };
  if (factor.lockedUntil && factor.lockedUntil > now) return { ok: false, reason: "locked", lockedUntil: factor.lockedUntil };
  const hash = hashRecoveryCode(code);
  if (!factor.recoveryHashes.includes(hash)) return registerFailure(prisma, userId, factor.failedAttempts, now);
  const remaining = factor.recoveryHashes.filter((h) => h !== hash);
  await prisma.adminFactor.update({
    where: { userId },
    data: { recoveryHashes: remaining, failedAttempts: 0, lockedUntil: null },
  });
  return { ok: true, remaining: remaining.length };
}

/** Remove an admin's factor so they enrol again on next sign-in. */
export async function resetFactor(prisma: PrismaClient, userId: string): Promise<void> {
  await prisma.adminFactor.deleteMany({ where: { userId } });
  await revokeAllSessions(prisma, userId);
}

// ─────────────────────────────────────────────────────
// SESSIONS
// ─────────────────────────────────────────────────────

export async function createAdminSession(
  prisma: PrismaClient,
  input: { userId: string; ip?: string | null; userAgent?: string | null; now?: Date },
): Promise<{ token: string; expiresAt: Date }> {
  const now = input.now ?? new Date();
  const token = randomToken();
  const expiresAt = new Date(now.getTime() + SESSION_MAX_MS);
  await prisma.adminSession.create({
    data: {
      userId: input.userId,
      tokenHash: sha256(token),
      createdAt: now,
      lastSeenAt: now,
      lastFactorAt: now,
      expiresAt,
      ip: input.ip ?? null,
      userAgent: input.userAgent?.slice(0, 500) ?? null,
    },
  });
  return { token, expiresAt };
}

export interface ValidSession {
  id: string;
  userId: string;
  createdAt: Date;
  lastSeenAt: Date;
  lastFactorAt: Date;
  expiresAt: Date;
}

export type SessionCheck =
  | { ok: true; session: ValidSession }
  | { ok: false; reason: "missing" | "revoked" | "expired" | "idle" | "user-mismatch" };

/**
 * Validate a session token. The product session's user must match: signing
 * out of the product (or switching account) ends the admin session.
 */
export async function validateAdminSession(
  prisma: PrismaClient,
  token: string | null | undefined,
  productUserId: string | null | undefined,
  now = new Date(),
): Promise<SessionCheck> {
  if (!token) return { ok: false, reason: "missing" };
  const row = await prisma.adminSession.findUnique({
    where: { tokenHash: sha256(token) },
    select: { id: true, userId: true, createdAt: true, lastSeenAt: true, lastFactorAt: true, expiresAt: true, revokedAt: true },
  });
  if (!row) return { ok: false, reason: "missing" };
  if (row.revokedAt) return { ok: false, reason: "revoked" };

  const revoke = () => prisma.adminSession.update({ where: { id: row.id }, data: { revokedAt: now } });
  if (row.expiresAt <= now) {
    await revoke();
    return { ok: false, reason: "expired" };
  }
  if (now.getTime() - row.lastSeenAt.getTime() > SESSION_IDLE_MS) {
    await revoke();
    return { ok: false, reason: "idle" };
  }
  if (!productUserId || productUserId !== row.userId) {
    await revoke();
    return { ok: false, reason: "user-mismatch" };
  }
  if (now.getTime() - row.lastSeenAt.getTime() > TOUCH_INTERVAL_MS) {
    await prisma.adminSession.update({ where: { id: row.id }, data: { lastSeenAt: now } });
  }
  const { revokedAt: _revoked, ...session } = row;
  void _revoked;
  return { ok: true, session };
}

export function needsStepUp(session: { lastFactorAt: Date }, now = new Date()): boolean {
  return now.getTime() - session.lastFactorAt.getTime() > STEP_UP_MS;
}

export async function markFactorFresh(prisma: PrismaClient, sessionId: string, now = new Date()): Promise<void> {
  await prisma.adminSession.update({ where: { id: sessionId }, data: { lastFactorAt: now, lastSeenAt: now } });
}

export async function revokeSessionByToken(prisma: PrismaClient, token: string, now = new Date()): Promise<void> {
  await prisma.adminSession.updateMany({ where: { tokenHash: sha256(token), revokedAt: null }, data: { revokedAt: now } });
}

export async function revokeAllSessions(prisma: PrismaClient, userId?: string, now = new Date()): Promise<number> {
  const result = await prisma.adminSession.updateMany({
    where: { revokedAt: null, ...(userId ? { userId } : {}) },
    data: { revokedAt: now },
  });
  return result.count;
}
