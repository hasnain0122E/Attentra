import { describe, expect, it } from "vitest";

import {
  buildInsightWhere,
  parseInsightRange,
  parseSyntheticParam,
  readShadowDetails,
} from "@/lib/insights/queries";
import {
  computeDaily,
  computeProviderReliability,
  computeSavingsReport,
  computeShadowComparison,
  computeTaskBandMix,
  toCsv,
  type InsightRow,
} from "@/lib/insights/savings";

const FROM = new Date("2026-12-01T00:00:00Z");
const TO = new Date("2026-12-03T23:59:59Z");

function row(overrides: Partial<InsightRow> = {}): InsightRow {
  return {
    id: "req_1",
    createdAt: new Date("2026-12-01T10:00:00Z"),
    status: "SUCCESS",
    emptyResponse: false,
    actualCost: 0.001,
    baselineCost: 0.004,
    taskType: "CODING",
    band: "easy",
    modelId: "m-cheap",
    modelName: "Cheap",
    providerName: "openai",
    routedModelId: "m-cheap",
    outcome: null,
    attempts: [],
    ...overrides,
  };
}

describe("savings totals", () => {
  it("sums baseline minus actual over compared requests only", () => {
    const report = computeSavingsReport(
      [
        row({ id: "a" }),
        row({ id: "b", actualCost: 0.002, baselineCost: 0.004 }),
        // Failed: excluded from savings, counted in the error rate.
        row({ id: "c", status: "PROVIDER_ERROR", actualCost: null, baselineCost: null }),
        // Empty answer that still cost money: in actual cost, not in savings.
        row({ id: "d", emptyResponse: true, actualCost: 0.0005, baselineCost: 0.002 }),
        // No baseline configured: not compared.
        row({ id: "e", baselineCost: null }),
      ],
      FROM,
      TO,
    );

    expect(report.totals.requestCount).toBe(5);
    expect(report.totals.comparedCount).toBe(2);
    expect(report.totals.baselineCost).toBeCloseTo(0.008, 10);
    expect(report.totals.comparedActualCost).toBeCloseTo(0.003, 10);
    expect(report.totals.saved).toBeCloseTo(0.005, 10);
    expect(report.totals.savedPercentage).toBe(62.5);
    // Every recorded cost counts toward actual spend.
    expect(report.totals.actualCost).toBeCloseTo(0.0045, 10);
    expect(report.totals.answeredCount).toBe(3);
    expect(report.quality.errorRate).toBe(0.4);
  });

  it("handles an empty range without dividing by zero", () => {
    const report = computeSavingsReport([], FROM, TO);
    expect(report.totals).toMatchObject({
      requestCount: 0,
      comparedCount: 0,
      actualCost: 0,
      baselineCost: 0,
      saved: 0,
      savedPercentage: 0,
      answeredRate: 0,
    });
    expect(report.quality.costPerGoodAnswer).toBeNull();
    expect(report.quality.errorRate).toBe(0);
    expect(report.byModel).toEqual([]);
    expect(report.daily.map((d) => d.date)).toEqual(["2026-12-01", "2026-12-02", "2026-12-03"]);
    expect(report.daily.every((d) => d.actualCost === 0 && d.baselineCost === 0)).toBe(true);
  });

  it("reports negative savings honestly when routing cost more", () => {
    const report = computeSavingsReport([row({ actualCost: 0.005, baselineCost: 0.004 })], FROM, TO);
    expect(report.totals.saved).toBeCloseTo(-0.001, 10);
    expect(report.totals.savedPercentage).toBe(-25);
  });
});

