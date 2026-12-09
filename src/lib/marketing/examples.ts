/**
 * Attentra — Illustrative routing examples for the marketing site.
 *
 * One list shared by the hero demo, the product simulation and the
 * developer section so model names and costs can't drift apart.
 * Costs are illustrative per-request figures in the range of the
 * 2026-12-06 benchmark's per-task means (easy ≈ $0.0001–0.0003,
 * hard ≈ $0.002–0.05). They are not live prices.
 */

export type Tier = "Fast" | "Balanced" | "Strong";
export type ProviderName = "OpenAI" | "Anthropic" | "Google";

export type ExampleModel = {
  id: string;
  name: string;
  provider: ProviderName;
  tier: Tier;
  latency: string;
};

export const EXAMPLE_MODELS = {
  gpt5nano: { id: "gpt-5-nano", name: "gpt-5-nano", provider: "OpenAI", tier: "Fast", latency: "~1.5 s" },
  haiku: { id: "claude-haiku-4-5", name: "claude-haiku-4-5", provider: "Anthropic", tier: "Fast", latency: "~1 s" },
  geminiFlash: { id: "gemini-2.5-flash", name: "gemini-2.5-flash", provider: "Google", tier: "Fast", latency: "~1 s" },
  gpt5mini: { id: "gpt-5-mini", name: "gpt-5-mini", provider: "OpenAI", tier: "Balanced", latency: "~3 s" },
  sonnet: { id: "claude-sonnet-5", name: "claude-sonnet-5", provider: "Anthropic", tier: "Balanced", latency: "~4 s" },
  gpt54: { id: "gpt-5.4", name: "gpt-5.4", provider: "OpenAI", tier: "Strong", latency: "~3 s" },
  opus: { id: "claude-opus-5", name: "claude-opus-5", provider: "Anthropic", tier: "Strong", latency: "~10 s" },
} as const satisfies Record<string, ExampleModel>;

export type ExampleModelKey = keyof typeof EXAMPLE_MODELS;

export const TIER_LINEUP: Record<Tier, string> = {
  Fast: "gpt-5-nano · claude-haiku-4-5 · gemini-2.5-flash",
  Balanced: "gpt-5-mini · claude-sonnet-5",
  Strong: "gpt-5.4 · claude-opus-5",
};

/** The baseline the savings examples compare against. */
export const EXAMPLE_BASELINE: ExampleModelKey = "sonnet";

export const usd = (v: number) =>
  v >= 0.01 ? `$${v.toFixed(3)}` : v >= 0.001 ? `$${v.toFixed(4)}` : `$${v.toFixed(5)}`;

/** Three-slot line-up used by the product simulation and developer section. */
export const THREE_TIER_EXAMPLE = [
  { ...EXAMPLE_MODELS.gpt54, cost: 0.02, costBand: "$$$", profile: "Strong reasoning", reason: "Hard reasoning · strong tier" },
  { ...EXAMPLE_MODELS.sonnet, cost: 0.006, costBand: "$$", profile: "Balanced", reason: "Writing task · balanced tier" },
  { ...EXAMPLE_MODELS.gpt5nano, cost: 0.0001, costBand: "$", profile: "Fast · low cost", reason: "Simple task · cheapest model likely to answer well" },
] as const;

/** Also ranked in the product simulation (never the winner while its calls fail in production). */
export const EXTRA_CANDIDATE = { ...EXAMPLE_MODELS.geminiFlash, cost: 0.0002, costBand: "$", profile: "Fast · low cost", reason: "" } as const;

export type Candidate = {
  key: ExampleModelKey;
  cost: number;
  /** Predicted chance of a good answer, 0..1. */
  quality: number;
  /** Why the model can't take this request, if it can't. */
  blocked?: string;
};

export type Scenario = {
  id: string;
  tab: string;
  request: string;
  task: string;
  difficulty: "Easy" | "Medium" | "Hard";
  policy: string;
  /** "Good enough" line for predicted quality, 0..1. */
  bar: number;
  candidates: Candidate[];
  selected: ExampleModelKey;
  reason: string;
  /** Final answering model and cost when it differs (outage or retry). */
  outcome?: { kind: "fallback" | "retry"; failed: string; answeredBy: ExampleModelKey; cost: number; note: string };
};

