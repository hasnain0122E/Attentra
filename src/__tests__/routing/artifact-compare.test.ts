/**
 * Attentra — artifact:compare core (step 8). Pure: mocked table and artifact.
 */

import { describe, expect, it } from "vitest";

import {
  compareCase,
  compareTables,
  decisionToCase,
  renderCompare,
  summarize,
  type CompareCandidate,
  type CompareCase,
} from "@/lib/routing/artifact-compare";
import { emptyQualityTable, priorKey } from "@/lib/routing/quality";
import { parseQualityArtifact } from "@/lib/routing/quality-artifact";

const GEMINI: CompareCandidate = { modelId: "g", providerId: "google", modelIdentifier: "gemini-flash", tier: "LIGHT", projectedCost: 0.0001 };
const MINI: CompareCandidate = { modelId: "m", providerId: "openai", modelIdentifier: "gpt-mini", tier: "LIGHT", projectedCost: 0.0002 };
const SONNET: CompareCandidate = { modelId: "s", providerId: "anthropic", modelIdentifier: "claude-mid", tier: "MID", projectedCost: 0.003 };
const OPUS: CompareCandidate = { modelId: "o", providerId: "anthropic", modelIdentifier: "claude-heavy", tier: "HEAVY", projectedCost: 0.015 };

const artifact = (cells: Record<string, { p: number; n: number }>) =>
  parseQualityArtifact({ version: 2, payload: { schema: 1, cells } });

const kase = (taskType: string, band: CompareCase["band"], candidates = [GEMINI, MINI, SONNET, OPUS]): CompareCase => ({
  taskType,
  band,
  bar: 0.75,
  candidates,
});

describe("compareCase", () => {
  it("off ignores the artifact; on uses it through predictQuality", () => {
    // Tier prior for LIGHT/hard is 0.4, HEAVY/hard 0.75 → off picks Opus (cheapest ≥ 0.75).
    const a = artifact({ "g|CODING|hard": { p: 0.95, n: 50 } })!;
    const { off, on } = compareTables(emptyQualityTable(), a);
    expect(off.artifact).toBeUndefined();
    const r = compareCase(kase("CODING", "hard"), off, on);
    expect(r.off.modelId).toBe("o");
    expect(r.on.modelId).toBe("g");
    expect(r.artifactCells).toBe(1);
    expect(r.fallbackCells).toBe(3);
  });

  it("keeps live evidence in both arms and eval priors only where no cell exists", () => {
    const base = emptyQualityTable();
    base.priors.set(priorKey("m", "CODING", "hard"), { passRate: 1, samples: 40 });
    const { off, on } = compareTables(base, artifact({ "g|CODING|hard": { p: 0.1, n: 50 } }));
    const r = compareCase(kase("CODING", "hard"), off, on);
    expect(r.off.modelId).toBe("m");
    expect(r.on.modelId).toBe("m");
  });

  it("no artifact → identical arms", () => {
    const { off, on } = compareTables(emptyQualityTable(), null);
    const r = compareCase(kase("GENERAL", "easy"), off, on);
    expect(r.on).toEqual(r.off);
    expect(r.artifactCells).toBe(0);
  });
});

describe("summarize", () => {
  it("counts changes, switches, cost, tiers and cells", () => {
    const a = artifact({ "g|CODING|hard": { p: 0.95, n: 50 } })!;
    const { off, on } = compareTables(emptyQualityTable(), a);
    const results = [kase("CODING", "hard"), kase("CODING", "hard"), kase("GENERAL", "easy")].map((c) => compareCase(c, off, on));
    const s = summarize(results);
    expect(s.rows).toBe(3);
    expect(s.changed).toBe(2);
    expect(s.changedShare).toBe(0.667);
    expect(s.topSwitches).toEqual([{ from: "claude-heavy", to: "gemini-flash", count: 2 }]);
    expect(s.meanCostOff).toBeCloseTo((0.015 * 2 + 0.0001) / 3, 8); // GENERAL/easy: Gemini 0.8 ≥ 0.75
    expect(s.meanCostOn).toBeCloseTo(0.0001, 8);
    expect(s.tierShareOff).toEqual({ HEAVY: 0.667, LIGHT: 0.333 });
    expect(s.tierShareOn).toEqual({ LIGHT: 1 });
    expect(s.artifactCells).toBe(2);
    expect(s.fallbackCells).toBe(10);
  });

  it("guardrail: > 50% of a task's picks moved to a light-tier model", () => {
    const a = artifact({ "g|CODING|hard": { p: 0.95, n: 50 } })!;
    const { off, on } = compareTables(emptyQualityTable(), a);
    const s = summarize([kase("CODING", "hard"), kase("CODING", "hard")].map((c) => compareCase(c, off, on)));
    expect(s.warnings.some((w) => w.startsWith('CODING: "on" moves 2/2'))).toBe(true);
  });

  it("guardrail: Google loses all its share", () => {
    const { off, on } = compareTables(emptyQualityTable(), artifact({ "g|GENERAL|easy": { p: 0.1, n: 50 } }));
    const s = summarize([compareCase(kase("GENERAL", "easy"), off, on)]);
    expect(s.warnings).toContain("GENERAL: Google models lose all their share (1/1 → 0)");
  });

  it("no guardrail when nothing moves", () => {
    const { off, on } = compareTables(emptyQualityTable(), null);
    const s = summarize([compareCase(kase("GENERAL", "medium", [SONNET, OPUS]), off, on)]);
    expect(s.warnings).toEqual([]);
    expect(renderCompare(s, "test")).toContain("none triggered");
  });
});

describe("decisionToCase", () => {
  const catalog = new Map([["s", { tier: "MID" }], ["o", { tier: "HEAVY" }]]);

  it("reads band, bar and scored candidates from a persisted decision", () => {
    const c = decisionToCase(
      {
        taskType: "CODING",
        candidateModels: {
          scored: [
            { modelId: "s", providerId: "anthropic", modelIdentifier: "claude-mid", projectedCost: 0.003 },
            { modelId: "o", providerId: "anthropic", modelIdentifier: "claude-heavy", projectedCost: 0.015 },
          ],
          rejected: [],
          quality: { mode: "on", bar: 0.85, band: "hard", predictions: [], pickedModelId: "o", reason: "" },
        },
      },
      catalog,
    );
    expect(c).toEqual({
      taskType: "CODING",
      band: "hard",
      bar: 0.85,
      candidates: [
        { modelId: "s", providerId: "anthropic", modelIdentifier: "claude-mid", tier: "MID", projectedCost: 0.003 },
        { modelId: "o", providerId: "anthropic", modelIdentifier: "claude-heavy", tier: "HEAVY", projectedCost: 0.015 },
      ],
    });
  });

  it("skips decisions without quality details", () => {
    expect(decisionToCase({ taskType: "CODING", candidateModels: { scored: [], rejected: [] } }, catalog)).toBeNull();
    expect(decisionToCase({ taskType: null, candidateModels: {} }, catalog)).toBeNull();
  });
});
