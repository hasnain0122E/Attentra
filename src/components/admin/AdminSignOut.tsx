"use client";

export default function AdminSignOut() {
  return (
    <button
      type="button"
      onClick={async () => {
        await fetch("/admin/api/auth/logout", { method: "POST" });
        window.location.href = "/admin/login";
      }}
      className="rounded-full border border-[var(--color-border)] px-3 py-1.5 text-[10px] font-medium hover:bg-[var(--color-surface-soft)]"
    >
      Sign out of admin
    </button>
  );
}
