/**
 * Attentra — Opt-in live-evidence settings and the fair simulator (Phase 11).
 */

import { describe, expect, it } from "vitest";

import { simulate, type SimResult } from "@/lib/routing/bandit-sim";
import {
  BAND_MIN_SAMPLES,
  emptyQualityTable,
  liveEvidence,
  liveSettingsFromEnv,
  priorKey,
  type QualityTable,
} from "@/lib/routing/quality";

function table(bandSamples: number, settings?: QualityTable["liveSettings"]): QualityTable {
  const t = emptyQualityTable();
  t.liveBand.set(priorKey("m", "CODING", "hard"), { meanQuality: 0.9, samples: bandSamples });
  t.live.set("m|CODING", { meanQuality: 0.5, samples: 40 });
  if (settings) t.liveSettings = settings;
  return t;
}

describe("liveSettingsFromEnv", () => {
  it("is undefined when unset or invalid (today's behaviour)", () => {
    expect(liveSettingsFromEnv(undefined, undefined)).toBeUndefined();
    expect(liveSettingsFromEnv("", " ")).toBeUndefined();
    expect(liveSettingsFromEnv("0", "0")).toBeUndefined();
    expect(liveSettingsFromEnv("2.5", "abc")).toBeUndefined();
    expect(liveSettingsFromEnv("5000", "50")).toBeUndefined();
  });

  it("parses valid values", () => {
    expect(liveSettingsFromEnv("3", "2")).toEqual({ bandMinSamples: 3, weight: 2 });
    expect(liveSettingsFromEnv("3", undefined)).toEqual({ bandMinSamples: 3 });
  });
});

describe("liveEvidence with settings", () => {
  it("default: band evidence only from BAND_MIN_SAMPLES, n = samples", () => {
    expect(liveEvidence("m", "CODING", "hard", table(BAND_MIN_SAMPLES - 1))).toEqual({ meanQuality: 0.5, n: 40, source: "live:40" });
    expect(liveEvidence("m", "CODING", "hard", table(BAND_MIN_SAMPLES))).toEqual({
      meanQuality: 0.9,
      n: BAND_MIN_SAMPLES,
      source: `live-band:${BAND_MIN_SAMPLES}`,
    });
  });

  it("bandMinSamples and weight change when and how much band evidence counts", () => {
    expect(liveEvidence("m", "CODING", "hard", table(3, { bandMinSamples: 3, weight: 2 }))).toEqual({
      meanQuality: 0.9,
      n: 6,
      source: "live-band:6",
    });
  });
});

describe("fair simulator", () => {
  // Both models look HEAVY to the tier prior; the cheap one fails every
  // hard item, so only live evidence moves the predictor away from it.
  const lines: SimResult[] = [];
  for (let i = 0; i < 6; i++) {
    lines.push(
      { itemId: `h${i}`, task: "CODING", difficulty: "hard", modelId: "cheap", tier: "HEAVY", success: true, score: 1, costUsd: 0.0001 },
      { itemId: `h${i}`, task: "CODING", difficulty: "hard", modelId: "big", tier: "HEAVY", success: true, score: 5, costUsd: 0.01 },
    );
  }
  const opts = { rounds: 300, seed: 1 };

  it("quality learning live beats the static predictor when priors mislead", () => {
    const live = simulate(lines, "quality", opts);
    const stat = simulate(lines, "quality_static", opts);
    expect(stat.passRate).toBe(0);
    expect(live.passRate).toBeGreaterThan(0.9);
  });
});
