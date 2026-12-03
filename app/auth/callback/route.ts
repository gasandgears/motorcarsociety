import { NextResponse } from "next/server";
import { createUserClient } from "@/lib/supabase/server";
import { safeReturnPath } from "@/lib/safe-return-path";
import { invalidRecoveryPath, recoveryCookie, recoveryCookieOptions } from "@/lib/password-recovery";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const flowId = url.searchParams.get("sb_flow_id");
  const tokenHash = url.searchParams.get("token_hash");
  const next = safeReturnPath(url.searchParams.get("next"));
  const resetRequested = next === "/reset-password" || url.searchParams.get("type") === "recovery";
  const redirect = (path: string) => NextResponse.redirect(new URL(path, url.origin), {
    headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
  });
  const enterReset = (userId: string) => {
    const response = redirect("/reset-password");
    response.cookies.set(recoveryCookie, userId, recoveryCookieOptions);
    return response;
  };

  try {
    if (code) {
      const supabase = await createUserClient();
      const { data, error } = await supabase.auth.exchangeCodeForSession(
        code, flowId === null ? undefined : { flowId },
      );
      if (!error && data.session && "redirectType" in data && data.redirectType === "recovery") {
        return enterReset(data.session.user.id);
      }
      if (resetRequested || ((error || !data.session) && next === "/")) return redirect(invalidRecoveryPath);
    } else if (tokenHash && url.searchParams.get("type") === "recovery") {
      // Supports a Supabase recovery template using TokenHash instead of same-browser PKCE.
      const { data, error } = await (await createUserClient()).auth.verifyOtp({ token_hash: tokenHash, type: "recovery" });
      if (error || !data.session || !data.user) return redirect(invalidRecoveryPath);
      return enterReset(data.user.id);
    } else if (resetRequested) {
      return redirect(invalidRecoveryPath);
    }
  } catch {
    return redirect(resetRequested || code ? invalidRecoveryPath : next);
  }

  return redirect(next);
}
