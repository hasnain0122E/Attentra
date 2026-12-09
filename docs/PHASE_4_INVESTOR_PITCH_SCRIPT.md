# Attentra — Five-Minute Investor Pitch Script

**Pitch date:** November 8, 2026 · **Product:** https://attentra-nine.vercel.app
**Format:** spoken script + what's on screen. About 650 spoken words at a calm pace.
**Companion docs:** `PHASE_4_LIVE_DEMO_RUNBOOK.md` (exact clicks), `PHASE_4_INVESTOR_QA.md` (questions).

> **Ground rules for the speaker**
> - Say "routes to an eligible model", never "the best model".
> - Say "calculated savings against a baseline model", never "guaranteed" or "verified" savings.
> - Say "MVP" and "we're validating", never customers, revenue or traction we don't have.
> - If a live model choice differs from rehearsal, that's fine. Read the reason on screen.

---

## 0:00 – 0:35 · Problem

**Screen:** landing page hero.

> "Every company building with AI faces the same choice: which model do we call?
>
> There are dozens now — from OpenAI, Anthropic, Google — and they differ a lot in price, speed and ability. Most teams pick one model and send *everything* to it.
>
> That means two problems. They overpay on simple tasks — classifying a support ticket doesn't need the most expensive model. And when that one provider has an outage or a rate limit, their product goes down with it."

## 0:35 – 1:05 · Solution

**Screen:** scroll to *How it works*.

> "Attentra is an AI gateway. Developers send their requests to one API instead of directly to a provider.
>
> For each request, Attentra looks at the task, estimates how complex it is and what it would cost, and picks an eligible model from OpenAI, Anthropic or Google according to a policy the developer chooses. If that model fails, it automatically tries a different provider. And it records exactly what happened — which model ran, how many tokens, what it cost."

## 1:05 – 2:05 · Live routing

**Screen:** Dashboard → Playground. Send the rehearsed simple prompt.

> "This is the live product. I'll send a simple request."

*(While it runs, about 1–3 s:)*

> "Attentra classified this as a simple, low-complexity task…"

*(Point at the result:)*

> "…and it selected **[read model name]**. Here is the reason it gives, and here are the other models it ranked. This is the projected cost before execution, and this is the actual cost calculated from the tokens the provider reported.
>
> The point isn't that one model is always right. It's that every request gets a decision you can inspect, instead of a hard-coded default."

**Optional (only if rehearsed and time allows):** send the rehearsed reasoning prompt.

> "A harder question can lead to a different, more capable model. Same API, different decision."

## 2:05 – 2:50 · Cross-provider fallback

**Screen:** History → the pre-opened **Fallback used** record (runbook §3, e.g. *Gemini 3.1 Pro Preview → GPT-4o*).

> "Here's what happens when a provider fails. This is a real request from our production history.
>
> Attentra routed it to a Google model. That call failed, so Attentra automatically sent it to OpenAI's GPT-4o, and the user still got an answer — in under a second, here. The record shows the routed model, the model that actually answered, the tokens and the cost.
>
> The developer didn't write any retry code for that."

*If a live request happens to fall back during the demo, point at it instead and say so.*

## 2:50 – 3:40 · Developer integration

**Screen:** terminal → run `demo.py` (official OpenAI Python SDK). Then the `/docs` Quickstart.

> "For developers, adoption is two settings. This is the official OpenAI SDK — not our own library. We changed the API key and the base URL, and set the model to 'auto'."

*(Run it; point at the output.)*

> "The answer comes back in the standard OpenAI format, with the model that ran and the token usage. It appears in History straight away, attributed to this API key.
>
> And our documentation covers quickstart, routing policies, fallback, conversation context and costs — plus what we *don't* support yet."

## 3:40 – 4:20 · Business model

**Screen:** Billing page (preview notice visible) or the landing *Pricing* section.

> "Our planned model is simple: customers pay for their model usage, plus 10% of the savings we calculate against a baseline model they choose. If routing doesn't save them money, there is no fee.
>
> To be clear, we are not charging anyone during the MVP. This page shows how the fee would be calculated, and savings are a calculation against the baseline — not a guarantee."

## 4:20 – 5:00 · Roadmap and close

**Screen:** landing final CTA, or stay on the dashboard.

> "What works today: OpenAI-compatible chat completions, automatic routing across three providers, cross-provider fallback, API keys, rate limits, and per-request cost tracking.
>
> What's next: streaming responses, spending budgets and real billing, routing that learns from measured quality and latency, and production-grade hosting. And most importantly, design partners — teams with real AI traffic, so we can measure savings and reliability on real workloads.
>
> Attentra: one API, many models, smarter routing. Thank you — I'd be glad to take questions."

---

## Speaker Cheat Sheet (keep on a card)

| Say | Don't say |
|---|---|
| "routes to an eligible model using a policy" | "always picks the best model" |
| "calculated savings vs a baseline model" | "we save you X%" |
| "MVP; we're looking for design partners" | customers, revenue, users |
| "estimates latency and capability from model profiles" | "measures quality in real time" |
| "non-streaming today; streaming is on the roadmap" | "fully OpenAI-compatible" |
| "no charges during the MVP" | "our billing system" |

**Baseline model for consumer savings:** confirm the `CONSUMER_BASELINE_MODEL` value in Vercel before the pitch (`.env.example` uses `claude-sonnet-5`) and name it if asked.
