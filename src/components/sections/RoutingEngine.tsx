"use client";

import { motion, useInView, useReducedMotion } from "motion/react";
import {
  ArrowsClockwise,
  CheckCircle,
  CurrencyDollar,
  Gauge,
  Pause,
  Play,
  Sparkle,
  WarningCircle,
} from "@phosphor-icons/react";
import { useCallback, useEffect, useRef, useState } from "react";

import {
  EXAMPLE_BASELINE,
  EXAMPLE_MODELS,
  SCENARIOS,
  baselineCost,
  finalCost,
  usd,
  type Candidate,
  type Scenario,
} from "@/lib/marketing/examples";

/*
 * "How one request is routed": an illustrative, step-by-step walk through
 * a routing decision. Fixed example values (src/lib/marketing/examples.ts),
 * not live prices or measurements. All text is rendered on the server.
 */

const STEPS = [
  { title: "Request", text: "The request arrives. Attentra detects the task, how hard it is and your routing policy." },
  { title: "Candidates", text: "Models from OpenAI, Anthropic and Google are scored on estimated cost and predicted answer quality." },
  { title: "Filter", text: "Models that can't take this request (context too small, excluded or on hold) drop out, with the reason." },
  { title: "Quality bar", text: "A “good enough” line is drawn across the predicted quality. Models below it fade out." },
  { title: "Pick", text: "The cheapest model above the line is selected: the cheapest model likely to answer well." },
  { title: "Execute", text: "The request goes to the selected provider and the answer comes back. Failures are rerouted or retried." },
  { title: "Result", text: "You get the answer with its actual cost and the saving vs always using Claude Sonnet 5." },
  { title: "Learn", text: "The outcome and your feedback improve the next pick." },
] as const;

const STEP_MS = [1000, 1300, 1000, 1100, 1000, 1500, 1400, 1600];
const EXEC_EXTRA_MS = 1300; // outage / blank answer need longer to show the reroute
const HOLD_MS = 1200;

const baselineName = EXAMPLE_MODELS[EXAMPLE_BASELINE].name;
const qualityToScale = (q: number) => Math.max(0.04, Math.min(1, (q - 0.4) / 0.6));

function caption(s: Scenario, step: number): string {
  const sel = EXAMPLE_MODELS[s.selected].name;
  switch (step) {
    case 1:
      return `Step 1: “${s.request}”. Detected ${s.task.toLowerCase()}, ${s.difficulty.toLowerCase()} difficulty, ${s.policy.toLowerCase()} policy.`;
    case 2:
      return `Step 2: ${s.candidates.length} models from OpenAI, Anthropic and Google get a cost estimate and a predicted quality.`;
    case 3: {
      const blocked = s.candidates.filter((c) => c.blocked);
      return blocked.length
        ? `Step 3: ${blocked.map((c) => `${EXAMPLE_MODELS[c.key].name} (${c.blocked})`).join(", ")} can't take this request.`
        : "Step 3: every model can take this request.";
    }
    case 4:
      return `Step 4: the good-enough line sits at ${Math.round(s.bar * 100)}% predicted quality; models below it fade out.`;
    case 5:
      return `Step 5: ${sel} is selected. ${s.reason}.`;
    case 6:
      return s.outcome
        ? `Step 6: sent to ${sel}. ${s.outcome.failed}. ${s.outcome.note}.`
        : `Step 6: sent to ${sel} (${EXAMPLE_MODELS[s.selected].provider}); the answer comes back.`;
    case 7: {
      const saved = Math.round((1 - finalCost(s) / baselineCost(s)) * 100);
      return `Step 7: actual cost ${usd(finalCost(s))}, ${saved}% less than always using ${baselineName}.`;
    }
    default:
      return "Step 8: the outcome and your feedback improve the next pick.";
  }
}

