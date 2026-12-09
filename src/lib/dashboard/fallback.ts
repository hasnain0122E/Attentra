/**
 * Attentra — Fallback label from execution attempts
 *
 * A request counts as a fallback only when its ExecutionAttempt rows show
 * a later attempt on a different model than the first (the rule the admin
 * and savings reports use). Older requests without attempt rows get no
 * fallback label: routed ≠ executed alone is not proof of a fallback.
 */

export type FallbackAttempt = { attemptNumber: number; modelId: string };

/** Prisma include fragment that loads just enough to apply the rule. */
export const fallbackAttemptsInclude = {
  attempts: {
    orderBy: { attemptNumber: "asc" as const },
    select: { attemptNumber: true, modelId: true },
  },
};

export function fallbackFromAttempts(attempts: readonly FallbackAttempt[] | null | undefined): boolean {
  if (!attempts || attempts.length < 2) return false;
  const ordered = [...attempts].sort((a, b) => a.attemptNumber - b.attemptNumber);
  const first = ordered[0]!.modelId;
  return ordered.some((a) => a.modelId !== first);
}

/** Fallback share among requests that have attempt logs (0 when none do). */
export function fallbackRatePct(requests: ReadonlyArray<{ attempts?: readonly FallbackAttempt[] | null }>): number {
  const logged = requests.filter((r) => (r.attempts?.length ?? 0) > 0);
  if (logged.length === 0) return 0;
  return (logged.filter((r) => fallbackFromAttempts(r.attempts)).length / logged.length) * 100;
}
