import { prisma } from "@/lib/prisma";
import ActionButton from "@/components/admin/ActionButton";
import SignOutEverywhereButton from "@/components/admin/SignOutEverywhereButton";
import { PageHeader, Section, Table, when } from "@/components/admin/ui";
import { bootstrapEmails } from "@/lib/admin/core";
import { requireAdminPage } from "@/lib/admin/request";

export const dynamic = "force-dynamic";
export const metadata = { title: "Admins and sessions" };

export default async function AdminAccessPage() {
  const ctx = await requireAdminPage();
  const now = new Date();
  const [sessions, platformAdmins, factors] = await Promise.all([
    prisma.adminSession.findMany({
      where: { revokedAt: null, expiresAt: { gt: now } },
      orderBy: { lastSeenAt: "desc" },
      select: { id: true, createdAt: true, lastSeenAt: true, expiresAt: true, ip: true, userAgent: true, user: { select: { email: true } } },
    }),
    prisma.platformAdmin.findMany({ select: { createdAt: true, user: { select: { email: true } } } }),
    prisma.adminFactor.findMany({ select: { confirmedAt: true, lockedUntil: true, recoveryHashes: true, user: { select: { email: true } } } }),
  ]);
  const factorFor = new Map(factors.map((f) => [f.user.email.toLowerCase(), f]));
  const admins = [
    ...[...bootstrapEmails()].map((email) => ({ email, kind: "Bootstrap (ADMIN_EMAILS)", since: null as string | null })),
    ...platformAdmins.map((p) => ({ email: p.user.email.toLowerCase(), kind: "Added in console", since: p.createdAt.toISOString() })),
  ];
  const mine = sessions.filter((s) => s.user.email.toLowerCase() === ctx.email.toLowerCase());

  return (
    <div className="space-y-5">
      <PageHeader title="Admins and sessions" description="Sessions end after 30 minutes idle or 8 hours, and when you sign out of the product." />

      <Section title="Your active admin sessions" action={<SignOutEverywhereButton />}>
        <Table
          align="left"
          head={["Started", "Last seen", "Expires", "IP", "Device"]}
          rows={mine.map((s) => [when(s.createdAt.toISOString()), when(s.lastSeenAt.toISOString()), when(s.expiresAt.toISOString()), s.ip ?? "—", (s.userAgent ?? "—").slice(0, 80)])}
          empty="No active sessions."
        />
      </Section>

      <Section title="Admins" note={ctx.bootstrap ? "Only bootstrap admins can add or remove admins or reset a second factor. Each needs the typed phrase and a fresh code." : "Managed by bootstrap admins."}>
        <Table
          align="left"
          head={["Email", "Type", "Authenticator", "Recovery codes left", "Active sessions"]}
          rows={admins.map((a) => {
            const f = factorFor.get(a.email);
            return [
              a.email,
              a.kind,
              !f ? "Not set up" : !f.confirmedAt ? "Setup started" : f.lockedUntil && f.lockedUntil > now ? `Locked until ${when(f.lockedUntil.toISOString())}` : "Active",
              f?.confirmedAt ? String(f.recoveryHashes.length) : "—",
              String(sessions.filter((s) => s.user.email.toLowerCase() === a.email).length),
            ];
          })}
          empty="No admins configured."
        />
        {ctx.bootstrap && (
          <div className="grid gap-4 border-t border-[var(--color-border)] px-4 py-4 md:grid-cols-2">
            <ActionButton action="admin-add" label="Add admin" inputName="email" inputPlaceholder="email of a signed-up user" />
            <ActionButton action="admin-remove" label="Remove admin" inputName="email" inputPlaceholder="email" tone="danger" />
            <ActionButton action="factor-reset" label="Reset second factor" inputName="email" inputPlaceholder="email" tone="danger" />
            <ActionButton action="sessions-revoke-user" label="Sign admin out everywhere" inputName="email" inputPlaceholder="email" />
          </div>
        )}
      </Section>
    </div>
  );
}
