# Routing eval 2026-12-06T08-34-43-878Z

Items: 16 · Models: claude-haiku-4-5-20251001, claude-sonnet-5, claude-opus-5, gpt-5-nano, gpt-5-mini, gpt-5.4, gemini-2.5-flash-lite, gemini-3.1-pro-preview · Judges: claude-opus-5, gpt-5.5

## Policies

| Policy | Items | Pass rate (≥4) | Mean score | Total cost | Cost per good answer | Cost vs baseline |
|---|---|---|---|---|---|---|
| baseline (claude-opus-5) | 13 | 92.3% | 4.77 | $0.262740 | $0.021895 | 0.0% |
| attentra balanced | 12 | 41.7% | 2.67 | $0.019306 | $0.003861 | -92.7% |
| attentra cost_optimized | 12 | 41.7% | 2.67 | $0.019306 | $0.003861 | -92.7% |
| attentra quality_first | 16 | 0.0% | 1.00 | $0.000000 | n/a | -100.0% |
| oracle (cheapest passing) | 16 | 93.8% | 4.81 | $0.088924 | $0.005928 | -66.2% |
| attentra balanced (holdout) | 7 | 42.9% | 2.71 | $0.016573 | $0.005524 | -93.7% |
| attentra quality (bar 0.75, holdout) | 7 | 85.7% | 4.43 | $0.018550 | $0.003092 | -92.9% |
| oracle (holdout) | 10 | 90.0% | 4.70 | $0.079561 | $0.008840 | -69.7% |

## Quality by task, difficulty and model

