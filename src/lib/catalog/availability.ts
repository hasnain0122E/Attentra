/**
 * Attentra — Model availability hold
 *
 * The pricing pages and model listings can keep showing a model that the
 * provider no longer serves to this account (for example Gemini models
 * that are "no longer available to new users", or OpenAI models behind
 * trusted access). The only reliable signal is the provider rejecting a
 * real request with "model not found".
 *
 * Only "model not found" counts: quota, rate-limit and authentication
 * errors never put a model on hold.
 *
 * When that happens the model is put on hold: deactivated, with the time
 * and reason stored. Pricing and catalog syncs leave a held model inactive
 * until the hold expires, after which the next sync lets it back in for
 * one more try. A model that still fails is held again by its first
 * failed request (which the router's fallback absorbs).
 */

import type { PrismaClient } from "@prisma/client";
import { settingRaw } from "@/lib/settings/runtime";

/** How long a rejected model stays out of routing before it is retried. */
export const UNAVAILABLE_HOLD_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Providers whose rejected models are never put on hold. Google is exempt
 * by default: its key can be deliberately left unpaid so that Gemini
 * failures demonstrate the fallback chain, which needs Gemini models to
 * stay routable. Override with MODEL_HOLD_EXEMPT_PROVIDERS (comma list,
 * empty string to exempt none).
 */
export function holdExemptProviders(): Set<string> {
  const raw = settingRaw("MODEL_HOLD_EXEMPT_PROVIDERS") ?? "google";
  return new Set(raw.split(",").map((p) => p.trim().toLowerCase()).filter(Boolean));
}

interface AttemptLike {
  modelId: string;
  providerId?: string;
  success: boolean;
  error?: { code?: string; message?: string };
}

/**
 * Whether a failed attempt means the provider does not serve this model to
 * this account. Internal routing errors (no adapter registered, adapter
 * does not support the model) use the same code but are not provider
 * rejections, so they never put a model on hold.
 */
export function isProviderModelRejection(attempt: AttemptLike): boolean {
  if (attempt.success || attempt.error?.code !== "MODEL_UNAVAILABLE") return false;
  return /model not found|no longer available/i.test(attempt.error.message ?? "");
}

/** Whether a model is still inside its unavailability hold. */
export function isOnUnavailableHold(
  model: { unavailableAt?: Date | null },
  now: Date = new Date(),
): boolean {
  return (
    model.unavailableAt != null &&
    now.getTime() - model.unavailableAt.getTime() < UNAVAILABLE_HOLD_MS
  );
}

/**
 * Put every model the provider rejected on hold. Never throws: a failure
 * here must not affect the request that was just served.
 */
export async function holdRejectedModels(
  prisma: PrismaClient,
  attempts: AttemptLike[],
): Promise<number> {
  const exempt = holdExemptProviders();
  const rejected = attempts.filter(
    (a) => isProviderModelRejection(a) && !exempt.has((a.providerId ?? "").toLowerCase()),
  );
  if (rejected.length === 0) return 0;

  try {
    let held = 0;
    for (const attempt of rejected) {
      const reason = (attempt.error?.message ?? "model not found").slice(0, 500);
      const res = await prisma.model.updateMany({
        where: { id: attempt.modelId },
        data: { active: false, unavailableAt: new Date(), unavailableReason: reason },
      });
      held += res.count;
      if (res.count > 0) {
        console.warn(`[availability] Model ${attempt.modelId} put on hold: ${reason}`);
      }
    }
    return held;
  } catch (error) {
    console.error(
      "[availability] Failed to hold rejected models:",
      error instanceof Error ? error.message : "unknown",
    );
    return 0;
  }
}
