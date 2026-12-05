import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import type { Embedder } from "@/lib/providers/embeddings";
import { analyzeRequest } from "@/lib/routing/analyzer";
import {
  isTaskClassifierModel,
  predictTask,
  trainTaskClassifier,
  type TaskClassifierModel,
} from "@/lib/routing/classifier";
import {
  difficultyBandAccuracy,
  stratifiedSplit,
  taskAccuracy,
} from "@/lib/routing/classifier-eval";
import {
  applyEmbeddingClassifier,
  classificationText,
  classifierMode,
  classifyWithEmbeddings,
  MAX_EMBED_CHARS,
  resetClassifierRuntime,
} from "@/lib/routing/classifier-runtime";
import type { RoutingRequest } from "@/lib/routing/types";

// 4-d toy space: axis 0 = coding, 1 = translation, 2 = easy, 3 = hard
const CODE_EASY = [1, 0, 1, 0];
const CODE_HARD = [1, 0, 0, 1];
const TRANS_EASY = [0, 1, 1, 0];
const TRANS_HARD = [0, 1, 0, 1];

function toyModel(): TaskClassifierModel {
  return trainTaskClassifier(
    [
      { embedding: CODE_EASY, task: "CODING", difficulty: "easy" },
      { embedding: CODE_HARD, task: "CODING", difficulty: "hard" },
      { embedding: TRANS_EASY, task: "TRANSLATION", difficulty: "easy" },
      { embedding: TRANS_HARD, task: "TRANSLATION", difficulty: "hard" },
    ],
    { embeddingModel: "toy", now: new Date("2026-12-05T00:00:00Z") },
  );
}

function toyEmbedder(map: Record<string, number[]>, calls: string[] = []): Embedder {
  return {
    model: "toy",
    async embed(texts) {
      calls.push(...texts);
      return texts.map((t) => map[t] ?? [0, 0, 0, 0]);
    },
  };
}

const req = (content: string, extra: Partial<RoutingRequest> = {}): RoutingRequest => ({
  messages: [{ role: "user", content }],
  ...extra,
});

beforeEach(() => {
  resetClassifierRuntime();
  vi.restoreAllMocks();
});

describe("classifier core", () => {
  it("predicts the nearest task and a difficulty on 0–1", () => {
    const model = toyModel();
    const easyCode = predictTask(model, [0.9, 0.1, 0.8, 0.1]);
    expect(easyCode.taskType).toBe("CODING");
    expect(easyCode.confidence).toBeGreaterThan(0.9);
    expect(easyCode.difficulty).toBeLessThan(0.2);

    const hardTrans = predictTask(model, [0.1, 0.9, 0.1, 0.9]);
    expect(hardTrans.taskType).toBe("TRANSLATION");
    expect(hardTrans.difficulty).toBeGreaterThan(0.8);
  });

  it("is invariant to vector scale", () => {
    const model = toyModel();
    expect(predictTask(model, [2, 0, 2, 0])).toEqual(predictTask(model, [1, 0, 1, 0]));
  });

  it("round-trips through JSON and validates", () => {
    const model = JSON.parse(JSON.stringify(toyModel()));
    expect(isTaskClassifierModel(model)).toBe(true);
    expect(isTaskClassifierModel({ dims: 3 })).toBe(false);
  });

  it("rejects inconsistent dimensions", () => {
    expect(() =>
      trainTaskClassifier(
        [
          { embedding: [1, 0], task: "CODING", difficulty: "easy" },
          { embedding: [1, 0, 0], task: "WRITING", difficulty: "easy" },
        ],
        { embeddingModel: "toy" },
      ),
    ).toThrow();
  });
});

describe("classifier evaluation helpers", () => {
  it("stratified split is deterministic and holds out ~20% per group", () => {
    const items = Array.from({ length: 50 }, (_, i) => ({
      id: `x${i}`,
      task: (i % 2 ? "CODING" : "WRITING") as "CODING" | "WRITING",
      difficulty: "easy" as const,
    }));
    const a = stratifiedSplit(items);
    const b = stratifiedSplit(items);
    expect(a.holdout.map((x) => x.id)).toEqual(b.holdout.map((x) => x.id));
    expect(a.holdout.length).toBe(10);
    expect(a.train.length + a.holdout.length).toBe(50);
  });

  it("computes task and difficulty-band accuracy", () => {
    const acc = taskAccuracy([
      { truth: "CODING", predicted: "CODING" },
      { truth: "CODING", predicted: "WRITING" },
      { truth: "WRITING", predicted: "WRITING" },
    ]);
    expect(acc.accuracy).toBeCloseTo(2 / 3);
    expect(acc.perTask.CODING.accuracy).toBe(0.5);
    expect(
      difficultyBandAccuracy([
        { truth: "easy", predicted: 0.1 },
        { truth: "medium", predicted: 0.5 },
        { truth: "hard", predicted: 0.5 },
      ]),
    ).toBeCloseTo(2 / 3);
  });
});

