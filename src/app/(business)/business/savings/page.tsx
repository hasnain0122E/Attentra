"use client";

import { useBusiness } from "@/components/business/BusinessContext";
import SavingsReport from "@/components/insights/SavingsReport";

export default function BusinessSavingsPage() {
  const { business } = useBusiness();

  if (!business) {
    return (
      <section className="rounded-[24px] border border-[var(--color-border)] bg-[var(--color-surface)] px-6 py-10 text-center text-[11px] text-[var(--color-foreground-secondary)]">
        Create or join an organization to see its savings report.
      </section>
    );
  }

  return <SavingsReport endpoint={`/api/business/${business.id}/savings-report`} allowSyntheticToggle />;
}
