import Link from "next/link";
import type { ReactNode } from "react";

/** Shared server-rendered building blocks for console pages. */

export const eyebrow = "font-mono text-[9px] uppercase tracking-[0.14em] text-[var(--color-foreground-muted)]";
export const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
export const usd = (v: number) => `$${Math.abs(v) < 0.01 ? v.toFixed(6) : v.toFixed(4)}`;
export const when = (iso: string | null | undefined) => (iso ? iso.replace("T", " ").slice(0, 16) + " UTC" : "—");

export function PageHeader({ title, description, children }: { title: string; description?: string; children?: ReactNode }) {
  return (
    <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h1 className="font-reservation text-[1.9rem] tracking-[-0.03em]">{title}</h1>
        {description && <p className="mt-1 max-w-2xl text-[11px] leading-5 text-[var(--color-foreground-secondary)]">{description}</p>}
      </div>
      {children}
    </header>
  );
}

export function Section({ title, note, action, children }: { title: string; note?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="overflow-hidden rounded-[22px] border border-[var(--color-border)] bg-[var(--color-surface)]">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--color-border)] px-4 py-3">
        <div>
          <h2 className={eyebrow}>{title}</h2>
          {note && <p className="mt-1 text-[10px] leading-4 text-[var(--color-foreground-muted)]">{note}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export function Table({ head, rows, empty, align = "right" }: { head: string[]; rows: ReactNode[][]; empty: string; align?: "right" | "left" }) {
  if (rows.length === 0) return <p className="px-4 py-5 text-[11px] text-[var(--color-foreground-secondary)]">{empty}</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-[11px]">
        <thead className={eyebrow}>
          <tr>
            {head.map((h, i) => (
              <th key={h} scope="col" className={`px-4 py-2.5 font-normal ${i > 0 && align === "right" ? "text-right" : ""}`}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-t border-[var(--color-border)] align-top">
              {r.map((c, j) =>
                j === 0 ? (
                  <th key={j} scope="row" className="px-4 py-2.5 font-medium">{c}</th>
                ) : (
                  <td key={j} className={`px-4 py-2.5 tabular-nums ${align === "right" ? "text-right" : ""}`}>{c}</td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Stats({ items }: { items: Array<[string, string, string?]> }) {
  return (
    <dl className="grid gap-px bg-[var(--color-border)] sm:grid-cols-2 lg:grid-cols-4">
      {items.map(([name, value, note]) => (
        <div key={name} className="bg-[var(--color-surface)] px-4 py-4">
          <dt className={eyebrow}>{name}</dt>
          <dd className="mt-2 font-reservation text-[1.5rem] leading-none">{value}</dd>
          {note && <dd className="mt-1.5 text-[10px] leading-4 text-[var(--color-foreground-muted)]">{note}</dd>}
        </div>
      ))}
    </dl>
  );
}

export function CsvLink({ href }: { href: string }) {
  return (
    <a href={href} className="rounded-full border border-[var(--color-border)] px-3 py-1 text-[10px] text-[var(--color-foreground-secondary)] hover:bg-[var(--color-surface-soft)]">
      CSV
    </a>
  );
}

/** Range and traffic switches as plain links (works without JavaScript). */
export function RangeLinks({ base, days, synthetic }: { base: string; days: string; synthetic: string }) {
  const link = (d: string, s: string) => `${base}?days=${d}&synthetic=${s}`;
  const pill = (active: boolean) =>
    [
      "rounded-full px-3 py-1.5 text-[10px] font-medium",
      active ? "bg-[var(--color-foreground)] text-[var(--color-surface)]" : "text-[var(--color-foreground-secondary)] hover:bg-[var(--color-surface-soft)]",
    ].join(" ");
  return (
    <nav aria-label="Range and traffic" className="flex flex-wrap gap-2">
      <div className="flex rounded-full border border-[var(--color-border)] p-1">
        {["7", "30", "90"].map((d) => (
          <Link key={d} href={link(d, synthetic)} aria-current={days === d ? "page" : undefined} className={pill(days === d)}>{d} days</Link>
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

/** Simple accessible bar chart (one series), with the values in a table. */
export function BarChart({ title, points, format }: { title: string; points: Array<{ label: string; value: number }>; format: (v: number) => string }) {
  const max = Math.max(...points.map((p) => p.value), 0);
  const w = 720;
  const h = 140;
  const bw = points.length ? w / points.length : w;
  return (
    <div className="px-4 py-3">
      {max === 0 ? (
        <p className="py-6 text-center text-[11px] text-[var(--color-foreground-secondary)]">Nothing recorded in this range.</p>
      ) : (
        <svg viewBox={`0 0 ${w} ${h}`} role="img" aria-label={`${title}. Values are in the table below.`} className="h-auto w-full">
          {points.map((p, i) => {
            const bh = (p.value / max) * (h - 18);
            return (
              <rect key={p.label} x={i * bw + 1} y={h - 14 - bh} width={Math.max(1, bw - 2)} height={bh} rx={1.5} fill="var(--color-accent)">
                <title>{`${p.label}: ${format(p.value)}`}</title>
              </rect>
            );
          })}
          <text x={0} y={h - 2} fontSize={10} fill="var(--color-foreground-muted)">{points[0]?.label}</text>
          <text x={w} y={h - 2} fontSize={10} textAnchor="end" fill="var(--color-foreground-muted)">{points[points.length - 1]?.label}</text>
        </svg>
      )}
      <details className="mt-1">
        <summary className="cursor-pointer text-[10px] text-[var(--color-foreground-secondary)]">Show values</summary>
        <div className="mt-2 max-h-56 overflow-auto">
          <table className="w-full text-[10px]">
            <tbody>
              {points.map((p) => (
                <tr key={p.label} className="border-t border-[var(--color-border)]">
                  <th scope="row" className="py-1 text-left font-normal">{p.label}</th>
                  <td className="py-1 text-right tabular-nums">{format(p.value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}

export function searchValue(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}
