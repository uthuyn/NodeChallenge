import type { PrismaService } from '@plt/db';

export const SEED_SERVICE_TYPES = [
  { code: 'oil_change', name: 'Oil change', durationMinutes: 30, requiredSkillCode: 'general' },
  { code: 'tyre_change', name: 'Tyre change', durationMinutes: 45, requiredSkillCode: 'tyres' },
  { code: 'brake_pads', name: 'Brake pads', durationMinutes: 60, requiredSkillCode: 'brakes' },
  { code: 'full_service', name: 'Full service', durationMinutes: 90, requiredSkillCode: 'engine' },
  { code: 'ev_battery_check', name: 'EV battery check', durationMinutes: 120, requiredSkillCode: 'ev_high_voltage' },
] as const;

/** Seeds the service catalogue (docs/modules/cat, "Seed data"). */
export async function seedCatalog(
  prisma: PrismaService,
  nextId: () => string,
): Promise<Array<(typeof SEED_SERVICE_TYPES)[number] & { id: string }>> {
  const seeded = [];
  for (const s of SEED_SERVICE_TYPES) {
    const id = nextId();
    await prisma.catServiceType.create({ data: { id, ...s } });
    seeded.push({ id, ...s });
  }
  return seeded;
}
