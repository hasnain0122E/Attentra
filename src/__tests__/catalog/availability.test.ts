import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";
import {
  holdRejectedModels,
  isOnUnavailableHold,
  isProviderModelRejection,
  UNAVAILABLE_HOLD_MS,
} from "@/lib/catalog/availability";

const rejected = {
  modelId: "m1",
  providerId: "openai",
  success: false,
  error: {
    code: "MODEL_UNAVAILABLE",
    message: "Google model not found: models/gemini-2.5-flash-lite is no longer available to new users",
  },
};

describe("isProviderModelRejection", () => {
  it("matches a provider's model-not-found error", () => {
    expect(isProviderModelRejection(rejected)).toBe(true);
  });

  it("ignores internal routing errors with the same code", () => {
    expect(
      isProviderModelRejection({
        modelId: "m1",
        success: false,
        error: { code: "MODEL_UNAVAILABLE", message: 'No execution adapter registered for provider "x".' },
      }),
    ).toBe(false);
  });

  it("ignores other failures and successes", () => {
    expect(isProviderModelRejection({ modelId: "m1", success: false, error: { code: "RATE_LIMIT", message: "model not found" } })).toBe(false);
    expect(isProviderModelRejection({ modelId: "m1", success: true })).toBe(false);
  });
});

describe("isOnUnavailableHold", () => {
  it("holds for the hold window, then releases", () => {
    const now = new Date();
    expect(isOnUnavailableHold({ unavailableAt: null }, now)).toBe(false);
    expect(isOnUnavailableHold({ unavailableAt: new Date(now.getTime() - 1000) }, now)).toBe(true);
    expect(isOnUnavailableHold({ unavailableAt: new Date(now.getTime() - UNAVAILABLE_HOLD_MS - 1) }, now)).toBe(false);
  });
});

describe("holdRejectedModels", () => {
  it("deactivates rejected models with time and reason", async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const prisma = { model: { updateMany } } as unknown as PrismaClient;

    const held = await holdRejectedModels(prisma, [rejected, { modelId: "m2", success: true }]);

    expect(held).toBe(1);
    expect(updateMany).toHaveBeenCalledTimes(1);
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: "m1" },
      data: expect.objectContaining({ active: false, unavailableAt: expect.any(Date), unavailableReason: expect.stringContaining("no longer available") }),
    });
  });

  it("never holds Gemini models by default, so fallback stays demonstrable", async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const prisma = { model: { updateMany } } as unknown as PrismaClient;

    const held = await holdRejectedModels(prisma, [{ ...rejected, providerId: "google" }]);

    expect(held).toBe(0);
    expect(updateMany).not.toHaveBeenCalled();
  });

  it("holds Gemini models when the exemption is turned off", async () => {
    vi.stubEnv("MODEL_HOLD_EXEMPT_PROVIDERS", "");
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const prisma = { model: { updateMany } } as unknown as PrismaClient;

    await expect(holdRejectedModels(prisma, [{ ...rejected, providerId: "google" }])).resolves.toBe(1);
    vi.unstubAllEnvs();
  });

  it("never throws when the database fails", async () => {
    const prisma = { model: { updateMany: vi.fn().mockRejectedValue(new Error("db down")) } } as unknown as PrismaClient;
    await expect(holdRejectedModels(prisma, [rejected])).resolves.toBe(0);
  });
});
