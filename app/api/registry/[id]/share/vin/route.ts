import { canManageCarShareVin, listShareVinRecipients, setShareVinPermission, shareIdPattern } from "@/lib/registry-share";
import { db, getAuthenticatedUser, mapAccount } from "@/app/api/_lib";

export const dynamic = "force-dynamic";
const reply = (data: object, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow" } });
type Context = { params: Promise<{id: string}> };
async function authorizedStaff(request: Request) {
  const user = getAuthenticatedUser(request);
  if (!user || !["bbforcars@gmail.com", "deank@kirklanddigital.com"].includes(user.email.trim().toLowerCase())) return null;
  const { data, error } = await db().from("accounts").select("*").eq("user_id", user.id).maybeSingle();
  if (error || !data) return null;
  const account = mapAccount(data);
  return canManageCarShareVin(account) ? account : null;
}

export async function GET(request: Request, { params }: Context) {
  try {
    if (!await authorizedStaff(request)) return reply({ error: "This control is available to Dean or Barnaby only." }, 403);
    const { id } = await params;
    if (!shareIdPattern.test(id)) return reply({ error: "Invalid vehicle." }, 400);
    const result = await listShareVinRecipients(id);
    return result ? reply(result) : reply({ error: "Vehicle not found." }, 404);
  } catch { return reply({ error: "The VIN sharing settings could not be opened." }, 500); }
}

export async function PATCH(request: Request, { params }: Context) {
  if (request.headers.get("origin") !== new URL(request.url).origin) return reply({ error: "Invalid request origin." }, 403);
  try {
    const account = await authorizedStaff(request);
    if (!account) return reply({ error: "This control is available to Dean or Barnaby only." }, 403);
    const { id } = await params;
    if (!shareIdPattern.test(id)) return reply({ error: "Invalid vehicle." }, 400);
    if (Number(request.headers.get("content-length")) > 1024) return reply({ error: "Invalid request." }, 413);
    const raw = await request.text();
    if (raw.length > 1024) return reply({ error: "Invalid request." }, 413);
    let body: { shareId?: unknown; allow?: unknown } | null;
    try { body = JSON.parse(raw); } catch { return reply({ error: "Invalid request." }, 400); }
    if (typeof body?.shareId !== "string" || !shareIdPattern.test(body.shareId) || typeof body.allow !== "boolean") return reply({ error: "Invalid request." }, 400);
    const result = await setShareVinPermission(id, body.shareId, body.allow, account.userId);
    if (result === "saved") return reply({ saved: true, vinShared: body.allow });
    return reply({ error: result === "no-vin" ? "Add an actual VIN to the staff car record first." : "This interested link changed or is no longer active. Refresh the list." }, 409);
  } catch { return reply({ error: "The VIN sharing settings could not be saved." }, 500); }
}
