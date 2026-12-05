import type { PrismaClient } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Requester } from "@/lib/auth/resolve-requester";
import { markRegenerated, recordExecutionOutcome, recordFeedback } from "@/lib/outcomes";

function mockPrisma() {
  const m = {
    $transaction: vi.fn(async (ops: unknown[]) => ops),
    executionAttempt: { createMany: vi.fn((args: unknown) => ({ op: "createMany", args })) },
    requestOutcome: { upsert: vi.fn(async (args: unknown) => args) },
    request: { findFirst: vi.fn() },
  };
  return { m, prisma: m as unknown as PrismaClient };
}

const session: Requester = { authType: "session", userId: "u1", businessId: null, apiKeyId: null };
const businessKey: Requester = { authType: "apiKey", userId: null, businessId: "b1", apiKeyId: "k1" };

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("recordExecutionOutcome", () => {
  it("writes one row per attempt and an outcome with implicit signals", async () => {
    const { m, prisma } = mockPrisma();
    const ok = await recordExecutionOutcome(prisma, {
      requestId: "req_1",
      taskType: "CODING",
      complexity: "MEDIUM",
      result: {
        success: true,
        modelId: "m2",
        finishReason: "length",
        executionAttempts: [
          { attemptNumber: 1, modelId: "m1", providerId: "openai", success: false, latencyMs: 120.4, error: { code: "TIMEOUT" } },
          { attemptNumber: 2, modelId: "m2", providerId: "google", success: true, latencyMs: 900, usage: { inputTokens: 10, outputTokens: 50 } },
        ],
      },
    });

    expect(ok).toBe(true);
    const attempts = m.executionAttempt.createMany.mock.calls[0][0] as { data: Array<Record<string, unknown>> };
    expect(attempts.data).toHaveLength(2);
    expect(attempts.data[0]).toMatchObject({ modelId: "m1", success: false, latencyMs: 120, errorCode: "TIMEOUT", finishReason: null });
    expect(attempts.data[1]).toMatchObject({ modelId: "m2", success: true, finishReason: "length", outputTokens: 50, errorCode: null });

    const outcome = m.requestOutcome.upsert.mock.calls[0][0] as { create: Record<string, unknown> };
    expect(outcome.create).toMatchObject({
      requestId: "req_1",
      executedModelId: "m2",
      taskType: "CODING",
      complexity: "MEDIUM",
      fallbackUsed: true,
      truncated: true,
      errored: false,
    });
  });

  it("never throws when the database fails", async () => {
    const { m, prisma } = mockPrisma();
    m.$transaction.mockRejectedValueOnce(new Error("db down"));
    await expect(
      recordExecutionOutcome(prisma, {
        requestId: "req_1",
        result: { success: false, executionAttempts: [] },
      }),
    ).resolves.toBe(false);
  });
});

describe("recordFeedback", () => {
  it("scopes the lookup to the session user's requests", async () => {
    const { m, prisma } = mockPrisma();
    m.request.findFirst.mockResolvedValue({ id: "req_1", taskType: "GENERAL", complexity: "LOW", selectedModelId: "m1" });

    const result = await recordFeedback(prisma, session, { requestId: "req_1", rating: 1, source: "playground" });

    expect(result).toEqual({ ok: true });
    expect(m.request.findFirst.mock.calls[0][0]).toMatchObject({ where: { id: "req_1", userId: "u1" } });
    const upsert = m.requestOutcome.upsert.mock.calls[0][0] as { update: Record<string, unknown> };
    expect(upsert.update).toMatchObject({ rating: 1, ratingSource: "playground" });
  });

  it("scopes business keys to their business", async () => {
    const { m, prisma } = mockPrisma();
    m.request.findFirst.mockResolvedValue(null);

    const result = await recordFeedback(prisma, businessKey, { requestId: "req_x", rating: -1, source: "api" });

    expect(result).toEqual({ ok: false, reason: "NOT_FOUND" });
    expect(m.request.findFirst.mock.calls[0][0]).toMatchObject({ where: { id: "req_x", businessId: "b1" } });
    expect(m.requestOutcome.upsert).not.toHaveBeenCalled();
  });

  it("rejects unauthenticated requesters without a query", async () => {
    const { m, prisma } = mockPrisma();
    const result = await recordFeedback(prisma, { authType: "none" } as Requester, { requestId: "r", rating: 1, source: "api" });
    expect(result).toEqual({ ok: false, reason: "UNAUTHENTICATED" });
    expect(m.request.findFirst).not.toHaveBeenCalled();
  });
});

describe("markRegenerated", () => {
  it("marks only an owned request", async () => {
    const { m, prisma } = mockPrisma();
    m.request.findFirst.mockResolvedValueOnce({ id: "req_1", taskType: null, complexity: null, selectedModelId: null });
    expect(await markRegenerated(prisma, session, "req_1")).toBe(true);
    expect((m.requestOutcome.upsert.mock.calls[0][0] as { update: unknown }).update).toEqual({ regenerated: true });

    m.request.findFirst.mockResolvedValueOnce(null);
    expect(await markRegenerated(prisma, session, "someone_elses")).toBe(false);
    expect(m.requestOutcome.upsert).toHaveBeenCalledTimes(1);
  });
});
