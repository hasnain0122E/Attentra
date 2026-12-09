"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import BusinessMetricCard from "@/components/business/overview/BusinessMetricCard";
import { formatDisplayCurrency } from "@/lib/currency/display-currency";
import type { DailyPoint, MixRow, SavingsReport as Report } from "@/lib/insights/savings";

interface SavingsReportData extends Report {
  range: { from: string; to: string };
  synthetic: "include" | "exclude" | "only";
  baselineModel: string | null;
  rowLimitReached: boolean;
}

interface SavingsReportProps {
  /** API endpoint returning the savings report for an authorised scope. */
  endpoint: string;
  /** Offer the "include test traffic" switch (business scope only). */
  allowSyntheticToggle?: boolean;
}

type RangeChoice = 7 | 30 | 90 | "custom";

const pct = (value: number) => `${(value * 100).toFixed(1)}%`;
const today = () => new Date().toISOString().slice(0, 10);
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

const panel = "rounded-[24px] border border-[var(--color-border)] bg-[var(--color-surface)]";
const eyebrow = "font-mono text-[9px] uppercase tracking-[0.14em]";

export default function SavingsReport({ endpoint, allowSyntheticToggle = false }: SavingsReportProps) {
  const [range, setRange] = useState<RangeChoice>(30);
  const [from, setFrom] = useState(daysAgo(30));
  const [to, setTo] = useState(today());
  const [includeSynthetic, setIncludeSynthetic] = useState(false);
  const [data, setData] = useState<SavingsReportData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const query = useMemo(() => {
    const params = new URLSearchParams();
    if (range === "custom") {
      params.set("from", from);
      params.set("to", to);
    } else {
      params.set("days", String(range));
    }
    if (includeSynthetic) params.set("synthetic", "include");
    return params.toString();
  }, [range, from, to, includeSynthetic]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${endpoint}?${query}`, { cache: "no-store", headers: { Accept: "application/json" } });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json?.error?.message ?? "Unable to load the report");
      setData(json.data as SavingsReportData);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load the report");
    } finally {
      setLoading(false);
    }
  }, [endpoint, query]);

  useEffect(() => {
    void load();
  }, [load]);

  const totals = data?.totals;
  const quality = data?.quality;

  return (
    <div className="space-y-5">
      {/* Controls */}
      <section className={`${panel} flex flex-col gap-4 px-5 py-5 sm:flex-row sm:items-end sm:justify-between sm:px-6`}>
        <div>
          <div className={`${eyebrow} text-[var(--color-accent)]`}>Savings report</div>
          <h1 className="mt-2 font-reservation text-[1.65rem] font-normal tracking-[-0.025em] text-[var(--color-foreground)]">
            What routing saved, from recorded requests.
          </h1>
        </div>

        <div className="flex flex-wrap items-end gap-2">
          <div role="group" aria-label="Date range" className="flex rounded-full border border-[var(--color-border)] p-1">
            {([7, 30, 90, "custom"] as const).map((choice) => (
              <button
                key={choice}
                type="button"
                aria-pressed={range === choice}
                onClick={() => setRange(choice)}
                className={[
                  "rounded-full px-3 py-1.5 text-[10px] font-medium transition-colors",
                  range === choice
                    ? "bg-[var(--color-foreground)] text-[var(--color-surface)]"
                    : "text-[var(--color-foreground-secondary)] hover:bg-[var(--color-surface-soft)]",
                ].join(" ")}
              >
                {choice === "custom" ? "Custom" : `${choice} days`}
              </button>
            ))}
          </div>

          {range === "custom" && (
            <div className="flex items-end gap-2">
              <label className="flex flex-col gap-1 text-[9px] text-[var(--color-foreground-muted)]">
                From
                <input
                  type="date"
                  value={from}
                  max={to}
                  onChange={(e) => setFrom(e.target.value)}
                  className="rounded-full border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-1.5 text-[10px] text-[var(--color-foreground)]"
                />
              </label>
              <label className="flex flex-col gap-1 text-[9px] text-[var(--color-foreground-muted)]">
                To
                <input
                  type="date"
                  value={to}
                  min={from}
                  max={today()}
                  onChange={(e) => setTo(e.target.value)}
                  className="rounded-full border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-1.5 text-[10px] text-[var(--color-foreground)]"
                />
              </label>
            </div>
          )}

          {allowSyntheticToggle && (
            <label className="flex items-center gap-2 rounded-full border border-[var(--color-border)] px-3 py-2 text-[10px] text-[var(--color-foreground-secondary)]">
              <input
                type="checkbox"
                checked={includeSynthetic}
                onChange={(e) => setIncludeSynthetic(e.target.checked)}
              />
              Include test traffic
            </label>
          )}

          <a
            href={`${endpoint}?${query}&format=csv`}
            className="rounded-full border border-[var(--color-border)] px-4 py-2 text-[10px] font-medium text-[var(--color-foreground)] transition-colors hover:bg-[var(--color-surface-soft)]"
          >
            Export CSV
          </a>
        </div>
      </section>

      {loading && !data && (
        <div className="space-y-5" aria-busy="true">
          <div className="h-36 animate-pulse rounded-2xl bg-[var(--color-surface-soft)]" />
          <div className="h-64 animate-pulse rounded-2xl bg-[var(--color-surface-soft)]" />
        </div>
      )}

      {error && (
        <section role="alert" className={`${panel} flex flex-col gap-3 px-6 py-7`}>
          <p className="text-[11px] text-[var(--color-foreground-secondary)]">{error}</p>
          <button
            type="button"
            onClick={() => void load()}
            className="w-fit rounded-full border border-[var(--color-border)] px-4 py-2 text-[10px] font-medium text-[var(--color-foreground)] hover:bg-[var(--color-surface-soft)]"
          >
            Try again
          </button>
        </section>
      )}

      {data && totals && quality && totals.requestCount === 0 && (
        <section className={`${panel} px-6 py-7`}>
          <h2 className="font-reservation text-[1.45rem] text-[var(--color-foreground)]">No requests in this range.</h2>
          <p className="mt-2 text-[11px] leading-5 text-[var(--color-foreground-secondary)]">
            Savings appear here once requests run through Attentra. Try a longer range
            {allowSyntheticToggle ? " or include test traffic" : ""}.
          </p>
        </section>
      )}

      {data && totals && quality && totals.requestCount > 0 && (
        <div className={["space-y-5", loading ? "opacity-60" : ""].join(" ")}>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
            <BusinessMetricCard
              label="Actual cost"
              value={formatDisplayCurrency(totals.actualCost)}
              detail="Recorded cost of every request in range, retries and fallbacks included."
            />
            <BusinessMetricCard
              label="Baseline cost"
              value={formatDisplayCurrency(totals.baselineCost)}
              detail={`What the ${totals.comparedCount} compared requests would have cost on the baseline model.`}
            />
            <BusinessMetricCard
              accent
              label={data.baselineModel ? `Saved vs ${data.baselineModel}` : "Saved"}
              value={formatDisplayCurrency(totals.saved)}
              change={totals.baselineCost > 0 ? `${totals.savedPercentage.toFixed(1)}% saved` : undefined}
              detail={`Baseline cost minus actual cost (after retries and fallbacks) of the same ${totals.comparedCount} requests.`}
            />
            <BusinessMetricCard
              label="Requests"
              value={totals.requestCount.toLocaleString()}
              detail={data.synthetic === "include" ? "Real and test traffic." : "Real traffic only (test traffic excluded)."}
            />
            <BusinessMetricCard
              label="Answered"
              value={pct(totals.answeredRate)}
              detail={`${totals.answeredCount} of ${totals.requestCount} returned a non-empty answer.`}
            />
          </div>

          <p className="px-1 text-[10px] leading-5 text-[var(--color-foreground-muted)]">
            {data.baselineModel
              ? `Baseline = always using ${data.baselineModel}, priced at the same recorded token counts. `
              : "No baseline model is configured, so savings cannot be calculated. "}
            Savings count only requests that were answered and have both costs recorded ({totals.comparedCount} of{" "}
            {totals.requestCount}); failed and empty requests appear in the error rate instead.
            {data.rowLimitReached ? " This range hit the row limit: narrow it for exact totals." : ""}
          </p>

          <DailyChart points={data.daily} />

          <div className="grid gap-5 xl:grid-cols-2">
            <MixTable title="Model mix" rows={data.byModel} />
            <MixTable title="Provider mix" rows={data.byProvider} />
          </div>

          <section className={`${panel} overflow-hidden`}>
            <div className="border-b border-[var(--color-border)] px-5 py-4 sm:px-6">
              <div className={`${eyebrow} text-[var(--color-foreground-muted)]`}>Answer quality</div>
            </div>
            <dl className="grid gap-px bg-[var(--color-border)] sm:grid-cols-2 xl:grid-cols-4">
              <Stat
                label="Thumbs up"
                value={quality.ratedCount > 0 ? pct(quality.thumbsUpRate) : "No ratings"}
                note={`${quality.thumbsUp} up · ${quality.thumbsDown} down`}
              />
              <Stat
                label="Fallback rate"
                value={quality.withAttempts > 0 ? pct(quality.fallbackRate) : "Unknown"}
                note={
                  quality.fallbackUnknown > 0
                    ? `Of ${quality.withAttempts} with attempt logs; ${quality.fallbackUnknown} older unknown`
                    : "Another model answered after the first failed"
                }
              />
              <Stat label="Error rate" value={pct(quality.errorRate)} note="Failed or empty answers" />
              <Stat label="Cut-off rate" value={pct(quality.truncatedRate)} note="Answer hit the length limit" />
            </dl>
          </section>
        </div>
      )}
    </div>
  );
}

function Stat({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="bg-[var(--color-surface)] p-5 sm:p-6">
      <dt className={`${eyebrow} text-[var(--color-foreground-muted)]`}>{label}</dt>
      <dd className="mt-4 font-reservation text-[1.8rem] leading-none tracking-[-0.03em] text-[var(--color-foreground)]">
        {value}
      </dd>
      <dd className="mt-2 text-[10px] text-[var(--color-foreground-muted)]">{note}</dd>
    </div>
  );
}

function MixTable({ title, rows }: { title: string; rows: MixRow[] }) {
  return (
    <section className={`${panel} overflow-hidden`}>
      <div className="border-b border-[var(--color-border)] px-5 py-4 sm:px-6">
        <h2 className={`${eyebrow} text-[var(--color-foreground-muted)]`}>{title}</h2>
      </div>
      {rows.length === 0 ? (
        <p className="px-6 py-6 text-[11px] text-[var(--color-foreground-secondary)]">No served requests in range.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[11px]">
            <thead className={`${eyebrow} text-[var(--color-foreground-muted)]`}>
              <tr>
                <th scope="col" className="px-5 py-3 font-normal sm:px-6">Name</th>
                <th scope="col" className="px-3 py-3 text-right font-normal">Requests</th>
                <th scope="col" className="px-3 py-3 text-right font-normal">Share</th>
                <th scope="col" className="px-3 py-3 text-right font-normal">Cost</th>
                <th scope="col" className="px-5 py-3 text-right font-normal sm:px-6">Cost share</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.key} className="border-t border-[var(--color-border)] text-[var(--color-foreground)]">
                  <th scope="row" className="px-5 py-3 font-medium sm:px-6">
                    <div>{row.label}</div>
                    <div aria-hidden="true" className="mt-1.5 h-1 rounded-full bg-[var(--color-surface-soft)]">
                      <div
                        className="h-1 rounded-full bg-[var(--color-accent)]"
                        style={{ width: `${Math.max(2, row.requestShare * 100)}%` }}
                      />
                    </div>
                  </th>
                  <td className="px-3 py-3 text-right tabular-nums">{row.requests}</td>
                  <td className="px-3 py-3 text-right tabular-nums">{pct(row.requestShare)}</td>
                  <td className="px-3 py-3 text-right tabular-nums">{formatDisplayCurrency(row.cost)}</td>
                  <td className="px-5 py-3 text-right tabular-nums sm:px-6">{pct(row.costShare)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function DailyChart({ points }: { points: DailyPoint[] }) {
  const width = 720;
  const height = 200;
  const pad = { top: 12, right: 12, bottom: 24, left: 12 };
  const max = Math.max(...points.map((p) => Math.max(p.actualCost, p.baselineCost)), 0);
  const x = (i: number) =>
    pad.left + (points.length <= 1 ? 0 : (i / (points.length - 1)) * (width - pad.left - pad.right));
  const y = (v: number) => pad.top + (max > 0 ? (1 - v / max) * (height - pad.top - pad.bottom) : height - pad.top - pad.bottom);
  const line = (key: "actualCost" | "baselineCost") =>
    points.map((p, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(p[key]).toFixed(1)}`).join(" ");
  const first = points[0]?.date;
  const last = points[points.length - 1]?.date;

  return (
    <section className={`${panel} overflow-hidden`}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-border)] px-5 py-4 sm:px-6">
        <h2 className={`${eyebrow} text-[var(--color-foreground-muted)]`}>Daily cost: actual vs baseline</h2>
        <div className="flex items-center gap-4 text-[10px] text-[var(--color-foreground-secondary)]">
          <span className="flex items-center gap-1.5">
            <span aria-hidden="true" className="h-0.5 w-4 bg-[var(--color-accent)]" /> Actual
          </span>
          <span className="flex items-center gap-1.5">
            <span aria-hidden="true" className="h-0.5 w-4 border-t border-dashed border-[var(--color-foreground-muted)]" /> Baseline
          </span>
        </div>
      </div>

      <div className="px-3 py-4 sm:px-4">
        {max === 0 ? (
          <p className="px-3 py-8 text-center text-[11px] text-[var(--color-foreground-secondary)]">
            No compared cost in this range yet.
          </p>
        ) : (
          <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-labelledby="daily-cost-title" className="h-auto w-full">
            <title id="daily-cost-title">
              Daily actual cost compared with baseline cost from {first} to {last}. Full values are in the table below.
            </title>
            <line x1={pad.left} x2={width - pad.right} y1={height - pad.bottom} y2={height - pad.bottom} stroke="var(--color-border)" />
            <path d={line("baselineCost")} fill="none" stroke="var(--color-foreground-muted)" strokeWidth={1.5} strokeDasharray="4 4" />
            <path d={line("actualCost")} fill="none" stroke="var(--color-accent)" strokeWidth={2} />
            <text x={pad.left} y={height - 6} fontSize={10} fill="var(--color-foreground-muted)">{first}</text>
            <text x={width - pad.right} y={height - 6} fontSize={10} textAnchor="end" fill="var(--color-foreground-muted)">{last}</text>
          </svg>
        )}

        <details className="mt-2 px-3">
          <summary className="cursor-pointer text-[10px] text-[var(--color-foreground-secondary)]">Show daily values</summary>
          <div className="mt-2 max-h-64 overflow-auto">
            <table className="w-full text-left text-[10px] text-[var(--color-foreground)]">
              <thead className="text-[var(--color-foreground-muted)]">
                <tr>
                  <th scope="col" className="py-1.5 font-normal">Day (UTC)</th>
                  <th scope="col" className="py-1.5 text-right font-normal">Requests</th>
                  <th scope="col" className="py-1.5 text-right font-normal">Actual</th>
                  <th scope="col" className="py-1.5 text-right font-normal">Baseline</th>
                </tr>
              </thead>
              <tbody>
                {points.map((p) => (
                  <tr key={p.date} className="border-t border-[var(--color-border)]">
                    <th scope="row" className="py-1.5 font-normal">{p.date}</th>
                    <td className="py-1.5 text-right tabular-nums">{p.requests}</td>
                    <td className="py-1.5 text-right tabular-nums">{formatDisplayCurrency(p.actualCost)}</td>
                    <td className="py-1.5 text-right tabular-nums">{formatDisplayCurrency(p.baselineCost)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </div>
    </section>
  );
}
