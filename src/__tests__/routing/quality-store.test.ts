/**
 * Attentra — Quality table loader (step 4), mocked Prisma.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockQueryRaw, mockFindMany } = vi.hoisted(() => ({
  mockQueryRaw: vi.fn(),
  mockFindMany: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    $queryRawUnsafe: mockQueryRaw,
    modelQualityPrior: { findMany: mockFindMany },
  },
}));

import {
  CACHE_TTL_MS,
  LIVE_BAND_QUALITY_SQL,
  LIVE_QUALITY_SQL,
  QUALITY_SQL_CASE,
  loadQualityTable,
  resetQualityTableCache,
  ruleQuality,
} from "@/lib/routing/quality-store";
import { computeOutcomeQuality } from "@/lib/outcomes/signals";

beforeEach(() => {
  resetQualityTableCache();
  mockQueryRaw.mockReset();
  mockFindMany.mockReset();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("SQL quality CASE matches computeOutcomeQuality", () => {
  it("agrees on every non-errored signal combination", () => {
    for (const rating of [1, -1, null] as const) {
      for (const regenerated of [false, true]) {
        for (const contentFiltered of [false, true]) {
          for (const truncated of [false, true]) {
            const row = { rating, regenerated, contentFiltered, truncated };
            expect(ruleQuality(row)).toBe(
              computeOutcomeQuality({ ...row, errored: false, fallbackUsed: false }),
            );
          }
        }
      }
    }
  });

  it("the SQL CASE is built from the same rules and excludes errored rows", () => {
    expect(QUALITY_SQL_CASE).toBe(
      'CASE WHEN "rating" = 1 THEN 1 WHEN "rating" = -1 THEN 0 WHEN "regenerated" THEN 0.2 ' +
        'WHEN "contentFiltered" THEN 0.3 WHEN "truncated" THEN 0.4 ELSE 0.75 END',
    );
    expect(LIVE_QUALITY_SQL).toContain('"errored" = false');
    expect(LIVE_QUALITY_SQL).toContain('"executedModelId" IS NOT NULL');
  });
});

describe("band-level live evidence (step 5)", () => {
  it("the band SQL groups by complexity and excludes errored rows", () => {
    expect(LIVE_BAND_QUALITY_SQL).toContain('GROUP BY "executedModelId", "taskType", "complexity"');
    expect(LIVE_BAND_QUALITY_SQL).toContain('"errored" = false');
    expect(LIVE_BAND_QUALITY_SQL).toContain(QUALITY_SQL_CASE);
  });

  it("maps LOW/MEDIUM/HIGH to easy/medium/hard", async () => {
    mockFindMany.mockResolvedValue([]);
    mockQueryRaw
      .mockResolvedValueOnce([{ modelId: "m1", taskType: "CODING", samples: 30, meanQuality: 0.7 }])
      .mockResolvedValueOnce([
        { modelId: "m1", taskType: "CODING", complexity: "LOW", samples: 12, meanQuality: 0.9 },
        { modelId: "m1", taskType: "CODING", complexity: "HIGH", samples: 18, meanQuality: "0.5" },
        { modelId: "m1", taskType: "CODING", complexity: null, samples: 5, meanQuality: 0.1 },
      ]);

    const t = await loadQualityTable(2_000_000);
    expect([...t.live]).toEqual([["m1|CODING", { meanQuality: 0.7, samples: 30 }]]);
    expect([...t.liveBand]).toEqual([
      ["m1|CODING|easy", { meanQuality: 0.9, samples: 12 }],
      ["m1|CODING|hard", { meanQuality: 0.5, samples: 18 }],
    ]);
  });
});

describe("loadQualityTable", () => {
  it("builds priors and live maps", async () => {
    mockFindMany.mockResolvedValue([
      { modelId: "m1", taskType: "chat", difficulty: "easy", samples: 4, passRate: 0.75 },
      { modelId: "m1", taskType: "chat", difficulty: "bogus", samples: 4, passRate: 0.75 },
    ]);
    mockQueryRaw.mockResolvedValue([
      { modelId: "m1", taskType: "chat", samples: BigInt(12), meanQuality: "0.8" },
      { modelId: "m2", taskType: "chat", samples: 3, meanQuality: null },
    ]);

    const t = await loadQualityTable(1_000_000);
    expect(t.unavailable).toBeUndefined();
    expect([...t.priors]).toEqual([["m1|chat|easy", { passRate: 0.75, samples: 4 }]]);
    expect([...t.live]).toEqual([["m1|chat", { meanQuality: 0.8, samples: 12 }]]);
  });

  it("returns empty maps flagged unavailable on error, without throwing", async () => {
    mockFindMany.mockRejectedValue(new Error("db down"));
    mockQueryRaw.mockResolvedValue([]);

    const t = await loadQualityTable(1_000_000);
    expect(t.priors.size).toBe(0);
    expect(t.live.size).toBe(0);
    expect(t.unavailable).toBe(true);
  });

  it("caches for the TTL", async () => {
    mockFindMany.mockResolvedValue([]);
    mockQueryRaw.mockResolvedValue([]);

    const a = await loadQualityTable(1_000_000);
    const b = await loadQualityTable(1_000_000 + CACHE_TTL_MS - 1);
    expect(b).toBe(a);
    expect(mockFindMany).toHaveBeenCalledTimes(1);

    await loadQualityTable(1_000_000 + CACHE_TTL_MS);
    expect(mockFindMany).toHaveBeenCalledTimes(2);
  });
});
