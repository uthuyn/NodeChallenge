import { cacheContract } from '@plt/testing';
import { FixedClock } from '@plt/time';
import { describe, expect, it } from 'vitest';
import { InMemoryCache } from '../src/index.js';

cacheContract('in-memory', async () => {
  const clock = new FixedClock(new Date('2027-01-04T06:00:00Z'));
  return {
    adapter: new InMemoryCache(clock),
    close: async () => undefined,
    advance: async (seconds) => clock.advance(seconds * 1000),
  };
});

describe('InMemoryCache', () => {
  it('evicts the oldest entry when full', async () => {
    const cache = new InMemoryCache(new FixedClock(new Date()), 2);
    await cache.set('a', 1, 60);
    await cache.set('b', 2, 60);
    await cache.set('c', 3, 60);
    expect([await cache.get('a'), await cache.get('b'), await cache.get('c')]).toEqual([undefined, 2, 3]);
  });
});
