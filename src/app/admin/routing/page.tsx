import type { Metadata } from "next";
import Link from "next/link";

import { prisma } from "@/lib/prisma";
import { loadRoutingInsights, requireAdminOrNotFound, type RoutingInsights } from "@/lib/insights/admin";
import { parseInsightRange } from "@/lib/insights/queries";
import { parseSyntheticFilter, type SyntheticFilter } from "@/lib/synthetic";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Routing insights",
  robots: { index: false, follow: false },
};

interface PageProps {
  searchParams: Record<string, string | string[] | undefined>;
}

const panel = "rounded-[24px] border border-[var(--color-border)] bg-[var(--color-surface)] overflow-hidden";
const eyebrow = "font-mono text-[9px] uppercase tracking-[0.14em] text-[var(--color-foreground-muted)]";
const cell = "px-4 py-2.5";
const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
const usd = (v: number) => `$${v < 0.01 ? v.toFixed(6) : v.toFixed(4)}`;
const when = (iso: string | null) => (iso ? iso.replace("T", " ").slice(0, 16) + " UTC" : "—");

function one(v: string | string[] | undefined) {
  return Array.isArray(v) ? v[0] : v;
}

export default async function AdminRoutingPage({ searchParams }: PageProps) {
  // Not an admin (or signed out): behave as if the page does not exist.
  await requireAdminOrNotFound();

  const params = new URLSearchParams();
  for (const key of ["days", "from", "to"]) {
    const v = one(searchParams[key]);
    if (v) params.set(key, v);
  }
  const parsed = parseInsightRange(params);
  const range = parsed.success
    ? parsed.range
    : { from: new Date(Date.now() - 30 * 86_400_000), to: new Date() };
  const synthetic = parseSyntheticFilter(one(searchParams.synthetic), "exclude");
  const days = one(searchParams.days) ?? "30";

  const data = await loadRoutingInsights(prisma, range, synthetic);

  return (
    <main className="mx-auto max-w-6xl space-y-5 px-5 py-10 text-[var(--color-foreground)]">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className={eyebrow}>Admin</div>
          <h1 className="mt-2 font-reservation text-[2rem] tracking-[-0.03em]">Routing insights</h1>
          <p className="mt-1 text-[11px] text-[var(--color-foreground-secondary)]">
            {when(data.range.from)} → {when(data.range.to)} ·{" "}
            {synthetic === "exclude" ? "real traffic" : synthetic === "only" ? "synthetic traffic" : "real + synthetic"}
            {!parsed.success ? ` · ${parsed.error}; showing the last 30 days` : ""}
            {data.rowLimitReached ? " · row limit reached, narrow the range" : ""}
          </p>
        </div>
        <RangeLinks days={days} synthetic={synthetic} />
      </header>

      <Settings data={data} />
      <Economics data={data} />
      <Reliability data={data} />
      <TaskBandMix data={data} />
      <Artifacts data={data} />
      <Operations data={data} />
    </main>
  );
}

function RangeLinks({ days, synthetic }: { days: string; synthetic: SyntheticFilter }) {
  const link = (d: string, s: SyntheticFilter) => `/admin/routing?days=${d}&synthetic=${s}`;
  const pill = (active: boolean) =>
    [
      "rounded-full px-3 py-1.5 text-[10px] font-medium",
      active ? "bg-[var(--color-foreground)] text-[var(--color-surface)]" : "text-[var(--color-foreground-secondary)] hover:bg-[var(--color-surface-soft)]",
    ].join(" ");
  return (
    <nav aria-label="Range and traffic" className="flex flex-wrap gap-2">
      <div className="flex rounded-full border border-[var(--color-border)] p-1">
        {["7", "30", "90"].map((d) => (
          <Link key={d} href={link(d, synthetic)} aria-current={days === d ? "page" : undefined} className={pill(days === d)}>
            {d} days
          </Link>
        ))}
      </div>
      <div className="flex rounded-full border border-[var(--color-border)] p-1">
        {(["exclude", "only", "include"] as const).map((s) => (
          <Link key={s} href={link(days, s)} aria-current={synthetic === s ? "page" : undefined} className={pill(synthetic === s)}>
            {s === "exclude" ? "Real" : s === "only" ? "Synthetic" : "Both"}
          </Link>
        ))}
      </div>
    </nav>
  );
}

