/**
 * Attentra — Which eval runs may feed the shipped output-token estimates.
 *
 * Only Attentra's own eval runs are fitted into
 * src/lib/routing/output-token-estimates.json. Proxy runs (imported public
 * routing data, e.g. SPROUT) are refused unless explicitly allowed.
 */

import { isProxyLine } from "./proxy";

export const PROXY_RUN_PREFIX = "proxy-";

/** A run is a proxy run when its folder says so or any line is a proxy line. */
export function isProxyRun(runName: string, lines: Array<{ source?: unknown }>): boolean {
  return runName.startsWith(PROXY_RUN_PREFIX) || lines.some(isProxyLine);
}

export type EstimateRunVerdict =
  | { use: true }
  | { use: false; reason: "proxy-skipped" }
  | { use: false; reason: "proxy-refused" };

/**
 * Default runs (folder scan): proxy runs are skipped.
 * Runs named explicitly with --runs: a proxy run is an error.
 * --allow-proxy lets either through.
 */
export function classifyEstimateRun(
  runName: string,
  lines: Array<{ source?: unknown }>,
  options: { explicit: boolean; allowProxy: boolean },
): EstimateRunVerdict {
  if (!isProxyRun(runName, lines) || options.allowProxy) return { use: true };
  return { use: false, reason: options.explicit ? "proxy-refused" : "proxy-skipped" };
}