describe("classifier runtime", () => {
  it("mode defaults to off", () => {
    expect(classifierMode(undefined)).toBe("off");
    expect(classifierMode("ON")).toBe("on");
    expect(classifierMode("shadow")).toBe("shadow");
    expect(classifierMode("yes")).toBe("off");
  });

  it("embeds only user text, keeping the end of long input", () => {
    const long = "a".repeat(MAX_EMBED_CHARS) + "TAIL";
    const text = classificationText([
      { role: "system", content: "SYSTEM" },
      { role: "user", content: long },
    ]);
    expect(text).not.toContain("SYSTEM");
    expect(text.endsWith("TAIL")).toBe(true);
    expect(text.length).toBe(MAX_EMBED_CHARS);
  });

  it("off mode never calls the embedder", async () => {
    const calls: string[] = [];
    const r = req("translate hola");
    const out = await applyEmbeddingClassifier(r, {
      mode: "off",
      embedder: toyEmbedder({}, calls),
      loadModel: async () => toyModel(),
    });
    expect(out).toBe(r);
    expect(calls).toEqual([]);
  });

  it("on mode sets task and difficulty hints when confident", async () => {
    const out = await applyEmbeddingClassifier(req("hard translation"), {
      mode: "on",
      embedder: toyEmbedder({ "hard translation": TRANS_HARD }),
      loadModel: async () => toyModel(),
    });
    expect(out.taskTypeHint).toBe("TRANSLATION");
    expect(out.difficultyHint).toBeGreaterThan(0.8);
  });

  it("on mode keeps keyword task when not confident but still passes difficulty", async () => {
    vi.stubEnv("ROUTING_CLASSIFIER_MIN_CONFIDENCE", "0.9");
    const out = await applyEmbeddingClassifier(req("ambiguous"), {
      mode: "on",
      embedder: toyEmbedder({ ambiguous: [1, 1, 1, 0] }),
      loadModel: async () => toyModel(),
    });
    vi.unstubAllEnvs();
    expect(out.taskTypeHint).toBeUndefined();
    expect(out.difficultyHint).toBeDefined();
  });

  it("explicit task hints always win", async () => {
    const calls: string[] = [];
    const r = req("x", { taskTypeHint: "WRITING" });
    expect(
      await applyEmbeddingClassifier(r, { mode: "on", embedder: toyEmbedder({}, calls), loadModel: async () => toyModel() }),
    ).toBe(r);
    expect(calls).toEqual([]);
  });

  it("shadow mode logs but does not change the request", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const r = req("code it");
    const out = await applyEmbeddingClassifier(r, {
      mode: "shadow",
      embedder: toyEmbedder({ "code it": CODE_EASY }),
      loadModel: async () => toyModel(),
    });
    expect(out).toBe(r);
    expect(info).toHaveBeenCalledTimes(1);
    expect(String(info.mock.calls[0][1])).toContain('"embeddingTask":"CODING"');
  });

  it("falls back on timeout, missing key, missing model or model mismatch", async () => {
    const failing: Embedder = { model: "toy", embed: () => Promise.reject(new Error("timeout")) };
    expect(await classifyWithEmbeddings(req("x").messages, { embedder: failing, loadModel: async () => toyModel() })).toBeNull();
    expect(await classifyWithEmbeddings(req("x").messages, { embedder: null, loadModel: async () => toyModel() })).toBeNull();
    expect(await classifyWithEmbeddings(req("x").messages, { embedder: toyEmbedder({}), loadModel: async () => null })).toBeNull();
    const other = { ...toyModel(), embeddingModel: "other" };
    expect(await classifyWithEmbeddings(req("x").messages, { embedder: toyEmbedder({}), loadModel: async () => other })).toBeNull();
    const wrongDims: Embedder = { model: "toy", embed: async () => [[1, 0]] };
    expect(await classifyWithEmbeddings(req("x").messages, { embedder: wrongDims, loadModel: async () => toyModel() })).toBeNull();
  });

  it("caches embeddings for repeated text", async () => {
    const calls: string[] = [];
    const deps = { embedder: toyEmbedder({ again: CODE_EASY }, calls), loadModel: async () => toyModel() };
    const first = await classifyWithEmbeddings(req("again").messages, deps);
    const second = await classifyWithEmbeddings(req("again").messages, deps);
    expect(calls).toEqual(["again"]);
    expect(first?.cached).toBe(false);
    expect(second?.cached).toBe(true);
  });
});

describe("difficulty hint in complexity", () => {
  it("replaces the keyword difficulty signal", () => {
    const easy = analyzeRequest([{ role: "user", content: "Prove it rigorously step by step" }], undefined, undefined, 0);
    const hard = analyzeRequest([{ role: "user", content: "hi" }], "REASONING", undefined, 1);
    expect(easy.complexity.signals.difficultyScore).toBe(0);
    expect(hard.complexity.signals.difficultyScore).toBe(1);
    expect(hard.complexity.complexity).toBe("HIGH");
  });
});
