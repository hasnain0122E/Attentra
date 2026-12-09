import DocsCodeBlock from "../DocsCodeBlock";
import DocsCodeTabs from "../DocsCodeTabs";
import { C, DocsCallout, DocsH2, DocsLink, DocsList, DocsP, DocsTable } from "../DocsPrimitives";
import { PRODUCTION_BASE_URL } from "@/lib/docs/navigation";
import {
  ATTENTRA_BALANCED,
  BASELINES,
  BENCHMARK_RUN,
  HEADLINE,
  costPerGoodAnswer,
  formatUsd,
  savingVs,
} from "@/lib/marketing/benchmark";

/* ============================================================
   API → Feedback
   ============================================================ */

const FEEDBACK_CURL = `curl ${PRODUCTION_BASE_URL}/feedback \\
  -H "Authorization: Bearer $ATTENTRA_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"request_id": "req_abc123", "rating": "down", "comment": "Missed the second question"}'`;

const FEEDBACK_PY = `import os, requests

completion = client.chat.completions.create(model="auto", messages=messages)

requests.post(
    "${PRODUCTION_BASE_URL}/feedback",
    headers={"Authorization": f"Bearer {os.environ['ATTENTRA_API_KEY']}"},
    json={"request_id": completion.id, "rating": "up"},
    timeout=10,
)`;

const FEEDBACK_JS = `const completion = await client.chat.completions.create({ model: "auto", messages });

await fetch("${PRODUCTION_BASE_URL}/feedback", {
  method: "POST",
  headers: {
    Authorization: \`Bearer \${process.env.ATTENTRA_API_KEY}\`,
    "Content-Type": "application/json",
  },
  body: JSON.stringify({ request_id: completion.id, rating: "up" }),
});`;

const FEEDBACK_OK = `{
  "success": true,
  "request_id": "req_abc123",
  "rating": "down"
}`;

const FEEDBACK_ERR = `{
  "success": false,
  "error": { "code": "NOT_FOUND", "message": "Request not found" }
}`;

export function ApiFeedback() {
  return (
    <>
      <DocsH2 id="endpoint">Endpoint</DocsH2>
      <DocsP>
        <C>POST {PRODUCTION_BASE_URL}/feedback</C> records a thumbs up or thumbs down for a request you made.
        It accepts the same API key as chat completions (<C>Authorization: Bearer …</C>). Feedback never
        changes what you are billed.
      </DocsP>

      <DocsH2 id="request">Request body</DocsH2>
      <DocsTable
        head={["Field", "Type", "Required", "Notes"]}
        rows={[
          [<C key="1">request_id</C>, "string", "Yes", <span key="1n">The <C>id</C> (also <C>requestId</C>) of a chat completion response. Up to 100 characters.</span>],
          [<C key="2">rating</C>, "string", "Yes", <span key="2n"><C>&quot;up&quot;</C> or <C>&quot;down&quot;</C>.</span>],
          [<C key="3">comment</C>, "string", "No", "Up to 2,000 characters. What was wrong or right."],
        ]}
      />
      <DocsP>Any other field is rejected with <C>400 INVALID_REQUEST</C>. Rating the same request again replaces the earlier rating.</DocsP>

      <DocsH2 id="examples">Examples</DocsH2>
      <DocsCodeTabs
        tabs={[
          { label: "cURL", language: "bash", code: FEEDBACK_CURL },
          { label: "Python", language: "python", code: FEEDBACK_PY },
          { label: "JavaScript", language: "javascript", code: FEEDBACK_JS },
        ]}
      />

      <DocsH2 id="response">Response</DocsH2>
      <DocsCodeBlock language="json" code={FEEDBACK_OK} />

      <DocsH2 id="errors">Errors</DocsH2>
      <DocsCodeBlock language="json" code={FEEDBACK_ERR} />
      <DocsTable
        head={["Status", "Code", "Cause"]}
        rows={[
          ["400", <C key="1">INVALID_REQUEST</C>, "Invalid JSON, unknown field, missing request_id, rating not up/down, or comment too long."],
          ["401", <C key="2">AUTHENTICATION</C>, "Missing, invalid, revoked or expired API key."],
          ["404", <C key="3">NOT_FOUND</C>, "No such request, or it belongs to someone else (the two look the same on purpose)."],
          ["503", <C key="4">SERVICE_UNAVAILABLE</C>, "Authentication couldn't be checked or the rating couldn't be saved. Retry."],
        ]}
      />

      <DocsH2 id="why">Why send feedback</DocsH2>
      <DocsP>
        Attentra picks the cheapest model it predicts will answer well. That prediction starts from offline
        evaluations and is updated from real outcomes: answers that came back complete, that were cut off,
        that needed a retry, and the ratings you send. A thumbs down on a cheap model&apos;s answer for a
        given kind of task makes the router more careful with that model for that task; thumbs up confirm it.
        See <DocsLink href="/docs/concepts/routing#learning">How routing works</DocsLink>.
      </DocsP>
      <DocsCallout type="tip" title="Send ratings from your own users">
        If your app already has a thumbs up/down control, forward it here with the completion&apos;s{" "}
        <C>id</C>. Send it from your server, never from the browser, so your API key stays secret.
      </DocsCallout>
    </>
  );
}

