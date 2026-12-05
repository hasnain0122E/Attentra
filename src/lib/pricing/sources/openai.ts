/**
 * Attentra — OpenAI Pricing Source
 *
 * Fetches and normalizes pricing from OpenAI's official pricing page.
 * Official source: https://platform.openai.com/docs/pricing
 * Markdown version: https://platform.openai.com/docs/pricing.md
 *
 * Architecture:
 *   1. Fetch the official pricing page as markdown
 *   2. Parse the standard + batch pricing tables plus the
 *      specialized-models table (every eligible row)
 *   3. Filter rows through the shared catalog chat-family rules
 *      (Phase 8 Step 3 — eligibility lives in exactly one place)
 *   4. Normalize to per-1K tokens with family-profile metadata
 *   5. Fall back to static known pricing if fetch/parse fails
 *
 * Prices on the page are per 1M tokens; we convert to per 1K tokens.
 */

import type {
  PricingSource,
  PricingSourceResult,
  NormalizedModelPricing,
} from "../types";
import {
  parseMarkdownTables,
  extractDollarAmount,
  per1MtoPer1K,
  findColumn,
  type MarkdownTable,
} from "./markdown-parser";
import { isChatFamilyModelId, classifyModelProfile } from "@/lib/catalog/profiles";

const SOURCE_URL = "https://platform.openai.com/docs/pricing";
const MD_URL = "https://platform.openai.com/docs/pricing.md";
const PROVIDER_NAME = "openai";

/**
 * Curated entries for the models tracked since Phase 5. The parser now
 * recognizes every eligible chat model in the official pricing tables;
 * these entries supply hand-curated metadata when an identifier matches
 * and serve as the static fallback when fetch/parse fails.
 */
const KNOWN_MODELS: NormalizedModelPricing[] = [
  {
    modelIdentifier: "gpt-4o",
    displayName: "GPT-4o",
    capabilities: ["chat", "reasoning", "coding", "extraction", "translation", "summarization"],
    tier: "HEAVY",
    contextWindow: 128_000,
    expectedLatencyMs: 800,
    inputPricePer1k: 0.0025,
    outputPricePer1k: 0.01,
    cachedInputPricePer1k: 0.00125,
    batchInputPricePer1k: 0.00125,
    batchOutputPricePer1k: 0.005,
    active: true,
  },
  {
    modelIdentifier: "gpt-4o-mini",
    displayName: "GPT-4o Mini",
    capabilities: ["chat", "classification", "summarization", "extraction", "translation"],
    tier: "LIGHT",
    contextWindow: 128_000,
    expectedLatencyMs: 400,
    inputPricePer1k: 0.00015,
    outputPricePer1k: 0.0006,
    cachedInputPricePer1k: 0.000075,
    batchInputPricePer1k: 0.000075,
    batchOutputPricePer1k: 0.0003,
    active: true,
  },
  {
    modelIdentifier: "gpt-4.1",
    displayName: "GPT-4.1",
    capabilities: ["chat", "reasoning", "coding", "extraction", "creative_writing"],
    tier: "HEAVY",
    contextWindow: 1_047_576,
    expectedLatencyMs: 900,
    inputPricePer1k: 0.002,
    outputPricePer1k: 0.008,
    cachedInputPricePer1k: 0.0005,
    batchInputPricePer1k: 0.001,
    batchOutputPricePer1k: 0.004,
    active: true,
  },
  {
    modelIdentifier: "gpt-4.1-mini",
    displayName: "GPT-4.1 Mini",
    capabilities: ["chat", "classification", "summarization", "extraction"],
    tier: "MID",
    contextWindow: 1_047_576,
    expectedLatencyMs: 500,
    inputPricePer1k: 0.0004,
    outputPricePer1k: 0.0016,
    cachedInputPricePer1k: 0.0001,
    batchInputPricePer1k: 0.0002,
    batchOutputPricePer1k: 0.0008,
    active: true,
  },
  {
    modelIdentifier: "o3-mini",
    displayName: "o3-mini",
    capabilities: ["reasoning", "coding", "classification"],
    tier: "MID",
    contextWindow: 200_000,
    expectedLatencyMs: 2000,
    inputPricePer1k: 0.0011,
    outputPricePer1k: 0.0044,
    cachedInputPricePer1k: 0.00055,
    active: true,
  },
  {
    modelIdentifier: "o4-mini",
    displayName: "o4-mini",
    capabilities: ["reasoning", "coding", "classification"],
    tier: "MID",
    contextWindow: 200_000,
    expectedLatencyMs: 2500,
    inputPricePer1k: 0.0011,
    outputPricePer1k: 0.0044,
    cachedInputPricePer1k: 0.000275,
    active: true,
  },
];

