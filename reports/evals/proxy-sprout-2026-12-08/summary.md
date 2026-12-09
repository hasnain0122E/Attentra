# Proxy eval run: sprout (CARROT-LLM-Routing/SPROUT-o3mini)

Items: 371 · result lines: 2968 · source: proxy:sprout

## Items per task × band (analyzer)

| Task | easy | medium | hard |
|---|---|---|---|
| GENERAL | 60 | 17 | 1 |
| CODING | 60 | 23 | 11 |
| REASONING | 60 | 10 | 2 |
| WRITING | 60 | 4 | 0 |
| SUMMARIZATION | 8 | 0 | 0 |
| TRANSLATION | 10 | 0 | 1 |
| ANALYSIS | 13 | 1 | 0 |
| EXTRACTION | 28 | 2 | 0 |

## Pass rate per model (score ≥ 4)

| Attentra model | Tier | Proxy model | Mapping | Answers | Empty | Pass rate | Pass rate (hard) | Mean cost |
|---|---|---|---|---|---|---|---|---|
| gpt-5-nano | LIGHT | openai-gpt-4o-mini | same-family | 371 | 0 | 82.7% | 86.7% | $0.000211 |
| gpt-5-mini | MID | openai-o3-mini | same-family | 371 | 1 | 90.3% | 93.3% | $0.002478 |
| gpt-5.4 | HEAVY | openai-gpt-4o | same-family | 371 | 0 | 83.8% | 93.3% | $0.007566 |
| claude-haiku-4-5-20251001 | LIGHT | wxai-mixtral-8x7b-instruct-v01 | stand-in | 371 | 0 | 71.4% | 66.7% | $0.002867 |
| claude-sonnet-5 | MID | wxai-llama-3-3-70b-instruct | stand-in | 371 | 0 | 82.7% | 66.7% | $0.004978 |
| claude-opus-5 | HEAVY | aws-claude-3-5-sonnet-v1 | same-family | 371 | 0 | 85.7% | 93.3% | $0.016398 |
| gemini-2.5-flash-lite | LIGHT | wxai-llama-3-1-8b-instruct | stand-in | 371 | 0 | 74.4% | 73.3% | $0.000363 |
| gemini-3.1-pro-preview | HEAVY | wxai-llama-3-405b-instruct | stand-in | 371 | 0 | 79.2% | 73.3% | $0.005580 |

## Tier spread

| Tier | Pass rate | Pass rate (hard cells) |
|---|---|---|
| LIGHT | 76.2% | 75.6% |
| MID | 86.5% | 80.0% |
| HEAVY | 82.9% | 86.7% |

Items where every LIGHT model fails and a HEAVY model passes: 19

## Counts per task × band × model

| Task | Band | gpt-5-nano | gpt-5-mini | gpt-5.4 | claude-haiku-4-5-20251001 | claude-sonnet-5 | claude-opus-5 | gemini-2.5-flash-lite | gemini-3.1-pro-preview |
|---|---|---|---|---|---|---|---|---|---|
| GENERAL | easy | 55/60 | 58/60 | 56/60 | 45/60 | 60/60 | 55/60 | 50/60 | 52/60 |
| GENERAL | medium | 14/17 | 14/17 | 15/17 | 14/17 | 11/17 | 15/17 | 11/17 | 14/17 |
| GENERAL | hard | 1/1 | 1/1 | 1/1 | 1/1 | 0/1 | 1/1 | 1/1 | 1/1 |
| CODING | easy | 51/60 | 55/60 | 53/60 | 35/60 | 50/60 | 52/60 | 44/60 | 53/60 |
| CODING | medium | 19/23 | 22/23 | 18/23 | 17/23 | 18/23 | 20/23 | 18/23 | 19/23 |
| CODING | hard | 9/11 | 10/11 | 10/11 | 6/11 | 8/11 | 10/11 | 7/11 | 7/11 |
| REASONING | easy | 55/60 | 59/60 | 55/60 | 52/60 | 52/60 | 56/60 | 50/60 | 46/60 |
| REASONING | medium | 6/10 | 8/10 | 8/10 | 7/10 | 8/10 | 8/10 | 6/10 | 7/10 |
| REASONING | hard | 2/2 | 2/2 | 2/2 | 2/2 | 2/2 | 2/2 | 2/2 | 2/2 |
| WRITING | easy | 39/60 | 47/60 | 36/60 | 35/60 | 41/60 | 39/60 | 35/60 | 37/60 |
| WRITING | medium | 4/4 | 4/4 | 4/4 | 3/4 | 3/4 | 4/4 | 2/4 | 4/4 |
| SUMMARIZATION | easy | 7/8 | 7/8 | 7/8 | 6/8 | 6/8 | 7/8 | 5/8 | 6/8 |
| TRANSLATION | easy | 9/10 | 10/10 | 10/10 | 10/10 | 9/10 | 10/10 | 9/10 | 9/10 |
| TRANSLATION | hard | 1/1 | 1/1 | 1/1 | 1/1 | 0/1 | 1/1 | 1/1 | 1/1 |
| ANALYSIS | easy | 10/13 | 11/13 | 11/13 | 10/13 | 12/13 | 11/13 | 11/13 | 11/13 |
| ANALYSIS | medium | 1/1 | 1/1 | 1/1 | 1/1 | 1/1 | 1/1 | 1/1 | 1/1 |
| EXTRACTION | easy | 22/28 | 23/28 | 21/28 | 18/28 | 24/28 | 24/28 | 21/28 | 22/28 |
| EXTRACTION | medium | 2/2 | 2/2 | 2/2 | 2/2 | 2/2 | 2/2 | 2/2 | 2/2 |

