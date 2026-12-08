import { describe, expect, it } from "vitest";

import { GUARD_COOLDOWN_MS } from "@/lib/routing/bandit-guard-core";
import { simulate, type SimResult } from "@/lib/routing/bandit-sim";
import { priorKey } from "@/lib/routing/quality";

// Two equally priced models whose stale priors claim 95% pass but which
// really pass half the time each: the bandit keeps flipping between them,
// overriding the quality pick with answers below the safety floor.
const results: SimResult[] = [];
for (let i = 0; i < 40; i++) {
  results.push({ itemId: `i${i}`, task: "GENERAL", difficulty: "easy", modelId: "a", tier: "LIGHT", success: true, score: i % 2 ? 5 : 2, costUsd: 0.0001 });
  results.push({ itemId: `i${i}`, task: "GENERAL", difficulty: "easy", modelId: "b", tier: "LIGHT", success: true, score: i % 2 ? 2 : 5, costUsd: 0.0001 });
}
const priors = new Map([
  [priorKey("a", "GENERAL", "easy"), { passRate: 0.95, samples: 1000 }],
  [priorKey("b", "GENERAL", "easy"), { passRate: 0.95, samples: 1000 }],
]);
const base = { rounds: 3000, seed: 1, maxExplore: 1, priors, roundMs: 60_000 };

describe("bandit simulation with the drift guard", () => {
  it("trips, serves the quality pick for the cool-down, then resumes", () => {
    const on = simulate(results, "bandit", { ...base, guard: true });
    expect(on.guard!.trips).toBeGreaterThanOrEqual(1);
    // One trip lasts the 24 h cool-down at one round per simulated minute.
    expect(on.guard!.trippedRounds).toBeGreaterThan(0);
    expect(on.guard!.trippedRounds).toBeLessThanOrEqual(on.guard!.trips * (GUARD_COOLDOWN_MS / 60_000));
    expect(on.overrideRate!).toBeLessThan(simulate(results, "bandit", { ...base, guard: false }).overrideRate!);
  });

  it("reports no guard fields when the guard is off, and leaves other policies alone", () => {
    const off = simulate(results, "bandit", { ...base, guard: false });
    expect(off.guard).toBeUndefined();
    expect(off.overrideRate!).toBeGreaterThan(0);
    const q = simulate(results, "quality", { ...base, guard: true });
    expect(q.guard).toBeUndefined();
    expect(q.explorationRate).toBeUndefined();
  });

  it("is deterministic for a seed", () => {
    expect(simulate(results, "bandit", { ...base, guard: true })).toEqual(simulate(results, "bandit", { ...base, guard: true }));
  });
});
