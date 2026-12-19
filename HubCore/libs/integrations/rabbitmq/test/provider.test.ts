import { InMemoryJobQueue } from '@plt/jobs';
import { testConfig } from '@plt/testing';
import { describe, expect, it } from 'vitest';
import { jobQueueProvider, RabbitMqJobQueue } from '../src/index.js';

const resolve = (p: ReturnType<typeof jobQueueProvider>) => (p as { useFactory: () => unknown }).useFactory();

describe('jobQueueProvider (ADR-0009)', () => {
  it('uses the in-memory queue when RABBITMQ_URL is not set', () => {
    expect(resolve(jobQueueProvider(testConfig({ DATABASE_URL: 'postgresql://x/y' })))).toBeInstanceOf(
      InMemoryJobQueue,
    );
  });

  it('uses RabbitMQ when RABBITMQ_URL is set', () => {
    const q = resolve(
      jobQueueProvider(testConfig({ DATABASE_URL: 'postgresql://x/y', RABBITMQ_URL: 'amqp://q:5672' })),
    );
    expect(q).toBeInstanceOf(RabbitMqJobQueue);
  });
});
