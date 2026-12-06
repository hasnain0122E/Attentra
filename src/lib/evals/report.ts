/**
 * Attentra — Eval report rendering (pure, Markdown).
 */

import type { PolicyOutcome, QualityCell } from "./aggregate";
import type { FailureSummaryRow } from "./truncation";

const usd = (n: number | null) => (n === null ? "n/a" : `$${n.toFixed(6)}`);
const pct = (n: number) => `${(n * 100).toFixed(1)}%`;

export function renderEvalReport(input: {
  runId: string;
  itemCount: number;
  models: string[];
  judges: string[];
  policies: PolicyOutcome[];
  baselineName: string;
  matrix: QualityCell[];
  /** Run cost split; omitted → no cost lines (older callers). */
  costs?: { answerCostUsd: number; judgeCostUsd: number };
  /** Failures per model (summarizeFailures); omitted → no section. */
  failures?: FailureSummaryRow[];
}): string {
  const { policies, baselineName } = input;
  const baseline = policies.find((p) => p.name === baselineName);
  const withFallback = policies.some((p) => p.fallbackRate !== undefined);

  const lines: string[] = [
    `# Routing eval ${input.runId}`,
    "",
    `Items: ${input.itemCount} · Models: ${input.models.join(", ")} · Judges: ${input.judges.join(", ") || "none"}`,
    "",
  ];
  if (input.costs) {
    lines.push(
      `Answer cost: ${usd(input.costs.answerCostUsd)} · Judge cost: ${usd(input.costs.judgeCostUsd)}`,
      "",
    );
  }
  lines.push(
    "## Policies",
    "",
    withFallback
      ? "| Policy | Items | Pass rate (≥4) | Mean score | Total cost | Cost per good answer | Cost vs baseline | Fallback rate |"
      : "| Policy | Items | Pass rate (≥4) | Mean score | Total cost | Cost per good answer | Cost vs baseline |",
    withFallback ? "|---|---|---|---|---|---|---|---|" : "|---|---|---|---|---|---|---|",
  );

  for (const p of policies) {
    const vs =
      baseline && baseline.totalCostUsd > 0
        ? `${(((p.totalCostUsd - baseline.totalCostUsd) / baseline.totalCostUsd) * 100).toFixed(1)}%`
        : "n/a";
    lines.push(
      `| ${p.name} | ${p.items} | ${pct(p.passRate)} | ${p.meanScore.toFixed(2)} | ${usd(p.totalCostUsd)} | ${usd(p.costPerGoodAnswer)} | ${vs} |` +
        (withFallback ? ` ${p.fallbackRate === undefined ? "n/a" : pct(p.fallbackRate)} |` : ""),
    );
  }

  lines.push(
    "",
    "## Quality by task, difficulty and model",
    "",
    "| Task | Difficulty | Model | n | Mean score | Pass rate | Mean cost | Mean latency |",
    "|---|---|---|---|---|---|---|---|",
  );
  for (const c of input.matrix) {
    lines.push(
      `| ${c.task} | ${c.difficulty} | ${c.modelIdentifier} | ${c.samples} | ${c.meanScore.toFixed(2)} | ${pct(c.passRate)} | ${usd(c.meanCostUsd)} | ${c.latencySamples === 0 ? "—" : `${c.meanLatencyMs} ms`} |`,
    );
  }

  if (input.failures) {
    const totalFailed = input.failures.reduce((a, f) => a + f.failed, 0);
    const totalRetried = input.failures.reduce((a, f) => a + f.retried, 0);
    lines.push(
      "",
      "## Failures",
      "",
      `Failed answers count as score 1. ${totalFailed} failed · ${totalRetried} needed the larger token budget (retried once).`,
      "",
      "| Model | Answers | Failed | By error code | Retried with larger budget |",
      "|---|---|---|---|---|",
    );
    for (const f of input.failures) {
      const codes = Object.entries(f.byCode)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([code, n]) => `${code} ${n}`)
        .join(", ");
      lines.push(`| ${f.modelIdentifier} | ${f.answers} | ${f.failed} | ${codes || "—"} | ${f.retried} |`);
    }
  }

  return lines.join("\n") + "\n";
}
