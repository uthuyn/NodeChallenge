/**
 * Races (ADR-0006): many confirms at the same moment. Requests run in parallel against the real database; the
 * advisory locks serialise them per technician and bay, and the exclusion constraints are the last guard.
 */
import { v7 as uuidv7 } from 'uuid';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { booking, confirm, type Harness, startHarness } from './world.js';

/** Requests fired at the same moment in each race: five times the database pool (DB_POOL_MAX 10), so most wait. */
const RACERS = 50;

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => h?.close());

describe('concurrent confirms', () => {
  it('BR-SCH-04 BR-SCH-05 BR-SCH-09 fifty confirms of one technician and bay: exactly one wins', async () => {
    const start = '2027-01-05T09:00:00Z';
    const ids = { technicianId: h.world.technicians[0], serviceBayId: h.world.bays[0] };
    const results = await Promise.all(
      Array.from({ length: RACERS }, () => confirm(h.app, booking(h.world, start, ids))),
    );
    const codes = results.map((r) => r.statusCode).sort();
    expect(codes).toEqual([201, ...Array<number>(RACERS - 1).fill(409)]);
    for (const loser of results.filter((r) => r.statusCode === 409)) {
      expect(loser.json()).toMatchObject({
        code: 'sch.resource_unavailable',
        params: { suggestion: { technicianId: h.world.technicians[1], serviceBayId: h.world.bays[1] } },
      });
    }
    expect(await h.prisma.schAppointment.count({ where: { startAt: new Date(start) } })).toBe(1);
  });

  it('BR-SCH-06 BR-SCH-07 fifty automatic confirms for two technicians and two bays: two win, never sharing one', async () => {
    const start = '2027-01-06T09:00:00Z';
    const results = await Promise.all(Array.from({ length: RACERS }, () => confirm(h.app, booking(h.world, start))));
    const won = results.filter((r) => r.statusCode === 201).map((r) => r.json());
    expect(won).toHaveLength(2);
    expect(new Set(won.map((a) => a.technician.id)).size).toBe(2);
    expect(new Set(won.map((a) => a.serviceBay.id)).size).toBe(2);
    for (const lost of results.filter((r) => r.statusCode !== 201)) {
      expect(lost.statusCode).toBe(409);
      expect(['sch.no_technician_free', 'sch.no_service_bay_free', 'sch.resource_unavailable']).toContain(
        lost.json().code,
      );
    }
    expect(await h.prisma.pltOutbox.count({ where: { aggregateId: { in: won.map((a) => a.id) } } })).toBe(2);
  });

  it('BR-SCH-10 one idempotency key sent fifty times at once books once', async () => {
    const key = uuidv7();
    const body = booking(h.world, '2027-01-07T09:00:00Z');
    const results = await Promise.all(Array.from({ length: RACERS }, () => confirm(h.app, body, key)));
    const created = results.filter((r) => r.statusCode === 201);
    expect(created.length).toBeGreaterThanOrEqual(1);
    expect(new Set(created.map((r) => r.json().id)).size).toBe(1);
    for (const other of results.filter((r) => r.statusCode !== 201)) {
      expect(other.statusCode).toBe(409);
      expect(other.json()).toMatchObject({ code: 'core.idempotency_request_in_progress' });
      expect(other.headers['retry-after']).toBe('1');
    }
    expect(await h.prisma.schAppointment.count({ where: { startAt: new Date('2027-01-07T09:00:00Z') } })).toBe(1);
  });
});
