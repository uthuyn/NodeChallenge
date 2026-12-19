import { NotifyCustomerHandler } from '@mod/sch';
import { Test } from '@nestjs/testing';
import { loadConfig, runsBackgroundWork } from '@plt/config';
import { OutboxRelay } from '@plt/events';
import { startTestDb, type TestDb } from '@plt/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WorkerModule } from '../src/worker.module.js';

let db: TestDb;
beforeAll(async () => {
  db = await startTestDb();
});
afterAll(async () => db?.stop());

describe('scheduler-worker', () => {
  it('D-27 does background work only when Kafka is configured', () => {
    const env = { DATABASE_URL: 'postgresql://x/y' };
    expect(runsBackgroundWork(loadConfig(env, 'worker'))).toBe(false);
    expect(runsBackgroundWork(loadConfig({ ...env, KAFKA_BROKERS: 'k:9092' }, 'worker'))).toBe(true);
  });

  it('boots the worker module with the relay and the sch handler (in-memory adapters, no HTTP)', async () => {
    const config = loadConfig(
      { DATABASE_URL: db.url, BACKGROUND_WORK: 'on', OUTBOX_POLL_INTERVAL_MS: '60000', LOG_LEVEL: 'silent' },
      'worker',
    );
    const moduleRef = await Test.createTestingModule({ imports: [WorkerModule.register(config)] }).compile();
    const app = moduleRef;
    await app.init();
    try {
      expect(app.get(OutboxRelay)).toBeInstanceOf(OutboxRelay);
      expect(app.get(NotifyCustomerHandler)).toBeInstanceOf(NotifyCustomerHandler);
      expect(await app.get(OutboxRelay).pollOnce()).toBe(0);
    } finally {
      await app.close();
    }
  });
});
