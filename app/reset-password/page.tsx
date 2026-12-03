import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createUserClient } from "@/lib/supabase/server";
import { invalidRecoveryPath, recoveryCallbackPath, recoveryCookie } from "@/lib/password-recovery";
import ResetPasswordForm from "./reset-password-form";

export const metadata: Metadata = { title: "Reset your password", robots: { index: false, follow: false }, referrer: "no-referrer" };
export const dynamic = "force-dynamic";

export default async function ResetPasswordPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const callback = recoveryCallbackPath(await searchParams, true);
  if (callback) redirect(callback);
  const recoveryUserId = (await cookies()).get(recoveryCookie)?.value;
  if (!recoveryUserId) redirect(invalidRecoveryPath);
  const supabase = await createUserClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user || user.id !== recoveryUserId) redirect(invalidRecoveryPath);
  return <ResetPasswordForm />;
}
