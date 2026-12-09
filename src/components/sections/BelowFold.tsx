"use client";

import { lazy, Suspense, type ComponentType } from "react";

/*
 * Every section is rendered on the server, so its text and layout are in the HTML.
 * The section's code is split out and only downloaded and hydrated once its
 * placeholder comes near the viewport (or its anchor is opened). Until then the
 * server markup stays as plain, inert HTML.
 *
 * Mechanism: React.lazy whose loader waits for visibility on the client. During
 * hydration React keeps the server markup of the suspended boundary and hydrates
 * it when the loader resolves.
 */

type Loader = () => Promise<{ default: ComponentType }>;

function whenVisible(key: string, margin: number): Promise<void> {
  return new Promise((resolve) => {
    const el = document.querySelector(`[data-hydrate="${key}"]`);
    const anchor = el?.firstElementChild?.id || key;
    if (!el || typeof IntersectionObserver === "undefined" || window.location.hash === `#${anchor}`) {
      resolve();
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          io.disconnect();
          resolve();
        }
      },
      { rootMargin: `${margin}px 0px` },
    );
    io.observe(el);
  });
}

function lazySection(key: string, load: Loader, intrinsicHeight: number, margin = 300) {
  const Section = lazy(() => (typeof window === "undefined" ? load() : whenVisible(key, margin).then(load)));
  return function LazySection() {
    return (
      <div data-hydrate={key} style={{ contentVisibility: "auto", containIntrinsicSize: `auto ${intrinsicHeight}px` }}>
        <Suspense fallback={null}>
          <Section />
        </Suspense>
      </div>
    );
  };
}

export const LazyRoutingEngine = lazySection("engine", () => import("./RoutingEngine"), 900, -80);
export const LazyMeasuredResults = lazySection("results", () => import("./MeasuredResults"), 760);
export const LazyModelFragmentation = lazySection("fragmentation", () => import("./ModelFragmentation"), 700);
export const LazyHowItWorks = lazySection("how-it-works", () => import("./HowItWorks"), 800);
export const LazyProductDemo = lazySection("product-demo", () => import("./ProductDemo"), 900);
export const LazyWhyAttentra = lazySection("why", () => import("./WhyAttentra"), 700);
export const LazyDeveloperIntegration = lazySection("developers", () => import("./DeveloperIntegration"), 800);
export const LazyPricing = lazySection("pricing", () => import("./Pricing"), 900);
export const LazyFinalCTA = lazySection("final-cta", () => import("./FinalCTA"), 500);
