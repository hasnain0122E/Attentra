"use client";

import SavingsReport from "@/components/insights/SavingsReport";

/** The Phase 12 savings report, pointed at an admin drill-down endpoint. */
export default function AdminSavingsReport({ endpoint }: { endpoint: string }) {
  return <SavingsReport endpoint={endpoint} allowSyntheticToggle />;
}
