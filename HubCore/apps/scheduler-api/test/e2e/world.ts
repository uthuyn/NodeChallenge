/**
 * A small, fully known world for the booking e2e tests (synthetic data only): one London dealership with three
 * technicians and two bays, ids in creation order (UUIDv7), so BR-SCH-07's "first by id" is predictable.
 */
import { faker } from '@faker-js/faker';
import { CatModule } from '@mod/cat';
import { CusModule } from '@mod/cus';
import { DlrModule } from '@mod/dlr';
import { SchModule } from '@mod/sch';
import { WksModule } from '@mod/wks';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { PrismaService } from '@plt/db';
import { createTestApp, startTestDb, type TestDb } from '@plt/testing';
import { FixedClock } from '@plt/time';
import { v7 as uuidv7 } from 'uuid';

/** Monday 4 January 2027, 06:00 UTC. */
export const NOW = '2027-01-04T06:00:00Z';

const WEEK = {
  mon: { open: '08:00', close: '18:00' },
  tue: { open: '08:00', close: '18:00' },
  wed: { open: '08:00', close: '18:00' },
  thu: { open: '08:00', close: '18:00' },
  fri: { open: '08:00', close: '18:00' },
  sat: { open: '09:00', close: '13:00' },
  sun: null,
};

export interface World {
  dealershipId: string;
  otherDealershipId: string;
  /** engine; engine + tyres; tyres. */
  technicians: [string, string, string];
  otherDealershipTechnicianId: string;
  otherDealershipBayId: string;
  bays: [string, string];
  /** Full service: 90 min, engine. */
  fullServiceId: string;
  /** EV battery check: 60 min, ev_high_voltage (nobody has it). */
  evCheckId: string;
  customers: [string, string, string];
  /** vehicles[i] belongs to customers[i]. */
  vehicles: [string, string, string];
}

export async function createWorld(prisma: PrismaService): Promise<World> {
  const id = () => uuidv7();
  const dealership = async (code: string) =>
    (
      await prisma.dlrDealership.create({
        data: {
          id: id(),
          code,
          name: `${faker.location.city()} Motors`,
          timeZone: 'Europe/London',
          openingHours: WEEK,
        },
      })
    ).id;
  const dealershipId = await dealership('E2E-01');
  const otherDealershipId = await dealership('E2E-02');

  for (const code of ['engine', 'tyres', 'ev_high_voltage']) {
    await prisma.wksSkill.create({ data: { id: id(), code, name: code } });
  }
  const skillId = async (code: string) => (await prisma.wksSkill.findUniqueOrThrow({ where: { code } })).id;
  const technician = async (dealer: string, skills: string[]) => {
    const t = await prisma.wksTechnician.create({
      data: { id: id(), dealershipId: dealer, name: faker.person.fullName() },
    });
    for (const s of skills) {
      await prisma.wksTechnicianSkill.create({ data: { technicianId: t.id, skillId: await skillId(s) } });
    }
    return t.id;
  };
  const technicians: World['technicians'] = [
    await technician(dealershipId, ['engine']),
    await technician(dealershipId, ['engine', 'tyres']),
    await technician(dealershipId, ['tyres']),
  ];
  const otherDealershipTechnicianId = await technician(otherDealershipId, ['engine']);
  const bay = async (name: string, dealer = dealershipId) =>
    (await prisma.wksServiceBay.create({ data: { id: id(), dealershipId: dealer, name } })).id;
  const bays: World['bays'] = [await bay('Bay 1'), await bay('Bay 2')];
  const otherDealershipBayId = await bay('Bay 1', otherDealershipId);

  const serviceType = async (code: string, durationMinutes: number, requiredSkillCode: string) =>
    (
      await prisma.catServiceType.create({
        data: { id: id(), code, name: code, durationMinutes, requiredSkillCode },
      })
    ).id;
  const fullServiceId = await serviceType('full_service', 90, 'engine');
  const evCheckId = await serviceType('ev_check', 60, 'ev_high_voltage');

  const customer = async () => {
    const c = await prisma.cusCustomer.create({
      data: {
        id: id(),
        name: faker.person.fullName(),
        email: faker.internet.email({ provider: 'example.com' }),
        phone: '+447700900' + faker.string.numeric(3),
      },
    });
    const v = await prisma.cusVehicle.create({
      data: {
        id: id(),
        customerId: c.id,
        vin: faker.vehicle.vin(),
        make: faker.vehicle.manufacturer(),
        model: faker.vehicle.model(),
        year: 2020,
        registration: faker.string.alphanumeric({ length: 7, casing: 'upper' }),
      },
    });
    return [c.id, v.id] as const;
  };
  const [c1, v1] = await customer();
  const [c2, v2] = await customer();
  const [c3, v3] = await customer();

  return {
    dealershipId,
    otherDealershipId,
    technicians,
    otherDealershipTechnicianId,
    otherDealershipBayId,
    bays,
    fullServiceId,
    evCheckId,
    customers: [c1, c2, c3],
    vehicles: [v1, v2, v3],
  };
}

export interface Harness {
  app: NestFastifyApplication;
  prisma: PrismaService;
  clock: FixedClock;
  world: World;
  db: TestDb;
  close(): Promise<void>;
}

export async function startHarness(): Promise<Harness> {
  const db = await startTestDb();
  const clock = new FixedClock(new Date(NOW));
  const app = await createTestApp(db.appUrl, [DlrModule, WksModule, CatModule, CusModule, SchModule], { clock });
  const prisma = app.get(PrismaService);
  const world = await createWorld(prisma);
  return {
    app,
    prisma,
    clock,
    world,
    db,
    close: async () => {
      await app.close();
      await db.stop();
    },
  };
}

/** A booking body for the world's first customer and a full service; `start` in UTC (London = UTC in January). */
export const booking = (w: World, start: string, extra: Record<string, unknown> = {}) => ({
  dealershipId: w.dealershipId,
  customerId: w.customers[0],
  vehicleId: w.vehicles[0],
  serviceTypeId: w.fullServiceId,
  start,
  ...extra,
});

/**
 * A confirm body (D-41: confirm requires the pair): technician 1 and bay 1, the pair a preview of an empty day
 * proposes for a full service (BR-SCH-07). `extra` may name another pair.
 */
export const pinned = (w: World, start: string, extra: Record<string, unknown> = {}) =>
  booking(w, start, { technicianId: w.technicians[0], serviceBayId: w.bays[0], ...extra });

export const confirm = (app: NestFastifyApplication, body: object, key: string = uuidv7()) =>
  app.inject({ method: 'POST', url: '/v1/sch/appointments', headers: { 'idempotency-key': key }, payload: body });

export const preview = (app: NestFastifyApplication, body: object) =>
  app.inject({ method: 'POST', url: '/v1/sch/appointments:preview', payload: body });
