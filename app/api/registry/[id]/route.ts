import { canSendCarShare } from "@/lib/registry-share";
import { canViewRegistryCar } from "@/lib/registry-access";
import { redactRegistryVin } from "@/lib/registry-vin";
import { and, asc, eq, inArray } from "drizzle-orm";

import { getDb } from "@/db";
import { carFiles, cars } from "@/db/schema";
import { getAuthenticatedUser, getOrCreateAccount, serverError, unauthorized } from "../../_lib";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(request: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    if (!getAuthenticatedUser(request)) return unauthorized();
    const account = getAuthenticatedUser(request) ? await getOrCreateAccount(request) : null;
    const staff = account?.status === "approved" && (account.role === "admin" || account.role === "barnaby");
    const member = account?.status === "approved" && account.role === "member";
    const canSeeSensitive = staff || member;
    const [car] = await getDb().select().from(cars).where(eq(cars.id, id)).limit(1);
    if (!car) return Response.json({ error: "Vehicle not found." }, { status: 404 });
    const visible = canViewRegistryCar(car, staff, Boolean(member));
    if (!visible) return Response.json({ error: "This vehicle is not available to your account." }, { status: 403 });

    const photos = await getDb().select({ id: carFiles.id, filename: carFiles.filename, category: carFiles.category, createdAt: carFiles.createdAt })
      .from(carFiles)
      .where(and(eq(carFiles.carId, id), inArray(carFiles.category, ["hero", "photos"])))
      .orderBy(asc(carFiles.sortOrder), asc(carFiles.createdAt));
    const videos = await getDb().select({ id: carFiles.id, filename: carFiles.filename, storageKey: carFiles.storageKey, contentType: carFiles.contentType })
      .from(carFiles)
      .where(and(eq(carFiles.carId, id), eq(carFiles.category, "video")))
      .orderBy(asc(carFiles.createdAt));

    const orderedPhotos = photos.sort((a, b) => Number(b.category === "hero") - Number(a.category === "hero") || (a.category === "hero" && b.category === "hero" ? b.createdAt - a.createdAt : 0));
    const visiblePhotos = orderedPhotos;
    const visibleText = (value: string) => staff ? value : redactRegistryVin(value, car.vin);
    return Response.json({
      car: {
        id: car.id,
        year: visibleText(car.year),
        make: visibleText(car.make),
        model: visibleText(car.model),
        location: canSeeSensitive ? visibleText(car.location) : "",
        expectedPrice: canSeeSensitive ? visibleText(car.expectedPrice) : "",
        notes: staff ? car.notes : "",
        exteriorColor: visibleText(car.exteriorColor),
        interiorColor: visibleText(car.interiorColor),
        mileage: visibleText(car.mileage),
        bodyStyle: visibleText(car.bodyStyle),
        engine: visibleText(car.engine),
        transmission: visibleText(car.transmission),
        drivetrain: visibleText(car.drivetrain),
        registryId: staff ? car.registryId : "",
        category: visibleText(car.category),
        shortDescription: visibleText(car.shortDescription),
        overview: visibleText(car.overview),
        highlights: visibleText(car.highlights),
        conditionSummary: visibleText(car.conditionSummary),
        provenance: visibleText(car.provenance),
        restorationSummary: visibleText(car.restorationSummary),
        visibility: car.visibility,
        status: car.status,
      },
      photos: visiblePhotos.map((photo) => ({ id: photo.id, filename: staff ? photo.filename : "Vehicle photo", url: `/api/registry/${id}/photos/${photo.id}` })),
      totalPhotoCount: orderedPhotos.length,
      lockedPhotoCount: Math.max(0, orderedPhotos.length - visiblePhotos.length),
      videos: canSeeSensitive ? videos.map((video) => ({ id: video.id, filename: staff ? video.filename : "Vehicle video", url: video.contentType === "video/youtube" ? video.storageKey : `/api/registry/${id}/photos/${video.id}`, provider: video.contentType === "video/youtube" ? "youtube" : "upload" })) : [],
      access: staff ? "staff" : "member",
      canSendShare: canSendCarShare(account),
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return serverError(error, "The vehicle details could not be loaded.");
  }
}
