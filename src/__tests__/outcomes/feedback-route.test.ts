import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockResolveRequester, mockRecordFeedback } = vi.hoisted(() => ({
  mockResolveRequester: vi.fn(),
  mockRecordFeedback: vi.fn(),
}));

vi.mock("@/lib/auth/resolve-requester", () => ({ resolveRequester: mockResolveRequester }));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/outcomes", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/outcomes")>();
  return { ...actual, recordFeedback: mockRecordFeedback };
});

import { POST } from "@/app/api/v1/feedback/route";

function req(body: unknown) {
  return new NextRequest("http://localhost/api/v1/feedback", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

const session = { authType: "session", userId: "u1", businessId: null, apiKeyId: null };
const apiKey = { authType: "apiKey", userId: null, businessId: "b1", apiKeyId: "k1" };

beforeEach(() => {
  mockResolveRequester.mockReset();
  mockRecordFeedback.mockReset();
});

describe("POST /api/v1/feedback", () => {
  it("401 without credentials", async () => {
    mockResolveRequester.mockResolvedValue({ authType: "none" });
    const res = await POST(req({ request_id: "req_1", rating: "up" }));
    expect(res.status).toBe(401);
    expect(mockRecordFeedback).not.toHaveBeenCalled();
  });

  it("records a rating for the caller", async () => {
    mockResolveRequester.mockResolvedValue(session);
    mockRecordFeedback.mockResolvedValue({ ok: true });
    const res = await POST(req({ request_id: "req_1", rating: "down", comment: "wrong", source: "playground" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, request_id: "req_1", rating: "down" });
    expect(mockRecordFeedback).toHaveBeenCalledWith({}, session, {
      requestId: "req_1",
      rating: -1,
      source: "playground",
      comment: "wrong",
    });
  });

  it("API keys cannot claim the playground source", async () => {
    mockResolveRequester.mockResolvedValue(apiKey);
    mockRecordFeedback.mockResolvedValue({ ok: true });
    await POST(req({ request_id: "req_1", rating: "up", source: "playground" }));
    expect(mockRecordFeedback.mock.calls[0][2].source).toBe("api");
  });

  it("404 for a request the caller does not own", async () => {
    mockResolveRequester.mockResolvedValue(apiKey);
    mockRecordFeedback.mockResolvedValue({ ok: false, reason: "NOT_FOUND" });
    const res = await POST(req({ request_id: "req_other", rating: "up" }));
    expect(res.status).toBe(404);
  });

  it("400 for invalid input", async () => {
    mockResolveRequester.mockResolvedValue(session);
    for (const body of [
      { rating: "up" },
      { request_id: "req_1", rating: "great" },
      { request_id: "req_1", rating: "up", extra: 1 },
      { request_id: "req_1", rating: "up", comment: "x".repeat(2001) },
    ]) {
      const res = await POST(req(body));
      expect(res.status).toBe(400);
    }
    expect(mockRecordFeedback).not.toHaveBeenCalled();
  });
});
