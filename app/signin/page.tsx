import SignInForm from "./signin-form";
import { safeReturnPath } from "@/lib/safe-return-path";

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ return_to?: string; mode?: string; reset?: string }>;
}) {
  const params = await searchParams;
  const mode = params.mode === "register" ? "register" : params.mode === "forgot" ? "forgot" : "signin";
  return (
    <SignInForm
      returnTo={safeReturnPath(params.return_to)}
      initialMode={mode}
      passwordUpdated={params.reset === "updated"}
      recoverySignoutFailed={params.reset === "signout"}
      resetLinkInvalid={mode === "forgot" && params.reset === "invalid"}
    />
  );
}
