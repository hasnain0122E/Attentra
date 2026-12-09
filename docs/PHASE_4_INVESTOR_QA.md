# Attentra — Investor Q&A Preparation

Short, accurate answers. **Validation gap** marks a question where we don't have the data yet. Say so plainly; don't improvise numbers.

---

### 1. How is this different from existing AI gateways and routers?
"There are gateways that give one API to many models, and some offer routing. Our focus is **per-request, explainable routing with cross-provider fallback and per-request cost attribution**, behind the standard OpenAI SDK. Every decision shows why a model was chosen, what was projected, and what it actually cost."

**Validation gap:** we haven't done a formal feature-by-feature or price comparison with named competitors. Don't claim superiority; offer to follow up with a comparison.

### 2. Why would a company need a routing gateway at all? Can't they just pick a cheap model?
"They can, and many do: one model for everything. The trade-off is overpaying on simple requests or under-serving hard ones, and having a single point of failure. A gateway lets them make that choice *per request* and survive a provider outage without writing retry logic in every service."

### 3. How do you calculate savings?
"For each request we compute the actual cost from the provider-reported tokens and our stored per-token prices. We compare it with what the same tokens would have cost on a **baseline model** the customer chooses. Savings = baseline minus actual, and we only take a fee on positive savings."

**Caveats to state:**
- It's a calculation, not an audited figure.
- It can differ from the provider's invoice (discounts, cached-input pricing).
- It depends on which baseline is chosen.
- Our current numbers come from our own test traffic (13 comparable requests), so **they are not a benchmark**.

### 4. What savings do customers get?
**Validation gap.** "We don't have customer workloads yet, so we won't quote a percentage. Our next step is measuring savings on design-partner traffic against a baseline *they* choose."

Don't quote the ~23% from our own test requests as a result.

### 5. How accurate is the routing? How do you know it picks the right model?
"Today the router is a transparent, rule-based scorer:
- the task type and complexity come from heuristics;
- cost comes from live pricing;
- latency and capability come from model profiles;
- all weighted by one of four policies.

It's explainable, but we haven't measured answer quality yet."

**Validation gap:** no quality evaluation dataset or measured routing accuracy yet. That's a roadmap item: evaluation on real workloads, and feedback-driven routing.

### 6. What happens when a provider goes down?
"For automatic routing, the router keeps a ranked list of fallback models and tries **other providers first**. Timeouts, provider rate limits, server and network errors, and unavailable models trigger fallback, with up to 5 attempts and 30 seconds per attempt. Invalid requests don't fall back, because they'd fail everywhere."

**Evidence:** production History has 14 fallback records, e.g. a Google model failing and GPT-4o answering. We haven't run a controlled outage test.

### 7. Why did those Google requests fail?
"The fallback records show the routed and executed models. The detailed provider error is in our operator logs, not the customer view. Our older failures were a Google model that had been closed to new accounts, which we excluded. The recent ones are a Google *preview* model on our provider account. Either way, the request was still served by another provider."

Don't speculate beyond that; offer to check the logs.

### 8. How do you keep one customer's data from another's?
"Every request is attributed at creation to the authenticated user, personal key or business workspace. Dashboards query only that owner's records. API keys are random 256-bit secrets, stored only as SHA-256 hashes and shown once. Keys can be revoked or set to expire.

During our final review we found and fixed an issue where a client-supplied request ID could interfere with another user's record. Request IDs are now server-generated only, records are create-only, and ownership can only be attached to a brand-new record. That's covered by regression tests that reproduce the original issue."

### 9. Who pays for the AI provider calls? What's your cost exposure?
"Today the provider costs go on our provider accounts.
- **Protections:** per-key (20/min) and per-user Playground (10/min) rate limits, a 4,096 output-token cap per request, and optional limits on fallback cost.
- **What's missing:** hard dollar budgets, because there's no customer billing yet. Exposure is bounded by those limits and by the provider-side spending limits we set."

**Validation gap:** confirm, before saying so, that spending limits are set in each provider console.

