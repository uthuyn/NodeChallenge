import { jobQueueContract } from '@plt/testing';
import { describe, expect, it } from 'vitest';
import { InMemoryJobQueue } from '../src/index.js';

jobQueueContract('in-memory', async () => {
  const q = new InMemoryJobQueue(10);
  return { adapter: q, close: async () => q.onModuleDestroy() };
});

describe('InMemoryJobQueue', () => {
  it('keeps jobs that ran out of attempts as dead letters', async () => {
    const q = new InMemoryJobQueue(1);
    await q.process(
      'tst.always-fails',
      async () => {
        throw new Error('nope');
      },
      { maxAttempts: 2 },
    );
    await q.enqueue('tst.always-fails', { a: 1 }, { jobId: 'j-1' });
    await q.idle();
    expect(q.deadLetters).toEqual([
      { id: 'j-1', name: 'tst.always-fails', payload: { a: 1 }, attempt: 2, error: 'nope' },
    ]);
    q.onModuleDestroy();
  });
});
