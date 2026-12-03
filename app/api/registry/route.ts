import { canViewRegistryCar, registryTeaser } from "@/lib/registry-access";
import { redactRegistryVin } from "@/lib/registry-vin";
import { and, count, desc, eq, inArray, like, or, type SQL } from "drizzle-orm";

import { getDb } from "@/db";
import { carFiles, cars } from "@/db/schema";
import { getAuthenticatedUser, getOrCreateAccount, serverError } from "../_lib";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const account = getAuthenticatedUser(request) ? await getOrCreateAccount(request) : null;
    const staff = account?.status === "approved" && (account.role === "admin" || account.role === "barnaby");
    const approvedMember = account?.status === "approved" && account.role === "member";
    const canSeeSensitive = staff || approvedMember;
    const url = new URL(request.url);
    const search = (url.searchParams.get("search") || "").trim().slice(0, 100);
    const category = (url.searchParams.get("category") || "").trim().slice(0, 80);
    const page = Math.max(1, Number.parseInt(url.searchParams.get("page") || "1", 10) || 1);
    const pageSize = 12;
    const conditions: SQL[] = [];
    const visibilityFilter = staff ? undefined : and(eq(cars.status, "released"), inArray(cars.visibility, ["public", "members", "private"]));
    if (visibilityFilter) conditions.push(visibilityFilter);
    if (category && category !== "All") conditions.push(eq(cars.category, category));
    const db = getDb();
    if (search && staff) {
      const term = `%${search.replace(/[%_]/g, "")}%`;
      conditions.push(or(like(cars.year, term), like(cars.make, term), like(cars.model, term), ...(staff ? [like(cars.registryId, term)] : []))!);
    }
    if (search && !staff) {
      // Search the same redacted values returned by the listing, so a guessed
      // identifier cannot be confirmed by result counts or pagination.
      const candidates = await db.select({ id: cars.id, year: cars.year, make: cars.make, model: cars.model, vin: cars.vin })
        .from(cars).where(conditions.length ? and(...conditions) : undefined);
      const term = search.toLowerCase();
      conditions.push(inArray(cars.id, candidates.filter(({ year, make, model, vin }) =>
        [year, make, model].some((value) => redactRegistryVin(value, vin).toLowerCase().includes(term))
      ).map(({ id }) => id)));
    }
    const where = conditions.length ? and(...conditions) : undefined;
    const records = await db.select({
      id: cars.id,
      vin: cars.vin,
      year: cars.year,
      make: cars.make,
      model: cars.model,
      detail: cars.location,
      expectedPrice: cars.expectedPrice,
      visibility: cars.visibility,
      status: cars.status,
      category: cars.category,
      registryId: cars.registryId,
      updatedAt: cars.updatedAt,
    }).from(cars).where(where).orderBy(desc(cars.updatedAt)).limit(pageSize).offset((page - 1) * pageSize);
    const recordIds = records.map((record) => record.id);
    const imageFiles = recordIds.length ? await db.select({ id: carFiles.id, carId: carFiles.carId, category: carFiles.category, sortOrder: carFiles.sortOrder, createdAt: carFiles.createdAt }).from(carFiles).where(and(inArray(carFiles.carId, recordIds), eq(carFiles.category, "hero"))).orderBy(desc(carFiles.createdAt), desc(carFiles.sortOrder)) : [];
    const heroByCar = new Map<string, { id: string; category: string }>();
    imageFiles.forEach((file) => { if (file.category === "hero" && !heroByCar.has(file.carId)) heroByCar.set(file.carId, file); });
    const [totalRow] = await db.select({ value: count() }).from(cars).where(where);
    const categoryRows = await db.selectDistinct({ category: cars.category }).from(cars).where(visibilityFilter).orderBy(cars.category);
    const total = totalRow?.value || 0;
    return Response.json({ cars: records.map((record) => {
      const heroImageUrl = heroByCar.has(record.id) ? `/api/registry/${record.id}/photos/${heroByCar.get(record.id)!.id}` : undefined;
      if (!canViewRegistryCar(record, Boolean(staff), Boolean(approvedMember))) return registryTeaser(record, heroImageUrl);
      const { vin, ...listing } = record;
      if (staff) return { ...listing, heroImageUrl };
      return { ...listing, registryId: "", year: redactRegistryVin(listing.year, vin), make: redactRegistryVin(listing.make, vin), model: redactRegistryVin(listing.model, vin), category: redactRegistryVin(listing.category, vin), detail: canSeeSensitive ? redactRegistryVin(listing.detail, vin) : "", expectedPrice: canSeeSensitive ? redactRegistryVin(listing.expectedPrice, vin) : "", heroImageUrl };
    }), total, page, pageSize, pageCount: Math.max(1, Math.ceil(total / pageSize)), categories: categoryRows.map((row) => staff ? row.category : redactRegistryVin(row.category)).filter(Boolean), access: staff ? "staff" : approvedMember ? "member" : "public" }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return serverError(error, "The Registry is temporarily unavailable.");
  }
}
