/**
 * Attentra — Routing Engine
 *
 * Phase 6 / Step 3 — Production Routing Validation + Decision Persistence
 *
 * The main router orchestrates the complete routing pipeline:
 *
 *   Normalized Request
 *     → Request Analyzer (task type, complexity, token estimate)
 *     → Candidate Loading (database or injected)
 *     → Candidate Filtering (capability + context + pricing)
 *     → Model Scoring (policy-weighted with projected cost)
 *     → Best Candidate Selection
 *     → Provider-Diverse Fallback Ordering
 *     → Explanation Generation
 *     → Routing Decision
 *     → Optional Persistence
 *
 * Architecture:
 *   route(request, options)              — Pure routing (candidates injected)
 *   routeWithDatabase(request, options)   — Database-backed routing
 *   routeAndPersist(request, options)     — Database-backed routing + persistence
 *
 * The router MUST be deterministic for identical inputs and identical
 * model/pricing state. This enables reproducible routing audits.
 *
 * The router MUST NOT:
 * - Import provider SDKs (openai, @anthropic-ai/sdk, @google/generative-ai)
 * - Contain hardcoded prices or latency values
 * - Duplicate model/pricing data from the database
 * - Silently fall back to a hardcoded model on failure
 */

import type {
  RoutingRequest,
  RoutingDecision,
  RoutingResult,
  RoutingPolicy,
  RoutingErrorCode,
  ModelCandidate,
  RejectedCandidate,
} from "./types";
import { analyzeRequest } from "./analyzer";
import type { DifficultyMode } from "./difficulty";
import { filterCandidates } from "./candidates";
import { scoreCandidates } from "./scorer";
import {
  applyFallbackCostCeiling,
  describeFallbackCostFilter,
  orderFallbacks,
  resolveFallbackCostCeiling,
} from "./fallback";
import { explainDecision } from "./explanations";
import { resolvePolicy } from "./policies";
import { applyEmbeddingClassifier } from "./classifier-runtime";
import { loadRoutingCandidates } from "./database";
import { persistRoutingDecision } from "./persistence";
import {
  difficultyBand,
  predictQuality,
  qualityBar,
  qualityMode,
  selectByQuality,
  type QualityMode,
  type QualityPrediction,
  type QualityTable,
} from "./quality";
import { loadQualityTable } from "./quality-store";
import { banditMode, hashSeed, runBandit, type BanditMode, type BanditResult } from "./bandit";
import { banditGuardEnabled, loadGuardState, type GuardState } from "./bandit-guard";
import { settingRaw } from "@/lib/settings/runtime";

// ─────────────────────────────────────────────────────
// TYPES
// ─────────────────────────────────────────────────────

/**
 * Options for the pure routing engine.
 */
export interface RouterOptions {
  /** Routing policy name or custom policy object */
  policy?: string | RoutingPolicy;

  /** Pre-loaded model candidates (for pure routing) */
  models: ModelCandidate[];

  /**
   * Optional quality table (step 4). When given, the quality predictor
   * runs in `qualityMode` (default "on"); omitted → unchanged routing.
   */
  quality?: QualityTable;

  /** Predictor mode when `quality` is given (default "on"). */
  qualityMode?: Exclude<QualityMode, "off">;

  /**
   * Bandit mode (step 5). Needs `quality` (the table); default: no bandit.
   */
  banditMode?: Exclude<BanditMode, "off">;

  /** Difficulty scorer v2 mode; default ROUTING_DIFFICULTY_MODE (off). */
  difficultyMode?: DifficultyMode;
}

/** Bandit input for one pipeline run. */
interface BanditOptions {
  mode: Exclude<BanditMode, "off">;
  table: QualityTable;
  /** Drift guard state (mode "on" with the guard enabled). */
  guard?: GuardState;
}

/**
 * Run-only overrides for offline tools (synthetic traffic). Never set by
 * the API: absent → environment configuration, exactly as before.
 */
export interface RoutingOverrides {
  qualityMode?: QualityMode;
  banditMode?: BanditMode;
  /** Difficulty scorer v2 mode (default ROUTING_DIFFICULTY_MODE). */
  difficultyMode?: DifficultyMode;
  /** Keep only these candidates (e.g. models that have eval results). */
  candidateFilter?: (candidate: ModelCandidate) => boolean;
  /** Guard state source; default loadGuardState() over real traffic. */
  loadGuard?: () => Promise<GuardState>;
}

