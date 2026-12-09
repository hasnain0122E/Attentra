"use client";

import { AnimatePresence, motion, useInView, useReducedMotion } from "motion/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { ArrowsClockwise, Pause, Play, WarningCircle } from "@/components/icons";
import { ProviderLogo } from "@/components/icons/ProviderLogo";
import CountUp from "@/components/reactbits/CountUp/CountUp";
import DecryptedText from "@/components/reactbits/DecryptedText/DecryptedText";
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
import { useDeviceTier } from "@/lib/ui/device";

/*
 * The routing engine: one request, eight steps, drawn as a signal board.
 * Requests queue on the left, six model rails in the middle (est. cost and
 * predicted quality, with the good-enough line across them), the answer on
 * the right. Fixed illustrative values from src/lib/marketing/examples.ts,
 * not live prices. All text is server-rendered; under reduced motion the
 * finished decision and a numbered list of the steps are shown instead.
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

const STEP_MS = [1800, 1500, 1100, 1300, 1100, 1500, 1800, 2000];
const EXEC_EXTRA_MS = 1500;
/** The loop resumes this long after the last hover, focus or click on a tab or step. */
const RESUME_MS = 8000;

const ROW_H = 56;
const ROW_GAP = 8;
const ROWS = 6;
const MOBILE_ROWS = 4;
const railHeight = (rows: number) => rows * ROW_H + (rows - 1) * ROW_GAP;
const RAIL_H = railHeight(ROWS);
const rowY = (i: number) => i * (ROW_H + ROW_GAP) + ROW_H / 2;

/** Model · est. cost · quality meter, shared by the header, the rails and the good-enough overlay. */
const COLS = "grid-cols-[minmax(0,1.7fr)_3.9rem_minmax(0,0.8fr)] sm:grid-cols-[minmax(0,1fr)_4.75rem_minmax(0,1.15fr)]";

const baselineName = EXAMPLE_MODELS[EXAMPLE_BASELINE].name;
const qPos = (q: number) => Math.max(0.03, Math.min(1, (q - 0.4) / 0.6));
const decimalsFor = (v: number) => (v >= 0.01 ? 3 : v >= 0.001 ? 4 : 5);

/* Board palette, contrast-checked on #0f0d0b. */
const C = {
  accent: "#e8915f",
  green: "#4cc79a",
  red: "#f07a68",
};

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

