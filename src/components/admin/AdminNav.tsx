"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const ITEMS = [
  { href: "/admin", label: "Overview", exact: true },
  { href: "/admin/users", label: "Users and businesses" },
  { href: "/admin/settings", label: "Routing settings" },
  { href: "/admin/models", label: "Models and pricing" },
  { href: "/admin/quality", label: "Quality model" },
  { href: "/admin/maintenance", label: "Maintenance" },
  { href: "/admin/access", label: "Admins and sessions" },
  { href: "/admin/audit", label: "Audit log" },
];

export default function AdminNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Admin" className="flex gap-1 overflow-x-auto lg:flex-col">
      {ITEMS.map((item) => {
        const active = item.exact ? pathname === item.href : pathname.startsWith(item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={[
              "whitespace-nowrap rounded-xl px-3 py-2 text-[11px] font-medium transition-colors",
              active
                ? "bg-[var(--color-foreground)] text-[var(--color-surface)]"
                : "text-[var(--color-foreground-secondary)] hover:bg-[var(--color-surface-soft)]",
            ].join(" ")}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
