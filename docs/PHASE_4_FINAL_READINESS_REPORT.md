# Attentra — Phase 4: Final Investor-Demo Readiness Report

**Date:** 2026-11-07 · **Pitch:** 2026-11-08
**Repository:** `main` = `origin/main` = `ceff92c`, working tree clean (before the four Phase 4 docs were added).
**Method:** read-only.
- **Source:** review, plus the test results recorded in the Phase 3C and hotfix reports.
- **Production:** one browser session from this machine, read-only page visits only. No requests sent, no keys or settings touched, no paid calls.

---

## 1. Recommendation: **CONDITIONAL GO**

The product, the deployed code and the demo assets are ready. **GO once the manual checks in §6 pass** on pitch-day hardware and network. The conditions exist because:
- no request has yet run against the deployed hotfix build;
- the Vercel checkpoint is network-dependent;
- a few configuration facts can only be confirmed in Vercel.

## 2. What Is Implemented, Committed, Deployed and Verified

| Capability | Implemented | Committed / pushed | Deployed (evidence) | Verified against production |
|---|---|---|---|---|
| Landing page (Phase 3B) | ✔ | ✔ `4428f32` | ✔ title and 8 sections served; navbar Docs → `/docs` | ✔ page visit, Nov 7 |
| `/docs` portal, 20 pages (3C) | ✔ | ✔ `ceff92c` | ✔ served, 20 sidebar links, no checkpoint | ✔ page visit |
| History transparency (3C) | ✔ | ✔ `ceff92c` | ✔ new telemetry tiles, context viewer, honest execution-path note | ✔ viewed one fallback record (labels and metrics only) |
| Request-ID ownership hotfix | ✔ | ✔ `ceff92c` | ✔ same commit as the live `/docs` | ⚠ **no request has run on this build yet.** The newest request (12:02 UTC) predates the commit (15:49 UTC) |
| OpenAI-compatible chat completions | ✔ | ✔ | ✔ | ✔ historically (Playground, API-key and official SDK requests, per `MVP_ROUTING_AND_FALLBACK_AUDIT.md`); ⚠ not since the latest deploy |
| Automatic routing | ✔ | ✔ | ✔ | ✔ History: Gemini 3.1 Flash Lite ×12, Gemini 3 Flash Preview ×2, Claude Sonnet 5 ×1 direct |
| Cross-provider fallback | ✔ | ✔ | ✔ | ✔ 14 production fallback records (Google → OpenAI/Anthropic), 0 failed requests |
| API keys (hash, one-time, revoke, expiry) | ✔ | ✔ | ✔ | ✔ keys page: 1 active, 1 revoked; first-call guide visible |
| Rate limits, 4,096 token cap | ✔ | ✔ | ✔ | Tests only (not exercised live, deliberately) |
| Cost and savings preview | ✔ | ✔ | ✔ | ✔ Billing: "Measured savings", preview notice, no "verified" wording |
| Fallback cost ceiling | ✔ (opt-in) | ✔ | ✔ | Unknown whether enabled: env not inspected (disabled unless `ROUTING_MAX_FALLBACK_COST_MULTIPLIER` is set) |

**Test evidence (local):**
- Full safe suite: 55 files, 1,166 passed, 4 skipped, 0 failed.
- Type check clean; Prisma schema valid; production build compiled.
- The security suite reproduces the original vulnerability and passes on the fix.

## 3. Investor Claims That Need Qualification

| Claim | Qualified wording |
|---|---|
| "Saves money" | "Calculates savings per request against a baseline model you choose." The production figure (~23% on 13 comparable **test** requests) is **not a benchmark**; don't present it as one |
| "Picks the best model" | "Selects an eligible model using a weighted, explainable policy"; quality is not yet measured |
| "OpenAI-compatible" | "Compatible with the official SDK for non-streaming chat completions" |
| "Reliable / resilient" | "Falls back across providers; 14 real fallbacks in our history"; no SLA, no load test |
| "Secure" | Hashed keys, isolation by owner, a recent fix with regression tests; no external audit |
| Business model | A preview; **no payments collected** |
| Customers / traction / market size | **None verified.** Validation gaps (see the Q&A) |

## 4. Remaining Limitations

1. **Product:**
   - no streaming;
   - no tools or multimodal;
   - no hard dollar budgets;
   - no billing;
   - router quality not measured;
   - latency and capability come from static profiles.
2. **History data:**
   - fallback error details are only in operator logs;
   - prompts are stored as combined user text (no roles);
   - token counts on some older records may be routing estimates (labelled "Not available" or "unverified").
3. **Billing display:**
   - the UI doesn't name the baseline model (say it verbally);
   - amounts are shown in PKR at a fixed rate.
4. **Routing behaviour on this provider account:** `google/gemini-3.1-pro-preview` failed as a primary in all 3 observed selections (Nov 7), each served by GPT-4o in under 1 s. The earlier `gemini-2.5-flash` failures (11) stopped after its exclusion.
5. **Hosting:** Vercel Hobby + Neon free tier. Cold starts take 10–15 s, and the platform DDoS challenge can hit specific networks.

## 5. Demo-Network Risks

| Risk | Likelihood | Mitigation |
|---|---|---|
| Vercel Security Checkpoint on venue Wi-Fi (browser or SDK) | Medium: seen before on scripted traffic | Verify browser **and** `demo.py` from the venue network at T-60; tested hotspot; no automated probing on pitch day; recording |
| Cold start / slow provider | Medium | Warm-up prompt at T-60 and T-10; narrate during the wait |
| Playground 429 from repeated clicks | Low | One click per prompt; 10/min limit |
| Session expiry | Low | Sign in shortly before; re-sign in off-screen |
| Live fallback during P2 | Possible | It's a feature: narrate it. If all attempts fail, switch to the History record |

