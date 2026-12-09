/**
 * Attentra — Edge middleware gate for /admin (no Node or Prisma imports).
 *
 * Layer 1 only: rejects requests without an admin-session cookie or from
 * an IP outside ADMIN_IP_ALLOWLIST. Every page and route still validates
 * the session in the database (src/lib/admin/request.ts).
 */

import { NextResponse, type NextRequest } from "next/server";

import { clientIp, ipAllowed } from "./ip";

export const ADMIN_COOKIE_NAME = "attentra_admin";

function notFound() {
  return NextResponse.json({ success: false, error: { code: "NOT_FOUND", message: "Not found" } }, { status: 404 });
}

/** Returns a response to send, or null to let the request continue. */
export function adminGate(req: NextRequest): NextResponse | null {
  const { pathname } = req.nextUrl;
  if (pathname !== "/admin" && !pathname.startsWith("/admin/")) return null;

  if (!ipAllowed(clientIp(req.headers))) {
    return pathname.startsWith("/admin/api/") ? notFound() : new NextResponse("Not found", { status: 404 });
  }

  // Login page and login API are reachable without an admin session.
  if (pathname === "/admin/login" || pathname.startsWith("/admin/api/auth/")) return NextResponse.next();

  if (!req.cookies.get(ADMIN_COOKIE_NAME)?.value) {
    if (pathname.startsWith("/admin/api/")) return notFound();
    return NextResponse.redirect(new URL("/admin/login", req.url));
  }
  return NextResponse.next();
}
