# Routing eval 2026-12-06T12-39-52-472Z

Items: 24 · Models: claude-haiku-4-5-20251001, claude-sonnet-5, claude-opus-5, gpt-5-nano, gpt-5-mini, gpt-5.4 · Judges: claude-sonnet-5, gpt-5.5

Answer cost: $1.203861 · Judge cost: $1.013616

## Policies

| Policy | Items | Pass rate (≥4) | Mean score | Total cost | Cost per good answer | Cost vs baseline |
|---|---|---|---|---|---|---|
| baseline (claude-opus-5) | 24 | 95.8% | 4.85 | $0.783650 | $0.034072 | 0.0% |
| attentra balanced | 24 | 100.0% | 4.81 | $0.090095 | $0.003754 | -88.5% |
| attentra cost_optimized | 24 | 100.0% | 4.81 | $0.090095 | $0.003754 | -88.5% |
| attentra quality_first | 24 | 100.0% | 4.81 | $0.095318 | $0.003972 | -87.8% |
| oracle (cheapest passing) | 24 | 100.0% | 4.79 | $0.022778 | $0.000949 | -97.1% |
| attentra balanced (holdout) | 16 | 100.0% | 4.84 | $0.077641 | $0.004853 | -90.1% |
| attentra quality (bar 0.75, holdout) | 16 | 100.0% | 4.84 | $0.077641 | $0.004853 | -90.1% |
| oracle (holdout) | 16 | 100.0% | 4.81 | $0.018914 | $0.001182 | -97.6% |

## Quality by task, difficulty and model

