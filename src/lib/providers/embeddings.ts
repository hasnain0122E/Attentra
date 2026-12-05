/**
 * Attentra — Embedding provider (self-improving routing, step 3)
 *
 * Provider SDK usage stays in the provider layer. Routing depends only on
 * the provider-neutral `Embedder` interface below.
 */

import OpenAI from "openai";

/** Provider-neutral embedding client. */
export interface Embedder {
  /** Embedding model name (stored with trained classifiers). */
  readonly model: string;
  /** Embed texts in order. Rejects on timeout or provider error. */
  embed(texts: string[], options?: { timeoutMs?: number }): Promise<number[][]>;
}

export const DEFAULT_EMBEDDING_MODEL = "text-embedding-3-small";

/**
 * OpenAI embedder. Returns null when OPENAI_API_KEY is not configured,
 * so callers fall back to keyword classification.
 */
export function createOpenAIEmbedder(
  model: string = process.env.ROUTING_EMBEDDING_MODEL ?? DEFAULT_EMBEDDING_MODEL,
  apiKey: string | undefined = process.env.OPENAI_API_KEY,
): Embedder | null {
  if (!apiKey) return null;
  const client = new OpenAI({ apiKey, maxRetries: 0 });

  return {
    model,
    async embed(texts, options) {
      const controller = new AbortController();
      const timer = options?.timeoutMs
        ? setTimeout(() => controller.abort(), options.timeoutMs)
        : undefined;
      try {
        const res = await client.embeddings.create(
          { model, input: texts },
          { signal: controller.signal },
        );
        return res.data
          .sort((a, b) => a.index - b.index)
          .map((d) => d.embedding as number[]);
      } finally {
        if (timer) clearTimeout(timer);
      }
    },
  };
}
