"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowUpRight, List, X } from "@/components/icons";
import Image from "next/image";
import Link from "next/link";
const navItems = [
  { label: "Engine", href: "#engine" },
  { label: "Results", href: "#results" },
  { label: "How it works", href: "#how-it-works" },
  { label: "Demo", href: "#product-demo" },
  { label: "Pricing", href: "#pricing" },
  { label: "Docs", href: "/docs" },
];

export default function Navbar() {
  const [scrolled, setScrolled] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    const handleScroll = () => {
      setScrolled(window.scrollY > 24);
    };

    handleScroll();

    window.addEventListener("scroll", handleScroll, {
      passive: true,
    });

    return () => {
      window.removeEventListener("scroll", handleScroll);
    };
  }, []);

  const toggleRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const closeMobile = useCallback(() => {
    setMobileOpen(false);
  }, []);

  // Mobile menu: focus moves in, Tab stays inside (menu + toggle), Escape closes and returns focus.
  useEffect(() => {
    if (!mobileOpen) return;
    const menu = menuRef.current;
    const toggle = toggleRef.current;
    const focusables = () =>
      [toggle, ...(menu ? Array.from(menu.querySelectorAll<HTMLElement>("a[href]")) : [])].filter(
        (el): el is HTMLElement => Boolean(el),
      );
    focusables()[1]?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        closeMobile();
        toggle?.focus();
        return;
      }
      if (e.key !== "Tab") return;
      const items = focusables();
      const first = items[0]!;
      const last = items[items.length - 1]!;
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [mobileOpen, closeMobile]);

  return (
    <>
      {/* =========================================================
          DESKTOP + MOBILE HEADER
          ========================================================= */}

      <header className="attentra-drop pointer-events-none fixed left-0 right-0 top-0 z-50 px-5 pt-4 sm:px-6">
        <div
          style={{ maxWidth: scrolled ? 1100 : 1280, transform: scrolled ? "translateY(4px)" : undefined }}
          className={[
            "transition-[max-width,transform] duration-300 ease-out",
            "attentra-container",
            "pointer-events-auto",
            "relative flex h-16 items-center justify-between",
            "rounded-full px-4 sm:px-5",
            "transition-all duration-300",
            scrolled
              ? "border border-[var(--color-border)] bg-white/85 shadow-[var(--shadow-md)] backdrop-blur-xl"
              : "border border-transparent bg-transparent",
          ].join(" ")}
        >
          {/* =====================================================
              LOGO
              ===================================================== */}

          <a
            href="#top"
            className="group flex items-center gap-2"
            aria-label="Attentra home"
          >
            <Image
              src="/Attentra.png"
              alt="Attentra Logo"
              width={120}
              height={32}
              priority
              className="h-8 w-auto object-contain"
            />
          </a>

          {/* =====================================================
              DESKTOP NAVIGATION
              ===================================================== */}

          <nav className="absolute left-1/2 hidden -translate-x-1/2 items-center gap-1 md:flex">
            {navItems.map((item) => {
              const className =
                "rounded-full px-4 py-2 text-[13px] font-medium text-[var(--color-foreground-secondary)] transition-colors hover:bg-[var(--color-surface-soft)] hover:text-[var(--color-foreground)]";
              // Routes (e.g. /docs) use Next.js Link; in-page sections use anchors.
              return item.href.startsWith("/") ? (
                <Link key={item.label} href={item.href} className={className}>
                  {item.label}
                </Link>
              ) : (
                <a key={item.label} href={item.href} className={className}>
                  {item.label}
                </a>
              );
            })}
          </nav>

          {/* =====================================================
              DESKTOP ACTIONS
              ===================================================== */}

          <div className="hidden items-center gap-2 md:flex">
            <a
              href="/login"
              className="rounded-full px-4 py-2 text-[13px] font-medium text-[var(--color-foreground-secondary)] transition-colors hover:text-[var(--color-foreground)]"
            >
              Log in
            </a>

            <a
              href="/signup"
              className="group flex items-center gap-1.5 rounded-full bg-[var(--color-accent)] px-4 py-2.5 text-[13px] font-medium text-white transition-transform duration-200 hover:-translate-y-0.5"
            >
              Get started
              <ArrowUpRight
                size={14}
                strokeWidth={1.8}
                className="transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
              />
            </a>
          </div>

          {/* =====================================================
              MOBILE MENU BUTTON
              ===================================================== */}

          <button
            type="button"
            onClick={() => setMobileOpen((open) => !open)}
            ref={toggleRef}
            className="flex h-11 w-11 items-center justify-center rounded-full border border-[var(--color-border)] bg-white md:hidden"
            aria-label={mobileOpen ? "Close menu" : "Open menu"}
            aria-expanded={mobileOpen}
            aria-controls="mobile-navigation"
          >
            {mobileOpen ? <X size={18} /> : <List size={18} />}
          </button>
        </div>
      </header>

      {/* =========================================================
          MOBILE NAVIGATION

          IMPORTANT:
          This is intentionally OUTSIDE the fixed header.

          When closed, it is completely removed from the DOM.
          Therefore it cannot create an invisible overlay over
          the sections underneath.
          ========================================================= */}

      {mobileOpen && (
          <div
            id="mobile-navigation"
            ref={menuRef}
            className="attentra-drop pointer-events-auto fixed left-0 right-0 top-0 z-40 px-5 pt-[5.25rem] sm:px-6 md:hidden"
          >
            <div className="attentra-container rounded-3xl border border-[var(--color-border)] bg-white p-3 shadow-[var(--shadow-lg)]">
              <nav className="flex flex-col">
                {navItems.map((item) => {
                  const className =
                    "rounded-2xl px-4 min-h-[48px] flex items-center py-3 text-sm font-medium text-[var(--color-foreground-secondary)] transition-colors hover:bg-[var(--color-surface-soft)] hover:text-[var(--color-foreground)]";
                  return item.href.startsWith("/") ? (
                    <Link key={item.label} href={item.href} onClick={closeMobile} className={className}>
                      {item.label}
                    </Link>
                  ) : (
                    <a key={item.label} href={item.href} onClick={closeMobile} className={className}>
                      {item.label}
                    </a>
                  );
                })}

                <a
                  href="/login"
                  onClick={closeMobile}
                  className="rounded-2xl px-4 min-h-[48px] flex items-center py-3 text-sm font-medium text-[var(--color-foreground-secondary)] transition-colors hover:bg-[var(--color-surface-soft)] hover:text-[var(--color-foreground)]"
                >
                  Log in
                </a>

                <a
                  href="/signup"
                  onClick={closeMobile}
                  className="mt-1 flex items-center justify-center gap-2 rounded-2xl bg-[var(--color-accent)] px-4 min-h-[48px] flex items-center py-3 text-sm font-medium text-white"
                >
                  Get started
                  <ArrowUpRight size={15} />
                </a>
              </nav>
            </div>
          </div>
        )}
    </>
  );
}

export { Navbar };
