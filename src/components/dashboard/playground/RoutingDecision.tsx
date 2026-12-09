import {
  ArrowRight,
  Brain,
  CheckCircle,
  Gauge,
  Target,
} from "@phosphor-icons/react/dist/ssr";

import type { RoutingDisplayData } from "@/types/dashboard";

import { buildConciseRoutingReason } from "@/lib/routing/explanations";
import { formatDisplayCurrency } from "@/lib/currency/display-currency";

interface RoutingDecisionProps {
  routing: RoutingDisplayData;
}

function buildConciseReason(routing: RoutingDisplayData): string {
  return buildConciseRoutingReason({
    modelDisplayName: routing.selectedModelDisplayName,
    complexity: routing.complexity,
    taskType: routing.taskType,
  });
}

const DIFFICULTY_FROM_COMPLEXITY: Record<string, string> = { LOW: "Easy", MEDIUM: "Medium", HIGH: "Hard" };

export default function RoutingDecision({
  routing,
}: RoutingDecisionProps) {
  const selected = routing.candidates.find((c) => c.selected);
  const quality = routing.quality;
  const difficulty = quality
    ? quality.difficulty[0]!.toUpperCase() + quality.difficulty.slice(1)
    : DIFFICULTY_FROM_COMPLEXITY[routing.complexity] ?? routing.complexity;

  return (
    <section className="rounded-[22px] border border-[var(--color-border)] bg-[var(--color-surface)] p-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="font-mono text-[9px] uppercase tracking-[0.13em] text-[var(--color-foreground-muted)]">
            Routing decision
          </div>

          <h2 className="mt-2 text-[16px] font-semibold tracking-[-0.015em] text-[var(--color-foreground)]">
            Attentra selected
          </h2>
        </div>

        <CheckCircle
          size={20}
          weight="duotone"
          className="text-[var(--color-accent)]"
        />
      </div>

      <div className="mt-6 rounded-2xl bg-[var(--color-accent-soft)] p-4">
        <div className="font-mono text-[8px] uppercase tracking-[0.12em] text-[var(--color-accent)]">
          Routed model
        </div>

        <div className="mt-2 text-[15px] font-semibold text-[var(--color-foreground)]">
          {routing.selectedModelDisplayName}
        </div>

        <div className="mt-1 font-mono text-[9px] uppercase tracking-[0.08em] text-[var(--color-foreground-muted)]">
          {routing.selectedProvider}
        </div>
      </div>

      <div className="mt-5 grid grid-cols-2 gap-3">
        <div className="rounded-xl border border-[var(--color-border)] p-3">
          <div className="flex items-center gap-1.5 text-[var(--color-foreground-muted)]">
            <Brain size={13} />

            <span className="font-mono text-[8px] uppercase tracking-[0.1em]">
              Task
            </span>
          </div>

          <div className="mt-2 text-[11px] font-medium text-[var(--color-foreground)]">
            {routing.taskType}
          </div>
        </div>

        <div className="rounded-xl border border-[var(--color-border)] p-3">
          <div className="flex items-center gap-1.5 text-[var(--color-foreground-muted)]">
            <Gauge size={13} />

            <span className="font-mono text-[8px] uppercase tracking-[0.1em]">
              Difficulty
            </span>
          </div>

          <div className="mt-2 text-[11px] font-medium text-[var(--color-foreground)]">
            {difficulty}
          </div>
        </div>
      </div>

      <div className="mt-5">
        <div className="font-mono text-[8px] uppercase tracking-[0.1em] text-[var(--color-foreground-muted)]">
          Why this model
        </div>

        <p className="mt-2 text-[11px] leading-5 text-[var(--color-foreground-secondary)]">
          {buildConciseReason(routing)}
          {quality?.predicted != null &&
            ` Predicted ${Math.round(quality.predicted * 100)}% chance of a good answer (bar ${Math.round(quality.bar * 100)}%): the cheapest model likely to answer well.`}
        </p>
      </div>

      {quality && (
        <div className="mt-4 flex items-center gap-2 rounded-xl border border-[var(--color-border)] p-3">
          <Target size={13} className="text-[var(--color-accent)]" />
          <span className="font-mono text-[8px] uppercase tracking-[0.1em] text-[var(--color-foreground-secondary)]">
            Predicted quality
          </span>
          <span className="ml-auto text-[11px] font-medium text-[var(--color-foreground)]">
            {quality.predicted == null ? "Not enough data" : `${Math.round(quality.predicted * 100)}%`}
            <span className="text-[var(--color-foreground-secondary)]"> · bar {Math.round(quality.bar * 100)}%</span>
          </span>
        </div>
      )}

      {selected && (
        <div className="mt-4 grid grid-cols-2 gap-3">
          <div className="rounded-xl bg-[var(--color-surface-soft)] p-3">
            <div className="font-mono text-[8px] uppercase tracking-[0.1em] text-[var(--color-foreground-muted)]">
              Routing score
            </div>

            <div className="mt-1.5 font-mono text-[12px] font-medium text-[var(--color-foreground)]">
              {selected.score.toFixed(4)}
            </div>
          </div>

          <div className="rounded-xl bg-[var(--color-surface-soft)] p-3">
            <div className="font-mono text-[8px] uppercase tracking-[0.1em] text-[var(--color-foreground-muted)]">
              Projected cost
            </div>

            <div className="mt-1.5 font-mono text-[12px] font-medium text-[var(--color-foreground)]">
              {formatDisplayCurrency(routing.projectedCost)}
            </div>
          </div>
        </div>
      )}

      <div className="mt-5 flex items-center gap-2 border-t border-[var(--color-border)] pt-4 font-mono text-[8px] uppercase tracking-[0.08em] text-[var(--color-foreground-muted)]">
        Analyze
        <ArrowRight size={10} />
        Score
        <ArrowRight size={10} />
        Route
      </div>
    </section>
  );
}