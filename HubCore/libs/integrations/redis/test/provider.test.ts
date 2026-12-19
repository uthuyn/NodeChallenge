import { InMemoryCache } from '@plt/cache';
import { InProcessRateLimitBackend } from '@plt/http';
import { testConfig } from '@plt/testing';
import { FixedClock } from '@plt/time';
import { describe, expect, it } from 'vitest';
import { cacheProvider, RedisCache, RedisRateLimitBackend, rateLimitBackendProvider } from '../src/index.js';

const resolve = (p: ReturnType<typeof cacheProvider>) =>
  (p as { useFactory: (...a: unknown[]) => unknown }).useFactory(new FixedClock(new Date()));

describe('cacheProvider (ADR-0009)', () => {
  it('uses the in-memory cache when REDIS_URL is not set', () => {
    expect(resolve(cacheProvider(testConfig({ DATABASE_URL: 'postgresql://x/y' })))).toBeInstanceOf(InMemoryCache);
  });

  it('uses Redis when REDIS_URL is set', async () => {
    const cache = resolve(cacheProvider(testConfig({ DATABASE_URL: 'postgresql://x/y', REDIS_URL: 'redis://r:6379' })));
    expect(cache).toBeInstanceOf(RedisCache);
    await (cache as RedisCache).onModuleDestroy();
  });
});

describe('rateLimitBackendProviders (D-39)', () => {
  it('binds the in-process backend without REDIS_URL, so the port is always there', () => {
    const p = rateLimitBackendProvider(testConfig({ DATABASE_URL: 'postgresql://x/y' })) as { useValue: unknown };
    expect(p.useValue).toBeInstanceOf(InProcessRateLimitBackend);
    expect((p.useValue as InProcessRateLimitBackend).client).toBeUndefined();
  });

  it('binds a Redis backend when REDIS_URL is set', async () => {
    const p = rateLimitBackendProvider(testConfig({ DATABASE_URL: 'postgresql://x/y', REDIS_URL: 'redis://r:6379' }));
    const backend = (p as { useFactory: () => RedisRateLimitBackend }).useFactory();
    expect(backend).toBeInstanceOf(RedisRateLimitBackend);
    await backend.onModuleDestroy();
  });
});
