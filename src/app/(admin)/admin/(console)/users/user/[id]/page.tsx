import Link from "next/link";
import { notFound } from "next/navigation";

import { prisma } from "@/lib/prisma";
import AdminSavingsReport from "@/components/admin/AdminSavingsReport";
import { PageHeader } from "@/components/admin/ui";
import { requireAdminPage } from "@/lib/admin/request";

export const dynamic = "force-dynamic";

export default async function AdminUserDetailPage({ params }: { params: { id: string } }) {
  await requireAdminPage();
  const user = await prisma.user.findUnique({
    where: { id: params.id },
    select: { id: true, name: true, email: true, createdAt: true, memberships: { select: { business: { select: { id: true, name: true } } } } },
  });
  if (!user) notFound();
  return (
    <div className="space-y-5">
      <Link href="/admin/users" className="text-[10px] text-[var(--color-foreground-muted)] underline">← Users and businesses</Link>
      <PageHeader
        title={user.name ?? user.email}
        description={`${user.email} · joined ${user.createdAt.toISOString().slice(0, 10)} · personal requests below${
          user.memberships.length ? ` · member of ${user.memberships.map((m) => m.business.name).join(", ")}` : ""
        }`}
      />
      <AdminSavingsReport endpoint={`/admin/api/report/user/${user.id}`} />
    </div>
  );
}
