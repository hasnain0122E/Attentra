import { describe, expect, it } from "vitest";

import { analyzeRequest } from "@/lib/routing/analyzer";
import { classifyComplexity, promptDifficultyScore } from "@/lib/routing/complexity";

const level = (content: string) =>
  analyzeRequest([{ role: "user", content }]).complexity.complexity;

describe("complexity: short prompts are no longer always LOW", () => {
  it("easy short prompts stay LOW", () => {
    for (const p of [
      "Hi",
      "Why is the sky blue?",
      "Write a poem about cats",
      "Write a function to reverse a string in JavaScript",
      "Translate hello to French",
    ]) {
      expect(level(p), p).toBe("LOW");
    }
  });

  it("hard short prompts reach at least MEDIUM", () => {
    for (const p of [
      "Prove that there are infinitely many primes, rigorously.",
      "Implement a thread-safe LRU cache in Java with O(1) get and put. Handle edge cases.",
      "Design a distributed rate limiter. Discuss trade-offs and fault tolerance.",
    ]) {
      expect(level(p), p).not.toBe("LOW");
    }
  });

  it("a short, very hard reasoning prompt can be HIGH", () => {
    const p =
      "Prove rigorously, step by step, the time complexity of this algorithm and derive the optimal bound. Consider edge cases and concurrency.";
    expect(level(p)).toBe("HIGH");
  });

  it("reports the difficulty signal when text is analyzed", () => {
    const r = analyzeRequest([{ role: "user", content: "Prove it rigorously" }]);
    expect(r.complexity.signals.difficultyScore).toBeGreaterThan(0);
  });

  it("callers without text keep the legacy structural score exactly", () => {
    const legacy = classifyComplexity(50, 1, "REASONING");
    expect(legacy.signals.difficultyScore).toBeUndefined();
    expect(legacy.complexity).toBe("LOW");
  });
});

describe("promptDifficultyScore", () => {
  it("is 0 for empty or plain text and capped at 1", () => {
    expect(promptDifficultyScore("")).toBe(0);
    expect(promptDifficultyScore("tell me a joke")).toBe(0);
    const everything =
      "Prove and derive rigorously step by step, optimize trade-offs, edge cases, thread-safe distributed architecture, big-O, security, theorem?\n" +
      "1. must do x\n2. must not do y\n3. ensure z?\n```code```\n\\frac{a}{b}";
    expect(promptDifficultyScore(everything)).toBe(1);
  });

  it("counts structure: code blocks, lists, several questions", () => {
    expect(promptDifficultyScore("fix this\n```\nx = 1\n```")).toBeGreaterThan(0);
    expect(promptDifficultyScore("- a\n- b\n- c")).toBeGreaterThan(0);
    expect(promptDifficultyScore("what? and why?")).toBeGreaterThan(0);
  });
});
