import { readFileSync } from "fs";

import { describe, expect, it } from "vitest";

import {
  checkConstraints,
  checkExtraction,
  checkJson,
  extractChoice,
  extractFinalNumber,
  runCheck,
  validateCheck,
  validateSchema,
  type CodeRunner,
} from "@/lib/evals/checkers";
import { runCodeTests, sandboxAvailability } from "@/lib/evals/code-sandbox";
import { parseEvalDataset } from "@/lib/evals/dataset";

describe("number checker", () => {
  it("extracts the final number", () => {
    expect(extractFinalNumber("so x = 3, then \\boxed{\\frac{3}{4}}")).toBe(0.75);
    expect(extractFinalNumber("Steps 1, 2, 3.\nAnswer: 1,234.5")).toBe(1234.5);
    expect(extractFinalNumber("The answer is −14.")).toBe(-14);
    expect(extractFinalNumber("first 10 then 20")).toBe(20);
    expect(extractFinalNumber("no digits")).toBeUndefined();
  });

  it("passes within tolerance and fails otherwise", () => {
    expect(runCheck({ kind: "number", answer: 80 }, "Answer: 80").score).toBe(5);
    expect(runCheck({ kind: "number", answer: 80 }, "Answer: 81").score).toBe(1);
    expect(runCheck({ kind: "number", answer: 4775.59, tolerance: 0.006 }, "Answer: $4,775.59").pass).toBe(true);
  });
});

describe("choice and exact checkers", () => {
  it("reads the final letter", () => {
    expect(extractChoice("Reasoning... The answer is (G).")).toBe("G");
    expect(extractChoice("B")).toBe("B");
    expect(extractChoice("Answer: d")).toBe("D");
    expect(runCheck({ kind: "choice", answer: "B" }, "I pick A at first, but the answer is B").pass).toBe(true);
    expect(runCheck({ kind: "choice", answer: "B" }, "no letter here").reason).toMatch(/no choice/);
  });

  it("normalizes case, whitespace and punctuation; accepts aliases", () => {
    expect(runCheck({ kind: "exact", answer: "Mercury" }, "  mercury. ").pass).toBe(true);
    expect(runCheck({ kind: "exact", answer: "USA", aliases: ["United States"] }, "united states!").pass).toBe(true);
    expect(runCheck({ kind: "exact", answer: "Mercury" }, "Venus").pass).toBe(false);
  });

  it("regex must / must-not", () => {
    expect(runCheck({ kind: "regex", must: ["^\\d+$"] }, "123").pass).toBe(true);
    expect(runCheck({ kind: "regex", mustNot: ["sorry"], flags: "i" }, "Sorry!").pass).toBe(false);
  });
});

describe("json and extraction checkers", () => {
  const schema = {
    type: "object" as const,
    required: ["items"],
    additionalProperties: false,
    properties: { items: { type: "array" as const, minItems: 1, maxItems: 2, items: { type: "string" as const, enum: ["a", "b"] } } },
  };

  it("validates the schema subset", () => {
    expect(validateSchema({ items: ["a"] }, schema)).toEqual([]);
    expect(validateSchema({ items: [] }, schema).join()).toMatch(/fewer/);
    expect(validateSchema({ items: ["c"] }, schema).join()).toMatch(/enum/);
    expect(validateSchema({ items: ["a"], x: 1 }, schema).join()).toMatch(/not allowed/);
    expect(validateSchema({ n: 1.5 }, { type: "object", properties: { n: { type: "integer" } } }).join()).toMatch(/integer/);
    expect(validateSchema("ab12", { type: "string", pattern: "^[a-z]+\\d+$" })).toEqual([]);
  });

  it("accepts one fenced block, refuses two", () => {
    expect(checkJson('```json\n{"items":["b"]}\n```', schema).pass).toBe(true);
    expect(checkJson('```json\n{"items":["b"]}\n```\n```json\n{}\n```', schema).pass).toBe(false);
    expect(checkJson("not json", schema).pass).toBe(false);
  });

  it("scores extraction by fraction of fields, below pass when any field is wrong", () => {
    const fields = { a: "Leeds", b: 3, c: "88-ZX", d: null };
    expect(checkExtraction('{"a":"leeds","b":"3","c":"88-ZX","d":null}', fields).score).toBe(5);
    const partial = checkExtraction('{"a":"Leeds","b":4,"c":"88-ZX","d":null}', fields);
    expect(partial.score).toBe(3.25);
    expect(partial.pass).toBe(false);
  });
});

