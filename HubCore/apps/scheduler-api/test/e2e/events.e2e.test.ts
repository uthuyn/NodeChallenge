/**
 * Booking events end to end with the in-memory adapters (D-27: the API process runs background work when Kafka is
 * not configured): confirm → outbox → relay → sch handler → notify-customer job.
 */
import { CatModule } from '@mod/cat';
import { CusModule } from '@mod/cus';
import { DlrModule } from '@mod/dlr';
import { NOTIFY_CUSTOMER_GROUP, NotifyCustomerHandler, SchModule } from '@mod/sch';
import { WksModule } from '@mod/wks';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { PrismaService } from '@plt/db';
import { EventBus, OutboxModule, OutboxRelay } from '@plt/events';
import { InMemoryJobQueue, JobQueue } from '@plt/jobs';
import { createTestApp, eventually, startTestDb, type TestDb } from '@plt/testing';
import { FixedClock } from '@plt/time';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { booking, confirm, createWorld, NOW, type World } from './world.js';

let db: TestDb;
let app: NestFastifyApplication;
let world: World;
beforeAll(async () => {
  db = await startTestDb();
  app = await createTestApp(db.appUrl, [OutboxModule, DlrModule, WksModule, CatModule, CusModule, SchModule], {
    clock: new FixedClock(new Date(NOW)),
    // Background work on, but the relay timer slow: the test drives the relay with pollOnce().
    env: { BACKGROUND_WORK: 'on', OUTBOX_POLL_INTERVAL_MS: '60000' },
  });
  world = await createWorld(app.get(PrismaService));
});
afterAll(async () => {
  await app?.close();
  await db?.stop();
});

describe('booking events', () => {
  it('BR-SCH-15 a confirm and a cancel each reach the notify-customer job once, with ids only', async () => {
    const handler = app.get(NotifyCustomerHandler);
    const booked = (await confirm(app, booking(world, '2027-01-05T09:00:00Z'))).json();
    await app.inject({ method: 'POST', url: `/v1/sch/appointments/${booked.id}:cancel`, payload: { reason: 'Moved' } });

    const relay = app.get(OutboxRelay);
    expect(await relay.pollOnce()).toBe(2);
    await eventually(() =>
      expect(handler.sent.map((n) => n.eventType)).toEqual(['sch.appointment.confirmed', 'sch.appointment.cancelled']),
    );
    expect(handler.sent[0]).toEqual({
      eventId: expect.any(String),
      eventType: 'sch.appointment.confirmed',
      appointmentId: booked.id,
      customerId: world.customers[0],
    });
  });

  it('a redelivered event notifies only once (at-least-once delivery, de-duplicated by event id)', async () => {
    const handler = app.get(NotifyCustomerHandler);
    const before = handler.sent.length;
    const booked = (await confirm(app, booking(world, '2027-01-06T09:00:00Z'))).json();
    const row = await app.get(PrismaService).pltOutbox.findFirstOrThrow({ where: { aggregateId: booked.id } });
    await app.get(OutboxRelay).pollOnce();
    // The relay publishes the same row again (e.g. it crashed after publishing, before marking it).
    await app.get(PrismaService).pltOutbox.update({ where: { id: row.id }, data: { publishedAt: null } });
    await app.get(OutboxRelay).pollOnce();
    await (app.get(JobQueue) as InMemoryJobQueue).idle();
    expect(handler.sent.length - before).toBe(1);
    expect(app.get(EventBus).kind).toBe('in-memory');
    expect(NOTIFY_CUSTOMER_GROUP).toBe('sch.notify-customer');
  });
});
