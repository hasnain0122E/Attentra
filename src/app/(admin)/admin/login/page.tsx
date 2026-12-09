import { redirect } from "next/navigation";

import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import AdminLoginClient from "@/components/admin/AdminLoginClient";
import { factorState } from "@/lib/admin/core";
import { loginIdentity, NOT_AUTHORISED } from "@/lib/admin/login";
import { getAdminContext } from "@/lib/admin/request";

export const dynamic = "force-dynamic";
export const metadata = { title: "Sign in" };

export default async function AdminLoginPage() {
  if (await getAdminContext()) redirect("/admin");

  const session = await auth();
  let step: "google" | "denied" | "disabled" | "enrol" | "code" | "locked" = "google";
  let message: string | null = null;
  let email: string | null = null;

  if (session?.user?.id) {
    const identity = await loginIdentity();
    if (!identity.ok) {
      step = identity.status === 503 ? "disabled" : "denied";
      message = identity.status === 503 ? identity.message : NOT_AUTHORISED;
    } else {
      email = identity.email;
      const state = await factorState(prisma, identity.userId);
      step = state === "active" ? "code" : state === "locked" ? "locked" : "enrol";
    }
  }

  return (
    <main className="mx-auto flex min-h-[80vh] max-w-md flex-col justify-center px-5 py-12">
      <div className="mb-6 flex items-center gap-3">
        <span className="font-reservation text-[1.6rem] tracking-[-0.03em]">Attentra</span>
        <span className="rounded-full bg-red-500/15 px-2.5 py-1 font-mono text-[9px] uppercase tracking-[0.12em] text-red-600">Admin</span>
      </div>
      <section className="rounded-[24px] border border-[var(--color-border)] bg-[var(--color-surface)] p-6">
        <AdminLoginClient step={step} message={message} email={email} />
      </section>
      <p className="mt-4 text-[10px] leading-5 text-[var(--color-foreground-muted)]">
        This is the operator console, separate from the Attentra product. Being signed in to the product is not enough to open it.
      </p>
    </main>
  );
}
