import { en, Faker } from '@faker-js/faker';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { PrismaService } from '@plt/db';
import { createTestApp, startTestDb, type TestDb } from '@plt/testing';
import { v7 as uuidv7 } from 'uuid';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CusModule, CustomerService } from '../src/index.js';
import { seedCustomers } from '../src/data/customer.seed.js';

describe('cus (PostgreSQL)', () => {
  let db: TestDb;
  let app: NestFastifyApplication;
  let prisma: PrismaService;

  beforeAll(async () => {
    db = await startTestDb();
    app = await createTestApp(db.appUrl, [CusModule]);
    prisma = app.get(PrismaService);
    const faker = new Faker({ locale: [en] });
    faker.seed(11);
    await seedCustomers(prisma, faker, uuidv7, 5);
  });

  afterAll(async () => {
    await app?.close();
    await db?.stop();
  });

  it('BR-CUS-02 the customer list carries id and name only', async () => {
    const res = await app.inject({ method: 'GET', url: '/v1/cus/customers?limit=3' });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.items).toHaveLength(3);
    for (const c of body.items) expect(Object.keys(c).sort()).toEqual(['id', 'name']);
    expect(body.page.next).toEqual(expect.any(String));
  });

  it('returns one customer with contact details', async () => {
    const customer = await prisma.cusCustomer.findFirstOrThrow({ orderBy: { id: 'asc' } });
    const res = await app.inject({ method: 'GET', url: `/v1/cus/customers/${customer.id}` });
    expect(res.json()).toEqual({ id: customer.id, name: customer.name, email: customer.email, phone: customer.phone });
  });

  it('BR-CUS-02 vehicle lists show vinLast4, never the full VIN', async () => {
    const vehicle = await prisma.cusVehicle.findFirstOrThrow();
    const res = await app.inject({ method: 'GET', url: `/v1/cus/customers/${vehicle.customerId}/vehicles` });
    expect(res.statusCode).toBe(200);
    const item = res.json().items.find((v: { id: string }) => v.id === vehicle.id);
    expect(item).toMatchObject({ make: vehicle.make, model: vehicle.model, vinLast4: vehicle.vin.slice(-4) });
    expect(res.body).not.toContain(vehicle.vin);
  });

  it('answers 404 for the vehicles of an unknown customer', async () => {
    const id = uuidv7();
    const res = await app.inject({ method: 'GET', url: `/v1/cus/customers/${id}/vehicles` });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toMatchObject({ code: 'core.not_found', params: { resource: 'customer', id } });
  });

  it('BR-CUS-01 BR-CUS-02 tells sch who owns a vehicle and whether a customer exists, with ids only', async () => {
    const service = app.get(CustomerService);
    const [a] = await prisma.cusVehicle.findMany({ take: 1 });
    expect(await service.vehicleOwner(a!.id)).toEqual({ vehicleId: a!.id, customerId: a!.customerId });
    expect(await service.vehicleOwner(uuidv7())).toBeNull();
    expect(await service.exists(a!.customerId)).toBe(true);
    expect(await service.exists(uuidv7())).toBe(false);
  });
});
