/**
 * Attentra — Editable settings registry (admin console)
 *
 * One entry per setting the console may override. Values are stored as the
 * exact raw string the matching env var would hold, so the existing parse
 * and validation functions in routing / catalog code stay the single source
 * of truth for how a value is interpreted.
 *
 * Secrets are never in this registry and can never be edited.
 */

export type Sensitivity = "normal" | "sensitive" | "dangerous";

interface BaseSetting {
  key: string;
  label: string;
  group: "Routing" | "Quality and learning" | "Fallbacks" | "Catalog";
  description: string;
  /** Effective value when neither console nor env sets it (display only). */
  defaultLabel: string;
  sensitivity: Sensitivity;
  /** Plain-language impact shown in the confirmation dialog. */
  warning?: string;
}

export interface EnumSetting extends BaseSetting {
  type: "enum";
  options: Array<{ value: string; label: string }>;
}

export interface NumberSetting extends BaseSetting {
  type: "number";
  min: number;
  max: number;
  step: number;
  integer?: boolean;
}

export interface ModelSetting extends BaseSetting {
  type: "model";
}

export interface ProviderListSetting extends BaseSetting {
  type: "providers";
}

export interface ModelListSetting extends BaseSetting {
  type: "models";
}

export type SettingDefinition =
  | EnumSetting
  | NumberSetting
  | ModelSetting
  | ProviderListSetting
  | ModelListSetting;

const MODE_OPTIONS = [
  { value: "off", label: "Off" },
  { value: "shadow", label: "Shadow (record only)" },
  { value: "on", label: "On" },
];

