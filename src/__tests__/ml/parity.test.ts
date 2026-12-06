/**
 * Attentra — Python trainer parity (step 6).
 *
 * The same fixtures are checked by ml/tests (pytest) against the Python
 * ports, so the label and the Phase 4 baseline cannot drift between the
 * TypeScript server and the Python trainer.
 */

import { readFileSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";

import { computeOutcomeQuality, type OutcomeSignals } from "@/lib/outcomes/signals";
import { emptyQualityTable, liveKey, predictQuality, priorKey, type DifficultyBand } from "@/lib/routing/quality";

const fixture = (name: string) => JSON.parse(readFileSync(join(process.cwd(), "ml/tests/fixtures", name), "utf8"));

describe("outcome quality label parity", () => {
  const cases: { input: OutcomeSignals; expected: number }[] = fixture("outcome_quality_cases.json");
  it.each(cases.map((c, i) => [i, c] as const))("case %i", (_i, c) => {
    expect(computeOutcomeQuality(c.input)).toBe(c.expected);
  });
});

describe("Phase 4 baseline parity", () => {
  type Entry = { passRate?: number; meanQuality?: number; samples: number };
  const cases: { input: { tier: string | null; band: DifficultyBand; eval?: Entry; live?: Entry; liveBand?: Entry }; expected: unknown }[] =
    fixture("predict_quality_cases.json");
  it.each(cases.map((c, i) => [i, c] as const))("case %i", (_i, { input, expected }) => {
    const t = emptyQualityTable();
    if (input.eval) t.priors.set(priorKey("m", "CODING", input.band), input.eval as never);
    if (input.live) t.live.set(liveKey("m", "CODING"), input.live as never);
    if (input.liveBand) t.liveBand.set(priorKey("m", "CODING", input.band), input.liveBand as never);
    expect(predictQuality({ modelId: "m", tier: input.tier ?? undefined }, "CODING", input.band, t)).toEqual(expected);
  });
});
