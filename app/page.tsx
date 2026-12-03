import { publicMetadata } from "@/lib/public-seo";
import { redirect } from "next/navigation";
import { recoveryCallbackPath, invalidRecoveryPath } from "@/lib/password-recovery";
import RecoveryLanding from "./reset-password/recovery-landing";

export const metadata = publicMetadata("/", "Classic & Collector Cars | Motorcar Society Registry", "Explore the Motorcar Society Private Registry for classic and collector cars. Discuss buying a supercar or selling your car privately with Barnaby.");

import { chatGPTSignInPath, chatGPTSignOutPath, getChatGPTUser } from "./chatgpt-auth";
import MotorcarApp from "./motorcar-app";

export const dynamic = "force-dynamic";

export default async function HomePage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  const callback = recoveryCallbackPath(query);
  if (callback) redirect(callback);
  if (query.type === "recovery" || query.error_code === "otp_expired") redirect(invalidRecoveryPath);
  const user = await getChatGPTUser();
  const signInPath = chatGPTSignInPath("/");
  const signOutPath = chatGPTSignOutPath("/");

  return <><RecoveryLanding /><MotorcarApp signInPath={signInPath} signOutPath={signOutPath} userEmail={user?.email ?? null} /></>;
}
