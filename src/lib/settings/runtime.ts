/**
 * Attentra — Synchronous settings lookup (admin console)
 *
 * Resolution order: console override (database) → env var → code default.
 * The code default stays inside each existing parse function, which
 * receives `undefined` when neither override nor env var is set.
 *
 * Overrides are loaded asynchronously by refreshSettings() (store.ts) and
 * held here in memory, so routing code can stay synchronous. With no
 * overrides loaded this is exactly `process.env[key]`.
 *
 * This module has no Prisma import and is safe anywhere.
 */

let overrides = new Map<string, string>();
let loadedAt = 0;

/** Raw value for a setting key, as the env var would hold it. */
export function settingRaw(key: string): string | undefined {
  const value = overrides.get(key);
  return value !== undefined ? value : process.env[key];
}

export function settingSource(key: string): "console" | "env" | "default" {
  if (overrides.has(key)) return "console";
  const env = process.env[key];
  return env !== undefined && env.trim() !== "" ? "env" : "default";
}

export function currentOverrides(): ReadonlyMap<string, string> {
  return overrides;
}

export function overridesLoadedAt(): number {
  return loadedAt;
}

export function replaceOverrides(next: Map<string, string>, at = Date.now()): void {
  overrides = next;
  loadedAt = at;
}

/** Drop every override and force the next refresh to reload. */
export function clearOverrides(): void {
  overrides = new Map();
  loadedAt = 0;
}
