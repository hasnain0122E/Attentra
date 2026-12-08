import { readFileSync } from "fs";
import path from "path";

import { describe, expect, it } from "vitest";

import {
  filterBySource,
  goldenCheck,
  isProxyLine,
  parseProxyFilter,
  priceTokens,
  proxyScoreToEval,
  resolveMappings,
  rowToResults,
  sourceCounts,
  sourceGuess,
  stratify,
  type ModelMapFile,
  type ProxyRow,
} from "@/lib/evals/proxy";
import { runCheck } from "@/lib/evals/checkers";

const rows = JSON.parse(readFileSync(path.join(__dirname, "fixtures", "proxy-rows.json"), "utf8")) as ProxyRow[];

const map: ModelMapFile = {
  catalogSnapshot: {
    models: [
      { modelId: "m-light", modelIdentifier: "light-1", providerId: "openai", tier: "LIGHT", inputPricePer1k: 0.001, outputPricePer1k: 0.002 },
      { modelId: "m-heavy", modelIdentifier: "heavy-1", providerId: "anthropic", tier: "HEAVY", inputPricePer1k: 0.01, outputPricePer1k: 0.05 },
    ],
  },
  mappings: [
    { proxySource: "fake", proxyModel: "fake-small", modelIdentifier: "light-1", mappingKind: "stand-in" },
    { proxySource: "fake", proxyModel: "fake-big", modelIdentifier: "heavy-1", mappingKind: "same-family" },
  ],
};

describe("proxy mapping", () => {
  it("maps 0–1 scores onto 1–5 with pass at s ≥ 0.75", () => {
    expect(proxyScoreToEval(0)).toBe(1);
    expect(proxyScoreToEval(1)).toBe(5);
    expect(proxyScoreToEval(0.75)).toBe(4);
    expect(proxyScoreToEval(0.7)).toBeLessThan(4);
    expect(proxyScoreToEval(2)).toBe(5);
  });

  it("guesses task and band from the source dataset", () => {
    expect(sourceGuess("lighteval/MATH/all", "Level 1")).toEqual({ task: "REASONING", band: "easy" });
    expect(sourceGuess("lighteval/MATH/all", "Level 3")).toEqual({ task: "REASONING", band: "medium" });
    expect(sourceGuess("lighteval/MATH/all", "Level 5")).toEqual({ task: "REASONING", band: "hard" });
    expect(sourceGuess("Idavidrein/gpqa/gpqa_extended")).toEqual({ task: "REASONING", band: "hard" });
    expect(sourceGuess("TAUR-Lab/MuSR/object_placements").band).toBe("medium");
    expect(sourceGuess("rungalileo/ragbench/cuad")).toEqual({ task: "EXTRACTION", band: "hard" });
    expect(sourceGuess("rungalileo/ragbench/finqa").task).toBe("ANALYSIS");
    expect(sourceGuess("openhermes/teknium")).toEqual({});
  });

  it("prices tokens at the mapped Attentra model's prices", () => {
    expect(priceTokens({ inputPricePer1k: 0.001, outputPricePer1k: 0.002 }, 1000, 500)).toBeCloseTo(0.002, 10);
    expect(priceTokens({ inputPricePer1k: 0.001, outputPricePer1k: 0.002 }, undefined, 5)).toBeUndefined();
  });

  it("turns one row into one result per mapped model, Attentra ids and proxy labels", () => {
    const mappings = resolveMappings(map, "fake");
    const out = rowToResults(rows[0], "fake", { task: "REASONING", band: "hard" }, mappings);
    expect(out).toHaveLength(2);
    const small = out.find((r) => r.proxyModel === "fake-small")!;
    const big = out.find((r) => r.proxyModel === "fake-big")!;
    expect(small).toMatchObject({ modelId: "m-light", providerId: "openai", tier: "LIGHT", success: true, score: 1, proxyScore: 0, source: "proxy:fake", mappingKind: "stand-in", split: "train", sourceTask: "REASONING", sourceBand: "hard" });
    expect(big).toMatchObject({ modelId: "m-heavy", score: 5, proxyScore: 1 });
    expect(big.costUsd).toBeCloseTo((20 / 1000) * 0.01 + (30 / 1000) * 0.05, 10);
    expect(small.itemId).toBe("fake:train:aaaaaaaaaaaaaaaa");
  });

  it("treats an empty or missing answer as a failed answer without a score", () => {
    const mappings = resolveMappings(map, "fake");
    const empty = rowToResults(rows[1], "fake", { task: "GENERAL", band: "medium" }, mappings).find((r) => r.proxyModel === "fake-small")!;
    expect(empty.success).toBe(false);
    expect(empty.errorCode).toBe("EMPTY_ANSWER");
    expect(empty.score).toBeUndefined();
    const missing = rowToResults(rows[2], "fake", { task: "REASONING", band: "hard" }, mappings).find((r) => r.proxyModel === "fake-big")!;
    expect(missing.success).toBe(false);
    // A model absent from the dataset gives no line at all.
    expect(rowToResults(rows[3], "fake", { task: "EXTRACTION", band: "hard" }, mappings)).toHaveLength(1);
  });

  it("refuses a mapping to a model that is not in the catalog", () => {
    expect(() => resolveMappings({ ...map, mappings: [{ proxySource: "fake", proxyModel: "x", modelIdentifier: "nope", mappingKind: "stand-in" }] }, "fake")).toThrow();
  });

  it("stratifies with a per-cell cap, seeded", () => {
    const items = Array.from({ length: 30 }, (_, i) => ({ id: i, task: i < 20 ? "CODING" : "GENERAL", band: "hard" }) as const);
    const a = stratify(items as never, 5, 1);
    const b = stratify(items as never, 5, 1);
    expect(a).toHaveLength(10);
    expect(a).toEqual(b);
    expect(stratify(items as never, 5, 2)).not.toEqual(a);
  });

  it("derives clean golden-answer checks", () => {
    const math = goldenCheck(rows[0]);
    expect(math).toEqual({ kind: "number", answer: 4, tolerance: 1e-6 });
    expect(runCheck(math!, rows[0].answers["fake-big"]!.response!).pass).toBe(true);
    expect(runCheck(math!, rows[0].answers["fake-small"]!.response!).pass).toBe(false);
    expect(goldenCheck(rows[1])).toEqual({ kind: "choice", answer: "B" });
    expect(goldenCheck(rows[2])).toEqual({ kind: "choice", answer: "D" });
    expect(goldenCheck(rows[3])).toBeUndefined();
  });
});

describe("keeping proxy data apart", () => {
  const lines = [{ source: "proxy:sprout" }, {}, { source: "proxy:sprout-checked" }, { source: "eval" }];

  it("filters include / exclude / only", () => {
    expect(filterBySource(lines, "include")).toHaveLength(4);
    expect(filterBySource(lines, "exclude")).toHaveLength(2);
    expect(filterBySource(lines, "only").every(isProxyLine)).toBe(true);
    expect(sourceCounts(lines)).toEqual({ "proxy:sprout": 1, eval: 2, "proxy:sprout-checked": 1 });
  });

  it("validates the --proxy flag", () => {
    expect(parseProxyFilter(undefined, "include")).toBe("include");
    expect(parseProxyFilter("only", "include")).toBe("only");
    expect(() => parseProxyFilter("maybe", "include")).toThrow();
  });
});
