# Routing eval 2026-12-06T09-48-26-801Z

Items: 16 · Models: claude-haiku-4-5-20251001, claude-sonnet-5, claude-opus-5, gpt-5-nano, gpt-5-mini, gpt-5.4, gemini-2.5-flash-lite, gemini-3.1-pro-preview · Judges: claude-sonnet-5, gpt-5.5

Answer cost: $0.688043 · Judge cost: $0.546126

## Policies

| Policy | Items | Pass rate (≥4) | Mean score | Total cost | Cost per good answer | Cost vs baseline | Fallback rate |
|---|---|---|---|---|---|---|---|
| baseline (claude-opus-5) | 16 | 87.5% | 4.47 | $0.418570 | $0.029898 | 0.0% | n/a |
| attentra balanced | 16 | 87.5% | 4.69 | $0.077238 | $0.005517 | -81.5% | 50.0% |
| attentra cost_optimized | 16 | 87.5% | 4.69 | $0.077238 | $0.005517 | -81.5% | 50.0% |
| attentra quality_first | 16 | 93.8% | 4.75 | $0.079499 | $0.005300 | -81.0% | 100.0% |
| oracle (cheapest passing) | 16 | 100.0% | 4.72 | $0.034926 | $0.002183 | -91.7% | n/a |
| attentra balanced (holdout) | 10 | 90.0% | 4.70 | $0.072446 | $0.008050 | -82.7% | 50.0% |
| attentra quality (bar 0.75, holdout) | 10 | 90.0% | 4.70 | $0.072446 | $0.008050 | -82.7% | 20.0% |
| oracle (holdout) | 10 | 100.0% | 4.75 | $0.031973 | $0.003197 | -92.4% | n/a |

## Quality by task, difficulty and model

