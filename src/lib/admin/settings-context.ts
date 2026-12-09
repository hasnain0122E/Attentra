/**
 * Attentra — Data the settings page and API need to validate and assess
 * a change (active models, providers, artifact gate).
 */

import type { PrismaClient } from "@prisma/client";

import { loadQualityArtifacts } from "@/lib/insights/admin";

export async function loadSettingsContext(prisma: PrismaClient) {
  const [models, providers, artifacts] = await Promise.all([
    prisma.model.findMany({
      where: { active: true },
      orderBy: { modelIdentifier: "asc" },
      select: { modelIdentifier: true, displayName: true, provider: { select: { name: true } } },
    }),
    prisma.provider.findMany({ select: { name: true }, orderBy: { name: "asc" } }),
    loadQualityArtifacts(prisma),
  ]);
  const providerModels: Record<string, string[]> = {};
  for (const m of models) (providerModels[m.provider.name.toLowerCase()] ??= []).push(m.modelIdentifier);
  const gate = artifacts.live?.gate;
  return {
    models: models.map((m) => ({ identifier: m.modelIdentifier, name: m.displayName, provider: m.provider.name })),
    providerNames: providers.map((p) => p.name),
    providerModels,
    artifactGatePassed: artifacts.live ? (gate === "passed" ? true : gate === "failed" ? false : null) : null,
  };
}
