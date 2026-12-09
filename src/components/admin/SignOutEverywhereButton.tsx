"use client";

export default function SignOutEverywhereButton() {
  return (
    <button
      type="button"
      onClick={async () => {
        await fetch("/admin/api/auth/logout-all", { method: "POST" });
        window.location.href = "/admin/login";
      }}
      className="rounded-full border border-red-500/50 px-3 py-1 text-[10px] font-medium text-red-600 hover:bg-red-500/10"
    >
      Sign out everywhere
    </button>
  );
}
