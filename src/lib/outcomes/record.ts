/**
 * Attentra — Routing Outcome Persistence
 *
 * Self-improving routing, step 1.
 *
 * Writes ExecutionAttempt rows (per-model latency / errors) and the
 * RequestOutcome row (implicit signals + explicit feedback).
 *
 * Every function here runs AFTER provider execution or outside the
 * request path. They never throw: an outage in outcome logging must
 * never fail or retry a request that already consumed provider credits.
 */

import { holdRejectedModels } from "@/lib/catalog/availability";
import type { PrismaClient } from "@prisma/client";

import type { Requester } from "@/lib/auth/resolve-requester";

import { requestOwnerFilter } from "./ownership";
import {
  deriveImplicitSignals,
  type ExecutionLike,
  type OutcomeRating,
} from "./signals";

type ComplexityValue = "LOW" | "MEDIUM" | "HIGH";

/** Attempt fields persisted for statistics. */
export interface RecordableAttempt {
  attemptNumber: number;
  modelId: string;
  providerId: string;
  success: boolean;
  latencyMs: number;
  usage?: { inputTokens: number; outputTokens: number };
  error?: { code?: string; message?: string };
}

export interface RecordableExecution extends ExecutionLike {
  modelId?: string;
  executionAttempts: RecordableAttempt[];
}

export interface RecordOutcomeInput {
  requestId: string;
  taskType?: string;
  complexity?: ComplexityValue;
  result: RecordableExecution;
}

/**
 * Persist attempts and implicit outcome signals for an executed request.
 * Returns true when both writes succeeded.
 */
export async function recordExecutionOutcome(
  prisma: PrismaClient,
  input: RecordOutcomeInput,
): Promise<boolean> {
  const { requestId, result } = input;

  // A provider "model not found" takes the model out of routing for a while.
  await holdRejectedModels(prisma, result.executionAttempts);

  try {
    const finishReason = result.finishReason ?? null;
    const attempts = result.executionAttempts.map((a) => ({
      requestId,
      attemptNumber: a.attemptNumber,
      modelId: a.modelId,
      providerId: a.providerId,
      success: a.success,
      latencyMs: Math.max(0, Math.round(a.latencyMs)),
      errorCode: a.success ? null : a.error?.code ?? "UNKNOWN",
      finishReason: a.success ? finishReason : null,
      inputTokens: a.usage?.inputTokens ?? null,
      outputTokens: a.usage?.outputTokens ?? null,
    }));

    const signals = deriveImplicitSignals(result);
    const executedModelId =
      result.modelId ||
      result.executionAttempts.find((a) => a.success)?.modelId ||
      null;

    const outcome = {
      executedModelId,
      taskType: input.taskType ?? null,
      complexity: input.complexity ?? null,
      ...signals,
    };

    await prisma.$transaction([
      prisma.executionAttempt.createMany({ data: attempts, skipDuplicates: true }),
      prisma.requestOutcome.upsert({
        where: { requestId },
        create: { requestId, ...outcome },
        update: outcome,
      }),
    ]);

    return true;
  } catch (error) {
    console.error(
      "[outcomes] Failed to record execution outcome.",
      "requestId:", requestId,
      "error:", error instanceof Error ? error.message : "unknown",
    );
    return false;
  }
}

export type FeedbackResult =
  | { ok: true }
  | { ok: false; reason: "NOT_FOUND" | "UNAUTHENTICATED" | "DATABASE_ERROR" };

/**
 * Record an explicit rating for a request owned by the requester.
 * A request the requester does not own is reported as NOT_FOUND.
 */
export async function recordFeedback(
  prisma: PrismaClient,
  requester: Requester,
  input: {
    requestId: string;
    rating: OutcomeRating;
    source: "playground" | "api";
    comment?: string;
  },
): Promise<FeedbackResult> {
  const owner = requestOwnerFilter(requester);
  if (!owner) return { ok: false, reason: "UNAUTHENTICATED" };

  try {
    const request = await prisma.request.findFirst({
      where: { id: input.requestId, ...owner },
      select: { id: true, taskType: true, complexity: true, selectedModelId: true },
    });

    if (!request) return { ok: false, reason: "NOT_FOUND" };

    const feedback = {
      rating: input.rating,
      ratingSource: input.source,
      comment: input.comment ?? null,
      ratedAt: new Date(),
    };

    await prisma.requestOutcome.upsert({
      where: { requestId: request.id },
      create: {
        requestId: request.id,
        executedModelId: request.selectedModelId,
        taskType: request.taskType,
        complexity: request.complexity,
        ...feedback,
      },
      update: feedback,
    });

    return { ok: true };
  } catch (error) {
    console.error(
      "[outcomes] Failed to record feedback.",
      "requestId:", input.requestId,
      "error:", error instanceof Error ? error.message : "unknown",
    );
    return { ok: false, reason: "DATABASE_ERROR" };
  }
}

/**
 * Mark an earlier request as regenerated (implicit negative signal).
 * Only requests owned by the same requester are touched; anything else
 * is silently ignored. Never throws.
 */
export async function markRegenerated(
  prisma: PrismaClient,
  requester: Requester,
  previousRequestId: string,
): Promise<boolean> {
  const owner = requestOwnerFilter(requester);
  if (!owner) return false;

  try {
    const request = await prisma.request.findFirst({
      where: { id: previousRequestId, ...owner },
      select: { id: true, taskType: true, complexity: true, selectedModelId: true },
    });

    if (!request) return false;

    await prisma.requestOutcome.upsert({
      where: { requestId: request.id },
      create: {
        requestId: request.id,
        executedModelId: request.selectedModelId,
        taskType: request.taskType,
        complexity: request.complexity,
        regenerated: true,
      },
      update: { regenerated: true },
    });

    return true;
  } catch (error) {
    console.error(
      "[outcomes] Failed to mark request regenerated.",
      "requestId:", previousRequestId,
      "error:", error instanceof Error ? error.message : "unknown",
    );
    return false;
  }
}
