"use client";

import { motion } from "motion/react";
import { ArrowsClockwise, ArrowRight, CheckCircle, CurrencyDollar, Funnel, Gauge, Lightning, ListMagnifyingGlass, PaperPlaneTilt, Scan, Sliders, Sparkle, Target } from "@/components/icons";

const stages = [
  {
    number: "01",
    label: "SEND",
    title: "Send one request",
    description:
      'Point the official OpenAI SDK at Attentra and set model to "auto".',
    icon: PaperPlaneTilt,
  },
  {
    number: "02",
    label: "ANALYZE",
    title: "Read the task",
    description:
      "Attentra estimates what kind of work it is (writing, coding, reasoning) and how difficult it is.",
    icon: Scan,
  },
  {
    number: "03",
    label: "SCORE",
    title: "Rank eligible models",
    description:
      "Active models that fit the request are ranked by predicted answer quality and cost under your policy.",
    icon: Funnel,
  },
  {
    number: "04",
    label: "EXECUTE",
    title: "Get the answer",
    description:
      "The top-ranked model's provider generates the response.",
    icon: Lightning,
  },
  {
    number: "05",
    label: "RECOVER",
    title: "Fall back if needed",
    description:
      "If that attempt fails, or the answer comes back empty or cut off, it is retried with more room or sent to the next eligible model, preferably on another provider.",
    icon: ArrowsClockwise,
  },
  {
    number: "06",
    label: "INSPECT",
    title: "See why, and what it cost",
    description:
      "The decision, the model that actually answered, tokens and calculated cost are kept in History.",
    icon: ListMagnifyingGlass,
  },
];

