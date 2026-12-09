/**
 * Message shown when Google sign-in comes back with an error
 * (Auth.js redirects to /login?error=<code>).
 */
const MESSAGES: Record<string, string> = {
  AccessDenied: "Google sign-in was cancelled or access was denied. Please try again.",
  Configuration: "Sign-in is temporarily unavailable on our side. Please try again in a few minutes.",
  OAuthAccountNotLinked: "This email is already linked to another sign-in. Use the Google account you signed up with.",
};

const FALLBACK = "Google sign-in didn't complete. Please try again; if it keeps failing, try another browser or turn off blockers for this site.";

export function signInErrorMessage(code: string | string[] | undefined): string | null {
  if (!code) return null;
  const key = Array.isArray(code) ? code[0] : code;
  return (key && MESSAGES[key]) || FALLBACK;
}

export default function SignInError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p
      role="alert"
      className="rounded-xl border border-[#e5b8a5] bg-[var(--color-accent-soft)] px-4 py-3 text-[12px] leading-5 text-[var(--color-foreground)]"
    >
      {message}
    </p>
  );
}
