import { RabbitMQContainer, type StartedRabbitMQContainer } from '@testcontainers/rabbitmq';
import { jobQueueContract } from '@plt/testing';
import { afterAll, beforeAll } from 'vitest';
import { RabbitMqJobQueue } from '../src/index.js';

let rabbit: StartedRabbitMQContainer;
beforeAll(async () => {
  rabbit = await new RabbitMQContainer('rabbitmq:4-management').start();
}, 180_000);
afterAll(async () => rabbit?.stop());

jobQueueContract('rabbitmq', async () => {
  const q = new RabbitMqJobQueue(rabbit.getAmqpUrl(), 20);
  return { adapter: q, close: () => q.onModuleDestroy() };
});