/** Quality predictor input for one pipeline run. */
interface QualityOptions {
  mode: Exclude<QualityMode, "off">;
  table: QualityTable;
}

/**
 * Options for the database-backed routing engine.
 */
export interface DatabaseRouterOptions {
  /** Routing policy name or custom policy object */
  policy?: string | RoutingPolicy;

  /**
   * Explicitly requested model ("<modelIdentifier>" or
   * "<provider>/<modelIdentifier>"). When set, routing is restricted to
   * that single registry model (no cross-model fallback).
   */
  model?: string;

  /** Offline tools only (see RoutingOverrides). */
  overrides?: RoutingOverrides;
}

/**
 * Options for database-backed routing with persistence.
 */
export interface RouteAndPersistOptions {
  /** Routing policy name or custom policy object */
  policy?: string | RoutingPolicy;

  /** Explicitly requested model (see DatabaseRouterOptions.model) */
  model?: string;

  /** Offline tools only (see RoutingOverrides). */
  overrides?: RoutingOverrides;
}

// ─────────────────────────────────────────────────────
// PURE ROUTING PIPELINE
// ─────────────────────────────────────────────────────

/**
 * Core routing pipeline — shared between pure and database-backed routing.
 *
 * Takes pre-loaded candidates and runs the full routing pipeline:
 * analyze → filter → score → select → fallback → explain
 *
 * @param request    The routing request
 * @param models     Pre-loaded model candidates
 * @param policyOpt  Policy name or object (optional)
 * @param explicit   Candidates were explicitly chosen by the client
 *                   (skip heuristic capability filtering)
 * @returns          Routing result with decision or structured error
 */
function executeRoutingPipeline(
  request: RoutingRequest,
  models: ModelCandidate[],
  policyOpt?: string | RoutingPolicy,
  explicit = false,
  quality?: QualityOptions,
  bandit?: BanditOptions,
  difficulty?: DifficultyMode
): RoutingResult {
  // 1. Analyze the request
  const analysis = analyzeRequest(
    request.messages,
    request.taskTypeHint,
    request.maxTokens,
    request.difficultyHint,
    difficulty ? { difficultyMode: difficulty } : undefined
  );

  // 2. Resolve routing policy
  const policy: RoutingPolicy =
    typeof policyOpt === "string"
      ? resolvePolicy(policyOpt)
      : policyOpt ?? resolvePolicy("balanced");

  // 3. Determine if pricing is required (cost weight > 0.3 means cost matters significantly)
  const requirePricing = policy.costWeight > 0.3;

  // 4. Filter candidates with rejection tracking
  const { eligible, rejected } = filterCandidates(models, {
    taskType: analysis.taskType,
    // Context fit uses the caller's full max_tokens when given (the model
    // must hold the whole requested answer); the cost estimate is capped
    // at the expected answer size instead.
    estimatedTotalTokens:
      request.maxTokens && request.maxTokens > 0
        ? analysis.tokenEstimate.inputTokens + request.maxTokens
        : analysis.tokenEstimate.totalTokens,
    requirePricing,
    ignoreCapabilities: explicit,
  });

  // 5. Handle no eligible candidates
  if (eligible.length === 0) {
    const errorCode = classifyRoutingFailure(models, rejected);
    return {
      success: false,
      error: buildFailureMessage(errorCode, analysis.taskType, rejected),
      errorCode,
      rejected,
    };
  }

  // 6. Score eligible candidates (complexity-aware weighting)
  const scored = scoreCandidates(
    eligible,
    policy,
    analysis.taskType,
    analysis.tokenEstimate,
    analysis.complexity.complexity
  );

  // 7. Select best candidate; the quality predictor (step 4) may choose
  //    instead in "on" mode. Explicit model requests never use it.
  const qualityPick =
    quality && !explicit && !quality.table.unavailable
      ? runQualityPredictor(scored, analysis, policy.name, quality)
      : undefined;
  const phase4Selected =
    qualityPick && quality?.mode === "on" ? qualityPick.selected : scored[0];

  // 7b. Optional bandit (step 5). Any failure behaves as "off".
  const banditPick =
    bandit && !explicit && !bandit.table.unavailable
      ? runBanditStep(request, scored, analysis, policy.name, bandit)
      : undefined;
  // A tripped drift guard (step 9) keeps the quality predictor's pick.
  const guardTripped = bandit?.guard?.tripped === true;
  const selected =
    banditPick && bandit?.mode === "on" && !guardTripped ? banditPick.result.pick : phase4Selected;

  // 8. Provider-diverse fallback ordering, then the optional projected-cost
  //    ceiling (ROUTING_MAX_FALLBACK_COST_MULTIPLIER; unset → no change)
  const costCeiling = resolveFallbackCostCeiling();
  const costFilter = applyFallbackCostCeiling(
    selected,
    orderFallbacks(scored, selected),
    costCeiling
  );
  const fallbacks = costFilter.fallbacks;

  // 9. Build routing decision
  const decision: RoutingDecision = {
    taskType: analysis.taskType,
    complexity: analysis.complexity,
    tokenEstimate: analysis.tokenEstimate,
    candidates: scored,
    selected,
    fallbacks,
    rejected,
    reason: "",
    timestamp: new Date(),
  };
  if (qualityPick) decision.quality = qualityPick.info;

  // 10. Generate human-readable explanation
  decision.reason =
    explainDecision(decision) + describeFallbackCostFilter(costFilter, costCeiling);
  if (qualityPick) decision.reason += " " + qualityPick.sentence;
  if (banditPick) {
    decision.bandit = bandit?.guard ? { ...banditPick.info, guard: bandit.guard } : banditPick.info;
    decision.reason += " " + banditPick.sentence;
    if (guardTripped) {
      decision.reason +=
        ` Bandit guard tripped (rolling quality ${bandit!.guard!.rollingMean ?? "n/a"} below the safety floor); ` +
        `using the quality pick until ${bandit!.guard!.resumeAt}.`;
    }
  }

  return {
    success: true,
    decision,
    rejected,
  };
}

