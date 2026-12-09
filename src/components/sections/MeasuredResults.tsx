"use client";

import Link from "next/link";
import { motion } from "motion/react";
import { ArrowRight, ChartBar } from "@phosphor-icons/react";

import { BENCHMARK_RUN, HEADLINE } from "@/lib/marketing/benchmark";

/**
 * Measured results — the benchmark numbers from src/lib/marketing/benchmark.ts.
 */
const tiles = [
  { value: `${HEADLINE.vsSonnetPct}%`, label: "cheaper than always using Claude Sonnet 5" },
  { value: `${HEADLINE.vsOpusPct}%`, label: "cheaper than always using Claude Opus 5" },
  { value: `${HEADLINE.goodAnswerPct}%`, label: "good answers on the benchmark (score 4/5 or higher)" },
];

export default function MeasuredResults() {
  return (
    <section id="results" className="relative bg-[var(--color-background)] py-24 sm:py-28">
      <div className="attentra-container relative">
        <div className="grid gap-10 lg:grid-cols-[0.8fr_1.2fr] lg:items-end">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.6 }}
          >
            <div className="flex items-center gap-2">
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[var(--color-accent-soft)] text-[var(--color-accent)]">
                <ChartBar size={14} />
              </span>
              <span className="attentra-label text-[var(--color-accent)]">Measured results</span>
            </div>
            <p className="mt-6 max-w-sm text-sm leading-6 text-[var(--color-foreground-secondary)]">
              Same answer quality, a fraction of the bill. Measured on real API
              calls, not estimated.
            </p>
          </motion.div>

          <motion.h2
            initial={{ opacity: 0, y: 25 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.7, delay: 0.1 }}
            className="max-w-4xl text-4xl font-semibold leading-[1.02] tracking-[-0.055em] text-[var(--color-foreground)] sm:text-5xl lg:text-6xl"
          >
            Top-model quality,
            <br />
            <span className="text-[var(--color-accent)]">for less.</span>
          </motion.h2>
        </div>

        <ul className="mt-14 grid gap-4 sm:grid-cols-3">
          {tiles.map((t, i) => (
            <motion.li
              key={t.label}
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.5, delay: 0.1 * i }}
              className="rounded-[1.5rem] border border-[var(--color-border)] bg-white p-6 shadow-[var(--shadow-sm)]"
            >
              <div className="text-5xl font-semibold tracking-[-0.05em] text-[var(--color-foreground)]">{t.value}</div>
              <p className="mt-3 text-sm leading-6 text-[var(--color-foreground-secondary)]">{t.label}</p>
            </motion.li>
          ))}
        </ul>

        <div className="mt-6 flex flex-col gap-3 text-xs leading-5 text-[var(--color-foreground-secondary)] sm:flex-row sm:items-center sm:justify-between">
          <p className="max-w-3xl">
            Method: {BENCHMARK_RUN.method} Measured {BENCHMARK_RUN.measuredOnLabel}.
          </p>
          <Link
            href="/docs/benchmark"
            className="group inline-flex shrink-0 items-center gap-1.5 font-medium text-[var(--color-foreground)] underline-offset-4 hover:underline"
          >
            How we measured
            <ArrowRight size={13} className="transition-transform group-hover:translate-x-0.5" />
          </Link>
        </div>
      </div>
    </section>
  );
}
