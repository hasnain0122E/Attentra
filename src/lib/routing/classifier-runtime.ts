/**
 * Attentra — Embedding classifier runtime (self-improving routing, step 3)
 *
 * Optional pre-routing step that predicts task type and difficulty from an
 * embedding of the request. Controlled by ROUTING_CLASSIFIER_MODE:
 *
 *   off     (default) — nothing runs; routing is exactly as before
 *   shadow  — predict and log next to the keyword analyzer; routing unchanged
 *   on      — use the prediction (task when confident, plus difficulty)
 *
 * Every failure path (no API key, no trained model, timeout, provider
 * error, dimension mismatch) returns the request unchanged, so the
 * keyword analyzer remains the fallback.
 */

import { createHash } from "crypto";

import { prisma } from "@/lib/prisma";
import { createOpenAIEmbedder, type Embedder } from "@/lib/providers/embeddings";

import { analyzeRequest } from "./analyzer";
import {
  isTaskClassifierModel,
  predictTask,
  type TaskClassifierModel,
  type TaskPrediction,
} from "./classifier";
import type { RoutingRequest } from "./types";
import { settingRaw } from "@/lib/settings/runtime";

export type ClassifierMode = "off" | "shadow" | "on";

/** Name of the stored classifier artifact. */
export const TASK_CLASSIFIER_ARTIFACT = "task-classifier";

/** Embedding latency budget per request. */
export const DEFAULT_EMBED_TIMEOUT_MS = 100;

/** Minimum task probability for the prediction to override keywords. */
export const DEFAULT_MIN_CONFIDENCE = 0.5;

/** Max characters embedded (≈2k tokens), taken from the end of user text. */
export const MAX_EMBED_CHARS = 8000;

const MODEL_CACHE_TTL_MS = 5 * 60_000;
const EMBEDDING_CACHE_SIZE = 500;

export function classifierMode(raw = settingRaw("ROUTING_CLASSIFIER_MODE")): ClassifierMode {
  const v = (raw ?? "").trim().toLowerCase();
  return v === "on" || v === "shadow" ? v : "off";
}

function minConfidence(): number {
  const v = Number(settingRaw("ROUTING_CLASSIFIER_MIN_CONFIDENCE"));
  return Number.isFinite(v) && v > 0 && v <= 1 ? v : DEFAULT_MIN_CONFIDENCE;
}

/** Text that represents the request for classification. */
export function classificationText(messages: RoutingRequest["messages"]): string {
  const text = messages
    .filter((m) => m.role === "user")
    .map((m) => m.content)
    .join("\n");
  return text.length > MAX_EMBED_CHARS ? text.slice(-MAX_EMBED_CHARS) : text;
}

// ── Caches ─────────────────────────────────────────

let modelCache: { at: number; model: TaskClassifierModel | null } | null = null;
const embeddingCache = new Map<string, number[]>();

function cacheEmbedding(key: string, value: number[]) {
  if (embeddingCache.has(key)) embeddingCache.delete(key);
  embeddingCache.set(key, value);
  if (embeddingCache.size > EMBEDDING_CACHE_SIZE) {
    const oldest = embeddingCache.keys().next().value;
    if (oldest !== undefined) embeddingCache.delete(oldest);
  }
}

/** Load the trained classifier from storage (cached). Never throws. */
export async function loadTaskClassifier(now = Date.now()): Promise<TaskClassifierModel | null> {
  if (modelCache && now - modelCache.at < MODEL_CACHE_TTL_MS) return modelCache.model;
  try {
    const row = await prisma.routingArtifact.findUnique({
      where: { name: TASK_CLASSIFIER_ARTIFACT },
      select: { payload: true },
    });
    const model = row && isTaskClassifierModel(row.payload) ? row.payload : null;
    modelCache = { at: now, model };
    return model;
  } catch {
    modelCache = { at: now, model: null };
    return null;
  }
}

/** Clear caches (tests). */
export function resetClassifierRuntime(): void {
  modelCache = null;
  embeddingCache.clear();
  defaultEmbedder = undefined;
}

let defaultEmbedder: Embedder | null | undefined;
function getDefaultEmbedder(): Embedder | null {
  if (defaultEmbedder === undefined) defaultEmbedder = createOpenAIEmbedder();
  return defaultEmbedder;
}

export interface ClassifierDeps {
  embedder?: Embedder | null;
  loadModel?: () => Promise<TaskClassifierModel | null>;
  timeoutMs?: number;
}

export interface EmbeddingClassification {
  prediction: TaskPrediction;
  latencyMs: number;
  cached: boolean;
}

/** Predict task + difficulty for a request, or null on any failure. */
export async function classifyWithEmbeddings(
  messages: RoutingRequest["messages"],
  deps: ClassifierDeps = {},
): Promise<EmbeddingClassification | null> {
  const started = Date.now();
  try {
    const text = classificationText(messages);
    if (!text.trim()) return null;

    const embedder = deps.embedder !== undefined ? deps.embedder : getDefaultEmbedder();
    if (!embedder) return null;

    const model = await (deps.loadModel ?? loadTaskClassifier)();
    if (!model || model.embeddingModel !== embedder.model) return null;

    const key = createHash("sha256").update(`${embedder.model}\n${text}`).digest("hex");
    let embedding = embeddingCache.get(key);
    const cached = embedding !== undefined;
    if (!embedding) {
      [embedding] = await embedder.embed([text], {
        timeoutMs: deps.timeoutMs ?? DEFAULT_EMBED_TIMEOUT_MS,
      });
      if (!embedding || embedding.length !== model.dims) return null;
      cacheEmbedding(key, embedding);
    } else {
      cacheEmbedding(key, embedding);
    }

    return { prediction: predictTask(model, embedding), latencyMs: Date.now() - started, cached };
  } catch {
    return null;
  }
}

/**
 * Apply the embedding classifier to a routing request according to the
 * configured mode. Returns the request unchanged unless mode is "on" and
 * a prediction is available. Explicit task hints always win.
 */
export async function applyEmbeddingClassifier(
  request: RoutingRequest,
  deps: ClassifierDeps & { mode?: ClassifierMode } = {},
): Promise<RoutingRequest> {
  const mode = deps.mode ?? classifierMode();
  if (mode === "off" || request.taskTypeHint) return request;

  const result = await classifyWithEmbeddings(request.messages, deps);
  if (!result) return request;

  const { prediction } = result;
  const confident = prediction.confidence >= minConfidence();

  if (mode === "shadow") {
    const keyword = analyzeRequest(request.messages, undefined, request.maxTokens);
    console.info(
      "[routing] classifier shadow",
      JSON.stringify({
        requestId: request.metadata?.requestId ?? null,
        keywordTask: keyword.taskType,
        keywordComplexity: keyword.complexity.complexity,
        embeddingTask: prediction.taskType,
        embeddingConfidence: prediction.confidence,
        embeddingDifficulty: prediction.difficulty,
        agree: keyword.taskType === prediction.taskType,
        latencyMs: result.latencyMs,
        cached: result.cached,
      }),
    );
    return request;
  }

  return {
    ...request,
    ...(confident && { taskTypeHint: prediction.taskType }),
    difficultyHint: prediction.difficulty,
  };
}