// ─────────────────────────────────────────────────────
// PUBLIC ROUTING FUNCTIONS
// ─────────────────────────────────────────────────────

/**
 * Execute the routing pipeline with pre-loaded candidates.
 *
 * Use this for testing or when candidates come from a non-database source.
 *
 * @param request  The routing request
 * @param options  Router options with pre-loaded models
 * @returns        Routing result
 */
export function route(
  request: RoutingRequest,
  options: RouterOptions
): RoutingResult {
  try {
    return executeRoutingPipeline(
      request,
      options.models,
      options.policy,
      false,
      options.quality
        ? { mode: options.qualityMode ?? "on", table: options.quality }
        : undefined,
      options.quality && options.banditMode
        ? { mode: options.banditMode, table: options.quality }
        : undefined,
      options.difficultyMode
    );
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : "Unknown routing error",
      errorCode: "DATABASE_ERROR",
    };
  }
}

/**
 * Execute the routing pipeline with database-backed candidate loading.
 *
 * Loads active models and current pricing from PostgreSQL, then runs
 * the full routing pipeline. This is the production entry point.
 *
 * @param request  The routing request
 * @param options  Database router options (policy only)
 * @returns        Routing result with decision or structured error
 */
export async function routeWithDatabase(
  request: RoutingRequest,
  options?: DatabaseRouterOptions
): Promise<RoutingResult> {
  try {
    // 1. Load candidates from database
    const loadResult = await loadRoutingCandidates();

    if (loadResult.error) {
      return {
        success: false,
        error: `Database error: ${loadResult.error}`,
        errorCode: "DATABASE_ERROR",
      };
    }

    // Operator exclusions (ROUTING_EXCLUDED_MODELS) apply to both automatic
    // and explicit selection; unset → no change.
    const filter = options?.overrides?.candidateFilter;
    const candidates = applyRoutingExclusions(
      filter ? loadResult.candidates.filter(filter) : loadResult.candidates,
      parseRoutingExclusions(settingRaw("ROUTING_EXCLUDED_MODELS"))
    );

    if (candidates.length === 0) {
      return {
        success: false,
        error: "No active models with current pricing available in database",
        errorCode: "NO_ACTIVE_MODELS",
      };
    }

    // 2. Explicit model: restrict routing to that registry model
    if (options?.model) {
      const resolved = resolveExplicitModel(candidates, options.model);

      if (!resolved.candidate) {
        return {
          success: false,
          error: resolved.error,
          errorCode: resolved.errorCode,
        };
      }

      const result = executeRoutingPipeline(
        request,
        [resolved.candidate],
        options.policy,
        true
      );

      if (result.success && result.decision) {
        result.decision.reason =
          `Model explicitly requested by the client: ` +
          `${resolved.candidate.displayName} ` +
          `(${resolved.candidate.providerId}/${resolved.candidate.modelIdentifier}). ` +
          `Automatic selection and cross-model fallback were not applied.`;
      }

      return result;
    }

    // 3. Optional embedding classifier (ROUTING_CLASSIFIER_MODE; off by
    //    default). Falls back to the unchanged request on any failure.
    const classified = await applyEmbeddingClassifier(request);

    // 4. Optional quality predictor (ROUTING_QUALITY_MODE; off by
    //    default). The loader is cached and never throws; a failed load is
    //    flagged and the pipeline then behaves as "off".
    //    The bandit (ROUTING_BANDIT_MODE, step 5) needs the same table, so
    //    it is loaded when either mode is not "off".
    const mode = options?.overrides?.qualityMode ?? qualityMode();
    const bMode = options?.overrides?.banditMode ?? banditMode();
    const table =
      mode !== "off" || bMode !== "off" ? await loadQualityTable() : undefined;
    const quality: QualityOptions | undefined =
      mode === "off" || !table ? undefined : { mode, table };
    // Step 9: drift guard, only when the bandit may override (mode "on").
    // The loader never throws; failure → not tripped.
    const guard =
      bMode === "on" && table && banditGuardEnabled()
        ? await (options?.overrides?.loadGuard ?? loadGuardState)()
        : undefined;
    const bandit: BanditOptions | undefined =
      bMode === "off" || !table ? undefined : { mode: bMode, table, ...(guard ? { guard } : {}) };

    // 5. Run pure routing pipeline
    return executeRoutingPipeline(
      classified,
      candidates,
      options?.policy,
      false,
      quality,
      bandit,
      options?.overrides?.difficultyMode
    );
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : "Unknown routing error",
      errorCode: "DATABASE_ERROR",
    };
  }
}

