import { redactRegistryVin } from "./registry-vin";

type RegistryAccessCar = { status: string; visibility: string };

// Released cars may advertise a minimal teaser. Intake and unknown states fail closed.
export function canPreviewRegistryCar(car: RegistryAccessCar): boolean {
  return car.status === "released" && ["public", "members", "private"].includes(car.visibility);
}

// Every approved member may view released listing details, including Private Match.
export function canViewRegistryCar(car: RegistryAccessCar, staff: boolean, member: boolean): boolean {
  return staff || (member && canPreviewRegistryCar(car));
}

export function registryTeaser(car: { id: string; year: string; make: string; model: string; category: string; vin?: string }, heroImageUrl?: string) {
  return { id: car.id, year: redactRegistryVin(car.year, car.vin), make: redactRegistryVin(car.make, car.vin), model: redactRegistryVin(car.model, car.vin), category: redactRegistryVin(car.category, car.vin), heroImageUrl };
}
