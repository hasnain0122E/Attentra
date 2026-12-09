/**
 * Attentra — How risky a proposed setting change is.
 *
 * Starts from the registry's level and escalates to "dangerous" (typed
 * confirmation plus a fresh code) for changes that can hurt real traffic:
 * quality predictor turned off, quality bar below 0.5, every model of a
 * provider excluded, or the trained artifact turned on while its gate failed.
 */

import { getSettingDefinition, type Sensitivity } from "./registry";

export interface DangerContext {
  /** Current effective raw value. */
  current?: string;
  /** Active model identifiers per provider name (lower case). */
  providerModels?: Record<string, string[]>;
  /** Gate result of the live quality-model artifact (null = unknown / none). */
  artifactGatePassed?: boolean | null;
}

export interface ChangeRisk {
  level: Sensitivity;
  warnings: string[];
}

function excludedProviders(value: string, providerModels: Record<string, string[]>): string[] {
  const entries = value.split(",").map((e) => e.trim()).filter(Boolean);
  return Object.entries(providerModels)
    .filter(([provider, models]) => {
      if (models.length === 0) return false;
      return models.every((model) =>
        entries.some((entry) => {
          const slash = entry.indexOf("/");
          if (slash === -1) return entry === model;
          return entry.slice(0, slash).toLowerCase() === provider && entry.slice(slash + 1) === model;
        }),
      );
    })
    .map(([provider]) => provider);
}

export function assessChange(key: string, value: string | null, ctx: DangerContext = {}): ChangeRisk {
  const def = getSettingDefinition(key);
  if (!def) return { level: "dangerous", warnings: ["Unknown setting."] };
  const warnings = def.warning ? [def.warning] : [];
  let level: Sensitivity = def.sensitivity;
  const escalate = (warning: string) => {
    level = "dangerous";
    warnings.push(warning);
  };

  // A reset returns to env/default: as risky as the setting itself.
  if (value === null) return { level, warnings };

  if (key === "ROUTING_QUALITY_MODE" && value === "off" && (ctx.current ?? "off") !== "off") {
    escalate("Turning the quality predictor off sends real traffic back to weighted scores, with no quality bar.");
  }
  if (key === "ROUTING_QUALITY_BAR" && Number(value) < 0.5) {
    escalate("A bar below 0.5 lets models that are more likely wrong than right answer real requests.");
  }
  if (key === "ROUTING_EXCLUDED_MODELS" && ctx.providerModels) {
    const all = excludedProviders(value, ctx.providerModels);
    if (all.length) escalate(`This excludes every active model of: ${all.join(", ")}. Those providers stop serving requests and fallbacks.`);
  }
  if (key === "ROUTING_QUALITY_ARTIFACT" && value === "on" && ctx.artifactGatePassed === false) {
    escalate("The live quality-model version failed its gate. Turning it on uses a model that did not beat the baseline.");
  }
  if (key === "ROUTING_QUALITY_ARTIFACT" && value === "on" && ctx.artifactGatePassed === null) {
    warnings.push("No published quality-model artifact was found; routing keeps using priors until one is published.");
  }
  return { level, warnings };
}
