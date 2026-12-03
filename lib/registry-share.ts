import { createHash, randomBytes } from "node:crypto";
import { db } from "@/app/api/_lib";
import { canPreviewRegistryCar } from "@/lib/registry-access";
import { redactRegistryVin } from "@/lib/registry-vin";
import { formatRegistryShareEmail } from "@/lib/registry-share-email";

export const shareSite = "https://www.collectorlegacy.com";
const oneHour = 60 * 60 * 1000;
// A share remains live unless declined or the listing is withdrawn.
const noScheduledExpiry = Date.UTC(9999, 11, 31);
export const shareTokenPattern = /^[A-Za-z0-9_-]{43}$/;
export const shareIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function canSendCarShare(account: { email: string; role: string; status: string } | null) {
  return account?.status === "approved" && account.role === "admin";
}

export function canManageCarShareVin(account: { email: string; role: string; status: string } | null) {
  return canSendCarShare(account) && ["bbforcars@gmail.com", "deank@kirklanddigital.com"].includes(account?.email.trim().toLowerCase() ?? "");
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
const vinFingerprint = (vin: string) => tokenHash(vin.trim().toUpperCase());
const usableVin = (value: unknown) => typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9 -]{3,31}$/.test(value.trim()) && /\d/.test(value) ? value.trim() : "";
const shareIdempotencyHeader = (id: string) => ({ "Idempotency-Key": `registry-share-${id}` });

export async function createCarShare(id: string, carId: string, recipient: string, staffId: string, senderEmail: string, note = "", includeReviewedPhoto = false) {
  const client = db();
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.INQUIRY_EMAIL_FROM;
  if (!apiKey || !from) return "unconfigured";

  const prior = await client.from("car_introductions").select("state,car_id,recipient_email,created_by,car").eq("id", id).maybeSingle();
  if (prior.error) throw prior.error;
  if (prior.data) {
    if (prior.data.created_by !== staffId || prior.data.car_id !== carId || prior.data.recipient_email !== recipient) return "invalid";
    if ((prior.data.car?.noteHash ?? tokenHash("")) !== tokenHash(note) || Boolean(prior.data.car?.photoReviewed) !== includeReviewedPhoto) return "invalid";
    return prior.data.state === "sent" ? "sent" : "unconfirmed";
  }

  const [carResult, countResult] = await Promise.all([
    client.from("cars").select("id,year,make,model,vin,status,visibility,updated_at").eq("id", carId).maybeSingle(),
    client.from("car_introductions").select("id", { count: "exact", head: true }).eq("created_by", staffId).gte("created_at", Date.now() - oneHour),
  ]);
  if (carResult.error || countResult.error) throw carResult.error || countResult.error;
  const car = carResult.data;
  if (!car) return "unavailable";
  if ((countResult.count ?? 0) >= 25) return "rate-limited";

  const title = (redactRegistryVin([car.year, car.make, car.model].filter(Boolean).join(" "), car.vin) || "Registry vehicle").replace(/[\r\n]/g, " ").slice(0, 140);
  const safeNote = redactRegistryVin(note, car.vin);
  const reviewedHero = includeReviewedPhoto ? await client.from("car_files").select("id").eq("car_id", carId).eq("category", "hero").order("created_at", { ascending: false }).limit(1).maybeSingle() : null;
  if (reviewedHero?.error) throw reviewedHero.error;
  if (includeReviewedPhoto && !reviewedHero?.data?.id) return "photo-missing";
  const token = randomBytes(32).toString("base64url");
  const link = `${shareSite}/car-share/${token}`;
  const inserted = await client.from("car_introductions").insert({
    id, car_id: carId, created_by: staffId, recipient_email: recipient, car: { title, channel: "registry-share-v1", noteHash: tokenHash(note), photoReviewed: includeReviewedPhoto, ...(reviewedHero?.data?.id ? { reviewedHeroId: reviewedHero.data.id } : {}) }, photos: [],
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
        ...formatRegistryShareEmail({ title, note: safeNote, link }),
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
  const result = await client.from("cars").select("id,year,make,model,vin,short_description,exterior_color,body_style,status,visibility").eq("id", row.data.car_id).maybeSingle();
  if (result.error || !result.data) return null;
  const car = result.data;
  const clean = (field: string | null) => redactRegistryVin(field ?? "", car.vin);
  const vin = usableVin(car.vin);
  const canShowVin = row.data.buyer_response === "yes" && vin && row.data.car?.vinGrant?.fingerprint === vinFingerprint(vin);
  const hero = row.data.car?.reviewedHeroId;
  return {
    id: row.data.id as string, response: row.data.buyer_response as "yes" | null,
    car: { id: car.id, year: clean(car.year), make: clean(car.make), model: clean(car.model),
      short_description: canPreviewRegistryCar(car) ? clean(car.short_description) : "",
      exterior_color: clean(car.exterior_color), body_style: clean(car.body_style), vin: canShowVin ? vin : "" },
    heroId: includeHero && row.data.car?.photoReviewed === true && typeof hero === "string" && shareIdPattern.test(hero) ? hero : undefined,
  };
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

export async function listShareVinRecipients(carId: string) {
  const client = db();
  const now = Date.now();
  const [car, invites] = await Promise.all([
    client.from("cars").select("vin").eq("id", carId).maybeSingle(),
    client.from("car_introductions").select("id,recipient_email,buyer_responded_at,car")
      .eq("car_id", carId).eq("buyer_response", "yes").eq("car->>channel", "registry-share-v1")
      .in("state", ["sent", "unknown"]).is("revoked_at", null).gt("expires_at", now)
      .order("buyer_responded_at", { ascending: false }).limit(100),
  ]);
  if (car.error || invites.error) throw car.error || invites.error;
  if (!car.data) return null;
  const vin = usableVin(car.data.vin);
  const fingerprint = vin ? vinFingerprint(vin) : "";
  return { hasVin: Boolean(vin), recipients: (invites.data ?? []).map(row => ({
    id: row.id as string, email: row.recipient_email as string,
    vinShared: Boolean(vin && row.car?.vinGrant?.fingerprint === fingerprint),
  })) };
}

export async function setShareVinPermission(carId: string, shareId: string, allow: boolean, staffId: string) {
  const client = db();
  const now = Date.now();
  const target = () => client.from("car_introductions").select("id,car").eq("id", shareId)
    .eq("car_id", carId).eq("buyer_response", "yes").eq("car->>channel", "registry-share-v1")
    .in("state", ["sent", "unknown"]).is("revoked_at", null).gt("expires_at", now);
  const [car, matched] = await Promise.all([
    client.from("cars").select("vin").eq("id", carId).maybeSingle(),
    target().maybeSingle(),
  ]);
  if (car.error || matched.error) throw car.error || matched.error;
  if (!car.data || !matched.data || matched.data.car?.channel !== "registry-share-v1") return "inactive";
  const vin = usableVin(car.data.vin);
  if (allow && !vin) return "no-vin";
  const metadata = { ...matched.data.car };
  if (allow) metadata.vinGrant = { fingerprint: vinFingerprint(vin), grantedAt: now, grantedBy: staffId };
  else delete metadata.vinGrant;
  const { data, error } = await client.from("car_introductions").update({ car: metadata })
    .eq("id", shareId).eq("car_id", carId).eq("buyer_response", "yes")
    .in("state", ["sent", "unknown"]).is("revoked_at", null).gt("expires_at", now)
    .eq("car", JSON.stringify(matched.data.car)).select("id").maybeSingle();
  if (error) throw error;
  return data ? "saved" : "inactive";
}
