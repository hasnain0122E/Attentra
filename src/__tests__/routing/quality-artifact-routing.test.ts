/**
 * Attentra — Quality artifact (step 6) wired into routing.
 *
 * Candidates and Prisma are mocked; the real quality store, predictor,
 * bandit and routing pipeline run. Snapshots in "flag off" were recorded on
 * main before step 6 existed, with a quality-model artifact row present in
 * the mocked database, so they prove the flag-off path ignores it.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ModelCandidate, RoutingRequest } from "@/lib/routing/types";

const { mockLoad, mockPrisma } = vi.hoisted(() => ({
  mockLoad: vi.fn(),
  mockPrisma: {
    modelQualityPrior: { findMany: vi.fn() },
    routingArtifact: { findUnique: vi.fn() },
    $queryRawUnsafe: vi.fn(),
  },
}));

vi.mock("@/lib/routing/database", () => ({ loadRoutingCandidates: mockLoad }));
vi.mock("@/lib/prisma", () => ({ prisma: mockPrisma }));

import { routeWithDatabase } from "@/lib/routing/router";
import { resetQualityTableCache } from "@/lib/routing/quality-store";
import { loadQualityArtifact, parseQualityArtifact, resetQualityArtifactCache } from "@/lib/routing/quality-artifact";
import { emptyQualityTable, liveKey, predictQuality, priorKey } from "@/lib/routing/quality";
import { banditPosterior } from "@/lib/routing/bandit";

function candidate(providerId: string, modelIdentifier: string, tier: string, inputPricePer1k: number, expectedLatencyMs: number): ModelCandidate {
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

const POOL = [
  candidate("google", "gemini-flash", "LIGHT", 0.0001, 400),
  candidate("openai", "gpt-mini", "LIGHT", 0.00015, 500),
  candidate("openai", "gpt-big", "HEAVY", 0.0025, 900),
  candidate("anthropic", "claude-mid", "MID", 0.003, 1000),
  candidate("anthropic", "claude-heavy", "HEAVY", 0.015, 1500),
];

const PROMPTS = [
  "Hi! How are you today?",
  "Write a TypeScript function that merges two sorted arrays and explain its complexity.",
  "Analyze the trade-offs between eventual and strong consistency in distributed databases, " +
    "prove why CAP forces a choice under partitions, and design a step-by-step migration plan.",
];
const REQUESTS: RoutingRequest[] = PROMPTS.map((content, i) => ({
  messages: [{ role: "user", content }],
  metadata: { requestId: `req-${i}` },
}));
const POLICIES = ["balanced", "cost_optimized", "quality_first", "speed_first"];

// An artifact that would change every pick if it were used: it rates the
// cheapest model (Gemini) as excellent everywhere.
const TASKS = ["GENERAL", "CODING", "REASONING", "WRITING", "SUMMARIZATION", "TRANSLATION", "ANALYSIS", "EXTRACTION"];
const cells: Record<string, { p: number; n: number }> = {};
for (const t of TASKS) for (const b of ["easy", "medium", "hard"]) {
  cells[`db-gemini-flash|${t}|${b}`] = { p: 0.99, n: 50 };
  cells[`db-claude-heavy|${t}|${b}`] = { p: 0.05, n: 50 };
}
export const ARTIFACT_ROW = {
  name: "quality-model",
  version: 3,
  payload: { schema: 1, trainedAt: "2026-12-01T00:00:00Z", featureVersion: 1, cells, fallback: {} },
};

function summary(r: Awaited<ReturnType<typeof routeWithDatabase>>) {
  const d = r.decision as unknown as Record<string, unknown> | undefined;
  return {
    selected: r.decision?.selected.candidate.modelIdentifier,
    fallbacks: r.decision?.fallbacks.map((f) => f.candidate.modelIdentifier),
    reason: r.decision?.reason,
    quality: d?.quality,
    bandit: d?.bandit,
  };
}

const ENV = ["ROUTING_QUALITY_MODE", "ROUTING_QUALITY_BAR", "ROUTING_BANDIT_MODE", "ROUTING_BANDIT_COST_WEIGHT", "ROUTING_BANDIT_MAX_EXPLORE", "ROUTING_QUALITY_ARTIFACT"];

beforeEach(() => {
  resetQualityTableCache();
  resetQualityArtifactCache();
  mockPrisma.routingArtifact.findUnique.mockReset();
  mockLoad.mockResolvedValue({ candidates: POOL });
  mockPrisma.modelQualityPrior.findMany.mockResolvedValue([
    { modelId: "db-gpt-mini", taskType: "CODING", difficulty: "medium", samples: 8, passRate: 0.5 },
  ]);
  mockPrisma.$queryRawUnsafe.mockResolvedValue([]);
  mockPrisma.routingArtifact.findUnique.mockResolvedValue(ARTIFACT_ROW);
  for (const k of ENV) delete process.env[k];
});

afterEach(() => {
  for (const k of ENV) delete process.env[k];
});

describe("ROUTING_QUALITY_ARTIFACT off (snapshots recorded on main)", () => {
  for (const [label, env] of [
    ["quality on", { ROUTING_QUALITY_MODE: "on" }],
    ["quality shadow", { ROUTING_QUALITY_MODE: "shadow" }],
    ["bandit shadow", { ROUTING_BANDIT_MODE: "shadow" }],
  ] as const) {
    it(`${label}: routes exactly as before`, async () => {
      Object.assign(process.env, env, { ROUTING_QUALITY_ARTIFACT: "off" });
      for (const policy of POLICIES) {
        for (const r of REQUESTS) {
          resetQualityTableCache();
          expect(summary(await routeWithDatabase(r, { policy }))).toMatchSnapshot();
        }
      }
    });
  }
});

describe("ROUTING_QUALITY_ARTIFACT on", () => {
  it("uses the artifact prior and tags the version in sources", async () => {
    Object.assign(process.env, { ROUTING_QUALITY_MODE: "on", ROUTING_QUALITY_ARTIFACT: "on" });
    resetQualityArtifactCache();
    const r = await routeWithDatabase(REQUESTS[2], { policy: "quality_first" });
    // Gemini (unpaid key, still routable) is rated 0.99 by the artifact.
    expect(r.decision?.selected.candidate.modelIdentifier).toBe("gemini-flash");
    expect(JSON.stringify(summary(r).quality)).toContain("artifact:v3");
  });

  it("an invalid artifact is ignored (same as off)", async () => {
    const bad = { ...ARTIFACT_ROW, payload: { ...ARTIFACT_ROW.payload, cells: { "db-gemini-flash|GENERAL|easy": { p: 1.5, n: 3 } } } };
    for (const row of [bad, { ...ARTIFACT_ROW, payload: { ...ARTIFACT_ROW.payload, schema: 2 } }, null]) {
      mockPrisma.routingArtifact.findUnique.mockResolvedValue(row);
      process.env.ROUTING_QUALITY_MODE = "on";
      process.env.ROUTING_QUALITY_ARTIFACT = "off";
      resetQualityTableCache();
      const off = summary(await routeWithDatabase(REQUESTS[2], { policy: "quality_first" }));
      process.env.ROUTING_QUALITY_ARTIFACT = "on";
      resetQualityTableCache();
      resetQualityArtifactCache();
      expect(summary(await routeWithDatabase(REQUESTS[2], { policy: "quality_first" }))).toEqual(off);
    }
  });

  it("a database error is ignored", async () => {
    mockPrisma.routingArtifact.findUnique.mockRejectedValue(new Error("down"));
    resetQualityArtifactCache();
    expect(await loadQualityArtifact()).toBeNull();
  });
});

describe("loadQualityArtifact", () => {
  it("caches for 10 minutes", async () => {
    resetQualityArtifactCache();
    const t0 = 1_000_000;
    expect((await loadQualityArtifact(t0))?.version).toBe(3);
    await loadQualityArtifact(t0 + 9 * 60_000);
    expect(mockPrisma.routingArtifact.findUnique).toHaveBeenCalledTimes(1);
    await loadQualityArtifact(t0 + 10 * 60_000);
    expect(mockPrisma.routingArtifact.findUnique).toHaveBeenCalledTimes(2);
  });

  it("validates schema, p range and keys", () => {
    expect(parseQualityArtifact(ARTIFACT_ROW)?.cells.size).toBe(48);
    expect(parseQualityArtifact({ version: 1, payload: { schema: 1, cells: { "a|b|c": { p: -0.1, n: 1 } } } })).toBeNull();
    expect(parseQualityArtifact({ version: 1, payload: { schema: 1, cells: { "a|b": { p: 0.5, n: 1 } } } })).toBeNull();
    expect(parseQualityArtifact({ version: 1, payload: { schema: 1, cells: { "a|b|c": { p: "x", n: 1 } } } })).toBeNull();
    expect(parseQualityArtifact({ version: 0, payload: { schema: 1, cells: {} } })).toBeNull();
    expect(parseQualityArtifact({ version: 1, payload: "nope" })).toBeNull();
  });
});

describe("predictQuality with an artifact", () => {
  const artifact = parseQualityArtifact({
    version: 7,
    payload: { schema: 1, cells: { "g|CODING|hard": { p: 0.9, n: 120 }, "m|CODING|hard": { p: 0.6, n: 10 } } },
  })!;

  it("uses the cell as prior with weight min(n, 50); eval prior is not added", () => {
    const t = { ...emptyQualityTable(), artifact };
    t.priors.set(priorKey("g", "CODING", "hard"), { passRate: 0, samples: 100 });
    expect(predictQuality({ modelId: "g", tier: "LIGHT" }, "CODING", "hard", t)).toEqual({ p: 0.9, samples: 0, sources: ["artifact:v7"] });
  });

  it("blends live evidence on top", () => {
    const t = { ...emptyQualityTable(), artifact };
    t.live.set(liveKey("m", "CODING"), { meanQuality: 0.9, samples: 10 });
    // (0.6·10 + 0.9·10) / 20
    expect(predictQuality({ modelId: "m", tier: "MID" }, "CODING", "hard", t)).toEqual({ p: 0.75, samples: 10, sources: ["artifact:v7", "live:10"] });
  });

  it("falls back to today's logic without a cell", () => {
    const t = emptyQualityTable();
    const today = predictQuality({ modelId: "x", tier: "MID" }, "CODING", "hard", t);
    expect(predictQuality({ modelId: "x", tier: "MID" }, "CODING", "hard", { ...t, artifact })).toEqual(today);
  });

  it("the bandit prior uses the artifact cell", () => {
    const t = { ...emptyQualityTable(), artifact };
    const { a, b } = banditPosterior({ modelId: "g", tier: "LIGHT" } as never, "CODING", "hard", t);
    expect(a).toBe(9);
    expect(b).toBe(1);
  });
});

describe("history rows", () => {
  it("only the row named exactly quality-model is loaded; quality-model@v3 never is", async () => {
    const history = { ...ARTIFACT_ROW, name: "quality-model@v3" };
    mockPrisma.routingArtifact.findUnique.mockImplementation(async ({ where }: { where: { name: string } }) =>
      where.name === "quality-model@v3" ? history : null,
    );
    expect(await loadQualityArtifact()).toBeNull();
    for (const [args] of mockPrisma.routingArtifact.findUnique.mock.calls) expect(args.where).toEqual({ name: "quality-model" });

    // Routing with the flag on then matches flag off.
    process.env.ROUTING_QUALITY_MODE = "on";
    process.env.ROUTING_QUALITY_ARTIFACT = "off";
    resetQualityTableCache();
    const off = summary(await routeWithDatabase(REQUESTS[2], { policy: "quality_first" }));
    process.env.ROUTING_QUALITY_ARTIFACT = "on";
    resetQualityTableCache();
    resetQualityArtifactCache();
    const on = summary(await routeWithDatabase(REQUESTS[2], { policy: "quality_first" }));
    expect(on).toEqual(off);
    expect(JSON.stringify(on)).not.toContain("artifact:");
  });
});
