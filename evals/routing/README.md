# Routing eval set

`prompts.jsonl` holds the labelled prompts used to measure model quality
per task type and difficulty (self-improving routing, step 2).

Each line:

```json
{"id": "code-hard-01", "task": "CODING", "difficulty": "hard",
 "prompt": "...", "rubric": "what a 5/5 answer must do",
 "reference": "optional exact answer", "max_tokens": 2048}
```

- `task`: one of GENERAL, CODING, REASONING, WRITING, SUMMARIZATION,
  TRANSLATION, ANALYSIS, EXTRACTION.
- `difficulty`: easy, medium or hard (maps to LOW / MEDIUM / HIGH).
- `rubric` is read by the judge; keep it specific and checkable.
- Ids are stable: never reuse an id for a different prompt.

## Running

```bash
npm run eval:routing -- --dry-run          # validate + show the plan, no spend
npm run eval:routing -- --limit 10         # smoke test
npm run eval:routing                       # full run
npm run eval:routing -- --save             # also write ModelQualityPrior rows
npm run eval:routing -- --resume reports/evals/<runId>   # continue a run
```

Needs `DATABASE_URL` and provider keys. A full run makes
(items × models) answer calls plus one or two judge calls per answer.
Results land in `reports/evals/<runId>/` (`results.jsonl`, `summary.md`).

## Judge

The primary judge (`EVAL_JUDGE_MODEL` or `--judge`) grades every answer
1–5 against the rubric. Answers from the judge's own provider are also
graded by a cross-family judge (`EVAL_CROSS_JUDGE_MODEL` or
`--cross-judge`) and the scores are averaged. Before trusting a new judge,
grade ~50 answers by hand and check agreement.
