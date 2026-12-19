import { RedisContainer, type StartedRedisContainer } from '@testcontainers/redis';
import { cacheContract } from '@plt/testing';
import { afterAll, beforeAll } from 'vitest';
import { RedisCache } from '../src/index.js';

let redis: StartedRedisContainer;
beforeAll(async () => {
  redis = await new RedisContainer('redis:8-alpine').start();
}, 180_000);
afterAll(async () => redis?.stop());

cacheContract('redis', async () => {
  const cache = new RedisCache(redis.getConnectionUrl());
  return {
    adapter: cache,
    close: () => cache.onModuleDestroy(),
    // Redis expires keys on its own clock: wait for real.
    advance: (seconds) => new Promise((resolve) => setTimeout(resolve, seconds * 1000 + 300)),
  };
});
