/**
 * Attentra — In-memory fixed-window limiter for admin endpoints.
 * Per instance; good enough to slow brute force and button mashing.
 */

const buckets = new Map<string, { count: number; resetAt: number }>();

export function takeToken(key: string, limit: number, windowMs: number, now = Date.now()): boolean {
  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    if (buckets.size > 5000) {
      for (const [k, b] of buckets) if (b.resetAt <= now) buckets.delete(k);
    }
    return true;
  }
  if (bucket.count >= limit) return false;
  bucket.count += 1;
  return true;
}

export function resetAdminRateLimits(): void {
  buckets.clear();
}

/** Login and code endpoints: per IP. */
export const AUTH_LIMIT = { limit: 10, windowMs: 60_000 };
/** Console actions and setting saves: per admin. */
export const ACTION_LIMIT = { limit: 30, windowMs: 60_000 };
