/**
 * Attentra — Embedding task classifier (pure)
 *
 * Self-improving routing, step 3.
 *
 * Nearest-centroid classifier over normalized embeddings:
 *   - task type:  softmax over cosine similarity to each task centroid
 *   - difficulty: expected value over easy/medium/hard centroids
 *                 (easy = 0, medium = 0.5, hard = 1)
 *
 * Training and inference are plain arithmetic, so the trained model is a
 * small JSON document and prediction runs in microseconds in-process.
 */

import { ROUTING_TASK_TYPES, type RoutingTaskType } from "./types";

export type DifficultyLabel = "easy" | "medium" | "hard";

export const DIFFICULTY_VALUE: Record<DifficultyLabel, number> = {
  easy: 0,
  medium: 0.5,
  hard: 1,
};

/** A trained classifier, stored as JSON. */
export interface TaskClassifierModel {
  version: number;
  embeddingModel: string;
  dims: number;
  temperature: number;
  taskCentroids: Partial<Record<RoutingTaskType, number[]>>;
  difficultyCentroids: Partial<Record<DifficultyLabel, number[]>>;
  trainedAt: string;
  samples: number;
  metrics?: Record<string, number>;
}

export interface TrainingSample {
  embedding: number[];
  task: RoutingTaskType;
  difficulty: DifficultyLabel;
}

export interface TaskPrediction {
  taskType: RoutingTaskType;
  /** Probability of the predicted task (0–1). */
  confidence: number;
  probabilities: Partial<Record<RoutingTaskType, number>>;
  /** Predicted difficulty on a 0–1 scale. */
  difficulty: number;
}

/** Default softmax temperature for cosine similarities. */
export const DEFAULT_TEMPERATURE = 0.05;

export function normalize(v: number[]): number[] {
  let norm = 0;
  for (const x of v) norm += x * x;
  norm = Math.sqrt(norm);
  if (norm === 0) return v.slice();
  return v.map((x) => x / norm);
}

export function dot(a: number[], b: number[]): number {
  const n = Math.min(a.length, b.length);
  let s = 0;
  for (let i = 0; i < n; i++) s += a[i] * b[i];
  return s;
}

function centroid(vectors: number[][]): number[] {
  const dims = vectors[0].length;
  const sum = new Array<number>(dims).fill(0);
  for (const v of vectors) for (let i = 0; i < dims; i++) sum[i] += v[i];
  return normalize(sum);
}

function softmax(values: number[], temperature: number): number[] {
  const scaled = values.map((v) => v / temperature);
  const max = Math.max(...scaled);
  const exps = scaled.map((v) => Math.exp(v - max));
  const total = exps.reduce((a, b) => a + b, 0);
  return exps.map((e) => e / total);
}

const round = (n: number) => Math.round(n * 10000) / 10000;

/** Train a nearest-centroid classifier from labelled embeddings. */
export function trainTaskClassifier(
  samples: TrainingSample[],
  options: { embeddingModel: string; temperature?: number; now?: Date },
): TaskClassifierModel {
  if (samples.length === 0) throw new Error("No training samples");
  const dims = samples[0].embedding.length;

  const byTask = new Map<RoutingTaskType, number[][]>();
  const byDifficulty = new Map<DifficultyLabel, number[][]>();
  for (const s of samples) {
    if (s.embedding.length !== dims) throw new Error("Inconsistent embedding dimensions");
    const v = normalize(s.embedding);
    byTask.set(s.task, [...(byTask.get(s.task) ?? []), v]);
    byDifficulty.set(s.difficulty, [...(byDifficulty.get(s.difficulty) ?? []), v]);
  }

  const taskCentroids: TaskClassifierModel["taskCentroids"] = {};
  for (const [task, vectors] of byTask) taskCentroids[task] = centroid(vectors);
  const difficultyCentroids: TaskClassifierModel["difficultyCentroids"] = {};
  for (const [d, vectors] of byDifficulty) difficultyCentroids[d] = centroid(vectors);

  return {
    version: 1,
    embeddingModel: options.embeddingModel,
    dims,
    temperature: options.temperature ?? DEFAULT_TEMPERATURE,
    taskCentroids,
    difficultyCentroids,
    trainedAt: (options.now ?? new Date()).toISOString(),
    samples: samples.length,
  };
}

/** Predict task type and difficulty for one embedding. */
export function predictTask(model: TaskClassifierModel, embedding: number[]): TaskPrediction {
  const v = normalize(embedding);

  const tasks = ROUTING_TASK_TYPES.filter((t) => model.taskCentroids[t]);
  const taskProbs = softmax(
    tasks.map((t) => dot(v, model.taskCentroids[t]!)),
    model.temperature,
  );
  let best = 0;
  for (let i = 1; i < tasks.length; i++) if (taskProbs[i] > taskProbs[best]) best = i;

  const labels = (Object.keys(DIFFICULTY_VALUE) as DifficultyLabel[]).filter(
    (d) => model.difficultyCentroids[d],
  );
  let difficulty = 0;
  if (labels.length > 0) {
    const dProbs = softmax(
      labels.map((d) => dot(v, model.difficultyCentroids[d]!)),
      model.temperature,
    );
    difficulty = labels.reduce((sum, d, i) => sum + DIFFICULTY_VALUE[d] * dProbs[i], 0);
  }

  const probabilities: TaskPrediction["probabilities"] = {};
  tasks.forEach((t, i) => (probabilities[t] = round(taskProbs[i])));

  return {
    taskType: tasks[best],
    confidence: round(taskProbs[best]),
    probabilities,
    difficulty: round(difficulty),
  };
}

/** Basic structural validation for a model loaded from storage. */
export function isTaskClassifierModel(value: unknown): value is TaskClassifierModel {
  if (!value || typeof value !== "object") return false;
  const m = value as Partial<TaskClassifierModel>;
  return (
    typeof m.embeddingModel === "string" &&
    typeof m.dims === "number" &&
    typeof m.temperature === "number" &&
    !!m.taskCentroids &&
    Object.keys(m.taskCentroids).length >= 2 &&
    !!m.difficultyCentroids
  );
}
