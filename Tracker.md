# Attentra — Development Tracker

## Status Legend

- [ ] Not started
- [~] In progress
- [x] Complete
- [!] Blocked

---

## Current Position

**Hackathon Grade:** Grade 1  
**Repository:** GitHub  
**Existing product:** Marketing/frontend prototype  
**Core backend:** Not implemented  
**Routing engine:** Simulation only  
**Provider integrations:** Not implemented

---

## Phase 0 — Audit

- [x] GitHub repository created
- [x] Current project pushed
- [x] Qoder audit completed
- [x] Current architecture identified
- [x] Missing infrastructure identified

---

## Phase 1 — Documentation

- [x] PRD
- [x] TechSpec
- [x] Appflow
- [x] Design
- [x] Schema
- [x] ImplementationPlan
- [x] Tracker
- [x] Rules
- [x] AGENTS
- [x] README

---

## Phase 2 — Stabilization

- [ ] Build verification
- [ ] Image case mismatch fixed
- [ ] Font mismatch fixed
- [ ] Motion dependency cleanup
- [ ] Orphaned code reviewed
- [ ] Unused component cleanup
- [ ] Clean baseline commit

---

## Phase 3 — Foundation

- [ ] Auth provider selected
- [ ] Database selected
- [ ] ORM/data access selected
- [ ] Environment configuration
- [ ] User model
- [ ] Business model
- [ ] API key model
- [ ] Provider model
- [ ] AI model registry
- [ ] Request model
- [ ] Routing decision model

---

## Phase 4 — Authentication

- [ ] Google OAuth
- [ ] Sessions
- [ ] Consumer route protection
- [ ] Business route protection
- [ ] Ownership checks

---

## Phase 5 — Providers

- [ ] Provider interface
- [ ] OpenAI adapter
- [ ] Anthropic adapter
- [ ] Google adapter
- [ ] Usage normalization
- [ ] Provider errors

---

## Phase 6 — Routing

- [ ] Task classification
- [ ] Complexity
- [ ] Capability filtering
- [ ] Candidate scoring
- [ ] Cost scoring
- [ ] Latency scoring
- [ ] Model selection
- [ ] Routing reason
- [ ] Fallback

---

## Phase 7 — Cost

- [ ] Pricing registry
- [ ] Pricing snapshots
- [ ] Actual cost
- [ ] Baseline cost
- [ ] Savings
- [ ] Savings percentage
- [ ] Aggregate metrics

---

## Phase 8 — API

- [ ] API key validation
- [ ] POST chat endpoint
- [ ] Request normalization
- [ ] Routing
- [ ] Provider execution
- [ ] Logging
- [ ] Cost
- [ ] Response normalization
- [ ] Error handling

---

## Phase 9 — Consumer

- [ ] Dashboard
- [ ] AI workspace
- [ ] Real request
- [ ] Response
- [ ] Routing information
- [ ] History

---

## Phase 10 — Business

- [ ] Overview
- [ ] Requests
- [ ] Routing
- [ ] Cost
- [ ] Savings
- [ ] API keys
- [ ] Settings

---

## Phase 11 — Evaluation

- [ ] Benchmark dataset
- [ ] Baseline defined
- [ ] Routing measurements
- [ ] Cost measurements
- [ ] Savings measurements
- [ ] Latency measurements
- [ ] Results recorded

---

## Phase 12 — Final

- [ ] Full build passes
- [ ] Security review
- [ ] Demo account
- [ ] Demo script
- [ ] Pitch
- [ ] Judge Q&A

---

## Phase 3C — Developer Docs & Request Transparency (2026-11-07, uncommitted)

- [x] Public `/docs` portal (20 pages, search, mobile drawer, code tabs/copy)
- [x] Landing navbar/footer and dashboard sidebar link to `/docs`
- [x] History list shows latest user message / end of stored user text
- [x] History detail: conversation context viewer, honest token/cost/fallback telemetry
- [x] No invented attempt errors; unknown values show "Not available"
- [x] Tests: docs-portal + history-transparency; full safe suite, tsc, prisma, build pass
- [ ] Signed-in History screens visually verified
- [x] P0 hotfix: client-supplied `requestId` ownership issue — server-only IDs, create-only persistence, conditional ownership (`docs/PHASE_3C_REQUEST_ID_SECURITY_HOTFIX.md`)
- [ ] Persist structured messages for full role-aware context (needs approval)

Report: `docs/PHASE_3C_DEVELOPER_DOCS_AND_REQUEST_TRANSPARENCY.md`

---

## Self-improving routing — Step 1: outcomes + real latency (2026-12-03)

