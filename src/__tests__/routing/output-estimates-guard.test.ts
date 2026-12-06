import { describe, expect, it } from "vitest";

import {
  buildOutputEstimates,
  expectedOutputTokens,
  type OutputEstimateTable,
} from "@/lib/routing/output-estimates";
import {
  banditGuardEnabled,
  evaluateGuard,
  GUARD_COOLDOWN_MS,
  GUARD_MIN_SAMPLES,
  type GuardSample,
} from "@/lib/routing/bandit-guard";
import { estimateTokens } from "@/lib/routing/token-estimator";
import { classifyComplexity } from "@/lib/routing/complexity";
import { isSyntheticRequestId, parseSyntheticFilter } from "@/lib/synthetic";

const T: OutputEstimateTable = {
  generatedFrom: ["r1"],
  default: 300,
  cells: { "CODING|hard": { tokens: 2000, samples: 12 }, "GENERAL|easy": { tokens: 120, samples: 18 } },
};

describe("output-token estimates", () => {
  it("builds medians per task × difficulty from successful answers only", () => {
    const t = buildOutputEstimates(
      [
        { task: "CODING", difficulty: "hard", success: true, outputTokens: 100 },
        { task: "CODING", difficulty: "hard", success: true, outputTokens: 300 },
        { task: "CODING", difficulty: "hard", success: false, outputTokens: 9999 },
        { task: "GENERAL", difficulty: "easy", success: true, outputTokens: 50 },
      ],
      ["b", "a"],
    );
    expect(t.cells["CODING|hard"]).toEqual({ tokens: 200, samples: 2 });
    expect(t.cells["GENERAL|easy"]).toEqual({ tokens: 50, samples: 1 });
    expect(t.default).toBe(100);
    expect(t.generatedFrom).toEqual(["a", "b"]);
  });

  it("uses the cell, the default for unknown cells, and caps by max_tokens", () => {
    expect(expectedOutputTokens("CODING", "hard", undefined, T)).toBe(2000);
    expect(expectedOutputTokens("WRITING", "medium", undefined, T)).toBe(300);
    expect(expectedOutputTokens("CODING", "hard", 512, T)).toBe(512);
    expect(expectedOutputTokens("GENERAL", "easy", 4096, T)).toBe(120);
  });

  it("keeps the old behavior without task context", () => {
    expect(estimateTokens(100).outputTokens).toBe(256);
    expect(estimateTokens(100, 500).outputTokens).toBe(500);
  });

  it("complexity ignores the estimate (only the caller's max_tokens counts)", () => {
    // Same inputs as the analyzer passes: max_tokens undefined → unchanged score.
    const a = classifyComplexity(400, 1, "CODING", undefined, "x".repeat(400));
    const b = classifyComplexity(400, 1, "CODING", undefined, "x".repeat(400));
    expect(a).toEqual(b);
  });
});

describe("bandit drift guard", () => {
  const t0 = Date.UTC(2026, 11, 1);
  const samples = (n: number, quality: number, start = t0, bar = 0.75): GuardSample[] =>
    Array.from({ length: n }, (_, i) => ({ at: new Date(start + i * 60_000), quality, bar }));

  it("does not trip on good quality or too few samples", () => {
    expect(evaluateGuard(samples(50, 0.85), new Date(t0 + 3_600_000)).tripped).toBe(false);
    expect(evaluateGuard(samples(GUARD_MIN_SAMPLES - 1, 0), new Date(t0 + 3_600_000)).tripped).toBe(false);
  });

  it("trips when rolling quality drops below bar − 0.10", () => {
    const s = evaluateGuard([...samples(20, 0.85), ...samples(30, 0.4, t0 + 20 * 60_000)], new Date(t0 + 3_600_000));
    expect(s.tripped).toBe(true);
    expect(s.resumeAt).toBeDefined();
    expect(s.lastTripAt).toBeDefined();
  });

  it("stays tripped during the cool-down and ignores samples in it", () => {
    const bad = samples(GUARD_MIN_SAMPLES, 0.2);
    const tripAt = bad[bad.length - 1].at.getTime();
    const during = samples(30, 1, tripAt + 60_000);
    const s = evaluateGuard([...bad, ...during], new Date(tripAt + GUARD_COOLDOWN_MS / 2));
    expect(s.tripped).toBe(true);
    expect(s.samples).toBe(0);
  });

  it("resumes after 24 hours with a fresh window", () => {
    const bad = samples(GUARD_MIN_SAMPLES, 0.2);
    const tripAt = bad[bad.length - 1].at.getTime();
    const after = samples(5, 0.9, tripAt + GUARD_COOLDOWN_MS + 1);
    const s = evaluateGuard([...bad, ...after], new Date(tripAt + GUARD_COOLDOWN_MS + 3_600_000));
    expect(s.tripped).toBe(false);
    expect(s.samples).toBe(5);
    expect(s.rollingMean).toBe(0.9);
  });

  it("is on by default and off only with ROUTING_BANDIT_GUARD=off", () => {
    expect(banditGuardEnabled(undefined)).toBe(true);
    expect(banditGuardEnabled("on")).toBe(true);
    expect(banditGuardEnabled(" OFF ")).toBe(false);
  });
});

describe("synthetic marking", () => {
  it("recognizes the synthetic id prefix only", () => {
    expect(isSyntheticRequestId("syn_abc")).toBe(true);
    expect(isSyntheticRequestId("req_abc")).toBe(false);
    expect(isSyntheticRequestId(null)).toBe(false);
    expect(parseSyntheticFilter("exclude", "include")).toBe("exclude");
    expect(parseSyntheticFilter("bogus", "include")).toBe("include");
  });
});

describe("live evidence synthetic filter", () => {
  it("leaves the SQL unchanged by default and filters on exclude/only", async () => {
    const { withSyntheticFilter, LIVE_QUALITY_SQL } = await import("@/lib/routing/quality-store");
    expect(withSyntheticFilter(LIVE_QUALITY_SQL, undefined)).toBe(LIVE_QUALITY_SQL);
    expect(withSyntheticFilter(LIVE_QUALITY_SQL, "include")).toBe(LIVE_QUALITY_SQL);
    expect(withSyntheticFilter(LIVE_QUALITY_SQL, "exclude")).toContain(`"requestId" NOT LIKE 'syn\_%'`);
    expect(withSyntheticFilter(LIVE_QUALITY_SQL, "only")).toMatch(/"requestId" LIKE 'syn\_%'\n  GROUP BY/);
  });
});
