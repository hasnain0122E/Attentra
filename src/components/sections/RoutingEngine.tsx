"use client";

import { animate, AnimatePresence, motion, useInView, useReducedMotion } from "motion/react";
import {
  ArrowClockwise,
  ArrowsSplit,
  ChartBar,
  CheckCircle,
  CurrencyDollar,
  Gauge,
  Lightning,
  PaperPlaneTilt,
  ShieldCheck,
  Sparkle,
  Target,
} from "@phosphor-icons/react";
import { useEffect, useRef, useState, type ReactNode } from "react";

// Illustrative example only — fixed values, not live prices or measurements.
const models = [
  { name: "GPT-4.1", provider: "OpenAI", cost: 0.012, latency: "~620ms" },
  { name: "Claude Sonnet", provider: "Anthropic", cost: 0.008, latency: "~480ms" },
  { name: "Gemini Flash", provider: "Google", cost: 0.003, latency: "~210ms" },
];

const money = (v: number) => `$${v.toFixed(3)}`;

/**
 * Each scenario pairs a request with the model it would plausibly route to,
 * so the visual shows WHY a choice is made rather than cycling at random.
 * Scores are indexed like `models`.
 */
const scenarios = [
  {
    tab: "Simple task",
    request: "Classify this support ticket as billing, bug or feature request",
    task: "Classification",
    complexity: "Low",
    quality: "High on all 3",
    priority: "Cost",
    selected: 2,
    fallback: 0,
    scores: [61, 70, 92],
    reason: "Simple task — the lowest estimated cost among capable models",
  },
  {
    tab: "Writing",
    request: "Draft a careful, empathetic reply to an upset enterprise customer",
    task: "Writing",
    complexity: "Medium",
    quality: "Best: Sonnet",
    priority: "Balanced",
    selected: 1,
    fallback: 2,
    scores: [78, 89, 66],
    reason: "Writing quality matters — worth a mid-priced model",
  },
  {
    tab: "Hard reasoning",
    request: "Find the race condition in this worker pool and explain the fix",
    task: "Reasoning",
    complexity: "High",
    quality: "Best: GPT-4.1",
    priority: "Capability",
    selected: 0,
    fallback: 1,
    scores: [91, 84, 52],
    reason: "Complex reasoning — capability outweighs cost",
  },
];

/** The five steps every request goes through, in order. */
const steps = [
  { label: "Receive", icon: PaperPlaneTilt },
  { label: "Analyse", icon: Sparkle },
  { label: "Rank", icon: ChartBar },
  { label: "Route", icon: ArrowsSplit },
  { label: "Respond", icon: CheckCircle },
] as const;

/** How long each step stays on screen (ms); the last one holds the result. */
const STEP_MS = [1100, 1700, 1500, 1200, 3200];
const FINAL = steps.length - 1;

// Branch geometry for the connector SVG (viewBox 0 0 600 80). The card
// centres sit at 1/6, 3/6 and 5/6 of the grid width.
const BRANCH_X = [100, 300, 500];
const branchPath = (i: number) => `M300 0 V28 Q300 40 ${300 + Math.sign(BRANCH_X[i] - 300) * 12} 40 H${BRANCH_X[i] === 300 ? 300 : BRANCH_X[i] - Math.sign(BRANCH_X[i] - 300) * 12} Q${BRANCH_X[i]} 40 ${BRANCH_X[i]} 52 V80`;

