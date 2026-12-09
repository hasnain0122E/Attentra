import { describe, expect, it } from "vitest";

import { classifyEstimateRun, isProxyRun } from "@/lib/evals/estimate-runs";
import { buildWhyThisModel } from "@/lib/insights/why";

describe("why this model", () => {
  const decision = {
    taskType: "CODING",
    complexity: "MEDIUM",
    selectedModelId: "m-a",
    reason: "Cheapest model that clears the bar.",
    candidateModels: {
      scored: [
        { modelId: "m-b", displayName: "Model B", providerName: "anthropic", score: 0.7, projectedCost: 0.002 },
        { modelId: "m-a", displayName: "Model A", providerName: "openai", score: 0.6, projectedCost: 0.0005 },
      ],
      rejected: [{ modelId: "m-c", displayName: "Model C", reason: "NO_PRICING", details: "missing price" }],
      quality: {
        mode: "on",
        bar: 0.75,
        band: "hard",
        pickedModelId: "m-a",
        reason: "A clears the bar",
        predictions: [{ modelId: "m-a", p: 0.8 }, { modelId: "m-b", p: 0.9 }],
        difficulty: { mode: "shadow", legacyBand: "medium", v2Band: "hard", v2Score: 0.7, version: "v2" },
      },
      bandit: { pickedModelId: "m-b" },
    },
  };

  it("explains the pick, candidates, prediction and fallback", () => {
    const why = buildWhyThisModel({
      routingDecision: decision,
      servedModelId: "m-b",
      servedModelName: "Model B",
      outcome: { fallbackUsed: true },
      attempts: [
        { attemptNumber: 2, modelId: "m-b", success: true, errorCode: null, finishReason: "stop" },
        { attemptNumber: 1, modelId: "m-a", success: false, errorCode: "EMPTY_RESPONSE", finishReason: "length" },
      ],
    })!;

    expect(why.taskType).toBe("CODING");
    expect(why.band).toBe("hard");
    expect(why.chosenModel).toBe("Model A");
    expect(why.servedModel).toBe("Model B");
    expect(why.candidates[0]).toMatchObject({ name: "Model A", chosen: true, predictedQuality: 0.8 });
    expect(why.candidates[1]).toMatchObject({ name: "Model B", served: true });
    expect(why.rejected).toEqual([{ name: "Model C", reason: "NO_PRICING: missing price" }]);
    expect(why.quality).toMatchObject({ mode: "on", bar: 0.75, pickedModel: "Model A" });
    expect(why.shadow).toEqual({ banditPick: "Model B", difficultyV2Band: "hard" });
    expect(why.fallbackUsed).toBe(true);
    expect(why.retried).toBe(true);
    expect(why.attempts.map((a) => [a.attempt, a.model, a.errorCode])).toEqual([
      [1, "Model A", "EMPTY_RESPONSE"],
      [2, "Model B", null],
    ]);
  });

  it("falls back to the legacy band and returns null without a decision", () => {
    const why = buildWhyThisModel({
      routingDecision: { ...decision, candidateModels: { scored: [], rejected: [] } },
      servedModelId: "m-a",
      servedModelName: "Model A",
      outcome: null,
      attempts: [],
    })!;
    expect(why.band).toBe("medium");
    expect(why.quality).toBeNull();
    expect(why.shadow).toBeNull();
    expect(why.fallbackUsed).toBe(false);
    expect(
      buildWhyThisModel({ routingDecision: null, servedModelId: null, servedModelName: null, outcome: null, attempts: [] }),
    ).toBeNull();
  });
});

describe("output estimates only use own eval runs", () => {
  const own = [{ source: undefined }, {}];
  const proxy = [{ source: "proxy:sprout" }];

  it("detects proxy runs by folder name or line source", () => {
    expect(isProxyRun("2026-12-06T12-39-52-472Z", own)).toBe(false);
    expect(isProxyRun("proxy-sprout-2026-12-08", own)).toBe(true);
    expect(isProxyRun("renamed-run", proxy)).toBe(true);
  });

  it("skips proxy runs in a folder scan and refuses them when named", () => {
    expect(classifyEstimateRun("run", own, { explicit: true, allowProxy: false })).toEqual({ use: true });
    expect(classifyEstimateRun("run", proxy, { explicit: false, allowProxy: false })).toEqual({ use: false, reason: "proxy-skipped" });
    expect(classifyEstimateRun("run", proxy, { explicit: true, allowProxy: false })).toEqual({ use: false, reason: "proxy-refused" });
    expect(classifyEstimateRun("run", proxy, { explicit: true, allowProxy: true })).toEqual({ use: true });
  });
});
