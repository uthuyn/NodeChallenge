/**
 * Races (ADR-0006): many confirms at the same moment. Requests run in parallel against the real database; the
 * advisory locks serialise them per technician and bay, and the exclusion constraints are the last guard.
 */
import { v7 as uuidv7 } from 'uuid';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { confirm, type Harness, pinned, startHarness } from './world.js';

/** Requests fired at the same moment in each race: five times the database pool (DB_POOL_MAX 10), so most wait. */
const RACERS = 50;

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => h?.close());

describe('concurrent confirms', () => {
  it('BR-SCH-04 BR-SCH-05 BR-SCH-09 BR-SCH-10 fifty confirms of one technician and bay by two customers: one booking', async () => {
    const start = '2027-01-05T09:00:00Z';
    // Even racers are customer 1, odd ones customer 2, each with a new key: two different bookings, 25 copies each.
    const customer = (i: number) => ({ customerId: h.world.customers[i % 2], vehicleId: h.world.vehicles[i % 2] });
    const results = await Promise.all(
      Array.from({ length: RACERS }, (_, i) => confirm(h.app, pinned(h.world, start, customer(i)))),
    );
    expect(await h.prisma.schAppointment.count({ where: { startAt: new Date(start) } })).toBe(1);
    const won = results.filter((r) => r.statusCode === 201).map((r) => r.json());
    const lost = results.filter((r) => r.statusCode !== 201);
    // The winner's copies all get the one booking back (D-42); the other customer's are conflicts.
    expect(won).toHaveLength(RACERS / 2);
    expect(new Set(won.map((a) => a.id)).size).toBe(1);
    expect(lost).toHaveLength(RACERS / 2);
    for (const loser of lost) {
      expect(loser.statusCode).toBe(409);
      expect(loser.json()).toMatchObject({
        code: 'sch.resource_unavailable',
        params: { suggestion: { technicianId: h.world.technicians[1], serviceBayId: h.world.bays[1] } },
      });
    }
  });

  it('BR-SCH-06 fifty confirms over three overlapping technician/bay pairs: at most two win, never sharing one', async () => {
    const start = '2027-01-06T09:00:00Z';
    // A third of the racers each confirm pair 1, pair 2, or a mixed pair that overlaps both (technician 1, bay 2),
    // each pair for its own customer and car, so only technicians and bays compete.
    const pairs = [0, 1, 2].map((n) => ({
      technicianId: h.world.technicians[n === 1 ? 1 : 0],
      serviceBayId: h.world.bays[n === 0 ? 0 : 1],
      customerId: h.world.customers[n as 0 | 1 | 2],
      vehicleId: h.world.vehicles[n as 0 | 1 | 2],
    }));
    const results = await Promise.all(
      Array.from({ length: RACERS }, (_, i) => confirm(h.app, pinned(h.world, start, pairs[i % pairs.length]))),
    );
    // Copies of a winning request get its booking back (D-42), so count bookings, not 201s.
    const won = results.filter((r) => r.statusCode === 201).map((r) => r.json());
    const bookings = [...new Map(won.map((a) => [a.id, a])).values()];
    expect(bookings.length).toBeGreaterThanOrEqual(1);
    expect(bookings.length).toBeLessThanOrEqual(2);
    // Never sharing: as many distinct technicians and bays as bookings (the mixed pair wins only alone).
    expect(new Set(bookings.map((a) => a.technician.id)).size).toBe(bookings.length);
    expect(new Set(bookings.map((a) => a.serviceBay.id)).size).toBe(bookings.length);
    expect(await h.prisma.schAppointment.count({ where: { startAt: new Date(start) } })).toBe(bookings.length);
    for (const lost of results.filter((r) => r.statusCode !== 201)) {
      expect(lost.statusCode).toBe(409);
      expect(lost.json()).toMatchObject({ code: 'sch.resource_unavailable' });
    }
    expect(await h.prisma.pltOutbox.count({ where: { aggregateId: { in: bookings.map((a) => a.id) } } })).toBe(
      bookings.length,
    );
  });

  it('BR-SCH-16 fifty confirms of one car on two different technician/bay pairs: one booking', async () => {
    const start = '2027-01-08T09:00:00Z';
    const pairs = [0, 1].map((n) => ({ technicianId: h.world.technicians[n], serviceBayId: h.world.bays[n] }));
    const results = await Promise.all(
      Array.from({ length: RACERS }, (_, i) => confirm(h.app, pinned(h.world, start, pairs[i % 2]))),
    );
    expect(
      await h.prisma.schAppointment.count({ where: { vehicleId: h.world.vehicles[0], startAt: new Date(start) } }),
    ).toBe(1);
    // The winning pair's copies get the booking back (D-42); the other pair is refused for the car.
    const won = results.filter((r) => r.statusCode === 201).map((r) => r.json());
    expect(won).toHaveLength(RACERS / 2);
    expect(new Set(won.map((a) => a.id)).size).toBe(1);
    for (const lost of results.filter((r) => r.statusCode !== 201)) {
      expect(lost.statusCode).toBe(409);
      expect(lost.json()).toMatchObject({ code: 'sch.vehicle_already_booked' });
    }
  });

  it('BR-SCH-10 one idempotency key sent fifty times at once books once', async () => {
    const key = uuidv7();
    const body = pinned(h.world, '2027-01-07T09:00:00Z');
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