export default function RoutingEngine() {
  const reduced = useReducedMotion() ?? false;
  const rootRef = useRef<HTMLDivElement>(null);
  const inView = useInView(rootRef, { amount: 0.3 });

  const [scenarioIndex, setScenarioIndex] = useState(0);
  // The server renders the finished decision; animation restarts at step 1 on view.
  const [step, setStep] = useState(8);
  const [phase, setPhase] = useState(1); // step 6: 0 = first attempt, 1 = rerouted/answered
  const [playing, setPlaying] = useState(true);
  const [hovered, setHovered] = useState(false);
  const [started, setStarted] = useState(false);

  const scenario = SCENARIOS[scenarioIndex]!;
  const animate = !reduced;
  const running = animate && started && playing && !hovered && inView;

  // Lazy start: first time the card scrolls into view.
  useEffect(() => {
    if (!animate || started || !inView) return;
    setStarted(true);
    setStep(1);
  }, [animate, started, inView]);

  // Step 6 sub-phase for reroute / retry.
  useEffect(() => {
    if (step !== 6 || !scenario.outcome || !animate) {
      setPhase(1);
      return;
    }
    setPhase(0);
    const t = window.setTimeout(() => setPhase(1), 1100);
    return () => window.clearTimeout(t);
  }, [step, scenario.outcome, animate, scenarioIndex]);

  // Autoplay through steps, then scenarios.
  useEffect(() => {
    if (!running) return;
    const base = STEP_MS[step - 1] ?? 1000;
    const ms = step === 6 && scenario.outcome ? base + EXEC_EXTRA_MS : step === 8 ? base + HOLD_MS : base;
    const t = window.setTimeout(() => {
      if (step < 8) setStep(step + 1);
      else {
        setScenarioIndex((i) => (i + 1) % SCENARIOS.length);
        setStep(1);
      }
    }, ms);
    return () => window.clearTimeout(t);
  }, [running, step, scenario.outcome]);

  const chooseScenario = useCallback(
    (i: number) => {
      setScenarioIndex(i);
      setStep(animate ? 1 : 8);
    },
    [animate],
  );

  const chooseStep = (n: number) => {
    setStep(n);
    setPlaying(false);
  };

  const show = (n: number) => step >= n;
  const savedPct = Math.round((1 - finalCost(scenario) / baselineCost(scenario)) * 100);
  const answeredBy = scenario.outcome?.answeredBy ?? scenario.selected;
  const failedNow = Boolean(scenario.outcome) && (step > 6 || (step === 6 && phase === 1));

  return (
    <div
      ref={rootRef}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocusCapture={() => setHovered(true)}
      onBlurCapture={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setHovered(false);
      }}
      className="relative overflow-hidden rounded-[2rem] border border-[var(--color-border)] bg-white shadow-[var(--shadow-lg)]"
    >
      {/* HEADER */}
      <div className="flex items-center justify-between gap-3 border-b border-[var(--color-border)] px-5 py-4 sm:px-7">
        <div className="flex items-center gap-3">
          <span className="relative flex h-2.5 w-2.5">
            <span className="absolute inline-flex h-full w-full rounded-full bg-[var(--color-success)] opacity-50 motion-safe:animate-ping" />
            <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-[var(--color-success)]" />
          </span>
          <h2 className="text-xs font-semibold tracking-[0.08em] text-[var(--color-foreground-secondary)]">
            HOW ONE REQUEST IS ROUTED
          </h2>
        </div>

        <div className="flex items-center gap-3">
          <span className="hidden text-xs text-[var(--color-foreground-secondary)] sm:inline">ILLUSTRATIVE EXAMPLE</span>
          {animate && (
            <button
              type="button"
              onClick={() => setPlaying((p) => !p)}
              aria-label={playing ? "Pause the routing animation" : "Play the routing animation"}
              className="flex h-8 w-8 items-center justify-center rounded-full border border-[var(--color-border)] text-[var(--color-foreground-secondary)] transition-colors hover:text-[var(--color-foreground)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-accent)]"
            >
              {playing ? <Pause size={14} weight="fill" /> : <Play size={14} weight="fill" />}
            </button>
          )}
        </div>
      </div>

      {/* SCENARIO TABS */}
      <div
        role="group"
        aria-label="Example requests"
        className="flex flex-wrap justify-center gap-2 border-b border-[var(--color-border)] px-5 py-3 sm:px-7"
      >
        {SCENARIOS.map((s, i) => (
          <button
            key={s.id}
            type="button"
            aria-pressed={i === scenarioIndex}
            onClick={() => chooseScenario(i)}
            className={[
              "rounded-full px-3.5 py-1.5 text-[11px] font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-accent)]",
              i === scenarioIndex
                ? "bg-[var(--color-foreground)] text-white"
                : "bg-[var(--color-background)] text-[var(--color-foreground-secondary)] hover:text-[var(--color-foreground)]",
            ].join(" ")}
          >
            {s.tab}
          </button>
        ))}
      </div>

      {/* STEP INDICATOR (real text: every step's description is in the HTML) */}
      <ol
        aria-label="Routing steps"
        className={[
          "border-b border-[var(--color-border)] px-5 py-3 sm:px-7",
          reduced ? "grid gap-2 sm:grid-cols-2" : "flex flex-wrap justify-center gap-1.5",
        ].join(" ")}
      >
        {STEPS.map((s, i) => {
          const n = i + 1;
          const active = n === step && !reduced;
          return (
            <li key={s.title} className={reduced ? "flex gap-2 text-left" : ""}>
              <button
                type="button"
                onClick={() => chooseStep(n)}
                aria-current={active ? "step" : undefined}
                className={[
                  "flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-accent)]",
                  active
                    ? "bg-[var(--color-accent)] text-white"
                    : n < step
                      ? "bg-[var(--color-accent-soft)] text-[var(--color-accent)]"
                      : "bg-[var(--color-background)] text-[var(--color-foreground-secondary)] hover:text-[var(--color-foreground)]",
                ].join(" ")}
              >
                <span aria-hidden="true">{n}</span>
                <span>{s.title}</span>
              </button>
              <span className={reduced ? "text-[11px] leading-5 text-[var(--color-foreground-secondary)]" : "sr-only"}>
                {s.text}
              </span>
            </li>
          );
        })}
      </ol>

      {/* PIPELINE */}
      <div className="relative px-4 py-7 sm:px-8 sm:py-10">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-[0.45]"
          style={{
            backgroundImage:
              "linear-gradient(to right, rgba(17,19,18,0.035) 1px, transparent 1px), linear-gradient(to bottom, rgba(17,19,18,0.035) 1px, transparent 1px)",
            backgroundSize: "48px 48px",
          }}
        />

        <div className="relative grid gap-0 lg:grid-cols-[15rem_minmax(0,1fr)_16rem] lg:items-center">
          {/* 1. REQUEST */}
          <motion.div
            key={`req-${scenario.id}`}
            initial={animate ? { opacity: 0, x: -24 } : false}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: animate ? 0.5 : 0, ease: [0.22, 1, 0.36, 1] }}
            className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-background)] p-4"
          >
            <div className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--color-foreground-secondary)]">
              Incoming request
            </div>
            <p className="mt-3 text-sm font-medium leading-6 text-[var(--color-foreground)]">“{scenario.request}”</p>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {[
                ["Task", scenario.task],
                ["Difficulty", scenario.difficulty],
                ["Policy", scenario.policy],
              ].map(([k, v], i) => (
                <motion.span
                  key={`${scenario.id}-${k}`}
                  initial={animate ? { opacity: 0, y: 6 } : false}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: animate ? 0.35 + i * 0.2 : 0, duration: animate ? 0.3 : 0 }}
                  className="rounded-full bg-white px-2.5 py-1 text-[10px] font-medium text-[var(--color-foreground-secondary)] shadow-[var(--shadow-sm)]"
                >
                  {k}: {v}
                </motion.span>
              ))}
            </div>
          </motion.div>

          {/* Mobile connector */}
          <VerticalConnector active={show(2)} animate={animate} />

          {/* 2–5. DECISION LAYER */}
          <div className="flex items-stretch">
            <FanOut count={scenario.candidates.length} visible={show(2)} animate={animate} id={scenario.id} />

            <div className="min-w-0 flex-1 rounded-[1.5rem] border border-[var(--color-accent)] bg-[var(--color-accent-soft)] p-3 sm:p-4">
              <div className="mb-3 flex items-center justify-between gap-2 px-1">
                <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--color-accent)]">
                  Decision layer
                </span>
                <span className="text-[10px] text-[var(--color-foreground-secondary)]">Est. cost · predicted quality</span>
              </div>

              <div className="relative">
                <ul className="space-y-2">
                  {scenario.candidates.map((c, i) => (
                    <CandidateRow
                      key={`${scenario.id}-${c.key}`}
                      c={c}
                      index={i}
                      scenario={scenario}
                      step={step}
                      animate={animate}
                      failedNow={failedNow}
                      answeredBy={answeredBy}
                    />
                  ))}
                </ul>

                {/* 4. Good-enough line across every quality bar */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 grid grid-cols-[minmax(0,1.6fr)_3.5rem_minmax(0,0.7fr)] sm:grid-cols-[minmax(0,1fr)_3.75rem_minmax(0,1.1fr)] gap-x-2 sm:gap-x-3"
                >
                  <div />
                  <div />
                  <div className="relative">
                    <motion.div
                      initial={false}
                      animate={{ opacity: show(4) ? 1 : 0, scaleY: show(4) ? 1 : 0 }}
                      transition={{ duration: animate ? 0.5 : 0 }}
                      style={{ left: `${qualityToScale(scenario.bar) * 100}%`, transformOrigin: "top" }}
                      className="absolute -bottom-1 -top-1 w-px border-l border-dashed border-[var(--color-foreground)]"
                    />
                  </div>
                </div>
              </div>

              <div className="mt-3 flex min-h-[2.5rem] items-center gap-2 px-1 text-[11px] text-[var(--color-foreground-secondary)]">
                <motion.span
                  initial={false}
                  animate={{ opacity: show(4) ? 1 : 0 }}
                  transition={{ duration: animate ? 0.3 : 0 }}
                  className="shrink-0 rounded-full border border-dashed border-[var(--color-foreground)] px-2 py-0.5 text-[10px]"
                >
                  good enough: {Math.round(scenario.bar * 100)}%
                </motion.span>
                <motion.span
                  initial={false}
                  animate={{ opacity: show(5) ? 1 : 0, y: show(5) ? 0 : 4 }}
                  transition={{ duration: animate ? 0.3 : 0 }}
                >
                  {scenario.reason}
                </motion.span>
              </div>
            </div>
          </div>

          {/* Mobile connector with packet */}
          <VerticalConnector active={show(6)} animate={animate} packet={step === 6} bounce={Boolean(scenario.outcome)} id={`${scenario.id}-${step}`} />

          {/* 6–7. EXECUTE + RESULT */}
          <div className="flex items-center">
            <HorizontalConnector active={show(6)} animate={animate} packet={step === 6} bounce={Boolean(scenario.outcome)} id={`${scenario.id}-${step}`} />

            <motion.div
              initial={false}
              animate={{ opacity: show(7) ? 1 : 0.45 }}
              transition={{ duration: animate ? 0.4 : 0 }}
              className="min-w-0 flex-1 rounded-2xl border border-[var(--color-success)]/30 bg-[var(--color-success-soft)] p-4"
            >
              <div className="text-[9px] font-semibold uppercase tracking-[0.12em] text-[var(--color-success)]">
                {show(7) ? "Answered" : show(6) ? "Waiting for the answer…" : "Response"}
              </div>
              <div className="mt-1 text-sm font-semibold text-[var(--color-foreground)]">
                {show(7) ? EXAMPLE_MODELS[answeredBy].name : "—"}
              </div>
              <div className="text-[11px] text-[var(--color-foreground-secondary)]">{show(7) ? EXAMPLE_MODELS[answeredBy].provider : " "}</div>

              {scenario.outcome && (
                <motion.p
                  initial={false}
                  animate={{ opacity: failedNow ? 1 : 0 }}
                  transition={{ duration: animate ? 0.3 : 0 }}
                  className="mt-2 flex items-start gap-1.5 text-[11px] leading-4 text-[var(--color-foreground-secondary)]"
                >
                  {scenario.outcome.kind === "fallback" ? (
                    <WarningCircle size={13} className="mt-px shrink-0 text-[var(--color-error,#dc2626)]" />
                  ) : (
                    <ArrowsClockwise size={13} className="mt-px shrink-0 text-[var(--color-accent)]" />
                  )}
                  {scenario.outcome.note}
                </motion.p>
              )}

              <dl className="mt-3 grid grid-cols-2 gap-2">
                <div className="rounded-xl bg-white/80 p-2.5">
                  <dt className="text-[9px] uppercase tracking-[0.1em] text-[var(--color-foreground-secondary)]">Actual cost</dt>
                  <dd className="mt-1 text-sm font-semibold text-[var(--color-foreground)]">{show(7) ? usd(finalCost(scenario)) : "—"}</dd>
                </div>
                <div className="rounded-xl bg-white/80 p-2.5">
                  <dt className="text-[9px] uppercase tracking-[0.1em] text-[var(--color-foreground-secondary)]">Saved</dt>
                  <dd className="mt-1 text-sm font-semibold text-[var(--color-success)]">
                    {show(7) ? (
                      <>
                        <CountUp key={scenario.id} value={savedPct} run={animate} />%
                      </>
                    ) : (
                      "—"
                    )}
                  </dd>
                </div>
              </dl>
              <p className="mt-2 text-[10px] text-[var(--color-foreground-secondary)]">Saved vs always using {baselineName}</p>
            </motion.div>
          </div>
        </div>

        {/* 8. LEARN LOOP */}
        <div className="relative mt-4 lg:mt-2">
          <svg aria-hidden="true" viewBox="0 0 1000 40" preserveAspectRatio="none" className="hidden h-10 w-full lg:block">
            <motion.path
              d="M 880 2 V 30 H 500 V 2"
              fill="none"
              stroke="var(--color-accent)"
              strokeWidth={1.5}
              strokeDasharray="5 5"
              vectorEffect="non-scaling-stroke"
              initial={false}
              animate={{ pathLength: show(8) ? 1 : 0, opacity: show(8) ? 1 : 0 }}
              transition={{ duration: animate ? 0.9 : 0, ease: "easeInOut" }}
            />
          </svg>
          <motion.p
            initial={false}
            animate={{ opacity: show(8) ? 1 : 0.35 }}
            transition={{ duration: animate ? 0.4 : 0 }}
            className="flex items-center justify-center gap-1.5 text-[11px] font-medium text-[var(--color-accent)] lg:absolute lg:inset-x-0 lg:bottom-[-0.35rem]"
          >
            <ArrowsClockwise size={13} />
            <span className="rounded-full bg-white px-2">Outcome and feedback improve the next pick</span>
          </motion.p>
        </div>

        {/* Live caption for the current step */}
        <p aria-live="polite" className="relative mt-6 text-center text-xs leading-5 text-[var(--color-foreground-secondary)]">
          {caption(scenario, reduced ? 8 : step)}
        </p>
      </div>

      {/* FOOTER */}
      <div className="flex flex-col gap-3 border-t border-[var(--color-border)] px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-7">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[10px] font-medium uppercase tracking-[0.1em] text-[var(--color-foreground-secondary)]">
            Illustrative example
          </span>
          <span className="text-xs font-semibold text-[var(--color-foreground)]">
            Production ranks live-priced OpenAI, Anthropic &amp; Google models
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-4 text-[10px] text-[var(--color-foreground-secondary)]">
          <span className="flex items-center gap-1.5">
            <Sparkle size={12} />
            Task &amp; difficulty
          </span>
          <span className="flex items-center gap-1.5">
            <Gauge size={12} />
            Predicted quality
          </span>
          <span className="flex items-center gap-1.5">
            <CurrencyDollar size={12} />
            Estimated cost
          </span>
        </div>
      </div>
    </div>
  );
}