/**
 * Execute the routing pipeline with database-backed candidate loading
 * and optional persistence.
 *
 * Full flow:
 * 1. Load candidates from PostgreSQL
 * 2. Run the full routing pipeline
 * 3. Persist RoutingDecision when requestId is provided in metadata
 * 4. Return routing result with persistence info
 *
 * Persistence is optional — if no requestId is in metadata, routing
 * proceeds normally without persistence.
 *
 * @param request  The routing request (metadata.requestId enables persistence)
 * @param options  Routing options (policy only)
 * @returns        Routing result with optional persistence info
 */
export async function routeAndPersist(
  request: RoutingRequest,
  options?: RouteAndPersistOptions
): Promise<RoutingResult> {
  // 1. Run database-backed routing
  const result = await routeWithDatabase(request, options);

  if (!result.success || !result.decision) {
    return result;
  }

  // 2. Persist if requestId is provided
  const requestId = request.metadata?.requestId as string | undefined;
  if (requestId) {
    const persistResult = await persistRoutingDecision(requestId, result.decision);
    if (persistResult.success) {
      return {
        ...result,
        persisted: { success: true, decisionId: persistResult.decisionId },
      };
    }
    return {
      ...result,
      persistenceError: persistResult.error,
    };
  }

  return result;
}

// ─────────────────────────────────────────────────────
// INTERNAL HELPERS
// ─────────────────────────────────────────────────────

const usd5 = (n: number) => `$${n.toFixed(5)}`;

/**
 * Seed for the bandit's PRNG. The request id (metadata.requestId) when
 * present, so one request always routes the same way; otherwise the last
 * user message plus the current minute (identical prompts within a minute
 * route identically).
 */
export function banditSeed(request: RoutingRequest, now: number = Date.now()): string {
  const id = request.metadata?.requestId;
  if (typeof id === "string" && id.length > 0) return `req:${id}`;
  const lastUser =
    [...request.messages].reverse().find((m) => m.role === "user")?.content ?? "";
  return `msg:${hashSeed(lastUser)}:${Math.floor(now / 60_000)}`;
}

/**
 * Run the bandit; returns undefined on any error (behave as "off").
 */
