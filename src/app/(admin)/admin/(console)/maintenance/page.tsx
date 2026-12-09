import { prisma } from "@/lib/prisma";
import ActionButton from "@/components/admin/ActionButton";
import { PageHeader, Section, Table, when } from "@/components/admin/ui";
import { databaseStatus, syncCooldown, syntheticCounts } from "@/lib/admin/maintenance";
import { requireAdminPage } from "@/lib/admin/request";
import { loadPricingSyncStatus } from "@/lib/insights/admin";

export const dynamic = "force-dynamic";
export const metadata = { title: "Maintenance" };

export default async function AdminMaintenancePage() {
  await requireAdminPage();
  const [db, synthetic, pricing, cooldown] = await Promise.all([
    databaseStatus(prisma).catch((e: unknown) => ({ error: e instanceof Error ? e.message.slice(0, 200) : "Database unreachable" })),
    syntheticCounts(prisma),
    loadPricingSyncStatus(prisma),
    syncCooldown(prisma),
  ]);

  return (
    <div className="space-y-5">
      <PageHeader title="Maintenance" description="Every action here is recorded in the audit log." />

      <Section
        title="Price and catalog sync"
        note={`Runs the same code as the daily cron: pricing first, then provider model listings. At most once every 5 minutes.${cooldown ? ` Next allowed after ${when(cooldown.toISOString())}.` : ""}`}
      >
        <div className="flex flex-col gap-3 px-4 py-4">
          <ActionButton action="price-sync" label="Run price sync now" showResult />
          <ActionButton action="catalog-sync" label="Run catalog sync only" showResult />
        </div>
        <Table
          head={["Provider", "Last status", "When", "Models / prices"]}
          rows={pricing.map((p) => [p.provider, p.latest?.status ?? "never", when(p.latest?.startedAt ?? p.lastPricingSyncAt), p.latest ? `${p.latest.modelsSynced} / ${p.latest.pricesUpdated}` : "—"])}
          empty="No providers."
        />
      </Section>

      <Section title="Database status" note="Read-only. The console never runs migrations.">
        {"error" in db ? (
          <p role="alert" className="px-4 py-4 text-[11px] text-red-600">{db.error}</p>
        ) : (
          <div className="space-y-3 px-4 py-4 text-[11px]">
            <p>
              Connection latency: <strong>{db.latencyMs} ms</strong>
            </p>
            {"error" in db.migrations ? (
              <p className="text-red-600">Could not read migrations: {db.migrations.error}</p>
            ) : db.migrations.upToDate ? (
              <p className="text-[var(--color-success)]">Migrations are up to date ({db.migrations.applied} applied).</p>
            ) : (
              <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3">
                <p>
                  {db.migrations.pending.length} pending: {db.migrations.pending.join(", ") || "none"}
                  {db.migrations.failed.length ? ` · failed: ${db.migrations.failed.join(", ")}` : ""}
                </p>
                <p className="mt-1">
                  Run locally against this database: <code className="font-mono">{db.command}</code> (production deploys run it in vercel-build).
                </p>
              </div>
            )}
            <Table head={["Table", "Rows"]} rows={Object.entries(db.counts).map(([k, v]) => [k, v.toLocaleString()])} empty="" />
          </div>
        )}
      </Section>

      <Section
        title="Synthetic data"
        note={`syn_ rows: ${synthetic.requests} requests, ${synthetic.decisions} decisions, ${synthetic.attempts} attempts, ${synthetic.outcomes} outcomes. Deleting removes them in one transaction (children first). Live evidence and the bandit lose this history.`}
      >
        <div className="px-4 py-4">
          <ActionButton action="synthetic-delete" label="Delete synthetic data" tone="danger" showResult />
        </div>
      </Section>

      <Section title="Settings cache" note="Settings are cached for 30 seconds per server. Reload forces this server to read them now.">
        <div className="px-4 py-4">
          <ActionButton action="reload-settings" label="Reload settings" />
        </div>
      </Section>

      <Section title="Nightly ML workflow" note="No GitHub token is configured for the console, so it can't trigger the workflow.">
        <p className="px-4 py-4 text-[11px] leading-5 text-[var(--color-foreground-secondary)]">
          Run it from GitHub (Actions → ml-nightly → Run workflow) or with <code className="font-mono">gh workflow run ml-nightly.yml</code>.
        </p>
      </Section>
    </div>
  );
}
