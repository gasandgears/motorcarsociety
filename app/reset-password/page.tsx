import { redirect } from "next/navigation";
import { createUserClient } from "@/lib/supabase/server";
import ResetPasswordForm from "./reset-password-form";

export default async function ResetPasswordPage() {
  const supabase = await createUserClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/signin?mode=forgot&reset=invalid");
  return <ResetPasswordForm />;
}
