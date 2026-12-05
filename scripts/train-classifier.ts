/**
 * Attentra — Train the embedding task classifier (self-improving routing, step 3)
 *
 * 1. Embeds every prompt in the eval set.
 * 2. Splits 80/20 stratified by task × difficulty.
 * 3. Trains a nearest-centroid classifier on the 80%.
 * 4. Reports holdout accuracy next to the keyword analyzer on the same 20%.
 * 5. With --save, retrains on 100% and stores it as the "task-classifier"
 *    RoutingArtifact used by the router when ROUTING_CLASSIFIER_MODE is
 *    "shadow" or "on".
 *
 * Usage:
 *   npm run classifier:train -- [--dataset evals/routing/prompts.jsonl] [--save]
 *
 * Requires OPENAI_API_KEY (embeddings) and, for --save, DATABASE_URL.
 * Cost: one embedding call per prompt (~300 short texts: well under $0.01).
 */

import { readFileSync } from "fs";

import { PrismaClient } from "@prisma/client";

import { parseEvalDataset } from "../src/lib/evals";
import { createOpenAIEmbedder } from "../src/lib/providers/embeddings";
import { analyzeRequest } from "../src/lib/routing/analyzer";
import { predictTask, trainTaskClassifier, type TrainingSample } from "../src/lib/routing/classifier";
import {
  difficultyBandAccuracy,
  stratifiedSplit,
  taskAccuracy,
} from "../src/lib/routing/classifier-eval";
import { TASK_CLASSIFIER_ARTIFACT } from "../src/lib/routing/classifier-runtime";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i !== -1 ? process.argv[i + 1] : undefined;
}

const BATCH = 100;
const pct = (x: number) => `${(x * 100).toFixed(1)}%`;

async function main() {
  const dataset = arg("dataset") ?? "evals/routing/prompts.jsonl";
  const { items, errors } = parseEvalDataset(readFileSync(dataset, "utf8"));
  if (errors.length) throw new Error(`Dataset errors:\n  ${errors.join("\n  ")}`);

  const embedder = createOpenAIEmbedder();
  if (!embedder) throw new Error("OPENAI_API_KEY is not set");

  console.log(`Embedding ${items.length} prompts with ${embedder.model}…`);
  const vectors: number[][] = [];
  for (let i = 0; i < items.length; i += BATCH) {
    const batch = items.slice(i, i + BATCH).map((it) => it.prompt.slice(-8000));
    vectors.push(...(await embedder.embed(batch, { timeoutMs: 60_000 })));
  }

  const labelled = items.map((it, i) => ({ ...it, embedding: vectors[i] }));
  const { train, holdout } = stratifiedSplit(labelled);
  const toSample = (x: (typeof labelled)[number]): TrainingSample => ({
    embedding: x.embedding,
    task: x.task,
    difficulty: x.difficulty,
  });

  const model = trainTaskClassifier(train.map(toSample), { embeddingModel: embedder.model });

  const embeddingRows = holdout.map((x) => ({ x, p: predictTask(model, x.embedding) }));
  const embeddingAcc = taskAccuracy(embeddingRows.map(({ x, p }) => ({ truth: x.task, predicted: p.taskType })));
  const keywordAcc = taskAccuracy(
    holdout.map((x) => ({
      truth: x.task,
      predicted: analyzeRequest([{ role: "user", content: x.prompt }]).taskType,
    })),
  );
  const embeddingDiff = difficultyBandAccuracy(
    embeddingRows.map(({ x, p }) => ({ truth: x.difficulty, predicted: p.difficulty })),
  );
  const keywordDiff = holdout.filter((x) => {
    const level = analyzeRequest([{ role: "user", content: x.prompt }]).complexity.complexity;
    return { easy: "LOW", medium: "MEDIUM", hard: "HIGH" }[x.difficulty] === level;
  }).length / Math.max(1, holdout.length);

  console.log(`\nTrain ${train.length} · Holdout ${holdout.length}\n`);
  console.log("| Task | Holdout n | Keyword | Embedding |");
  console.log("|---|---|---|---|");
  for (const task of Object.keys(embeddingAcc.perTask).sort()) {
    console.log(
      `| ${task} | ${embeddingAcc.perTask[task].total} | ${pct(keywordAcc.perTask[task]?.accuracy ?? 0)} | ${pct(embeddingAcc.perTask[task].accuracy)} |`,
    );
  }
  console.log(`| **All tasks** | ${holdout.length} | ${pct(keywordAcc.accuracy)} | ${pct(embeddingAcc.accuracy)} |`);
  console.log(`| **Difficulty band** | ${holdout.length} | ${pct(keywordDiff)} | ${pct(embeddingDiff)} |`);

  if (process.argv.includes("--save")) {
    const full = trainTaskClassifier(labelled.map(toSample), { embeddingModel: embedder.model });
    full.metrics = {
      holdoutTaskAccuracy: embeddingAcc.accuracy,
      holdoutKeywordTaskAccuracy: keywordAcc.accuracy,
      holdoutDifficultyBandAccuracy: embeddingDiff,
      holdoutKeywordDifficultyBandAccuracy: keywordDiff,
    };
    const prisma = new PrismaClient();
    try {
      const existing = await prisma.routingArtifact.findUnique({ where: { name: TASK_CLASSIFIER_ARTIFACT } });
      const payload = JSON.parse(JSON.stringify(full));
      await prisma.routingArtifact.upsert({
        where: { name: TASK_CLASSIFIER_ARTIFACT },
        create: { name: TASK_CLASSIFIER_ARTIFACT, version: 1, payload, metrics: full.metrics },
        update: { version: (existing?.version ?? 0) + 1, payload, metrics: full.metrics },
      });
      console.log(`\nSaved ${TASK_CLASSIFIER_ARTIFACT} (trained on all ${labelled.length} prompts).`);
    } finally {
      await prisma.$disconnect();
    }
  }
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
