/**
 * Attentra — Confirmation rules for console changes.
 *   normal     no confirmation
 *   sensitive  explicit confirmation (dialog)
 *   dangerous  typed confirmation of the exact phrase, plus a fresh code
 */

import type { Sensitivity } from "@/lib/settings/registry";

export function confirmationOk(
  level: Sensitivity,
  body: { confirmed?: unknown; confirmText?: unknown },
  phrase: string,
): boolean {
  if (level === "normal") return true;
  if (level === "sensitive") return body.confirmed === true || body.confirmText === phrase;
  return typeof body.confirmText === "string" && body.confirmText.trim() === phrase;
}
