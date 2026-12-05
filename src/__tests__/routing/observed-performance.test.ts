import { describe, expect, it } from "vitest";

import {
  applyObservedPerformance,
  blendLatency,
  PRIOR_WEIGHT,
} from "@/lib/routing/performance";
import { rowsToStats } from "@/lib/routing/performance-store";
import type { ModelCandidate } from "@/lib/routing/types";

const candidate = (modelId: string, expectedLatencyMs?: number): ModelCandidate => ({
  modelId,
  providerId: "openai",
  modelIdentifier: modelId,
  displayName: modelId,
  capabilities: ["chat"],
  inputPricePer1k: 0.001,
  outputPricePer1k: 0.002,
  expectedLatencyMs,
  active: true,
});

describe("blendLatency", () => {
  it("keeps the prior without observations", () => {
    expect(blendLatency(800, undefined)).toBe(800);
    expect(blendLatency(800, { modelId: "m", attempts: 3, successes: 0 })).toBe(800);
  });

  it("weights the prior as PRIOR_WEIGHT observations", () => {
    const n = PRIOR_WEIGHT;
    expect(blendLatency(400, { modelId: "m", attempts: n, successes: n, medianLatencyMs: 2000 })).toBe(1200);
  });

  it("converges to observed latency with many samples", () => {
    const blended = blendLatency(400, { modelId: "m", attempts: 5000, successes: 5000, medianLatencyMs: 2000 })!;
    expect(blended).toBeGreaterThan(1990);
  });

  it("uses observed latency without a prior only after a few samples", () => {
    expect(blendLatency(undefined, { modelId: "m", attempts: 2, successes: 2, medianLatencyMs: 700 })).toBeUndefined();
    expect(blendLatency(undefined, { modelId: "m", attempts: 3, successes: 3, medianLatencyMs: 700 })).toBe(700);
  });
});

describe("applyObservedPerformance", () => {
  it("updates latency and attaches error rate only for observed models", () => {
    const stats = new Map([["a", { modelId: "a", attempts: 20, successes: 15, medianLatencyMs: 1000 }]]);
    const [a, b] = applyObservedPerformance([candidate("a", 500), candidate("b", 500)], stats);
    expect(a.expectedLatencyMs).toBe(Math.round((500 * PRIOR_WEIGHT + 1000 * 15) / (PRIOR_WEIGHT + 15)));
    expect(a.observed).toEqual({ attempts: 20, successes: 15, medianLatencyMs: 1000, errorRate: 0.25 });
    expect(b).toEqual(candidate("b", 500));
  });

  it("is a no-op with no stats", () => {
    const list = [candidate("a", 500)];
    expect(applyObservedPerformance(list, new Map())).toBe(list);
  });
});

describe("rowsToStats", () => {
  it("normalizes bigint counts and string percentiles", () => {
    const stats = rowsToStats([
      { modelId: "a", attempts: BigInt(4), successes: BigInt(3), p50: "812.5" },
      { modelId: "b", attempts: 2, successes: 0, p50: null },
    ]);
    expect(stats.get("a")).toEqual({ modelId: "a", attempts: 4, successes: 3, medianLatencyMs: 813 });
    expect(stats.get("b")).toEqual({ modelId: "b", attempts: 2, successes: 0, medianLatencyMs: undefined });
  });
});
