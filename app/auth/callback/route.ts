import { NextResponse } from "next/server";
import { createUserClient } from "@/lib/supabase/server";
import { safeReturnPath } from "@/lib/safe-return-path";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const flowId = url.searchParams.get("sb_flow_id");
  const next = safeReturnPath(url.searchParams.get("next"));
  const recovery = next === "/reset-password";

  const redirect = (path: string) =>
    NextResponse.redirect(new URL(path, url.origin), {
      headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
    });

  if (code) {
    const supabase = await createUserClient();
    // Supabase stores a separate verifier for each pending flow. Keep the
    // callback paired with the request that produced this email.
    const { data, error } = await supabase.auth.exchangeCodeForSession(
      code,
      flowId === null ? undefined : { flowId },
    );
    if (recovery && (error || !data.session || !("redirectType" in data) || data.redirectType !== "recovery")) {
      return redirect("/signin?mode=forgot&reset=invalid");
    }
  } else if (recovery) {
    return redirect("/signin?mode=forgot&reset=invalid");
  }

  return redirect(next);
}
