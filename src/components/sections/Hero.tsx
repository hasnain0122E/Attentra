"use client";

import dynamic from "next/dynamic";
import { useEffect, useState, type CSSProperties } from "react";

import { ArrowRight } from "@/components/icons";
import { ProviderLogo } from "@/components/icons/ProviderLogo";
import { BASELINES, HEADLINE } from "@/lib/marketing/benchmark";
import { isLiteDevice } from "@/lib/ui/device";

// WebGL threads load after hydration so the headline paints first.
const WebThreads = dynamic(() => import("@/components/reactbits/WebThreads/WebThreads"), { ssr: false });

const sonnet = BASELINES.find((b) => b.key === "sonnet")!;

/** WebGL only on a desktop pointer with motion allowed, after the page is idle. */
function useLiveThreads() {
  const [live, setLive] = useState(false);
  useEffect(() => {
    const ok = window.matchMedia("(min-width: 1024px) and (pointer: fine) and (prefers-reduced-motion: no-preference)");
    if (!ok.matches || isLiteDevice()) return;
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
    const idle = (cb: () => void) => (w.requestIdleCallback ? w.requestIdleCallback(cb, { timeout: 2500 }) : setTimeout(cb, 1200));
    const start = () => idle(() => setLive(true));
    if (document.readyState === "complete") start();
    else window.addEventListener("load", start, { once: true });
    return () => window.removeEventListener("load", start);
  }, []);
  return live;
}

