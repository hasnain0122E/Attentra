/**
 * Attentra — Last-resort admin recovery (run locally, never from the app).
 *
 * Use only when the last bootstrap admin has lost both their authenticator
 * and every recovery code. Removes that admin's second factor and signs out
 * all their admin sessions; they set up a new authenticator at /admin/login.
 *
 *   npx tsx --env-file=.env.local scripts/admin-reset-factor.ts admin@example.com
 *
 * The email must be in ADMIN_EMAILS. The reset is written to the audit log.
 */

import { PrismaClient } from "@prisma/client";

async function main() {
  const email = process.argv[2]?.trim().toLowerCase();
  if (!email) throw new Error("Usage: admin-reset-factor.ts <email>");
  const bootstrap = (process.env.ADMIN_EMAILS ?? "").split(",").map((e) => e.trim().toLowerCase());
  if (!bootstrap.includes(email)) throw new Error(`${email} is not in ADMIN_EMAILS; reset other admins from the console.`);

  const prisma = new PrismaClient();
  try {
    const user = await prisma.user.findUnique({ where: { email }, select: { id: true } });
    if (!user) throw new Error(`No user with email ${email}.`);
    const now = new Date();
    const [factor, sessions] = await prisma.$transaction([
      prisma.adminFactor.deleteMany({ where: { userId: user.id } }),
      prisma.adminSession.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: now } }),
      prisma.adminAuditLog.create({
        data: { actorEmail: email, action: "factor.reset_local", target: email, note: "scripts/admin-reset-factor.ts" },
      }),
    ]);
    console.log(`Removed ${factor.count} factor(s), revoked ${sessions.count} session(s) for ${email}. Set up again at /admin/login.`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
