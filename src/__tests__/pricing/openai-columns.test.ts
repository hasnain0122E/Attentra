import { describe, expect, it } from "vitest";
import { __test } from "@/lib/pricing/sources/openai";
import { isPlausiblePricing } from "@/lib/pricing/sync-service";

// Mirrors the current OpenAI pricing page layout: output comes before
// cached input, cache-write and long-context columns follow, each tier
// repeats a long and a short table, and specialized models have their own
// Category | Model table.
const PAGE = `
| Model | Short context input | Short context output | Short context cached input | Short context 30m write | Short context 12h write | Long context input | Long context output | Long context cached input | Long context 30m write | Long context 12h write |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| gpt-6.2-sol | $2.00 | $10.00 | $0.10 | $2.50 | $5.00 | $4.00 | $15.00 | $0.20 | $5.00 | $10.00 |

| Model | Input | Output | Cached input |
| --- | --- | --- | --- |
| gpt-4.1-mini | $0.40 | $1.60 | $0.10 |

| Model | Short context input | Short context output | Short context cached input | Short context 30m write | Short context 12h write | Long context input | Long context output | Long context cached input | Long context 30m write | Long context 12h write |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| gpt-6.2-sol | $1.00 | $5.00 | $0.05 | - | - | $2.00 | $7.50 | $0.10 | - | - |

| Model | Input | Output | Cached input |
| --- | --- | --- | --- |
| gpt-4.1-mini | $0.20 | $0.80 | $0.05 |

| Model | Modality | Input | Output | Cached input |
| --- | --- | --- | --- | --- |
| gpt-image-2 | Text | $5.00 | $10.00 | $1.25 |

| Category | Model | Input | Output | Cached input | 30m write | 12h write |
| --- | --- | --- | --- | --- | --- | --- |
| ChatGPT | chat-latest | $5.00 | $30.00 | $0.50 | - | - |
| Healthcare model configurations | gpt-6.2-sol-healthcare (short context) | $2.00 | $10.00 | $0.10 | $2.50 | $5.00 |
| Healthcare model configurations | gpt-6.2-sol-healthcare (long context) | $4.00 | $15.00 | $0.20 | $5.00 | $10.00 |
`;

function byId(id: string) {
  const model = __test.parseOpenAIPricing(PAGE).find((m) => m.modelIdentifier === id);
  if (!model) throw new Error(`${id} not parsed`);
  return model;
}

describe("OpenAI pricing parser", () => {
  it("reads input, output and cached input by header, not position", () => {
    const m = byId("gpt-6.2-sol");
    expect(m.inputPricePer1k).toBeCloseTo(0.002);
    expect(m.outputPricePer1k).toBeCloseTo(0.01);
    expect(m.cachedInputPricePer1k).toBeCloseTo(0.0001);
  });

  it("takes batch prices from the second table of the same layout", () => {
    const m = byId("gpt-6.2-sol");
    expect(m.batchInputPricePer1k).toBeCloseTo(0.001);
    expect(m.batchOutputPricePer1k).toBeCloseTo(0.005);

    const mini = byId("gpt-4.1-mini");
    expect(mini.inputPricePer1k).toBeCloseTo(0.0004);
    expect(mini.outputPricePer1k).toBeCloseTo(0.0016);
    expect(mini.batchInputPricePer1k).toBeCloseTo(0.0002);
  });

  it("reads the specialized table by header and keeps the short-context row", () => {
    const chat = byId("chat-latest");
    expect(chat.inputPricePer1k).toBeCloseTo(0.005);
    expect(chat.outputPricePer1k).toBeCloseTo(0.03);

    const health = byId("gpt-6.2-sol-healthcare");
    expect(health.inputPricePer1k).toBeCloseTo(0.002);
    expect(health.outputPricePer1k).toBeCloseTo(0.01);
  });

  it("never prices a model with output cheaper than input", () => {
    for (const m of __test.parseOpenAIPricing(PAGE)) {
      expect(m.outputPricePer1k).toBeGreaterThanOrEqual(m.inputPricePer1k);
    }
  });
});

describe("isPlausiblePricing", () => {
  const base = { modelIdentifier: "x", displayName: "x", capabilities: [], active: true };

  it("accepts normal chat prices", () => {
    expect(isPlausiblePricing({ ...base, inputPricePer1k: 0.002, outputPricePer1k: 0.01 })).toBe(true);
    expect(isPlausiblePricing({ ...base, inputPricePer1k: 0.001, outputPricePer1k: 0.001 })).toBe(true);
  });

  it("rejects inverted, negative or all-zero prices", () => {
    expect(isPlausiblePricing({ ...base, inputPricePer1k: 0.002, outputPricePer1k: 0.0001 })).toBe(false);
    expect(isPlausiblePricing({ ...base, inputPricePer1k: -1, outputPricePer1k: 0.01 })).toBe(false);
    expect(isPlausiblePricing({ ...base, inputPricePer1k: 0, outputPricePer1k: 0 })).toBe(false);
  });
});