/* ============================================================
   Benchmark and methodology
   ============================================================ */

export function Benchmark() {
  const rows = [ATTENTRA_BALANCED, ...BASELINES].map((p) => [
    <strong key={p.key} className="text-white">{p.label}</strong>,
    `${(p.goodAnswerRate * 100).toFixed(1)}%`,
    formatUsd(p.totalCostUsd),
    formatUsd(costPerGoodAnswer(p), 5),
    p.key === "attentra" ? "—" : `${savingVs(p.key)}% cheaper`,
  ]);

  return (
    <>
      <DocsH2 id="results">Results</DocsH2>
      <DocsP>
        On run <C>{BENCHMARK_RUN.id}</C> (measured {BENCHMARK_RUN.measuredOnLabel}), Attentra&apos;s balanced
        policy gave a good answer on every task and cost {HEADLINE.vsSonnetPct}% less than always using Claude
        Sonnet 5 and {HEADLINE.vsOpusPct}% less than always using Claude Opus 5.
      </DocsP>
      <DocsTable head={["Policy", "Good answers", "Total cost (24 tasks)", "Cost per good answer", "Attentra vs this"]} rows={rows} />

      <DocsH2 id="what-was-tested">What was tested</DocsH2>
      <DocsList>
        <li>
          {BENCHMARK_RUN.tasks} tasks across {BENCHMARK_RUN.taskTypes} task types (general, coding, reasoning,
          writing, summarisation, translation, analysis, extraction) and {BENCHMARK_RUN.difficultyLevels} difficulty
          levels (easy, medium, hard).
        </li>
        <li>
          Every task was sent to six models for real: gpt-5-nano, gpt-5-mini, gpt-5.4, claude-haiku-4-5,
          claude-sonnet-5 and claude-opus-5. Costs are the providers&apos; reported token usage at their list
          prices.
        </li>
        <li>
          &quot;Attentra (balanced)&quot; is the model Attentra&apos;s router picked for each task under the
          balanced policy. Retries and fallbacks are included in its cost.
        </li>
        <li>&quot;Always X&quot; sends every task to one model.</li>
      </DocsList>

      <DocsH2 id="grading">How answers were graded</DocsH2>
      <DocsP>
        Each answer was scored from 1 to {BENCHMARK_RUN.maxScore} by two AI judges ({BENCHMARK_RUN.judges.join(" and ")})
        against a task-specific rubric; the score is their average. A <strong className="text-white">good answer</strong>{" "}
        scores {BENCHMARK_RUN.goodAnswerMinScore} or higher. Cost per good answer is total cost divided by the number
        of good answers.
      </DocsP>

      <DocsH2 id="limits">Limits</DocsH2>
      <DocsList>
        <li>24 tasks is a small sample: one task per task type and difficulty. Treat the percentages as indicative.</li>
        <li>The judges are AI models, not people, and can be wrong.</li>
        <li>This is a benchmark, not live traffic. Your savings depend on your mix of requests and your baseline model.</li>
        <li>
          Some single models were cheaper than Attentra on this run (gpt-5-nano, claude-haiku-4-5, gpt-5-mini) but gave
          fewer good answers. Attentra&apos;s aim is the cheapest model <em>likely to answer well</em>, not the cheapest
          model overall.
        </li>
        <li>Google models weren&apos;t part of this run.</li>
      </DocsList>

      <DocsH2 id="your-savings">Your own savings</DocsH2>
      <DocsP>
        The dashboard measures savings on your real traffic the same way: each request&apos;s actual tokens are priced
        at your baseline model and compared with what the routed request actually cost, after retries and fallbacks.
        See <DocsLink href="/docs/guides/usage-and-costs#savings">Usage &amp; costs</DocsLink>.
      </DocsP>
    </>
  );
}
