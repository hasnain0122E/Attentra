/**
 * Attentra — Empty answers are failed attempts (step 8).
 *
 * A provider can report success with no text (a reasoning model that spent
 * its whole output budget). The orchestrator must never return that as a
 * success: it retries the same model once with a larger budget when the
 * answer was cut off and the caller set no limit, otherwise falls back.
 */

import { describe, expect, it } from "vitest";

import {
  DEFAULT_PROVIDER_OUTPUT_TOKENS,
  EMPTY_RETRY_MAX_TOKENS,
  ExecutionOrchestrator,
  emptyRetryBudget,
} from "@/lib/execution/orchestrator";
import { ExecutionAdapterRegistry, ProviderRegistry, isRetryable } from "@/lib/execution";
import type { ExecutionRequest } from "@/lib/execution/types";
import type { ExecutionResult, ExecutionPlan, ExecutionTarget } from "@/lib/routing/execution-plan";
import { classifyAttemptFailure } from "@/lib/execution/errors";

type Reply = { content: string; finishReason: string; outputTokens?: number };

/** Scripted adapter: one reply per call, records each request. */
class ScriptedAdapter {
  readonly providerName: string;
  calls: ExecutionRequest[] = [];
  constructor(readonly providerId: string, private replies: Reply[]) {
    this.providerName = providerId;
  }
  supports() {
    return true;
  }
  async execute(request: ExecutionRequest): Promise<ExecutionResult> {
    this.calls.push(request);
    const r = this.replies.shift() ?? { content: "", finishReason: "length" };
    const outputTokens = r.outputTokens ?? request.maxTokens ?? 4096;
    return {
      success: true,
      providerId: this.providerId,
      modelId: request.modelId,
      content: r.content,
      finishReason: r.finishReason,
      usage: { inputTokens: 10, outputTokens, totalTokens: 10 + outputTokens },
      latencyMs: 1,
      timestamp: new Date().toISOString(),
    };
  }
}

function target(providerId: string, modelId: string, entryId = "primary"): ExecutionTarget {
  return {
    entryId,
    modelId,
    providerId,
    providerName: providerId,
    modelIdentifier: modelId,
    displayName: modelId,
    projectedCost: 0.001,
    routingScore: 0.8,
  };
}

function plan(fallbacks: ExecutionTarget[] = []): ExecutionPlan {
  return {
    requestId: "req-empty",
    taskType: "REASONING",
    complexity: "HIGH",
    primary: target("openai", "nano"),
    fallbacks,
    estimatedInputTokens: 10,
    estimatedOutputTokens: 256, // routing estimate: must NOT be sent as the limit
    projectedCost: 0.001,
    routingScore: 0.8,
    routingExplanation: "test",
    status: "NOT_EXECUTED",
    createdAt: new Date(),
  };
}

function registry(...adapters: ScriptedAdapter[]) {
  const reg = new ProviderRegistry(new ExecutionAdapterRegistry());
  for (const a of adapters) reg.register(a as never);
  return reg;
}

// $1 per 1k input and output tokens → cost = (in + out) / 1000
const prisma = {
  model: { findUnique: async () => ({ inputPricePer1k: 1, outputPricePer1k: 1 }) },
} as never;

const MESSAGES = [{ role: "user", content: "Prove it." }];

describe("EMPTY_RESPONSE error code", () => {
  it("is retryable and classified", () => {
    expect(isRetryable("EMPTY_RESPONSE")).toBe(true);
    expect(classifyAttemptFailure("EMPTY_RESPONSE", "x")).toBe("empty_response");
  });

  it("retry budget is min(budget × 4, 16384); no budget → adapter default × 4", () => {
    expect(emptyRetryBudget(1000)).toBe(4000);
    expect(emptyRetryBudget(8000)).toBe(EMPTY_RETRY_MAX_TOKENS);
    expect(emptyRetryBudget(undefined)).toBe(Math.min(DEFAULT_PROVIDER_OUTPUT_TOKENS * 4, 16384));
  });
});