function CandidateRow({
  c,
  index,
  scenario,
  step,
  animate,
  failedNow,
  answeredBy,
}: {
  c: Candidate;
  index: number;
  scenario: Scenario;
  step: number;
  animate: boolean;
  failedNow: boolean;
  answeredBy: string;
}) {
  const model = EXAMPLE_MODELS[c.key];
  const visible = step >= 2;
  const blocked = Boolean(c.blocked) && step >= 3;
  const below = !c.blocked && c.quality < scenario.bar && step >= 4;
  const selected = c.key === scenario.selected && step >= 5;
  const failed = selected && failedNow && scenario.outcome?.kind === "fallback";
  const fallbackWinner = failedNow && scenario.outcome?.kind === "fallback" && c.key === answeredBy;
  const retried = selected && failedNow && scenario.outcome?.kind === "retry";
  const dim = blocked || below;

  const status = blocked
    ? c.blocked
    : below
      ? "below the bar"
      : failed
        ? "provider error"
        : fallbackWinner
          ? "fallback"
          : retried
            ? "retried with more room"
            : selected
              ? "selected"
              : null;

  return (
    <motion.li
      initial={false}
      animate={{ opacity: !visible ? 0 : dim ? 0.38 : 1, x: visible ? 0 : 16 }}
      transition={{ duration: animate ? 0.35 : 0, delay: animate && step === 2 ? index * 0.12 : 0 }}
      className={[
        "relative grid h-12 grid-cols-[minmax(0,1.6fr)_3.5rem_minmax(0,0.7fr)] sm:grid-cols-[minmax(0,1fr)_3.75rem_minmax(0,1.1fr)] items-center gap-x-2 rounded-xl border px-2.5 transition-colors duration-300 sm:gap-x-3",
        failed
          ? "border-[var(--color-error,#dc2626)] bg-white"
          : selected || fallbackWinner
            ? "border-[var(--color-accent)] bg-white shadow-[var(--shadow-sm)]"
            : "border-transparent bg-white/70",
      ].join(" ")}
    >
      <div className="min-w-0">
        <div className="truncate text-[12px] font-semibold text-[var(--color-foreground)]">{model.name}</div>
        <div className="truncate text-[10px] text-[var(--color-foreground-secondary)]">
          {model.provider}
          {status && (
            <>
              {" · "}
              <span
                className={
                  failed
                    ? "font-semibold text-[var(--color-error,#dc2626)]"
                    : selected || fallbackWinner || retried
                      ? "font-semibold text-[var(--color-accent)]"
                      : ""
                }
              >
                {status}
              </span>
            </>
          )}
        </div>
      </div>

      <div className="text-right text-[11px] font-semibold tabular-nums text-[var(--color-foreground)]">{usd(c.cost)}</div>

      <div className="relative h-1.5 overflow-hidden rounded-full bg-[var(--color-background)]">
        <motion.div
          initial={false}
          animate={{ scaleX: visible ? qualityToScale(c.quality) : 0 }}
          transition={{ duration: animate ? 0.7 : 0, delay: animate && step === 2 ? 0.2 + index * 0.12 : 0, ease: [0.22, 1, 0.36, 1] }}
          style={{ transformOrigin: "left" }}
          className={[
            "h-full w-full rounded-full",
            selected || fallbackWinner ? "bg-[var(--color-accent)]" : "bg-[var(--color-border-strong)]",
          ].join(" ")}
        />
      </div>
      <span className="sr-only">Predicted quality {Math.round(c.quality * 100)}%</span>

      {(selected || fallbackWinner) && !failed && (
        <motion.span
          initial={animate ? { opacity: 0, scale: 0.8 } : false}
          animate={{ opacity: 1, scale: 1 }}
          className="absolute -top-2 right-2 flex items-center gap-1 rounded-full bg-[var(--color-accent)] px-2 py-0.5 text-[8px] font-semibold uppercase tracking-[0.1em] text-white"
        >
          <CheckCircle size={9} />
          {fallbackWinner ? "Fallback" : "Selected"}
        </motion.span>
      )}

      {failed && (
        <motion.span
          aria-hidden="true"
          initial={animate ? { opacity: 0.6 } : false}
          animate={{ opacity: 0 }}
          transition={{ duration: 0.8 }}
          className="pointer-events-none absolute inset-0 rounded-xl bg-[var(--color-error,#dc2626)]"
        />
      )}
    </motion.li>
  );
}