| Task | Difficulty | Model | n | Mean score | Pass rate | Mean cost | Mean latency |
|---|---|---|---|---|---|---|---|
| ANALYSIS | easy | claude-haiku-4-5-20251001 | 1 | 5.00 | 100.0% | $0.000248 | 1003 ms |
| ANALYSIS | easy | gpt-5-nano | 1 | 5.00 | 100.0% | $0.000082 | 1443 ms |
| ANALYSIS | easy | claude-sonnet-5 | 1 | 5.00 | 100.0% | $0.000864 | 1421 ms |
| ANALYSIS | easy | claude-opus-5 | 1 | 5.00 | 100.0% | $0.003235 | 2221 ms |
| ANALYSIS | easy | gpt-5-mini | 1 | 5.00 | 100.0% | $0.000190 | 1319 ms |
| ANALYSIS | easy | gpt-5.4 | 1 | 5.00 | 100.0% | $0.000138 | 837 ms |
| ANALYSIS | easy | gemini-2.5-flash-lite | 1 | 1.00 | 0.0% | $0.000000 | 0 ms |
| ANALYSIS | easy | gemini-3.1-pro-preview | 1 | 1.00 | 0.0% | $0.000000 | 0 ms |
| ANALYSIS | hard | claude-sonnet-5 | 1 | 5.00 | 100.0% | $0.008682 | 9901 ms |
| ANALYSIS | hard | gpt-5-mini | 1 | 5.00 | 100.0% | $0.002352 | 11574 ms |
| ANALYSIS | hard | claude-opus-5 | 1 | 5.00 | 100.0% | $0.048505 | 28990 ms |
| ANALYSIS | hard | gemini-2.5-flash-lite | 1 | 1.00 | 0.0% | $0.000000 | 0 ms |
| ANALYSIS | hard | gemini-3.1-pro-preview | 1 | 1.00 | 0.0% | $0.000000 | 0 ms |
| CODING | easy | claude-haiku-4-5-20251001 | 1 | 5.00 | 100.0% | $0.002882 | 5088 ms |
| CODING | easy | claude-sonnet-5 | 1 | 5.00 | 100.0% | $0.006104 | 5438 ms |
| CODING | easy | gpt-5.4 | 1 | 5.00 | 100.0% | $0.000673 | 985 ms |
| CODING | easy | gemini-2.5-flash-lite | 1 | 1.00 | 0.0% | $0.000000 | 0 ms |
| CODING | easy | gemini-3.1-pro-preview | 1 | 1.00 | 0.0% | $0.000000 | 0 ms |
| CODING | hard | claude-opus-5 | 1 | 2.00 | 0.0% | $0.051415 | 28366 ms |
| CODING | hard | gpt-5-nano | 1 | 1.00 | 0.0% | $0.000821 | 0 ms |
| CODING | hard | gemini-2.5-flash-lite | 1 | 1.00 | 0.0% | $0.000000 | 0 ms |
| CODING | hard | gemini-3.1-pro-preview | 1 | 1.00 | 0.0% | $0.000000 | 0 ms |
| CODING | hard | gpt-5-mini | 1 | 1.00 | 0.0% | $0.004103 | 0 ms |
| EXTRACTION | easy | claude-haiku-4-5-20251001 | 1 | 5.00 | 100.0% | $0.000101 | 634 ms |
| EXTRACTION | easy | claude-sonnet-5 | 1 | 5.00 | 100.0% | $0.000200 | 1059 ms |
| EXTRACTION | easy | gpt-5-nano | 1 | 5.00 | 100.0% | $0.000083 | 1419 ms |
| EXTRACTION | easy | gpt-5-mini | 1 | 5.00 | 100.0% | $0.000158 | 1896 ms |
| EXTRACTION | easy | gpt-5.4 | 1 | 5.00 | 100.0% | $0.000145 | 845 ms |
| EXTRACTION | easy | claude-opus-5 | 1 | 5.00 | 100.0% | $0.001450 | 1937 ms |
| EXTRACTION | easy | gemini-2.5-flash-lite | 1 | 1.00 | 0.0% | $0.000000 | 0 ms |
| EXTRACTION | easy | gemini-3.1-pro-preview | 1 | 1.00 | 0.0% | $0.000000 | 0 ms |
| EXTRACTION | hard | gpt-5-nano | 1 | 5.00 | 100.0% | $0.000519 | 5054 ms |
| EXTRACTION | hard | claude-opus-5 | 1 | 5.00 | 100.0% | $0.017745 | 7226 ms |
| EXTRACTION | hard | claude-sonnet-5 | 1 | 5.00 | 100.0% | $0.007548 | 5607 ms |
| EXTRACTION | hard | gpt-5.4 | 1 | 5.00 | 100.0% | $0.003715 | 2441 ms |
| EXTRACTION | hard | gpt-5-mini | 1 | 5.00 | 100.0% | $0.001461 | 8598 ms |
| EXTRACTION | hard | claude-haiku-4-5-20251001 | 1 | 4.00 | 100.0% | $0.002251 | 3461 ms |
| EXTRACTION | hard | gemini-2.5-flash-lite | 1 | 1.00 | 0.0% | $0.000000 | 0 ms |
| EXTRACTION | hard | gemini-3.1-pro-preview | 1 | 1.00 | 0.0% | $0.000000 | 0 ms |
| GENERAL | easy | claude-haiku-4-5-20251001 | 1 | 5.00 | 100.0% | $0.000214 | 937 ms |
| GENERAL | easy | gpt-5-nano | 1 | 5.00 | 100.0% | $0.000062 | 2454 ms |
| GENERAL | easy | claude-sonnet-5 | 1 | 5.00 | 100.0% | $0.001272 | 1771 ms |
| GENERAL | easy | claude-opus-5 | 1 | 5.00 | 100.0% | $0.004180 | 3105 ms |
| GENERAL | easy | gpt-5.4 | 1 | 5.00 | 100.0% | $0.000122 | 933 ms |
| GENERAL | easy | gpt-5-mini | 1 | 5.00 | 100.0% | $0.000191 | 3403 ms |
| GENERAL | easy | gemini-2.5-flash-lite | 1 | 1.00 | 0.0% | $0.000000 | 0 ms |
| GENERAL | easy | gemini-3.1-pro-preview | 1 | 1.00 | 0.0% | $0.000000 | 0 ms |
| GENERAL | hard | claude-sonnet-5 | 1 | 5.00 | 100.0% | $0.016856 | 20115 ms |
| GENERAL | hard | gpt-5-nano | 1 | 1.00 | 0.0% | $0.001641 | 0 ms |
| GENERAL | hard | gemini-2.5-flash-lite | 1 | 1.00 | 0.0% | $0.000000 | 0 ms |
| GENERAL | hard | gemini-3.1-pro-preview | 1 | 1.00 | 0.0% | $0.000000 | 0 ms |
| GENERAL | hard | gpt-5-mini | 1 | 1.00 | 0.0% | $0.008205 | 0 ms |
| REASONING | easy | claude-haiku-4-5-20251001 | 1 | 5.00 | 100.0% | $0.000618 | 1388 ms |
| REASONING | easy | claude-sonnet-5 | 1 | 5.00 | 100.0% | $0.002042 | 2077 ms |
| REASONING | easy | gpt-5-nano | 1 | 5.00 | 100.0% | $0.000192 | 2322 ms |
| REASONING | easy | gpt-5-mini | 1 | 5.00 | 100.0% | $0.000742 | 3280 ms |
| REASONING | easy | gpt-5.4 | 1 | 5.00 | 100.0% | $0.001340 | 1925 ms |
| REASONING | easy | claude-opus-5 | 1 | 5.00 | 100.0% | $0.012255 | 7055 ms |
| REASONING | easy | gemini-2.5-flash-lite | 1 | 1.00 | 0.0% | $0.000000 | 0 ms |
| REASONING | easy | gemini-3.1-pro-preview | 1 | 1.00 | 0.0% | $0.000000 | 0 ms |
| REASONING | hard | claude-haiku-4-5-20251001 | 1 | 5.00 | 100.0% | $0.001983 | 4185 ms |
| REASONING | hard | claude-sonnet-5 | 1 | 5.00 | 100.0% | $0.008146 | 7736 ms |
| REASONING | hard | gpt-5.4 | 1 | 5.00 | 100.0% | $0.003430 | 2949 ms |
| REASONING | hard | claude-opus-5 | 1 | 5.00 | 100.0% | $0.035940 | 17059 ms |
| REASONING | hard | gemini-2.5-flash-lite | 1 | 1.00 | 0.0% | $0.000000 | 0 ms |
| REASONING | hard | gemini-3.1-pro-preview | 1 | 1.00 | 0.0% | $0.000000 | 0 ms |
| SUMMARIZATION | easy | claude-haiku-4-5-20251001 | 1 | 5.00 | 100.0% | $0.000322 | 807 ms |
| SUMMARIZATION | easy | claude-opus-5 | 1 | 5.00 | 100.0% | $0.002935 | 1754 ms |
| SUMMARIZATION | easy | gpt-5-nano | 1 | 5.00 | 100.0% | $0.000133 | 2092 ms |
| SUMMARIZATION | easy | gpt-5.4 | 1 | 5.00 | 100.0% | $0.000985 | 1330 ms |
| SUMMARIZATION | easy | gpt-5-mini | 1 | 5.00 | 100.0% | $0.000423 | 3035 ms |
| SUMMARIZATION | easy | claude-sonnet-5 | 1 | 4.50 | 100.0% | $0.001004 | 1494 ms |
| SUMMARIZATION | easy | gemini-2.5-flash-lite | 1 | 1.00 | 0.0% | $0.000000 | 0 ms |
| SUMMARIZATION | easy | gemini-3.1-pro-preview | 1 | 1.00 | 0.0% | $0.000000 | 0 ms |
| SUMMARIZATION | hard | gpt-5.4 | 1 | 5.00 | 100.0% | $0.004570 | 4018 ms |
| SUMMARIZATION | hard | gemini-2.5-flash-lite | 1 | 1.00 | 0.0% | $0.000000 | 0 ms |
| SUMMARIZATION | hard | gemini-3.1-pro-preview | 1 | 1.00 | 0.0% | $0.000000 | 0 ms |
| TRANSLATION | easy | claude-haiku-4-5-20251001 | 1 | 5.00 | 100.0% | $0.000297 | 1024 ms |
| TRANSLATION | easy | claude-sonnet-5 | 1 | 5.00 | 100.0% | $0.002274 | 2727 ms |
| TRANSLATION | easy | gpt-5-nano | 1 | 5.00 | 100.0% | $0.000217 | 2704 ms |
| TRANSLATION | easy | claude-opus-5 | 1 | 5.00 | 100.0% | $0.004160 | 3254 ms |
| TRANSLATION | easy | gpt-5-mini | 1 | 5.00 | 100.0% | $0.000199 | 2838 ms |
| TRANSLATION | easy | gpt-5.4 | 1 | 5.00 | 100.0% | $0.000210 | 913 ms |
| TRANSLATION | easy | gemini-2.5-flash-lite | 1 | 1.00 | 0.0% | $0.000000 | 0 ms |
| TRANSLATION | easy | gemini-3.1-pro-preview | 1 | 1.00 | 0.0% | $0.000000 | 0 ms |
| TRANSLATION | hard | claude-sonnet-5 | 1 | 5.00 | 100.0% | $0.006136 | 7705 ms |
| TRANSLATION | hard | claude-opus-5 | 1 | 5.00 | 100.0% | $0.038565 | 21226 ms |
| TRANSLATION | hard | gemini-2.5-flash-lite | 1 | 1.00 | 0.0% | $0.000000 | 0 ms |
| TRANSLATION | hard | gemini-3.1-pro-preview | 1 | 1.00 | 0.0% | $0.000000 | 0 ms |
| WRITING | easy | claude-haiku-4-5-20251001 | 1 | 5.00 | 100.0% | $0.000140 | 751 ms |
| WRITING | easy | claude-sonnet-5 | 1 | 5.00 | 100.0% | $0.000380 | 941 ms |
| WRITING | easy | claude-opus-5 | 1 | 5.00 | 100.0% | $0.011475 | 7660 ms |
| WRITING | easy | gemini-2.5-flash-lite | 1 | 1.00 | 0.0% | $0.000000 | 0 ms |
| WRITING | easy | gemini-3.1-pro-preview | 1 | 1.00 | 0.0% | $0.000000 | 0 ms |
| WRITING | hard | claude-haiku-4-5-20251001 | 1 | 5.00 | 100.0% | $0.003530 | 9405 ms |
| WRITING | hard | claude-sonnet-5 | 1 | 5.00 | 100.0% | $0.010252 | 14887 ms |
| WRITING | hard | claude-opus-5 | 1 | 5.00 | 100.0% | $0.030880 | 23450 ms |
| WRITING | hard | gpt-5-nano | 1 | 1.00 | 0.0% | $0.000602 | 0 ms |
| WRITING | hard | gpt-5-mini | 1 | 1.00 | 0.0% | $0.003010 | 0 ms |
| WRITING | hard | gemini-2.5-flash-lite | 1 | 1.00 | 0.0% | $0.000000 | 0 ms |
| WRITING | hard | gemini-3.1-pro-preview | 1 | 1.00 | 0.0% | $0.000000 | 0 ms |
