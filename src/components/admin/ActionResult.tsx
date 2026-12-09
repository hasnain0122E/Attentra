"use client";

import { useState, type ReactNode } from "react";

import { Table } from "./ui";

/**
 * Result panel for a console action: an overall status line, a table or
 * sentence in plain words, a timestamp, and the raw response behind a
 * collapsed "Technical details" toggle.
 */

type Row = Record<string, unknown>;

const isObj = (v: unknown): v is Row => typeof v === "object" && v !== null && !Array.isArray(v);
const rows = (v: unknown): Row[] => (Array.isArray(v) ? v.filter(isObj) : []);
const num = (v: unknown) => (typeof v === "number" ? v.toLocaleString() : "—");
const str = (v: unknown) => (typeof v === "string" && v ? v : null);

/** Turn a provider error into a sentence an operator can act on. */
export function plainError(raw: unknown): string | null {
  const e = str(raw);
  if (!e) return null;
  if (/401|403|unauthori[sz]ed|invalid.*(api )?key|permission/i.test(e)) return "The provider rejected Attentra's API key or permissions.";
  if (/429|rate.?limit|quota/i.test(e)) return "The provider rate-limited the request. Try again later.";
  if (/timed? ?out|timeout|ETIMEDOUT|aborted/i.test(e)) return "The provider didn't respond in time.";
  if (/ENOTFOUND|ECONNREFUSED|ECONNRESET|fetch failed|network/i.test(e)) return "Couldn't reach the provider.";
  if (/5\d\d|server error|unavailable|overloaded/i.test(e)) return "The provider had a server error.";
  if (/parse|unexpected token|json/i.test(e)) return "The provider's price list couldn't be read (format changed?).";
  return e.length > 160 ? `${e.slice(0, 157)}…` : e;
}

function StatusChip({ value }: { value: unknown }) {
  const s = (typeof value === "string" ? value : "UNKNOWN").toUpperCase();
  const ok = /SUCCESS|OK|COMPLETED/.test(s);
  const bad = /FAIL|ERROR/.test(s);
  return (
    <span
      className={[
        "inline-flex rounded-full px-2 py-0.5 text-[9px] font-semibold tracking-[0.06em]",
        ok ? "bg-[var(--color-success-soft)] text-[var(--color-success)]" : bad ? "bg-red-500/10 text-red-600" : "bg-amber-500/10 text-amber-700",
      ].join(" ")}
    >
      {ok ? "SUCCESS" : bad ? "FAILED" : s}
    </span>
  );
}

function ErrorText({ value }: { value: unknown }) {
  const msg = plainError(value);
  return msg ? <span className="text-red-600">{msg}</span> : <span className="text-[var(--color-foreground-muted)]">—</span>;
}

type Summary = { ok: boolean; title: string; body: ReactNode };

/** Pricing and catalog results merged into one row per provider. */
function providerTable(pricing: Row[], catalog: Row[], catalogError: string | null) {
  const names = [...new Set([...pricing, ...catalog].map((r) => str(r.provider) ?? "unknown"))];
  const tableRows = names.map((name) => {
    const p = pricing.find((r) => r.provider === name);
    const c = catalog.find((r) => r.provider === name);
    const failed = [p?.status, c?.status].some((s) => typeof s === "string" && /fail|error/i.test(s));
    const error = p?.error ?? c?.error ?? (catalogError && !c ? catalogError : null);
    return [
      name,
      <StatusChip key="s" value={failed || error ? "FAILED" : (p?.status ?? c?.status)} />,
      p ? num(p.modelsSynced) : "—",
      p ? num(p.pricesUpdated) : "—",
      c ? num(c.discovered) : "—",
      c ? num(c.deactivated) : "—",
      <ErrorText key="e" value={error} />,
    ];
  });
  return (
    <Table
      head={["Provider", "Status", "Models synced", "Prices updated", "Discovered", "Deactivated", "Problem"]}
      rows={tableRows}
      empty="No providers were synced."
    />
  );
}