## 6. Manual Checks Required Before the Pitch (owner)

Do these in order. Mark each **pass** or **fail**; any fail blocks GO until it's resolved or worked around.

1. **Post-deploy smoke test** (closes the main open item):
   - send **one** Playground prompt (P1) and **one** `demo.py` call with the demo key, from the pitch network;
   - expect HTTP 200 and a `req_<digits>_<8 chars>` ID;
   - both appear at the top of History with the correct routed/executed model, tokens and cost.
2. **Optional hotfix spot-check** (one request): add `"requestId": "demo-check"` to a single SDK call via `extra_body`. Expect a *server-generated* ID back, not `demo-check`.
3. **Vercel environment (read only, no edits):**
   - confirm `ROUTING_EXCLUDED_MODELS` contains the three `google/gemini-2.5-*` entries;
   - note `CONSUMER_BASELINE_MODEL` so you can name the baseline;
   - check whether `ROUTING_MAX_FALLBACK_COST_MULTIPLIER` is set.
4. **Provider consoles:** confirm spending limits or alerts exist on the OpenAI, Anthropic and Google accounts, so you can answer Q&A #9 truthfully.
5. **Demo API key:**
   - create it **before** the pitch;
   - load it into the terminal with `Read-Host` (never visible);
   - do not open the key dialog on the projector.
6. **Rehearse twice** (runbook §2): record the backup video and the PNG set (runbook §7), and note which models P1/P2/P3 selected.
7. **Network:** browser + `demo.py` on venue Wi-Fi and on the hotspot.
8. **Open the tabs** in the runbook §2 order at T-10.

### Owner decision: `gemini-3.1-pro-preview`
- **Keep it (recommended for the pitch):** fallback to GPT-4o has been fast (<1 s) and is honest, live evidence of resilience. The cost is one extra failed attempt on harder prompts.
- **Or exclude it:** add `google/gemini-3.1-pro-preview` to `ROUTING_EXCLUDED_MODELS`. **Only do it today (Nov 7), followed by check #1 again.** Don't change it on pitch day.

## 7. What Must NOT Change Before November 8 (freeze)

After the final successful rehearsal, do **not**:
- push commits or trigger a Vercel redeploy (including dependency bumps or doc-only commits), or promote or roll back deployments;
- edit Vercel environment variables, firewall or protection settings;
- edit `Model` or pricing rows, run catalog/pricing syncs or migrations, or touch production data;
- rotate provider keys or revoke the demo key;
- run load or automated tests against production, or repeated scripted requests from the demo laptop;
- delete History records (the fallback records are demo assets).

**Note:** a Vercel rollback to a pre-`ceff92c` deployment would **re-open the request-ID vulnerability**. Avoid rolling back.

## 8. Security Review (read-only)

| Item | Finding |
|---|---|
| Request-ownership hotfix | ✔ In `ceff92c` and deployed. Server-only IDs, create-only persistence, conditional ownership. 16 regression tests. ⚠ Not exercised live yet (check #1/#2) |
| Client `requestId` | Accepted but ignored. Optional future change: reject with 400 |
| API keys | ✔ 256-bit random, SHA-256 hashed, shown once, revocable, optional expiry; Bearer only; `401` vs `503` separated |
| Secrets in repo | ✔ Only `.env.example` is tracked (placeholder values; checked by pattern); `.env` / `.env.local` were never committed and are git-ignored |
| Stray file `tatus` | Committed in `ceff92c`. It holds only git line-ending warnings, nothing sensitive. Delete **after** the pitch (no commits before) |
| Provider spend | Bounded by rate limits and the token cap; **no hard dollar budget**. Anyone with a Google account can sign up and use the Playground (10/min). Provider-side spending limits are the backstop (check #4) |
| Docs accuracy | Docs match source for parameters, limits, policies, fallback and errors. The operator defaults stated (20/10 per minute) hold unless Vercel overrides them (check #3) |
| Demo guide | Consistent with the product. This runbook supersedes its sequence and adds the Nov 7 fallback record |

## 9. Deliverables

- `docs/PHASE_4_INVESTOR_PITCH_SCRIPT.md`: timed five-minute script with a wording cheat sheet
- `docs/PHASE_4_LIVE_DEMO_RUNBOOK.md`: tabs, clicks, prompts, `demo.py`, failure table, recording checklist, network contingency
- `docs/PHASE_4_INVESTOR_QA.md`: 20 questions with accurate answers and explicit validation gaps
- `docs/PHASE_4_FINAL_READINESS_REPORT.md`: this report

No source code, configuration, infrastructure or data was changed in this phase. Nothing was committed or deployed.

---

## Executive Summary

Attentra's MVP is live at https://attentra-nine.vercel.app on commit `ceff92c`:
- the redesigned landing page;
- the 20-page developer docs;
- the transparent History view;
- the request-ownership security fix.

Production history shows working automatic routing across Google and Anthropic models, plus 14 real cross-provider fallbacks with no failed requests. The demo can rely on a recorded fallback rather than forcing an outage.

**Remaining risks:**
- **Operational:** the post-deploy smoke test hasn't run, Vercel's network challenge is possible, and cold starts are slow. The runbook covers all three with warm-ups, a hotspot and a recording.
- **Narrative:** savings, routing quality, scale and traction are unvalidated. The script and Q&A present them as validation gaps rather than claims.

**Recommendation: CONDITIONAL GO.** Complete the §6 checks today, freeze code and configuration after the final rehearsal, and pitch with the recording ready.
