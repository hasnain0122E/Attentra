"use client";

import { useState } from "react";
import { signIn, signOut } from "next-auth/react";

type Step = "google" | "denied" | "disabled" | "enrol" | "code" | "locked";

const btn =
  "w-full rounded-full border border-[var(--color-border)] px-4 py-2.5 text-[12px] font-medium text-[var(--color-foreground)] hover:bg-[var(--color-surface-soft)] disabled:opacity-50";
const codeInput =
  "mt-2 w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2.5 text-center font-mono text-[22px] tracking-[0.4em] text-[var(--color-foreground)]";

async function post(path: string, body: Record<string, unknown> = {}) {
  const res = await fetch(`/admin/api/auth/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  return { ok: res.ok && json.success !== false, json };
}

export default function AdminLoginClient({ step, message, email }: { step: Step; message: string | null; email: string | null }) {
  const [code, setCode] = useState("");
  const [recovery, setRecovery] = useState("");
  const [useRecovery, setUseRecovery] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [enrolment, setEnrolment] = useState<{ secret: string; otpauthUrl: string } | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };

  if (step === "google") {
    return (
      <div>
        <h1 className="font-reservation text-[1.4rem]">Admin sign-in</h1>
        <p className="mt-2 text-[11px] leading-5 text-[var(--color-foreground-secondary)]">Step 1 of 2: confirm who you are.</p>
        <button type="button" className={`${btn} mt-5`} onClick={() => void signIn("google", { callbackUrl: "/admin/login" })}>
          Continue with Google
        </button>
      </div>
    );
  }

  if (step === "denied" || step === "disabled") {
    return (
      <div>
        <h1 className="font-reservation text-[1.4rem]">{step === "disabled" ? "Admin sign-in is disabled" : "Not authorised"}</h1>
        <p role="alert" className="mt-2 text-[11px] leading-5 text-[var(--color-foreground-secondary)]">{message}</p>
        <button type="button" className={`${btn} mt-5`} onClick={() => void signOut({ callbackUrl: "/admin/login" })}>
          Use a different account
        </button>
      </div>
    );
  }

  if (step === "locked") {
    return (
      <div>
        <h1 className="font-reservation text-[1.4rem]">Temporarily locked</h1>
        <p role="alert" className="mt-2 text-[11px] leading-5 text-[var(--color-foreground-secondary)]">
          Too many wrong codes. Try again in 15 minutes.
        </p>
      </div>
    );
  }

  if (recoveryCodes) {
    return (
      <div>
        <h1 className="font-reservation text-[1.4rem]">Save your recovery codes</h1>
        <p className="mt-2 text-[11px] leading-5 text-[var(--color-foreground-secondary)]">
          Each code signs you in once if you lose your phone. They are shown only now. Store them somewhere safe.
        </p>
        <ol className="mt-4 grid grid-cols-2 gap-2 font-mono text-[12px]">
          {recoveryCodes.map((c) => (
            <li key={c} className="rounded-lg bg-[var(--color-surface-soft)] px-3 py-1.5 text-center">{c}</li>
          ))}
        </ol>
        <a href="/admin" className={`${btn} mt-5 block text-center`}>I've saved them, open the console</a>
      </div>
    );
  }

  if (step === "enrol") {
    return (
      <div>
        <h1 className="font-reservation text-[1.4rem]">Set up your authenticator</h1>
        <p className="mt-2 text-[11px] leading-5 text-[var(--color-foreground-secondary)]">
          Signed in as {email}. Step 2 needs a 6-digit code from an authenticator app (Google Authenticator, Microsoft Authenticator, Authy).
        </p>
        {!enrolment ? (
          <button
            type="button"
            className={`${btn} mt-5`}
            disabled={busy}
            onClick={() =>
              void run(async () => {
                const { ok, json } = await post("enrol-start");
                if (!ok) setError(json?.error?.message ?? "Could not start setup.");
                else setEnrolment({ secret: json.secret, otpauthUrl: json.otpauthUrl });
              })
            }
          >
            Start setup
          </button>
        ) : (
          <form
            className="mt-4"
            onSubmit={(e) => {
              e.preventDefault();
              void run(async () => {
                const { ok, json } = await post("enrol-confirm", { code });
                setCode("");
                if (!ok) setError(json?.error?.message ?? "That code didn't work.");
                else setRecoveryCodes(json.recoveryCodes);
              });
            }}
          >
            <ol className="list-decimal space-y-2 pl-4 text-[11px] leading-5 text-[var(--color-foreground-secondary)]">
              <li>
                In your app, add an account and enter this key (or open the link on your phone):
                <code className="mt-1 block break-all rounded-lg bg-[var(--color-surface-soft)] px-3 py-2 font-mono text-[12px] text-[var(--color-foreground)]">
                  {enrolment.secret.replace(/(.{4})/g, "$1 ").trim()}
                </code>
                <a href={enrolment.otpauthUrl} className="mt-1 inline-block underline">Open in authenticator app</a>
              </li>
              <li>Enter the 6-digit code it shows to confirm.</li>
            </ol>
            <input
              aria-label="6-digit code"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
              className={codeInput}
            />
            <button type="submit" className={`${btn} mt-4`} disabled={busy || code.length !== 6}>Confirm</button>
          </form>
        )}
        {error && <p role="alert" className="mt-3 text-[11px] text-red-600">{error}</p>}
      </div>
    );
  }

  // step === "code"
  return (
    <div>
      <h1 className="font-reservation text-[1.4rem]">Enter your code</h1>
      <p className="mt-2 text-[11px] leading-5 text-[var(--color-foreground-secondary)]">
        Step 2 of 2 for {email}. Open your authenticator app.
      </p>
      <form
        className="mt-4"
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            const { ok, json } = useRecovery ? await post("recover", { recoveryCode: recovery }) : await post("verify", { code });
            setCode("");
            setRecovery("");
            if (!ok) setError(json?.error?.message ?? "That code didn't work.");
            else window.location.href = "/admin";
          });
        }}
      >
        {useRecovery ? (
          <input
            aria-label="Recovery code"
            value={recovery}
            onChange={(e) => setRecovery(e.target.value)}
            placeholder="XXXX-XXXX-XXXX"
            className={codeInput.replace("tracking-[0.4em]", "tracking-[0.15em]")}
          />
        ) : (
          <input
            aria-label="6-digit code"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            autoFocus
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
            className={codeInput}
          />
        )}
        <button type="submit" className={`${btn} mt-4`} disabled={busy || (useRecovery ? recovery.length < 12 : code.length !== 6)}>
          Sign in
        </button>
      </form>
      <button type="button" className="mt-3 text-[10px] text-[var(--color-foreground-muted)] underline" onClick={() => setUseRecovery((v) => !v)}>
        {useRecovery ? "Use the authenticator app instead" : "Lost your phone? Use a recovery code"}
      </button>
      {error && <p role="alert" className="mt-3 text-[11px] text-red-600">{error}</p>}
    </div>
  );
}