### 10. What about rate limits and quotas: yours and the providers'?
"Ours: 20 requests per minute per API key and 10 per minute in the Playground. Clients get a `429` with `Retry-After`. Provider rate limits are treated as a recoverable failure: we fall back to another provider. Limits are enforced across server instances on a best-effort basis."

### 11. Can this run at production scale? Where is it hosted?
"The MVP runs on Vercel serverless with a managed Postgres (Neon) on free or entry tiers. The architecture is stateless at the API layer, so it scales horizontally. But the current hosting tier has limits: function duration, and platform DDoS checks that can challenge unusual traffic."

**Validation gap:** no load testing yet. Moving to commercial hosting with an SLA is on the roadmap; we haven't measured throughput limits.

### 12. Do you support streaming?
"Not yet. Today it's non-streaming chat completions; a request with `stream: true` gets a clear error rather than fake streaming. Streaming is our top roadmap item, because chat products expect it. We've scoped it, including how to keep fallback and cost tracking correct mid-stream."

### 13. How do you make money? Is billing live?
"The planned model: customers pay for model usage plus **10% of positive calculated savings** against their chosen baseline. No savings, no fee. **Billing is not live**; we collect no payments during the MVP. The dashboard shows a preview of how the fee would be calculated."

**Validation gap:** willingness to pay for a savings-share model hasn't been tested with customers.

### 14. How will you acquire customers?
"Developer-first:
- the integration is two settings in the official OpenAI SDK;
- public documentation and a free MVP tier;
- target first: teams already spending on several AI providers.

We're looking for 3–5 design partners with real traffic to validate savings and reliability."

**Validation gap:** no pipeline, conversion or CAC data yet. Don't claim any.

### 15. How big is the market?
"Spending on LLM APIs is growing quickly, and multi-model use is becoming common. Every company with meaningful AI traffic faces the routing and reliability question."

**Validation gap:** we haven't prepared a sourced TAM/SAM/SOM. Don't quote market-size figures without a citation; offer to send a sourced estimate.

### 16. What stops OpenAI or Google from doing this themselves?
"Each provider is incentivised to route you to *their* models. A neutral layer across providers, which can fail over *between* them and compare costs against your own baseline, is structurally hard for a single provider to offer. Larger gateways could add similar features, so our bet is on transparency and developer experience. We need to prove that with design partners."

### 17. Does the router learn over time?
"Not yet. Today it's deterministic and explainable. The next step is feeding measured latency, failure rates and quality signals back into the scores. We deliberately started with something we can explain on every request."

### 18. What does it support from the OpenAI API?
"The chat-completions call: text messages, `model`, `max_tokens`, `temperature`, plus our `policy` field. **Not yet supported:** streaming, tools/function calling, images or audio, and other endpoints such as embeddings. Unsupported fields return a clear 400 instead of being silently ignored. It's all documented on the Limitations page."

### 19. What did the team build versus integrate?
"We built the gateway: request analysis, scoring and policies, fallback ordering, the OpenAI-compatible API, key management, rate limiting, cost and savings accounting, the dashboard and the docs. We integrate with the providers through their official APIs."

### 20. What do you need from investors?
**Prepare this answer yourself:** the amount, use of funds (hosting, streaming, billing, design-partner pilots) and an 18-month milestone plan. It isn't in the repository, and it shouldn't be invented here.

---

## Facts You Can Cite (verified in the repository and production, Nov 7 2026)

- **Production History** (demo account): 29 requests from Sep 2 to Nov 7, 0 failed, 14 served via fallback.
  - 11 of the 14 were a retired Google model (later excluded); 3 were a Google preview model (Nov 7).
  - All fallbacks were served by GPT-4o or Claude Sonnet 5.
- **Routing policies and weights:** balanced 0.33/0.34/0.33 · cost_optimized 0.60/0.15/0.25 · quality_first 0.15/0.15/0.70 · speed_first 0.15/0.60/0.25 (cost / latency / capability).
- **Limits:** 5 attempts max · 30 s per attempt · 20 req/min per key · 10/min Playground · 4,096 max output tokens.
- **Test suite:** 55 files, 1,166 passing tests (safe suite), including security regression tests for request isolation.
