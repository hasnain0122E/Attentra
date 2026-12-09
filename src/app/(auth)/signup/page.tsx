import AuthShell from "@/components/auth/AuthShell";
import SignupForm from "@/components/auth/SignupForm";
import { signInErrorMessage } from "@/components/auth/SignInError";

export default function SignupPage({
  searchParams,
}: {
  searchParams: { error?: string | string[] };
}) {
  return (
    <AuthShell
      title="Create your account"
      description="Start building with intelligent model routing through Attentra."
      bottomText="Already have an account?"
      bottomLinkText="Sign in"
      bottomLinkHref="/login"
    >
      <SignupForm error={signInErrorMessage(searchParams.error)} />
    </AuthShell>
  );
}