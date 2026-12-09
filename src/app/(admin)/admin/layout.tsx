import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: { default: "Attentra Admin", template: "%s · Attentra Admin" },
  robots: { index: false, follow: false },
};

/** Admin chrome shared by the login page and the console. */
export default function AdminRootLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen bg-[var(--color-background)] text-[var(--color-foreground)]">
      <div aria-hidden="true" className="h-1 w-full bg-gradient-to-r from-red-500 via-amber-500 to-red-500" />
      {children}
    </div>
  );
}
