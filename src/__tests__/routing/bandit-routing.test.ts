/**
 * Attentra — Self-tuning router (step 5) wired into routing.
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

import { routeWithDatabase } from "@/lib/routing/router";
import { emptyQualityTable, liveKey } from "@/lib/routing/quality";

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

const req = (content: string, requestId?: string): RoutingRequest => ({
  messages: [{ role: "user", content }],
  ...(requestId ? { metadata: { requestId } } : {}),
});

const PROMPTS = [
  "Hi! How are you today?",
  "Write a TypeScript function that merges two sorted arrays and explain its complexity.",
  "Analyze the trade-offs between eventual and strong consistency in distributed databases, " +
    "prove why CAP forces a choice under partitions, and design a step-by-step migration plan.",
];
const REQUESTS = PROMPTS.map((p, i) => req(p, `req-${i}`));
const POLICIES = ["balanced", "cost_optimized", "quality_first", "speed_first"];

function summary(r: Awaited<ReturnType<typeof routeWithDatabase>>) {
  return {
    selected: r.decision?.selected.candidate.modelIdentifier,
    fallbacks: r.decision?.fallbacks.map((f) => f.candidate.modelIdentifier),
    reason: r.decision?.reason,
  };
}

const ENV = ["ROUTING_QUALITY_MODE", "ROUTING_QUALITY_BAR", "ROUTING_BANDIT_MODE", "ROUTING_BANDIT_COST_WEIGHT", "ROUTING_BANDIT_MAX_EXPLORE"];

beforeEach(() => {
  mockLoad.mockResolvedValue({ candidates: POOL });
  mockLoadQuality.mockReset();
  mockLoadQuality.mockResolvedValue(emptyQualityTable());
  for (const k of ENV) delete process.env[k];
});

afterEach(() => {
  for (const k of ENV) delete process.env[k];
});

describe("bandit mode off", () => {
  it("routes exactly as before with quality mode off (snapshot taken on main)", async () => {
    for (const policy of POLICIES) {
      for (const r of REQUESTS) expect(summary(await routeWithDatabase(r, { policy }))).toMatchSnapshot();
    }
  });

  it("routes exactly as before with quality mode shadow (snapshot taken on main)", async () => {
    process.env.ROUTING_QUALITY_MODE = "shadow";
    for (const policy of POLICIES) {
      for (const r of REQUESTS) expect(summary(await routeWithDatabase(r, { policy }))).toMatchSnapshot();
    }
  });

  it("does not load the table or add a bandit field", async () => {
    process.env.ROUTING_BANDIT_MODE = "nope";
    const r = await routeWithDatabase(REQUESTS[1]);
    expect(r.decision?.bandit).toBeUndefined();
    expect(mockLoadQuality).not.toHaveBeenCalled();
  });

  it("an unavailable table behaves as off", async () => {
    const off = summary(await routeWithDatabase(REQUESTS[1]));
    process.env.ROUTING_BANDIT_MODE = "on";
    mockLoadQuality.mockResolvedValue({ ...emptyQualityTable(), unavailable: true });
    const r = await routeWithDatabase(REQUESTS[1]);
    expect(r.decision?.bandit).toBeUndefined();
    expect(summary(r)).toEqual(off);
  });
});

describe("bandit mode shadow", () => {
  it("keeps the selection, adds the sentence and the field (quality off)", async () => {
    const off = await routeWithDatabase(REQUESTS[1]);
    process.env.ROUTING_BANDIT_MODE = "shadow";
    const s = await routeWithDatabase(REQUESTS[1]);
    expect(mockLoadQuality).toHaveBeenCalled();
    expect(s.decision!.selected.candidate.modelId).toBe(off.decision!.selected.candidate.modelId);
    expect(s.decision!.fallbacks.map((f) => f.candidate.modelId)).toEqual(off.decision!.fallbacks.map((f) => f.candidate.modelId));
    expect(s.decision!.reason).toMatch(
      new RegExp("^" + off.decision!.reason.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") +
        " Bandit shadow: would pick \\S+ \\(mean \\d\\.\\d\\d, sample \\d\\.\\d\\d, explored: (yes|no)\\)\\."),
    );
    const b = s.decision!.bandit!;
    expect(b.mode).toBe("shadow");
    expect(b.arms).toHaveLength(POOL.length);
    expect(b.costWeight).toBe(0.3);
    expect(b.maxExplore).toBe(0.15);
    expect(s.decision!.quality).toBeUndefined();
  });

  it("keeps the Phase 4 pick when quality is on", async () => {
    process.env.ROUTING_QUALITY_MODE = "on";
    const q = await routeWithDatabase(REQUESTS[2], { policy: "quality_first" });
    process.env.ROUTING_BANDIT_MODE = "shadow";
    const s = await routeWithDatabase(REQUESTS[2], { policy: "quality_first" });
    expect(s.decision!.selected.candidate.modelId).toBe(q.decision!.selected.candidate.modelId);
    expect(s.decision!.quality).toBeDefined();
    expect(s.decision!.bandit).toBeDefined();
  });
});

describe("bandit mode on", () => {
  it("selects the bandit pick; fallbacks still include another provider", async () => {
    process.env.ROUTING_BANDIT_MODE = "on";
    for (const policy of POLICIES) {
      for (const r of REQUESTS) {
        const d = (await routeWithDatabase(r, { policy })).decision!;
        expect(d.selected.candidate.modelId).toBe(d.bandit!.pickedModelId);
        expect(d.fallbacks.map((f) => f.candidate.modelId)).not.toContain(d.selected.candidate.modelId);
        expect(d.fallbacks.some((f) => f.candidate.providerId !== d.selected.candidate.providerId)).toBe(true);
        expect(d.reason).toMatch(/Bandit: .*\((mean|.*)(exploration|best expected value)\)/);
      }
    }
  });

  it("the same request id gives the same pick", async () => {
    process.env.ROUTING_BANDIT_MODE = "on";
    process.env.ROUTING_BANDIT_MAX_EXPLORE = "1";
    for (let i = 0; i < 10; i++) {
      const r = req(PROMPTS[1], `same-${i}`);
      const a = (await routeWithDatabase(r)).decision!.bandit!;
      const b = (await routeWithDatabase(r)).decision!.bandit!;
      expect(b.pickedModelId).toBe(a.pickedModelId);
      expect(b.arms).toEqual(a.arms);
    }
  });

  it("a Google arm with many errored outcomes keeps its posterior", async () => {
    // The loader excludes errored rows, so 47 errors + 3 accepted answers
    // arrive as 3 live samples at 0.75. The posterior is the tier prior plus
    // those 3 successes; errors do not move it.
    const t = emptyQualityTable();
    t.live.set(liveKey(GEMINI.modelId, "GENERAL"), { meanQuality: 0.75, samples: 3 });
    mockLoadQuality.mockResolvedValue(t);
    process.env.ROUTING_BANDIT_MODE = "on";

    const d = (await routeWithDatabase(REQUESTS[0], { policy: "cost_optimized" })).decision!;
    expect(d.taskType).toBe("GENERAL");
    const arm = d.bandit!.arms.find((a) => a.modelId === GEMINI.modelId)!;
    // band easy: a = 0.8·10 + 0.75·3 = 10.25, b = 0.2·10 + 0.25·3 = 2.75
    expect(arm.a).toBe(10.25);
    expect(arm.b).toBe(2.75);
    const ids = [d.selected, ...d.fallbacks].map((s) => s.candidate.modelId);
    expect(ids).toContain(GEMINI.modelId);
  });
});

describe("explicit model", () => {
  it("ignores the bandit", async () => {
    process.env.ROUTING_BANDIT_MODE = "on";
    const r = await routeWithDatabase(REQUESTS[1], { model: "claude-heavy" });
    expect(r.decision!.selected.candidate.modelId).toBe(OPUS.modelId);
    expect(r.decision!.bandit).toBeUndefined();
  });
});