/**
 * Normalize a pricing-table model cell to a bare model identifier.
 * Strips qualifiers like " (<272K context length)" that OpenAI appends
 * to model names in the pricing tables.
 */
function normalizeModelCell(cell: string): string {
  return cell.split(" (")[0].trim().toLowerCase();
}

/**
 * Build the non-price metadata for a model recognized in the pricing
 * tables. Tracked KNOWN_MODELS entries win (hand-curated capabilities);
 * other models get a conservative family profile. Prices are always
 * overridden by the caller with live table values.
 */
function openAIBaseEntry(modelId: string): NormalizedModelPricing {
  const known = KNOWN_MODELS.find((m) => m.modelIdentifier === modelId);
  if (known) return known;

  const profile = classifyModelProfile("openai", modelId);
  return {
    modelIdentifier: modelId,
    displayName: profile.displayName,
    capabilities: profile.capabilities,
    tier: profile.tier,
    contextWindow: profile.contextWindow,
    expectedLatencyMs: profile.expectedLatencyMs,
    inputPricePer1k: 0,
    outputPricePer1k: 0,
    active: true,
  };
}

/** Price columns of one pricing table, located by header name. */
interface PriceColumns {
  model: number;
  input: number;
  output: number;
  cached: number;
}

/**
 * Locate the model, input, output and cached-input columns by header.
 * When a table has short- and long-context columns, the first match
 * (short context) is the standard rate. Returns null for tables that are
 * not token-price tables (images, realtime, transcription, tools...).
 */
function priceColumns(table: MarkdownTable): PriceColumns | null {
  const headers = table.headers;
  if (headers.some((h) => /modality|training|use case|active rate/i.test(h))) return null;

  const model = findColumn(headers, /^model$/i);
  const input = findColumn(headers, /input/i, /cache/i);
  const output = findColumn(headers, /output/i);
  const cached = findColumn(headers, /cached input|cache hit/i);

  if (model === -1 || input === -1 || output === -1) return null;
  return { model, input, output, cached };
}

/** Same column layout → same table family (e.g. long vs short headers). */
function headerSignature(table: MarkdownTable): string {
  return table.headers.map((h) => h.trim().toLowerCase()).join("|");
}

/**
 * Parse the OpenAI pricing markdown and extract model pricing.
 *
 * Recognizes every chat / text-generation model listed in the standard,
 * batch and specialized pricing tables — new models become priced
 * routing candidates without code changes.
 *
 * The page lists each tier (Standard, Batch, Flex, Fast...) as tables
 * that repeat the same header layout, in that order. For every layout,
 * the first table is Standard and the second is Batch.
 */