export default function Hero() {
  const live = useLiveThreads();

  return (
    <section
      id="top"
      className="relative isolate flex min-h-[100svh] flex-col overflow-hidden bg-[var(--color-background)] pt-32 sm:pt-36"
    >
      {/* Paper grain + warm light */}
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-20">
        <div className="absolute -top-40 right-[-10%] h-[36rem] w-[36rem] attentra-blob rounded-full bg-[var(--color-accent-soft)] attentra-glow blur-[120px]" />
      </div>

      <div className="attentra-container relative">
        <p className="attentra-enter font-mono text-[11px] uppercase tracking-[0.24em] text-[var(--color-foreground-secondary)]" style={{ "--enter-delay": "0.05s" } as CSSProperties}>
          AI routing API <span className="text-[var(--color-accent-deep)]">·</span> OpenAI, Anthropic &amp; Google behind one endpoint
        </p>

        <h1
          style={{ "--enter-delay": "0.12s" } as CSSProperties}
          className="attentra-enter mt-6 font-reservation text-[clamp(2.1rem,9.4vw,2.6rem)] uppercase leading-[0.95] tracking-[-0.045em] text-[var(--color-foreground)] sm:text-6xl lg:text-[5rem] xl:text-[5.6rem]"
        >
          <span className="block sm:whitespace-nowrap">Top-model answers.</span>
          <span className="block text-[var(--color-accent-hover)] lg:whitespace-nowrap">Up to {HEADLINE.vsSonnetPct}% lower cost.</span>
        </h1>

        <div className="mt-10 grid gap-10 lg:grid-cols-[minmax(0,34rem)_1fr] lg:items-end">
          <div className="attentra-enter" style={{ "--enter-delay": "0.28s" } as CSSProperties}>
            <p className="text-base leading-[1.6] text-[var(--color-foreground-secondary)] sm:text-lg sm:leading-8">
              Attentra reads each request, predicts which model will answer it well and sends it to the cheapest one
              that will.<span className="hidden sm:inline"> When a provider fails or an answer comes back blank, it reroutes, and every decision comes
              back with its reason and its cost.</span>
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
              <a
                href="/signup"
                className="group inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full bg-[var(--color-foreground)] px-6 text-sm font-medium text-white transition-[transform,background-color] duration-200 hover:-translate-y-0.5 hover:bg-[#2a2622] active:translate-y-0 active:scale-[0.98]"
              >
                Start routing free
                <ArrowRight size={16} className="transition-transform duration-200 group-hover:translate-x-1" />
              </a>
              <a
                href="#engine"
                className="group inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full border border-[var(--color-border-strong)] px-6 text-sm font-medium text-[var(--color-foreground)] transition-colors hover:border-[var(--color-foreground)] active:scale-[0.98]"
              >
                Watch a request route
              </a>
            </div>
          </div>

          <div className="attentra-enter border-t border-[var(--color-border)] pt-6 lg:ml-auto lg:w-full lg:max-w-md" style={{ "--enter-delay": "0.4s" } as CSSProperties}>
          <dl className="grid grid-cols-2 gap-x-8 gap-y-5">
            <div>
              <dt className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--color-foreground-secondary)]">Good answers</dt>
              <dd className="mt-1 font-display text-3xl font-semibold tracking-[-0.03em]">{HEADLINE.goodAnswerPct}%</dd>
            </div>
            <div>
              <dt className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--color-foreground-secondary)]">vs {sonnet.label.toLowerCase().replace("claude", "Claude")}</dt>
              <dd className="mt-1 font-display text-3xl font-semibold tracking-[-0.03em] text-[var(--color-accent-hover)]">
                −{HEADLINE.vsSonnetPct}%
              </dd>
            </div>
          </dl>
            <a
              href="#results"
              className="mt-4 hidden text-xs sm:block text-[var(--color-foreground-secondary)] underline decoration-[var(--color-border-strong)] underline-offset-4 transition-colors hover:text-[var(--color-foreground)] hover:decoration-[var(--color-foreground)]"
            >
              Measured on our benchmark: real API calls, two judges per answer
            </a>
          </div>
        </div>
      </div>

      {/* Many requests in, one routing point, many models out */}
      <div className="relative mt-auto h-[220px] w-full sm:h-[280px]">
        <div aria-hidden className="absolute inset-0 [mask-image:linear-gradient(to_bottom,transparent,black_22%,black_80%,transparent)]">
          {live && (
            <WebThreads
              colors={["#d97745", "#e9a27b", "#b85f36"]}
              coreColor="#d97745"
              lightMode
              threadCount={9}
              speed={0.16}
              frequency={4}
              spread={0.34}
              pinch={0.5}
              position={0.5}
              glow={0.03}
              thickness={1.2}
              brightness={0.9}
              pulses={3}
              grain={0}
              dpr={1.5}
              mouseStrength={0.4}
              pulseOnClick={false}
            />
          )}
          {!live && (
            <svg viewBox="0 0 1440 280" preserveAspectRatio="none" className="h-full w-full">
              {Array.from({ length: 9 }, (_, i) => {
                const y = 40 + i * 25;
                return (
                  <path
                    key={i}
                    className={i % 2 ? "hidden sm:block" : undefined}
                    d={`M0 ${y} C 480 ${y}, 560 140, 720 140 S 960 ${y}, 1440 ${y}`}
                    fill="none"
                    stroke="#d97745"
                    strokeOpacity={0.35}
                  />
                );
              })}
            </svg>
          )}
        </div>

        {/* Labels around the routing point */}
        <div className="attentra-container relative flex h-full items-center justify-between font-mono text-[10px] uppercase tracking-[0.2em] text-[var(--color-foreground-secondary)]">
          <span className="hidden rounded-full bg-[var(--color-background)]/80 px-3 py-1 backdrop-blur sm:block">Your requests</span>
          <span className="absolute left-1/2 top-1/2 flex -translate-x-1/2 -translate-y-1/2 items-center gap-2 rounded-full border border-[var(--color-accent)]/40 bg-[var(--color-background)] px-4 py-2 text-[var(--color-foreground)] shadow-[0_0_0_6px_rgba(217,119,69,0.08),0_12px_40px_rgba(217,119,69,0.25)]">
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full rounded-full bg-[var(--color-accent)] opacity-60 motion-safe:animate-ping" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-[var(--color-accent)]" />
            </span>
            model: &quot;auto&quot;
          </span>
          <span className="ml-auto flex items-center gap-3 rounded-full bg-[var(--color-background)]/80 px-3 py-1.5 backdrop-blur">
            <ProviderLogo provider="openai" size={15} label />
            <ProviderLogo provider="anthropic" size={11} label />
            <ProviderLogo provider="google" size={15} label />
          </span>
        </div>
      </div>
    </section>
  );
}