function runBanditStep(
  request: RoutingRequest,
  scored: RoutingDecision["candidates"],
  analysis: ReturnType<typeof analyzeRequest>,
  policyName: string,
  bandit: BanditOptions
):
  | { result: BanditResult; sentence: string; info: NonNullable<RoutingDecision["bandit"]> }
  | undefined {
  try {
    const band = difficultyBand(analysis);
    const result = runBandit({
      scored,
      table: bandit.table,
      taskType: analysis.taskType,
      band,
      policyName,
      seed: banditSeed(request),
    });
    const arm = result.arms.find((a) => a.modelId === result.pick.candidate.modelId)!;
    const explored = result.explored ? "yes" : "no";
    const name = result.pick.candidate.displayName;
    const floor = result.floorFallback
      ? " No model cleared the safety floor; used the quality pick."
      : "";
    const sentence =
      bandit.mode === "shadow"
        ? `Bandit shadow: would pick ${name} (mean ${arm.mean.toFixed(2)}, sample ${arm.sample.toFixed(2)}, explored: ${explored}).${floor}`
        : `Bandit: ${name} (mean ${arm.mean.toFixed(2)}, sample ${arm.sample.toFixed(2)}; ` +
          `${result.explored ? "exploration" : "best expected value"}).${floor}`;
    return {
      result,
      sentence,
      info: {
        mode: bandit.mode,
        band,
        costWeight: result.costWeight,
        maxExplore: result.maxExplore,
        pickedModelId: result.pick.candidate.modelId,
        greedyModelId: result.greedy.candidate.modelId,
        explored: result.explored,
        cappedToGreedy: result.cappedToGreedy,
        floorFallback: result.floorFallback,
        arms: result.arms,
      },
    };
  } catch (error) {
    console.warn(
      "[routing] Bandit failed; routing without it.",
      error instanceof Error ? error.message : "unknown"
    );
    return undefined;
  }
}

/**
 * Predict quality for every scored candidate and pick the cheapest one
 * clearing the policy's bar. Returns the pick, the decision field and one
 * explanation sentence.
 */
function runQualityPredictor(
  scored: RoutingDecision["candidates"],
  analysis: ReturnType<typeof analyzeRequest>,
  policyName: string,
  quality: QualityOptions
) {
  const band = difficultyBand(analysis);
  const bar = qualityBar(policyName);
  const predictions = new Map<string, QualityPrediction>();
  for (const s of scored) {
    predictions.set(
      s.candidate.modelId,
      predictQuality(s.candidate, analysis.taskType, band, quality.table)
    );
  }

  const { selected, reason } = selectByQuality(scored, predictions, bar);
  const evidence = [...predictions.values()].some((p) => p.samples > 0);
  const dataNote = evidence
    ? ""
    : " No eval priors or live outcomes yet; predictions use the tier prior only.";

  const top = scored[0];
  const pickedP = predictions.get(selected.candidate.modelId)!.p;
  const sentence =
    quality.mode === "shadow"
      ? `Quality shadow: would pick ${selected.candidate.displayName} ` +
        `(p=${pickedP.toFixed(2)} ${pickedP >= bar ? "≥" : "<"} bar ${bar.toFixed(2)}, ` +
        `${usd5(selected.factors.projectedCost)} vs ${usd5(top.factors.projectedCost)}).` +
        dataNote
      : `Quality (${band}, bar ${bar.toFixed(2)}): ${reason}.` + dataNote;

  return {
    selected,
    sentence,
    info: {
      mode: quality.mode,
      bar,
      band,
      predictions: scored.map((s) => ({
        modelId: s.candidate.modelId,
        ...predictions.get(s.candidate.modelId)!,
      })),
      pickedModelId: selected.candidate.modelId,
      reason,
      ...(analysis.difficulty
        ? {
            difficulty: {
              mode: analysis.difficulty.mode,
              legacyBand: analysis.difficulty.legacyBand,
              v2Score: analysis.difficulty.v2Score,
              v2Band: analysis.difficulty.v2Band,
              version: analysis.difficulty.version,
            },
          }
        : {}),
    } satisfies NonNullable<RoutingDecision["quality"]>,
  };
}

