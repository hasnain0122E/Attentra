# Code-checked proxy run: sprout (number/choice checkers on clean golden answers)

Items: 68 · result lines: 544 · source: proxy:sprout-checked

## Items per task × band (analyzer)

| Task | easy | medium | hard |
|---|---|---|---|
| GENERAL | 19 | 12 | 0 |
| CODING | 17 | 1 | 0 |
| REASONING | 8 | 1 | 0 |
| WRITING | 1 | 0 | 0 |
| SUMMARIZATION | 1 | 0 | 0 |
| TRANSLATION | 2 | 0 | 0 |
| ANALYSIS | 2 | 0 | 0 |
| EXTRACTION | 4 | 0 | 0 |

## Pass rate per model (score ≥ 4)

| Attentra model | Tier | Proxy model | Mapping | Answers | Empty | Pass rate | Pass rate (hard) | Mean cost |
|---|---|---|---|---|---|---|---|---|
| gpt-5-nano | LIGHT | openai-gpt-4o-mini | same-family | 68 | 0 | 64.7% | n/a | $0.000193 |
| gpt-5-mini | MID | openai-o3-mini | same-family | 68 | 1 | 66.2% | n/a | $0.002582 |
| gpt-5.4 | HEAVY | openai-gpt-4o | same-family | 68 | 0 | 73.5% | n/a | $0.005661 |
| claude-haiku-4-5-20251001 | LIGHT | wxai-mixtral-8x7b-instruct-v01 | stand-in | 68 | 0 | 29.4% | n/a | $0.001686 |
| claude-sonnet-5 | MID | wxai-llama-3-3-70b-instruct | stand-in | 68 | 0 | 73.5% | n/a | $0.004064 |
| claude-opus-5 | HEAVY | aws-claude-3-5-sonnet-v1 | same-family | 68 | 0 | 67.6% | n/a | $0.008990 |
| gemini-2.5-flash-lite | LIGHT | wxai-llama-3-1-8b-instruct | stand-in | 68 | 0 | 48.5% | n/a | $0.000526 |
| gemini-3.1-pro-preview | HEAVY | wxai-llama-3-405b-instruct | stand-in | 68 | 0 | 54.4% | n/a | $0.003131 |

## Tier spread

| Tier | Pass rate | Pass rate (hard cells) |
|---|---|---|
| LIGHT | 47.5% | n/a |
| MID | 69.9% | n/a |
| HEAVY | 65.2% | n/a |

Items where every LIGHT model fails and a HEAVY model passes: 11

## Counts per task × band × model

| Task | Band | gpt-5-nano | gpt-5-mini | gpt-5.4 | claude-haiku-4-5-20251001 | claude-sonnet-5 | claude-opus-5 | gemini-2.5-flash-lite | gemini-3.1-pro-preview |
|---|---|---|---|---|---|---|---|---|---|
| GENERAL | easy | 16/19 | 12/19 | 17/19 | 10/19 | 15/19 | 14/19 | 12/19 | 12/19 |
| GENERAL | medium | 7/12 | 5/12 | 9/12 | 3/12 | 9/12 | 7/12 | 5/12 | 8/12 |
| CODING | easy | 10/17 | 14/17 | 11/17 | 2/17 | 11/17 | 10/17 | 6/17 | 6/17 |
| CODING | medium | 1/1 | 1/1 | 1/1 | 1/1 | 1/1 | 1/1 | 1/1 | 1/1 |
| REASONING | easy | 4/8 | 5/8 | 5/8 | 2/8 | 6/8 | 6/8 | 3/8 | 5/8 |
| REASONING | medium | 1/1 | 1/1 | 1/1 | 1/1 | 1/1 | 1/1 | 1/1 | 1/1 |
| WRITING | easy | 0/1 | 0/1 | 0/1 | 0/1 | 1/1 | 0/1 | 0/1 | 0/1 |
| SUMMARIZATION | easy | 1/1 | 1/1 | 1/1 | 0/1 | 1/1 | 1/1 | 1/1 | 1/1 |
| TRANSLATION | easy | 1/2 | 2/2 | 2/2 | 1/2 | 1/2 | 1/2 | 1/2 | 1/2 |
| ANALYSIS | easy | 0/2 | 0/2 | 0/2 | 0/2 | 0/2 | 1/2 | 0/2 | 0/2 |
| EXTRACTION | easy | 3/4 | 4/4 | 3/4 | 0/4 | 4/4 | 4/4 | 3/4 | 2/4 |

## Checker vs dataset judge (pass = judge score ≥ 0.75)

Compared answers: 543 · agreement: 82.0% · both pass 325 · both fail 120 · checker-only pass 0 · judge-only pass 98
Disagreement patterns: {"GPQA: checker found no final answer, judge pass":38,"MMLU-Pro: checker found no final answer, judge pass":27,"MATH: checker wrong value, judge pass":22,"MMLU-Pro: checker wrong value, judge pass":10,"GPQA: checker wrong value, judge pass":1}
