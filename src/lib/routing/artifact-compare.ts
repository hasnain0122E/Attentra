/**
 * Attentra — Quality artifact comparison (pure, no I/O).
 *
 * Re-scores routing cases with the trained artifact off and on, using the
 * same predictQuality / selectByQuality path the router uses when
 * ROUTING_QUALITY_ARTIFACT is on (the artifact is injected into the table,
 * not read from the environment), and summarizes what would change.
 */

import {
  predictQuality,
  selectByQuality,
  type DifficultyBand,
  type QualityPrediction,
  type QualityTable,
} from "./quality";
import type { QualityArtifact } from "./quality-artifact";
import type { ModelCandidate, ModelScore } from "./types";

export interface CompareCandidate {
  modelId: string;
  providerId: string;
  modelIdentifier: string;
  tier?: string | null;
  projectedCost: number;
}

export interface CompareCase {
  taskType: string;
  band: DifficultyBand;
  bar: number;
  /** Scored candidates in router order (non-empty). */
  candidates: CompareCandidate[];
}

export interface CaseResult {
  taskType: string;
  off: CompareCandidate;
  on: CompareCandidate;
  /** Candidate predictions in "on" that used an artifact cell vs fell back. */
  artifactCells: number;
  fallbackCells: number;
}

const LIGHT = "LIGHT";
const BANDS = new Set(["easy", "medium", "hard"]);

export interface DecisionRow {
  taskType: string | null;
  candidateModels: unknown;
}

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);

/** A decision row → comparison case, or null when it lacks the details. */
export function decisionToCase(row: DecisionRow, catalog: Map<string, Pick<ModelCandidate, "tier">>): CompareCase | null {
  const cm = row.candidateModels;
  if (!row.taskType || !isObj(cm) || !isObj(cm.quality) || !Array.isArray(cm.scored)) return null;
  const band = cm.quality.band;
  const bar = Number(cm.quality.bar);
  if (typeof band !== "string" || !BANDS.has(band) || !Number.isFinite(bar)) return null;
  const candidates: CompareCandidate[] = [];
  for (const s of cm.scored) {
    if (!isObj(s) || typeof s.modelId !== "string") continue;
    candidates.push({
      modelId: s.modelId,
      providerId: String(s.providerId ?? ""),
      modelIdentifier: String(s.modelIdentifier ?? s.modelId),
      tier: catalog.get(s.modelId)?.tier ?? null,
      projectedCost: Number(s.projectedCost ?? 0),
    });
  }
  return candidates.length ? { taskType: row.taskType, band: band as DifficultyBand, bar, candidates } : null;
}


function toScored(c: CompareCandidate): ModelScore {
  return {
    candidate: {
      modelId: c.modelId,
      providerId: c.providerId,
      modelIdentifier: c.modelIdentifier,
      displayName: c.modelIdentifier,
      tier: c.tier ?? undefined,
      capabilities: [],
      inputPricePer1k: 0,
      outputPricePer1k: 0,
      active: true,
    } as ModelCandidate,
    score: 0,
    factors: { costScore: 0, latencyScore: 0, capabilityScore: 0, projectedCost: c.projectedCost },
    explanation: "",
  };
}

/** Tables for the two arms: the base table without and with the artifact. */
export function compareTables(
  base: QualityTable,
  artifact: QualityArtifact | null,
): { off: QualityTable; on: QualityTable } {
  const off: QualityTable = { priors: base.priors, live: base.live, liveBand: base.liveBand };
  return { off, on: artifact ? { ...off, artifact } : off };
}

export function compareCase(c: CompareCase, off: QualityTable, on: QualityTable): CaseResult {
  const scored = c.candidates.map(toScored);
  const pick = (table: QualityTable) => {
    const preds = new Map<string, QualityPrediction>(
      scored.map((s) => [s.candidate.modelId, predictQuality(s.candidate, c.taskType, c.band, table)]),
    );
    return { id: selectByQuality(scored, preds, c.bar).selected.candidate.modelId, preds };
  };
  const a = pick(off);
  const b = pick(on);
  let artifactCells = 0;
  for (const p of b.preds.values()) if (p.sources[0]?.startsWith("artifact:")) artifactCells++;
  const byId = new Map(c.candidates.map((x) => [x.modelId, x]));
  return {
    taskType: c.taskType,
    off: byId.get(a.id)!,
    on: byId.get(b.id)!,
    artifactCells,
    fallbackCells: c.candidates.length - artifactCells,
  };
}