/** Typewriter for the active request, only while step 1 animates. One rAF loop, no timers. */
function useTyped(text: string, active: boolean) {
  const [n, setN] = useState(text.length);
  useEffect(() => {
    if (!active) {
      setN(text.length);
      return;
    }
    setN(0);
    const start = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const next = Math.min(text.length, Math.floor((now - start) / 9));
      setN((v) => (v === next ? v : next));
      if (next < text.length) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [text, active]);
  return text.slice(0, n);
}

/** Phones show four models: the pick, the answer, the baseline and the most telling others, in original order. */
function trimForPhone(s: Scenario): Scenario {
  if (s.candidates.length <= MOBILE_ROWS) return s;
  const keep = new Set<string>([s.selected, s.outcome?.answeredBy ?? s.selected, EXAMPLE_BASELINE]);
  const rest = s.candidates
    .filter((c) => !keep.has(c.key))
    .sort((x, y) => Number(Boolean(y.blocked)) - Number(Boolean(x.blocked)) || y.quality - x.quality);
  for (const c of rest) {
    if (keep.size >= MOBILE_ROWS) break;
    keep.add(c.key);
  }
  return { ...s, candidates: s.candidates.filter((c) => keep.has(c.key)) };
}

export default function RoutingEngine() {
  const reduced = useReducedMotion() ?? false;
  const { phone, rich } = useDeviceTier();
  const rootRef = useRef<HTMLDivElement>(null);
  const inView = useInView(rootRef, { amount: 0.35 });

  const [scenarioIndex, setScenarioIndex] = useState(0);
  // The server renders the finished decision; the animation starts at step 1 on view.
  const [step, setStep] = useState(8);
  const [phase, setPhase] = useState(1); // step 6: 0 = first attempt, 1 = rerouted / answered
  const [playing, setPlaying] = useState(true);
  const [started, setStarted] = useState(false);
  const [held, setHeld] = useState(false); // user is interacting with a tab or step
  const [tabHidden, setTabHidden] = useState(false);
  const engaged = useRef(false); // pointer over or focus inside a tab/step
  const resumeTimer = useRef<number | undefined>(undefined);

  const baseScenario = SCENARIOS[scenarioIndex]!;
  const scenario = useMemo(() => (phone ? trimForPhone(baseScenario) : baseScenario), [phone, baseScenario]);
  const rows = scenario.candidates.length;
  const animate = !reduced;
  // Phones keep the loop but skip comets, glows, wipes and delays: states just cross-fade.
  const fx = animate && !phone;
  // Loops through every example forever. It holds while the user interacts, the section is
  // off-screen (IntersectionObserver via useInView) or the browser tab is hidden.
  const running = animate && started && playing && inView && !held && !tabHidden;

  useEffect(() => {
    const onVisibility = () => setTabHidden(document.hidden);
    onVisibility();
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  useEffect(() => () => window.clearTimeout(resumeTimer.current), []);

  const scheduleResume = useCallback(() => {
    window.clearTimeout(resumeTimer.current);
    resumeTimer.current = window.setTimeout(() => {
      if (!engaged.current) setHeld(false);
    }, RESUME_MS);
  }, []);
  const interactionProps = {
    onPointerEnter: () => {
      engaged.current = true;
      window.clearTimeout(resumeTimer.current);
      setHeld(true);
    },
    onPointerLeave: () => {
      engaged.current = false;
      scheduleResume();
    },
    onFocus: () => {
      engaged.current = true;
      window.clearTimeout(resumeTimer.current);
      setHeld(true);
    },
    onBlur: (e: React.FocusEvent<HTMLElement>) => {
      if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
      engaged.current = false;
      scheduleResume();
    },
    onClick: () => {
      setHeld(true);
      scheduleResume();
    },
  };

  useEffect(() => {
    if (!animate || started || !inView) return;
    setStarted(true);
    setStep(1);
  }, [animate, started, inView]);

  useEffect(() => {
    if (step !== 6 || !scenario.outcome || !animate) {
      setPhase(1);
      return;
    }
    setPhase(0);
    const t = window.setTimeout(() => setPhase(1), 1300);
    return () => window.clearTimeout(t);
  }, [step, scenario.outcome, animate, scenarioIndex]);

  const stepMs = (n: number) => (STEP_MS[n - 1] ?? 1200) + (n === 6 && scenario.outcome ? EXEC_EXTRA_MS : 0);

  useEffect(() => {
    if (!running) return;
    const t = window.setTimeout(() => {
      if (step < 8) setStep(step + 1);
      else {
        setScenarioIndex((i) => (i + 1) % SCENARIOS.length);
        setStep(1);
      }
    }, stepMs(step));
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
  };

  const live = animate && started;
  const typed = useTyped(scenario.request, live && step === 1 && !phone);
  const show = (n: number) => step >= n;
  const savedPct = Math.round((1 - finalCost(scenario) / baselineCost(scenario)) * 100);
  const answeredKey = scenario.outcome?.answeredBy ?? scenario.selected;
  const answered = EXAMPLE_MODELS[answeredKey];
  const rerouted = Boolean(scenario.outcome) && (step > 6 || (step === 6 && phase === 1));
  const selectedIndex = scenario.candidates.findIndex((c) => c.key === scenario.selected);
  const answeredIndex = scenario.candidates.findIndex((c) => c.key === answeredKey);
  const barLeft = `${qPos(scenario.bar) * 100}%`;

  return (
    <section
      id="engine"
      aria-labelledby="engine-title"
      className="relative isolate overflow-hidden bg-[#0f0d0b] py-24 text-white sm:py-28"
    >
      {/* Instrument grid + glow */}
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10">
        <div
          className="absolute inset-0"
          style={{
            backgroundImage:
              "linear-gradient(rgba(255,255,255,0.045) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.045) 1px, transparent 1px)",
            backgroundSize: "56px 56px",
            maskImage: "radial-gradient(ellipse 70% 60% at 50% 55%, black 30%, transparent 80%)",
            WebkitMaskImage: "radial-gradient(ellipse 70% 60% at 50% 55%, black 30%, transparent 80%)",
          }}
        />
        <div className="absolute left-1/2 top-[58%] h-[34rem] w-[60rem] max-w-[140vw] -translate-x-1/2 -translate-y-1/2 attentra-blob rounded-full bg-[#d97745] opacity-[0.11] attentra-glow blur-[140px]" />
      </div>

      <div className="attentra-container">
        {/* Heading */}
        <div className="grid gap-8 lg:grid-cols-[1.15fr_1fr] lg:items-end">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-[0.22em] text-white/60">
              <span style={{ color: C.accent }}>01</span> / The routing engine
            </p>
            <h2
              id="engine-title"
              className="mt-5 font-display text-[1.75rem] font-semibold leading-[1.02] tracking-[-0.035em] sm:text-5xl lg:text-[3.6rem]"
            >
              Watch one request
              <br />
              find its model.
            </h2>
          </div>
          <div className="lg:pb-2">
            <p className="max-w-md text-base leading-7 text-white/65">
              Pick a request. Attentra scores six models from three providers, drops the ones that can&apos;t take
              it, draws the good-enough line and sends it to the cheapest model above it. When a provider fails or an
              answer comes back empty, it reroutes.
            </p>
            <p className="mt-4 font-mono text-[10px] uppercase tracking-[0.2em] text-white/50">ILLUSTRATIVE EXAMPLE</p>
          </div>
        </div>

        {/* Board */}
        <div
          ref={rootRef}
          className="relative mt-14 rounded-[1.75rem] border border-white/10 bg-white/[0.025] p-3 shadow-[0_40px_120px_rgba(0,0,0,0.45)] sm:p-6"
        >
          <div className="grid gap-5 lg:grid-cols-[17.5rem_minmax(0,1fr)_15.5rem] lg:gap-0">
            {/* ---------- Requests ---------- */}
            <div className="min-w-0 rounded-2xl border border-white/10 bg-[#15120f] p-4 lg:self-center">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-white/55">Incoming requests</span>
                <span className="flex items-center gap-1.5 font-mono text-[10px] text-white/55">
                  <span className="h-1.5 w-1.5 rounded-full" style={{ background: C.green }} />
                  demo
                </span>
              </div>
              <div
                role="group"
                aria-label="Example requests"
                {...interactionProps}
                className="-mx-1 mt-3 flex gap-1.5 overflow-x-auto px-1 pb-1 lg:mx-0 lg:flex-col lg:overflow-visible lg:px-0"
              >
                {SCENARIOS.map((s, i) => {
                  const active = i === scenarioIndex;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => chooseScenario(i)}
                      className={[
                        "group flex min-h-[44px] shrink-0 items-center gap-2.5 rounded-lg px-3 text-left text-[12.5px] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#e8915f] lg:min-h-[38px]",
                        active ? "bg-white/[0.09] text-white" : "text-white/60 hover:bg-white/[0.04] hover:text-white/90",
                      ].join(" ")}
                    >
                      <span className="font-mono text-[10px]" style={{ color: active ? C.accent : undefined }}>
                        {String(i + 1).padStart(2, "0")}
                      </span>
                      <span className="whitespace-nowrap">{s.tab}</span>
                      {active && live && (
                        <span className="ml-auto hidden h-1.5 w-1.5 rounded-full motion-safe:animate-pulse lg:block" style={{ background: C.accent }} />
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="mt-4 border-t border-white/10 pt-4">
                <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-white/50">POST /v1/chat/completions</p>
                <p className="mt-2 min-h-[4.5rem] font-mono text-[12.5px] leading-5 text-white/90">
                  <span className="sr-only">{scenario.request}</span>
                  <span aria-hidden>
                    “{typed}
                    {typed.length < scenario.request.length ? (
                      <span className="ml-px inline-block h-3.5 w-[7px] translate-y-0.5" style={{ background: C.accent }} />
                    ) : (
                      "”"
                    )}
                  </span>
                </p>
                <dl className="mt-3 grid grid-cols-2 gap-2">
                  <Readout label="Task" value={scenario.task} visible={show(1)} wide />
                  <Readout label="Difficulty" value={scenario.difficulty} visible={show(1)} meter={scenario.difficulty} />
                  <Readout label="Policy" value={scenario.policy} visible={show(1)} />
                </dl>
              </div>
            </div>

            {/* ---------- Rails ---------- */}
            <div className="min-w-0 lg:self-center lg:pb-4">
                <div className={`mb-2 grid ${COLS} gap-3 px-3 lg:mx-16 font-mono text-[9.5px] uppercase tracking-[0.16em] text-white/50`}>
                  <span>Model</span>
                  <span className="text-right">Est. cost</span>
                  <span>
                    <span className="sm:hidden">Quality</span>
                    <span className="hidden sm:inline">Predicted quality</span>
                  </span>
                </div>

              <div className="flex items-stretch">
              {!phone && (
                <Gutter
                  side="in"
                  step={step}
                  selectedIndex={selectedIndex}
                  fallbackIndex={rerouted && scenario.outcome?.kind === "fallback" ? answeredIndex : -1}
                  animate={animate}
                  scenarioId={scenario.id}
                />
              )}

              <div className="min-w-0 flex-1">
                <div className="relative" style={{ height: railHeight(rows) }}>
                  {/* Good-enough line across the quality column */}
                  <div className={`pointer-events-none absolute inset-0 z-20 grid ${COLS} gap-3 px-3`}>
                    <span />
                    <span />
                    <span className="relative mr-7">
                      <motion.span
                        className="absolute -bottom-1 -top-1 w-px origin-top"
                        style={{
                          left: barLeft,
                          background: `linear-gradient(to bottom, transparent, ${C.accent} 6%, ${C.accent} 94%, transparent)`,
                          boxShadow: `0 0 14px ${C.accent}`,
                        }}
                        initial={false}
                        animate={{ opacity: show(4) ? 1 : 0, scaleY: show(4) ? 1 : 0 }}
                        transition={{ duration: animate ? 0.7 : 0, ease: [0.22, 1, 0.36, 1] }}
                      />
                      <motion.span
                        className="absolute -bottom-8 -translate-x-1/2 whitespace-nowrap rounded-full border px-2 py-0.5 font-mono text-[9.5px]"
                        style={{ left: barLeft, borderColor: `${C.accent}77`, color: C.accent, background: "#15120f" }}
                        initial={false}
                        animate={{ opacity: show(4) ? 1 : 0 }}
                        transition={{ duration: animate ? 0.4 : 0 }}
                      >
                        good enough {Math.round(scenario.bar * 100)}%
                      </motion.span>
                    </span>
                  </div>

                  {scenario.candidates.map((c, i) => (
                    <Rail
                      key={`${scenario.id}-${c.key}`}
                      index={i}
                      c={c}
                      scenario={scenario}
                      step={step}
                      phase={phase}
                      animate={fx}
                      rows={rows}
                      rerouted={rerouted}
                    />
                  ))}
                </div>
              </div>
              {!phone && (
                <Gutter
                  side="out"
                  step={step}
                  selectedIndex={answeredIndex}
                  fallbackIndex={-1}
                  animate={animate}
                  scenarioId={scenario.id}
                  reachedAt={6}
                  phaseReady={!scenario.outcome || phase === 1}
                />
              )}
              </div>
            </div>

            {/* ---------- Response ---------- */}
            <div className="relative min-w-0 overflow-hidden rounded-2xl border border-white/10 bg-[#15120f] p-4 lg:self-center">
              <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-[0.2em]">
                <span className="text-white/55">Response</span>
                <StatusChip step={step} failing={Boolean(scenario.outcome) && step === 6 && phase === 0} />
              </div>

              <div className="mt-4 min-h-[2.75rem]">
                {show(7) ? (
                  <div className="flex items-center gap-2.5">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/[0.06]">
                      <ProviderLogo provider={answered.provider} size={18} tone="dark" />
                    </span>
                    <div className="min-w-0">
                      <p className="truncate font-mono text-[15px] font-medium">
                        {live && rich ? (
                          <DecryptedText
                            key={`${scenario.id}-name`}
                            text={answered.name}
                            animateOn="view"
                            sequential
                            speed={28}
                            revealDirection="start"
                            encryptedClassName="text-white/35"
                          />
                        ) : (
                          answered.name
                        )}
                      </p>
                      <p className="text-[11px] text-white/55">{answered.provider}</p>
                    </div>
                  </div>
                ) : (
                  <p className="font-mono text-[12px] leading-5 text-white/45">
                    {step === 6 ? "Waiting for the provider…" : "No answer yet"}
                  </p>
                )}
              </div>

              <div className="mt-4 grid grid-cols-2 gap-2">
                <Metric label="Actual cost">
                  {show(7) ? (
                    live && rich ? (
                      <CountUp
                        key={`${scenario.id}-cost`}
                        to={finalCost(scenario)}
                        decimals={decimalsFor(finalCost(scenario))}
                        prefix="$"
                        duration={0.9}
                        trigger="load"
                      />
                    ) : (
                      usd(finalCost(scenario))
                    )
                  ) : (
                    "—"
                  )}
                </Metric>
                <Metric label="Saved" tone="green">
                  {show(7) ? (
                    live && rich ? (
                      <CountUp key={`${scenario.id}-saved`} to={savedPct} suffix="%" duration={1.1} trigger="load" />
                    ) : (
                      `${savedPct}%`
                    )
                  ) : (
                    "—"
                  )}
                </Metric>
              </div>
              <p className="mt-2 text-[11px] leading-4 text-white/50">
                vs always using {baselineName} ({usd(baselineCost(scenario))})
              </p>

              <AnimatePresence initial={false}>
                {show(7) && scenario.outcome && (
                  <motion.p
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0 }}
                    className="mt-3 flex gap-1.5 rounded-lg bg-white/[0.04] p-2 text-[11px] leading-4 text-white/75"
                  >
                    {scenario.outcome.kind === "fallback" ? (
                      <WarningCircle size={14} className="mt-px shrink-0" style={{ color: C.red }} />
                    ) : (
                      <ArrowsClockwise size={14} className="mt-px shrink-0" style={{ color: C.accent }} />
                    )}
                    {scenario.outcome.note}
                  </motion.p>
                )}
              </AnimatePresence>

              <motion.div
                initial={false}
                animate={{ opacity: show(8) ? 1 : 0.3 }}
                className="mt-4 flex items-center gap-2 border-t border-white/10 pt-3 text-[11px] text-white/75"
              >
                <ArrowsClockwise
                  size={14}
                  style={{ color: C.accent }}
                  className={show(8) && live ? "motion-safe:animate-[spin_3s_linear_infinite]" : ""}
                />
                Outcome and feedback improve the next pick
              </motion.div>
            </div>
          </div>

          {/* Learn loop: feedback travels back from the answer to the router */}
          <svg aria-hidden viewBox="0 0 1000 40" preserveAspectRatio="none" className="mt-3 hidden h-8 w-full lg:block">
            <path
              d="M920 2 C 920 34, 880 36, 800 36 L 200 36 C 120 36, 80 34, 80 2"
              fill="none"
              stroke="rgba(255,255,255,0.14)"
              strokeDasharray="4 6"
              vectorEffect="non-scaling-stroke"
            />
            {show(8) && live && !phone && (
              <motion.path
                key={`${scenario.id}-learn`}
                d="M920 2 C 920 34, 880 36, 800 36 L 200 36 C 120 36, 80 34, 80 2"
                fill="none"
                stroke={C.accent}
                strokeWidth={2}
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
                pathLength={1}
                strokeDasharray="0.14 1"
                initial={{ strokeDashoffset: 0.14 }}
                animate={{ strokeDashoffset: -1 }}
                transition={{ duration: 1.6, ease: "easeInOut" }}
                style={{ filter: `drop-shadow(0 0 6px ${C.accent})` }}
              />
            )}
          </svg>

          {/* Timeline */}
          <div className="mt-4 flex items-start gap-3 border-t border-white/10 pt-4 lg:mt-1">
            {animate && (
              <button
                type="button"
                onClick={() => setPlaying((p) => !p)}
                aria-label={playing ? "Pause the routing animation" : "Play the routing animation"}
                className="-mt-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-white/15 text-white/80 transition hover:border-white/40 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#e8915f] active:scale-95"
              >
                {playing ? <Pause size={14} weight="fill" /> : <Play size={14} weight="fill" />}
              </button>
            )}
            <ol
              aria-label="Routing steps"
              {...interactionProps}
              className={reduced ? "grid flex-1 gap-3 sm:grid-cols-2 lg:grid-cols-4" : "grid flex-1 grid-cols-8 gap-1.5"}
            >
              {STEPS.map((s, i) => {
                const n = i + 1;
                const done = step > n;
                const current = step === n && !reduced;
                return (
                  <li key={s.title} className={reduced ? "flex gap-2 text-left" : ""}>
                    {reduced ? (
                      <>
                        <span className="font-mono text-[11px]" style={{ color: C.accent }}>
                          {String(n).padStart(2, "0")}
                        </span>
                        <span className="text-[12px] leading-5 text-white/75">
                          <strong className="font-medium text-white">{s.title}.</strong> {s.text}
                        </span>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => chooseStep(n)}
                        aria-current={current ? "step" : undefined}
                        className="group block min-h-[44px] w-full pt-2 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#e8915f]"
                      >
                        <span className="relative block h-[3px] overflow-hidden rounded-full bg-white/10">
                          <span
                            key={current && running ? `${scenario.id}-${n}-run` : `${n}-${done || current}`}
                            className="absolute inset-0 origin-left rounded-full"
                            style={{
                              background: C.accent,
                              transform: done || (current && !running) ? "scaleX(1)" : current ? undefined : "scaleX(0)",
                              animation: current && running ? `attentra-fill ${stepMs(n)}ms linear forwards` : undefined,
                            }}
                          />
                        </span>
                        <span
                          className={[
                            "mt-2 hidden font-mono text-[10px] sm:block",
                            current ? "text-white" : done ? "text-white/70" : "text-white/50 group-hover:text-white/80",
                          ].join(" ")}
                        >
                          {String(n).padStart(2, "0")} {s.title}
                        </span>
                        <span className="sr-only">
                          {s.title}: {s.text}
                        </span>
                      </button>
                    )}
                  </li>
                );
              })}
            </ol>
          </div>

          <p aria-live="polite" className="mt-3 min-h-[2.5rem] text-[13px] leading-5 text-white/75">
            {caption(scenario, reduced ? 8 : step)}
          </p>
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 text-[12px] text-white/60">
          <p>Production ranks live-priced OpenAI, Anthropic &amp; Google models.</p>
          <span className="flex items-center gap-4">
            <ProviderLogo provider="openai" size={16} tone="dark" label />
            <ProviderLogo provider="anthropic" size={12} tone="dark" label />
            <ProviderLogo provider="google" size={16} tone="dark" label />
          </span>
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */

function Readout({
  label,
  value,
  visible,
  meter,
  wide,
}: {
  label: string;
  value: string;
  visible: boolean;
  meter?: string;
  wide?: boolean;
}) {
  const level = meter === "Hard" ? 3 : meter === "Medium" ? 2 : 1;
  return (
    <motion.div
      initial={false}
      animate={{ opacity: visible ? 1 : 0.2 }}
      className={["min-w-0 rounded-lg bg-white/[0.045] px-2 py-1.5", wide ? "col-span-2" : ""].join(" ")}
    >
      <dt className="font-mono text-[10px] uppercase tracking-[0.12em] text-white/55">{label}</dt>
      <dd className="mt-0.5 truncate text-[11.5px] font-medium text-white/90">{value}</dd>
      {meter && (
        <span aria-hidden className="mt-1 flex gap-0.5">
          {[1, 2, 3].map((n) => (
            <span
              key={n}
              className="h-[3px] flex-1 rounded-full"
              style={{ background: n <= level ? C.accent : "rgba(255,255,255,0.12)" }}
            />
          ))}
        </span>
      )}
    </motion.div>
  );
}

function Metric({ label, tone, children }: { label: string; tone?: "green"; children: React.ReactNode }) {
  return (
    <div className="min-w-0 rounded-lg bg-white/[0.045] px-2.5 py-2">
      <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-white/55">{label}</p>
      <p className="mt-1 truncate font-mono text-[17px] font-medium tabular-nums" style={{ color: tone === "green" ? C.green : "#fff" }}>
        {children}
      </p>
    </div>
  );
}

function StatusChip({ step, failing }: { step: number; failing: boolean }) {
  const [text, color] = failing
    ? ["Provider error", C.red]
    : step >= 7
      ? ["Answered", C.green]
      : step === 6
        ? ["Sending", C.accent]
        : ["Idle", "rgba(255,255,255,0.55)"];
  return (
    <span className="flex items-center gap-1.5" style={{ color }}>
      <span
        className={["h-1.5 w-1.5 rounded-full", step === 6 ? "motion-safe:animate-pulse" : ""].join(" ")}
        style={{ background: color }}
      />
      {text}
    </span>
  );
}

/** Fan-out into the rails (side "in") and merge out of them (side "out"). Desktop only. */
function Gutter({
  side,
  step,
  selectedIndex,
  fallbackIndex,
  animate,
  scenarioId,
  reachedAt = 5,
  phaseReady = true,
}: {
  side: "in" | "out";
  step: number;
  selectedIndex: number;
  fallbackIndex: number;
  animate: boolean;
  scenarioId: string;
  reachedAt?: number;
  phaseReady?: boolean;
}) {
  const W = 64;
  const mid = RAIL_H / 2;
  const path = (i: number) =>
    side === "in"
      ? `M0 ${mid} C ${W * 0.55} ${mid}, ${W * 0.45} ${rowY(i)}, ${W} ${rowY(i)}`
      : `M0 ${rowY(i)} C ${W * 0.55} ${rowY(i)}, ${W * 0.45} ${mid}, ${W} ${mid}`;
  const lit = step >= reachedAt && phaseReady;
  const litColor = (k: number) => (k === 1 || side === "out" ? C.green : C.accent);
  return (
    <svg
      aria-hidden
      width={W}
      height={RAIL_H}
      viewBox={`0 0 ${W} ${RAIL_H}`}
      className="hidden shrink-0 overflow-visible lg:block"
    >
      {Array.from({ length: ROWS }, (_, i) => (
        <path key={i} d={path(i)} fill="none" stroke="rgba(255,255,255,0.13)" strokeWidth={1} />
      ))}
      {side === "in" &&
        step === 2 &&
        animate &&
        Array.from({ length: ROWS }, (_, i) => (
          <motion.path
            key={`${scenarioId}-fan-${i}`}
            d={path(i)}
            fill="none"
            stroke={C.accent}
            strokeWidth={1.8}
            strokeLinecap="round"
            pathLength={1}
            strokeDasharray="0.35 1"
            initial={{ strokeDashoffset: 0.35 }}
            animate={{ strokeDashoffset: -1 }}
            transition={{ duration: 0.85, delay: i * 0.06, ease: "easeOut" }}
            style={{ filter: `drop-shadow(0 0 4px ${C.accent})` }}
          />
        ))}
      {[selectedIndex, fallbackIndex].map((idx, k) =>
        idx >= 0 && lit ? (
          <motion.path
            key={`${scenarioId}-${side}-${idx}-${k}`}
            d={path(idx)}
            fill="none"
            stroke={litColor(k)}
            strokeWidth={2}
            strokeLinecap="round"
            style={{ filter: `drop-shadow(0 0 5px ${litColor(k)})` }}
            initial={animate ? { pathLength: 0 } : false}
            animate={{ pathLength: 1 }}
            transition={{ duration: animate ? 0.5 : 0, ease: "easeOut" }}
          />
        ) : null,
      )}
      <circle
        cx={side === "in" ? 0 : W}
        cy={mid}
        r={4}
        fill={side === "in" ? C.accent : step >= 7 ? C.green : "rgba(255,255,255,0.3)"}
      />
    </svg>
  );
}

function Rail({
  index,
  c,
  scenario,
  step,
  phase,
  animate,
  rows,
  rerouted,
}: {
  index: number;
  c: Candidate;
  scenario: Scenario;
  step: number;
  phase: number;
  animate: boolean;
  rows: number;
  rerouted: boolean;
}) {
  const m = EXAMPLE_MODELS[c.key];
  const selected = c.key === scenario.selected;
  const answeredKey = scenario.outcome?.answeredBy ?? scenario.selected;
  const isAnswer = c.key === answeredKey;
  const blocked = step >= 3 && Boolean(c.blocked);
  const below = step >= 4 && !c.blocked && c.quality < scenario.bar;
  const picked = step >= 5 && selected;
  const failedHere = picked && scenario.outcome?.kind === "fallback" && rerouted;
  const fallbackHere = scenario.outcome?.kind === "fallback" && isAnswer && rerouted;
  const retrying = picked && scenario.outcome?.kind === "retry" && step === 6;
  const answeredHere = step >= 7 && isAnswer;
  const visible = step >= 2;
  const dim = blocked || below || (step >= 5 && !picked && !fallbackHere);
  const pass = c.quality >= scenario.bar && !c.blocked;

  let tag: { text: string; color: string } | null = null;
  if (answeredHere)
    tag = {
      text:
        scenario.outcome?.kind === "fallback"
          ? "fallback · answered"
          : scenario.outcome?.kind === "retry"
            ? "retried · answered"
            : "answered",
      color: C.green,
    };
  else if (failedHere) tag = { text: "provider error", color: C.red };
  else if (fallbackHere) tag = { text: "fallback", color: C.green };
  else if (retrying) tag = { text: phase === 0 ? "empty answer" : "retry · more room", color: phase === 0 ? C.red : C.accent };
  else if (picked) tag = { text: "picked", color: C.accent };
  else if (blocked) tag = { text: c.blocked!, color: "rgba(255,255,255,0.6)" };
  else if (below) tag = { text: "below the bar", color: "rgba(255,255,255,0.6)" };

  const glow = failedHere ? C.red : fallbackHere || answeredHere ? C.green : picked ? C.accent : null;
  const comet =
    animate &&
    step === 6 &&
    ((picked && (!scenario.outcome || phase === 0 || scenario.outcome.kind === "retry")) || (fallbackHere && phase === 1));
  const q = qPos(c.quality);
  const delay = animate && step === 2 ? 0.25 + index * 0.07 : 0;

  return (
    <motion.div
      className="absolute inset-x-0 overflow-visible rounded-xl"
      style={{ top: index * (ROW_H + ROW_GAP), height: ROW_H }}
      initial={false}
      animate={{ opacity: visible ? (dim ? 0.4 : 1) : 0.2 }}
      transition={{ duration: animate ? 0.35 : 0 }}
    >
      <div
        className="absolute inset-0 rounded-xl border transition-[background,border-color,box-shadow] duration-300"
        style={{
          borderColor: glow ? `${glow}88` : "transparent",
          background: glow ? `linear-gradient(90deg, ${glow}26, ${glow}0a 60%, transparent)` : "transparent",
          boxShadow: glow && animate ? `inset 0 0 0 1px ${glow}33, 0 0 28px ${glow}22` : undefined,
        }}
      />
      <div
        aria-hidden
        className="absolute inset-x-3 bottom-[-4px] h-px"
        style={{ background: index < rows - 1 ? "rgba(255,255,255,0.06)" : "transparent" }}
      />

      <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden rounded-xl">
      {comet && (
        <motion.span
          aria-hidden
          key={`${scenario.id}-${c.key}-${phase}`}
          className="absolute inset-y-0 left-0 w-1/3"
          style={{ background: `linear-gradient(90deg, transparent, ${glow ?? C.accent}55 70%, ${glow ?? C.accent})` }}
          initial={{ x: "-100%" }}
          animate={{ x: "300%" }}
          transition={{ duration: 1.05, ease: "easeInOut" }}
        />
      )}
      </div>

      <div className={`relative grid h-full ${COLS} items-center gap-3 px-3`}>
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-white/[0.07]">
            <ProviderLogo provider={m.provider} size={14} tone="dark" />
          </span>
          <div className="min-w-0">
            <p className={["truncate font-mono text-[11.5px] text-white sm:text-[12.5px]", blocked ? "line-through decoration-white/40" : ""].join(" ")}>
              {m.name}
            </p>
            <p className="truncate text-[10.5px] leading-4" style={{ color: tag ? tag.color : "rgba(255,255,255,0.55)" }}>
              {tag ? tag.text : m.provider}
            </p>
          </div>
        </div>

        <span className="text-right font-mono text-[12px] tabular-nums text-white/85">{visible ? usd(c.cost) : "—"}</span>

        <div className="relative h-full">
          <div className="absolute inset-y-0 left-0 right-7">
            <span className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-white/10" />
            <motion.span
              className="absolute left-0 top-1/2 h-[3px] w-full origin-left -translate-y-1/2 rounded-full"
              style={{
                background: blocked
                  ? "repeating-linear-gradient(90deg, rgba(255,255,255,0.4) 0 4px, transparent 4px 8px)"
                  : pass && step >= 4
                    ? C.accent
                    : "rgba(255,255,255,0.55)",
                boxShadow: pass && step >= 4 && !blocked ? `0 0 10px ${C.accent}aa` : undefined,
              }}
              initial={false}
              animate={{ scaleX: visible ? q : 0 }}
              transition={{ duration: animate ? 0.7 : 0, delay, ease: [0.22, 1, 0.36, 1] }}
            />
            <motion.span
              aria-hidden
              className="absolute top-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full"
              style={{ background: pass && step >= 4 && !blocked ? C.accent : "rgba(255,255,255,0.75)" }}
              initial={false}
              animate={{ left: `${(visible ? q : 0) * 100}%`, opacity: visible ? 1 : 0 }}
              transition={{ duration: animate ? 0.7 : 0, delay, ease: [0.22, 1, 0.36, 1] }}
            />
          </div>
          <span className="absolute right-0 top-1/2 -translate-y-1/2 font-mono text-[10.5px] tabular-nums text-white/75">
            {visible ? Math.round(c.quality * 100) : ""}
          </span>
          <span className="sr-only">Predicted quality {Math.round(c.quality * 100)}%</span>
        </div>
      </div>
    </motion.div>
  );
}
