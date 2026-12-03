import { respondToCarShare, shareTokenPattern } from "@/lib/registry-share";

export async function POST(request: Request, context: { params: Promise<{ token: string }> }) {
  const origin = new URL(request.url).origin;
  const { token } = await context.params;
  const submittedOrigin = request.headers.get("origin");
  // A no-referrer native form can send an opaque Origin. Only accept it
  // when the browser confirms the submission came from this exact origin.
  const sameSiteForm = submittedOrigin === origin || (submittedOrigin === "null" && request.headers.get("sec-fetch-site") === "same-origin");
  if (!sameSiteForm || !shareTokenPattern.test(token)) return new Response("Link unavailable.", { status: 403 });
  const body = await request.formData().catch(() => null);
  const decision = body?.get("decision");
  if (decision !== "yes" && decision !== "no") return new Response("Choose Interested or Not interested.", { status: 400 });
  let result: Awaited<ReturnType<typeof respondToCarShare>>;
  try { result = await respondToCarShare(token, decision); }
  catch { result = "failed"; }
  const path = result === "failed" ? `/car-share/${token}?response=retry` : `/car-share/${token}`;
  return new Response(null, { status: 303, headers: { Location: path, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
}
