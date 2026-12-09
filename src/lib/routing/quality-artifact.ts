/**
 * Attentra — Trained quality artifact loader (self-improving routing, step 6)
 *
 * The offline Python trainer (ml/) publishes a lookup table to
 * RoutingArtifact "quality-model". When ROUTING_QUALITY_ARTIFACT=on, the
 * quality store attaches it to the QualityTable and predictQuality uses a
 * cell's p as the prior (pseudo-count min(n, ARTIFACT_PRIOR_MAX_WEIGHT)) in place
 * of the tier prior. No model binary is loaded and nothing is trained here.
 *
 * Cached for CACHE_TTL_MS. Never throws: anything odd → null (today's logic).
 */

import { prisma } from "@/lib/prisma";
import { settingRaw } from "@/lib/settings/runtime";

export type QualityArtifactMode = "off" | "on";

export const QUALITY_ARTIFACT_NAME = "quality-model";
export const ARTIFACT_CACHE_TTL_MS = 10 * 60_000;

export interface QualityArtifactCell {
  p: number;
  n: number;
}

export interface QualityArtifact {
  version: number;
  trainedAt: string;
  /** Keyed `${modelId}|${taskType}|${band}`. */
  cells: Map<string, QualityArtifactCell>;
}

/** ROUTING_QUALITY_ARTIFACT → mode. Anything but "on" is "off". */
export function qualityArtifactMode(raw = settingRaw("ROUTING_QUALITY_ARTIFACT")): QualityArtifactMode {
  return (raw ?? "").trim().toLowerCase() === "on" ? "on" : "off";
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Validate a stored row. Returns null unless schema 1 and every cell is sane. */
export function parseQualityArtifact(row: { version?: unknown; payload?: unknown } | null | undefined): QualityArtifact | null {
  if (!row || !isObj(row.payload)) return null;
  const { payload } = row;
  if (payload.schema !== 1 || !isObj(payload.cells)) return null;
  const version = Number(row.version);
  if (!Number.isInteger(version) || version < 1) return null;
  const cells = new Map<string, QualityArtifactCell>();
  for (const [key, c] of Object.entries(payload.cells)) {
    if (!isObj(c) || key.split("|").length !== 3) return null;
    const p = c.p;
    const n = c.n;
    if (typeof p !== "number" || !Number.isFinite(p) || p < 0 || p > 1) return null;
    if (typeof n !== "number" || !Number.isFinite(n) || n < 0) return null;
    cells.set(key, { p, n });
  }
  return { version, trainedAt: typeof payload.trainedAt === "string" ? payload.trainedAt : "", cells };
}

let cache: { at: number; artifact: QualityArtifact | null } | null = null;
let warned = false;

/** Cached quality artifact, or null. Never throws. */
export async function loadQualityArtifact(now: number = Date.now()): Promise<QualityArtifact | null> {
  if (cache && now - cache.at < ARTIFACT_CACHE_TTL_MS) return cache.artifact;
  let artifact: QualityArtifact | null = null;
  try {
    const row = await prisma.routingArtifact.findUnique({
      where: { name: QUALITY_ARTIFACT_NAME },
      select: { version: true, payload: true },
    });
    artifact = parseQualityArtifact(row);
    if (row && !artifact && !warned) {
      warned = true;
      console.warn("[routing] quality-model artifact is invalid; ignoring it.");
    }
  } catch (error) {
    if (!warned) {
      warned = true;
      console.warn("[routing] quality-model artifact unavailable.", error instanceof Error ? error.message : "unknown");
    }
  }
  cache = { at: now, artifact };
  return artifact;
}

/** Clear the in-process cache (tests). */
export function resetQualityArtifactCache(): void {
  cache = null;
  warned = false;
}