| Task | Difficulty | Model | n | Mean score | Pass rate | Mean cost | Mean latency |
|---|---|---|---|---|---|---|---|
| ANALYSIS | easy | claude-haiku-4-5-20251001 | 1 | 5.00 | 100.0% | $0.000248 | 1093 ms |
| ANALYSIS | easy | claude-sonnet-5 | 1 | 5.00 | 100.0% | $0.001334 | 1863 ms |
| ANALYSIS | easy | gpt-5-nano | 1 | 5.00 | 100.0% | $0.000082 | 1461 ms |
| ANALYSIS | easy | claude-opus-5 | 1 | 5.00 | 100.0% | $0.003760 | 2757 ms |
| ANALYSIS | easy | gpt-5.4 | 1 | 5.00 | 100.0% | $0.000138 | 820 ms |
| ANALYSIS | easy | gpt-5-mini | 1 | 5.00 | 100.0% | $0.000156 | 2125 ms |
| ANALYSIS | easy | gemini-2.5-flash-lite | 1 | 1.00 | 0.0% | $0.000000 | 0 ms |
| ANALYSIS | easy | gemini-3.1-pro-preview | 1 | 1.00 | 0.0% | $0.000000 | 0 ms |
| ANALYSIS | hard | claude-sonnet-5 | 1 | 5.00 | 100.0% | $0.008872 | 10817 ms |
| ANALYSIS | hard | gpt-5.4 | 1 | 5.00 | 100.0% | $0.009633 | 8775 ms |
| ANALYSIS | hard | gpt-5-mini | 1 | 5.00 | 100.0% | $0.002758 | 16065 ms |
| ANALYSIS | hard | claude-opus-5 | 1 | 5.00 | 100.0% | $0.058630 | 36687 ms |
| ANALYSIS | hard | claude-haiku-4-5-20251001 | 1 | 4.00 | 100.0% | $0.001824 | 4871 ms |
| ANALYSIS | hard | gpt-5-nano | 1 | 4.00 | 100.0% | $0.001191 | 10919 ms |
| ANALYSIS | hard | gemini-2.5-flash-lite | 1 | 1.00 | 0.0% | $0.000000 | 0 ms |
| ANALYSIS | hard | gemini-3.1-pro-preview | 1 | 1.00 | 0.0% | $0.000000 | 0 ms |
| CODING | easy | claude-haiku-4-5-20251001 | 1 | 5.00 | 100.0% | $0.002882 | 5049 ms |
| CODING | easy | claude-opus-5 | 1 | 5.00 | 100.0% | $0.014685 | 8527 ms |
| CODING | easy | gpt-5.4 | 1 | 5.00 | 100.0% | $0.000673 | 1051 ms |
| CODING | easy | gpt-5-mini | 1 | 5.00 | 100.0% | $0.000972 | 5222 ms |
| CODING | easy | gpt-5-nano | 1 | 5.00 | 100.0% | $0.000653 | 7398 ms |
| CODING | easy | claude-sonnet-5 | 1 | 4.50 | 100.0% | $0.008484 | 7862 ms |
| CODING | easy | gemini-2.5-flash-lite | 1 | 1.00 | 0.0% | $0.000000 | 0 ms |
| CODING | easy | gemini-3.1-pro-preview | 1 | 1.00 | 0.0% | $0.000000 | 0 ms |
| CODING | hard | gpt-5.4 | 1 | 5.00 | 100.0% | $0.023608 | 16254 ms |
| CODING | hard | claude-haiku-4-5-20251001 | 1 | 4.00 | 100.0% | $0.010275 | 16365 ms |
| CODING | hard | gpt-5-nano | 1 | 1.00 | 0.0% | $0.000821 | 0 ms |
| CODING | hard | claude-sonnet-5 | 1 | 1.00 | 0.0% | $0.020566 | 0 ms |
| CODING | hard | claude-opus-5 | 1 | 1.00 | 0.0% | $0.051415 | 0 ms |
| CODING | hard | gemini-2.5-flash-lite | 1 | 1.00 | 0.0% | $0.000000 | 0 ms |
| CODING | hard | gemini-3.1-pro-preview | 1 | 1.00 | 0.0% | $0.000000 | 0 ms |
| CODING | hard | gpt-5-mini | 1 | 1.00 | 0.0% | $0.004103 | 0 ms |
| EXTRACTION | easy | claude-haiku-4-5-20251001 | 1 | 5.00 | 100.0% | $0.000101 | 752 ms |
| EXTRACTION | easy | claude-sonnet-5 | 1 | 5.00 | 100.0% | $0.000200 | 1351 ms |
| EXTRACTION | easy | gpt-5-nano | 1 | 5.00 | 100.0% | $0.000083 | 1940 ms |
| EXTRACTION | easy | claude-opus-5 | 1 | 5.00 | 100.0% | $0.001050 | 2168 ms |
| EXTRACTION | easy | gpt-5.4 | 1 | 5.00 | 100.0% | $0.000145 | 1027 ms |
| EXTRACTION | easy | gpt-5-mini | 1 | 5.00 | 100.0% | $0.000158 | 1646 ms |
| EXTRACTION | easy | gemini-2.5-flash-lite | 1 | 1.00 | 0.0% | $0.000000 | 0 ms |
| EXTRACTION | easy | gemini-3.1-pro-preview | 1 | 1.00 | 0.0% | $0.000000 | 0 ms |
| EXTRACTION | hard | claude-opus-5 | 1 | 5.00 | 100.0% | $0.018820 | 7892 ms |
| EXTRACTION | hard | gpt-5-nano | 1 | 5.00 | 100.0% | $0.000491 | 4928 ms |
| EXTRACTION | hard | gpt-5.4 | 1 | 5.00 | 100.0% | $0.003670 | 2559 ms |
| EXTRACTION | hard | gpt-5-mini | 1 | 5.00 | 100.0% | $0.001565 | 6752 ms |
| EXTRACTION | hard | claude-haiku-4-5-20251001 | 1 | 4.50 | 100.0% | $0.002251 | 3482 ms |
| EXTRACTION | hard | claude-sonnet-5 | 1 | 4.50 | 100.0% | $0.009808 | 7107 ms |
| EXTRACTION | hard | gemini-2.5-flash-lite | 1 | 1.00 | 0.0% | $0.000000 | 0 ms |
| EXTRACTION | hard | gemini-3.1-pro-preview | 1 | 1.00 | 0.0% | $0.000000 | 0 ms |
| GENERAL | easy | gpt-5-nano | 1 | 5.00 | 100.0% | $0.000085 | 3513 ms |
| GENERAL | easy | claude-haiku-4-5-20251001 | 1 | 5.00 | 100.0% | $0.000214 | 1016 ms |
| GENERAL | easy | claude-sonnet-5 | 1 | 5.00 | 100.0% | $0.001462 | 1960 ms |
| GENERAL | easy | gpt-5.4 | 1 | 5.00 | 100.0% | $0.000122 | 1318 ms |
| GENERAL | easy | gpt-5-mini | 1 | 5.00 | 100.0% | $0.000069 | 1471 ms |
| GENERAL | easy | claude-opus-5 | 1 | 5.00 | 100.0% | $0.006055 | 4661 ms |
| GENERAL | easy | gemini-2.5-flash-lite | 1 | 1.00 | 0.0% | $0.000000 | 0 ms |
| GENERAL | easy | gemini-3.1-pro-preview | 1 | 1.00 | 0.0% | $0.000000 | 0 ms |
| GENERAL | hard | claude-sonnet-5 | 1 | 5.00 | 100.0% | $0.015586 | 18836 ms |
| GENERAL | hard | gpt-5.4 | 1 | 5.00 | 100.0% | $0.036865 | 33681 ms |
| GENERAL | hard | claude-haiku-4-5-20251001 | 1 | 3.50 | 0.0% | $0.005496 | 13019 ms |
| GENERAL | hard | claude-opus-5 | 1 | 1.50 | 0.0% | $0.102765 | 61160 ms |
| GENERAL | hard | gpt-5-nano | 1 | 1.00 | 0.0% | $0.001641 | 0 ms |
| GENERAL | hard | gemini-2.5-flash-lite | 1 | 1.00 | 0.0% | $0.000000 | 0 ms |
| GENERAL | hard | gemini-3.1-pro-preview | 1 | 1.00 | 0.0% | $0.000000 | 0 ms |
| GENERAL | hard | gpt-5-mini | 1 | 1.00 | 0.0% | $0.008205 | 0 ms |
| REASONING | easy | claude-haiku-4-5-20251001 | 1 | 5.00 | 100.0% | $0.000618 | 1433 ms |
| REASONING | easy | gpt-5-nano | 1 | 5.00 | 100.0% | $0.000171 | 2434 ms |
| REASONING | easy | claude-sonnet-5 | 1 | 5.00 | 100.0% | $0.002812 | 3002 ms |
| REASONING | easy | gpt-5.4 | 1 | 5.00 | 100.0% | $0.001130 | 1826 ms |
| REASONING | easy | gpt-5-mini | 1 | 5.00 | 100.0% | $0.000516 | 3581 ms |
| REASONING | easy | claude-opus-5 | 1 | 5.00 | 100.0% | $0.013530 | 8430 ms |
| REASONING | easy | gemini-2.5-flash-lite | 1 | 1.00 | 0.0% | $0.000000 | 0 ms |
| REASONING | easy | gemini-3.1-pro-preview | 1 | 1.00 | 0.0% | $0.000000 | 0 ms |
| REASONING | hard | claude-haiku-4-5-20251001 | 1 | 5.00 | 100.0% | $0.001983 | 4253 ms |
| REASONING | hard | gpt-5-nano | 1 | 5.00 | 100.0% | $0.000492 | 5267 ms |
| REASONING | hard | claude-sonnet-5 | 1 | 5.00 | 100.0% | $0.007866 | 8386 ms |
| REASONING | hard | gpt-5-mini | 1 | 5.00 | 100.0% | $0.000944 | 6064 ms |
| REASONING | hard | gpt-5.4 | 1 | 5.00 | 100.0% | $0.003340 | 3460 ms |
| REASONING | hard | claude-opus-5 | 1 | 5.00 | 100.0% | $0.032065 | 15478 ms |
| REASONING | hard | gemini-2.5-flash-lite | 1 | 1.00 | 0.0% | $0.000000 | 0 ms |
| REASONING | hard | gemini-3.1-pro-preview | 1 | 1.00 | 0.0% | $0.000000 | 0 ms |
| SUMMARIZATION | easy | claude-haiku-4-5-20251001 | 1 | 5.00 | 100.0% | $0.000322 | 861 ms |
| SUMMARIZATION | easy | claude-sonnet-5 | 1 | 5.00 | 100.0% | $0.001024 | 1520 ms |
| SUMMARIZATION | easy | claude-opus-5 | 1 | 5.00 | 100.0% | $0.002860 | 1911 ms |
| SUMMARIZATION | easy | gpt-5-nano | 1 | 5.00 | 100.0% | $0.000158 | 2286 ms |
| SUMMARIZATION | easy | gpt-5-mini | 1 | 5.00 | 100.0% | $0.000412 | 2999 ms |
| SUMMARIZATION | easy | gpt-5.4 | 1 | 5.00 | 100.0% | $0.001045 | 1544 ms |
| SUMMARIZATION | easy | gemini-2.5-flash-lite | 1 | 1.00 | 0.0% | $0.000000 | 0 ms |
| SUMMARIZATION | easy | gemini-3.1-pro-preview | 1 | 1.00 | 0.0% | $0.000000 | 0 ms |
| SUMMARIZATION | hard | claude-sonnet-5 | 1 | 4.50 | 100.0% | $0.007142 | 7496 ms |
| SUMMARIZATION | hard | claude-opus-5 | 1 | 4.50 | 100.0% | $0.029755 | 17969 ms |
| SUMMARIZATION | hard | gpt-5-nano | 1 | 4.00 | 100.0% | $0.001025 | 10016 ms |
| SUMMARIZATION | hard | gpt-5-mini | 1 | 4.00 | 100.0% | $0.001897 | 8583 ms |
| SUMMARIZATION | hard | gpt-5.4 | 1 | 4.00 | 100.0% | $0.005455 | 4911 ms |
| SUMMARIZATION | hard | claude-haiku-4-5-20251001 | 1 | 3.50 | 0.0% | $0.001639 | 3421 ms |
| SUMMARIZATION | hard | gemini-2.5-flash-lite | 1 | 1.00 | 0.0% | $0.000000 | 0 ms |
| SUMMARIZATION | hard | gemini-3.1-pro-preview | 1 | 1.00 | 0.0% | $0.000000 | 0 ms |
| TRANSLATION | easy | claude-haiku-4-5-20251001 | 1 | 5.00 | 100.0% | $0.000297 | 1022 ms |
| TRANSLATION | easy | gpt-5-nano | 1 | 5.00 | 100.0% | $0.000090 | 2034 ms |
| TRANSLATION | easy | claude-sonnet-5 | 1 | 5.00 | 100.0% | $0.000894 | 1558 ms |
| TRANSLATION | easy | gpt-5.4 | 1 | 5.00 | 100.0% | $0.000195 | 915 ms |
| TRANSLATION | easy | gpt-5-mini | 1 | 5.00 | 100.0% | $0.000164 | 1534 ms |
| TRANSLATION | easy | claude-opus-5 | 1 | 5.00 | 100.0% | $0.005035 | 3973 ms |
| TRANSLATION | easy | gemini-2.5-flash-lite | 1 | 1.00 | 0.0% | $0.000000 | 0 ms |
| TRANSLATION | easy | gemini-3.1-pro-preview | 1 | 1.00 | 0.0% | $0.000000 | 0 ms |
| TRANSLATION | hard | claude-sonnet-5 | 1 | 5.00 | 100.0% | $0.004946 | 5284 ms |
| TRANSLATION | hard | claude-opus-5 | 1 | 4.50 | 100.0% | $0.033990 | 18556 ms |
| TRANSLATION | hard | claude-haiku-4-5-20251001 | 1 | 4.00 | 100.0% | $0.001292 | 2648 ms |
| TRANSLATION | hard | gpt-5.4 | 1 | 4.00 | 100.0% | $0.000890 | 2066 ms |
| TRANSLATION | hard | gpt-5-mini | 1 | 4.00 | 100.0% | $0.001727 | 10186 ms |
| TRANSLATION | hard | gpt-5-nano | 1 | 3.00 | 0.0% | $0.000942 | 9023 ms |
| TRANSLATION | hard | gemini-2.5-flash-lite | 1 | 1.00 | 0.0% | $0.000000 | 0 ms |
| TRANSLATION | hard | gemini-3.1-pro-preview | 1 | 1.00 | 0.0% | $0.000000 | 0 ms |
| WRITING | easy | claude-sonnet-5 | 1 | 5.00 | 100.0% | $0.000360 | 1165 ms |
| WRITING | easy | claude-haiku-4-5-20251001 | 1 | 5.00 | 100.0% | $0.000140 | 809 ms |
| WRITING | easy | gpt-5.4 | 1 | 5.00 | 100.0% | $0.000335 | 1456 ms |
| WRITING | easy | gpt-5-nano | 1 | 5.00 | 100.0% | $0.000318 | 3753 ms |
| WRITING | easy | gpt-5-mini | 1 | 5.00 | 100.0% | $0.000821 | 5091 ms |
| WRITING | easy | claude-opus-5 | 1 | 5.00 | 100.0% | $0.017900 | 11060 ms |
| WRITING | easy | gemini-2.5-flash-lite | 1 | 1.00 | 0.0% | $0.000000 | 0 ms |
| WRITING | easy | gemini-3.1-pro-preview | 1 | 1.00 | 0.0% | $0.000000 | 0 ms |
| WRITING | hard | claude-sonnet-5 | 1 | 5.00 | 100.0% | $0.009382 | 13669 ms |
| WRITING | hard | claude-opus-5 | 1 | 5.00 | 100.0% | $0.026255 | 20721 ms |
| WRITING | hard | gpt-5.4 | 1 | 5.00 | 100.0% | $0.012058 | 19764 ms |
| WRITING | hard | claude-haiku-4-5-20251001 | 1 | 4.50 | 100.0% | $0.003530 | 9467 ms |
| WRITING | hard | gpt-5-nano | 1 | 1.00 | 0.0% | $0.000602 | 0 ms |
| WRITING | hard | gemini-2.5-flash-lite | 1 | 1.00 | 0.0% | $0.000000 | 0 ms |
| WRITING | hard | gemini-3.1-pro-preview | 1 | 1.00 | 0.0% | $0.000000 | 0 ms |
| WRITING | hard | gpt-5-mini | 1 | 1.00 | 0.0% | $0.003010 | 0 ms |
