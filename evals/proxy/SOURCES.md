# Proxy data sources

Checked on 2026-12-08. The downloads are untrusted data: they go to
`data/external/<source>/` (git-ignored) and are never committed, never
unpickled and never executed. No Hugging Face token was needed.

| Source | URL | License | Size | Used? |
|---|---|---|---|---|
| SPROUT | https://huggingface.co/datasets/CARROT-LLM-Routing/SPROUT | **none stated** | 44,241 rows (train 30,968 / validation 6,636 / test 6,637), 581 MB Parquet | yes, through SPROUT-o3mini (same columns plus one) |
| SPROUT-o3mini | https://huggingface.co/datasets/CARROT-LLM-Routing/SPROUT-o3mini | **none stated** | 43,288 rows (train 30,301 / validation 6,493 / test 6,494) | **yes (download source)** |
| RouterBench | https://huggingface.co/datasets/withmartian/routerbench | none on the dataset card (the code repo is MIT) | 3 pickle files | **skipped**: pickle only |
| RouteLLM gpt4_dataset | https://huggingface.co/datasets/routellm/gpt4_dataset | Apache-2.0 | 119,101 rows, JSONL | **skipped**: one weak model per prompt |

## SPROUT / SPROUT-o3mini (CARROT paper, arXiv 2502.03261)

- **License**: the dataset cards have no `license` field and no body text
  (only the generated `dataset_info` block). With no clear license, Attentra
  uses the data **only locally** for offline evaluation: rows are not
  committed or redistributed, and the only text that leaves the cache is a
  handful of MATH and MMLU-Pro questions seeded into
  `evals/routing/checkable.jsonl` (those come from the original MATH and
  MMLU-Pro benchmarks, both MIT-licensed). No GPQA question is copied
  anywhere: GPQA's authors ask that its questions are not published in
  plain text.
- **Not gated**. Read through the datasets-server JSON API (`/filter`,
  paged 10 rows at a time, with retries) without any new dependency, so
  Parquet and `pyarrow` were not needed.
- **Columns**: `key`, `dataset`, `dataset_level`, `dataset_idx`, `prompt`,
  `golden_answer`, and for each model a struct with `response`,
  `num_input_tokens`, `num_output_tokens`, `score` and `judge_response`.
- **Models** (SPROUT): `aws-claude-3-5-sonnet-v1`, `aws-titan-text-premier-v1`,
  `openai-gpt-4o`, `openai-gpt-4o-mini`, `wxai-granite-3-2b-instruct-8k-max-tokens`,
  `wxai-granite-3-8b-instruct-8k-max-tokens`, `wxai-llama-3-1-70b-instruct`,
  `wxai-llama-3-1-8b-instruct`, `wxai-llama-3-2-1b-instruct`,
  `wxai-llama-3-2-3b-instruct`, `wxai-llama-3-3-70b-instruct`,
  `wxai-llama-3-405b-instruct`, `wxai-mixtral-8x7b-instruct-v01`.
  SPROUT-o3mini adds `openai-o3-mini`.
- **Sources inside SPROUT**: MATH (`lighteval/MATH`, levels 1–5), MMLU-Pro,
  GPQA (extended), MuSR (murder mysteries, object placements, team
  allocation), twelve RAGBench subsets (covidqa, cuad, delucionqa, emanual,
  expertqa, finqa, hagrid, hotpotqa, msmarco, pubmedqa, tatqa, techqa) and
  OpenHermes.
- **Scoring**: a judge LLM compares each response with the golden answer and
  writes a JSON verdict (`correctness_score`, `justification`). `score` is
  that correctness score, from 0.0 to 1.0, nearly always 0 or 1. The cards
  do not name the judge model; see the paper.
- **Quirks seen**: scores and token counts are sometimes strings ("1.0");
  some `openai-o3-mini` cells have an empty `response` but a score of 1.0.
  Attentra treats any empty response as a failed answer with no quality
  evidence, whatever the score says. The judge is sometimes wrong in both
  directions (for example, an MMLU-Pro answer of "(E)" scored 1.0 against a
  golden "G"); `proxy:sprout-checked` measures how often (see the summary).

## RouterBench (skipped)

The Hugging Face repo holds only `routerbench_0shot.pkl`,
`routerbench_5shot.pkl` and `routerbench_raw.pkl`; the datasets-server
reports "No (supported) data files". Loading a pickle can run arbitrary
code, and no trustworthy non-pickle copy (Parquet, JSON or CSV) was found,
so it is not used.

## RouteLLM gpt4_dataset (skipped)

Apache-2.0 JSONL with the columns `prompt`, `source`, `gpt4_response`,
`mixtral_response` and `mixtral_score` (GPT-4-judged 1–5 for the Mixtral
answer only; the GPT-4 answer is the unscored reference). There is no
second graded model on the same item, so it cannot show a spread between
tiers or the items where a cheap model fails and a strong one passes. It
would add only weak-tier evidence for one stand-in model, so it was left
out.
