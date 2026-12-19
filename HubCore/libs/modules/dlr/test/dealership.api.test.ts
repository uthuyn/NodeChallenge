import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { PrismaService, seedId } from '@plt/db';
import { createTestApp, startTestDb, type TestDb } from '@plt/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DlrModule } from '../src/index.js';
import { seedDealerships } from '../src/data/dealership.seed.js';

describe('dlr HTTP API (PostgreSQL)', () => {
  let db: TestDb;
  let app: NestFastifyApplication;
  let seeded: Array<{ id: string; code: string }>;

  beforeAll(async () => {
    db = await startTestDb();
    app = await createTestApp(db.appUrl, [DlrModule]);
    let n = 0;
    seeded = await seedDealerships(app.get(PrismaService), () => seedId(n++, (c) => new Uint8Array(c).fill(n)));
  });

  afterAll(async () => {
    await app?.close();
    await db?.stop();
  });

  it('lists dealerships ordered by id with keyset paging', async () => {
    const first = await app.inject({ method: 'GET', url: '/v1/dlr/dealerships?limit=2' });
    expect(first.statusCode).toBe(200);
    const page1 = first.json();
    expect(page1.items).toHaveLength(2);
    expect(page1.page).toMatchObject({ limit: 2 });
    expect(page1.page.next).toEqual(expect.any(String));

    const second = await app.inject({ method: 'GET', url: `/v1/dlr/dealerships?limit=2&cursor=${page1.page.next}` });
    const page2 = second.json();
    expect(page2.items).toHaveLength(1);
    expect(page2.page.next).toBeNull();

    const ids = [...page1.items, ...page2.items].map((d: { id: string }) => d.id);
    expect(ids).toEqual(seeded.map((d) => d.id).sort());
  });

  it('returns one dealership with time zone and opening hours', async () => {
    const london = seeded.find((d) => d.code === 'LDN-01')!;
    const res = await app.inject({ method: 'GET', url: `/v1/dlr/dealerships/${london.id}` });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      id: london.id,
      code: 'LDN-01',
      timeZone: 'Europe/London',
      isActive: true,
      openingHours: { mon: { open: '08:00', close: '18:00' }, sun: null },
    });
  });

  it('answers 404 core.not_found as problem+json with a trace id', async () => {
    const id = '0193f1c2-7d4e-7a00-8000-000000000099';
    const res = await app.inject({
      method: 'GET',
      url: `/v1/dlr/dealerships/${id}`,
      headers: { 'x-request-id': 'trace-abc-123' },
    });
    expect(res.statusCode).toBe(404);
    expect(res.headers['content-type']).toContain('application/problem+json');
    expect(res.headers['x-request-id']).toBe('trace-abc-123');
    expect(res.json()).toEqual({
      code: 'core.not_found',
      message: 'dealership was not found.',
      params: { resource: 'dealership', id },
      traceId: 'trace-abc-123',
    });
  });

  it('rejects unknown query parameters and bad limits with core.invalid_input details', async () => {
    const res = await app.inject({ method: 'GET', url: '/v1/dlr/dealerships?limit=500&sort=name' });
    expect(res.statusCode).toBe(400);
    const body = res.json();
    expect(body.code).toBe('core.invalid_input');
    expect(body.details).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: 'limit', rule: 'max' }),
        expect.objectContaining({ field: 'sort', rule: 'unknown_field' }),
      ]),
    );
  });

  it('rejects a malformed id and a forged cursor', async () => {
    const badId = await app.inject({ method: 'GET', url: '/v1/dlr/dealerships/not-a-uuid' });
    expect(badId.statusCode).toBe(400);
    expect(badId.json().details[0]).toMatchObject({ rule: 'format' });

    const badCursor = await app.inject({ method: 'GET', url: '/v1/dlr/dealerships?cursor=bm9wZQ' });
    expect(badCursor.statusCode).toBe(400);
    expect(badCursor.json().details).toEqual([expect.objectContaining({ field: 'cursor', rule: 'format' })]);
  });

  it('replaces an unsafe X-Request-Id and answers unknown routes with core.not_found', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/v1/dlr/nothing-here',
      headers: { 'x-request-id': 'bad id\n' },
    });
    expect(res.statusCode).toBe(404);
    expect(res.json().code).toBe('core.not_found');
    expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('answers an unreadable JSON body with core.unreadable_request', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/v1/dlr/dealerships',
      headers: { 'content-type': 'application/json' },
      payload: '{"broken":',
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().code).toBe('core.unreadable_request');
  });
});
