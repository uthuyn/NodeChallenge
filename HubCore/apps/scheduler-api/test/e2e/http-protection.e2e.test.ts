/**
 * HTTP protection on the real app stack (D-39): rate limits per client IP, writes counted apart, probes exempt, and the
 * body size limit. Small limits so the tests reach them quickly; each test uses its own client address.
 */
import { connect } from 'node:net';
import { CatModule } from '@mod/cat';
import { CusModule } from '@mod/cus';
import { DlrModule } from '@mod/dlr';
import { SchModule } from '@mod/sch';
import { WksModule } from '@mod/wks';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { PrismaService } from '@plt/db';
import { HealthModule } from '@plt/health';
import { createTestApp, startTestDb, type TestDb } from '@plt/testing';
import { FixedClock } from '@plt/time';
import { v7 as uuidv7 } from 'uuid';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { booking, createWorld, NOW, pinned, type World } from './world.js';

const READS = 5;
const WRITES = 2;

let db: TestDb;
let app: NestFastifyApplication;
let world: World;
beforeAll(async () => {
  db = await startTestDb();
  app = await createTestApp(db.appUrl, [DlrModule, WksModule, CatModule, CusModule, SchModule, HealthModule], {
    clock: new FixedClock(new Date(NOW)),
    env: {
      RATE_LIMIT_PER_MINUTE: String(READS),
      RATE_LIMIT_WRITES_PER_MINUTE: String(WRITES),
      BODY_LIMIT_BYTES: '2048',
      HTTP_TIMEOUT_MS: '1000',
    },
  });
  world = await createWorld(app.get(PrismaService));
});
afterAll(async () => {
  await app?.close();
  await db?.stop();
});

const get = (url: string, ip: string) => app.inject({ method: 'GET', url, remoteAddress: ip });
const preview = (ip: string, start: string) =>
  app.inject({
    method: 'POST',
    url: '/v1/sch/appointments:preview',
    payload: booking(world, start),
    remoteAddress: ip,
  });
const confirm = (ip: string, start: string) =>
  app.inject({
    method: 'POST',
    url: '/v1/sch/appointments',
    headers: { 'idempotency-key': uuidv7() },
    payload: pinned(world, start),
    remoteAddress: ip,
  });

describe('rate limits (D-39)', () => {
  it('a client over the limit gets 429 core.rate_limited as problem+json with Retry-After; others are not affected', async () => {
    const ip = '10.0.0.1';
    for (let i = 0; i < READS; i++) {
      const ok = await get('/v1/dlr/dealerships', ip);
      expect(ok.statusCode).toBe(200);
      expect(ok.headers['x-ratelimit-remaining']).toBe(String(READS - 1 - i));
    }
    const limited = await get('/v1/dlr/dealerships', ip);
    expect(limited.statusCode).toBe(429);
    expect(limited.headers['content-type']).toContain('application/problem+json');
    expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
    expect(limited.json()).toMatchObject({ code: 'core.rate_limited', params: { limit: READS } });
    expect(limited.json().traceId).toBeTruthy();

    expect((await get('/v1/dlr/dealerships', '10.0.0.2')).statusCode).toBe(200);
  });

  it('health, readiness and metrics are never limited', async () => {
    const ip = '10.0.0.3';
    for (let i = 0; i < READS * 3; i++) {
      for (const url of ['/health', '/metrics']) expect((await get(url, ip)).statusCode).toBe(200);
    }
    expect([200, 503]).toContain((await get('/ready', ip)).statusCode);
    expect((await get('/v1/dlr/dealerships', ip)).statusCode).toBe(200); // its read budget is untouched
  });

  it('state-changing requests have their own, smaller budget; previews are dry runs and count as reads', async () => {
    const ip = '10.0.0.4';
    for (let i = 0; i < READS; i++) expect((await preview(ip, '2027-01-11T09:00:00Z')).statusCode).toBe(200);
    expect((await preview(ip, '2027-01-11T09:00:00Z')).statusCode).toBe(429); // reads used up

    for (let i = 0; i < WRITES; i++) {
      expect((await confirm(ip, `2027-01-1${2 + i}T09:00:00Z`)).statusCode).toBe(201); // writes still allowed
    }
    const limited = await confirm(ip, '2027-01-14T09:00:00Z');
    expect(limited.statusCode).toBe(429);
    expect(limited.json()).toMatchObject({ code: 'core.rate_limited', params: { limit: WRITES } });
    expect(
      await app.get(PrismaService).schAppointment.count({ where: { startAt: new Date('2027-01-14T09:00:00Z') } }),
    ).toBe(0);
  });
});

describe('body limit (D-39)', () => {
  it('a body above BODY_LIMIT_BYTES is refused before it is parsed, as 400 core.unreadable_request', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/v1/sch/appointments:preview',
      headers: { 'content-type': 'application/json' },
      payload: JSON.stringify({ ...booking(world, '2027-01-15T09:00:00Z'), padding: 'x'.repeat(4096) }),
      remoteAddress: '10.0.0.5',
    });
    expect(res.statusCode).toBe(400);
    expect(res.headers['content-type']).toContain('application/problem+json');
    expect(res.json()).toMatchObject({ code: 'core.unreadable_request' });
  });

  it('a normal booking body is far below the limit', () => {
    expect(JSON.stringify(pinned(world, '2027-01-15T09:00:00Z')).length).toBeLessThan(400);
  });
});

describe('timeouts (D-39)', () => {
  it('a client that sends headers and then stalls is cut off after HTTP_TIMEOUT_MS (slowloris)', async () => {
    await app.listen({ port: 0, host: '127.0.0.1' });
    const { port } = app.getHttpServer().address() as { port: number };
    const started = Date.now();
    const closedAfter = await new Promise<number>((resolve, reject) => {
      const socket = connect(port, '127.0.0.1', () => {
        // A body of 100 bytes is promised, one byte arrives, then nothing.
        socket.write('POST /v1/sch/appointments:preview HTTP/1.1\r\nHost: x\r\n');
        socket.write('Content-Type: application/json\r\nContent-Length: 100\r\n\r\n{');
      });
      socket.on('close', () => resolve(Date.now() - started));
      socket.on('error', () => undefined);
      setTimeout(() => reject(new Error('the server kept the stalled connection open')), 10_000).unref();
    });
    expect(closedAfter).toBeGreaterThanOrEqual(900);
    expect(closedAfter).toBeLessThan(5_000);
  });
});
