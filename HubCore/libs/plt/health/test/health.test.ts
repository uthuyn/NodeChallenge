import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { Cache, InMemoryCache } from '@plt/cache';
import { EventBus, InMemoryEventBus } from '@plt/events';
import { createTestApp, startTestDb, type TestDb } from '@plt/testing';
import { SystemClock } from '@plt/time';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HealthModule, READY_TIMEOUT_MS } from '../src/index.js';

/** An event bus whose broker is down. */
class DownBus extends InMemoryEventBus {
  override readonly kind: string = 'kafka';
  override async ping(): Promise<void> {
    throw new Error('connect ECONNREFUSED');
  }
}
/** A cache that never answers. */
class HangingCache extends InMemoryCache {
  override readonly kind: string = 'redis';
  override ping(): Promise<void> {
    return new Promise(() => undefined);
  }
}

let db: TestDb;
const apps: NestFastifyApplication[] = [];
const app = async (overrides: Array<{ provide: unknown; useValue: unknown }> = []) => {
  const a = await createTestApp(db.appUrl, [HealthModule], { overrides });
  apps.push(a);
  return a;
};
beforeAll(async () => {
  db = await startTestDb();
});
afterAll(async () => {
  await Promise.all(apps.map((a) => a.close()));
  await db?.stop();
});

describe('health and readiness', () => {
  it('/health answers while the process runs', async () => {
    const res = await (await app()).inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok' });
  });

  it('/ready reports PostgreSQL and each adapter with its kind', async () => {
    const res = await (await app()).inject({ method: 'GET', url: '/ready' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      status: 'ok',
      details: {
        database: { status: 'up', kind: 'postgresql' },
        eventBus: { status: 'up', kind: 'in-memory' },
        jobQueue: { status: 'up', kind: 'in-memory' },
        cache: { status: 'up', kind: 'in-memory' },
      },
    });
  });

  it('/ready is 503 and names the configured adapter that is down, or does not answer in time', async () => {
    const res = await (
      await app([
        { provide: EventBus, useValue: new DownBus() },
        { provide: Cache, useValue: new HangingCache(new SystemClock()) },
      ])
    ).inject({ method: 'GET', url: '/ready' });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toMatchObject({
      status: 'error',
      error: {
        eventBus: { status: 'down', kind: 'kafka', message: 'connect ECONNREFUSED' },
        cache: { status: 'down', kind: 'redis', message: `no answer within ${READY_TIMEOUT_MS} ms` },
      },
      info: { database: { status: 'up' } },
    });
  }, 10_000);

  it('/ready is 503 when PostgreSQL is unreachable', async () => {
    const unreachable = await createTestApp('postgresql://hub:hub@127.0.0.1:1/none', [HealthModule]);
    apps.push(unreachable);
    const res = await unreachable.inject({ method: 'GET', url: '/ready' });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toMatchObject({ error: { database: { status: 'down', kind: 'postgresql' } } });
  }, 10_000);

  it('/metrics serves the Prometheus text format', async () => {
    const res = await (await app()).inject({ method: 'GET', url: '/metrics' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/plain');
    expect(res.body).toContain('# TYPE process_cpu_user_seconds_total counter');
  });
});
