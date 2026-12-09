/**
 * Attentra — Admin login step 1: identity check for the signed-in user.
 * Non-admins get the same generic answer as any other failure.
 */

import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";

import { isAdminUser, writeAudit } from "./core";
import { adminKeyConfigured } from "./crypto";
import { ipAllowed } from "./ip";
import { AUTH_LIMIT, takeToken } from "./rate-limit";
import { requestIp } from "./request";

export const NOT_AUTHORISED = "Not authorised.";

export type LoginIdentity =
  | { ok: true; userId: string; email: string; bootstrap: boolean; ip: string | null }
  | { ok: false; status: number; message: string };

/**
 * Who is trying to sign in to the console. Logs refused attempts.
 * `rateLimit` applies the per-IP limit for code endpoints.
 */
export async function loginIdentity(options: { rateLimit?: boolean } = {}): Promise<LoginIdentity> {
  const ip = requestIp();
  if (!ipAllowed(ip)) return { ok: false, status: 404, message: NOT_AUTHORISED };
  if (options.rateLimit && !takeToken(`auth:${ip ?? "unknown"}`, AUTH_LIMIT.limit, AUTH_LIMIT.windowMs)) {
    return { ok: false, status: 429, message: "Too many attempts. Wait a minute and try again." };
  }
  if (!adminKeyConfigured()) {
    return { ok: false, status: 503, message: "Admin sign-in is disabled: ADMIN_TOTP_KEY is not configured on the server." };
  }

  const session = await auth();
  const userId = session?.user?.id;
  const email = session?.user?.email;
  if (!userId || !email) return { ok: false, status: 401, message: NOT_AUTHORISED };

  const { admin, bootstrap } = await isAdminUser(prisma, { id: userId, email });
  if (!admin) {
    await writeAudit(prisma, { actorId: userId, actorEmail: email, action: "login.denied", ip, note: "Not an admin" });
    return { ok: false, status: 404, message: NOT_AUTHORISED };
  }
  return { ok: true, userId, email, bootstrap, ip };
}
