import type { Vehicle } from '@/lib/api/generated/model';

/** `2021 Volkswagen Golf · B-HM 1021`; the VIN only as its last 4 characters (BR-CUS-02). */
export const describeVehicle = (v: Vehicle): string =>
  `${v.year} ${v.make} ${v.model} · ${v.registration ?? `VIN …${v.vinLast4}`}`;
