import { prisma } from "@/lib/prisma";
import ActionButton from "@/components/admin/ActionButton";
import { CsvLink, PageHeader, Section, Table, when } from "@/components/admin/ui";
import { listModels } from "@/lib/admin/maintenance";
import { requireAdminPage } from "@/lib/admin/request";

export const dynamic = "force-dynamic";
export const metadata = { title: "Models and pricing" };

const per1k = (v: number) => `$${v.toFixed(5)}`;

export default async function AdminModelsPage() {
  await requireAdminPage();
  const models = await listModels(prisma);
  const active = models.filter((m) => m.active).length;
  const held = models.filter((m) => m.hold).length;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Models and pricing"
        description={`${models.length} models · ${active} active · ${held} on hold. Catalog sync can change "active" again when a provider's listing changes.`}
      />
      <Section title="Catalog" action={<CsvLink href="/admin/api/export?table=catalog" />} note="Prices are per 1,000 tokens. Activating, deactivating and clearing holds are sensitive and audited.">
        <Table
          align="left"
          head={["Model", "Provider", "Tier", "Input / output", "Last price change", "Status", "Actions"]}
          rows={models.map((m) => [
            <span key="n">
              {m.displayName}
              <code className="ml-2 font-mono text-[9px] font-normal text-[var(--color-foreground-muted)]">{m.modelIdentifier}</code>
            </span>,
            m.provider,
            m.tier ?? "—",
            `${per1k(m.inputPricePer1k)} / ${per1k(m.outputPricePer1k)}`,
            when(m.lastPriceChange),
            m.hold ? (
              <span key="h" className="text-amber-700">
                On hold until {when(m.hold.until)}
                {m.hold.reason ? ` · ${m.hold.reason}` : ""}
              </span>
            ) : m.active ? (
              "Active"
            ) : (
              "Inactive"
            ),
            <div key="a" className="flex flex-wrap gap-2">
              <ActionButton action="model-active" label={m.active ? "Deactivate" : "Activate"} body={{ modelId: m.id, active: !m.active }} />
              {m.hold && <ActionButton action="clear-hold" label="Clear hold" body={{ modelId: m.id }} />}
            </div>,
          ])}
          empty="No models in the registry."
        />
      </Section>
    </div>
  );
}
