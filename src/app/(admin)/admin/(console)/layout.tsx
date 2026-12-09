import type { ReactNode } from "react";

import { prisma } from "@/lib/prisma";
import AdminNav from "@/components/admin/AdminNav";
import AdminSignOut from "@/components/admin/AdminSignOut";
import { requireAdminPage } from "@/lib/admin/request";
import { overriddenKeys, refreshSettings } from "@/lib/settings/store";

export const dynamic = "force-dynamic";

/** Every console page renders inside this layout, which checks admin access. */
export default async function AdminConsoleLayout({ children }: { children: ReactNode }) {
  const ctx = await requireAdminPage();
  await refreshSettings(prisma);
  const overridden = overriddenKeys();

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-6 px-5 py-6 sm:px-6 lg:flex-row lg:px-8">
      <aside className="lg:sticky lg:top-6 lg:h-fit lg:w-56 lg:shrink-0">
        <div className="mb-4 flex items-center gap-2 px-1">
          <span className="font-reservation text-[1.25rem] tracking-[-0.03em]">Attentra Admin</span>
          <span className="rounded-full bg-red-500/15 px-2 py-0.5 font-mono text-[8px] uppercase tracking-[0.12em] text-red-600">Admin</span>
        </div>
        <AdminNav />
      </aside>

      <div className="min-w-0 flex-1 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[18px] border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-2.5 text-[10px] text-[var(--color-foreground-secondary)]">
          <span>
            Signed in as <strong className="text-[var(--color-foreground)]">{ctx.email}</strong>
            {ctx.bootstrap ? " · bootstrap admin" : ""}
          </span>
          <AdminSignOut />
        </div>
        {overridden.length > 0 && (
          <div role="status" className="rounded-[18px] border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-[11px] text-[var(--color-foreground)]">
            {overridden.length} setting{overridden.length === 1 ? " is" : "s are"} overridden in the console: {overridden.join(", ")}.{" "}
            <a href="/admin/settings" className="underline">Review</a>
          </div>
        )}
        {children}
      </div>
    </div>
  );
}
