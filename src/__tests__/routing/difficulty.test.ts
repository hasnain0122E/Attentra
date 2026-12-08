/**
 * Attentra — Difficulty scorer v2 and ROUTING_DIFFICULTY_MODE.
 */

import { afterEach, describe, expect, it } from "vitest";

import { analyzeRequest } from "@/lib/routing/analyzer";
import {
  bandOf,
  difficultyFeatures,
  difficultyMode,
  difficultyV2,
  DIFFICULTY_WEIGHTS,
  instructionText,
  stripFormatInstructions,
} from "@/lib/routing/difficulty";
import { difficultyBand, emptyQualityTable } from "@/lib/routing/quality";
import { route } from "@/lib/routing/router";
import type { ModelCandidate, RoutingRequest } from "@/lib/routing/types";

function candidate(providerId: string, modelIdentifier: string, tier: string, inputPricePer1k: number): ModelCandidate {
  return {
    modelId: `db-${modelIdentifier}`,
    providerId,
    providerName: providerId,
    modelIdentifier,
    displayName: modelIdentifier,
    capabilities: ["chat", "coding", "reasoning", "classification", "summarization", "translation", "extraction", "creative_writing"],
    tier,
    contextWindow: 1_000_000,
    inputPricePer1k,
    outputPricePer1k: inputPricePer1k * 4,
    expectedLatencyMs: 800,
    active: true,
  };
}

const POOL = [
  candidate("google", "gemini-flash", "LIGHT", 0.0001),
  candidate("openai", "gpt-mini", "LIGHT", 0.00015),
  candidate("anthropic", "claude-mid", "MID", 0.003),
  candidate("openai", "gpt-big", "HEAVY", 0.0025),
];

const req = (content: string): RoutingRequest => ({ messages: [{ role: "user", content }] });

const PROMPTS = [
  "What is the capital of Australia?",
  "Prove that there are infinitely many primes p such that p ≡ 3 (mod 4). Give a rigorous proof.",
  "Write a function that returns the longest palindromic substring in O(n) time; handle empty input and unicode edge cases.",
  "Summarize in at most 30 words:\n\nThe council voted 7–2 to approve 42 km of bike lanes costing $18 million over 3 years.",
];

afterEach(() => {
  delete process.env.ROUTING_DIFFICULTY_MODE;
});

describe("difficultyMode", () => {
  it("defaults to off and accepts shadow/on only", () => {
    expect(difficultyMode(undefined)).toBe("off");
    expect(difficultyMode("")).toBe("off");
    expect(difficultyMode("ON")).toBe("on");
    expect(difficultyMode(" shadow ")).toBe("shadow");
    expect(difficultyMode("yes")).toBe("off");
  });
});

describe("difficulty-v2 scorer", () => {
  it("is deterministic and in 0–1", () => {
    for (const p of PROMPTS) {
      const a = difficultyV2(p);
      expect(difficultyV2(p)).toEqual(a);
      expect(a.score).toBeGreaterThanOrEqual(0);
      expect(a.score).toBeLessThanOrEqual(1);
      expect(a.band).toBe(bandOf(a.score, DIFFICULTY_WEIGHTS.thresholds));
    }
  });

  it("scores a short proof above a short factual question", () => {
    expect(difficultyV2(PROMPTS[1]).score).toBeGreaterThan(difficultyV2(PROMPTS[0]).score);
    expect(difficultyV2(PROMPTS[0]).band).toBe("easy");
  });

  it("ignores output-format instructions and pasted material", () => {
    expect(stripFormatInstructions("What is 2+2? End with a line of the form 'Answer: <number>'.")).toBe("What is 2+2?");
    expect(instructionText("Extract the date.\n\nInvoice 4471 dated 2024-03-14 for $1,280.")).toBe("Extract the date.");
    // Numbers in the passage do not count.
    expect(difficultyFeatures(PROMPTS[3]).numbers).toBe(difficultyFeatures("Summarize in at most 30 words:\n\nThe council voted.").numbers);
  });

  it("has a weight for every feature it computes", () => {
    const names = Object.keys(difficultyFeatures("x"));
    expect(Object.keys(DIFFICULTY_WEIGHTS.weights).sort()).toEqual([...names].sort());
    expect(DIFFICULTY_WEIGHTS.thresholds.medium).toBeLessThan(DIFFICULTY_WEIGHTS.thresholds.hard);
  });
});

describe("analyzer and routing", () => {
  it("off: the analysis carries no difficulty field (unchanged shape)", () => {
    for (const p of PROMPTS) {
      const a = analyzeRequest([{ role: "user", content: p }]);
      expect("difficulty" in a).toBe(false);
      expect(analyzeRequest([{ role: "user", content: p }], undefined, undefined, undefined, { difficultyMode: "off" })).toEqual(a);
    }
  });

  it("shadow: records v2 next to today's band without changing band, estimates or picks", () => {
    for (const p of PROMPTS) {
      const off = analyzeRequest([{ role: "user", content: p }]);
      const sh = analyzeRequest([{ role: "user", content: p }], undefined, undefined, undefined, { difficultyMode: "shadow" });
      expect(sh.difficulty?.band).toBe(difficultyBand(off));
      expect(sh.difficulty?.legacyBand).toBe(difficultyBand(off));
      expect(sh.difficulty?.v2Band).toBe(difficultyV2(p).band);
      expect(sh.tokenEstimate).toEqual(off.tokenEstimate);

      const rOff = route(req(p), { models: POOL, quality: emptyQualityTable() });
      const rSh = route(req(p), { models: POOL, quality: emptyQualityTable(), difficultyMode: "shadow" });
      expect(rSh.decision?.selected.candidate.modelId).toBe(rOff.decision?.selected.candidate.modelId);
      expect(rSh.decision?.quality?.band).toBe(rOff.decision?.quality?.band);
      expect(rSh.decision?.quality?.difficulty).toMatchObject({ mode: "shadow", v2Band: difficultyV2(p).band });
      expect(rOff.decision?.quality?.difficulty).toBeUndefined();
    }
  });

  it("on: routing uses the v2 band", () => {
    for (const p of PROMPTS) {
      const on = analyzeRequest([{ role: "user", content: p }], undefined, undefined, undefined, { difficultyMode: "on" });
      expect(difficultyBand(on)).toBe(difficultyV2(p).band);
      const r = route(req(p), { models: POOL, quality: emptyQualityTable(), difficultyMode: "on" });
      expect(r.decision?.quality?.band).toBe(difficultyV2(p).band);
    }
  });

  it("on: a classifier difficulty hint keeps priority", () => {
    const a = analyzeRequest([{ role: "user", content: PROMPTS[1] }], undefined, undefined, 0.1, { difficultyMode: "on" });
    expect(a.difficulty?.band).toBe("easy");
    expect(a.difficulty?.legacyBand).toBe("easy");
  });

  it("reads ROUTING_DIFFICULTY_MODE when no override is given", () => {
    process.env.ROUTING_DIFFICULTY_MODE = "shadow";
    expect(analyzeRequest([{ role: "user", content: PROMPTS[0] }]).difficulty?.mode).toBe("shadow");
  });
});
