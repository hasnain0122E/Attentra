/**
 * Attentra — Console action catalogue: sensitivity and typed phrase.
 */

import type { Sensitivity } from "@/lib/settings/registry";

export interface ActionSpec {
  level: Sensitivity;
  /** Phrase to type for dangerous actions. */
  phrase?: string;
  bootstrapOnly?: boolean;
  label: string;
}

export const ACTIONS: Record<string, ActionSpec> = {
  "price-sync": { level: "normal", label: "Run price sync" },
  "catalog-sync": { level: "normal", label: "Run catalog sync" },
  "db-status": { level: "normal", label: "Database status" },
  "reload-settings": { level: "normal", label: "Reload settings" },
  "model-active": { level: "sensitive", label: "Activate or deactivate a model" },
  "clear-hold": { level: "sensitive", label: "Clear a model hold" },
  "quality-rollback": { level: "dangerous", phrase: "rollback quality model", label: "Roll back the quality model" },
  "synthetic-counts": { level: "normal", label: "Count synthetic data" },
  "synthetic-delete": { level: "dangerous", phrase: "delete synthetic data", label: "Delete synthetic data" },
  "admin-add": { level: "dangerous", phrase: "add admin", bootstrapOnly: true, label: "Add an admin" },
  "admin-remove": { level: "dangerous", phrase: "remove admin", bootstrapOnly: true, label: "Remove an admin" },
  "factor-reset": { level: "dangerous", phrase: "reset second factor", bootstrapOnly: true, label: "Reset an admin's second factor" },
  "sessions-revoke-user": { level: "sensitive", bootstrapOnly: true, label: "Sign an admin out everywhere" },
};
