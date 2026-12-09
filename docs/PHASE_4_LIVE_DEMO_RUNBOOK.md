# Attentra — Live Demo Runbook (November 8, 2026)

**Production:** https://attentra-nine.vercel.app · **Deployed commit:** `ceff92c` (Phase 3B + 3C + request-ID hotfix)
This runbook supersedes the sequence in `docs/demo-guide.md`; the guide's safety notes still apply.

---

## 1. Equipment and Accounts

- [ ] Laptop on **mains power**, notifications off (Focus mode), screen resolution set for the projector, browser zoom 110–125%.
- [ ] **Network A:** venue Wi-Fi. **Network B:** a phone hotspot **tested the day before** on this laptop.
- [ ] Chrome profile **signed in to Attentra with Google** (the account that owns the demo history).
- [ ] **Demo API key** created *before* the pitch (Dashboard → API keys) and stored only in the laptop's environment.
  - **Never open the "key created" dialog on the projector**: it shows the full key.
  - Revoke the key after the pitch.
- [ ] Python 3.10+ with `pip install openai` done in advance. `demo.py` saved (§5).
- [ ] Backup recording + screenshots on the desktop (§7), playable **offline**.

## 2. Timeline

### Day before (Nov 7)
1. **Rehearse** the full sequence twice from **the network you'll use** (venue, if possible).
2. **Record the backup video** (§7) during a good rehearsal.
3. Write down which model each rehearsal prompt selected (§4). Treat them as *observations*, not guarantees.
4. **Code and config freeze** after the final successful rehearsal (readiness report §7).

### T-60 minutes
1. Connect to the venue network. Open https://attentra-nine.vercel.app in Chrome.
   - If you see **"Vercel Security Checkpoint"** or a 403, switch to the hotspot. Don't reload in a loop.
2. Run **one** SDK check (`python demo.py`, §5). If it prints `403` or HTML, switch to the hotspot and retry **once**.
3. Send **one** warm-up Playground prompt (the first request after idle can take 10–15 s).

### T-10 minutes: open these tabs, in order
1. `https://attentra-nine.vercel.app/` (landing, scrolled to top)
2. `https://attentra-nine.vercel.app/dashboard/playground`
3. `https://attentra-nine.vercel.app/dashboard/history/req_1794052976318_tzzy4ztt`, the **fallback record** (routed *Gemini 3.1 Pro Preview* → executed *GPT-4o*, Nov 7 2026 12:02 UTC). Backups: `req_1794052937944_dipzgfqp` (same path) and the Nov 6 20:51 UTC record (*Gemini 2.5 Flash → GPT-4o*) in the History list.
4. `https://attentra-nine.vercel.app/dashboard/history` (list)
5. `https://attentra-nine.vercel.app/docs/quickstart`
6. `https://attentra-nine.vercel.app/billing`
7. Terminal: in the folder with `demo.py`, key already set, font size enlarged.

## 3. Live Sequence (matches the pitch script)

| Time | Tab | Action | Point at |
|---|---|---|---|
| 0:00 | 1 Landing | Hero only | "One API. Many models. Smarter routing." |
| 0:35 | 1 Landing | Scroll to **How it works** | The six steps |
| 1:05 | 2 Playground | Paste prompt **P1** (§4) → **Run request** (click once) | Selected model, reason, candidate ranking, projected vs actual cost |
| 1:45 | 2 Playground | *(optional)* prompt **P2** → Run | A different decision. If it shows **Fallback used**, say so: that's a live fallback |
| 2:05 | 3 Fallback record | Show the detail | **Routed model ≠ Executed model**, "Fallback used", tokens, projected and actual cost, latency, the *Execution path* card |
| 2:50 | 7 Terminal | `python demo.py` | Answer, `model`, usage printed |
| 3:15 | 4 History | Refresh | The new request at the top (from the SDK call) |
| 3:25 | 5 Docs | Quickstart; open search (Ctrl K), type "fallback" | Real SDK code; honest limitations page |
| 3:40 | 6 Billing | Preview notice | "No charges during the MVP"; calculated savings vs baseline |
| 4:20 | 1 Landing | Final CTA | Close |

**Rules on stage:**
- Click **Run** once. The Playground allows 10 requests a minute.
- Never retry in a loop.
- Don't scroll the Playground response looking for words; read the model name and reason.

## 4. Demo Prompts

Observed production behaviour, from History up to Nov 7 12:02 UTC. **Not guaranteed**: routing depends on live pricing, the operator's exclusions and provider availability.

