"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { GuardedDialog, useGuardedPost } from "./useGuardedPost";

interface Props {
  action: string;
  label: string;
  body?: Record<string, unknown>;
  /** Show the JSON result under the button (sync results, counts). */
  showResult?: boolean;
  tone?: "default" | "danger";
  /** Optional text input sent as body[inputName]. */
  inputName?: string;
  inputPlaceholder?: string;
}

/** Runs one console action; the server asks for confirmation or a code when needed. */
export default function ActionButton({ action, label, body = {}, showResult, tone = "default", inputName, inputPlaceholder }: Props) {
  const router = useRouter();
  const [result, setResult] = useState<unknown>(null);
  const [input, setInput] = useState("");
  const guarded = useGuardedPost(`/admin/api/actions/${action}`, (r) => {
    setResult(r);
    router.refresh();
  });
  const busy = guarded.phase.kind === "busy";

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
          onClick={() => void guarded.send(inputName ? { ...body, [inputName]: input.trim() } : body)}
          className={[
            "rounded-full border px-3 py-1.5 text-[10px] font-medium disabled:opacity-40",
            tone === "danger"
              ? "border-red-500/50 text-red-600 hover:bg-red-500/10"
              : "border-[var(--color-border)] text-[var(--color-foreground)] hover:bg-[var(--color-surface-soft)]",
          ].join(" ")}
        >
          {busy ? "Working…" : label}
        </button>
      </div>
      <GuardedDialog guarded={guarded} title={`${label}?`} />
      {showResult && result !== null && (
        <pre className="mt-2 max-h-72 overflow-auto rounded-xl bg-[var(--color-surface-soft)] p-3 font-mono text-[10px] leading-4">
          {JSON.stringify(result, null, 2)}
        </pre>
      )}
    </div>
  );
}
