import { canSendCarShare, createCarShare, normalizeShareRecipient, shareIdPattern } from "@/lib/registry-share";
import { forbidden, getAuthenticatedUser, getOrCreateAccount, unauthorized } from "../../../_lib";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  if (request.headers.get("origin") !== new URL(request.url).origin) return forbidden();
  if (!getAuthenticatedUser(request)) return unauthorized();
  const account = await getOrCreateAccount(request);
  if (!account || !canSendCarShare(account)) return forbidden();

  const carId = (await context.params).id;
  const raw = await request.text();
  if (raw.length > 1000 || !shareIdPattern.test(carId)) return Response.json({ error: "That share request is invalid." }, { status: 400 });
  let body: { email?: unknown; requestId?: unknown } | null;
  try { body = JSON.parse(raw); } catch { return Response.json({ error: "Enter one valid email address." }, { status: 400 }); }
  const email = normalizeShareRecipient(body?.email);
  if (!email || typeof body?.requestId !== "string" || !shareIdPattern.test(body.requestId)) return Response.json({ error: "Enter one valid email address." }, { status: 400 });

  try {
    const result = await createCarShare(body.requestId, carId, email, account.userId, account.email);
    if (result === "sent") return Response.json({ sent: true });
    if (result === "rate-limited") return Response.json({ error: "The hourly share limit was reached. Try again later." }, { status: 429 });
    if (result === "unavailable") return Response.json({ error: "Only released cars can be shared." }, { status: 404 });
    if (result === "unconfirmed") return Response.json({ error: "The site couldn’t confirm delivery. Check with the recipient before sending again.", uncertain: true }, { status: 502 });
    if (result === "invalid") return Response.json({ error: "Start a new share and try again." }, { status: 400 });
    return Response.json({ error: "The email service could not send the link. No send was confirmed." }, { status: 503 });
  } catch {
    return Response.json({ error: "The site could not complete this share. Check with the recipient before sending again.", uncertain: true }, { status: 503 });
  }
}