describe("quality rates and cost per good answer", () => {
  it("counts thumbs, fallbacks, cut-offs and good answers", () => {
    const outcome = { rating: null, errored: false, fallbackUsed: false, truncated: false, contentFiltered: false, regenerated: false };
    const a = (n: number, modelId: string, success: boolean, errorCode: string | null = null) => ({
      attemptNumber: n,
      modelId,
      providerName: "openai",
      success,
      errorCode,
    });
    const rows = [
      row({ id: "up", outcome: { ...outcome, rating: 1 }, attempts: [a(1, "m-cheap", true)] }),
      row({ id: "down", outcome: { ...outcome, rating: -1 }, attempts: [a(1, "m-cheap", true)] }),
      row({ id: "cut", outcome: { ...outcome, truncated: true }, attempts: [a(1, "m-cheap", true)] }),
      // Fallback: a second model answered after the first one failed.
      row({ id: "fb", attempts: [a(1, "m-cheap", false, "EMPTY_RESPONSE"), a(2, "m-big", true)] }),
      // Retry on the same model is not a fallback.
      row({ id: "retry", attempts: [a(1, "m-cheap", false, "EMPTY_RESPONSE"), a(2, "m-cheap", true)] }),
      // Old request: served ≠ routed but no attempt log → unknown, not a fallback.
      row({ id: "old", routedModelId: "m-other", outcome: { ...outcome, fallbackUsed: true } }),
      row({ id: "fail", status: "FAILED", actualCost: null, baselineCost: null, attempts: [a(1, "m-cheap", false)] }),
    ];
    const { quality } = computeSavingsReport(rows, FROM, TO);

    expect(quality.thumbsUp).toBe(1);
    expect(quality.thumbsDown).toBe(1);
    expect(quality.thumbsUpRate).toBe(0.5);
    expect(quality.withAttempts).toBe(6);
    expect(quality.fallbacks).toBe(1);
    expect(quality.fallbackUnknown).toBe(1);
    expect(quality.fallbackRate).toBeCloseTo(1 / 6, 4);
    expect(quality.emptyAnswerRate).toBeCloseTo(2 / 6, 4);
    expect(quality.truncatedRate).toBeCloseTo(1 / 7, 4);
    expect(quality.errorRate).toBeCloseTo(1 / 7, 4);
    // Good (≥ 0.75): up, fb, retry, old (accepted). Not: down, cut (0.4), fail.
    expect(quality.goodAnswers).toBe(4);
    expect(quality.costPerGoodAnswer).toBeCloseTo(0.006 / 4, 8);
  });

  it("marks requests without attempt rows as unknown in the CSV", () => {
    const csv = toCsv([row({ attempts: [] })]);
    expect(csv.trim().split(/\r?\n/)[1]).toContain(",unknown,");
  });
});

describe("mixes and daily series", () => {
  it("shares requests and cost per model and provider", () => {
    const report = computeSavingsReport(
      [
        row({ id: "1" }),
        row({ id: "2" }),
        row({ id: "3", modelId: "m-big", modelName: "Big", providerName: "anthropic", actualCost: 0.008 }),
        row({ id: "4", status: "FAILED", modelId: null, modelName: null, providerName: null, actualCost: null }),
      ],
      FROM,
      TO,
    );
    expect(report.byModel.map((m) => [m.label, m.requests, m.requestShare])).toEqual([
      ["Cheap", 2, 0.6667],
      ["Big", 1, 0.3333],
    ]);
    expect(report.byProvider.find((p) => p.key === "anthropic")?.costShare).toBe(0.8);
  });

  it("buckets compared cost by UTC day and ignores rows outside the range", () => {
    const daily = computeDaily(
      [
        row({ id: "1", createdAt: new Date("2026-12-02T23:30:00Z") }),
        row({ id: "2", createdAt: new Date("2026-12-02T01:00:00Z"), status: "FAILED" }),
        row({ id: "3", createdAt: new Date("2026-11-30T12:00:00Z") }),
      ],
      FROM,
      TO,
    );
    const dec2 = daily.find((d) => d.date === "2026-12-02")!;
    expect(dec2.requests).toBe(2);
    expect(dec2.actualCost).toBeCloseTo(0.001, 10);
    expect(dec2.baselineCost).toBeCloseTo(0.004, 10);
    expect(daily).toHaveLength(3);
  });
});

