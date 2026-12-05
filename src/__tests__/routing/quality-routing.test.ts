/**
 * Attentra — Quality predictor (step 4) wired into routing.
 *
 * Candidate loading and the quality table loader are mocked; the real
 * routing pipeline runs.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ModelCandidate, RoutingRequest } from "@/lib/routing/types";

const { mockLoad, mockLoadQuality } = vi.hoisted(() => ({
  mockLoad: vi.fn(),
  mockLoadQuality: vi.fn(),
}));

vi.mock("@/lib/routing/database", () => ({ loadRoutingCandidates: mockLoad }));
vi.mock("@/lib/routing/quality-store", () => ({ loadQualityTable: mockLoadQuality }));

import { route, routeWithDatabase } from "@/lib/routing/router";
import { emptyQualityTable, liveKey, priorKey, type QualityTable } from "@/lib/routing/quality";

function candidate(
  providerId: string,
  modelIdentifier: string,
  tier: string,
  inputPricePer1k: number,
  expectedLatencyMs: number,
): ModelCandidate {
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
    expectedLatencyMs,
    active: true,
  };
}

const GEMINI = candidate("google", "gemini-flash", "LIGHT", 0.0001, 400);
const MINI = candidate("openai", "gpt-mini", "LIGHT", 0.00015, 500);
const GPT = candidate("openai", "gpt-big", "HEAVY", 0.0025, 900);
const SONNET = candidate("anthropic", "claude-mid", "MID", 0.003, 1000);
const OPUS = candidate("anthropic", "claude-heavy", "HEAVY", 0.015, 1500);
const POOL = [GEMINI, MINI, GPT, SONNET, OPUS];

const req = (content: string): RoutingRequest => ({ messages: [{ role: "user", content }] });

const REQUESTS = [
  req("Hi! How are you today?"),
  req("Write a TypeScript function that merges two sorted arrays and explain its complexity."),
  req(
    "Analyze the trade-offs between eventual and strong consistency in distributed databases, " +
      "prove why CAP forces a choice under partitions, and design a step-by-step migration plan.",
  ),
];

function summary(r: Awaited<ReturnType<typeof routeWithDatabase>>) {
  return {
    selected: r.decision?.selected.candidate.modelIdentifier,
    fallbacks: r.decision?.fallbacks.map((f) => f.candidate.modelIdentifier),
    reason: r.decision?.reason,
  };
}

beforeEach(() => {
  mockLoad.mockResolvedValue({ candidates: POOL });
  mockLoadQuality.mockResolvedValue(emptyQualityTable());
  delete process.env.ROUTING_QUALITY_MODE;
  delete process.env.ROUTING_QUALITY_BAR;
});

afterEach(() => {
  delete process.env.ROUTING_QUALITY_MODE;
  delete process.env.ROUTING_QUALITY_BAR;
});

describe("mode off", () => {
  it("routes exactly as before (snapshot taken on main)", async () => {
    for (const policy of ["balanced", "cost_optimized", "quality_first"]) {
      for (const r of REQUESTS) {
        const result = await routeWithDatabase(r, { policy });
        expect(summary(result)).toMatchSnapshot();
      }
    }
  });

  it("unknown mode values behave as off and never load the table", async () => {
    process.env.ROUTING_QUALITY_MODE = "maybe";
    const result = await routeWithDatabase(REQUESTS[1]);
    expect(result.decision?.quality).toBeUndefined();
    expect(result.decision?.reason).not.toContain("Quality");
    expect(mockLoadQuality).not.toHaveBeenCalled();
  });

  it("a failed table load (unavailable) behaves as off", async () => {
    process.env.ROUTING_QUALITY_MODE = "on";
    const off = summary(await routeWithDatabase(REQUESTS[1]));
    mockLoadQuality.mockResolvedValue({ ...emptyQualityTable(), unavailable: true });
    const result = await routeWithDatabase(REQUESTS[1]);
    expect(result.decision?.quality).toBeUndefined();
    delete process.env.ROUTING_QUALITY_MODE;
    expect(summary(result)).toEqual(summary(await routeWithDatabase(REQUESTS[1])));
    expect(off.selected).toBeDefined();
  });
});

describe("mode shadow", () => {
  it("keeps selected and fallbacks, adds one sentence and the quality field", async () => {
    const off = await routeWithDatabase(REQUESTS[1], { policy: "quality_first" });
    process.env.ROUTING_QUALITY_MODE = "shadow";
    const shadow = await routeWithDatabase(REQUESTS[1], { policy: "quality_first" });

    expect(shadow.decision!.selected.candidate.modelId).toBe(off.decision!.selected.candidate.modelId);
    expect(shadow.decision!.fallbacks.map((f) => f.candidate.modelId)).toEqual(
      off.decision!.fallbacks.map((f) => f.candidate.modelId),
    );
    expect(shadow.decision!.reason.startsWith(off.decision!.reason + " Quality shadow: would pick ")).toBe(true);
    expect(shadow.decision!.reason).toContain("tier prior only");

    const q = shadow.decision!.quality!;
    expect(q.mode).toBe("shadow");
    expect(q.bar).toBe(0.85);
    expect(q.predictions).toHaveLength(POOL.length);
    expect(q.predictions.every((p) => p.sources[0] === "tier")).toBe(true);
  });
});

describe("mode on", () => {
  function table(): QualityTable {
    const t = emptyQualityTable();
    // Eval evidence that the cheap gpt-mini passes reasoning on every band:
    // hard → (0.40·5 + 1·20) / 25 = 0.88 ≥ quality_first bar 0.85, while
    // gpt-big (HEAVY, no evidence) stays at its tier prior 0.75.
    for (const band of ["easy", "medium", "hard"] as const) {
      t.priors.set(priorKey(MINI.modelId, "REASONING", band), { passRate: 1, samples: 20 });
    }
    return t;
  }

  it("selects the cheapest qualified model; fallbacks still cross providers", async () => {
    const off = await routeWithDatabase(REQUESTS[2], { policy: "quality_first" });
    expect(off.decision!.taskType).toBe("REASONING");
    expect(off.decision!.selected.candidate.modelId).toBe(GPT.modelId);

    process.env.ROUTING_QUALITY_MODE = "on";
    mockLoadQuality.mockResolvedValue(table());
    const on = await routeWithDatabase(REQUESTS[2], { policy: "quality_first" });
    const d = on.decision!;
    const q = d.quality!;

    // The pick is the cheapest model with p ≥ bar.
    const passing = d.candidates.filter(
      (s) => q.predictions.find((p) => p.modelId === s.candidate.modelId)!.p >= q.bar,
    );
    expect(passing.length).toBeGreaterThan(0);
    const cheapest = [...passing].sort((a, b) => a.factors.projectedCost - b.factors.projectedCost)[0];
    expect(d.selected.candidate.modelId).toBe(cheapest.candidate.modelId);
    expect(q.pickedModelId).toBe(cheapest.candidate.modelId);
    expect(d.selected.candidate.modelId).toBe(MINI.modelId);
    expect(d.selected.factors.projectedCost).toBeLessThan(off.decision!.selected.factors.projectedCost);

    expect(d.fallbacks.map((f) => f.candidate.modelId)).not.toContain(d.selected.candidate.modelId);
    expect(d.fallbacks.some((f) => f.candidate.providerId !== d.selected.candidate.providerId)).toBe(true);
    expect(d.fallbacks.some((f) => f.candidate.providerId === "google")).toBe(true);
    expect(d.reason).toContain("Quality (");
  });

  it("a Google model with many errored outcomes keeps its quality and stays routable", async () => {
    // The loader excludes errored rows ("errored" = false in SQL), so a
    // Gemini model with 47 errors and 3 accepted answers arrives as live
    // evidence of 3 samples at 0.75 — the errors never lower it.
    const t = emptyQualityTable();
    t.live.set(liveKey(GEMINI.modelId, "GENERAL"), { meanQuality: 0.75, samples: 3 });
    process.env.ROUTING_QUALITY_MODE = "on";
    mockLoadQuality.mockResolvedValue(t);

    const r = await routeWithDatabase(REQUESTS[0], { policy: "cost_optimized" });
    const d = r.decision!;
    const gem = d.quality!.predictions.find((p) => p.modelId === GEMINI.modelId)!;
    if (d.taskType === "GENERAL") {
      // (0.8·5 + 0.75·3) / 8 = 0.78125
      expect(gem.p).toBe(0.7813);
      expect(gem.sources).toEqual(["tier", "live:3"]);
    }
    expect(gem.p).toBeGreaterThanOrEqual(0.65);
    const ids = [d.selected, ...d.fallbacks].map((s) => s.candidate.modelId);
    expect(ids).toContain(GEMINI.modelId);
  });

  it("route() accepts a quality table directly (eval use)", () => {
    const r = route(REQUESTS[2], { models: POOL, policy: "quality_first", quality: table() });
    expect(r.decision!.quality!.mode).toBe("on");
    expect(r.decision!.selected.candidate.modelId).toBe(MINI.modelId);
  });
});

describe("explicit model", () => {
  it("ignores the predictor", async () => {
    process.env.ROUTING_QUALITY_MODE = "on";
    const r = await routeWithDatabase(REQUESTS[1], { model: "claude-heavy" });
    expect(r.decision!.selected.candidate.modelId).toBe(OPUS.modelId);
    expect(r.decision!.quality).toBeUndefined();
    expect(r.decision!.reason).toMatch(/^Model explicitly requested/);
  });
});
