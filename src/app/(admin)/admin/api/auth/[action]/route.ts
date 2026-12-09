import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";

import { prisma } from "@/lib/prisma";
import {
  ADMIN_COOKIE,
  beginEnrolment,
  confirmEnrolment,
  createAdminSession,
  factorState,
  markFactorFresh,
  revokeAllSessions,
  revokeSessionByToken,
  useRecoveryCode,
  verifyFactorCode,
  writeAudit,
  type CodeResult,
} from "@/lib/admin/core";
import { loginIdentity } from "@/lib/admin/login";
import { AUTH_LIMIT, takeToken } from "@/lib/admin/rate-limit";
import {
  audit,
  clearedSessionCookie,
  errorJson,
  getAdminContext,
  notFoundJson,
  requestUserAgent,
  sessionCookie,
} from "@/lib/admin/request";
import { otpauthUrl } from "@/lib/admin/totp";

export const dynamic = "force-dynamic";

interface Context {
  params: { action: string };
}

async function body(request: NextRequest): Promise<Record<string, unknown>> {
  try {
    const parsed = await request.json();
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

const str = (v: unknown) => (typeof v === "string" ? v.slice(0, 64) : "");

function codeFailure(result: Exclude<CodeResult, { ok: true }>) {
  if (result.reason === "locked") {
    return errorJson(423, "LOCKED", "Too many wrong codes. Try again in 15 minutes.", {
      lockedUntil: result.lockedUntil?.toISOString(),
    });
  }
  return errorJson(401, "INVALID_CODE", "That code didn't work. Check the time on your phone and try again.");
}

async function startSession(identity: { userId: string; ip: string | null }) {
  const { token, expiresAt } = await createAdminSession(prisma, {
    userId: identity.userId,
    ip: identity.ip,
    userAgent: requestUserAgent(),
  });
  cookies().set(sessionCookie(token, expiresAt));
}

export async function POST(request: NextRequest, { params }: Context) {
  const action = params.action;

  // ── Signed-in console actions ─────────────────────
  if (action === "step-up" || action === "logout" || action === "logout-all") {
    if (action !== "logout" && !takeToken(`auth:${request.headers.get("x-forwarded-for") ?? "local"}`, AUTH_LIMIT.limit, AUTH_LIMIT.windowMs)) {
      return errorJson(429, "RATE_LIMITED", "Too many attempts. Wait a minute and try again.");
    }
    const ctx = await getAdminContext();
    if (!ctx) {
      if (action === "logout") {
        cookies().set(clearedSessionCookie());
        return NextResponse.json({ success: true });
      }
      return notFoundJson();
    }

    if (action === "step-up") {
      const result = await verifyFactorCode(prisma, ctx.userId, str((await body(request)).code));
      if (!result.ok) {
        await audit(ctx, { action: result.reason === "locked" ? "login.lockout" : "stepup.failed" });
        return codeFailure(result);
      }
      await markFactorFresh(prisma, ctx.session.id);
      await audit(ctx, { action: "stepup.ok" });
      return NextResponse.json({ success: true });
    }

    const token = cookies().get(ADMIN_COOKIE)?.value;
    if (action === "logout-all") {
      const count = await revokeAllSessions(prisma, ctx.userId);
      await audit(ctx, { action: "session.revoke_all", after: { revoked: count } });
    } else if (token) {
      await revokeSessionByToken(prisma, token);
      await audit(ctx, { action: "logout" });
    }
    cookies().set(clearedSessionCookie());
    return NextResponse.json({ success: true });
  }

  // ── Login steps ───────────────────────────────────
  if (!["enrol-start", "enrol-confirm", "verify", "recover"].includes(action)) return notFoundJson();

  const identity = await loginIdentity({ rateLimit: true });
  if (!identity.ok) return errorJson(identity.status, "NOT_AUTHORISED", identity.message);
  const actor = { actorId: identity.userId, actorEmail: identity.email, ip: identity.ip };
  const state = await factorState(prisma, identity.userId);

  if (action === "enrol-start") {
    if (state === "active" || state === "locked") return errorJson(409, "ALREADY_ENROLLED", "An authenticator is already set up.");
    const secret = await beginEnrolment(prisma, identity.userId);
    if (!secret) return errorJson(409, "ALREADY_ENROLLED", "An authenticator is already set up.");
    await writeAudit(prisma, { ...actor, action: "enrol.start" });
    // The secret is returned to its owner once, over this response only.
    return NextResponse.json({ success: true, secret, otpauthUrl: otpauthUrl(secret, identity.email) });
  }

  if (action === "enrol-confirm") {
    if (state !== "pending") return errorJson(409, "NOT_ENROLLING", "Start setup first.");
    const result = await confirmEnrolment(prisma, identity.userId, str((await body(request)).code));
    if (!result.ok) {
      await writeAudit(prisma, { ...actor, action: result.reason === "locked" ? "login.lockout" : "enrol.failed" });
      return codeFailure(result);
    }
    await writeAudit(prisma, { ...actor, action: "enrol.confirmed" });
    await startSession(identity);
    await writeAudit(prisma, { ...actor, action: "login.ok", note: "after enrolment" });
    return NextResponse.json({ success: true, recoveryCodes: result.recoveryCodes });
  }

  if (state === "none" || state === "pending") return errorJson(409, "NOT_ENROLLED", "Set up an authenticator first.");

  if (action === "verify") {
    const result = await verifyFactorCode(prisma, identity.userId, str((await body(request)).code));
    if (!result.ok) {
      await writeAudit(prisma, { ...actor, action: result.reason === "locked" ? "login.lockout" : "login.failed" });
      return codeFailure(result);
    }
    await startSession(identity);
    await writeAudit(prisma, { ...actor, action: "login.ok" });
    return NextResponse.json({ success: true });
  }

  // recover
  const result = await useRecoveryCode(prisma, identity.userId, str((await body(request)).recoveryCode));
  if (!result.ok) {
    await writeAudit(prisma, { ...actor, action: result.reason === "locked" ? "login.lockout" : "recovery.failed" });
    return codeFailure(result);
  }
  await startSession(identity);
  await writeAudit(prisma, { ...actor, action: "recovery.used", after: { remaining: result.remaining } });
  return NextResponse.json({ success: true, remaining: result.remaining });
}