describe("admin breakdowns", () => {
  it("computes provider reliability from attempts", () => {
    const rel = computeProviderReliability([
      row({
        attempts: [
          { providerName: "google", success: false, errorCode: "EMPTY_RESPONSE" },
          { providerName: "openai", success: true, errorCode: null },
        ],
      }),
      row({ attempts: [{ providerName: "google", success: true, errorCode: null }] }),
    ]);
    expect(rel.find((r) => r.provider === "google")).toMatchObject({ attempts: 2, failed: 1, empty: 1, emptyRate: 0.5 });
  });

  it("compares shadow picks with what was served", () => {
    const shadow = computeShadowComparison([
      row({ banditPickModelId: "m-cheap", difficultyLegacyBand: "easy", difficultyV2Band: "medium" }),
      row({ banditPickModelId: "m-big", difficultyLegacyBand: "hard", difficultyV2Band: "hard" }),
      row({}),
    ]);
    expect(shadow).toMatchObject({ banditCompared: 2, banditDiffers: 1, difficultyCompared: 2, difficultyDiffers: 1 });
  });

  it("groups model mix by task type and band", () => {
    const mix = computeTaskBandMix([row(), row({ modelName: "Big", modelId: "m-big" }), row({ band: "hard" })]);
    expect(mix.find((m) => m.band === "easy")?.models).toEqual([
      { label: "Cheap", requests: 1, share: 0.5 },
      { label: "Big", requests: 1, share: 0.5 },
    ]);
  });

  it("reads shadow details from the decision JSON", () => {
    expect(
      readShadowDetails({
        scored: [],
        bandit: { pickedModelId: "m-x" },
        quality: { difficulty: { legacyBand: "easy", v2Band: "hard" } },
      }),
    ).toEqual({ banditPickModelId: "m-x", difficultyLegacyBand: "easy", difficultyV2Band: "hard" });
    expect(readShadowDetails(null)).toEqual({ banditPickModelId: null, difficultyLegacyBand: null, difficultyV2Band: null });
  });
});

describe("csv export", () => {
  it("writes one line per request and neutralises formulas", () => {
    const csv = toCsv([row({ id: "=HYPERLINK(1)", taskType: "a,b" })]);
    const [header, line] = csv.trim().split("\n");
    expect(header.split(",")).toContain("counted_in_savings");
    expect(line).toContain("'=HYPERLINK(1)");
    expect(line).toContain('"a,b"');
    expect(line).toContain(",yes,");
  });
});

describe("range and synthetic filters", () => {
  const now = new Date("2026-12-09T12:00:00Z");

  it("defaults to 30 days and accepts presets", () => {
    const r = parseInsightRange(new URLSearchParams(), now);
    expect(r.success && (r.range.to.getTime() - r.range.from.getTime()) / 86_400_000).toBe(30);
    const seven = parseInsightRange(new URLSearchParams("days=7"), now);
    expect(seven.success && seven.range.from.toISOString()).toBe("2026-12-02T12:00:00.000Z");
    expect(parseInsightRange(new URLSearchParams("days=12"), now).success).toBe(false);
  });

  it("covers the whole 'to' day and rejects bad ranges", () => {
    const r = parseInsightRange(new URLSearchParams("from=2026-12-01&to=2026-12-03"), now);
    expect(r.success && r.range.to.toISOString()).toBe("2026-12-03T23:59:59.999Z");
    expect(parseInsightRange(new URLSearchParams("from=2026-12-05&to=2026-12-01"), now).success).toBe(false);
    expect(parseInsightRange(new URLSearchParams("from=nope"), now).success).toBe(false);
    expect(parseInsightRange(new URLSearchParams("from=2024-01-01&to=2026-01-01"), now).success).toBe(false);
  });

  it("excludes synthetic rows by default and scopes by owner", () => {
    expect(parseSyntheticParam(null)).toBe("exclude");
    expect(parseSyntheticParam("bogus")).toBe("exclude");
    const range = { from: now, to: now };

    const business = buildInsightWhere({ kind: "business", businessId: "biz_1" }, range, "exclude");
    expect(business.businessId).toBe("biz_1");
    expect(business.NOT).toEqual({ id: { startsWith: "syn_" } });

    const consumer = buildInsightWhere({ kind: "consumer", userId: "u_1" }, range, "include");
    expect(consumer).toMatchObject({ userId: "u_1", businessId: null });
    expect(consumer.NOT).toBeUndefined();

    const only = buildInsightWhere({ kind: "platform" }, range, "only");
    expect(only.id).toEqual({ startsWith: "syn_" });
    expect(only.businessId).toBeUndefined();
  });
});
