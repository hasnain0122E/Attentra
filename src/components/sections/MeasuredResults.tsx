"use client";

import Link from "next/link";
import { motion, useReducedMotion } from "motion/react";

import { ArrowRight } from "@/components/icons";
import CountUp from "@/components/reactbits/CountUp/CountUp";
import {
  ATTENTRA_BALANCED,
  BASELINES,
  BENCHMARK_RUN,
  HEADLINE,
  formatUsd,
  goodAnswers,
  type BenchmarkPolicy,
} from "@/lib/marketing/benchmark";

/**
 * Measured results: what the same 24 tasks cost under each policy, drawn as
 * bars from src/lib/marketing/benchmark.ts (no number is typed in here).
 */
const ROWS: readonly BenchmarkPolicy[] = [...BASELINES, ATTENTRA_BALANCED];
const MAX = Math.max(...ROWS.map((r) => r.totalCostUsd));

export default function MeasuredResults() {
  const reduced = useReducedMotion() ?? false;

  return (
    <section id="results" className="relative bg-[var(--color-background)] py-16 sm:py-32">
      <div className="attentra-container">
        <p className="font-mono text-[11px] uppercase tracking-[0.22em] text-[var(--color-foreground-secondary)]">
          <span className="text-[var(--color-accent-deep)]">02</span> / Measured results
        </p>

        <div className="mt-6 grid gap-14 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:gap-20">
          {/* The headline number */}
          <div>
            <h2 className="font-display text-[1.75rem] font-semibold leading-[1.02] tracking-[-0.04em] text-[var(--color-foreground)] sm:text-5xl lg:text-[3.4rem]">
              Same answers.
              <br />
              A smaller bill.
            </h2>

            <div className="mt-10 flex items-end gap-4">
              <span className="font-reservation text-[6.5rem] leading-[0.8] tracking-[-0.06em] text-[var(--color-accent-hover)] sm:text-[8.5rem]">
                {reduced ? HEADLINE.vsSonnetPct : <CountUp to={HEADLINE.vsSonnetPct} duration={1.4} trigger="view" />}%
              </span>
            </div>
            <p className="mt-5 max-w-sm text-base leading-7 text-[var(--color-foreground-secondary)]">
              cheaper than sending every request to Claude Sonnet 5, with {goodAnswers(ATTENTRA_BALANCED)} of{" "}
              {BENCHMARK_RUN.tasks} answers graded good. Against Claude Opus 5 the saving was {HEADLINE.vsOpusPct}%.
            </p>
          </div>

          {/* What the same tasks cost under each policy */}
          <figure className="lg:pt-3">
            <figcaption className="flex items-baseline justify-between border-b border-[var(--color-border)] pb-3 font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--color-foreground-secondary)]">
              <span>Cost of all {BENCHMARK_RUN.tasks} tasks</span>
              <span>Good answers</span>
            </figcaption>
            <ul className="divide-y divide-[var(--color-border)]">
              {ROWS.map((r, i) => {
                const ours = r.key === "attentra";
                return (
                  <li key={r.key} className="grid grid-cols-[minmax(0,1fr)_4.5rem] items-center gap-4 py-5">
                    <div className="min-w-0">
                      <div className="flex items-baseline justify-between gap-3">
                        <span className={["text-[15px]", ours ? "font-semibold text-[var(--color-foreground)]" : "text-[var(--color-foreground-secondary)]"].join(" ")}>
                          {ours ? "Attentra, routed" : r.label}
                        </span>
                        <span className={["font-mono text-[13px] tabular-nums", ours ? "font-semibold text-[var(--color-accent-deep)]" : "text-[var(--color-foreground)]"].join(" ")}>
                          {formatUsd(r.totalCostUsd)}
                        </span>
                      </div>
                      <div className="mt-2.5 h-2.5 overflow-hidden rounded-full bg-[var(--color-surface-soft)]/60">
                        <motion.div
                          className="h-full origin-left rounded-full"
                          style={{
                            width: `${(r.totalCostUsd / MAX) * 100}%`,
                            background: ours ? "var(--color-accent)" : "var(--color-foreground)",
                            opacity: ours ? 1 : 0.78,
                          }}
                          initial={reduced ? false : { scaleX: 0 }}
                          whileInView={{ scaleX: 1 }}
                          viewport={{ once: true, amount: 0.6 }}
                          transition={{ duration: 1, delay: 0.12 * i, ease: [0.22, 1, 0.36, 1] }}
                        />
                      </div>
                    </div>
                    <span className="text-right font-mono text-[13px] tabular-nums text-[var(--color-foreground)]">
                      {goodAnswers(r)}/{BENCHMARK_RUN.tasks}
                    </span>
                  </li>
                );
              })}
            </ul>

            <div className="mt-6 flex flex-col gap-3 text-xs leading-5 text-[var(--color-foreground-secondary)] sm:flex-row sm:items-start sm:justify-between">
              <p className="max-w-md">
                {BENCHMARK_RUN.method} Measured {BENCHMARK_RUN.measuredOnLabel}.
              </p>
              <Link
                href="/docs/benchmark"
                className="group inline-flex min-h-[44px] shrink-0 items-center gap-1.5 font-medium text-[var(--color-foreground)] underline decoration-[var(--color-border-strong)] underline-offset-4 hover:decoration-[var(--color-foreground)] sm:min-h-0"
              >
                How we measured
                <ArrowRight size={13} className="transition-transform group-hover:translate-x-0.5" />
              </Link>
            </div>
          </figure>
        </div>
      </div>
    </section>
  );
}