export const SETTINGS: SettingDefinition[] = [
  // ── Routing ──────────────────────────────────────
  {
    key: "ROUTING_QUALITY_MODE",
    label: "Quality predictor",
    group: "Routing",
    type: "enum",
    options: MODE_OPTIONS,
    description: "Picks the cheapest model predicted to clear the quality bar. Shadow records its pick without using it.",
    defaultLabel: "off",
    sensitivity: "sensitive",
    warning: "Changes which model answers real traffic. Turning it off returns routing to weighted scores only.",
  },
  {
    key: "ROUTING_QUALITY_BAR",
    label: "Quality bar",
    group: "Routing",
    type: "number",
    min: 0,
    max: 1,
    step: 0.01,
    description: "Chance of a good answer a model needs before it can be picked. Unset uses the per-policy bar (0.65 cost, 0.75 balanced, 0.85 quality).",
    defaultLabel: "per policy",
    sensitivity: "sensitive",
    warning: "A lower bar sends more traffic to cheaper models; a higher bar costs more.",
  },
  {
    key: "ROUTING_DIFFICULTY_MODE",
    label: "Difficulty scorer v2",
    group: "Routing",
    type: "enum",
    options: MODE_OPTIONS,
    description: "Uses the v2 difficulty score to pick the easy / medium / hard band. Shadow records it only.",
    defaultLabel: "off",
    sensitivity: "sensitive",
    warning: "On changes the band, and so the quality bar and models, for real traffic. Live evidence is still filed by the legacy band.",
  },
  {
    key: "ROUTING_CLASSIFIER_MODE",
    label: "Embedding task classifier",
    group: "Routing",
    type: "enum",
    options: MODE_OPTIONS,
    description: "Uses the trained embedding classifier for task type and difficulty. Calls the embedding model for each request when not off.",
    defaultLabel: "off",
    sensitivity: "sensitive",
    warning: "Shadow and on add an embedding call (small cost and latency) per request; on changes task detection for real traffic.",
  },
  {
    key: "ROUTING_CLASSIFIER_MIN_CONFIDENCE",
    label: "Classifier minimum confidence",
    group: "Routing",
    type: "number",
    min: 0.01,
    max: 1,
    step: 0.01,
    description: "Below this confidence the keyword analyzer's task type is kept.",
    defaultLabel: "0.5",
    sensitivity: "normal",
  },
  {
    key: "ROUTING_EXCLUDED_MODELS",
    label: "Excluded models",
    group: "Routing",
    type: "models",
    description: "Models never routed to, automatically or by name. Use for models the provider account can't reach.",
    defaultLabel: "none",
    sensitivity: "sensitive",
    warning: "Excluded models can't serve any request, even when a caller names them.",
  },

  // ── Quality and learning ─────────────────────────
  {
    key: "ROUTING_QUALITY_ARTIFACT",
    label: "Trained quality model",
    group: "Quality and learning",
    type: "enum",
    options: [
      { value: "off", label: "Off" },
      { value: "on", label: "On" },
    ],
    description: "Uses the published quality-model artifact as the predictor's prior instead of tier and eval priors.",
    defaultLabel: "off",
    sensitivity: "sensitive",
    warning: "On changes predicted quality for every request. Check the live version passed its gate first.",
  },
  {
    key: "ROUTING_BANDIT_MODE",
    label: "Bandit",
    group: "Quality and learning",
    type: "enum",
    options: MODE_OPTIONS,
    description: "Learns from outcomes and explores cheaper models. Shadow records its pick without using it.",
    defaultLabel: "off",
    sensitivity: "sensitive",
    warning: "Turning the bandit ON lets it override the quality predictor on real traffic.",
  },
  {
    key: "ROUTING_BANDIT_MAX_EXPLORE",
    label: "Bandit exploration cap",
    group: "Quality and learning",
    type: "number",
    min: 0,
    max: 1,
    step: 0.01,
    description: "Largest share of requests the bandit may spend exploring.",
    defaultLabel: "0.15",
    sensitivity: "sensitive",
    warning: "More exploration means more requests go to models with little evidence.",
  },
  {
    key: "ROUTING_BANDIT_COST_WEIGHT",
    label: "Bandit cost weight",
    group: "Quality and learning",
    type: "number",
    min: 0,
    max: 2,
    step: 0.05,
    description: "How strongly the bandit prefers cheaper models. Unset uses the per-policy weight.",
    defaultLabel: "per policy",
    sensitivity: "normal",
  },
  {
    key: "ROUTING_BANDIT_GUARD",
    label: "Bandit drift guard",
    group: "Quality and learning",
    type: "enum",
    options: [
      { value: "on", label: "On" },
      { value: "off", label: "Off" },
    ],
    description: "Stops the bandit overriding when its recent outcomes fall below the floor.",
    defaultLabel: "on",
    sensitivity: "sensitive",
    warning: "With the guard off, a bandit that drifts keeps overriding until someone notices.",
  },
  {
    key: "ROUTING_LIVE_SYNTHETIC",
    label: "Synthetic traffic in live evidence",
    group: "Quality and learning",
    type: "enum",
    options: [
      { value: "include", label: "Include" },
      { value: "exclude", label: "Exclude" },
      { value: "only", label: "Only" },
    ],
    description: "Whether test traffic counts as evidence for the predictor and bandit.",
    defaultLabel: "include",
    sensitivity: "normal",
  },
  {
    key: "ROUTING_LIVE_BAND_MIN_SAMPLES",
    label: "Live evidence minimum samples",
    group: "Quality and learning",
    type: "number",
    min: 1,
    max: 1000,
    step: 1,
    integer: true,
    description: "Outcomes a model needs in a band before live evidence is used for it.",
    defaultLabel: "10",
    sensitivity: "normal",
  },
  {
    key: "ROUTING_LIVE_WEIGHT",
    label: "Live evidence weight",
    group: "Quality and learning",
    type: "number",
    min: 0.1,
    max: 10,
    step: 0.1,
    description: "How much each live outcome counts against the priors.",
    defaultLabel: "1",
    sensitivity: "normal",
  },

  // ── Fallbacks ────────────────────────────────────
  {
    key: "ROUTING_MAX_FALLBACK_COST_MULTIPLIER",
    label: "Fallback cost ceiling",
    group: "Fallbacks",
    type: "number",
    min: 1,
    max: 100,
    step: 0.5,
    description: "Fallback models may cost at most this many times the primary pick. Unset means no ceiling.",
    defaultLabel: "no ceiling",
    sensitivity: "sensitive",
    warning: "A tight ceiling can leave requests with no fallback when the primary fails.",
  },
  {
    key: "ROUTING_FALLBACK_COST_MODE",
    label: "Fallback ceiling mode",
    group: "Fallbacks",
    type: "enum",
    options: [
      { value: "soft", label: "Soft (expensive fallbacks go last)" },
      { value: "strict", label: "Strict (expensive fallbacks removed)" },
    ],
    description: "What happens to fallbacks above the ceiling.",
    defaultLabel: "soft",
    sensitivity: "sensitive",
    warning: "Strict removes fallbacks above the ceiling, so more requests can fail outright.",
  },

  // ── Catalog ──────────────────────────────────────
  {
    key: "MODEL_HOLD_EXEMPT_PROVIDERS",
    label: "Providers exempt from model holds",
    group: "Catalog",
    type: "providers",
    description: "Models from these providers stay routable even after a not-found error. Empty exempts none.",
    defaultLabel: "google",
    sensitivity: "sensitive",
    warning: "Removing a provider lets one not-found error take its models out of routing until the hold expires.",
  },
  {
    key: "CONSUMER_BASELINE_MODEL",
    label: "Consumer baseline model",
    group: "Catalog",
    type: "model",
    description: "Model personal-request savings are compared against. Affects new requests only; recorded savings never change.",
    defaultLabel: "not set",
    sensitivity: "sensitive",
    warning: "Changes the savings figure for every new personal request.",
  },
];

/** Shown in the console, never editable. */
export const READ_ONLY_SETTINGS = ["ROUTING_EMBEDDING_MODEL"] as const;

/** Secrets: the console shows only whether each is set. */
export const SECRET_ENV_NAMES = [
  "DATABASE_URL",
  "DIRECT_URL",
  "AUTH_SECRET",
  "GOOGLE_CLIENT_ID",
  "GOOGLE_CLIENT_SECRET",
  "OPENAI_API_KEY",
  "ANTHROPIC_API_KEY",
  "GOOGLE_AI_API_KEY",
  "CRON_SECRET",
  "ADMIN_TOTP_KEY",
] as const;

export const SETTING_KEYS = SETTINGS.map((s) => s.key);

export function getSettingDefinition(key: string): SettingDefinition | undefined {
  return SETTINGS.find((s) => s.key === key);
}

export function isEditableSetting(key: string): boolean {
  return SETTINGS.some((s) => s.key === key);
}
