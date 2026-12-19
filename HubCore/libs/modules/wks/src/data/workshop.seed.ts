import type { Faker } from '@faker-js/faker';
import type { PrismaService } from '@plt/db';

export const SKILLS = [
  { code: 'general', name: 'General maintenance' },
  { code: 'engine', name: 'Engine' },
  { code: 'brakes', name: 'Brakes' },
  { code: 'tyres', name: 'Tyres' },
  { code: 'ev_high_voltage', name: 'EV high-voltage systems' },
] as const;

export interface WorkshopSeedOptions {
  /** Dealerships to staff, with skills that nobody there may have (demo of `sch.no_qualified_technician`). */
  dealerships: Array<{ id: string; withoutSkills?: string[] }>;
}

/** What the workshop seed created, for seeds that build on it (ids and the facts booking needs). */
export interface SeededWorkshop {
  technicians: Array<{ id: string; dealershipId: string; skills: string[] }>;
  serviceBays: Array<{ id: string; dealershipId: string }>;
}

/**
 * Seeds skills, then per dealership 4–6 technicians with 1–3 skills and 3–4 bays (docs/modules/wks, "Seed data").
 * Every dealership gets at least one technician per allowed skill, so each offered service can be booked.
 */
export async function seedWorkshop(
  prisma: PrismaService,
  faker: Faker,
  nextId: () => string,
  options: WorkshopSeedOptions,
): Promise<SeededWorkshop> {
  const seeded: SeededWorkshop = { technicians: [], serviceBays: [] };
  const skillIds = new Map<string, string>();
  for (const s of SKILLS) {
    const row = await prisma.wksSkill.create({ data: { id: nextId(), code: s.code, name: s.name } });
    skillIds.set(s.code, row.id);
  }

  for (const dealership of options.dealerships) {
    const allowed = SKILLS.map((s) => s.code).filter((c) => !dealership.withoutSkills?.includes(c));
    const count = faker.number.int({ min: 4, max: 6 });
    for (let i = 0; i < count; i++) {
      // The first technicians cover every allowed skill once; the rest get 1–3 random skills.
      const guaranteed = allowed[i] ? [allowed[i]!] : [];
      const extra = faker.helpers.arrayElements(allowed, { min: guaranteed.length ? 0 : 1, max: 2 });
      const skills = [...new Set([...guaranteed, ...extra])];
      const id = nextId();
      seeded.technicians.push({ id, dealershipId: dealership.id, skills });
      await prisma.wksTechnician.create({
        data: {
          id,
          dealershipId: dealership.id,
          name: faker.person.fullName(),
          skills: { create: skills.map((code) => ({ skillId: skillIds.get(code)! })) },
        },
      });
    }
    const bays = faker.number.int({ min: 3, max: 4 });
    for (let b = 1; b <= bays; b++) {
      const id = nextId();
      seeded.serviceBays.push({ id, dealershipId: dealership.id });
      await prisma.wksServiceBay.create({ data: { id, dealershipId: dealership.id, name: `Bay ${b}` } });
    }
  }
  return seeded;
}
