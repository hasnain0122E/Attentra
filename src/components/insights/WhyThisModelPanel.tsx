import { formatDisplayCurrency } from "@/lib/currency/display-currency";
import type { WhyThisModel } from "@/lib/insights/why";

const eyebrow = "font-mono text-[9px] uppercase tracking-[0.14em]";

function label(value: string | null | undefined, fallback = "Not recorded") {
  return value && value.trim() ? value : fallback;
}

/**
 * "Why this model?" — the recorded routing decision for one request.
 * Shows only what was persisted; missing pieces say "Not recorded".
 */
export default function WhyThisModelPanel({ why }: { why: WhyThisModel | null | undefined }) {
  if (!why) {
    return (
      <section className="rounded-[24px] border border-[var(--color-border)] bg-[var(--color-surface)] px-6 py-6">
        <h2 className={`${eyebrow} text-[var(--color-accent)]`}>Why this model?</h2>
        <p className="mt-3 text-[11px] text-[var(--color-foreground-secondary)]">
          No routing decision was recorded for this request (for example, a specific model was requested).
        </p>
      </section>
    );
  }

  const facts: Array<[string, string]> = [
    ["Task type", label(why.taskType)],
    ["Difficulty band", label(why.band)],
    ["Router's pick", label(why.chosenModel)],
    ["Served by", label(why.servedModel)],
    [
      "Retry or fallback",
      why.fallbackUsed ? "Fallback to another model" : why.retried ? "Retried on the same model" : "None",
    ],
  ];
  if (why.quality) {
    facts.push([
      "Quality prediction",
      `${why.quality.mode === "shadow" ? "Shadow (not used to pick)" : "On"}${
        why.quality.bar !== null ? ` · bar ${why.quality.bar.toFixed(2)}` : ""
      }`,
    ]);
  }

  return (
    <section className="overflow-hidden rounded-[24px] border border-[var(--color-border)] bg-[var(--color-surface)]">
      <div className="border-b border-[var(--color-border)] px-5 py-5 sm:px-6">
        <h2 className={`${eyebrow} text-[var(--color-accent)]`}>Why this model?</h2>
        {why.reason && (
          <p className="mt-3 text-[11px] leading-5 text-[var(--color-foreground-secondary)]">{why.reason}</p>
        )}
      </div>

      <dl className="grid gap-px bg-[var(--color-border)] sm:grid-cols-2 xl:grid-cols-3">
        {facts.map(([name, value]) => (
          <div key={name} className="bg-[var(--color-surface)] px-5 py-4 sm:px-6">
            <dt className={`${eyebrow} text-[var(--color-foreground-muted)]`}>{name}</dt>
            <dd className="mt-2 text-[12px] text-[var(--color-foreground)]">{value}</dd>
          </div>
        ))}
      </dl>

      {why.candidates.length > 0 && (
        <div className="overflow-x-auto border-t border-[var(--color-border)]">
          <table className="w-full text-left text-[11px]">
            <caption className="sr-only">Models considered for this request</caption>
            <thead className={`${eyebrow} text-[var(--color-foreground-muted)]`}>
              <tr>
                <th scope="col" className="px-5 py-3 font-normal sm:px-6">Candidate</th>
                <th scope="col" className="px-3 py-3 text-right font-normal">Score</th>
                <th scope="col" className="px-3 py-3 text-right font-normal">Predicted quality</th>
                <th scope="col" className="px-5 py-3 text-right font-normal sm:px-6">Projected cost</th>
              </tr>
            </thead>
            <tbody>
              {why.candidates.map((c) => (
                <tr key={c.modelId} className="border-t border-[var(--color-border)] text-[var(--color-foreground)]">
                  <th scope="row" className="px-5 py-3 font-medium sm:px-6">
                    {c.name}
                    <span className="ml-2 text-[10px] font-normal text-[var(--color-foreground-muted)]">{c.provider}</span>
                    {c.chosen && (
                      <span className="ml-2 rounded-full bg-[var(--color-accent-soft)] px-2 py-0.5 font-mono text-[8px] uppercase tracking-[0.08em] text-[var(--color-accent)]">
                        Picked
                      </span>
                    )}
                    {c.served && !c.chosen && (
                      <span className="ml-2 rounded-full bg-[var(--color-surface-soft)] px-2 py-0.5 font-mono text-[8px] uppercase tracking-[0.08em] text-[var(--color-foreground-secondary)]">
                        Served
                      </span>
                    )}
                  </th>
                  <td className="px-3 py-3 text-right tabular-nums">{c.score !== null ? c.score.toFixed(3) : "—"}</td>
                  <td className="px-3 py-3 text-right tabular-nums">
                    {c.predictedQuality !== null ? `${(c.predictedQuality * 100).toFixed(0)}%` : "—"}
                  </td>
                  <td className="px-5 py-3 text-right tabular-nums sm:px-6">
                    {c.projectedCost !== null ? `${formatDisplayCurrency(c.projectedCost)} (est.)` : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {why.quality?.reason && (
        <p className="border-t border-[var(--color-border)] px-5 py-4 text-[10px] leading-5 text-[var(--color-foreground-secondary)] sm:px-6">
          Quality predictor: {why.quality.reason}
        </p>
      )}

      {why.attempts.length > 0 && (
        <ol className="border-t border-[var(--color-border)] px-5 py-4 text-[10px] leading-6 text-[var(--color-foreground-secondary)] sm:px-6">
          {why.attempts.map((a) => (
            <li key={a.attempt}>
              Attempt {a.attempt}: {a.model} — {a.success ? "answered" : `failed${a.errorCode ? ` (${a.errorCode})` : ""}`}
              {a.finishReason ? ` · finish: ${a.finishReason}` : ""}
            </li>
          ))}
        </ol>
      )}

      {why.rejected.length > 0 && (
        <details className="border-t border-[var(--color-border)] px-5 py-4 sm:px-6">
          <summary className="cursor-pointer text-[10px] text-[var(--color-foreground-secondary)]">
            {why.rejected.length} model{why.rejected.length === 1 ? "" : "s"} not eligible
          </summary>
          <ul className="mt-2 space-y-1 text-[10px] text-[var(--color-foreground-muted)]">
            {why.rejected.map((r, i) => (
              <li key={`${r.name}-${i}`}>
                {r.name}: {r.reason}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