export default function HowItWorks() {
  return (
    <section
      id="how-it-works"
      className="attentra-atmosphere attendra-atmosphere-medium relative overflow-hidden bg-white py-16 sm:py-28 lg:py-32"
    >
      {/* =====================================================
          BACKGROUND ATMOSPHERE
          ===================================================== */}

      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
      >
        <div className="absolute left-1/2 top-[-16rem] h-[36rem] w-[36rem] -translate-x-1/2 attentra-blob rounded-full bg-[var(--color-accent-soft)] opacity-25 attentra-glow blur-[140px]" />

        <div className="absolute bottom-[-18rem] left-[-10rem] h-[32rem] w-[32rem] attentra-blob rounded-full bg-[var(--color-accent-soft)] opacity-10 attentra-glow blur-[140px]" />
      </div>

      <div className="attentra-container relative">
        {/* =====================================================
            HEADER
            ===================================================== */}

        <div className="mx-auto max-w-3xl text-center">
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.5 }}
            transition={{
              duration: 0.6,
              ease: [0.22, 1, 0.36, 1],
            }}
            className="flex items-center justify-center gap-2"
          >
            <p className="font-mono text-[11px] uppercase tracking-[0.22em] text-[var(--color-foreground-secondary)]">
              <span className="text-[var(--color-accent-deep)]">04</span> / How it works
            </p>
          </motion.div>

          <motion.h2
            initial={{ opacity: 0, y: 25 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.5 }}
            transition={{
              duration: 0.7,
              delay: 0.08,
              ease: [0.22, 1, 0.36, 1],
            }}
            className="mt-6 text-[1.75rem] font-semibold leading-[1.02] tracking-[-0.055em] text-[var(--color-foreground)] sm:text-5xl lg:text-6xl"
          >
            Follow one request
            <br />
            <span className="text-[var(--color-foreground-secondary)]">
              through Attentra.
            </span>
          </motion.h2>

          <motion.p
            initial={{ opacity: 0, y: 18 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.5 }}
            transition={{
              duration: 0.6,
              delay: 0.18,
              ease: [0.22, 1, 0.36, 1],
            }}
            className="mx-auto mt-6 max-w-2xl text-base leading-7 text-[var(--color-foreground-secondary)] sm:text-lg"
          >
            Six steps happen inside a single API call. None of them need
            routing code in your application.
          </motion.p>
        </div>

        {/* Pipeline: six stations on one line */}
        <ol className="relative mx-auto mt-20 grid max-w-6xl gap-10 lg:mt-24 lg:grid-cols-6 lg:gap-6">
          <span
            aria-hidden
            className="absolute bottom-4 left-[19px] top-4 w-px bg-gradient-to-b from-[var(--color-accent)] via-[var(--color-border-strong)] to-[var(--color-border)] lg:bottom-auto lg:left-5 lg:right-5 lg:top-[19px] lg:h-px lg:w-auto lg:bg-gradient-to-r"
          />
          {stages.map((stage) => {
            const Icon = stage.icon;
            return (
              <li key={stage.number} className="group relative grid grid-cols-[40px_1fr] gap-5 lg:block">
                <span className="relative z-10 flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--color-border-strong)] bg-[var(--color-background)] text-[var(--color-foreground)] transition-[border-color,color,transform] duration-200 group-hover:-translate-y-0.5 group-hover:border-[var(--color-accent)] group-hover:text-[var(--color-accent)] [--icon-node:var(--color-accent)]">
                  <Icon size={20} />
                </span>
                <div className="lg:mt-6">
                  <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--color-foreground-secondary)]">
                    <span className="text-[var(--color-accent-deep)]">{stage.number}</span> {stage.label}
                  </p>
                  <h3 className="mt-2 text-lg font-semibold leading-6 tracking-[-0.02em] text-[var(--color-foreground)]">
                    {stage.title}
                  </h3>
                  <p className="mt-2 text-sm leading-6 text-[var(--color-foreground-secondary)]">{stage.description}</p>
                </div>
              </li>
            );
          })}
        </ol>

        {/* What the router weighs */}
        <div className="mt-24 grid gap-12 border-t border-[var(--color-foreground)] pt-12 lg:mt-28 lg:grid-cols-[0.8fr_1.2fr] lg:gap-20">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--color-foreground-secondary)]">
              What the router weighs <span className="text-[var(--color-accent-deep)]">· step 03</span>
            </p>
            <h3 className="mt-4 max-w-md font-display text-3xl font-semibold leading-tight tracking-[-0.035em] text-[var(--color-foreground)] sm:text-4xl">
              Five inputs. One explainable choice.
            </h3>
            <p className="mt-5 max-w-md text-[15px] leading-7 text-[var(--color-foreground-secondary)]">
              No black box: the ranking and the reason come back with the response. Latency and capability are
              model-profile estimates, not live benchmarks. Gets better with use: it learns from real outcomes and your
              feedback.
            </p>
            <p className="mt-6 flex items-start gap-2.5 text-sm font-medium text-[var(--color-foreground)]">
              <CheckCircle size={18} className="mt-0.5 shrink-0 text-[var(--color-success)]" />
              The cheapest model likely to answer well is used, and the reason is returned with the response.
            </p>
          </div>

          <dl className="divide-y divide-[var(--color-border)] border-y border-[var(--color-border)]">
            <DecisionFactor icon={<CurrencyDollar size={20} />} label="Estimated cost" description="Current provider pricing × the request's estimated tokens." />
            <DecisionFactor icon={<Gauge size={20} />} label="Latency estimate" description="Expected speed of each model family." />
            <DecisionFactor icon={<Sparkle size={20} />} label="Capability" description="Model tier and task support, weighted up for complex work." />
            <DecisionFactor icon={<Target size={20} />} label="Predicted quality" description="Picks the cheapest model likely to answer well, not just the cheapest one that can." />
            <DecisionFactor icon={<Sliders size={20} />} label="Your policy" description="balanced, cost_optimized, quality_first or speed_first shift the weights." />
          </dl>
        </div>

        {/* =====================================================
            BOTTOM MESSAGE
            ===================================================== */}

        <motion.div
          initial={{
            opacity: 0,
            y: 20,
          }}
          whileInView={{
            opacity: 1,
            y: 0,
          }}
          viewport={{
            once: true,
            amount: 0.3,
          }}
          transition={{
            duration: 0.6,
          }}
          className="mt-16 flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between"
        >
          <p className="max-w-2xl text-xl font-medium tracking-[-0.025em] text-[var(--color-foreground)] sm:text-2xl">
            Want to see a decision change?
            <span className="text-[var(--color-foreground-muted)]">
              {" "}
              Try different tasks in the simulation below.
            </span>
          </p>

          <a
            href="#product-demo"
            className="group inline-flex shrink-0 items-center gap-2 text-sm font-semibold text-[var(--color-foreground)]"
          >
            Open the simulation

            <ArrowRight
              size={16}
              className="transition-transform duration-200 group-hover:translate-x-1"
            />
          </a>
        </motion.div>
      </div>
    </section>
  );
}

/* ============================================================
   DECISION FACTOR
   ============================================================ */

function DecisionFactor({ icon, label, description }: { icon: React.ReactNode; label: string; description: string }) {
  return (
    <div className="group grid gap-x-6 gap-y-1 py-5 sm:grid-cols-[minmax(0,13.5rem)_1fr] sm:items-baseline">
      <dt className="flex items-center gap-3 text-[15px] font-semibold text-[var(--color-foreground)]">
        <span className="text-[var(--color-accent)] transition-transform duration-200 group-hover:-translate-y-0.5 [--icon-node:var(--color-foreground)]">
          {icon}
        </span>
        {label}
      </dt>
      <dd className="pl-8 text-sm leading-6 text-[var(--color-foreground-secondary)] sm:pl-0">{description}</dd>
    </div>
  );
}
