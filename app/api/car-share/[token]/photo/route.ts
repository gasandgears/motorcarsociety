import { and, eq } from "drizzle-orm";
import sharp from "sharp";
import { getDb } from "@/db";
import { carFiles } from "@/db/schema";
import { getBucket } from "@/app/api/_lib";
import { openCarShare } from "@/lib/registry-share";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "X-Robots-Tag": "noindex, nofollow", "Referrer-Policy": "no-referrer" };
export async function GET(_: Request, { params }: { params: Promise<{ token: string }> }) {
  try {
    const share = await openCarShare((await params).token);
    if (!share?.heroId) return new Response(null, { status: 404, headers });
    const [photo] = await getDb().select({ storageKey: carFiles.storageKey, contentType: carFiles.contentType }).from(carFiles)
      .where(and(eq(carFiles.id, share.heroId), eq(carFiles.carId, share.car.id), eq(carFiles.category, "hero"))).limit(1);
    if (!photo || !["image/jpeg", "image/png", "image/webp"].includes(photo.contentType)) return new Response(null, { status: 404, headers });
    const object = await getBucket().get(photo.storageKey);
    if (!object) return new Response(null, { status: 404, headers });
    const source = Buffer.from(await new Response(object.body).arrayBuffer());
    const jpeg = await sharp(source).rotate().resize({ width: 1600, height: 1200, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 86 }).toBuffer();
    return new Response(new Uint8Array(jpeg), { headers: { ...headers, "Content-Type": "image/jpeg" } });
  } catch { return new Response(null, { status: 404, headers }); }
}
