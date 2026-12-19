import type { PrismaService } from '@plt/db';
import { type OpeningHours, openingHoursSchema, timeZoneSchema } from '../domain/dealership.js';

const WEEKLY: OpeningHours = {
  mon: { open: '08:00', close: '18:00' },
  tue: { open: '08:00', close: '18:00' },
  wed: { open: '08:00', close: '18:00' },
  thu: { open: '08:00', close: '18:00' },
  fri: { open: '08:00', close: '18:00' },
  sat: { open: '09:00', close: '13:00' },
  sun: null,
};

export const SEED_DEALERSHIPS = [
  { code: 'LDN-01', name: 'Hub Motors London', timeZone: 'Europe/London' },
  { code: 'BER-01', name: 'Hub Motors Berlin', timeZone: 'Europe/Berlin' },
  { code: 'NYC-01', name: 'Hub Motors New York', timeZone: 'America/New_York' },
] as const;

/** Extra dealerships for load tests: `LOAD-0001`… in the demo time zones, same weekly hours. */
const loadDealerships = (count: number) =>
  Array.from({ length: count }, (_, i) => ({
    code: `LOAD-${String(i + 1).padStart(4, '0')}`,
    name: `Hub Motors Load ${i + 1}`,
    timeZone: SEED_DEALERSHIPS[i % SEED_DEALERSHIPS.length]!.timeZone,
  }));

/**
 * Seeds the demo dealerships (docs/modules/dlr, "Seed data"), plus `extra` load-test dealerships after them (the demo
 * ones keep their ids). Validates BR-DLR-01 and the time zones first.
 */
export async function seedDealerships(
  prisma: PrismaService,
  nextId: () => string,
  extra = 0,
): Promise<Array<{ id: string; code: string }>> {
  const openingHours = openingHoursSchema.parse(WEEKLY);
  const created: Array<{ id: string; code: string }> = [];
  for (const d of [...SEED_DEALERSHIPS, ...loadDealerships(extra)]) {
    timeZoneSchema.parse(d.timeZone);
    const row = await prisma.dlrDealership.create({
      data: { id: nextId(), code: d.code, name: d.name, timeZone: d.timeZone, openingHours },
    });
    created.push({ id: row.id, code: row.code });
  }
  return created;
}