function Section({ title, children, note }: { title: string; children: React.ReactNode; note?: string }) {
  return (
    <section className={panel}>
      <div className="border-b border-[var(--color-border)] px-4 py-3">
        <h2 className={eyebrow}>{title}</h2>
        {note && <p className="mt-1 text-[10px] text-[var(--color-foreground-muted)]">{note}</p>}
      </div>
      {children}
    </section>
  );
}

function Table({ head, rows, empty }: { head: string[]; rows: React.ReactNode[][]; empty: string }) {
  if (rows.length === 0) return <p className="px-4 py-5 text-[11px] text-[var(--color-foreground-secondary)]">{empty}</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-[11px]">
        <thead className={eyebrow}>
          <tr>
            {head.map((h, i) => (
              <th key={h} scope="col" className={`${cell} font-normal ${i > 0 ? "text-right" : ""}`}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-t border-[var(--color-border)]">
              {r.map((c, j) =>
                j === 0 ? (
                  <th key={j} scope="row" className={`${cell} font-medium`}>{c}</th>
                ) : (
                  <td key={j} className={`${cell} text-right tabular-nums`}>{c}</td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Stats({ items }: { items: Array<[string, string, string?]> }) {
  return (
    <dl className="grid gap-px bg-[var(--color-border)] sm:grid-cols-2 lg:grid-cols-4">
      {items.map(([name, value, note]) => (
        <div key={name} className="bg-[var(--color-surface)] px-4 py-4">
          <dt className={eyebrow}>{name}</dt>
          <dd className="mt-2 font-reservation text-[1.5rem] leading-none">{value}</dd>
          {note && <dd className="mt-1.5 text-[10px] text-[var(--color-foreground-muted)]">{note}</dd>}
        </div>
      ))}
    </dl>
  );
}

function Settings({ data }: { data: RoutingInsights }) {
  return (
    <Section title="Routing settings in effect" note="Values of the routing switches on this deployment. No secrets are shown.">
      <Table head={["Setting", "Value"]} rows={data.settings.map((s) => [s.name, s.value])} empty="" />
    </Section>
  );
}

function Economics({ data }: { data: RoutingInsights }) {
  const { totals, quality, shadow } = data;
  return (
    <Section
      title="Economics and quality"
      note="Good answer = outcome quality ≥ 0.75 (answered with no negative signal, or thumbs up). Savings use each request's recorded baseline cost at the same token counts."
    >
      <Stats
        items={[
          ["Requests", totals.requestCount.toLocaleString(), `${pct(totals.answeredRate)} answered`],
          ["Cost per good answer", quality.costPerGoodAnswer !== null ? usd(quality.costPerGoodAnswer) : "—", `${quality.goodAnswers} good answers · ${usd(totals.actualCost)} total`],
          ["Saved vs baseline", totals.baselineCost > 0 ? `${totals.savedPercentage.toFixed(1)}%` : "—", `${usd(totals.saved)} over ${totals.comparedCount} compared`],
          ["Fallback rate", pct(quality.fallbackRate), `Error ${pct(quality.errorRate)} · cut-off ${pct(quality.truncatedRate)}`],
          ["Bandit ≠ served", shadow.banditCompared ? pct(shadow.banditDiffersRate) : "—", `${shadow.banditDiffers} of ${shadow.banditCompared} decisions with a bandit pick`],
          ["Difficulty v2 ≠ legacy band", shadow.difficultyCompared ? pct(shadow.difficultyDiffersRate) : "—", `${shadow.difficultyDiffers} of ${shadow.difficultyCompared} decisions with a v2 band`],
          ["Thumbs up", quality.ratedCount ? pct(quality.thumbsUpRate) : "—", `${quality.thumbsUp} up · ${quality.thumbsDown} down`],
        ]}
      />
    </Section>
  );
}

function Reliability({ data }: { data: RoutingInsights }) {
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Section title="Provider reliability" note="From recorded execution attempts (every primary, retry and fallback call).">
        <Table
          head={["Provider", "Attempts", "Failed", "Empty answers"]}
          rows={data.providerReliability.map((p) => [p.provider, p.attempts, `${p.failed} (${pct(p.failedRate)})`, `${p.empty} (${pct(p.emptyRate)})`])}
          empty="No recorded attempts in this range."
        />
      </Section>
      <Section title="Provider mix" note="Served requests and recorded actual cost.">
        <Table
          head={["Provider", "Requests", "Share", "Cost"]}
          rows={data.byProvider.map((p) => [p.label, p.requests, pct(p.requestShare), usd(p.cost)])}
          empty="No served requests in this range."
        />
      </Section>
    </div>
  );
}

function TaskBandMix({ data }: { data: RoutingInsights }) {
  return (
    <Section title="Model mix by task type and band" note="Band is the legacy complexity level stored on the decision.">
      <Table
        head={["Task / band", "Requests", "Models served"]}
        rows={data.taskBandMix.map((r) => [
          `${r.taskType} · ${r.band}`,
          r.requests,
          r.models.map((m) => `${m.label} ${pct(m.share)}`).join(", "),
        ])}
        empty="No served requests in this range."
      />
    </Section>
  );
}

function Artifacts({ data }: { data: RoutingInsights }) {
  const live = data.artifacts.live;
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Section
        title="Quality model"
        note={live ? `Live v${live.version} · trained ${when(live.trainedAt)} · gate ${live.gate ?? "not recorded"}` : "No quality-model artifact published."}
      >
        <Table head={["Metric", "Value"]} rows={(live?.metrics ?? []).map((m) => [m.key, m.value])} empty="No metrics recorded." />
        <div className="border-t border-[var(--color-border)] px-4 py-3 text-[10px] text-[var(--color-foreground-secondary)]">
          Versions available for rollback:{" "}
          {data.artifacts.history.length
            ? data.artifacts.history.map((h) => `v${h.version} (${when(h.trainedAt ?? h.updatedAt)})`).join(", ")
            : "none"}
        </div>
      </Section>
      <Section title="Eval summary">
        <p className="px-4 py-4 text-[11px] text-[var(--color-foreground-secondary)]">
          No saved eval run. Eval runs are kept as local report files and are not read at runtime.
        </p>
        <p className="border-t border-[var(--color-border)] px-4 py-3 text-[10px] text-[var(--color-foreground-secondary)]">
          Measured quality priors in the database: {data.qualityPriors.rows} rows, last updated {when(data.qualityPriors.lastUpdated)}.
        </p>
      </Section>
    </div>
  );
}

function Operations({ data }: { data: RoutingInsights }) {
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Section title="Latest pricing sync">
        <Table
          head={["Provider", "Status", "When", "Models / prices"]}
          rows={data.pricing.map((p) => [
            p.provider,
            p.latest?.status ?? "never",
            when(p.latest?.startedAt ?? p.lastPricingSyncAt),
            p.latest ? `${p.latest.modelsSynced} / ${p.latest.pricesUpdated}` : "—",
          ])}
          empty="No providers."
        />
      </Section>
      <Section title="Models on an unavailable hold">
        <Table
          head={["Model", "Provider", "Since", "Reason"]}
          rows={data.holds.map((h) => [h.model, h.provider, when(h.since), h.reason ?? "—"])}
          empty="No models are on hold."
        />
      </Section>
    </div>
  );
}