describe("empty answers", () => {
  it("no caller limit: the router estimate is not sent; empty + length → same model retried larger, succeeds", async () => {
    const openai = new ScriptedAdapter("openai", [
      { content: "", finishReason: "length", outputTokens: 4096 },
      { content: "The proof.", finishReason: "stop", outputTokens: 900 },
    ]);
    const r = await new ExecutionOrchestrator(registry(openai)).execute(plan(), MESSAGES, { prisma });
    expect(r.success).toBe(true);
    expect(r.content).toBe("The proof.");
    expect(openai.calls.map((c) => c.maxTokens)).toEqual([undefined, 16384]);
    expect(r.executionAttempts.map((a) => [a.success, a.error?.code, a.maxTokens])).toEqual([
      [false, "EMPTY_RESPONSE", undefined],
      [true, undefined, 16384],
    ]);
    expect(r.fallback).toBeUndefined(); // same model answered
    // both attempts paid: (10 + 4096 + 10 + 900) / 1000
    expect(r.actualCost).toBeCloseTo(5.016, 6);
    expect(r.executionAttempts[0].actualCost).toBeCloseTo(4.106, 6);
  });

  it("empty without a length finish → next fallback (no same-model retry)", async () => {
    const openai = new ScriptedAdapter("openai", [{ content: "  ", finishReason: "stop", outputTokens: 5 }]);
    const anthropic = new ScriptedAdapter("anthropic", [{ content: "Answer", finishReason: "end_turn", outputTokens: 50 }]);
    const r = await new ExecutionOrchestrator(registry(openai, anthropic)).execute(
      plan([target("anthropic", "sonnet", "fallback-1")]),
      MESSAGES,
      { prisma },
    );
    expect(r.success).toBe(true);
    expect(r.modelId).toBe("sonnet");
    expect(r.fallback?.used).toBe(true);
    expect(openai.calls).toHaveLength(1);
    expect(r.actualCost).toBeCloseTo((15 + 60) / 1000, 6);
  });

  it("retry also empty → falls back to the next target with the default budget", async () => {
    const openai = new ScriptedAdapter("openai", [
      { content: "", finishReason: "length" },
      { content: "", finishReason: "length" },
    ]);
    const google = new ScriptedAdapter("google", [{ content: "Gemini answer", finishReason: "STOP", outputTokens: 20 }]);
    const r = await new ExecutionOrchestrator(registry(openai, google)).execute(
      plan([target("google", "gemini", "fallback-1")]),
      MESSAGES,
    );
    expect(r.success).toBe(true);
    expect(r.modelId).toBe("gemini");
    expect(openai.calls.map((c) => c.maxTokens)).toEqual([undefined, 16384]);
    expect(google.calls.map((c) => c.maxTokens)).toEqual([undefined]);
    expect(r.attempts).toBe(3);
  });

  it("explicit caller limit is never exceeded: no larger retry, just fallback", async () => {
    const openai = new ScriptedAdapter("openai", [{ content: "", finishReason: "length", outputTokens: 300 }]);
    const anthropic = new ScriptedAdapter("anthropic", [{ content: "", finishReason: "max_tokens", outputTokens: 300 }]);
    const r = await new ExecutionOrchestrator(registry(openai, anthropic)).execute(
      plan([target("anthropic", "sonnet", "fallback-1")]),
      MESSAGES,
      { maxOutputTokens: 300 },
    );
    expect(openai.calls.map((c) => c.maxTokens)).toEqual([300]);
    expect(anthropic.calls.map((c) => c.maxTokens)).toEqual([300]);
    expect(r.success).toBe(false);
    expect(r.error?.code).toBe("EMPTY_RESPONSE");
    expect(r.content).toBeUndefined();
  });

  it("the same-model retry counts against the attempt cap", async () => {
    const openai = new ScriptedAdapter("openai", [
      { content: "", finishReason: "length" },
      { content: "late answer", finishReason: "stop" },
    ]);
    const anthropic = new ScriptedAdapter("anthropic", [{ content: "never", finishReason: "end_turn" }]);
    const r = await new ExecutionOrchestrator(registry(openai, anthropic)).execute(
      plan([target("anthropic", "sonnet", "fallback-1")]),
      MESSAGES,
      { maxAttempts: 1 },
    );
    expect(r.success).toBe(false);
    expect(r.attempts).toBe(1);
    expect(openai.calls).toHaveLength(1);
    expect(anthropic.calls).toHaveLength(0);
  });

  it("all targets empty → failure with EMPTY_RESPONSE; every attempt's cost is recorded", async () => {
    const a = new ScriptedAdapter("openai", [{ content: "", finishReason: "stop", outputTokens: 7 }]);
    const b = new ScriptedAdapter("anthropic", [{ content: "", finishReason: "end_turn", outputTokens: 9 }]);
    const r = await new ExecutionOrchestrator(registry(a, b)).execute(
      plan([target("anthropic", "sonnet", "fallback-1")]),
      MESSAGES,
      { prisma },
    );
    expect(r.success).toBe(false);
    expect(r.error).toMatchObject({ code: "EMPTY_RESPONSE", retryable: true });
    expect(r.executionAttempts.map((x) => x.actualCost)).toEqual([0.017, 0.019]);
  });

  it("a non-empty answer cut at the limit is still a success (recorded as truncated)", async () => {
    const openai = new ScriptedAdapter("openai", [{ content: "partial…", finishReason: "length" }]);
    const r = await new ExecutionOrchestrator(registry(openai)).execute(plan(), MESSAGES);
    expect(r.success).toBe(true);
    expect(openai.calls).toHaveLength(1);
  });
});