const ROW_H = 48;
const ROW_GAP = 8;

function FanOut({ count, visible, animate, id }: { count: number; visible: boolean; animate: boolean; id: string }) {
  const listH = count * ROW_H + (count - 1) * ROW_GAP;
  // Rows sit below the decision-layer header (~2.25rem) inside 1rem padding.
  const top = 52;
  const h = listH + top + 56;
  const mid = h / 2;
  return (
    <svg aria-hidden="true" width="40" height={h} viewBox={`0 0 40 ${h}`} className="hidden shrink-0 self-center lg:block">
      {Array.from({ length: count }, (_, i) => {
        const y = top + i * (ROW_H + ROW_GAP) + ROW_H / 2;
        return (
          <motion.path
            key={`${id}-${i}`}
            d={`M 0 ${mid} C 20 ${mid}, 20 ${y}, 40 ${y}`}
            fill="none"
            stroke="var(--color-border-strong)"
            strokeWidth={1}
            initial={false}
            animate={{ pathLength: visible ? 1 : 0, opacity: visible ? 1 : 0 }}
            transition={{ duration: animate ? 0.5 : 0, delay: animate ? i * 0.08 : 0 }}
          />
        );
      })}
    </svg>
  );
}

function HorizontalConnector({
  active,
  animate,
  packet,
  bounce,
  id,
}: {
  active: boolean;
  animate: boolean;
  packet: boolean;
  bounce: boolean;
  id: string;
}) {
  return (
    <div aria-hidden="true" className="relative mx-2 hidden h-px w-12 shrink-0 bg-[var(--color-border)] lg:block">
      {animate && packet && <Packet key={id} axis="x" distance={40} bounce={bounce} />}
      {!packet && active && <span className="absolute right-0 top-1/2 h-1.5 w-1.5 -translate-y-1/2 rounded-full bg-[var(--color-success)]" />}
    </div>
  );
}

