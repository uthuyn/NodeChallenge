import { Test } from '@nestjs/testing';
import { ConfigModule } from '@plt/config';
import { DbModule, PrismaService } from '@plt/db';
import { startTestDb, type TestDb, testConfig } from '@plt/testing';
import { Clock, FixedClock } from '@plt/time';
import { v7 as uuidv7 } from 'uuid';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  backoffMs,
  EventBus,
  type EventEnvelope,
  newEvent,
  OUTBOX_RETENTION_MS,
  OutboxRelay,
  writeOutbox,
} from '../src/index.js';

/** A bus that records what it got and can be told to fail. */
class RecordingBus extends EventBus {
  readonly kind = 'recording';
  published: EventEnvelope[] = [];
  failWith: Error | undefined;
  async publish(events: EventEnvelope[]): Promise<void> {
    if (this.failWith) throw this.failWith;
    this.published.push(...events);
  }
  async subscribe(): Promise<void> {}
}

let db: TestDb;
let prisma: PrismaService;
let relay: OutboxRelay;
let otherRelay: OutboxRelay;
const bus = new RecordingBus();
const clock = new FixedClock(new Date('2027-01-04T06:00:00Z'));

const build = async () => {
  const moduleRef = await Test.createTestingModule({
    imports: [ConfigModule.forRoot(testConfig({ DATABASE_URL: db.url })), DbModule],
    providers: [OutboxRelay, { provide: EventBus, useValue: bus }, { provide: Clock, useValue: clock }],
  }).compile();
  await moduleRef.init();
  return moduleRef;
};

beforeAll(async () => {
  db = await startTestDb();
  const a = await build();
  const b = await build();
  prisma = a.get(PrismaService);
  relay = a.get(OutboxRelay);
  otherRelay = b.get(OutboxRelay);
});
afterAll(async () => db?.stop());
beforeEach(async () => {
  await prisma.pltOutbox.deleteMany();
  bus.published = [];
  bus.failWith = undefined;
});

const event = (n: number, partitionKey = 'dealer-1') =>
  newEvent('tst.thing.happened', 1, { aggregateId: uuidv7(), partitionKey, occurredAt: clock.now(), payload: { n } });
const write = (events: EventEnvelope[]) => prisma.$transaction((tx) => writeOutbox(tx, events, 'trace-1'));

describe('outbox relay', () => {
  it('BR-SCH-15 publishes unpublished events in order, envelope intact, and marks them published', async () => {
    const sent = [event(1), event(2), event(3)];
    await write(sent);
    expect(await relay.pollOnce()).toBe(3);
    expect(bus.published).toEqual(sent);
    expect(await prisma.pltOutbox.count({ where: { publishedAt: null } })).toBe(0);
    expect(await relay.pollOnce()).toBe(0);
    expect(bus.published).toHaveLength(3);
  });

  it('a failed publish counts the attempt, keeps the error and backs off', async () => {
    await write([event(1)]);
    bus.failWith = new Error('broker down');
    expect(await relay.pollOnce()).toBe(0);
    const row = await prisma.pltOutbox.findFirstOrThrow();
    expect(row).toMatchObject({ attempts: 1, lastError: 'broker down', publishedAt: null });
    expect(row.nextAttemptAt.getTime() - clock.now().getTime()).toBe(backoffMs(1));

    bus.failWith = undefined;
    expect(await relay.pollOnce()).toBe(0); // still backing off
    clock.advance(backoffMs(1));
    expect(await relay.pollOnce()).toBe(1);
    clock.set('2027-01-04T06:00:00Z');
  });

  it('backs off exponentially up to five minutes', () => {
    expect([1, 2, 3, 4].map(backoffMs)).toEqual([1_000, 2_000, 4_000, 8_000]);
    expect(backoffMs(20)).toBe(5 * 60_000);
  });

  it('two relays polling at the same time never publish one row twice (FOR UPDATE SKIP LOCKED)', async () => {
    await write(Array.from({ length: 250 }, (_, i) => event(i, `dealer-${i % 5}`)));
    const counts = await Promise.all([
      relay.pollOnce(50),
      otherRelay.pollOnce(50),
      relay.pollOnce(50),
      otherRelay.pollOnce(50),
      relay.pollOnce(50),
      otherRelay.pollOnce(50),
    ]);
    const ids = bus.published.map((e) => e.eventId);
    expect(new Set(ids).size).toBe(ids.length);
    expect(counts.reduce((a, b) => a + b, 0)).toBe(ids.length);
    while ((await relay.pollOnce()) > 0) {
      // drain the rest
    }
    expect(new Set(bus.published.map((e) => e.eventId)).size).toBe(250);
  });

  it('deletes published rows after the retention period, never unpublished ones', async () => {
    await write([event(1), event(2)]);
    await relay.pollOnce(1);
    clock.advance(OUTBOX_RETENTION_MS + 1);
    expect(await relay.cleanup()).toBe(1);
    expect(await prisma.pltOutbox.count()).toBe(1);
    clock.set('2027-01-04T06:00:00Z');
  });
});
