import { beforeEach, describe, expect, it, vi } from "vitest";

import { NextRequest } from "next/server";

const { mockAuth, fakePrisma, memberships } = vi.hoisted(() => {
  const memberships = new Set<string>();
  return {
    memberships,
    mockAuth: vi.fn(),
    fakePrisma: {
      membership: {
        findUnique: vi.fn(async ({ where }: { where: { userId_businessId: { userId: string; businessId: string } } }) => {
          const { userId, businessId } = where.userId_businessId;
          return memberships.has(`${userId}|${businessId}`) ? { id: "m1" } : null;
        }),
      },
      request: { findMany: vi.fn(async () => []) },
      business: { findUnique: vi.fn(async () => ({ baselineModel: { displayName: "Baseline" } })) },
      model: { findFirst: vi.fn(async () => null), findMany: vi.fn(async () => []) },
      provider: { findMany: vi.fn(async () => []) },
      executionAttempt: { findMany: vi.fn(async () => []) },
      routingArtifact: { findMany: vi.fn(async () => []) },
      modelQualityPrior: { aggregate: vi.fn(async () => ({ _count: { _all: 0 }, _max: { updatedAt: null } })) },
    },
  };
});

vi.mock("@/auth", () => ({ auth: mockAuth }));
vi.mock("@/lib/prisma", () => ({ prisma: fakePrisma }));

const notFoundError = new Error("NEXT_NOT_FOUND");
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw notFoundError;
  },
  redirect: vi.fn(),
}));

import { GET as businessReport } from "@/app/api/business/[businessId]/savings-report/route";
import { GET as consumerReport } from "@/app/api/dashboard/savings-report/route";
import { GET as adminInsights } from "@/app/api/admin/routing-insights/route";
import { isAdminEmail, parseAdminEmails, readRoutingSettings, requireAdminOrNotFound } from "@/lib/insights/admin";

const lastWhere = (): Record<string, unknown> => (fakePrisma.request.findMany.mock.calls as unknown as Array<[{ where: Record<string, unknown> }]>)[0][0].where;

const req = (url: string) => new NextRequest(new URL(url, "http://localhost"));

beforeEach(() => {
  vi.clearAllMocks();
  memberships.clear();
  delete process.env.ADMIN_EMAILS;
});

describe("business savings report", () => {
  it("rejects signed-out callers", async () => {
    mockAuth.mockResolvedValue(null);
    const res = await businessReport(req("/api/business/biz_a/savings-report"), { params: { businessId: "biz_a" } });
    expect(res.status).toBe(401);
    expect(fakePrisma.request.findMany).not.toHaveBeenCalled();
  });

  it("does not let a member of one business read another business", async () => {
    memberships.add("user_1|biz_a");
    mockAuth.mockResolvedValue({ user: { id: "user_1", email: "a@example.com" } });

    const res = await businessReport(req("/api/business/biz_b/savings-report"), { params: { businessId: "biz_b" } });
    expect(res.status).toBe(403);
    expect(fakePrisma.request.findMany).not.toHaveBeenCalled();
  });

  it("scopes a member's report to their own business, real traffic by default", async () => {
    memberships.add("user_1|biz_a");
    mockAuth.mockResolvedValue({ user: { id: "user_1", email: "a@example.com" } });

    const res = await businessReport(req("/api/business/biz_a/savings-report?days=7"), { params: { businessId: "biz_a" } });
    expect(res.status).toBe(200);
    const where = lastWhere();
    expect(where.businessId).toBe("biz_a");
    expect(where.NOT).toEqual({ id: { startsWith: "syn_" } });
    const body = await res.json();
    expect(body.data.baselineModel).toBe("Baseline");
    expect(body.data.totals.requestCount).toBe(0);
  });

  it("returns CSV when asked", async () => {
    memberships.add("user_1|biz_a");
    mockAuth.mockResolvedValue({ user: { id: "user_1" } });
    const res = await businessReport(req("/api/business/biz_a/savings-report?format=csv"), { params: { businessId: "biz_a" } });
    expect(res.headers.get("content-type")).toContain("text/csv");
    expect((await res.text()).startsWith("created_at,request_id")).toBe(true);
  });

  it("rejects an invalid range", async () => {
    memberships.add("user_1|biz_a");
    mockAuth.mockResolvedValue({ user: { id: "user_1" } });
    const res = await businessReport(req("/api/business/biz_a/savings-report?days=3"), { params: { businessId: "biz_a" } });
    expect(res.status).toBe(400);
  });
});

