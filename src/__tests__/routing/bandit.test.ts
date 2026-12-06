/**
 * Attentra — Self-tuning router (step 5): pure bandit + simulation core.
 */

import { describe, expect, it } from "vitest";

import {
  banditCostWeight,
  banditMaxExplore,
  banditMode,
  banditPosterior,
  mulberry32,
  runBandit,
  sampleBeta,
} from "@/lib/routing/bandit";
import { simulate, type SimResult } from "@/lib/routing/bandit-sim";
import { emptyQualityTable, liveKey, priorKey, type QualityTable } from "@/lib/routing/quality";
import type { ModelCandidate, ModelScore } from "@/lib/routing/types";

function scoreOf(modelId: string, projectedCost: number, tier = "MID"): ModelScore {
  return {
    candidate: {
      modelId,
      providerId: "p",
      modelIdentifier: modelId,
      displayName: modelId,
      capabilities: ["chat"],
      tier,
      inputPricePer1k: 0,
      outputPricePer1k: 0,
      active: true,
    } as ModelCandidate,
    score: 0.5,
    factors: { costScore: 0, latencyScore: 0, capabilityScore: 0, projectedCost },
    explanation: "",
  };
}

describe("config", () => {
  it("mode", () => {
    expect(banditMode("shadow")).toBe("shadow");
    expect(banditMode(" On")).toBe("on");
    expect(banditMode(undefined)).toBe("off");
    expect(banditMode("x")).toBe("off");
  });

  it("λ per policy and from env", () => {
    expect(banditCostWeight("cost_optimized", undefined)).toBe(0.5);
    expect(banditCostWeight("balanced", undefined)).toBe(0.3);
    expect(banditCostWeight("speed_first", undefined)).toBe(0.3);
    expect(banditCostWeight("quality_first", undefined)).toBe(0.1);
    expect(banditCostWeight("other", undefined)).toBe(0.3);
    expect(banditCostWeight("balanced", "1.5")).toBe(1.5);
    expect(banditCostWeight("balanced", "3")).toBe(0.3);
    expect(banditCostWeight("balanced", "-1")).toBe(0.3);
  });

  it("explore cap", () => {
    expect(banditMaxExplore(undefined)).toBe(0.15);
    expect(banditMaxExplore("0")).toBe(0);
    expect(banditMaxExplore("2")).toBe(0.15);
  });
});

describe("posterior", () => {
  it("tier prior only: a0 = p·10, b0 = (1 − p)·10", () => {
    const { a, b } = banditPosterior(scoreOf("m", 0, "MID").candidate, "GENERAL", "medium", emptyQualityTable());
    expect(a).toBe(7.5);
    expect(b).toBe(2.5);
  });

  it("eval prior goes into p; live is added once as fractional successes", () => {
    const t = emptyQualityTable();
    t.priors.set(priorKey("m", "GENERAL", "medium"), { passRate: 0.5, samples: 10 }); // p = 0.5833
    t.live.set(liveKey("m", "GENERAL"), { meanQuality: 0.9, samples: 20 });
    const { a, b } = banditPosterior(scoreOf("m", 0).candidate, "GENERAL", "medium", t);
    expect(a).toBeCloseTo(5.833 + 18, 3);
    expect(b).toBeCloseTo(4.167 + 2, 3);
  });

  it("caps live at 200 and prefers band-level live at ≥ 10 samples", () => {
    const t = emptyQualityTable();
    t.live.set(liveKey("m", "GENERAL"), { meanQuality: 0.5, samples: 1000 });
    expect(banditPosterior(scoreOf("m", 0).candidate, "GENERAL", "medium", t)).toMatchObject({ a: 107.5, b: 102.5 });
    t.liveBand.set(priorKey("m", "GENERAL", "medium"), { meanQuality: 1, samples: 10 });
    expect(banditPosterior(scoreOf("m", 0).candidate, "GENERAL", "medium", t)).toMatchObject({ a: 17.5, b: 2.5 });
  });
});

describe("randomness", () => {
  it("seeded PRNG is deterministic", () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    const xs = Array.from({ length: 5 }, () => a());
    expect(Array.from({ length: 5 }, () => b())).toEqual(xs);
    expect(xs.every((x) => x >= 0 && x < 1)).toBe(true);
    expect(mulberry32(43)()).not.toBe(xs[0]);
  });

  it.each([
    [1, 1],
    [7.5, 2.5],
    [0.5, 0.5],
    [30, 70],
    [2, 0.3],
  ])("Beta(%s, %s) sample mean within ±0.02 over 20,000 draws", (a, b) => {
    const rand = mulberry32(7);
    let sum = 0;
    for (let i = 0; i < 20_000; i++) sum += sampleBeta(a, b, rand);
    expect(Math.abs(sum / 20_000 - a / (a + b))).toBeLessThan(0.02);
  });
});

