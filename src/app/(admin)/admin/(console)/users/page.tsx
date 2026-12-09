import Link from "next/link";

import { prisma } from "@/lib/prisma";
import { CsvLink, PageHeader, RangeLinks, Section, Table, pct, usd, when } from "@/components/admin/ui";
import { loadPlatformAnalysis, type LeaderRow } from "@/lib/admin/analysis";
import { pageRange } from "@/lib/admin/page-params";
import { requireAdminPage } from "@/lib/admin/request";

export const dynamic = "force-dynamic";
export const metadata = { title: "Users and businesses" };

interface PageProps {
  searchParams: Record<string, string | string[] | undefined>;
}

function leaderRows(rows: LeaderRow[], kind: "user" | "business") {
  return rows.map((r) => [
    <Link key={r.id} href={`/admin/users/${kind}/${r.id}`} className="underline decoration-[var(--color-border-strong)] underline-offset-2">
      {r.name}
      {r.detail && <span className="ml-2 font-normal text-[var(--color-foreground-muted)]">{r.detail}</span>}
    </Link>,
    r.requests,
    usd(r.spend),
    usd(r.saved),
    pct(r.errorRate),
  ]);
}

export default async function AdminUsersPage({ searchParams }: PageProps) {
  await requireAdminPage();
  const { range, days, synthetic, query } = pageRange(searchParams);
  const data = await loadPlatformAnalysis(prisma, range, synthetic);
  const csv = (table: string) => `/admin/api/export?table=${table}&${query}`;
  const head = ["Name", "Requests", "Spend", "Saved", "Error rate"];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Users and businesses"
        description={`Top 50 by requests · ${when(data.range.from)} → ${when(data.range.to)}. Open one to see its own savings report.`}
      >
        <RangeLinks base="/admin/users" days={days} synthetic={synthetic} />
      </PageHeader>
      <Section title="Users (personal and business requests they made)" action={<CsvLink href={csv("users")} />}>
        <Table head={head} rows={leaderRows(data.topUsers, "user")} empty="No users with requests in this range." />
      </Section>
      <Section title="Businesses" action={<CsvLink href={csv("businesses")} />}>
        <Table head={head} rows={leaderRows(data.topBusinesses, "business")} empty="No businesses with requests in this range." />
      </Section>
    </div>
  );
}
