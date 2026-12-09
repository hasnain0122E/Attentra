/**
 * Attentra — "Why this model?" explanation (Phase 12)
 *
 * Builds a request-detail explanation from the recorded RoutingDecision,
 * RequestOutcome and ExecutionAttempt rows. Pure: no queries, no guesses.
 * Anything not recorded is left out rather than inferred.
 */

import { complexityToBand, type Band } from "./savings";

export interface WhyCandidate {
  modelId: string;
  name: string;
  provider: string;
  score: number | null;
  projectedCost: number | null;
  /** Predicted chance of a good answer (quality predictor), when recorded. */
  predictedQuality: number | null;
  chosen: boolean;
  served: boolean;
}

export interface WhyAttempt {
  attempt: number;
  model: string;
  success: boolean;
  errorCode: string | null;
  finishReason: string | null;
}

export interface WhyThisModel {
  taskType: string | null;
  band: Band | null;
  /** Router's own sentence for the pick. */
  reason: string | null;
  chosenModel: string | null;
  servedModel: string | null;
  candidates: WhyCandidate[];
  rejected: Array<{ name: string; reason: string }>;
  quality: {
    mode: string;
    bar: number | null;
    pickedModel: string | null;
    reason: string | null;
  } | null;
  shadow: {
    banditPick: string | null;
    difficultyV2Band: Band | null;
  } | null;
  retried: boolean;
  fallbackUsed: boolean;
  attempts: WhyAttempt[];
}

type Json = Record<string, unknown>;

const obj = (v: unknown): Json | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : null);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const band = (v: unknown): Band | null => (v === "easy" || v === "medium" || v === "hard" ? v : null);

export interface WhyInput {
  routingDecision: {
    taskType: string | null;
    complexity: string | null;
    selectedModelId: string | null;
    reason: string | null;
    candidateModels: unknown;
  } | null;
  servedModelId: string | null;
  servedModelName: string | null;
  outcome: { fallbackUsed: boolean } | null;
  attempts: Array<{
    attemptNumber: number;
    modelId: string;
    success: boolean;
    errorCode: string | null;
    finishReason: string | null;
  }>;
  /** Display names for model ids not present in the candidate list. */
  modelNames?: Record<string, string>;
}

export function buildWhyThisModel(input: WhyInput): WhyThisModel | null {
  const rd = input.routingDecision;
  if (!rd) return null;

  const json = obj(rd.candidateModels) ?? {};
  const quality = obj(json.quality);
  const bandit = obj(json.bandit);
  const difficulty = obj(quality?.difficulty);

  const predictions = new Map<string, number>();
  for (const p of arr(quality?.predictions)) {
    const row = obj(p);
    const id = str(row?.modelId);
    const value = num(row?.p);
    if (id && value !== null) predictions.set(id, value);
  }

  const names = new Map<string, string>(Object.entries(input.modelNames ?? {}));
  const candidates: WhyCandidate[] = arr(json.scored)
    .map(obj)
    .filter((c): c is Json => c !== null && typeof c.modelId === "string")
    .map((c) => {
      const modelId = c.modelId as string;
      const name = str(c.displayName) ?? str(c.modelIdentifier) ?? modelId;
      names.set(modelId, name);
      return {
        modelId,
        name,
        provider: str(c.providerName) ?? str(c.providerId) ?? "",
        score: num(c.score),
        projectedCost: num(c.projectedCost),
        predictedQuality: predictions.get(modelId) ?? null,
        chosen: modelId === rd.selectedModelId,
        served: modelId === input.servedModelId,
      };
    })
    .sort((a, b) => Number(b.chosen) - Number(a.chosen) || (b.score ?? -1) - (a.score ?? -1));

  if (input.servedModelId && input.servedModelName) names.set(input.servedModelId, input.servedModelName);
  const nameOf = (id: string | null) => (id ? names.get(id) ?? id : null);

  const rejected = arr(json.rejected)
    .map(obj)
    .filter((r): r is Json => r !== null)
    .map((r) => ({
      name: str(r.displayName) ?? str(r.modelId) ?? "Unknown model",
      reason: [str(r.reason), str(r.details)].filter(Boolean).join(": ") || "Not eligible",
    }));

  const attempts: WhyAttempt[] = [...input.attempts]
    .sort((a, b) => a.attemptNumber - b.attemptNumber)
    .map((a) => ({
      attempt: a.attemptNumber,
      model: nameOf(a.modelId) ?? a.modelId,
      success: a.success,
      errorCode: a.errorCode,
      finishReason: a.finishReason,
    }));

  const fallbackUsed =
    input.outcome?.fallbackUsed ??
    (rd.selectedModelId !== null && input.servedModelId !== null && rd.selectedModelId !== input.servedModelId);

  return {
    taskType: rd.taskType,
    band: band(quality?.band) ?? complexityToBand(rd.complexity),
    reason: rd.reason,
    chosenModel: nameOf(rd.selectedModelId),
    servedModel: nameOf(input.servedModelId),
    candidates,
    rejected,
    quality: quality
      ? {
          mode: str(quality.mode) ?? "unknown",
          bar: num(quality.bar),
          pickedModel: nameOf(str(quality.pickedModelId)),
          reason: str(quality.reason),
        }
      : null,
    shadow:
      bandit || difficulty
        ? {
            banditPick: nameOf(str(bandit?.pickedModelId)),
            difficultyV2Band: band(difficulty?.v2Band),
          }
        : null,
    retried: attempts.length > 1,
    fallbackUsed,
    attempts,
  };
}

// ─────────────────────────────────────────────────────
// QUERY HELPERS
// ─────────────────────────────────────────────────────

/** Extra relations a detail query includes to build the explanation. */
export const whyInclude = {
  outcome: { select: { fallbackUsed: true } },
  attempts: {
    orderBy: { attemptNumber: "asc" as const },
    select: { attemptNumber: true, modelId: true, success: true, errorCode: true, finishReason: true },
  },
};

export function whyFromRequest(request: {
  selectedModelId: string | null;
  selectedModel: { displayName: string } | null;
  routingDecision: {
    taskType: string | null;
    complexity: unknown;
    selectedModelId: string | null;
    reason: string | null;
    candidateModels: unknown;
  } | null;
  outcome: { fallbackUsed: boolean } | null;
  attempts: WhyInput["attempts"];
}): WhyThisModel | null {
  // The explanation is extra: a malformed record must never break the page.
  try {
    const rd = request.routingDecision;
    return buildWhyThisModel({
      routingDecision: rd ? { ...rd, complexity: rd.complexity ? String(rd.complexity) : null } : null,
      servedModelId: request.selectedModelId ?? null,
      servedModelName: request.selectedModel?.displayName ?? null,
      outcome: request.outcome ?? null,
      attempts: Array.isArray(request.attempts) ? request.attempts : [],
    });
  } catch {
    return null;
  }
}
