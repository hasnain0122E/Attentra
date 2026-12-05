/**
 * Attentra — Request ownership filter for outcome writes.
 *
 * Same rules as request history: a session or personal key owns the
 * requests of its user; a business key owns the requests of its business.
 * Never trust client-supplied ownership.
 */

import type { Requester } from "@/lib/auth/resolve-requester";

export type RequestOwnerFilter =
  | { userId: string }
  | { businessId: string };

/** Ownership filter for the authenticated requester, or null if none. */
export function requestOwnerFilter(requester: Requester): RequestOwnerFilter | null {
  switch (requester.authType) {
    case "session":
    case "personalApiKey":
      return { userId: requester.userId };
    case "apiKey":
      return { businessId: requester.businessId };
    default:
      return null;
  }
}
