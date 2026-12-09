import { prisma } from "@/lib/prisma";
import { BarChart, CsvLink, PageHeader, RangeLinks, Section, Stats, Table, pct, usd, when } from "@/components/admin/ui";
import { loadPlatformAnalysis } from "@/lib/admin/analysis";
import { pageRange } from "@/lib/admin/page-params";
import { requireAdminPage } from "@/lib/admin/request";
import { loadPricingSyncStatus, loadQualityArtifacts, loadUnavailableModels, readRoutingSettings } from "@/lib/insights/admin";

export const dynamic = "force-dynamic";
export const metadata = { title: "Overview" };

interface PageProps {
  searchParams: Record<string, string | string[] | undefined>;
}

export default async function AdminOverviewPage({ searchParams }: PageProps) {
  await requireAdminPage();
  const { range, days, synthetic, query } = pageRange(searchParams);
  const [data, artifacts, pricing, holds] = await Promise.all([
    loadPlatformAnalysis(prisma, range, synthetic),
    loadQualityArtifacts(prisma),
    loadPricingSyncStatus(prisma),
    loadUnavailableModels(prisma),
  ]);
  const { totals, quality, shadow } = data;
  const csv = (table: string) => `/admin/api/export?table=${table}&${query}`;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Overview"
        description={`All users and businesses · ${when(data.range.from)} → ${when(data.range.to)}${data.rowLimitReached ? " · row limit reached, narrow the range" : ""}`}
      >
        <RangeLinks base="/admin" days={days} synthetic={synthetic} />
      </PageHeader>

      <Section
        title="Platform totals"
        note="Good answer = outcome quality ≥ 0.75. Savings use each request's recorded baseline at the same token counts. Fallbacks are counted only from recorded execution attempts."
      >
        <Stats
          items={[
            ["Requests", totals.requestCount.toLocaleString(), `${pct(totals.answeredRate)} answered`],
            ["Active users", String(totals.activeUsers), `${totals.activeBusinesses} active businesses`],
            ["Actual cost", usd(totals.actualCost), "Retries and fallbacks included"],
            ["Baseline cost", usd(totals.baselineCost), `${totals.comparedCount} compared requests`],
            ["Saved", totals.baselineCost > 0 ? `${totals.savedPercentage.toFixed(1)}%` : "—", usd(totals.saved)],
            ["Good-answer rate", pct(totals.goodAnswerRate), `Cost per good answer ${quality.costPerGoodAnswer !== null ? usd(quality.costPerGoodAnswer) : "—"}`],
            [
              "Fallback rate",
              quality.withAttempts ? pct(quality.fallbackRate) : "Unknown",
              `${quality.fallbacks} of ${quality.withAttempts} with attempt logs · ${quality.fallbackUnknown} unknown (before attempt logging)`,
            ],
            ["Error / empty answers", `${pct(quality.errorRate)} / ${pct(quality.emptyAnswerRate)}`, `Cut-off ${pct(quality.truncatedRate)}`],
          ]}
        />
      </Section>

      <div className="grid gap-5 xl:grid-cols-2">
        <Section title="Requests per day" action={<CsvLink href={csv("daily")} />}>
          <BarChart title="Requests per day" points={data.daily.map((d) => ({ label: d.date, value: d.requests }))} format={(v) => String(v)} />
        </Section>
        <Section title="Spend per day" action={<CsvLink href={csv("daily")} />}>
          <BarChart title="Spend per day" points={data.daily.map((d) => ({ label: d.date, value: d.spend }))} format={usd} />
        </Section>
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <Section title="Model mix" action={<CsvLink href={csv("models")} />}>
          <Table
            head={["Model", "Requests", "Share", "Cost"]}
            rows={data.byModel.slice(0, 15).map((m) => [m.label, m.requests, pct(m.requestShare), usd(m.cost)])}
            empty="No served requests."
          />
        </Section>
        <Section title="Provider mix and failures" action={<CsvLink href={csv("providers")} />} note="Failures and empty answers are per attempt.">
          <Table
            head={["Provider", "Requests", "Cost", "Attempts", "Failed", "Empty"]}
            rows={data.byProvider.map((p) => {
              const rel = data.providerReliability.find((r) => r.provider === p.key);
              return [p.label, p.requests, usd(p.cost), rel?.attempts ?? 0, rel ? pct(rel.failedRate) : "—", rel ? pct(rel.emptyRate) : "—"];
            })}
            empty="No served requests."
          />
        </Section>
      </div>

      <Section title="New signups per day" action={<CsvLink href={csv("signups")} />}>
        <BarChart title="New signups per day" points={data.signups.map((s) => ({ label: s.date, value: s.signups }))} format={(v) => String(v)} />
      </Section>

      <div className="grid gap-5 xl:grid-cols-2">
        <Section title="Routing settings in effect" note="Effective values after console overrides. Edit them under Routing settings.">
          <Table head={["Setting", "Value"]} rows={readRoutingSettings().map((s) => [s.name, s.value])} empty="" />
        </Section>
        <Section title="Shadow comparisons" note="How often shadow signals disagree with what was served.">
          <Stats
            items={[
              ["Bandit ≠ served", shadow.banditCompared ? pct(shadow.banditDiffersRate) : "—", `${shadow.banditDiffers} of ${shadow.banditCompared}`],
              ["Difficulty v2 ≠ legacy", shadow.difficultyCompared ? pct(shadow.difficultyDiffersRate) : "—", `${shadow.difficultyDiffers} of ${shadow.difficultyCompared}`],
            ]}
          />
        </Section>
      </div>

      <Section title="Model mix by task type and band" note="Band is the legacy complexity level stored on the decision.">
        <Table
          head={["Task / band", "Requests", "Models served"]}
          rows={data.taskBandMix.map((r) => [`${r.taskType} · ${r.band}`, r.requests, r.models.map((m) => `${m.label} ${pct(m.share)}`).join(", ")])}
          empty="No served requests."
        />
      </Section>

      <div className="grid gap-5 xl:grid-cols-3">
        <Section title="Quality model">
          <p className="px-4 py-4 text-[11px] leading-5 text-[var(--color-foreground-secondary)]">
            {artifacts.live
              ? `Live v${artifacts.live.version}, trained ${when(artifacts.live.trainedAt)}, gate ${artifacts.live.gate ?? "not recorded"}. ${artifacts.history.length} versions in history.`
              : "No quality-model artifact published."}{" "}
            <a href="/admin/quality" className="underline">Details</a>
          </p>
        </Section>
        <Section title="Latest pricing sync">
          <Table head={["Provider", "Status", "When"]} rows={pricing.map((p) => [p.provider, p.latest?.status ?? "never", when(p.latest?.startedAt ?? p.lastPricingSyncAt)])} empty="No providers." />
        </Section>
        <Section title="Models on hold">
          <Table head={["Model", "Since"]} rows={holds.map((h) => [h.model, when(h.since)])} empty="No models on hold." />
        </Section>
      </div>
    </div>
  );
}
