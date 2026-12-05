/**
 * Attentra — Routing Feedback API
 *
 * Self-improving routing, step 1.
 *
 * POST /api/v1/feedback
 *
 *   { "request_id": "req_…", "rating": "up" | "down", "comment"?: string }
 *
 * Records an explicit rating for a request the caller owns. Accepts the
 * same credentials as /api/v1/chat/completions (session or Bearer key).
 * Ratings train Attentra's router; they never change billing.
 *
 * A request the caller does not own returns 404, exactly like a request
 * that does not exist, so ids of other callers cannot be probed.
 */

import { NextRequest, NextResponse } from "next/server";

import { resolveRequester } from "@/lib/auth/resolve-requester";
import { parseRating, recordFeedback } from "@/lib/outcomes";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

const MAX_COMMENT_LENGTH = 2000;
const ALLOWED_FIELDS = new Set(["request_id", "rating", "comment", "source"]);

function error(status: number, code: string, message: string) {
  return NextResponse.json({ success: false, error: { code, message } }, { status });
}

export async function POST(request: NextRequest) {
  let requester: Awaited<ReturnType<typeof resolveRequester>>;
  try {
    requester = await resolveRequester(request.headers);
  } catch {
    return error(503, "SERVICE_UNAVAILABLE", "Authentication is temporarily unavailable. Please retry.");
  }

  if (requester.authType === "none") {
    return error(401, "AUTHENTICATION", "Authentication required");
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return error(400, "INVALID_REQUEST", "Invalid JSON body");
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return error(400, "INVALID_REQUEST", "Body must be a JSON object");
  }

  const b = body as Record<string, unknown>;

  const unknownFields = Object.keys(b).filter((key) => !ALLOWED_FIELDS.has(key));
  if (unknownFields.length > 0) {
    return error(400, "INVALID_REQUEST", `Unrecognized field(s): ${unknownFields.join(", ")}`);
  }

  if (typeof b.request_id !== "string" || b.request_id.length === 0 || b.request_id.length > 100) {
    return error(400, "INVALID_REQUEST", "'request_id' must be a request id string");
  }

  const rating = parseRating(b.rating);
  if (rating === null) {
    return error(400, "INVALID_REQUEST", "'rating' must be \"up\" or \"down\"");
  }

  if (b.comment != null && (typeof b.comment !== "string" || b.comment.length > MAX_COMMENT_LENGTH)) {
    return error(400, "INVALID_REQUEST", `'comment' must be a string of at most ${MAX_COMMENT_LENGTH} characters`);
  }

  // Only browser sessions can claim the Playground as their source.
  const source = requester.authType === "session" && b.source === "playground" ? "playground" : "api";

  const result = await recordFeedback(prisma, requester, {
    requestId: b.request_id,
    rating,
    source,
    ...(typeof b.comment === "string" && b.comment.length > 0 && { comment: b.comment }),
  });

  if (!result.ok) {
    if (result.reason === "NOT_FOUND") {
      return error(404, "NOT_FOUND", "Request not found");
    }
    if (result.reason === "UNAUTHENTICATED") {
      return error(401, "AUTHENTICATION", "Authentication required");
    }
    return error(503, "SERVICE_UNAVAILABLE", "Feedback could not be saved. Please retry.");
  }

  return NextResponse.json({
    success: true,
    request_id: b.request_id,
    rating: rating === 1 ? "up" : "down",
  });
}
