import Link from "next/link";
import { notFound } from "next/navigation";

import { prisma } from "@/lib/prisma";
import AdminSavingsReport from "@/components/admin/AdminSavingsReport";
import { PageHeader } from "@/components/admin/ui";
import { requireAdminPage } from "@/lib/admin/request";

export const dynamic = "force-dynamic";

export default async function AdminBusinessDetailPage({ params }: { params: { id: string } }) {
  await requireAdminPage();
  const business = await prisma.business.findUnique({
    where: { id: params.id },
    select: { id: true, name: true, createdAt: true, baselineModel: { select: { displayName: true } }, _count: { select: { memberships: true } } },
  });
  if (!business) notFound();
  return (
    <div className="space-y-5">
      <Link href="/admin/users" className="text-[10px] text-[var(--color-foreground-muted)] underline">← Users and businesses</Link>
      <PageHeader
        title={business.name}
        description={`${business._count.memberships} members · created ${business.createdAt.toISOString().slice(0, 10)} · baseline ${business.baselineModel?.displayName ?? "not set"}`}
      />
      <AdminSavingsReport endpoint={`/admin/api/report/business/${business.id}`} />
    </div>
  );
}