| ID | Prompt | Observed tendency |
|---|---|---|
| **P1** (simple) | `Classify this support ticket as billing, technical or account: "I was charged twice this month."` | Simple and general prompts have run on **Gemini 3.1 Flash Lite** (12×) or **Gemini 3 Flash Preview** (2×) with no fallback |
| **P2** (reasoning) | `A train leaves at 14:05 and travels 210 km at 84 km/h. A second train leaves the same station at 14:35 at 105 km/h on the same track. At what time does the second catch up? Explain step by step.` | Harder prompts have been routed to **Gemini 3.1 Pro Preview**, which failed as a primary 3× on Nov 7 and was served by **GPT-4o** (a live fallback is *possible*). Rehearse it. |
| P3 (writing) | `Write a two-sentence product update announcing faster checkout.` | Rehearse; note the result |

**Avoid on stage:**
- asking "which model are you?" (models answer unreliably; use the metadata);
- long pastes;
- anything with personal data;
- `max_tokens` above 500.

## 5. Terminal Script — `demo.py`

```python
import os
from openai import OpenAI

client = OpenAI(
    api_key=os.environ["ATTENTRA_API_KEY"],
    base_url="https://attentra-nine.vercel.app/api/v1",
    max_retries=0,
    timeout=60,
)

response = client.chat.completions.create(
    model="auto",
    messages=[{"role": "user", "content": "In one sentence, why do companies use more than one AI provider?"}],
    max_tokens=120,
)

extra = response.model_extra or {}
print("Answer:        ", response.choices[0].message.content)
print("Executed model:", response.model)
print("Routed model:  ", extra.get("routing", {}).get("selectedModelIdentifier"))
print("Fallback used: ", extra.get("execution", {}).get("fallbackUsed"))
print("Tokens:        ", response.usage)
```

Set the key **before** going on stage, without it appearing on screen:
- **PowerShell:** `$env:ATTENTRA_API_KEY = Read-Host "Attentra API key"`
- **macOS/Linux:** `read -rs ATTENTRA_API_KEY && export ATTENTRA_API_KEY`

## 6. If Something Fails

| Symptom | Likely cause | Do this (calmly, one attempt) |
|---|---|---|
| Browser shows "Security Checkpoint" / 403 | Vercel platform protection on this network | Switch to the hotspot. If it persists, play the recording |
| `demo.py` prints an HTML / 403 error | Same, for scripted clients | Switch network once; else skip to the docs and show the recorded SDK run |
| Playground is slow (>15 s) | Cold start / provider latency | Narrate the *How it works* section; it'll arrive |
| `429` / "Rate limit exceeded" | 10/min Playground or 20/min per key | Wait for the `Retry-After` seconds; move to the History record meanwhile |
| Error after fallback (all attempts failed) | Provider issues | Say "this is what a full outage looks like", then open the fallback record |
| `401` in terminal | Key not set in this terminal / revoked | Show the recorded SDK run; don't type the key on screen |
| Sign-in page appears | Session expired | Sign in with Google off-screen (pause the projector) |
| Anything else | — | "Let me show you the recording" → §7 video |

## 7. Backup Recording and Screenshot Checklist

Record at 1080p, with the cursor visible and **no keys on screen**. Two to three minutes in total.

- [ ] Landing page: hero, then *How it works*
- [ ] Playground: P1 sent, full response visible (model, reason, candidate list, projected vs actual cost)
- [ ] Routing explanation close-up (reason text + candidate ranking)
- [ ] Fallback History detail: routed vs executed, "Fallback used", tokens, costs, latency, Execution path note
- [ ] Terminal: `python demo.py` with output (key already in the environment)
- [ ] History list showing the SDK request at the top
- [ ] `/docs` Quickstart + search for "fallback" + *Limitations* page
- [ ] Billing page preview notice

Also save each item as a **PNG** in one folder, numbered in pitch order, for a slide-only fallback.

## 8. Network Contingency (Vercel Security Checkpoint)

- **What it is:** Vercel's platform DDoS protection. It can challenge an IP address that sent unusual or scripted traffic. It is outside Attentra's code and can't be disabled on the Hobby plan; we must not try to bypass it.
- **Prevention:**
  - Verify both the **browser** and **`demo.py`** from the network you'll actually use.
  - Keep **a tested hotspot** ready.
  - Avoid repeated automated probing or bursts of requests from the demo laptop on pitch day.
- **Fallback:** if the venue network is challenged and the hotspot fails too, use the recording; the pitch still works.

## 9. After the Pitch

- Revoke the demo API key (Dashboard → API keys).
- Note any errors with their `requestId` for follow-up (Vercel logs).