## Sample

Per-cell cap: 60 · seed: 1 · downloaded rows: 1598 · kept items: 371
Items by split: {"test":56,"validation":61,"train":254} (the split is part of every item id)
Items by source dataset: {"openhermes/teknium":139,"Idavidrein/gpqa/gpqa_extended":12,"ragbench/cuad":19,"ragbench/pubmedqa":4,"TAUR-Lab/MuSR/object_placements":32,"ragbench/expertqa":12,"TAUR-Lab/MuSR/team_allocation":22,"ragbench/msmarco":6,"ragbench/techqa":23,"MATH":36,"ragbench/covidqa":5,"TIGER-Lab/MMLU-Pro":30,"ragbench/delucionqa":3,"ragbench/emanual":8,"ragbench/finqa":4,"ragbench/hotpotqa":4,"TAUR-Lab/MuSR":5,"ragbench/tatqa":4,"ragbench/hagrid":3}
Empty task × band cells: WRITING/hard, SUMMARIZATION/medium, SUMMARIZATION/hard, TRANSLATION/medium, ANALYSIS/hard, EXTRACTION/hard

## Analyzer vs source-based guess

Task agreement: 30/232 (12.9%) · band agreement: 61/232 (26.3%)
Task confusion (source→analyzer): {"EXTRACTION→CODING":42,"REASONING→WRITING":38,"REASONING→CODING":27,"GENERAL→GENERAL":19,"REASONING→GENERAL":18,"REASONING→EXTRACTION":14,"SUMMARIZATION→GENERAL":8,"ANALYSIS→GENERAL":6,"EXTRACTION→GENERAL":6,"GENERAL→REASONING":6,"REASONING→REASONING":6,"SUMMARIZATION→CODING":5,"EXTRACTION→WRITING":5,"EXTRACTION→EXTRACTION":4,"SUMMARIZATION→TRANSLATION":4,"REASONING→ANALYSIS":3,"EXTRACTION→ANALYSIS":3,"SUMMARIZATION→REASONING":3,"GENERAL→CODING":2,"SUMMARIZATION→EXTRACTION":2,"EXTRACTION→REASONING":2,"GENERAL→TRANSLATION":2,"SUMMARIZATION→ANALYSIS":1,"ANALYSIS→CODING":1,"GENERAL→EXTRACTION":1,"ANALYSIS→EXTRACTION":1,"SUMMARIZATION→SUMMARIZATION":1,"REASONING→SUMMARIZATION":1,"SUMMARIZATION→WRITING":1}

Costs are recomputed from the dataset's token counts at the mapped Attentra model's prices (evals/proxy/model-map.json).

## Checker vs dataset judge (pass = judge score ≥ 0.75)

Compared answers: 543 · agreement: 82.0% · both pass 325 · both fail 120 · checker-only pass 0 · judge-only pass 98
Disagreement patterns: {"GPQA: checker found no final answer, judge pass":38,"MMLU-Pro: checker found no final answer, judge pass":27,"MATH: checker wrong value, judge pass":22,"MMLU-Pro: checker wrong value, judge pass":10,"GPQA: checker wrong value, judge pass":1}