export const SCENARIOS: Scenario[] = [
  {
    id: "simple",
    tab: "Simple task",
    request: "Classify this support ticket as billing, bug or feature request",
    task: "Classification",
    difficulty: "Easy",
    policy: "Balanced",
    bar: 0.75,
    candidates: [
      { key: "gpt5nano", cost: 0.0001, quality: 0.86 },
      { key: "geminiFlash", cost: 0.0002, quality: 0.84, blocked: "on hold" },
      { key: "haiku", cost: 0.0003, quality: 0.88 },
      { key: "gpt5mini", cost: 0.0004, quality: 0.9 },
      { key: "sonnet", cost: 0.0015, quality: 0.93 },
      { key: "opus", cost: 0.004, quality: 0.94 },
    ],
    selected: "gpt5nano",
    reason: "Cheapest model likely to answer well",
  },
  {
    id: "writing",
    tab: "Writing",
    request: "Draft a careful, empathetic reply to an upset enterprise customer",
    task: "Writing",
    difficulty: "Medium",
    policy: "Balanced",
    bar: 0.75,
    candidates: [
      { key: "gpt5nano", cost: 0.0003, quality: 0.62 },
      { key: "haiku", cost: 0.001, quality: 0.71 },
      { key: "geminiFlash", cost: 0.0008, quality: 0.74, blocked: "on hold" },
      { key: "gpt5mini", cost: 0.0012, quality: 0.83 },
      { key: "sonnet", cost: 0.006, quality: 0.9 },
      { key: "opus", cost: 0.026, quality: 0.93 },
    ],
    selected: "gpt5mini",
    reason: "Cheapest model likely to write this well",
  },
  {
    id: "hard",
    tab: "Hard reasoning",
    request: "Find the race condition in this worker pool and explain the fix",
    task: "Coding",
    difficulty: "Hard",
    policy: "Balanced",
    bar: 0.75,
    candidates: [
      { key: "gpt5nano", cost: 0.0025, quality: 0.55, blocked: "context too small" },
      { key: "gpt5mini", cost: 0.009, quality: 0.74 },
      { key: "geminiFlash", cost: 0.004, quality: 0.66, blocked: "on hold" },
      { key: "sonnet", cost: 0.044, quality: 0.88 },
      { key: "gpt54", cost: 0.024, quality: 0.9 },
      { key: "opus", cost: 0.05, quality: 0.93 },
    ],
    selected: "gpt54",
    reason: "Hard task — only strong models clear the bar; this is the cheaper one",
  },
  {
    id: "outage",
    tab: "Provider outage",
    request: "Summarise this 3-page incident report in five bullet points",
    task: "Summarization",
    difficulty: "Medium",
    policy: "Balanced",
    bar: 0.75,
    candidates: [
      { key: "gpt5nano", cost: 0.0004, quality: 0.7 },
      { key: "geminiFlash", cost: 0.0006, quality: 0.84 },
      { key: "haiku", cost: 0.0009, quality: 0.83 },
      { key: "gpt5mini", cost: 0.0012, quality: 0.87 },
      { key: "sonnet", cost: 0.005, quality: 0.92 },
      { key: "opus", cost: 0.02, quality: 0.94, blocked: "excluded by policy" },
    ],
    selected: "geminiFlash",
    reason: "Cheapest model likely to answer well",
    outcome: {
      kind: "fallback",
      failed: "Google returned an error",
      answeredBy: "haiku",
      cost: 0.0009,
      note: "Fallback: answered by claude-haiku-4-5 on another provider",
    },
  },
  {
    id: "blank",
    tab: "Blank answer",
    request: "List every API endpoint in this spec with its method and auth",
    task: "Extraction",
    difficulty: "Medium",
    policy: "Balanced",
    bar: 0.75,
    candidates: [
      { key: "gpt5nano", cost: 0.0003, quality: 0.8 },
      { key: "haiku", cost: 0.0005, quality: 0.82 },
      { key: "geminiFlash", cost: 0.0004, quality: 0.8, blocked: "on hold" },
      { key: "gpt5mini", cost: 0.0007, quality: 0.86 },
      { key: "sonnet", cost: 0.0026, quality: 0.9 },
      { key: "opus", cost: 0.012, quality: 0.92, blocked: "excluded by policy" },
    ],
    selected: "gpt5nano",
    reason: "Cheapest model likely to answer well",
    outcome: {
      kind: "retry",
      failed: "Empty answer (ran out of room)",
      answeredBy: "gpt5nano",
      cost: 0.0006,
      note: "Retried with more room — answered by gpt-5-nano",
    },
  },
];

/** What the same request would cost on the baseline model. */
export function baselineCost(s: Scenario): number {
  const base = s.candidates.find((c) => c.key === EXAMPLE_BASELINE);
  if (!base) throw new Error(`Scenario ${s.id} must rank the baseline model`);
  return base.cost;
}

export function finalCost(s: Scenario): number {
  return s.outcome ? s.outcome.cost : s.candidates.find((c) => c.key === s.selected)!.cost;
}