describe("runBandit", () => {
  const base = { taskType: "GENERAL", band: "medium" as const, policyName: "balanced" };

  it("utility = sample − λ·cost/maxCost", () => {
    const scored = [scoreOf("a", 0.01), scoreOf("b", 0.005)];
    const r = runBandit({ ...base, scored, table: emptyQualityTable(), seed: "s", costWeight: 0.4 });
    const [a, b] = r.arms;
    expect(a.utility).toBeCloseTo(a.sample - 0.4, 3);
    expect(b.utility).toBeCloseTo(b.sample - 0.2, 3);
    expect(r.costWeight).toBe(0.4);
  });

  it("safety floor excludes low-mean arms", () => {
    // balanced bar 0.75 → floor 0.65. LIGHT/hard tier prior 0.40 is below it.
    const scored = [scoreOf("heavy", 0.01, "HEAVY"), scoreOf("light", 0.0001, "LIGHT")];
    const t = emptyQualityTable();
    for (let i = 0; i < 50; i++) {
      const r = runBandit({ ...base, band: "hard", scored, table: t, seed: `r${i}`, maxExplore: 1 });
      expect(r.pick.candidate.modelId).toBe("heavy");
    }
  });

  it("falls back to the Phase 4 pick when no arm clears the floor", () => {
    const scored = [scoreOf("x", 0.01, "LIGHT"), scoreOf("y", 0.001, "LIGHT")];
    const r = runBandit({ ...base, band: "hard", policyName: "quality_first", scored, table: emptyQualityTable(), seed: "s" });
    expect(r.floorFallback).toBe(true);
    // equal p → lower cost
    expect(r.pick.candidate.modelId).toBe("y");
    expect(r.explored).toBe(false);
  });

  it("cap 0 → every request is greedy", () => {
    const scored = [scoreOf("a", 0.002), scoreOf("b", 0.0021), scoreOf("c", 0.0019)];
    let wanted = 0;
    for (let i = 0; i < 200; i++) {
      const r = runBandit({ ...base, scored, table: emptyQualityTable(), seed: `q${i}`, maxExplore: 0 });
      expect(r.pick).toBe(r.greedy);
      expect(r.explored).toBe(false);
      if (r.cappedToGreedy) wanted++;
    }
    expect(wanted).toBeGreaterThan(0);
  });

  it("explores sometimes with cap 1 and is deterministic per seed", () => {
    const scored = [scoreOf("a", 0.002), scoreOf("b", 0.0021), scoreOf("c", 0.0019)];
    let explored = 0;
    for (let i = 0; i < 200; i++) {
      const r = runBandit({ ...base, scored, table: emptyQualityTable(), seed: `q${i}`, maxExplore: 1 });
      if (r.explored) explored++;
      const again = runBandit({ ...base, scored, table: emptyQualityTable(), seed: `q${i}`, maxExplore: 1 });
      expect(again.pick.candidate.modelId).toBe(r.pick.candidate.modelId);
    }
    expect(explored).toBeGreaterThan(0);
  });

  it("tie-breaks: equal utility → lower cost, then score order", () => {
    // Very strong identical posteriors and zero cost weight: greedy ties on mean.
    const t: QualityTable = emptyQualityTable();
    for (const id of ["a", "b", "c"]) t.live.set(liveKey(id, "GENERAL"), { meanQuality: 0.9, samples: 200 });
    const scored = [scoreOf("a", 0.003), scoreOf("b", 0.001), scoreOf("c", 0.001)];
    const r = runBandit({ ...base, scored, table: t, seed: "s", costWeight: 0, maxExplore: 0 });
    expect(r.greedy.candidate.modelId).toBe("b");
  });
});

describe("simulation", () => {
  // Two models pass equally often; "cheap" costs a tenth of "pricey".
  const results: SimResult[] = [];
  for (let i = 0; i < 20; i++) {
    const score = i % 5 === 0 ? 3 : 5;
    results.push({ itemId: `i${i}`, task: "GENERAL", difficulty: "easy", modelId: "cheap", success: true, score, costUsd: 0.0001 });
    results.push({ itemId: `i${i}`, task: "GENERAL", difficulty: "easy", modelId: "pricey", success: true, score, costUsd: 0.001 });
  }

  it("converges to the cheaper model when both pass equally often", () => {
    const sim = simulate(results, "bandit", { rounds: 400, seed: 3 });
    const oracle = simulate(results, "oracle", { rounds: 400, seed: 3 });
    expect(sim.passRate).toBe(oracle.passRate);
    // Regret in the last half is small compared with the first 10%.
    expect(sim.regret.at100 - sim.regret.at50).toBeLessThan(sim.regret.at10 + 1);
    expect(sim.meanCostUsd).toBeLessThan(0.00025);
  });

  it("failed answers give no evidence but count as misses", () => {
    const failing: SimResult[] = [
      { itemId: "x", task: "GENERAL", difficulty: "easy", modelId: "a", success: false, costUsd: 0 },
      { itemId: "x", task: "GENERAL", difficulty: "easy", modelId: "b", success: true, score: 5, costUsd: 0.001 },
    ];
    const s = simulate(failing, "cheapest", { rounds: 10, seed: 1 });
    expect(s.passRate).toBe(0);
    expect(simulate(failing, "oracle", { rounds: 10, seed: 1 }).passRate).toBe(1);
  });
});
