import { readFileSync } from "fs";
import { describe, expect, it } from "vitest";

import {
  ATTENTRA_BALANCED,
  BASELINES,
  BENCHMARK_RUN,
  HEADLINE,
  costPerGoodAnswer,
  goodAnswers,
  savingVs,
} from "@/lib/marketing/benchmark";
import { EXAMPLE_MODELS, SCENARIOS, baselineCost, finalCost } from "@/lib/marketing/examples";
import { MAX_OUTPUT_TOKENS } from "@/app/api/v1/chat/completions/validation";
import { DEFAULT_LIMITS } from "@/lib/rate-limit";

const read = (p: string) => readFileSync(p, "utf-8");

describe("benchmark numbers", () => {
  it("percentages follow from the totals", () => {
    const pct = (k: "opus" | "sonnet" | "gpt54") =>
      (1 - ATTENTRA_BALANCED.totalCostUsd / BASELINES.find((b) => b.key === k)!.totalCostUsd) * 100;
    expect(pct("opus")).toBeCloseTo(88.5, 1);
    expect(pct("sonnet")).toBeCloseTo(43.6, 1);
    expect(pct("gpt54")).toBeCloseTo(30.4, 1);
    expect(HEADLINE).toEqual({ vsSonnetPct: 44, vsOpusPct: 89, vsGpt54Pct: 30, goodAnswerPct: 100 });
    expect(savingVs("sonnet")).toBe(HEADLINE.vsSonnetPct);
  });

  it("cost per good answer and good-answer counts match the run summary", () => {
    expect(goodAnswers(ATTENTRA_BALANCED)).toBe(BENCHMARK_RUN.tasks);
    expect(costPerGoodAnswer(ATTENTRA_BALANCED)).toBeCloseTo(0.003754, 6);
    expect(costPerGoodAnswer(BASELINES.find((b) => b.key === "opus")!)).toBeCloseTo(0.034072, 6);
  });

  it("the landing page and docs read the numbers from the module, not literals", () => {
    const files = [
      "src/components/sections/Hero.tsx",
      "src/components/sections/MeasuredResults.tsx",
      "src/components/sections/Pricing.tsx",
      "src/components/docs/content/Measured.tsx",
    ];
    for (const f of files) {
      const src = read(f);
      expect(src, f).toContain("@/lib/marketing/benchmark");
      expect(src, f).not.toMatch(/\b(44|89|88\.5)%/);
    }
  });
});

describe("illustrative routing examples", () => {
  it("every scenario picks the cheapest unblocked model above its bar", () => {
    for (const s of SCENARIOS) {
      const eligible = s.candidates.filter((c) => !c.blocked && c.quality >= s.bar);
      const cheapest = eligible.sort((a, b) => a.cost - b.cost)[0]!;
      expect(cheapest.key, s.id).toBe(s.selected);
      expect(finalCost(s)).toBeLessThan(baselineCost(s));
    }
  });

  it("all three providers appear; Google never wins a success scenario", () => {
    const providers = new Set(SCENARIOS.flatMap((s) => s.candidates.map((c) => EXAMPLE_MODELS[c.key].provider)));
    expect([...providers].sort()).toEqual(["Anthropic", "Google", "OpenAI"]);
    for (const s of SCENARIOS) {
      const answered = s.outcome?.answeredBy ?? s.selected;
      expect(EXAMPLE_MODELS[answered].provider, s.id).not.toBe("Google");
    }
  });

  it("hero, product demo and developer section share one constants file", () => {
    for (const f of ["RoutingEngine", "ProductDemo", "DeveloperIntegration"]) {
      const src = read(`src/components/sections/${f}.tsx`);
      expect(src).toContain("@/lib/marketing/examples");
      expect(src).not.toMatch(/GPT-4\.1|Gemini Flash|"Claude Sonnet"/);
    }
  });
});

describe("documented limits match the code", () => {
  const api = read("src/components/docs/content/ApiReference.tsx");
  const dev = read("src/components/sections/DeveloperIntegration.tsx");
  const fmt = (n: number) => n.toLocaleString("en-US");

  it("max_tokens cap", () => {
    expect(api).toContain(`1 – ${fmt(MAX_OUTPUT_TOKENS)}`);
    expect(api).toContain(`${fmt(MAX_OUTPUT_TOKENS)} maximum`);
    expect(dev).toContain(`max_tokens up to ${fmt(MAX_OUTPUT_TOKENS)}`);
  });

  it("default rate limits", () => {
    expect(api).toContain(`"${DEFAULT_LIMITS.apiKey} per minute", "Per API key"`);
    expect(api).toContain(`"${DEFAULT_LIMITS.session} per minute", "Per signed-in user"`);
  });

  it("streaming and tools are documented as unsupported", () => {
    expect(api).toMatch(/Streaming responses/);
    expect(read("src/app/api/v1/chat/completions/validation.ts")).toMatch(/"tools"/);
  });
});
