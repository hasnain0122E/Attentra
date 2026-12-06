import { describe, expect, it } from "vitest";

import {
  computeOutcomeQuality,
  deriveImplicitSignals,
  IMPLICIT_QUALITY,
  parseRating,
} from "@/lib/outcomes";

const ok = { success: true };
const fail = { success: false };

const base = {
  errored: false,
  fallbackUsed: false,
  truncated: false,
  contentFiltered: false,
  regenerated: false,
};

describe("deriveImplicitSignals", () => {
  it("clean success has no flags", () => {
    expect(
      deriveImplicitSignals({ success: true, finishReason: "stop", executionAttempts: [ok] }),
    ).toEqual({ errored: false, fallbackUsed: false, truncated: false, contentFiltered: false });
  });

  it("detects fallback from attempts or fallback metadata", () => {
    expect(
      deriveImplicitSignals({ success: true, executionAttempts: [fail, ok] }).fallbackUsed,
    ).toBe(true);
    expect(
      deriveImplicitSignals({ success: true, fallback: { used: true }, executionAttempts: [ok] }).fallbackUsed,
    ).toBe(true);
  });

  it("detects truncation across provider vocabularies", () => {
    for (const reason of ["length", "max_tokens", "MAX_TOKENS"]) {
      expect(
        deriveImplicitSignals({ success: true, finishReason: reason, executionAttempts: [ok] }).truncated,
      ).toBe(true);
    }
  });

  it("detects content filtering", () => {
    expect(
      deriveImplicitSignals({ success: true, finishReason: "SAFETY", executionAttempts: [ok] }).contentFiltered,
    ).toBe(true);
  });

  it("marks total failure as errored and not truncated", () => {
    const s = deriveImplicitSignals({ success: false, finishReason: "length", executionAttempts: [fail, fail] });
    expect(s.errored).toBe(true);
    expect(s.truncated).toBe(false);
  });
});

describe("computeOutcomeQuality", () => {
  it("explicit rating overrides every implicit signal", () => {
    expect(computeOutcomeQuality({ ...base, errored: true, rating: 1 })).toBe(1);
    expect(computeOutcomeQuality({ ...base, rating: -1 })).toBe(0);
  });

  it("orders implicit outcomes from worst to best", () => {
    const errored = computeOutcomeQuality({ ...base, errored: true });
    const regenerated = computeOutcomeQuality({ ...base, regenerated: true });
    const filtered = computeOutcomeQuality({ ...base, contentFiltered: true });
    const truncated = computeOutcomeQuality({ ...base, truncated: true });
    const accepted = computeOutcomeQuality(base);
    expect(errored).toBeLessThan(regenerated);
    expect(regenerated).toBeLessThan(filtered);
    expect(filtered).toBeLessThan(truncated);
    expect(truncated).toBeLessThan(accepted);
    expect(accepted).toBe(IMPLICIT_QUALITY.accepted);
  });

  it("does not penalize the executed model for a fallback", () => {
    expect(computeOutcomeQuality({ ...base, fallbackUsed: true })).toBe(IMPLICIT_QUALITY.accepted);
  });
});

describe("parseRating", () => {
  it("accepts up/down, 1/-1, true/false", () => {
    expect(parseRating("up")).toBe(1);
    expect(parseRating(1)).toBe(1);
    expect(parseRating(true)).toBe(1);
    expect(parseRating("down")).toBe(-1);
    expect(parseRating(-1)).toBe(-1);
    expect(parseRating(false)).toBe(-1);
  });

  it("rejects anything else", () => {
    for (const v of ["UP", 0, 2, null, undefined, "", {}]) {
      expect(parseRating(v)).toBeNull();
    }
  });
});

describe("empty answers (step 8)", () => {
  const ok = { success: true };
  it("an empty final answer is errored, never accepted or truncated", () => {
    for (const finishReason of ["length", "stop", "max_tokens"]) {
      const s = deriveImplicitSignals({ success: true, content: "  ", finishReason, executionAttempts: [ok] });
      expect(s).toMatchObject({ errored: true, truncated: false, contentFiltered: false });
      expect(computeOutcomeQuality({ ...s, regenerated: false })).toBe(0);
    }
  });

  it("a non-empty answer cut at the limit stays truncated (0.4)", () => {
    const s = deriveImplicitSignals({ success: true, content: "partial", finishReason: "length", executionAttempts: [ok] });
    expect(s).toMatchObject({ errored: false, truncated: true });
    expect(computeOutcomeQuality({ ...s, regenerated: false })).toBe(0.4);
  });

  it("an orchestrator EMPTY_RESPONSE failure is errored", () => {
    const s = deriveImplicitSignals({ success: false, executionAttempts: [{ success: false }, { success: false }] });
    expect(s.errored).toBe(true);
  });
});
