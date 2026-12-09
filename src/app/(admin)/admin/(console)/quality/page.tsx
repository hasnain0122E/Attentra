import { prisma } from "@/lib/prisma";
import ActionButton from "@/components/admin/ActionButton";
import { PageHeader, Section, Table, when } from "@/components/admin/ui";
import { requireAdminPage } from "@/lib/admin/request";
import { loadQualityArtifacts, loadQualityPriorSummary } from "@/lib/insights/admin";
import { settingRaw } from "@/lib/settings/runtime";

export const dynamic = "force-dynamic";
export const metadata = { title: "Quality model" };

export default async function AdminQualityPage() {
  await requireAdminPage();
  const [artifacts, priors] = await Promise.all([loadQualityArtifacts(prisma), loadQualityPriorSummary(prisma)]);
  const live = artifacts.live;
  const mode = settingRaw("ROUTING_QUALITY_ARTIFACT")?.trim() || "off";

  return (
    <div className="space-y-5">
      <PageHeader
        title="Quality model"
        description={`The trained quality-model artifact is ${mode === "on" ? "ON" : "off"} for routing (ROUTING_QUALITY_ARTIFACT). Rolling back publishes the chosen version as a new live version, like the Python CLI.`}
      />
      <Section
        title={live ? `Live version v${live.version}` : "No live version"}
        note={live ? `Trained ${when(live.trainedAt)} · gate ${live.gate ?? "not recorded"} · updated ${when(live.updatedAt)}` : "Publish one with the ML pipeline."}
      >
        <Table head={["Metric", "Value"]} rows={(live?.metrics ?? []).map((m) => [m.key, m.value])} empty="No metrics recorded." />
      </Section>
      <Section title="History" note="Roll back is dangerous: it changes predicted quality for every request when the artifact is on. Needs the typed phrase and a fresh code.">
        <Table
          align="left"
          head={["Version", "Trained", "Gate", "Action"]}
          rows={artifacts.history.map((h) => [
            `v${h.version}`,
            when(h.trainedAt ?? h.updatedAt),
            h.gate ?? "—",
            live && h.version === live.version ? (
              "Live"
            ) : (
              <ActionButton key={h.version} action="quality-rollback" label={`Roll back to v${h.version}`} body={{ version: h.version }} tone="danger" showResult />
            ),
          ])}
          empty="No history versions."
        />
      </Section>
      <Section title="Measured quality priors">
        <p className="px-4 py-4 text-[11px] text-[var(--color-foreground-secondary)]">
          {priors.rows} rows from graded eval runs, last updated {when(priors.lastUpdated)}. Eval run summaries are not stored in the database yet.
        </p>
      </Section>
    </div>
  );
}
