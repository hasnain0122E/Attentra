import AuthShell from "@/components/auth/AuthShell";
import LoginForm from "@/components/auth/LoginForm";
import { signInErrorMessage } from "@/components/auth/SignInError";

export default function LoginPage({
  searchParams,
}: {
  searchParams: { error?: string | string[] };
}) {
  return (
    <AuthShell
      title="Welcome back"
      description="Sign in to access your Attentra workspace and routing infrastructure."
      bottomText="Don't have an account?"
      bottomLinkText="Create one"
      bottomLinkHref="/signup"
    >
      <LoginForm error={signInErrorMessage(searchParams.error)} />
    </AuthShell>
  );
}