| Task | Difficulty | Model | n | Mean score | Pass rate | Mean cost | Mean latency |
|---|---|---|---|---|---|---|---|
| ANALYSIS | easy | claude-haiku-4-5-20251001 | 1 | 5.00 | 100.0% | $0.000248 | 1002 ms |
| ANALYSIS | easy | gpt-5-nano | 1 | 5.00 | 100.0% | $0.000057 | 1122 ms |
| ANALYSIS | easy | claude-sonnet-5 | 1 | 5.00 | 100.0% | $0.001174 | 1797 ms |
| ANALYSIS | easy | gpt-5.4 | 1 | 5.00 | 100.0% | $0.000138 | 880 ms |
| ANALYSIS | easy | claude-opus-5 | 1 | 5.00 | 100.0% | $0.003810 | 2711 ms |
| ANALYSIS | easy | gpt-5-mini | 1 | 5.00 | 100.0% | $0.000310 | 2735 ms |
| ANALYSIS | hard | claude-sonnet-5 | 1 | 5.00 | 100.0% | $0.008882 | 10712 ms |
| ANALYSIS | hard | gpt-5.4 | 1 | 5.00 | 100.0% | $0.008372 | 8033 ms |
| ANALYSIS | hard | claude-opus-5 | 1 | 5.00 | 100.0% | $0.067580 | 40722 ms |
| ANALYSIS | hard | claude-haiku-4-5-20251001 | 1 | 4.00 | 100.0% | $0.001779 | 4963 ms |
| ANALYSIS | hard | gpt-5-mini | 1 | 4.00 | 100.0% | $0.002586 | 7685 ms |
| ANALYSIS | hard | gpt-5-nano | 1 | 3.00 | 0.0% | $0.001036 | 10058 ms |
| ANALYSIS | medium | claude-haiku-4-5-20251001 | 1 | 5.00 | 100.0% | $0.000945 | 2348 ms |
| ANALYSIS | medium | gpt-5-nano | 1 | 5.00 | 100.0% | $0.000287 | 3244 ms |
| ANALYSIS | medium | claude-sonnet-5 | 1 | 5.00 | 100.0% | $0.005776 | 5919 ms |
| ANALYSIS | medium | gpt-5.4 | 1 | 5.00 | 100.0% | $0.001560 | 1699 ms |
| ANALYSIS | medium | gpt-5-mini | 1 | 5.00 | 100.0% | $0.000703 | 4500 ms |
| ANALYSIS | medium | claude-opus-5 | 1 | 5.00 | 100.0% | $0.026540 | 13359 ms |
| CODING | easy | claude-haiku-4-5-20251001 | 1 | 5.00 | 100.0% | $0.002882 | 5052 ms |
| CODING | easy | claude-sonnet-5 | 1 | 5.00 | 100.0% | $0.007514 | 6966 ms |
| CODING | easy | gpt-5-nano | 1 | 5.00 | 100.0% | $0.000460 | 4636 ms |
| CODING | easy | gpt-5.4 | 1 | 5.00 | 100.0% | $0.000673 | 1181 ms |
| CODING | easy | gpt-5-mini | 1 | 5.00 | 100.0% | $0.001492 | 9188 ms |
| CODING | easy | claude-opus-5 | 1 | 5.00 | 100.0% | $0.019135 | 10882 ms |
| CODING | hard | gpt-5-nano | 1 | 5.00 | 100.0% | $0.002509 | 17821 ms |
| CODING | hard | claude-sonnet-5 | 1 | 5.00 | 100.0% | $0.044332 | 22491 ms |
| CODING | hard | claude-opus-5 | 1 | 5.00 | 100.0% | $0.222880 | 88338 ms |
| CODING | hard | gpt-5-mini | 1 | 5.00 | 100.0% | $0.009374 | 21103 ms |
| CODING | hard | gpt-5.4 | 1 | 5.00 | 100.0% | $0.024448 | 17545 ms |
| CODING | hard | claude-haiku-4-5-20251001 | 1 | 3.50 | 0.0% | $0.010275 | 16184 ms |
| CODING | medium | claude-haiku-4-5-20251001 | 1 | 5.00 | 100.0% | $0.003404 | 5833 ms |
| CODING | medium | claude-sonnet-5 | 1 | 5.00 | 100.0% | $0.007876 | 7601 ms |
| CODING | medium | gpt-5-nano | 1 | 5.00 | 100.0% | $0.000397 | 3954 ms |
| CODING | medium | gpt-5-mini | 1 | 5.00 | 100.0% | $0.000900 | 3705 ms |
| CODING | medium | gpt-5.4 | 1 | 5.00 | 100.0% | $0.001935 | 2239 ms |
| CODING | medium | claude-opus-5 | 1 | 5.00 | 100.0% | $0.020540 | 10911 ms |
| EXTRACTION | easy | claude-haiku-4-5-20251001 | 1 | 5.00 | 100.0% | $0.000101 | 738 ms |
| EXTRACTION | easy | claude-sonnet-5 | 1 | 5.00 | 100.0% | $0.000130 | 1065 ms |
| EXTRACTION | easy | gpt-5-nano | 1 | 5.00 | 100.0% | $0.000083 | 1612 ms |
| EXTRACTION | easy | gpt-5-mini | 1 | 5.00 | 100.0% | $0.000029 | 1417 ms |
| EXTRACTION | easy | gpt-5.4 | 1 | 5.00 | 100.0% | $0.000145 | 957 ms |
| EXTRACTION | easy | claude-opus-5 | 1 | 4.50 | 100.0% | $0.001425 | 2557 ms |
| EXTRACTION | hard | claude-sonnet-5 | 1 | 5.00 | 100.0% | $0.007608 | 5739 ms |
| EXTRACTION | hard | claude-opus-5 | 1 | 5.00 | 100.0% | $0.016520 | 7077 ms |
| EXTRACTION | hard | gpt-5.4 | 1 | 5.00 | 100.0% | $0.003700 | 2562 ms |
| EXTRACTION | hard | gpt-5-nano | 1 | 5.00 | 100.0% | $0.000572 | 5381 ms |
| EXTRACTION | hard | gpt-5-mini | 1 | 5.00 | 100.0% | $0.002703 | 16242 ms |
| EXTRACTION | hard | claude-haiku-4-5-20251001 | 1 | 4.50 | 100.0% | $0.002251 | 3523 ms |
| EXTRACTION | medium | gpt-5-nano | 1 | 5.00 | 100.0% | $0.000122 | 2031 ms |
| EXTRACTION | medium | gpt-5.4 | 1 | 5.00 | 100.0% | $0.000522 | 1032 ms |
| EXTRACTION | medium | gpt-5-mini | 1 | 5.00 | 100.0% | $0.000334 | 3095 ms |
| EXTRACTION | medium | claude-haiku-4-5-20251001 | 1 | 4.50 | 100.0% | $0.000293 | 863 ms |
| EXTRACTION | medium | claude-sonnet-5 | 1 | 3.50 | 0.0% | $0.000690 | 1761 ms |
| EXTRACTION | medium | claude-opus-5 | 1 | 3.50 | 0.0% | $0.002050 | 2363 ms |
| GENERAL | easy | gpt-5-nano | 1 | 5.00 | 100.0% | $0.000057 | 1553 ms |
| GENERAL | easy | claude-haiku-4-5-20251001 | 1 | 5.00 | 100.0% | $0.000214 | 1027 ms |
| GENERAL | easy | claude-sonnet-5 | 1 | 5.00 | 100.0% | $0.001572 | 2092 ms |
| GENERAL | easy | gpt-5.4 | 1 | 5.00 | 100.0% | $0.000122 | 966 ms |
| GENERAL | easy | gpt-5-mini | 1 | 5.00 | 100.0% | $0.000309 | 2376 ms |
| GENERAL | easy | claude-opus-5 | 1 | 5.00 | 100.0% | $0.004280 | 3068 ms |
| GENERAL | hard | gpt-5-nano | 1 | 5.00 | 100.0% | $0.004759 | 28164 ms |
| GENERAL | hard | claude-sonnet-5 | 1 | 5.00 | 100.0% | $0.016106 | 19392 ms |
| GENERAL | hard | gpt-5-mini | 1 | 5.00 | 100.0% | $0.017806 | 35728 ms |
| GENERAL | hard | gpt-5.4 | 1 | 5.00 | 100.0% | $0.040975 | 38117 ms |
| GENERAL | hard | claude-opus-5 | 1 | 4.50 | 100.0% | $0.102765 | 58807 ms |
| GENERAL | hard | claude-haiku-4-5-20251001 | 1 | 3.50 | 0.0% | $0.005496 | 13037 ms |
| GENERAL | medium | gpt-5-nano | 1 | 5.00 | 100.0% | $0.001407 | 12875 ms |
| GENERAL | medium | gpt-5-mini | 1 | 5.00 | 100.0% | $0.003542 | 10471 ms |
| GENERAL | medium | gpt-5.4 | 1 | 5.00 | 100.0% | $0.013718 | 15284 ms |
| GENERAL | medium | claude-opus-5 | 1 | 5.00 | 100.0% | $0.048610 | 33848 ms |
| GENERAL | medium | claude-haiku-4-5-20251001 | 1 | 4.50 | 100.0% | $0.001645 | 4781 ms |
| GENERAL | medium | claude-sonnet-5 | 1 | 4.00 | 100.0% | $0.008994 | 12092 ms |
| REASONING | easy | claude-haiku-4-5-20251001 | 1 | 5.00 | 100.0% | $0.000618 | 1380 ms |
| REASONING | easy | claude-sonnet-5 | 1 | 5.00 | 100.0% | $0.002512 | 2738 ms |
| REASONING | easy | gpt-5-nano | 1 | 5.00 | 100.0% | $0.000184 | 2287 ms |
| REASONING | easy | gpt-5-mini | 1 | 5.00 | 100.0% | $0.000666 | 3187 ms |
| REASONING | easy | gpt-5.4 | 1 | 5.00 | 100.0% | $0.001355 | 2207 ms |
| REASONING | easy | claude-opus-5 | 1 | 5.00 | 100.0% | $0.014155 | 8072 ms |
| REASONING | hard | claude-haiku-4-5-20251001 | 1 | 5.00 | 100.0% | $0.001983 | 4181 ms |
| REASONING | hard | gpt-5-nano | 1 | 5.00 | 100.0% | $0.000272 | 3174 ms |
| REASONING | hard | claude-sonnet-5 | 1 | 5.00 | 100.0% | $0.006436 | 5804 ms |
| REASONING | hard | gpt-5.4 | 1 | 5.00 | 100.0% | $0.002890 | 3092 ms |
| REASONING | hard | gpt-5-mini | 1 | 5.00 | 100.0% | $0.001002 | 6351 ms |
| REASONING | hard | claude-opus-5 | 1 | 5.00 | 100.0% | $0.053240 | 24965 ms |
| REASONING | medium | claude-haiku-4-5-20251001 | 1 | 5.00 | 100.0% | $0.000701 | 1737 ms |
| REASONING | medium | claude-sonnet-5 | 1 | 5.00 | 100.0% | $0.001088 | 1558 ms |
| REASONING | medium | gpt-5-nano | 1 | 5.00 | 100.0% | $0.000369 | 3601 ms |
| REASONING | medium | claude-opus-5 | 1 | 5.00 | 100.0% | $0.006795 | 3906 ms |
| REASONING | medium | gpt-5-mini | 1 | 5.00 | 100.0% | $0.000503 | 3636 ms |
| REASONING | medium | gpt-5.4 | 1 | 5.00 | 100.0% | $0.000880 | 1575 ms |
| SUMMARIZATION | easy | claude-haiku-4-5-20251001 | 1 | 5.00 | 100.0% | $0.000322 | 823 ms |
| SUMMARIZATION | easy | claude-sonnet-5 | 1 | 5.00 | 100.0% | $0.000994 | 1352 ms |
| SUMMARIZATION | easy | claude-opus-5 | 1 | 5.00 | 100.0% | $0.003010 | 2083 ms |
| SUMMARIZATION | easy | gpt-5-nano | 1 | 5.00 | 100.0% | $0.000131 | 1883 ms |
| SUMMARIZATION | easy | gpt-5.4 | 1 | 5.00 | 100.0% | $0.001060 | 1492 ms |
| SUMMARIZATION | easy | gpt-5-mini | 1 | 5.00 | 100.0% | $0.000409 | 3274 ms |
| SUMMARIZATION | hard | claude-sonnet-5 | 1 | 5.00 | 100.0% | $0.007372 | 8231 ms |
| SUMMARIZATION | hard | claude-opus-5 | 1 | 4.50 | 100.0% | $0.034380 | 19220 ms |
| SUMMARIZATION | hard | claude-haiku-4-5-20251001 | 1 | 4.00 | 100.0% | $0.001639 | 3406 ms |
| SUMMARIZATION | hard | gpt-5-nano | 1 | 4.00 | 100.0% | $0.000968 | 8203 ms |
| SUMMARIZATION | hard | gpt-5.4 | 1 | 4.00 | 100.0% | $0.004735 | 4353 ms |
| SUMMARIZATION | hard | gpt-5-mini | 1 | 4.00 | 100.0% | $0.002765 | 10196 ms |
| SUMMARIZATION | medium | claude-sonnet-5 | 1 | 5.00 | 100.0% | $0.005064 | 4638 ms |
| SUMMARIZATION | medium | gpt-5-nano | 1 | 5.00 | 100.0% | $0.000363 | 3663 ms |
| SUMMARIZATION | medium | gpt-5-mini | 1 | 5.00 | 100.0% | $0.000957 | 4020 ms |
| SUMMARIZATION | medium | claude-opus-5 | 1 | 5.00 | 100.0% | $0.011385 | 6122 ms |
| SUMMARIZATION | medium | claude-haiku-4-5-20251001 | 1 | 4.50 | 100.0% | $0.001669 | 3645 ms |
| SUMMARIZATION | medium | gpt-5.4 | 1 | 4.00 | 100.0% | $0.004188 | 3853 ms |
| TRANSLATION | easy | claude-haiku-4-5-20251001 | 1 | 5.00 | 100.0% | $0.000297 | 1002 ms |
| TRANSLATION | easy | gpt-5-nano | 1 | 5.00 | 100.0% | $0.000135 | 1878 ms |
| TRANSLATION | easy | gpt-5.4 | 1 | 5.00 | 100.0% | $0.000195 | 954 ms |
| TRANSLATION | easy | claude-sonnet-5 | 1 | 5.00 | 100.0% | $0.001824 | 2946 ms |
| TRANSLATION | easy | gpt-5-mini | 1 | 5.00 | 100.0% | $0.000320 | 1945 ms |
| TRANSLATION | easy | claude-opus-5 | 1 | 5.00 | 100.0% | $0.006160 | 4535 ms |
| TRANSLATION | hard | claude-opus-5 | 1 | 5.00 | 100.0% | $0.040090 | 22048 ms |
| TRANSLATION | hard | claude-sonnet-5 | 1 | 4.50 | 100.0% | $0.005986 | 6495 ms |
| TRANSLATION | hard | claude-haiku-4-5-20251001 | 1 | 4.00 | 100.0% | $0.001292 | 2651 ms |
| TRANSLATION | hard | gpt-5-nano | 1 | 4.00 | 100.0% | $0.000530 | 5740 ms |
| TRANSLATION | hard | gpt-5.4 | 1 | 4.00 | 100.0% | $0.000800 | 1600 ms |
| TRANSLATION | hard | gpt-5-mini | 1 | 4.00 | 100.0% | $0.001389 | 8323 ms |
| TRANSLATION | medium | gpt-5-nano | 1 | 5.00 | 100.0% | $0.000425 | 4362 ms |
| TRANSLATION | medium | gpt-5.4 | 1 | 5.00 | 100.0% | $0.000513 | 1404 ms |
| TRANSLATION | medium | gpt-5-mini | 1 | 5.00 | 100.0% | $0.000719 | 5532 ms |
| TRANSLATION | medium | claude-haiku-4-5-20251001 | 1 | 4.50 | 100.0% | $0.000215 | 800 ms |
| TRANSLATION | medium | claude-sonnet-5 | 1 | 4.50 | 100.0% | $0.003180 | 4396 ms |
| TRANSLATION | medium | claude-opus-5 | 1 | 4.50 | 100.0% | $0.012850 | 7708 ms |
| WRITING | easy | claude-haiku-4-5-20251001 | 1 | 5.00 | 100.0% | $0.000140 | 762 ms |
| WRITING | easy | claude-sonnet-5 | 1 | 5.00 | 100.0% | $0.000390 | 829 ms |
| WRITING | easy | gpt-5-nano | 1 | 5.00 | 100.0% | $0.000216 | 2431 ms |
| WRITING | easy | gpt-5.4 | 1 | 5.00 | 100.0% | $0.000395 | 1472 ms |
| WRITING | easy | claude-opus-5 | 1 | 5.00 | 100.0% | $0.012350 | 8435 ms |
| WRITING | easy | gpt-5-mini | 1 | 5.00 | 100.0% | $0.001597 | 8001 ms |
| WRITING | hard | claude-opus-5 | 1 | 5.00 | 100.0% | $0.026380 | 20085 ms |
| WRITING | hard | gpt-5.4 | 1 | 5.00 | 100.0% | $0.012132 | 21661 ms |
| WRITING | hard | claude-haiku-4-5-20251001 | 1 | 4.50 | 100.0% | $0.003530 | 9414 ms |
| WRITING | hard | claude-sonnet-5 | 1 | 4.50 | 100.0% | $0.010312 | 15485 ms |
| WRITING | hard | gpt-5-nano | 1 | 3.00 | 0.0% | $0.001871 | 11711 ms |
| WRITING | hard | gpt-5-mini | 1 | 2.00 | 0.0% | $0.012934 | 52463 ms |
| WRITING | medium | gpt-5.4 | 1 | 5.00 | 100.0% | $0.003945 | 7048 ms |
| WRITING | medium | claude-opus-5 | 1 | 5.00 | 100.0% | $0.026720 | 17028 ms |
| WRITING | medium | gpt-5-mini | 1 | 5.00 | 100.0% | $0.003724 | 20460 ms |
| WRITING | medium | claude-sonnet-5 | 1 | 4.00 | 100.0% | $0.003838 | 5686 ms |
| WRITING | medium | gpt-5-nano | 1 | 4.00 | 100.0% | $0.003506 | 16402 ms |
| WRITING | medium | claude-haiku-4-5-20251001 | 1 | 3.50 | 0.0% | $0.001437 | 3640 ms |

## Failures

Failed answers count as score 1. 0 failed · 9 needed the larger token budget (retried once).

| Model | Answers | Failed | By error code | Retried with larger budget |
|---|---|---|---|---|
| claude-haiku-4-5-20251001 | 24 | 0 | — | 0 |
| claude-opus-5 | 24 | 0 | — | 1 |
| claude-sonnet-5 | 24 | 0 | — | 1 |
| gpt-5-mini | 24 | 0 | — | 3 |
| gpt-5-nano | 24 | 0 | — | 4 |
| gpt-5.4 | 24 | 0 | — | 0 |
