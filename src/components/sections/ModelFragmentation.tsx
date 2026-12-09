"use client";

import { motion } from "motion/react";
import { ArrowRight, Brain, Check, CloudSlash, Lightning, X } from "@/components/icons";

/** Three everyday requests that a single hard-coded model handles badly. */
const examples = [
  {
    request: "Classify a support ticket",
    context: "Thousands a day",
    needs: "A fast, inexpensive model",
    hardCoded: "One premium model: you overpay on every call",
    withAttentra: "Routed to a low-cost model that can do the job",
    icon: Lightning,
  },
  {
    request: "Debug a production incident",
    context: "A few a week",
    needs: "Strong multi-step reasoning",
    hardCoded: "One budget model: risk of a weak answer",
    withAttentra: "Routed to a stronger reasoning model",
    icon: Brain,
  },
  {
    request: "Your AI provider has an outage",
    context: "Unplanned",
    needs: "Another provider, ready to answer",
    hardCoded: "One provider: requests fail until it recovers",
    withAttentra: "Retried on an eligible model from another provider",
    icon: CloudSlash,
  },
];

export default function ModelFragmentation() {
  return (
    <section
      id="product"
      className="attentra-atmosphere attendra-atmosphere-medium relative overflow-hidden bg-[var(--color-background)] py-16 sm:py-28 lg:py-32"
    >
      {/* =====================================================
          BACKGROUND
          ===================================================== */}

      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
      >
        <div className="absolute left-[-15rem] top-[20%] h-[32rem] w-[32rem] attentra-blob rounded-full bg-[var(--color-accent-soft)] opacity-30 attentra-glow blur-[120px]" />

        <div className="absolute right-[-15rem] bottom-[10%] h-[32rem] w-[32rem] attentra-blob rounded-full bg-white opacity-80 attentra-glow blur-[120px]" />
      </div>

      <div className="attentra-container relative">
        {/* =====================================================
            INTRO
            ===================================================== */}

        <div className="grid gap-12 lg:grid-cols-[0.8fr_1.2fr] lg:gap-20">
          {/* Left */}

          <motion.div
            initial={{ opacity: 0, y: 25 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.3 }}
            transition={{ duration: 0.7 }}
          >
            <div className="flex items-center gap-2">
              <p className="font-mono text-[11px] uppercase tracking-[0.22em] text-[var(--color-foreground-secondary)]">
              <span className="text-[var(--color-accent-deep)]">03</span> / The problem
            </p>
            </div>

            <h2 className="mt-6 max-w-xl text-[1.75rem] font-semibold leading-[1.02] tracking-[-0.045em] text-[var(--color-foreground)] sm:text-5xl lg:text-6xl">
              Different requests need different models.
            </h2>
          </motion.div>

          {/* Right */}

          <motion.div
            initial={{ opacity: 0, y: 25 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.3 }}
            transition={{ duration: 0.7, delay: 0.1 }}
            className="lg:pt-10"
          >
            <p className="max-w-2xl text-lg leading-8 text-[var(--color-foreground-secondary)] sm:text-xl">
              A ticket classifier and a production bug hunt shouldn&apos;t pay
              the same price — and when a provider goes down, an app wired to
              that provider goes down with it.
            </p>

            <p className="mt-5 max-w-2xl text-base leading-7 text-[var(--color-foreground-muted)]">
              Choosing per request and maintaining several provider
              integrations is real engineering work, so most teams hard-code
              one model and live with the trade-offs.
            </p>
          </motion.div>
        </div>

        {/* Same three requests, two setups */}
        <div className="mt-20" role="table" aria-label="One hard-coded model compared with Attentra">
          <div
            role="row"
            className="hidden grid-cols-[1.1fr_1fr_1.15fr_1.15fr] gap-8 border-b border-[var(--color-foreground)] pb-3 font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--color-foreground-secondary)] md:grid"
          >
            <span role="columnheader">Request</span>
            <span role="columnheader">What it needs</span>
            <span role="columnheader">One hard-coded model</span>
            <span role="columnheader" className="text-[var(--color-accent-hover)]">With Attentra</span>
          </div>

          {examples.map((example) => {
            const ExampleIcon = example.icon;
            return (
              <div
                key={example.request}
                role="row"
                className="group grid gap-4 border-b border-[var(--color-border)] py-8 transition-colors hover:bg-white/60 md:grid-cols-[1.1fr_1fr_1.15fr_1.15fr] md:gap-8"
              >
                <div role="cell" className="flex items-start gap-4">
                  <span className="mt-0.5 text-[var(--color-accent)] [--icon-node:var(--color-foreground)]">
                    <ExampleIcon size={26} />
                  </span>
                  <div>
                    <p className="text-lg font-semibold tracking-[-0.02em] text-[var(--color-foreground)]">{example.request}</p>
                    <p className="mt-1 font-mono text-[11px] uppercase tracking-[0.14em] text-[var(--color-foreground-secondary)]">
                      {example.context}
                    </p>
                  </div>
                </div>
                <p role="cell" className="text-[15px] leading-6 text-[var(--color-foreground)]">
                  <span className="mr-2 font-mono text-[10px] uppercase tracking-[0.14em] text-[var(--color-foreground-secondary)] md:hidden">Needs</span>
                  {example.needs}
                </p>
                <p role="cell" className="flex gap-2.5 text-[15px] leading-6 text-[var(--color-foreground-secondary)]">
                  <X size={18} className="mt-0.5 shrink-0 text-[var(--color-foreground-secondary)]" />
                  {example.hardCoded}
                </p>
                <p role="cell" className="flex gap-2.5 text-[15px] font-medium leading-6 text-[var(--color-foreground)]">
                  <Check size={18} weight="bold" className="mt-0.5 shrink-0 text-[var(--color-accent)]" />
                  {example.withAttentra}
                </p>
              </div>
            );
          })}
        </div>

        <div className="mt-12 flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <p className="max-w-2xl text-xl font-medium leading-8 tracking-[-0.02em] text-[var(--color-foreground)] sm:text-2xl">
            Attentra makes that choice on every request, outside your code, and records why it chose.
          </p>
          <a
            href="#how-it-works"
            className="group inline-flex min-h-[48px] shrink-0 items-center justify-center gap-2 rounded-full bg-[var(--color-foreground)] px-6 text-sm font-medium text-white transition-transform duration-200 hover:-translate-y-0.5 active:scale-[0.98]"
          >
            See the six steps
            <ArrowRight size={16} className="transition-transform duration-200 group-hover:translate-x-1" />
          </a>
        </div>
      </div>
    </section>
  );
}