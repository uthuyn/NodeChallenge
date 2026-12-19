import { en, Faker } from '@faker-js/faker';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { PrismaService } from '@plt/db';
import { createTestApp, startTestDb, type TestDb } from '@plt/testing';
import { v7 as uuidv7 } from 'uuid';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WksModule, WorkshopService } from '../src/index.js';
import { seedWorkshop } from '../src/data/workshop.seed.js';

describe('wks (PostgreSQL)', () => {
  let db: TestDb;
  let app: NestFastifyApplication;
  let prisma: PrismaService;
  const london = uuidv7();
  const newYork = uuidv7();

  beforeAll(async () => {
    db = await startTestDb();
    app = await createTestApp(db.appUrl, [WksModule]);
    prisma = app.get(PrismaService);
    // wks_technician / wks_service_bay reference dlr_dealership (cross-module foreign key, D-24).
    // Test fixture only: module code never writes another module's tables.
    for (const [id, code, timeZone] of [
      [london, 'LDN-T', 'Europe/London'],
      [newYork, 'NYC-T', 'America/New_York'],
    ] as const) {
      await prisma.dlrDealership.create({ data: { id, code, name: code, timeZone, openingHours: {} } });
    }
    const faker = new Faker({ locale: [en] });
    faker.seed(7);
    await seedWorkshop(prisma, faker, uuidv7, {
      dealerships: [{ id: london }, { id: newYork, withoutSkills: ['ev_high_voltage'] }],
    });
  });

  afterAll(async () => {
    await app?.close();
    await db?.stop();
  });

  it('lists active qualified technicians of a dealership ordered by id (BR-SCH-07 depends on the order)', async () => {
    const service = app.get(WorkshopService);
    const engine = await service.qualifiedTechnicians(london, 'engine');
    expect(engine.length).toBeGreaterThan(0);
    expect(engine.every((t) => t.dealershipId === london && t.isActive && t.skills.includes('engine'))).toBe(true);
    expect(engine.map((t) => t.id)).toEqual([...engine.map((t) => t.id)].sort());
  });

  it('never returns inactive technicians or bays to booking', async () => {
    const service = app.get(WorkshopService);
    const [first] = await service.qualifiedTechnicians(london, 'engine');
    const [bay] = await service.serviceBays(london);
    await prisma.wksTechnician.update({ where: { id: first!.id }, data: { isActive: false } });
    await prisma.wksServiceBay.update({ where: { id: bay!.id }, data: { isActive: false } });
    expect((await service.qualifiedTechnicians(london, 'engine')).map((t) => t.id)).not.toContain(first!.id);
    expect((await service.serviceBays(london)).map((b) => b.id)).not.toContain(bay!.id);
    await prisma.wksTechnician.update({ where: { id: first!.id }, data: { isActive: true } });
    await prisma.wksServiceBay.update({ where: { id: bay!.id }, data: { isActive: true } });
  });

  it('seeds a dealership where nobody holds a skill (demo of sch.no_qualified_technician)', async () => {
    const service = app.get(WorkshopService);
    expect(await service.qualifiedTechnicians(newYork, 'ev_high_voltage')).toEqual([]);
    expect((await service.qualifiedTechnicians(london, 'ev_high_voltage')).length).toBeGreaterThan(0);
  });

  it('GET /v1/wks/technicians filters by dealership and skill', async () => {
    const res = await app.inject({ method: 'GET', url: `/v1/wks/technicians?dealershipId=${london}&skillCode=brakes` });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.items.length).toBeGreaterThan(0);
    for (const t of body.items) {
      expect(Object.keys(t).sort()).toEqual(['id', 'isActive', 'name', 'skills']);
      expect(t.skills).toContain('brakes');
    }
    expect(body.page).toEqual({ limit: 20, next: null });
  });

  it('GET /v1/wks/service-bays pages through the bays of a dealership', async () => {
    const res = await app.inject({ method: 'GET', url: `/v1/wks/service-bays?dealershipId=${london}&limit=2` });
    const body = res.json();
    expect(body.items).toHaveLength(2);
    const next = await app.inject({
      method: 'GET',
      url: `/v1/wks/service-bays?dealershipId=${london}&limit=2&cursor=${body.page.next}`,
    });
    expect(next.json().items.length).toBeGreaterThan(0);
    expect(next.json().items[0].id > body.items[1].id).toBe(true);
  });

  it('D-24 a technician must belong to an existing dealership, and a dealership in use cannot be deleted', async () => {
    await expect(prisma.wksTechnician.create({ data: { dealershipId: uuidv7(), name: 'Nobody' } })).rejects.toThrow(
      /wks_technician_dealership_id_fkey/,
    );
    await expect(prisma.dlrDealership.delete({ where: { id: london } })).rejects.toThrow(/fkey/);
  });

  it('requires dealershipId', async () => {
    const res = await app.inject({ method: 'GET', url: '/v1/wks/technicians' });
    expect(res.statusCode).toBe(400);
    expect(res.json().details).toEqual([expect.objectContaining({ field: 'dealershipId', rule: 'required' })]);
  });

  it('looks up many technicians and bays by id in one call each, leaving unknown ids out', async () => {
    const service = app.get(WorkshopService);
    const staff = [
      ...(await service.qualifiedTechnicians(london, 'engine')),
      ...(await service.qualifiedTechnicians(newYork, 'tyres')),
    ];
    const bays = [...(await service.serviceBays(london)), ...(await service.serviceBays(newYork))];
    const unknown = uuidv7();

    const found = await service.techniciansByIds([...staff.map((t) => t.id), staff[0]!.id, unknown]);
    expect(found.map((t) => t.id).sort()).toEqual([...new Set(staff.map((t) => t.id))].sort());
    // Same shape as the single lookup, skills included.
    expect(found.find((t) => t.id === staff[0]!.id)).toEqual(await service.technician(staff[0]!.id));

    const foundBays = await service.serviceBaysByIds([...bays.map((b) => b.id), unknown]);
    expect(foundBays.map((b) => b.id).sort()).toEqual(bays.map((b) => b.id).sort());
    expect(await service.techniciansByIds([])).toEqual([]);
    expect(await service.serviceBaysByIds([])).toEqual([]);
  });
});