describe("constraints checker", () => {
  it("checks words, sentences, bullets, terms and ending", () => {
    const text = "- one fresh idea\n- two\n- three\nThank you.";
    const ok = checkConstraints(text, { kind: "constraints", bullets: 3, maxWords: 10, required: ["fresh"], forbidden: ["sorry"], endsWith: "Thank you." });
    expect(ok.score).toBe(5);
    const bad = checkConstraints(text, { kind: "constraints", bullets: 2, maxWords: 10, required: ["fresh"] });
    expect(bad.pass).toBe(false);
    expect(bad.score).toBeGreaterThan(1);
    expect(bad.score).toBeLessThan(4);
    expect(checkConstraints("One. Two! Three?", { kind: "constraints", maxSentences: 2 }).pass).toBe(false);
  });
});

describe("code_tests checker", () => {
  const tests = [{ args: [[1, 2, 3]], expected: 6 }, { args: [[]], expected: 0 }];

  it("needs manual review without a runner", () => {
    const c = runCheck({ kind: "code_tests", functionName: "sum", tests }, "function sum(a){return 0}");
    expect(c.needsReview).toBe(true);
  });

  it("scores with an injected runner", () => {
    const runner: CodeRunner = () => ({ ok: true, passed: 1, total: 2, reason: "" });
    const c = runCheck({ kind: "code_tests", functionName: "sum", tests }, "```js\nfunction sum(){}\n```", { codeRunner: runner });
    expect(c.score).toBe(2.5);
  });

  it("refuses to run on Node < 25 unless EVAL_CODE_SANDBOX=vm", () => {
    expect(sandboxAvailability({}, 24).ok).toBe(false);
    expect(sandboxAvailability({ EVAL_CODE_SANDBOX: "vm" }, 24).ok).toBe(true);
    expect(sandboxAvailability({}, 25).ok).toBe(true);
    expect(sandboxAvailability({ EVAL_CODE_SANDBOX: "off" }, 25).ok).toBe(false);
  });

  it("runs code in the child-process sandbox: pass, timeout, no host access", () => {
    const prev = process.env.EVAL_CODE_SANDBOX;
    process.env.EVAL_CODE_SANDBOX = "vm";
    try {
      expect(runCodeTests("function sum(a){return a.reduce((x,y)=>x+y,0)}", "sum", tests)).toMatchObject({ ok: true, passed: 2 });
      expect(runCodeTests("function sum(a){while(true){}}", "sum", tests).reason).toMatch(/timeout|killed/);
      const probe = runCodeTests("function sum(){return typeof require + typeof process + typeof fetch}", "sum", [
        { args: [], expected: "undefinedundefinedundefined" },
      ]);
      expect(probe.passed).toBe(1);
      expect(runCodeTests("function sum(){return this.constructor.constructor('return process')()}", "sum", tests).passed).toBe(0);
    } finally {
      if (prev === undefined) delete process.env.EVAL_CODE_SANDBOX;
      else process.env.EVAL_CODE_SANDBOX = prev;
    }
  }, 20_000);
});

describe("dataset with checks", () => {
  it("stays backward compatible and validates checks", () => {
    const base = { id: "x", task: "GENERAL", difficulty: "easy", prompt: "Hi there", rubric: "Says hi" };
    expect(parseEvalDataset(JSON.stringify(base)).items[0].check).toBeUndefined();
    const withCheck = parseEvalDataset(JSON.stringify({ ...base, check: { kind: "number", answer: 3 } }));
    expect(withCheck.items[0].check).toEqual({ kind: "number", answer: 3 });
    expect(parseEvalDataset(JSON.stringify({ ...base, check: { kind: "nope" } })).errors[0]).toMatch(/unknown check/);
    expect(validateCheck({ kind: "choice", answer: "AB" })).toMatch(/single letter/);
  });

  it("checkable.jsonl and confirm-40.jsonl parse cleanly", () => {
    const chk = parseEvalDataset(readFileSync("evals/routing/checkable.jsonl", "utf8"));
    expect(chk.errors).toEqual([]);
    expect(chk.items.length).toBeGreaterThanOrEqual(160);
    expect(chk.items.every((i) => i.check)).toBe(true);
    const conf = parseEvalDataset(readFileSync("evals/routing/confirm-40.jsonl", "utf8"));
    expect(conf.errors).toEqual([]);
    expect(conf.items).toHaveLength(40);
  });
});
