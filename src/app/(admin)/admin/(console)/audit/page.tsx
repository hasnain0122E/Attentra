import Link from "next/link";

import { prisma } from "@/lib/prisma";
import { PageHeader, Section, Table, searchValue, when } from "@/components/admin/ui";
import { requireAdminPage } from "@/lib/admin/request";

export const dynamic = "force-dynamic";
export const metadata = { title: "Audit log" };

const PAGE_SIZE = 50;

function summary(value: unknown): string {
  if (value === null || value === undefined) return "—";
  const text = JSON.stringify(value);
  return text.length > 140 ? `${text.slice(0, 140)}…` : text;
}

/** Read-only: the audit log can't be edited or deleted from the console. */
export default async function AdminAuditPage({ searchParams }: { searchParams: Record<string, string | string[] | undefined> }) {
  await requireAdminPage();
  const page = Math.max(1, Number(searchValue(searchParams.page)) || 1);
  const action = searchValue(searchParams.action)?.slice(0, 60);
  const where = action ? { action: { startsWith: action } } : {};
  const [rows, total] = await Promise.all([
    prisma.adminAuditLog.findMany({ where, orderBy: { at: "desc" }, skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE }),
    prisma.adminAuditLog.count({ where }),
  ]);
  const filters = ["login", "setting", "action", "session", "enrol", "recovery", "export"];

  return (
    <div className="space-y-5">
      <PageHeader title="Audit log" description={`${total} entries. Append-only: nothing here can be edited or deleted.`}>
        <nav aria-label="Filter" className="flex flex-wrap gap-1">
          <Link href="/admin/audit" className="rounded-full border border-[var(--color-border)] px-3 py-1 text-[10px]">All</Link>
          {filters.map((f) => (
            <Link key={f} href={`/admin/audit?action=${f}`} aria-current={action === f ? "page" : undefined} className="rounded-full border border-[var(--color-border)] px-3 py-1 text-[10px]">
              {f}
            </Link>
          ))}
        </nav>
      </PageHeader>
      <Section title={`Page ${page}`}>
        <Table
          align="left"
          head={["When", "Who", "Action", "Target", "Before → after", "IP", "Note"]}
          rows={rows.map((r) => [
            when(r.at.toISOString()),
            r.actorEmail ?? "—",
            r.action,
            r.target ?? "—",
            `${summary(r.before)} → ${summary(r.after)}`,
            r.ip ?? "—",
            r.note ?? "—",
          ])}
          empty="No entries yet."
        />
      </Section>
      <div className="flex gap-2 text-[11px]">
        {page > 1 && <Link className="underline" href={`/admin/audit?page=${page - 1}${action ? `&action=${action}` : ""}`}>Newer</Link>}
        {page * PAGE_SIZE < total && <Link className="underline" href={`/admin/audit?page=${page + 1}${action ? `&action=${action}` : ""}`}>Older</Link>}
      </div>
    </div>
  );
}
