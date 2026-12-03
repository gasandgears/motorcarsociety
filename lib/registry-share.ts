import { createHash, randomBytes } from "node:crypto";
import { db } from "@/app/api/_lib";
import { canPreviewRegistryCar } from "@/lib/registry-access";

export const shareSite = "https://www.collectorlegacy.com";
const oneHour = 60 * 60 * 1000;
// A share remains live unless declined or the listing is withdrawn.
const noScheduledExpiry = Date.UTC(9999, 11, 31);
export const shareTokenPattern = /^[A-Za-z0-9_-]{43}$/;
export const shareIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function canSendCarShare(account: { email: string; role: string; status: string } | null) {
  return account?.status === "approved" && account.role === "admin";
}

export function normalizeShareRecipient(value: unknown) {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  return email.length <= 254 && /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(email) ? email : null;
}

export function normalizeShareNote(value: unknown) {
  if (value === undefined) return "";
  if (typeof value !== "string" || value.length > 1000 || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value)) return null;
  return value.trim();
}

const tokenHash = (token: string) => createHash("sha256").update(token).digest("hex");
const shareIdempotencyHeader = (id: string) => ({ "Idempotency-Key": `registry-share-${id}` });

export async function createCarShare(id: string, carId: string, recipient: string, staffId: string, senderEmail: string, note = "") {
  const client = db();
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.INQUIRY_EMAIL_FROM;
  if (!apiKey || !from) return "unconfigured";

  const prior = await client.from("car_introductions").select("state,car_id,recipient_email,created_by,car").eq("id", id).maybeSingle();
  if (prior.error) throw prior.error;
  if (prior.data) {
    if (prior.data.created_by !== staffId || prior.data.car_id !== carId || prior.data.recipient_email !== recipient) return "invalid";
    if ((prior.data.car?.noteHash ?? tokenHash("")) !== tokenHash(note)) return "invalid";
    return prior.data.state === "sent" ? "sent" : "unconfirmed";
  }

  const [carResult, countResult] = await Promise.all([
    client.from("cars").select("id,year,make,model,status,visibility,updated_at").eq("id", carId).maybeSingle(),
    client.from("car_introductions").select("id", { count: "exact", head: true }).eq("created_by", staffId).gte("created_at", Date.now() - oneHour),
  ]);
  if (carResult.error || countResult.error) throw carResult.error || countResult.error;
  const car = carResult.data;
  if (!car) return "unavailable";
  if ((countResult.count ?? 0) >= 25) return "rate-limited";

  const title = [car.year, car.make, car.model].filter(Boolean).join(" ").replace(/[\r\n]/g, " ").slice(0, 140);
  const token = randomBytes(32).toString("base64url");
  const link = `${shareSite}/car-share/${token}`;
  const inserted = await client.from("car_introductions").insert({
    id, car_id: carId, created_by: staffId, recipient_email: recipient, car: { title, channel: "registry-share-v1", noteHash: tokenHash(note) }, photos: [],
    car_updated_at: Number(car.updated_at), state: "sending", token_hash: tokenHash(token), created_at: Date.now(), expires_at: noScheduledExpiry,
  });
  if (inserted.error?.code === "23505") return "unconfirmed";
  if (inserted.error) throw inserted.error;

  // Never share seller information or internal records in the message.
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST", signal: AbortSignal.timeout(12000),
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", ...shareIdempotencyHeader(id) },
      body: JSON.stringify({
        from, to: [recipient], reply_to: senderEmail,
        subject: `A car from the Motorcar Society: ${title}`,
        text: `The Motorcar Society thought you might like to see this ${title}.\n\n${note ? `A note from the sender:\n${note}\n\n` : ""}Open your private link:\n${link}\n\nThis link opens only this car. On the page, choose Interested to keep it active or Not interested to close it. You can also leave without responding.\n\nMotorcar Society Private Registry`,
      }),
    });
    if (!response.ok) {
      if (response.status >= 500) {
        await client.from("car_introductions").update({ state: "unknown" }).eq("id", id).eq("state", "sending");
        return "unconfirmed";
      }
      await client.from("car_introductions").update({ state: "draft", revoked_at: Date.now() }).eq("id", id).eq("state", "sending");
      return "failed";
    }
    const { id: providerId } = await response.json() as { id?: string };
    const saved = await client.from("car_introductions").update({ state: "sent", provider_id: providerId ?? null }).eq("id", id).eq("state", "sending");
    if (saved.error) throw saved.error;
    return "sent";
  } catch {
    // Delivery might have been accepted. Don't send a second message blindly.
    await client.from("car_introductions").update({ state: "unknown" }).eq("id", id).eq("state", "sending");
    return "unconfirmed";
  }
}

export async function openCarShare(token: string, includeHero = true) {
  if (!shareTokenPattern.test(token)) return null;
  const client = db();
  const row = await client.from("car_introductions").select("id,car_id,buyer_response,car")
    .eq("token_hash", tokenHash(token)).in("state", ["sent", "unknown"]).is("revoked_at", null).gt("expires_at", Date.now()).maybeSingle();
  if (row.error || !row.data || row.data.car?.channel !== "registry-share-v1" || row.data.buyer_response === "no") return null;
  const result = await client.from("cars").select("id,year,make,model,short_description,status,visibility").eq("id", row.data.car_id).maybeSingle();
  if (result.error || !result.data) return null;
  const hero = includeHero ? await client.from("car_files").select("id").eq("car_id", row.data.car_id).eq("category", "hero").order("created_at", { ascending: false }).limit(1).maybeSingle() : null;
  return { id: row.data.id as string, response: row.data.buyer_response as "yes" | null, car: { id: result.data.id, year: result.data.year, make: result.data.make, model: result.data.model, short_description: canPreviewRegistryCar(result.data) ? result.data.short_description : "" }, heroId: hero?.data?.id as string | undefined };
}

export async function respondToCarShare(token: string, decision: "yes" | "no") {
  const open = await openCarShare(token, false);
  if (!open) return "inactive";
  const now = Date.now();
  const { data, error } = await db().from("car_introductions").update({
    buyer_response: decision, buyer_responded_at: now, ...(decision === "no" ? { revoked_at: now } : {}),
  }).eq("id", open.id).eq("token_hash", tokenHash(token)).in("state", ["sent", "unknown"]).is("revoked_at", null).gt("expires_at", now).select("id").maybeSingle();
  if (error) return "failed";
  return data ? decision : "inactive";
}
