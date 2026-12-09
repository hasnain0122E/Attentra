"use client";

import { useCallback, useState } from "react";

/**
 * POST to an admin endpoint and follow the server's lead:
 *  409 + risk  → show a confirmation (typed phrase when dangerous)
 *  428         → ask for a fresh 6-digit code, then retry
 * The server re-checks everything; the dialog is only the conversation.
 */

export interface Risk {
  level: "normal" | "sensitive" | "dangerous";
  warnings: string[];
  phrase: string;
}

type Phase =
  | { kind: "idle" }
  | { kind: "busy" }
  | { kind: "confirm"; risk: Risk }
  | { kind: "stepup"; risk?: Risk }
  | { kind: "done"; result: unknown }
  | { kind: "error"; message: string };

export function useGuardedPost(url: string, onDone?: (result: unknown) => void) {
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [pending, setPending] = useState<Record<string, unknown> | null>(null);
  const [confirmation, setConfirmation] = useState<Record<string, unknown>>({});

  const send = useCallback(
    async (body: Record<string, unknown>, extra: Record<string, unknown> = {}) => {
      setPhase({ kind: "busy" });
      setPending(body);
      try {
        const res = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...body, ...extra }),
        });
        const json = await res.json().catch(() => ({}));
        if (res.status === 409 && json.risk) {
          setPhase({ kind: "confirm", risk: json.risk as Risk });
          return;
        }
        if (res.status === 428) {
          setConfirmation(extra);
          setPhase({ kind: "stepup", risk: json.risk });
          return;
        }
        if (!res.ok || !json.success) {
          setPhase({ kind: "error", message: json?.error?.message ?? `Request failed (${res.status})` });
          return;
        }
        setPhase({ kind: "done", result: json.result ?? json });
        onDone?.(json.result ?? json);
      } catch {
        setPhase({ kind: "error", message: "Network error. Try again." });
      }
    },
    [url, onDone],
  );

  const confirm = useCallback(
    (typed: string) => {
      if (!pending) return;
      const extra = { confirmed: true, confirmText: typed };
      setConfirmation(extra);
      void send(pending, extra);
    },
    [pending, send],
  );

  const stepUp = useCallback(
    async (code: string) => {
      if (!pending) return;
      setPhase({ kind: "busy" });
      const res = await fetch("/admin/api/auth/step-up", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setPhase({ kind: "error", message: json?.error?.message ?? "That code didn't work." });
        return;
      }
      void send(pending, confirmation);
    },
    [pending, confirmation, send],
  );

  const reset = useCallback(() => setPhase({ kind: "idle" }), []);

  return { phase, send, confirm, stepUp, reset };
}

const btn =
  "rounded-full border border-[var(--color-border)] px-4 py-2 text-[11px] font-medium text-[var(--color-foreground)] hover:bg-[var(--color-surface-soft)] disabled:opacity-50";

/** Inline dialog for the confirm / step-up / error states. */
export function GuardedDialog({ guarded, title }: { guarded: ReturnType<typeof useGuardedPost>; title: string }) {
  const [typed, setTyped] = useState("");
  const [code, setCode] = useState("");
  const { phase } = guarded;

  if (phase.kind === "idle" || phase.kind === "busy" || phase.kind === "done") {
    return phase.kind === "busy" ? (
      <p role="status" className="mt-2 text-[10px] text-[var(--color-foreground-muted)]">Working…</p>
    ) : null;
  }

  if (phase.kind === "error") {
    return (
      <div role="alert" className="mt-3 flex items-center gap-3 rounded-2xl border border-red-500/40 bg-red-500/5 px-4 py-3 text-[11px] text-[var(--color-foreground)]">
        <span>{phase.message}</span>
        <button type="button" className={btn} onClick={guarded.reset}>Dismiss</button>
      </div>
    );
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="guarded-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4"
    >
      <div className="w-full max-w-md rounded-[24px] border border-[var(--color-border)] bg-[var(--color-surface)] p-6 shadow-xl">
        <h2 id="guarded-title" className="font-reservation text-[1.3rem] text-[var(--color-foreground)]">
          {phase.kind === "stepup" ? "Enter a fresh code" : title}
        </h2>

        {phase.kind === "confirm" && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              guarded.confirm(typed);
              setTyped("");
            }}
          >
            <span
              className={[
                "mt-3 inline-block rounded-full px-2.5 py-1 font-mono text-[8px] uppercase tracking-[0.1em]",
                phase.risk.level === "dangerous" ? "bg-red-500/15 text-red-600" : "bg-amber-500/15 text-amber-700",
              ].join(" ")}
            >
              {phase.risk.level}
            </span>
            <ul className="mt-3 space-y-2 text-[11px] leading-5 text-[var(--color-foreground-secondary)]">
              {phase.risk.warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
            {phase.risk.level === "dangerous" && (
              <label className="mt-4 block text-[10px] text-[var(--color-foreground-muted)]">
                Type <code className="font-mono text-[var(--color-foreground)]">{phase.risk.phrase}</code> to confirm
                <input
                  autoFocus
                  value={typed}
                  onChange={(e) => setTyped(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 font-mono text-[12px] text-[var(--color-foreground)]"
                />
              </label>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" className={btn} onClick={guarded.reset}>Cancel</button>
              <button
                type="submit"
                className={`${btn} ${phase.risk.level === "dangerous" ? "border-red-500/60 text-red-600" : ""}`}
                disabled={phase.risk.level === "dangerous" && typed.trim() !== phase.risk.phrase}
              >
                Confirm
              </button>
            </div>
          </form>
        )}

        {phase.kind === "stepup" && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void guarded.stepUp(code);
              setCode("");
            }}
          >
            <p className="mt-3 text-[11px] leading-5 text-[var(--color-foreground-secondary)]">
              This change needs a code entered in the last 10 minutes. Open your authenticator app.
            </p>
            <input
              autoFocus
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              aria-label="6-digit code"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
              className="mt-3 w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-center font-mono text-[20px] tracking-[0.4em] text-[var(--color-foreground)]"
            />
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" className={btn} onClick={guarded.reset}>Cancel</button>
              <button type="submit" className={btn} disabled={code.length !== 6}>Verify</button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