export interface CompareSummary {
  rows: number;
  changed: number;
  changedShare: number;
  topSwitches: Array<{ from: string; to: string; count: number }>;
  meanCostOff: number;
  meanCostOn: number;
  tierShareOff: Record<string, number>;
  tierShareOn: Record<string, number>;
  artifactCells: number;
  fallbackCells: number;
  warnings: string[];
}

function share(xs: string[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const x of xs) out[x] = (out[x] ?? 0) + 1;
  for (const k of Object.keys(out)) out[k] = Math.round((out[k] / xs.length) * 1000) / 1000;
  return out;
}

const isGoogle = (c: CompareCandidate) => c.providerId.toLowerCase().includes("google");
const tierOf = (c: CompareCandidate) => (c.tier ?? "UNKNOWN").toUpperCase();

/**
 * Summary plus guardrails:
 *  - a task type where "on" moves > 50% of its picks to a light-tier model
 *    (picks that changed and whose new model is LIGHT);
 *  - a task type where Google models lose all their share, or take all of it.
 */
export function summarize(results: CaseResult[]): CompareSummary {
  const n = results.length;
  const changed = results.filter((r) => r.off.modelId !== r.on.modelId);
  const switches = new Map<string, { from: string; to: string; count: number }>();
  for (const r of changed) {
    const k = `${r.off.modelId}|${r.on.modelId}`;
    const e = switches.get(k) ?? { from: r.off.modelIdentifier, to: r.on.modelIdentifier, count: 0 };
    e.count++;
    switches.set(k, e);
  }

  const warnings: string[] = [];
  const byTask = new Map<string, CaseResult[]>();
  for (const r of results) byTask.set(r.taskType, [...(byTask.get(r.taskType) ?? []), r]);
  for (const [task, rs] of [...byTask].sort(([a], [b]) => a.localeCompare(b))) {
    const toLight = rs.filter((r) => r.off.modelId !== r.on.modelId && tierOf(r.on) === LIGHT).length;
    if (toLight / rs.length > 0.5) {
      warnings.push(
        `${task}: "on" moves ${toLight}/${rs.length} picks (${Math.round((toLight / rs.length) * 100)}%) to a light-tier model`,
      );
    }
    const gOff = rs.filter((r) => isGoogle(r.off)).length;
    const gOn = rs.filter((r) => isGoogle(r.on)).length;
    if (gOff > 0 && gOn === 0) warnings.push(`${task}: Google models lose all their share (${gOff}/${rs.length} → 0)`);
    if (gOn === rs.length && gOff < rs.length) {
      warnings.push(`${task}: Google models take all picks (${gOff}/${rs.length} → ${gOn}/${rs.length})`);
    }
  }

  const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
  return {
    rows: n,
    changed: changed.length,
    changedShare: n ? Math.round((changed.length / n) * 1000) / 1000 : 0,
    topSwitches: [...switches.values()].sort((a, b) => b.count - a.count || a.from.localeCompare(b.from)).slice(0, 10),
    meanCostOff: mean(results.map((r) => r.off.projectedCost)),
    meanCostOn: mean(results.map((r) => r.on.projectedCost)),
    tierShareOff: share(results.map((r) => tierOf(r.off))),
    tierShareOn: share(results.map((r) => tierOf(r.on))),
    artifactCells: results.reduce((a, r) => a + r.artifactCells, 0),
    fallbackCells: results.reduce((a, r) => a + r.fallbackCells, 0),
    warnings,
  };
}

/** Plain-text report of a summary. */
export function renderCompare(s: CompareSummary, source: string): string {
  const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
  const tiers = (o: Record<string, number>) =>
    Object.entries(o)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${k} ${pct(v)}`)
      .join(", ") || "—";
  return [
    `Quality artifact comparison (${source})`,
    `Rows compared: ${s.rows}`,
    `Picks that change: ${s.changed} (${pct(s.changedShare)})`,
    `Estimated cost per request: off $${s.meanCostOff.toFixed(6)} · on $${s.meanCostOn.toFixed(6)}`,
    `Tier share off: ${tiers(s.tierShareOff)}`,
    `Tier share on:  ${tiers(s.tierShareOn)}`,
    `Predictions from artifact cells: ${s.artifactCells} · fallback (today's logic): ${s.fallbackCells}`,
    "Top switches (off → on):",
    ...(s.topSwitches.length ? s.topSwitches.map((x) => `  ${x.count}× ${x.from} → ${x.to}`) : ["  none"]),
    "Guardrails:",
    ...(s.warnings.length ? s.warnings.map((w) => `  ⚠ ${w}`) : ["  none triggered"]),
  ].join("\n");
}
