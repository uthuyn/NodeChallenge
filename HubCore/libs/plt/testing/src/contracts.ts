/**
 * Port contract tests (ADR-0009): the same behaviour is required of the in-memory adapters (`pnpm test`) and the
 * Kafka, RabbitMQ and Redis adapters (`pnpm test:infra`). Each suite gets a factory for a fresh adapter.
 */
import type { Cache } from '@plt/cache';
import { type EventBus, type EventEnvelope, newEvent } from '@plt/events';
import type { Job, JobQueue } from '@plt/jobs';
import { v7 as uuidv7 } from 'uuid';
import { afterEach, describe, expect, it } from 'vitest';

/** Polls until `check` passes or the time is up (async adapters deliver later). */
export async function eventually(check: () => void | Promise<void>, timeoutMs = 20_000): Promise<void> {
  const until = Date.now() + timeoutMs;
  for (;;) {
    try {
      await check();
      return;
    } catch (error) {
      if (Date.now() > until) throw error;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }
}

export interface Fixture<T> {
  adapter: T;
  close(): Promise<void>;
}

const event = (type: string, partitionKey: string, n: number): EventEnvelope =>
  newEvent(type, 1, { aggregateId: uuidv7(), partitionKey, occurredAt: new Date(), payload: { n } });

export function eventBusContract(name: string, make: () => Promise<Fixture<EventBus>>): void {
  describe(`EventBus contract: ${name}`, () => {
    let fixture: Fixture<EventBus> | undefined;
    afterEach(async () => fixture?.close());
    // Unique type names per test, so topics or subscriptions of one test never see another's events.
    // Event names are `<prefix>.<entity>.<action>` with letters only, so the random part is mapped to letters.
    const unique = () =>
      `tst.thing_${uuidv7()
        .replaceAll('-', '')
        .slice(-12)
        .replace(/[0-9]/g, (d) => 'ghijklmnop'[Number(d)]!)}`;

    it('delivers each event to every group subscribed to its type, envelope intact', async () => {
      fixture = await make();
      const t = unique();
      const a: EventEnvelope[] = [];
      const b: EventEnvelope[] = [];
      await fixture.adapter.subscribe(`${t}-a`, [`${t}.happened`], async (e) => void a.push(e));
      await fixture.adapter.subscribe(`${t}-b`, [`${t}.happened`], async (e) => void b.push(e));
      const sent = event(`${t}.happened`, 'key-1', 1);
      await fixture.adapter.publish([sent]);
      await eventually(() => {
        expect(a).toEqual([sent]);
        expect(b).toEqual([sent]);
      });
    });

    it('delivers only the subscribed types', async () => {
      fixture = await make();
      const t = unique();
      const seen: string[] = [];
      await fixture.adapter.subscribe(t, [`${t}.wanted`], async (e) => void seen.push(e.type));
      await fixture.adapter.publish([event(`${t}.ignored`, 'k', 1), event(`${t}.wanted`, 'k', 2)]);
      await eventually(() => expect(seen).toEqual([`${t}.wanted`]));
    });

    it('keeps the order of events with the same partition key', async () => {
      fixture = await make();
      const t = unique();
      const seen: number[] = [];
      await fixture.adapter.subscribe(t, [`${t}.counted`], async (e) => void seen.push((e.payload as { n: number }).n));
      await fixture.adapter.publish([1, 2, 3, 4, 5].map((n) => event(`${t}.counted`, 'dealer-1', n)));
      await eventually(() => expect(seen).toEqual([1, 2, 3, 4, 5]));
    });
  });
}

export function jobQueueContract(name: string, make: () => Promise<Fixture<JobQueue>>): void {
  describe(`JobQueue contract: ${name}`, () => {
    let fixture: Fixture<JobQueue> | undefined;
    afterEach(async () => fixture?.close());
    const unique = () => `tst.job-${uuidv7().slice(-12)}`;

    it('runs a job with its id, payload and attempt 1, also when enqueued before the handler exists', async () => {
      fixture = await make();
      const q = unique();
      await fixture.adapter.enqueue(q, { hello: 'world' }, { jobId: 'job-1' });
      const seen: Job[] = [];
      await fixture.adapter.process(q, async (job) => void seen.push(job));
      await eventually(() => expect(seen).toEqual([{ id: 'job-1', name: q, payload: { hello: 'world' }, attempt: 1 }]));
    });

    it('retries a failing job with a growing attempt number until it succeeds', async () => {
      fixture = await make();
      const q = unique();
      const attempts: number[] = [];
      await fixture.adapter.process(q, async (job) => {
        attempts.push(job.attempt);
        if (job.attempt < 3) throw new Error('not yet');
      });
      await fixture.adapter.enqueue(q, {}, { jobId: 'job-2' });
      await eventually(() => expect(attempts).toEqual([1, 2, 3]));
    });

    it('gives up after maxAttempts', async () => {
      fixture = await make();
      const q = unique();
      let calls = 0;
      await fixture.adapter.process(
        q,
        async () => {
          calls++;
          throw new Error('always');
        },
        { maxAttempts: 2 },
      );
      await fixture.adapter.enqueue(q, {}, { jobId: 'job-3' });
      await eventually(() => expect(calls).toBe(2));
      await new Promise((resolve) => setTimeout(resolve, 500));
      expect(calls).toBe(2);
    });
  });
}

export function cacheContract(
  name: string,
  make: () => Promise<Fixture<Cache> & { advance(seconds: number): Promise<void> }>,
): void {
  describe(`Cache contract: ${name}`, () => {
    let fixture: (Fixture<Cache> & { advance(seconds: number): Promise<void> }) | undefined;
    afterEach(async () => fixture?.close());
    const key = () => `tst:${uuidv7()}`;

    it('stores JSON values and returns copies', async () => {
      fixture = await make();
      const k = key();
      const value = { id: 'd-1', hours: { mon: { open: '08:00' }, sun: null }, tags: ['a', 'b'] };
      await fixture.adapter.set(k, value, 60);
      const read = await fixture.adapter.get<typeof value>(k);
      expect(read).toEqual(value);
      expect(read).not.toBe(value);
      expect(await fixture.adapter.get(key())).toBeUndefined();
    });

    it('deletes and expires entries', async () => {
      fixture = await make();
      const [a, b] = [key(), key()];
      await fixture.adapter.set(a, 1, 60);
      await fixture.adapter.delete(a);
      expect(await fixture.adapter.get(a)).toBeUndefined();
      await fixture.adapter.set(b, 2, 1);
      await fixture.advance(1.2);
      expect(await fixture.adapter.get(b)).toBeUndefined();
    });

    it('wrap loads once and does not cache null', async () => {
      fixture = await make();
      const [k, n] = [key(), key()];
      let loads = 0;
      const load = async () => ({ loaded: ++loads });
      expect(await fixture.adapter.wrap(k, 60, load)).toEqual({ loaded: 1 });
      expect(await fixture.adapter.wrap(k, 60, load)).toEqual({ loaded: 1 });
      let nullLoads = 0;
      await fixture.adapter.wrap(n, 60, async () => (nullLoads++, null));
      await fixture.adapter.wrap(n, 60, async () => (nullLoads++, null));
      expect(nullLoads).toBe(2);
    });
  });
}