- [x] `ExecutionAttempt` + `RequestOutcome` tables (migration `20261203000000_add_routing_outcomes`)
- [x] Implicit signals recorded per request: errored, fallback, truncated, content filtered, regenerated
- [x] `POST /api/v1/feedback` (owner-scoped thumbs up/down + comment)
- [x] `regenerate_of` on `/api/v1/chat/completions`; Playground Good / Bad / Regenerate
- [x] Rolling 7-day per-model median latency + error rate, blended with catalog prior
- [x] Stopgap: complexity reads prompt difficulty, so short hard prompts are no longer always LOW
- [x] Step 2 harness: 305-prompt graded eval set, LLM judge with cross-family check, `npm run eval:routing`, `ModelQualityPrior` table
- [ ] Step 2 first full eval run (needs production DB + provider keys)
- [x] Step 3: embedding task + difficulty classifier, `npm run classifier:train`, `RoutingArtifact` table, `ROUTING_CLASSIFIER_MODE` off/shadow/on (default off)
- [ ] Step 3 first training run + shadow comparison in production
- [ ] Step 4: quality predictor (cheapest model above a bar)
- [ ] Step 5: contextual bandit

---

## Self-improving routing — Step 12: savings dashboard + routing insights (2026-12-09)

- [x] Savings report on business (`/business/savings`) and consumer (`/dashboard/savings`) dashboards: 7/30/90/custom range, actual vs baseline tiles, daily chart, model and provider mix, quality rates, CSV export
- [x] Synthetic traffic excluded by default; failed and empty requests kept out of savings and shown in the error rate
- [x] "Why this model?" panel on business and consumer request detail pages, from the recorded routing decision, outcome and attempts
- [x] Admin-only `/admin/routing` (`ADMIN_EMAILS`; 404 for everyone else): routing switches, quality-model versions, cost per good answer, provider reliability, task/band mix, shadow disagreement, pricing sync, model holds
- [x] `estimates:output` refuses proxy runs unless `--allow-proxy`; `.gitattributes` keeps snapshots LF; README notes the live-band limitation
- [x] Tests: aggregation, authorization, explanation, estimates guard; full suite, tsc, build pass
- [ ] Set `ADMIN_EMAILS` in Vercel
- [ ] Eval run summaries in the database (admin page says "no saved eval run" until then)

---

## Self-improving routing — Step 12.1: admin console (2026-12-09)

- [x] Separate `/admin` area (own layout, login, sessions); no product links; product never imports it
- [x] Two-step admin sign-in: Google + authenticator code (TOTP), recovery codes, lockout, per-IP rate limit, optional IP allowlist
- [x] Migration `20261209000000_admin_console`: AppSetting, AdminAuditLog, PlatformAdmin, AdminSession, AdminFactor
- [x] Live settings (console > env > default, 30 s cache) for 18 routing and catalog switches, with risk levels, typed confirmation and step-up
- [x] Maintenance: price/catalog sync, DB status, model activate/hold, quality-model rollback, synthetic-data delete, settings reload
- [x] Platform analysis for all users with drill-downs and CSV; fallback rate now counted from execution attempts only
- [x] Tests: TOTP vectors, lockout, sessions, settings resolution, rollback, 404 sweep, step-up, no secrets in responses
- [ ] Set `ADMIN_TOTP_KEY` (and `ADMIN_EMAILS`) in Vercel, deploy (applies the migration), enrol at /admin/login
- [ ] Signed-in console screens visually verified

---

## Phase 13: frontend refresh (2026-12-09)

- [x] One source for site numbers: src/lib/marketing/benchmark.ts (eval run 2026-12-06T12-39-52-472Z, verified against results.jsonl)
- [x] Hero headline and subline lead with the outcome; new Measured results section; Results in navbar and footer
- [x] Hero routing demo rebuilt as an 8-step animated pipeline with 5 scenarios (incl. provider outage, blank answer), reduced-motion static version
- [x] Shared example line-up (src/lib/marketing/examples.ts) for hero, product demo and developer section
- [x] Predicted quality and learning in "What the router weighs"; blank-answer retry in benefits; benchmark example in pricing
- [x] Removed unused Architecture, UseCases and landing CostIntelligence sections
- [x] Title, description, Open Graph and Twitter image
- [x] Docs: Feedback API, How routing works, Benchmark and methodology, EMPTY_RESPONSE; docs/limits consistency test
- [x] Product: login value line and sign-in error message; Playground shows difficulty and predicted quality; attempts-based fallback label in history and overviews; first-request empty states
- [x] Admin: result panel with per-provider table, timing, technical details, spinner and toasts for every action
- [ ] Real Playground screenshot on the landing page (slot in ProductScreenshot.tsx, hidden until set)

## Phase 13.1: landing redesign and routing engine rework (2026-12-09)

- [x] Own Attentra icon set (`src/components/icons`) replaces the generic icon package everywhere; `@phosphor-icons/react` removed
- [x] Real OpenAI, Anthropic and Google marks in `public/brand/providers` (trademark line in the footer)
- [x] Routing engine rebuilt as a dark full-bleed section right after the hero: 5 example requests, 6 models, good-enough line, fallback and blank-answer paths, 8-step timeline, reduced-motion static view; still labelled illustrative
- [x] Hero redesigned: headline from the measured benchmark, CSS entrance, WebGL threads only on desktop after load
- [x] Results as a cost bar chart; problem as a comparison table; pipeline as one rail; router inputs as a ruled list; numbered closing steps
- [x] React Bits used: WebThreads, DecryptedText, CountUp (no new dependencies)
- [x] Verified: vitest 1639 passed, tsc clean, production build ok, Lighthouse mobile a11y 97