/**
 * Parse ROUTING_EXCLUDED_MODELS: comma-separated "<provider>/<modelIdentifier>"
 * or bare "<modelIdentifier>" entries (whitespace ignored, provider
 * case-insensitive).
 *
 * Intended for models confirmed inaccessible to the configured provider
 * account (e.g. retired for new projects) that provider listings still
 * report — catalog/pricing sync would re-activate a database flag.
 */
export function parseRoutingExclusions(raw: string | undefined): string[] {
  return (raw ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}

/**
 * Remove excluded models from the routable candidate pool.
 */
export function applyRoutingExclusions(
  candidates: ModelCandidate[],
  exclusions: string[]
): ModelCandidate[] {
  if (exclusions.length === 0) return candidates;

  return candidates.filter((c) => {
    const provider = (c.providerName ?? c.providerId).toLowerCase();

    return !exclusions.some((entry) => {
      const slash = entry.indexOf("/");
      if (slash === -1) return entry === c.modelIdentifier;

      return (
        entry.slice(0, slash).toLowerCase() === provider &&
        entry.slice(slash + 1) === c.modelIdentifier
      );
    });
  });
}

/**
 * Resolve an explicitly requested model against routable candidates
 * (active models with current pricing).
 *
 * Accepts "<modelIdentifier>" or "<provider>/<modelIdentifier>".
 * A bare identifier matching models from several providers is ambiguous.
 */
export function resolveExplicitModel(
  candidates: ModelCandidate[],
  requested: string
):
  | { candidate: ModelCandidate }
  | { candidate?: undefined; errorCode: RoutingErrorCode; error: string } {
  const exact = candidates.filter((c) => c.modelIdentifier === requested);

  let matches = exact;

  if (exact.length === 0 && requested.includes("/")) {
    const slash = requested.indexOf("/");
    const provider = requested.slice(0, slash).toLowerCase();
    const identifier = requested.slice(slash + 1);

    matches = candidates.filter(
      (c) =>
        c.modelIdentifier === identifier &&
        (c.providerName ?? c.providerId).toLowerCase() === provider
    );
  }

  if (matches.length === 1) {
    return { candidate: matches[0] };
  }

  if (matches.length > 1) {
    return {
      errorCode: "AMBIGUOUS_MODEL",
      error:
        `Model '${requested}' is offered by several providers; ` +
        `use '<provider>/${requested}'.`,
    };
  }

  return {
    errorCode: "MODEL_NOT_FOUND",
    error:
      `Model '${requested}' is not available for routing. ` +
      `Use 'auto' or an active model identifier from the Attentra registry.`,
  };
}

/**
 * Classify why routing failed based on rejected candidates.
 */
function classifyRoutingFailure(
  allModels: ModelCandidate[],
  rejected: RejectedCandidate[]
): RoutingErrorCode {
  if (allModels.length === 0) return "NO_ACTIVE_MODELS";

  // Count rejection reasons
  const reasonCounts = new Map<string, number>();
  for (const r of rejected) {
    reasonCounts.set(r.reason, (reasonCounts.get(r.reason) ?? 0) + 1);
  }

  // If ALL candidates were rejected for context limits
  if (reasonCounts.get("REJECTED_CONTEXT_LIMIT") === rejected.length && rejected.length > 0) {
    return "ALL_EXCEED_CONTEXT";
  }

  // If ALL candidates were rejected for missing pricing
  if (reasonCounts.get("MISSING_PRICING") === rejected.length && rejected.length > 0) {
    return "NO_PRICING_AVAILABLE";
  }

  // Default: no compatible models (capability mismatch is most common)
  return "NO_COMPATIBLE_MODELS";
}

/**
 * Build a descriptive failure message from the error code.
 */
function buildFailureMessage(
  code: RoutingErrorCode,
  taskType: string,
  rejected: RejectedCandidate[]
): string {
  switch (code) {
    case "NO_ACTIVE_MODELS":
      return "No active models available in the database";
    case "ALL_EXCEED_CONTEXT":
      return `All ${rejected.length} candidate(s) exceed the estimated context window`;
    case "NO_PRICING_AVAILABLE":
      return "No candidates have current pricing data available";
    case "NO_COMPATIBLE_MODELS":
      return `No models support the "${taskType}" task type with sufficient context capacity`;
    case "DATABASE_ERROR":
      return "Failed to load routing candidates from database";
    case "INVALID_POLICY":
      return "Invalid routing policy specified";
    default:
      return `Routing failed: ${code}`;
  }
}