function VerticalConnector({
  active,
  animate,
  packet = false,
  bounce = false,
  id = "v",
}: {
  active: boolean;
  animate: boolean;
  packet?: boolean;
  bounce?: boolean;
  id?: string;
}) {
  return (
    <div aria-hidden="true" className="relative mx-auto h-8 w-px bg-[var(--color-border)] lg:hidden">
      {animate && packet && <Packet key={id} axis="y" distance={24} bounce={bounce} />}
      {!packet && active && <span className="absolute bottom-0 left-1/2 h-1.5 w-1.5 -translate-x-1/2 rounded-full bg-[var(--color-accent)]" />}
    </div>
  );
}

/** A small dot that travels to the provider and back; on failure it flashes red and goes again. */
function Packet({ axis, distance, bounce }: { axis: "x" | "y"; distance: number; bounce: boolean }) {
  const path = bounce ? [0, distance, 0, 0, distance, 0] : [0, distance, 0];
  const times = bounce ? [0, 0.22, 0.42, 0.55, 0.78, 1] : [0, 0.5, 1];
  const duration = bounce ? 2.4 : 1.3;
  const pos = axis === "x" ? "left-0 top-1/2 -mt-1" : "top-0 left-1/2 -ml-1";
  return (
    <>
      <motion.span
        className={`absolute ${pos} h-2 w-2 rounded-full bg-[var(--color-accent)]`}
        initial={{ [axis]: 0 }}
        animate={{ [axis]: path }}
        transition={{ duration, times, ease: "easeInOut" }}
      />
      {bounce && (
        <motion.span
          className={`absolute ${pos} h-2 w-2 rounded-full bg-[var(--color-error,#dc2626)]`}
          initial={{ opacity: 0, [axis]: distance }}
          animate={{ opacity: [0, 1, 0], [axis]: [distance, distance * 0.6, 0] }}
          transition={{ duration: 0.8, delay: duration * 0.2, ease: "easeOut" }}
        />
      )}
    </>
  );
}

function CountUp({ value, run }: { value: number; run: boolean }) {
  const [n, setN] = useState(run ? 0 : value);
  useEffect(() => {
    if (!run) {
      setN(value);
      return;
    }
    let raf = 0;
    let start: number | null = null;
    const tick = (t: number) => {
      start ??= t;
      const k = Math.max(0, Math.min(1, (t - start) / 900));
      setN(Math.round(value * (1 - Math.pow(1 - k, 3))));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, run]);
  return <>{n}</>;
}
