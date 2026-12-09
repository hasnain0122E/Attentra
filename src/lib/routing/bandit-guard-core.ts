/**
 * Attentra — Bandit drift guard, pure logic (no I/O)
 *
 * The replay rule shared by the production guard (bandit-guard.ts, which
 * reads override outcomes from the database) and the offline simulator
 * (bandit-sim.ts). See bandit-guard.ts for the full description.
 */

import { SAFETY_MARGIN } from "./bandit";
import { settingRaw } from "@/lib/settings/runtime";

export const GUARD_WINDOW = 50;
/** No trip before this many override outcomes in the current window. */
export const GUARD_MIN_SAMPLES = 10;
export const GUARD_COOLDOWN_MS = 24 * 60 * 60 * 1000;
export const GUARD_CACHE_TTL_MS = 5 * 60_000;
/** Outcomes read per load (newest first); enough to replay trips. */
export const GUARD_LOOKBACK_ROWS = 1000;

export interface GuardSample {
  at: Date;
  /** Outcome quality label (0–1) of a request the bandit overrode. */
  quality: number;
  /** Quality bar that applied to that request. */
  bar: number;
}

export interface GuardState {
  tripped: boolean;
  /** Rolling mean quality of the current window (null: no samples). */
  rollingMean: number | null;
  /** Mean floor (bar − SAFETY_MARGIN) of the current window. */
  floor: number | null;
  samples: number;
  /** Set while tripped: when the bandit resumes. */
  resumeAt?: string;
  /** Set when a trip happened in the replayed history (latest one). */
  lastTripAt?: string;
}

export function banditGuardEnabled(raw = settingRaw("ROUTING_BANDIT_GUARD")): boolean {
  return (raw ?? "").trim().toLowerCase() !== "off";
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const round4 = (n: number) => Math.round(n * 10_000) / 10_000;

/**
 * Replay override outcomes in time order. A trip happens when the window
 * (last GUARD_WINDOW samples since the last resume, at least
 * GUARD_MIN_SAMPLES) has mean quality < mean floor. Samples before a resume
 * time are ignored, so the bandit starts fresh after each cool-down.
 */
export function evaluateGuard(samples: GuardSample[], now: Date = new Date()): GuardState {
  const sorted = [...samples].sort((a, b) => a.at.getTime() - b.at.getTime());
  let window: GuardSample[] = [];
  let resumeAt: number | null = null;
  let lastTripAt: number | null = null;

  for (const s of sorted) {
    const t = s.at.getTime();
    if (resumeAt !== null && t < resumeAt) continue; // during cool-down (or before it ended)
    window.push(s);
    if (window.length > GUARD_WINDOW) window.shift();
    if (window.length >= GUARD_MIN_SAMPLES) {
      const q = mean(window.map((w) => w.quality));
      const floor = mean(window.map((w) => w.bar - SAFETY_MARGIN));
      if (q < floor) {
        lastTripAt = t;
        resumeAt = t + GUARD_COOLDOWN_MS;
        window = [];
      }
    }
  }

  const tripped = resumeAt !== null && now.getTime() < resumeAt;
  return {
    tripped,
    rollingMean: window.length ? round4(mean(window.map((w) => w.quality))) : null,
    floor: window.length ? round4(mean(window.map((w) => w.bar - SAFETY_MARGIN))) : null,
    samples: window.length,
    ...(tripped ? { resumeAt: new Date(resumeAt!).toISOString() } : {}),
    ...(lastTripAt !== null ? { lastTripAt: new Date(lastTripAt).toISOString() } : {}),
  };
}
