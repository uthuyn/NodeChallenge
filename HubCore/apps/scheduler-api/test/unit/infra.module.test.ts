/**
 * The real InfraModule binds every port the HTTP setup looks up (ADR-0009, D-39). Under NestFactory a missing
 * provider ends the process on `app.get`, so it must be bound with and without the optional services.
 */
import { InMemoryCache } from '@plt/cache';
import { RateLimitBackend } from '@plt/http';
import { InProcessRateLimitBackend } from '@plt/http';
import { Cache } from '@plt/cache';
import { EventBus } from '@plt/events';
import { JobQueue } from '@plt/jobs';
import { testConfig } from '@plt/testing';
import { TimeModule } from '@plt/time';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import { InfraModule } from '../../src/infra.module.js';

const compile = async (env: Record<string, string>) => {
  const ref = await Test.createTestingModule({
    imports: [TimeModule, InfraModule.register(testConfig({ DATABASE_URL: 'postgresql://x/y', ...env }))],
  }).compile();
  return ref;
};

describe('InfraModule (ADR-0009, D-39)', () => {
  it('without Kafka, RabbitMQ or Redis binds every port, rate limits counted in process', async () => {
    const ref = await compile({});
    for (const port of [EventBus, JobQueue, Cache, RateLimitBackend]) expect(ref.get(port)).toBeDefined();
    expect(ref.get(Cache)).toBeInstanceOf(InMemoryCache);
    expect(ref.get(RateLimitBackend)).toBeInstanceOf(InProcessRateLimitBackend);
    await ref.close();
  });

  it('with REDIS_URL counts the rate limits in Redis', async () => {
    const ref = await compile({ REDIS_URL: 'redis://127.0.0.1:1' });
    expect(ref.get(RateLimitBackend).client).toBeDefined();
    await ref.close();
  });
});
