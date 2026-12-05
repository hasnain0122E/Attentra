/**
 * Attentra — Eval report rendering (pure, Markdown).
 */

import type { PolicyOutcome, QualityCell } from "./aggregate";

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
}): string {
  const { policies, baselineName } = input;
  const baseline = policies.find((p) => p.name === baselineName);

  const lines: string[] = [
    `# Routing eval ${input.runId}`,
    "",
    `Items: ${input.itemCount} · Models: ${input.models.join(", ")} · Judges: ${input.judges.join(", ") || "none"}`,
    "",
    "## Policies",
    "",
    "| Policy | Items | Pass rate (≥4) | Mean score | Total cost | Cost per good answer | Cost vs baseline |",
    "|---|---|---|---|---|---|---|",
  ];

  for (const p of policies) {
    const vs =
      baseline && baseline.totalCostUsd > 0
        ? `${(((p.totalCostUsd - baseline.totalCostUsd) / baseline.totalCostUsd) * 100).toFixed(1)}%`
        : "n/a";
    lines.push(
      `| ${p.name} | ${p.items} | ${pct(p.passRate)} | ${p.meanScore.toFixed(2)} | ${usd(p.totalCostUsd)} | ${usd(p.costPerGoodAnswer)} | ${vs} |`,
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
      `| ${c.task} | ${c.difficulty} | ${c.modelIdentifier} | ${c.samples} | ${c.meanScore.toFixed(2)} | ${pct(c.passRate)} | ${usd(c.meanCostUsd)} | ${c.meanLatencyMs} ms |`,
    );
  }

  return lines.join("\n") + "\n";
}
