/**
 * Attentra — Quality predictor (step 4): pure functions.
 */

import { describe, expect, it } from "vitest";

import {
  difficultyBand,
  emptyQualityTable,
  liveKey,
  predictQuality,
  priorKey,
  qualityBar,
  qualityMode,
  selectByQuality,
  type QualityPrediction,
} from "@/lib/routing/quality";
import type { ModelCandidate, ModelScore } from "@/lib/routing/types";

function analysis(complexity: string, difficultyScore?: number) {
  return { complexity: { complexity, signals: { difficultyScore } } };
}

function cand(modelId: string, tier?: string): Pick<ModelCandidate, "modelId" | "tier"> {
  return { modelId, tier };
}

function scoreOf(modelId: string, projectedCost: number, score = 0.5): ModelScore {
  return {
    candidate: {
      modelId,
      providerId: "p",
      modelIdentifier: modelId,
      displayName: modelId,
      capabilities: ["chat"],
      inputPricePer1k: 0,
      outputPricePer1k: 0,
      active: true,
    } as ModelCandidate,
    score,
    factors: { costScore: 0, latencyScore: 0, capabilityScore: 0, projectedCost },
    explanation: "",
  };
}

const pred = (p: number): QualityPrediction => ({ p, samples: 0, sources: ["tier"] });

describe("qualityMode", () => {
  it("accepts shadow/on, anything else is off", () => {
    expect(qualityMode("shadow")).toBe("shadow");
    expect(qualityMode(" ON ")).toBe("on");
    expect(qualityMode(undefined)).toBe("off");
    expect(qualityMode("")).toBe("off");
    expect(qualityMode("yes")).toBe("off");
  });
});

describe("difficultyBand", () => {
  it("uses the difficulty score when present", () => {
    expect(difficultyBand(analysis("HIGH", 0.1))).toBe("easy");
    expect(difficultyBand(analysis("LOW", 0.339))).toBe("easy");
    expect(difficultyBand(analysis("LOW", 0.34))).toBe("medium");
    expect(difficultyBand(analysis("LOW", 0.669))).toBe("medium");
    expect(difficultyBand(analysis("LOW", 0.67))).toBe("hard");
  });

  it("maps complexity otherwise", () => {
    expect(difficultyBand(analysis("LOW"))).toBe("easy");
    expect(difficultyBand(analysis("MEDIUM"))).toBe("medium");
    expect(difficultyBand(analysis("HIGH"))).toBe("hard");
  });
});

describe("predictQuality", () => {
  it("tier prior alone", () => {
    const t = emptyQualityTable();
    expect(predictQuality(cand("m", "LIGHT"), "chat", "easy", t)).toEqual({ p: 0.8, samples: 0, sources: ["tier"] });
    expect(predictQuality(cand("m", "MID"), "chat", "medium", t).p).toBe(0.75);
    expect(predictQuality(cand("m", "HEAVY"), "chat", "hard", t).p).toBe(0.75);
    expect(predictQuality(cand("m", "heavy"), "chat", "easy", t).p).toBe(0.93);
    expect(predictQuality(cand("m"), "chat", "hard", t).p).toBe(0.5);
    expect(predictQuality(cand("m", "WEIRD"), "chat", "medium", t).p).toBe(0.65);
  });

  it("blends eval evidence with exact numbers", () => {
    const t = emptyQualityTable();
    t.priors.set(priorKey("m", "coding", "medium"), { passRate: 0.5, samples: 10 });
    // (0.75·5 + 0.5·10) / 15 = 8.75 / 15 = 0.583333…
    expect(predictQuality(cand("m", "MID"), "coding", "medium", t)).toEqual({
      p: 0.5833,
      samples: 10,
      sources: ["tier", "eval:10"],
    });
    // Other band / task untouched
    expect(predictQuality(cand("m", "MID"), "coding", "hard", t).p).toBe(0.58);
  });

  it("blends eval and live evidence", () => {
    const t = emptyQualityTable();
    t.priors.set(priorKey("m", "chat", "easy"), { passRate: 1, samples: 5 });
    t.live.set(liveKey("m", "chat"), { meanQuality: 0.6, samples: 10 });
    // (0.8·5 + 1·5 + 0.6·10) / (5 + 5 + 10) = 15 / 20 = 0.75
    expect(predictQuality(cand("m", "LIGHT"), "chat", "easy", t)).toEqual({
      p: 0.75,
      samples: 15,
      sources: ["tier", "eval:5", "live:10"],
    });
  });

  it("prefers band-level live evidence at ≥ 10 samples (step 5)", () => {
    const t = emptyQualityTable();
    t.live.set(liveKey("m", "chat"), { meanQuality: 0.6, samples: 10 });
    t.liveBand.set(priorKey("m", "chat", "easy"), { meanQuality: 1, samples: 9 });
    // 9 band samples: task-level used → (0.8·5 + 0.6·10) / 15 = 0.6667
    expect(predictQuality(cand("m", "LIGHT"), "chat", "easy", t)).toEqual({
      p: 0.6667,
      samples: 10,
      sources: ["tier", "live:10"],
    });
    t.liveBand.set(priorKey("m", "chat", "easy"), { meanQuality: 1, samples: 15 });
    // (0.8·5 + 1·15) / 20 = 0.95
    expect(predictQuality(cand("m", "LIGHT"), "chat", "easy", t)).toEqual({
      p: 0.95,
      samples: 15,
      sources: ["tier", "live-band:15"],
    });
    // Other band falls back to task level
    expect(predictQuality(cand("m", "LIGHT"), "chat", "hard", t).sources).toEqual(["tier", "live:10"]);
  });

  it("caps live samples at 200", () => {
    const t = emptyQualityTable();
    t.live.set(liveKey("m", "chat"), { meanQuality: 0.2, samples: 5000 });
    // (0.8·5 + 0.2·200) / 205 = 44 / 205 = 0.214634…
    expect(predictQuality(cand("m", "LIGHT"), "chat", "easy", t)).toEqual({
      p: 0.2146,
      samples: 200,
      sources: ["tier", "live:200"],
    });
  });
});

