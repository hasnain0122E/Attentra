"use client";

import type { ReactNode } from "react";

import { Table } from "./ui";

/** Plain-language summary of a console action's result (no raw JSON). */

type Row = Record<string, unknown>;

const isObj = (v: unknown): v is Row => typeof v === "object" && v !== null && !Array.isArray(v);
const rows = (v: unknown): Row[] => (Array.isArray(v) ? v.filter(isObj) : []);
const num = (v: unknown) => (typeof v === "number" ? v.toLocaleString() : "—");
const text = (v: unknown) => (typeof v === "string" && v ? v : "—");

function Status({ value }: { value: unknown }) {
  const s = typeof value === "string" ? value : "unknown";
  const tone = /success|ok|completed/i.test(s)
    ? "text-[var(--color-success)]"
    : /fail|error/i.test(s)
      ? "text-red-600"
      : "text-amber-600";
  return <span className={tone}>{s}</span>;
}

function ErrorCell({ value }: { value: unknown }) {
  return typeof value === "string" && value ? <span className="text-red-600">{value}</span> : <>—</>;
}

function Box({ title, children, failed }: { title: string; children: ReactNode; failed?: boolean }) {
  return (
    <div
      role="status"
      className={`mt-3 overflow-hidden rounded-xl border ${failed ? "border-red-500/40" : "border-[var(--color-border)]"} bg-[var(--color-surface-soft)]`}
    >
      <p className={`px-4 pt-3 text-[11px] font-medium ${failed ? "text-red-600" : ""}`}>{title}</p>
      <div className="pb-1">{children}</div>
    </div>
  );
}

function PricingTable({ data }: { data: Row[] }) {
  return (
    <Table
      head={["Provider", "Status", "Models synced", "Prices updated", "Error"]}
      rows={data.map((r) => [text(r.provider), <Status key="s" value={r.status} />, num(r.modelsSynced), num(r.pricesUpdated), <ErrorCell key="e" value={r.error} />])}
      empty="No providers were synced."
    />
  );
}

function CatalogTable({ data }: { data: Row[] }) {
  return (
    <Table
      head={["Provider", "Status", "Models found", "Deactivated", "Error"]}
      rows={data.map((r) => [text(r.provider), <Status key="s" value={r.status} />, num(r.discovered), num(r.deactivated), <ErrorCell key="e" value={r.error} />])}
      empty="No provider listings were read."
    />
  );
}

const anyFailed = (list: Row[]) => list.some((r) => typeof r.error === "string" && r.error);

export default function ActionResult({ action, result }: { action: string; result: unknown }) {
  const r = isObj(result) ? result : {};

  if (action === "price-sync") {
    const pricing = rows(r.pricing);
    const catalog = rows(r.catalog);
    const catalogError = typeof r.catalogError === "string" ? r.catalogError : null;
    const failed = anyFailed(pricing) || anyFailed(catalog) || !!catalogError;
    return (
      <Box title={failed ? "Sync finished with problems" : "Sync finished"} failed={failed}>
        <p className="px-4 pt-3 text-[10px] uppercase tracking-[0.14em] text-[var(--color-foreground-muted)]">Pricing</p>
        <PricingTable data={pricing} />
        <p className="px-4 pt-3 text-[10px] uppercase tracking-[0.14em] text-[var(--color-foreground-muted)]">Model listings</p>
        {catalogError ? <p className="px-4 py-3 text-[11px] text-red-600">Catalog sync failed: {catalogError}</p> : <CatalogTable data={catalog} />}
      </Box>
    );
  }

  if (action === "catalog-sync") {
    const catalog = rows(r.catalog);
    const failed = anyFailed(catalog);
    return (
      <Box title={failed ? "Catalog sync finished with problems" : "Catalog sync finished"} failed={failed}>
        <CatalogTable data={catalog} />
      </Box>
    );
  }

  if (action === "synthetic-delete") {
    return (
      <Box title="Synthetic data deleted">
        <p className="px-4 py-3 text-[11px] leading-5">
          Removed {num(r.requests)} requests, {num(r.decisions)} routing decisions, {num(r.attempts)} execution attempts and {num(r.outcomes)} outcomes.
        </p>
      </Box>
    );
  }

  if (action === "quality-rollback") {
    return (
      <Box title="Quality model rolled back">
        <p className="px-4 py-3 text-[11px] leading-5">
          Version {num(r.restored)} is live again as version {num(r.newVersion)}
          {typeof r.from === "number" ? ` (replacing version ${r.from})` : ""}.
          {typeof r.pruned === "number" && r.pruned > 0 ? ` ${r.pruned} old history entries were removed.` : ""}
        </p>
      </Box>
    );
  }

  return (
    <Box title="Done">
      <p className="px-4 py-3 text-[11px]">The action completed and was recorded in the audit log.</p>
    </Box>
  );
}
