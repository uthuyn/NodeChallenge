import { eventBusContract } from '@plt/testing';
import { describe, expect, it } from 'vitest';
import { InMemoryEventBus, newEvent } from '../src/index.js';

eventBusContract('in-memory', async () => ({ adapter: new InMemoryEventBus(), close: async () => undefined }));

describe('InMemoryEventBus', () => {
  it('a failing handler fails the publish, so the relay retries (at least once)', async () => {
    const bus = new InMemoryEventBus();
    await bus.subscribe('g', ['tst.thing.failed'], async () => {
      throw new Error('handler down');
    });
    const e = newEvent('tst.thing.failed', 1, {
      aggregateId: 'a',
      partitionKey: 'k',
      occurredAt: new Date(),
      payload: {},
    });
    await expect(bus.publish([e])).rejects.toThrow('handler down');
  });
});
