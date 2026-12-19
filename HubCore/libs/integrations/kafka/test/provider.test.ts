import { InMemoryEventBus } from '@plt/events';
import { testConfig } from '@plt/testing';
import { describe, expect, it } from 'vitest';
import { eventBusProvider, KafkaEventBus } from '../src/index.js';

const resolve = (p: ReturnType<typeof eventBusProvider>) =>
  'useClass' in p ? new p.useClass() : (p as { useFactory: () => unknown }).useFactory();

describe('eventBusProvider (ADR-0009)', () => {
  it('uses the in-memory bus when KAFKA_BROKERS is not set', () => {
    expect(resolve(eventBusProvider(testConfig({ DATABASE_URL: 'postgresql://x/y' })))).toBeInstanceOf(
      InMemoryEventBus,
    );
  });

  it('uses Kafka when KAFKA_BROKERS is set', () => {
    const bus = resolve(eventBusProvider(testConfig({ DATABASE_URL: 'postgresql://x/y', KAFKA_BROKERS: 'k1:9092' })));
    expect(bus).toBeInstanceOf(KafkaEventBus);
    expect((bus as KafkaEventBus).kind).toBe('kafka');
  });
});