function parseOpenAIPricing(content: string): NormalizedModelPricing[] {
  const tables = parseMarkdownTables(content);

  const modelTables = tables.filter(
    (t) => (t.headers[0] ?? "").toLowerCase().includes("model") && priceColumns(t) !== null
  );

  const standardTables: MarkdownTable[] = [];
  const batchTables: MarkdownTable[] = [];
  const seenSignatures = new Map<string, number>();
  for (const table of modelTables) {
    const sig = headerSignature(table);
    const count = seenSignatures.get(sig) ?? 0;
    if (count === 0) standardTables.push(table);
    else if (count === 1) batchTables.push(table);
    seenSignatures.set(sig, count + 1);
  }

  // Index batch prices by normalized model id so qualifier-stripped ids match.
  const batchPrices = new Map<string, { input: number | null; output: number | null }>();
  for (const table of batchTables) {
    const cols = priceColumns(table)!;
    for (const row of table.rows) {
      const id = normalizeModelCell(row[cols.model] ?? "");
      if (id && !batchPrices.has(id)) {
        batchPrices.set(id, {
          input: extractDollarAmount(row[cols.input] ?? ""),
          output: extractDollarAmount(row[cols.output] ?? ""),
        });
      }
    }
  }

  const results: NormalizedModelPricing[] = [];
  const seen = new Set<string>();

  // Standard tables first, then the specialized table (Category | Model | ...),
  // which lists chat models outside the main tables (e.g. chat-latest).
  const specializedTable = tables.find(
    (t) =>
      t.headers[0]?.toLowerCase() === "category" &&
      t.headers.some((h) => h.toLowerCase() === "model")
  );
  const priceTables = specializedTable ? [...standardTables, specializedTable] : standardTables;

  for (const table of priceTables) {
    const cols = priceColumns(table);
    if (!cols) continue;

    for (const row of table.rows) {
      const modelId = normalizeModelCell(row[cols.model] ?? "");
      if (!modelId || seen.has(modelId)) continue;
      // Only chat / text-generation families may receive pricing.
      if (!isChatFamilyModelId("openai", modelId)) continue;

      const inputPer1M = extractDollarAmount(row[cols.input] ?? "");
      const outputPer1M = extractDollarAmount(row[cols.output] ?? "");
      const cachedInputPer1M = cols.cached !== -1 ? extractDollarAmount(row[cols.cached] ?? "") : null;

      // Never invent prices — skip rows without usable input/output prices.
      if (inputPer1M === null || outputPer1M === null) continue;

      const batch = batchPrices.get(modelId);
      const base = openAIBaseEntry(modelId);

      results.push({
        ...base,
        inputPricePer1k: per1MtoPer1K(inputPer1M),
        outputPricePer1k: per1MtoPer1K(outputPer1M),
        cachedInputPricePer1k:
          cachedInputPer1M !== null ? per1MtoPer1K(cachedInputPer1M) : base.cachedInputPricePer1k,
        batchInputPricePer1k:
          batch?.input != null ? per1MtoPer1K(batch.input) : base.batchInputPricePer1k,
        batchOutputPricePer1k:
          batch?.output != null ? per1MtoPer1K(batch.output) : base.batchOutputPricePer1k,
      });
      seen.add(modelId);
    }
  }

  // Tracked models absent from the live tables keep their static fallback
  // entry so price history is never destroyed by a page redesign.
  for (const known of KNOWN_MODELS) {
    if (!seen.has(known.modelIdentifier)) {
      results.push(known);
      seen.add(known.modelIdentifier);
    }
  }

  return results;
}

/** Exported for tests. */
export const __test = { parseOpenAIPricing };

export class OpenAIPricingSource implements PricingSource {
  readonly providerName = PROVIDER_NAME;
  readonly sourceUrl = SOURCE_URL;

  async fetchPricing(): Promise<PricingSourceResult> {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 15_000);

      const response = await fetch(MD_URL, {
        signal: controller.signal,
        headers: { Accept: "text/plain, text/markdown" },
      });

      clearTimeout(timeout);

      if (!response.ok) {
        throw new Error(`OpenAI pricing page returned ${response.status}`);
      }

      const markdown = await response.text();
      const models = parseOpenAIPricing(markdown);

      if (models.length === 0) {
        throw new Error("No models parsed from OpenAI pricing page");
      }

      return {
        providerName: PROVIDER_NAME,
        sourceUrl: SOURCE_URL,
        fetchedAt: new Date(),
        models,
        success: true,
      };
    } catch (error) {
      return {
        providerName: PROVIDER_NAME,
        sourceUrl: SOURCE_URL,
        fetchedAt: new Date(),
        models: KNOWN_MODELS,
        success: true,
        error: error instanceof Error ? error.message : "Unknown error fetching OpenAI pricing",
      };
    }
  }
}
