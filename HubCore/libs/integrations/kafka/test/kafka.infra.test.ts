import { KafkaContainer, type StartedKafkaContainer } from '@testcontainers/kafka';
import { eventBusContract } from '@plt/testing';
import { afterAll, beforeAll } from 'vitest';
import { KafkaEventBus } from '../src/index.js';

let kafka: StartedKafkaContainer;
let brokers: string[];
beforeAll(async () => {
  kafka = await new KafkaContainer('confluentinc/cp-kafka:8.2.0').withKraft().start();
  brokers = [`${kafka.getHost()}:${kafka.getMappedPort(9093)}`];
}, 180_000);
afterAll(async () => kafka?.stop());

eventBusContract('kafka', async () => {
  const bus = new KafkaEventBus(brokers, 'hub-test');
  return { adapter: bus, close: () => bus.onModuleDestroy() };
});
