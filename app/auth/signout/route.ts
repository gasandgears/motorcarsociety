import { NextResponse } from "next/server";
import { createUserClient } from "@/lib/supabase/server";
import { safeReturnPath } from "@/lib/safe-return-path";
import { recoveryCookie, recoveryCookieOptions } from "@/lib/password-recovery";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const next = safeReturnPath(url.searchParams.get("return_to"));
  const afterReset = next === "/signin?reset=updated";
  const supabase = await createUserClient();
  const { error } = await supabase.auth.signOut(afterReset ? { scope: "local" } : undefined);
  const response = NextResponse.redirect(new URL(afterReset && error ? "/signin?reset=signout" : next, url.origin), {
    headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
  });
  response.cookies.set(recoveryCookie, "", { ...recoveryCookieOptions, maxAge: 0 });
  return response;
}