function summarise(action: string, result: unknown, seconds: number): Summary {
  const r = isObj(result) ? result : {};
  const took = `in ${seconds < 1 ? "under 1" : Math.round(seconds)} s`;

  if (action === "price-sync" || action === "catalog-sync") {
    const pricing = action === "price-sync" ? rows(r.pricing) : [];
    const catalog = rows(r.catalog);
    const catalogError = str(r.catalogError);
    const all = [...pricing, ...catalog];
    const failedCount = new Set(
      all.filter((x) => str(x.error) || (typeof x.status === "string" && /fail|error/i.test(x.status))).map((x) => x.provider),
    ).size;
    const ok = failedCount === 0 && !catalogError;
    const name = action === "price-sync" ? "Price sync" : "Catalog sync";
    return {
      ok,
      title: ok ? `${name} finished ${took}` : `${name} finished ${took} with problems at ${failedCount || 1} provider(s)`,
      body: providerTable(pricing, catalog, catalogError),
    };
  }

  if (action === "synthetic-delete") {
    return {
      ok: true,
      title: `Synthetic data deleted ${took}`,
      body: (
        <p className="px-4 py-3 text-[11px] leading-5">
          Removed {num(r.requests)} requests, {num(r.decisions)} routing decisions, {num(r.attempts)} execution attempts
          and {num(r.outcomes)} outcomes.
        </p>
      ),
    };
  }

  if (action === "quality-rollback") {
    return {
      ok: true,
      title: "Quality model rolled back",
      body: (
        <p className="px-4 py-3 text-[11px] leading-5">
          Version {num(r.restored)} is live again as version {num(r.newVersion)}
          {typeof r.from === "number" ? ` (replacing version ${r.from})` : ""}.
          {typeof r.pruned === "number" && r.pruned > 0 ? ` ${r.pruned} old history entries were removed.` : ""}
        </p>
      ),
    };
  }

  const sentences: Record<string, string> = {
    "reload-settings": "Settings were reloaded from the database on this server. Other servers pick them up within 30 seconds.",
    "model-active":
      typeof r.after === "boolean"
        ? `${str(r.modelIdentifier) ?? "The model"} is now ${r.after ? "active" : "inactive"}.`
        : "The model was updated.",
    "clear-hold": `${str(r.modelIdentifier) ?? "The model"} is no longer on hold.`,
    "admin-add": `${str(r.added) ?? "The user"} is now an admin. They sign in at /admin/login and set up an authenticator.`,
    "admin-remove": `${str(r.removed) ?? "The user"} is no longer an admin and was signed out of the console.`,
    "factor-reset": `${str(r.reset) ?? "The admin"}'s authenticator was removed. They set up a new one at their next sign-in.`,
    "sessions-revoke-user": `Signed out of ${num(r.revoked)} console session(s).`,
  };
  return {
    ok: true,
    title: "Done",
    body: <p className="px-4 py-3 text-[11px] leading-5">{sentences[action] ?? "The action completed."} It was recorded in the audit log.</p>,
  };
}

export default function ActionResult({
  action,
  result,
  seconds,
  finishedAt,
}: {
  action: string;
  result: unknown;
  seconds: number;
  finishedAt: Date;
}) {
  const [open, setOpen] = useState(false);
  const s = summarise(action, result, seconds);
  return (
    <div
      role="status"
      className={`mt-3 overflow-hidden rounded-xl border ${s.ok ? "border-[var(--color-border)]" : "border-red-500/40"} bg-[var(--color-surface-soft)]`}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2 px-4 pt-3">
        <p className={`text-[11px] font-medium ${s.ok ? "" : "text-red-600"}`}>{s.title}</p>
        <time dateTime={finishedAt.toISOString()} className="text-[10px] text-[var(--color-foreground-muted)]">
          {finishedAt.toLocaleString()}
        </time>
      </div>
      <div className="pb-1">{s.body}</div>
      <div className="border-t border-[var(--color-border)] px-4 py-2">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
          className="text-[10px] text-[var(--color-foreground-muted)] underline-offset-2 hover:underline"
        >
          {open ? "Hide technical details" : "Technical details"}
        </button>
        {open && (
          <pre className="mt-2 max-h-72 overflow-auto rounded-lg bg-[var(--color-surface)] p-3 font-mono text-[10px] leading-4">
            {JSON.stringify(result, null, 2)}
          </pre>
        )}
      </div>
    </div>
  );
}

export function actionSucceeded(action: string, result: unknown): boolean {
  return summarise(action, result, 0).ok;
}
