/**
 * Attentra — Request-context admin guards.
 *
 * Every admin page and API route calls one of these on the server. A
 * request is an admin request only when ALL hold:
 *   - the client IP passes ADMIN_IP_ALLOWLIST (if set)
 *   - there is a product session (Google sign-in)
 *   - that user is still an admin (ADMIN_EMAILS or PlatformAdmin)
 *   - the admin-session cookie is valid (not revoked, idle or expired)
 *     and belongs to the same user
 * Anything else: pages redirect to /admin/login, APIs return 404.
 */

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { NextResponse } from "next/server";

import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";

import {
  ADMIN_COOKIE,
  ADMIN_COOKIE_PATH,
  isAdminUser,
  needsStepUp,
  validateAdminSession,
  writeAudit,
  type AuditEntry,
  type ValidSession,
} from "./core";
import { clientIp, ipAllowed } from "./ip";
import { ACTION_LIMIT, takeToken } from "./rate-limit";

export interface AdminContext {
  userId: string;
  email: string;
  bootstrap: boolean;
  session: ValidSession;
  ip: string | null;
}

export function requestIp(): string | null {
  return clientIp(headers());
}

export function requestUserAgent(): string | null {
  return headers().get("user-agent");
}

export async function getAdminContext(): Promise<AdminContext | null> {
  const ip = requestIp();
  if (!ipAllowed(ip)) return null;

  const productSession = await auth();
  const userId = productSession?.user?.id;
  const email = productSession?.user?.email;
  if (!userId || !email) return null;

  const token = cookies().get(ADMIN_COOKIE)?.value;
  if (!token) return null;

  try {
    const { admin, bootstrap } = await isAdminUser(prisma, { id: userId, email });
    if (!admin) return null;
    const check = await validateAdminSession(prisma, token, userId);
    if (!check.ok) return null;
    return { userId, email, bootstrap, session: check.session, ip };
  } catch {
    return null;
  }
}

/** Pages: redirect to the admin login when there is no valid admin session. */
export async function requireAdminPage(): Promise<AdminContext> {
  const ctx = await getAdminContext();
  if (!ctx) redirect("/admin/login");
  return ctx;
}

export function notFoundJson() {
  return NextResponse.json({ success: false, error: { code: "NOT_FOUND", message: "Not found" } }, { status: 404 });
}

export function errorJson(status: number, code: string, message: string, extra: Record<string, unknown> = {}) {
  return NextResponse.json({ success: false, error: { code, message }, ...extra }, { status });
}

export interface ApiGuardOptions {
  /** Requires a fresh code (entered in the last 10 minutes). */
  stepUp?: boolean;
  /** Only bootstrap admins (ADMIN_EMAILS). */
  bootstrapOnly?: boolean;
  /** Apply the per-admin action rate limit. */
  rateLimit?: boolean;
}

/**
 * API routes: returns the admin context, or a response to send instead
 * (404 for non-admins, 428 when a fresh code is needed, 429 when limited).
 */
export async function guardAdminApi(
  options: ApiGuardOptions = {},
): Promise<{ ctx: AdminContext; response?: never } | { ctx?: never; response: NextResponse }> {
  const ctx = await getAdminContext();
  if (!ctx) return { response: notFoundJson() };
  if (options.bootstrapOnly && !ctx.bootstrap) return { response: notFoundJson() };
  if (options.rateLimit && !takeToken(`action:${ctx.userId}`, ACTION_LIMIT.limit, ACTION_LIMIT.windowMs)) {
    return { response: errorJson(429, "RATE_LIMITED", "Too many actions. Wait a minute and try again.") };
  }
  if (options.stepUp && needsStepUp(ctx.session)) {
    return {
      response: errorJson(428, "STEP_UP_REQUIRED", "Enter a fresh 6-digit code to continue.", { stepUp: true }),
    };
  }
  return { ctx };
}

export function audit(ctx: Pick<AdminContext, "userId" | "email" | "ip">, entry: Omit<AuditEntry, "actorId" | "actorEmail" | "ip">) {
  return writeAudit(prisma, { ...entry, actorId: ctx.userId, actorEmail: ctx.email, ip: ctx.ip });
}

export function sessionCookie(token: string, expiresAt: Date) {
  return {
    name: ADMIN_COOKIE,
    value: token,
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict" as const,
    path: ADMIN_COOKIE_PATH,
    expires: expiresAt,
  };
}

export function clearedSessionCookie() {
  return { ...sessionCookie("", new Date(0)), maxAge: 0 };
}
