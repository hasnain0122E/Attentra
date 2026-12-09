"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import ActionResult, { actionSucceeded } from "./ActionResult";
import { GuardedDialog, useGuardedPost } from "./useGuardedPost";

interface Props {
  action: string;
  label: string;
  body?: Record<string, unknown>;
  /** Kept for existing call sites; every action now shows its result panel. */
  showResult?: boolean;
  tone?: "default" | "danger";
  /** Optional text input sent as body[inputName]. */
  inputName?: string;
  inputPlaceholder?: string;
}

type Finished = { result: unknown; seconds: number; at: Date };
type Toast = { ok: boolean; text: string } | null;

/** Runs one console action; the server asks for confirmation or a code when needed. */
export default function ActionButton({ action, label, body = {}, tone = "default", inputName, inputPlaceholder }: Props) {
  const router = useRouter();
  const [finished, setFinished] = useState<Finished | null>(null);
  const [toast, setToast] = useState<Toast>(null);
  const [input, setInput] = useState("");
  const startedAt = useRef(0);

  const guarded = useGuardedPost(`/admin/api/actions/${action}`, (r) => {
    const seconds = (performance.now() - startedAt.current) / 1000;
    setFinished({ result: r, seconds, at: new Date() });
    const ok = actionSucceeded(action, r);
    setToast({ ok, text: ok ? `${label}: done` : `${label}: finished with problems` });
    router.refresh();
  });
  const busy = guarded.phase.kind === "busy";

  // Failure toast (validation, cooldown, network). The inline alert stays until dismissed.
  const errorMessage = guarded.phase.kind === "error" ? guarded.phase.message : null;
  useEffect(() => {
    if (errorMessage) setToast({ ok: false, text: `${label} failed: ${errorMessage}` });
  }, [errorMessage, label]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(t);
  }, [toast]);

  const run = () => {
    // The clock starts at the first click; confirmations and codes count toward it only if the server asked.
    startedAt.current = performance.now();
    setFinished(null);
    void guarded.send(inputName ? { ...body, [inputName]: input.trim() } : body);
  };

  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-center gap-2">
        {inputName && (
          <input
            aria-label={inputPlaceholder ?? inputName}
            value={input}
            placeholder={inputPlaceholder}
            onChange={(e) => setInput(e.target.value)}
            className="min-w-[200px] rounded-full border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-1.5 text-[11px]"
          />
        )}
        <button
          type="button"
          disabled={busy || (!!inputName && !input.trim())}
          aria-busy={busy}
          onClick={run}
          className={[
            "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[10px] font-medium disabled:opacity-60",
            tone === "danger"
              ? "border-red-500/50 text-red-600 hover:bg-red-500/10"
              : "border-[var(--color-border)] text-[var(--color-foreground)] hover:bg-[var(--color-surface-soft)]",
          ].join(" ")}
        >
          {busy && (
            <span
              aria-hidden="true"
              className="h-3 w-3 rounded-full border-2 border-current border-r-transparent motion-safe:animate-spin"
            />
          )}
          {busy ? "Running…" : label}
        </button>
      </div>
      <GuardedDialog guarded={guarded} title={`${label}?`} />
      {finished && (
        <ActionResult action={action} result={finished.result} seconds={finished.seconds} finishedAt={finished.at} />
      )}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={[
            "fixed bottom-5 right-5 z-50 max-w-sm rounded-2xl border px-4 py-3 text-[11px] font-medium shadow-[var(--shadow-lg)]",
            toast.ok
              ? "border-[var(--color-success)]/30 bg-[var(--color-success-soft)] text-[var(--color-foreground)]"
              : "border-red-500/40 bg-white text-red-600",
          ].join(" ")}
        >
          {toast.text}
        </div>
      )}
    </div>
  );
}