export default function RoutingEngine() {
  const prefersReducedMotion = useReducedMotion();
  const rootRef = useRef<HTMLDivElement>(null);
  const inView = useInView(rootRef, { amount: 0.35 });

  const [scenarioIndex, setScenarioIndex] = useState(0);
  const [step, setStep] = useState(0);
  const [userChose, setUserChose] = useState(false);
  const [run, setRun] = useState(0); // bump to replay

  // Under reduced motion, show the finished result with no playback.
  const shown = prefersReducedMotion ? FINAL : step;

  // Play the five steps; then move to the next scenario unless the visitor picked one.
  useEffect(() => {
    if (prefersReducedMotion || !inView) return;
    if (step < FINAL) {
      const t = window.setTimeout(() => setStep((s) => s + 1), STEP_MS[step]);
      return () => window.clearTimeout(t);
    }
    if (userChose) return;
    const t = window.setTimeout(() => {
      setScenarioIndex((i) => (i + 1) % scenarios.length);
      setStep(0);
    }, STEP_MS[FINAL]);
    return () => window.clearTimeout(t);
  }, [step, inView, userChose, prefersReducedMotion, run]);

  function chooseScenario(index: number) {
    setUserChose(true);
    setScenarioIndex(index);
    setStep(0);
    setRun((r) => r + 1);
  }

  function replay() {
    setStep(0);
    setRun((r) => r + 1);
  }

  const scenario = scenarios[scenarioIndex];
  const activeModel = scenario.selected;
  const selectedModel = models[activeModel];
  const fallbackModel = models[scenario.fallback];
  const baseline = Math.max(...models.map((m) => m.cost));
  const saved = 1 - selectedModel.cost / baseline;

  const at = (s: number) => shown >= s;
  const animKey = `${scenarioIndex}-${run}`;

  return (
    <div
      ref={rootRef}
      className="relative overflow-hidden rounded-[2rem] border border-[var(--color-border)] bg-white shadow-[var(--shadow-lg)]"
    >
      {/* =====================================================
          HEADER
          ===================================================== */}

      <div className="flex items-center justify-between border-b border-[var(--color-border)] px-5 py-4 sm:px-7">
        <div className="flex items-center gap-3">
          <span className="relative flex h-2.5 w-2.5">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[var(--color-success)] opacity-50" />
            <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-[var(--color-success)]" />
          </span>

          <span className="text-xs font-semibold tracking-[0.08em] text-[var(--color-foreground-secondary)]">
            HOW ONE REQUEST IS ROUTED
          </span>
        </div>

        <div className="hidden items-center gap-2 sm:flex">
          <span className="h-1 w-1 rounded-full bg-[var(--color-border-strong)]" />

          <span className="text-xs text-[var(--color-foreground-muted)]">
            ILLUSTRATIVE EXAMPLE
          </span>
        </div>
      </div>

      {/* Scenario tabs + replay */}
      <div className="flex flex-wrap items-center justify-center gap-2 border-b border-[var(--color-border)] px-5 py-3 sm:px-7">
        <div role="group" aria-label="Example requests" className="flex flex-wrap justify-center gap-2">
          {scenarios.map((s, index) => (
            <button
              key={s.tab}
              type="button"
              aria-pressed={index === scenarioIndex}
              onClick={() => chooseScenario(index)}
              className={[
                "rounded-full px-3.5 py-1.5 text-[11px] font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-accent)]",
                index === scenarioIndex
                  ? "bg-[var(--color-foreground)] text-white"
                  : "bg-[var(--color-background)] text-[var(--color-foreground-secondary)] hover:text-[var(--color-foreground)]",
              ].join(" ")}
            >
              {s.tab}
            </button>
          ))}
        </div>

        {!prefersReducedMotion && (
          <button
            type="button"
            onClick={replay}
            aria-label="Replay the routing animation"
            className="flex items-center gap-1 rounded-full px-2.5 py-1.5 text-[11px] font-medium text-[var(--color-foreground-muted)] transition-colors hover:text-[var(--color-foreground)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-accent)]"
          >
            <ArrowClockwise size={12} />
            Replay
          </button>
        )}
      </div>

      {/* =====================================================
          STEP TRACK
          ===================================================== */}

      <StepTrack current={shown} animKey={animKey} reduced={!!prefersReducedMotion} />

      {/* =====================================================
          MAIN FLOW
          ===================================================== */}

      <div className="relative px-5 py-8 sm:px-10 sm:py-10">
        {/* Subtle background grid */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-[0.45]"
          style={{
            backgroundImage: `
              linear-gradient(to right, rgba(17,19,18,0.035) 1px, transparent 1px),
              linear-gradient(to bottom, rgba(17,19,18,0.035) 1px, transparent 1px)
            `,
            backgroundSize: "48px 48px",
          }}
        />

        <div className="relative mx-auto flex max-w-5xl flex-col items-center">
          {/* =================================================
              1. INCOMING REQUEST
              ================================================= */}

          <motion.div
            key={`req-${animKey}`}
            initial={prefersReducedMotion ? false : { opacity: 0, y: -14, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
            className={[
              "w-full max-w-md rounded-2xl border bg-[var(--color-background)] p-5 transition-shadow duration-500",
              shown === 0 ? "border-[var(--color-accent)] shadow-[0_0_0_4px_var(--color-accent-soft)]" : "border-[var(--color-border)]",
            ].join(" ")}
          >
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--color-foreground-muted)]">
                Incoming request
              </span>

              <span className="flex items-center gap-1.5 text-[10px] font-medium text-[var(--color-success)]">
                <span className="h-1.5 w-1.5 rounded-full bg-[var(--color-success)]" />
                RECEIVED
              </span>
            </div>

            <div className="mt-4 text-sm font-medium leading-6 text-[var(--color-foreground)] sm:text-base">
              <TypedText text={`"${scenario.request}"`} animKey={animKey} reduced={!!prefersReducedMotion} />
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              <Chip>model: &quot;auto&quot;</Chip>
              <AnimatePresence>
                {at(1) && (
                  <>
                    <Chip key="task" pop>{scenario.task}</Chip>
                    <Chip key="cx" pop delay={0.12}>{scenario.complexity} complexity</Chip>
                  </>
                )}
              </AnimatePresence>
            </div>
          </motion.div>

          <Connector active={shown === 0 || shown === 1} animKey={`c1-${animKey}-${shown}`} reduced={!!prefersReducedMotion} />

          {/* =================================================
              2. DECISION LAYER
              ================================================= */}

          <motion.div
            animate={{ scale: shown === 1 || shown === 2 ? 1.02 : 1 }}
            transition={{ duration: 0.35 }}
            className={[
              "relative w-full max-w-2xl overflow-hidden rounded-[1.5rem] border bg-[var(--color-accent-soft)] p-5 transition-shadow duration-500 sm:p-6",
              shown === 1 || shown === 2
                ? "border-[var(--color-accent)] shadow-[0_0_0_5px_var(--color-accent-soft)]"
                : "border-[var(--color-accent)]/60",
            ].join(" ")}
          >
            {/* Scanning sweep while analysing */}
            {shown === 1 && !prefersReducedMotion && (
              <motion.div
                key={`scan-${animKey}`}
                aria-hidden="true"
                initial={{ x: "-40%" }}
                animate={{ x: "140%" }}
                transition={{ duration: 1.4, ease: "easeInOut" }}
                className="pointer-events-none absolute inset-y-0 w-1/3 bg-gradient-to-r from-transparent via-white/70 to-transparent"
              />
            )}

            <div className="absolute right-5 top-5">
              <motion.div
                animate={{ rotate: shown === 1 || shown === 2 ? 360 : 0 }}
                transition={{ duration: 1.6, ease: "linear", repeat: shown === 1 || shown === 2 ? Infinity : 0 }}
                className="flex h-9 w-9 items-center justify-center rounded-xl bg-white text-[var(--color-accent)] shadow-[var(--shadow-sm)]"
              >
                <Sparkle size={17} />
              </motion.div>
            </div>

            <div className="max-w-[80%]">
              <div className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--color-accent)]">
                Decision layer
              </div>

              <div className="mt-1 text-lg font-semibold tracking-[-0.02em] text-[var(--color-foreground)]">
                Attentra reads the request and ranks the models
              </div>
            </div>

            {/* Decision signals light up one by one */}
            <div className="mt-6 grid grid-cols-2 gap-2 sm:grid-cols-5">
              <DecisionMetric on={at(1)} delay={0} label="Task" value={scenario.task} icon={<Sparkle size={13} />} />
              <DecisionMetric on={at(1)} delay={0.18} label="Complexity" value={scenario.complexity} icon={<Target size={13} />} />
              <DecisionMetric on={at(1)} delay={0.36} label="Quality" value={scenario.quality} icon={<ShieldCheck size={13} />} />
              <DecisionMetric on={at(1)} delay={0.54} label="Weighs most" value={scenario.priority} icon={<Gauge size={13} />} />
              <DecisionMetric on={at(2)} delay={0} label="Est. cost" value={money(selectedModel.cost)} icon={<CurrencyDollar size={13} />} />
            </div>

            {/* Progress */}
            <div className="mt-5 overflow-hidden rounded-full bg-white/70">
              <motion.div
                animate={{ width: `${Math.min(100, (shown / (FINAL - 1)) * 100)}%` }}
                transition={{ duration: prefersReducedMotion ? 0 : 0.8, ease: "easeInOut" }}
                className="h-1 rounded-full bg-[var(--color-accent)]"
              />
            </div>

            <div className="mt-2 flex justify-between text-[10px] text-[var(--color-foreground-muted)]">
              <span aria-live="polite">
                {shown === 0
                  ? "Waiting for the request…"
                  : shown === 1
                    ? "Reading task, complexity and expected quality…"
                    : shown === 2
                      ? "Ranking eligible models…"
                      : "Ranking complete"}
              </span>
              <span>{at(3) ? "Reason returned with the response" : ""}</span>
            </div>
          </motion.div>

          {/* =================================================
              3. BRANCH TO MODELS
              ================================================= */}

          <BranchConnector selected={activeModel} routed={at(3)} ranking={shown === 2} animKey={animKey} reduced={!!prefersReducedMotion} />

          <div className="grid w-full max-w-4xl gap-3 sm:grid-cols-3">
            {models.map((model, index) => {
              const selected = at(3) && index === activeModel;
              const dimmed = at(3) && index !== activeModel;

              return (
                <motion.div
                  key={model.name}
                  animate={{
                    y: selected ? -6 : 0,
                    scale: selected ? 1.03 : 1,
                    opacity: dimmed ? 0.55 : 1,
                  }}
                  transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
                  className={[
                    "relative rounded-2xl border p-4 transition-colors duration-500",
                    selected
                      ? "border-[var(--color-accent)] bg-[var(--color-accent-soft)] shadow-[0_10px_30px_-12px_var(--color-accent)]"
                      : "border-[var(--color-border)] bg-white",
                  ].join(" ")}
                >
                  <AnimatePresence>
                    {selected && (
                      <motion.div
                        initial={{ opacity: 0, y: 6, scale: 0.8 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, scale: 0.8 }}
                        className="absolute -top-3 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-full bg-[var(--color-accent)] px-3 py-1 text-[9px] font-semibold uppercase tracking-[0.1em] text-white"
                      >
                        <CheckCircle size={10} />
                        Selected
                      </motion.div>
                    )}
                  </AnimatePresence>

                  <div className="flex items-start justify-between">
                    <div>
                      <div className="text-sm font-semibold text-[var(--color-foreground)]">{model.name}</div>
                      <div className="mt-1 text-[11px] text-[var(--color-foreground-muted)]">{model.provider}</div>
                    </div>

                    <div
                      className="h-2.5 w-2.5 rounded-full"
                      style={{
                        backgroundColor:
                          index === 2
                            ? "var(--color-accent)"
                            : index === 1
                              ? "var(--color-foreground-secondary)"
                              : "var(--color-foreground)",
                      }}
                    />
                  </div>

                  <div className="mt-5 flex items-end justify-between">
                    <div>
                      <div className="text-[9px] uppercase tracking-[0.1em] text-[var(--color-foreground-muted)]">Fit score</div>
                      <div className="mt-1 text-2xl font-semibold tabular-nums tracking-[-0.04em] text-[var(--color-foreground)]">
                        <CountUp to={at(2) ? scenario.scores[index] : 0} reduced={!!prefersReducedMotion} />
                      </div>
                    </div>

                    <div className="text-right">
                      <div className="text-[9px] uppercase tracking-[0.1em] text-[var(--color-foreground-muted)]">Est. cost</div>
                      <div className="mt-1 text-xs font-semibold text-[var(--color-foreground)]">{money(model.cost)}</div>
                    </div>
                  </div>

                  <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-[var(--color-background)]">
                    <motion.div
                      initial={false}
                      animate={{ width: at(2) ? `${scenario.scores[index]}%` : "0%" }}
                      transition={{ duration: prefersReducedMotion ? 0 : 1, delay: at(2) && !at(3) ? index * 0.12 : 0, ease: [0.22, 1, 0.36, 1] }}
                      className={selected ? "h-full rounded-full bg-[var(--color-accent)]" : "h-full rounded-full bg-[var(--color-border-strong)]"}
                    />
                  </div>

                  <div className="mt-3 flex items-center justify-between text-[10px] text-[var(--color-foreground-muted)]">
                    <span>{model.latency}</span>
                    <span>{selected ? "Selected" : at(3) && index === scenario.fallback ? "Fallback" : at(2) ? "Candidate" : "Eligible"}</span>
                  </div>
                </motion.div>
              );
            })}
          </div>

          <Connector active={shown === 3 || shown === 4} tone="success" animKey={`c2-${animKey}-${shown}`} reduced={!!prefersReducedMotion} />

          {/* =================================================
              4. RESULT
              ================================================= */}

          <motion.div
            animate={{ opacity: at(3) ? 1 : 0.45, scale: shown === FINAL ? 1.02 : 1 }}
            transition={{ duration: 0.4 }}
            className={[
              "relative w-full max-w-lg rounded-2xl border p-4 transition-colors duration-500 sm:p-5",
              at(3)
                ? "border-[var(--color-success)]/30 bg-[var(--color-success-soft)]"
                : "border-dashed border-[var(--color-border)] bg-white",
            ].join(" ")}
          >
            <div className="flex items-center gap-4">
              <div
                className={[
                  "flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white shadow-[var(--shadow-sm)]",
                  at(3) ? "text-[var(--color-success)]" : "text-[var(--color-foreground-muted)]",
                ].join(" ")}
              >
                <Lightning size={19} />
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className={`text-[9px] font-semibold uppercase tracking-[0.12em] ${at(3) ? "text-[var(--color-success)]" : "text-[var(--color-foreground-muted)]"}`}>
                    {at(FINAL) ? "Response returned" : at(3) ? "Routed" : "Waiting for a decision"}
                  </span>

                  {at(3) && (
                    <>
                      <span className="h-1 w-1 rounded-full bg-[var(--color-success)]" />
                      <span className="text-[9px] text-[var(--color-foreground-muted)]">{selectedModel.provider}</span>
                    </>
                  )}
                </div>

                <div className="mt-1 text-sm font-semibold text-[var(--color-foreground)]">
                  {at(3) ? selectedModel.name : "—"}
                </div>

                <div className="mt-1 text-[11px] text-[var(--color-foreground-secondary)]">
                  {at(3) ? scenario.reason : "The best-fit model is picked after ranking."}
                </div>
              </div>

              <div className="hidden shrink-0 text-right sm:block">
                <div className="text-[9px] uppercase tracking-[0.1em] text-[var(--color-foreground-muted)]">If it fails</div>
                <div className="mt-1 text-xs font-semibold text-[var(--color-foreground)]">{at(3) ? `→ ${fallbackModel.name}` : "—"}</div>
              </div>
            </div>

            <AnimatePresence>
              {at(FINAL) && (
                <motion.div
                  initial={prefersReducedMotion ? false : { opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.4 }}
                  className="overflow-hidden"
                >
                  <div className="mt-4 grid grid-cols-3 gap-2 border-t border-[var(--color-success)]/20 pt-4 text-center">
                    <ResultStat label="Latency" value={selectedModel.latency} />
                    <ResultStat label="Cost" value={money(selectedModel.cost)} />
                    <ResultStat
                      label={saved > 0 ? `Saved vs ${models[0].name}` : "Saved"}
                      value={saved > 0 ? `${Math.round(saved * 100)}%` : "Capability first"}
                      strong={saved > 0}
                    />
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        </div>
      </div>

      {/* =====================================================
          FOOTER STATUS
          ===================================================== */}

      <div className="flex flex-col gap-3 border-t border-[var(--color-border)] px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-7">
        <div className="flex items-center gap-2">
          <span className="text-[10px] font-medium uppercase tracking-[0.1em] text-[var(--color-foreground-muted)]">
            Example values
          </span>

          <span className="text-xs font-semibold text-[var(--color-foreground)]">
            Production ranks live-priced OpenAI, Anthropic &amp; Google models
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-[10px] text-[var(--color-foreground-muted)]">
          <span className="flex items-center gap-1.5">
            <Sparkle size={12} />
            Task &amp; complexity
          </span>

          <span className="flex items-center gap-1.5">
            <ShieldCheck size={12} />
            Predicted quality
          </span>

          <span className="flex items-center gap-1.5">
            <CurrencyDollar size={12} />
            Estimated cost
          </span>

          <span className="flex items-center gap-1.5">
            <Gauge size={12} />
            Latency estimate
          </span>
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────
// PIECES
// ─────────────────────────────────────────────────────

function StepTrack({ current, animKey, reduced }: { current: number; animKey: string; reduced: boolean }) {
  return (
    <ol
      aria-label="Routing steps"
      className="flex items-center justify-between gap-1 border-b border-[var(--color-border)] bg-[var(--color-background)]/60 px-4 py-3 sm:px-10"
    >
      {steps.map((s, i) => {
        const done = i < current;
        const active = i === current;
        const Icon = s.icon;
        return (
          <li key={s.label} className="flex min-w-0 flex-1 items-center gap-1 last:flex-none" aria-current={active ? "step" : undefined}>
            <span
              className={[
                "relative flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-[11px] transition-colors duration-300",
                active
                  ? "border-[var(--color-accent)] bg-[var(--color-accent)] text-white"
                  : done
                    ? "border-[var(--color-accent)] bg-[var(--color-accent-soft)] text-[var(--color-accent)]"
                    : "border-[var(--color-border)] bg-white text-[var(--color-foreground-muted)]",
              ].join(" ")}
            >
              {active && !reduced && (
                <motion.span
                  key={`pulse-${animKey}-${i}`}
                  aria-hidden="true"
                  initial={{ scale: 1, opacity: 0.5 }}
                  animate={{ scale: 1.8, opacity: 0 }}
                  transition={{ duration: 1.2, repeat: Infinity }}
                  className="absolute inset-0 rounded-full bg-[var(--color-accent)]"
                />
              )}
              <Icon size={13} weight={active ? "fill" : "regular"} className="relative" />
            </span>
            <span
              className={[
                "hidden text-[10px] font-semibold uppercase tracking-[0.08em] md:inline",
                active ? "text-[var(--color-foreground)]" : done ? "text-[var(--color-accent)]" : "text-[var(--color-foreground-muted)]",
              ].join(" ")}
            >
              {s.label}
            </span>
            {i < steps.length - 1 && (
              <span className="relative mx-1 h-px min-w-3 flex-1 overflow-hidden bg-[var(--color-border)]">
                <motion.span
                  initial={false}
                  animate={{ scaleX: done ? 1 : 0 }}
                  transition={{ duration: reduced ? 0 : 0.5, ease: "easeInOut" }}
                  style={{ originX: 0 }}
                  className="absolute inset-0 bg-[var(--color-accent)]"
                />
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** Vertical connector with a glowing packet travelling down while active. */
function Connector({ active, tone = "accent", animKey, reduced }: { active: boolean; tone?: "accent" | "success"; animKey: string; reduced: boolean }) {
  const color = tone === "success" ? "var(--color-success)" : "var(--color-accent)";
  return (
    <div aria-hidden="true" className="relative h-14 w-px bg-[var(--color-border)]">
      <motion.div
        initial={false}
        animate={{ scaleY: active || reduced ? 1 : 0 }}
        style={{ originY: 0, backgroundColor: color }}
        transition={{ duration: 0.5 }}
        className="absolute inset-0 opacity-50"
      />
      {active && !reduced && (
        <motion.div
          key={animKey}
          initial={{ y: -6, opacity: 0 }}
          animate={{ y: [-6, 50], opacity: [0, 1, 1, 0] }}
          transition={{ duration: 0.9, ease: "easeInOut", repeat: Infinity, repeatDelay: 0.25 }}
          className="absolute left-1/2 top-0 h-3 w-3 -translate-x-1/2 rounded-full"
          style={{ backgroundColor: color, boxShadow: `0 0 12px 3px ${color}` }}
        />
      )}
    </div>
  );
}

/** Branches from the decision layer to the three models; the winning branch is drawn in. */
function BranchConnector({ selected, routed, ranking, animKey, reduced }: { selected: number; routed: boolean; ranking: boolean; animKey: string; reduced: boolean }) {
  return (
    <div aria-hidden="true" className="w-full max-w-4xl">
      {/* Phones: a simple vertical line (cards stack) */}
      <div className="mx-auto h-10 w-px bg-[var(--color-border)] sm:hidden" />

      <svg viewBox="0 0 600 80" preserveAspectRatio="none" className="hidden h-20 w-full sm:block">
        {BRANCH_X.map((_, i) => (
          <path
            key={`base-${i}`}
            d={branchPath(i)}
            fill="none"
            stroke="var(--color-border)"
            strokeWidth={1.5}
            vectorEffect="non-scaling-stroke"
            strokeDasharray={ranking ? "4 4" : undefined}
          />
        ))}

        {/* Probing pulses along every branch while ranking */}
        {ranking &&
          !reduced &&
          BRANCH_X.map((_, i) => (
            <motion.path
              key={`probe-${animKey}-${i}`}
              d={branchPath(i)}
              fill="none"
              stroke="var(--color-accent)"
              strokeWidth={2}
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
              initial={{ pathLength: 0.08, pathOffset: 0, opacity: 0 }}
              animate={{ pathOffset: [0, 0.92], opacity: [0, 0.7, 0] }}
              transition={{ duration: 1.1, repeat: Infinity, delay: i * 0.15, ease: "easeInOut" }}
            />
          ))}

        {/* Winning branch */}
        {routed && (
          <motion.path
            key={`win-${animKey}-${selected}`}
            d={branchPath(selected)}
            fill="none"
            stroke="var(--color-accent)"
            strokeWidth={2.5}
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
            initial={reduced ? false : { pathLength: 0 }}
            animate={{ pathLength: 1 }}
            transition={{ duration: 0.7, ease: "easeInOut" }}
          />
        )}
      </svg>
    </div>
  );
}

function Chip({ children, pop, delay = 0 }: { children: ReactNode; pop?: boolean; delay?: number }) {
  return (
    <motion.span
      initial={pop ? { opacity: 0, scale: 0.7, y: 4 } : false}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.8 }}
      transition={{ duration: 0.3, delay }}
      className="rounded-full bg-white px-3 py-1.5 text-[10px] font-medium text-[var(--color-foreground-secondary)] shadow-[var(--shadow-sm)]"
    >
      {children}
    </motion.span>
  );
}

function DecisionMetric({ label, value, icon, on, delay }: { label: string; value: string; icon: ReactNode; on: boolean; delay: number }) {
  return (
    <motion.div
      initial={false}
      animate={{ opacity: on ? 1 : 0.45, y: on ? 0 : 4 }}
      transition={{ duration: 0.35, delay: on ? delay : 0 }}
      className={`rounded-xl p-3 transition-colors duration-300 ${on ? "bg-white" : "bg-white/50"}`}
    >
      <div className="flex items-center gap-1.5 text-[var(--color-accent)]">
        {icon}
        <span className="text-[9px] font-semibold uppercase tracking-[0.08em] text-[var(--color-foreground-muted)]">{label}</span>
      </div>
      <div className="mt-2 truncate text-sm font-semibold text-[var(--color-foreground)]">{on ? value : "…"}</div>
    </motion.div>
  );
}

function ResultStat({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div>
      <div className="text-[9px] uppercase tracking-[0.1em] text-[var(--color-foreground-muted)]">{label}</div>
      <div className={`mt-1 text-sm font-semibold ${strong ? "text-[var(--color-success)]" : "text-[var(--color-foreground)]"}`}>{value}</div>
    </div>
  );
}

/** Counts up to `to`; jumps straight there under reduced motion. */
function CountUp({ to, reduced }: { to: number; reduced: boolean }) {
  const [value, setValue] = useState(to);
  const from = useRef(to);
  useEffect(() => {
    // Reset instantly (no counting down) and under reduced motion.
    if (reduced || to === 0) {
      setValue(to);
      from.current = to;
      return;
    }
    const controls = animate(from.current, to, {
      duration: 1,
      ease: [0.22, 1, 0.36, 1],
      onUpdate: (v) => setValue(Math.round(v)),
    });
    from.current = to;
    return () => controls.stop();
  }, [to, reduced]);
  return <>{value}</>;
}

/** Types the request in; screen readers get the full text at once. */
function TypedText({ text, animKey, reduced }: { text: string; animKey: string; reduced: boolean }) {
  const [count, setCount] = useState(reduced ? text.length : 0);
  useEffect(() => {
    if (reduced) {
      setCount(text.length);
      return;
    }
    setCount(0);
    const controls = animate(0, text.length, {
      duration: Math.min(0.9, text.length * 0.014),
      ease: "linear",
      onUpdate: (v) => setCount(Math.round(v)),
    });
    return () => controls.stop();
  }, [text, animKey, reduced]);
  return (
    <>
      <span className="sr-only">{text}</span>
      <span aria-hidden="true">
        {text.slice(0, count)}
        <span className="invisible">{text.slice(count)}</span>
      </span>
    </>
  );
}