describe("qualityBar", () => {
  it("per policy", () => {
    expect(qualityBar("cost_optimized", undefined)).toBe(0.65);
    expect(qualityBar("balanced", undefined)).toBe(0.75);
    expect(qualityBar("speed_first", undefined)).toBe(0.7);
    expect(qualityBar("quality_first", undefined)).toBe(0.85);
    expect(qualityBar("custom", undefined)).toBe(0.75);
  });

  it("from env when valid", () => {
    expect(qualityBar("balanced", "0.6")).toBe(0.6);
    expect(qualityBar("quality_first", "0")).toBe(0);
    expect(qualityBar("balanced", "1.5")).toBe(0.75);
    expect(qualityBar("balanced", "abc")).toBe(0.75);
    expect(qualityBar("balanced", " ")).toBe(0.75);
  });
});

describe("selectByQuality", () => {
  const scored = [scoreOf("top", 0.009, 0.9), scoreOf("mid", 0.002, 0.7), scoreOf("cheap", 0.0001, 0.6)];

  it("picks the cheapest model above the bar", () => {
    const preds = new Map([["top", pred(0.9)], ["mid", pred(0.8)], ["cheap", pred(0.6)]]);
    const { selected, reason } = selectByQuality(scored, preds, 0.75);
    expect(selected.candidate.modelId).toBe("mid");
    expect(reason).toContain("cheapest of 2");
  });

  it("falls back to the highest p when none passes", () => {
    const preds = new Map([["top", pred(0.5)], ["mid", pred(0.7)], ["cheap", pred(0.6)]]);
    const { selected, reason } = selectByQuality(scored, preds, 0.75);
    expect(selected.candidate.modelId).toBe("mid");
    expect(reason).toContain("no model is predicted to clear");
  });

  it("tie-breaks deterministically", () => {
    const same = [scoreOf("a", 0.001, 0.9), scoreOf("b", 0.001, 0.8), scoreOf("c", 0.001, 0.7)];
    // equal cost → higher p
    expect(selectByQuality(same, new Map([["a", pred(0.8)], ["b", pred(0.9)], ["c", pred(0.8)]]), 0.75)
      .selected.candidate.modelId).toBe("b");
    // equal cost and p → original score order
    expect(selectByQuality(same, new Map([["a", pred(0.8)], ["b", pred(0.8)], ["c", pred(0.8)]]), 0.75)
      .selected.candidate.modelId).toBe("a");
    // none passes, equal p → lower cost, then order
    const mixed = [scoreOf("x", 0.005), scoreOf("y", 0.001), scoreOf("z", 0.001)];
    expect(selectByQuality(mixed, new Map([["x", pred(0.5)], ["y", pred(0.5)], ["z", pred(0.5)]]), 0.75)
      .selected.candidate.modelId).toBe("y");
  });
});