describe("consumer savings report", () => {
  it("only reads the session user's personal requests", async () => {
    mockAuth.mockResolvedValue({ user: { id: "user_9" } });
    const res = await consumerReport(req("/api/dashboard/savings-report?userId=someone_else"));
    expect(res.status).toBe(200);
    const where = lastWhere();
    expect(where.userId).toBe("user_9");
    expect(where.businessId).toBeNull();
  });

  it("rejects signed-out callers", async () => {
    mockAuth.mockResolvedValue(null);
    expect((await consumerReport(req("/api/dashboard/savings-report"))).status).toBe(401);
  });
});

describe("admin routing insights", () => {
  it("parses ADMIN_EMAILS case-insensitively; empty means nobody", () => {
    expect([...parseAdminEmails(" A@x.com, b@y.com ,,")]).toEqual(["a@x.com", "b@y.com"]);
    expect(isAdminEmail("a@X.com", "a@x.com")).toBe(true);
    expect(isAdminEmail("a@x.com", "")).toBe(false);
    expect(isAdminEmail("a@x.com", undefined)).toBe(false);
    expect(isAdminEmail(null, "a@x.com")).toBe(false);
  });

  it("returns 404 from the API for signed-out users, non-admins and when unset", async () => {
    mockAuth.mockResolvedValue(null);
    expect((await adminInsights(req("/api/admin/routing-insights"))).status).toBe(404);

    process.env.ADMIN_EMAILS = "boss@example.com";
    mockAuth.mockResolvedValue({ user: { id: "u", email: "member@example.com" } });
    expect((await adminInsights(req("/api/admin/routing-insights"))).status).toBe(404);

    delete process.env.ADMIN_EMAILS;
    mockAuth.mockResolvedValue({ user: { id: "u", email: "boss@example.com" } });
    expect((await adminInsights(req("/api/admin/routing-insights"))).status).toBe(404);
    expect(fakePrisma.request.findMany).not.toHaveBeenCalled();
  });

  it("serves admins", async () => {
    process.env.ADMIN_EMAILS = "boss@example.com";
    mockAuth.mockResolvedValue({ user: { id: "u", email: "Boss@Example.com" } });
    const res = await adminInsights(req("/api/admin/routing-insights?days=7&synthetic=only"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.evalRun).toBeNull();
    expect(body.data.settings.map((s: { name: string }) => s.name)).toContain("ROUTING_BANDIT_MODE");
    expect(lastWhere().id).toEqual({ startsWith: "syn_" });
  });

  it("the page guard calls notFound() for non-admins and passes admins", async () => {
    process.env.ADMIN_EMAILS = "boss@example.com";
    mockAuth.mockResolvedValue({ user: { id: "u", email: "member@example.com" } });
    await expect(requireAdminOrNotFound()).rejects.toBe(notFoundError);
    mockAuth.mockResolvedValue(null);
    await expect(requireAdminOrNotFound()).rejects.toBe(notFoundError);
    mockAuth.mockResolvedValue({ user: { id: "u", email: "boss@example.com" } });
    await expect(requireAdminOrNotFound()).resolves.toBe("boss@example.com");
  });

  it("shows routing switch values only", () => {
    const settings = readRoutingSettings({ ROUTING_BANDIT_MODE: "shadow", OPENAI_API_KEY: "secret" } as unknown as NodeJS.ProcessEnv);
    expect(settings.find((s) => s.name === "ROUTING_BANDIT_MODE")?.value).toBe("shadow");
    expect(settings.find((s) => s.name === "ROUTING_QUALITY_MODE")?.value).toBe("(unset)");
    expect(JSON.stringify(settings)).not.toContain("secret");
  });
});
