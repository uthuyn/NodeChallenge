/** Logs, metrics, security headers, CORS and API docs on the real app stack (system design §10, ADR-0011). */
import { Writable } from 'node:stream';
import { CatModule } from '@mod/cat';
import { CusModule } from '@mod/cus';
import { DlrModule } from '@mod/dlr';
import { SchModule } from '@mod/sch';
import { WksModule } from '@mod/wks';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { PrismaService } from '@plt/db';
import { OutboxModule } from '@plt/events';
import { HealthModule } from '@plt/health';
import { createTestApp, eventually, startTestDb, type TestDb } from '@plt/testing';
import { FixedClock } from '@plt/time';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { booking, confirm, createWorld, NOW, pinned, preview, type World } from './world.js';

const WEB_ORIGIN = 'http://localhost:5173';
const lines: Array<Record<string, unknown>> = [];
const logTo = new Writable({
  write(chunk: Buffer, _enc, done) {
    for (const line of chunk.toString('utf8').split('\n').filter(Boolean)) lines.push(JSON.parse(line));
    done();
  },
});

let db: TestDb;
let app: NestFastifyApplication;
let world: World;
beforeAll(async () => {
  db = await startTestDb();
  app = await createTestApp(
    db.appUrl,
    [OutboxModule, DlrModule, WksModule, CatModule, CusModule, SchModule, HealthModule],
    { clock: new FixedClock(new Date(NOW)), logTo, env: { WEB_ORIGIN, API_DOCS_ENABLED: 'true' } },
  );
  world = await createWorld(app.get(PrismaService));
});
afterAll(async () => {
  await app?.close();
  await db?.stop();
});

const metric = async (name: string, labels: string) => {
  const body = (await app.inject({ method: 'GET', url: '/metrics' })).body;
  const line = body.split('\n').find((l) => l.startsWith(`${name}{${labels}}`) || l === `${name} ${l.split(' ')[1]}`);
  return line ? Number(line.split(' ').at(-1)) : 0;
};

describe('logs', () => {
  it('every line of a request carries its traceId (X-Request-Id), with the booking decision and no personal data', async () => {
    const traceId = 'trace-observability-1';
    const customer = (await app.inject({ method: 'GET', url: `/v1/cus/customers/${world.customers[0]}` })).json();
    const res = await app.inject({
      method: 'POST',
      url: '/v1/sch/appointments',
      headers: { 'idempotency-key': crypto.randomUUID(), 'x-request-id': traceId },
      payload: pinned(world, '2027-01-05T09:00:00Z'),
    });
    expect(res.statusCode).toBe(201);
    await eventually(() =>
      expect(lines.some((l) => l.traceId === traceId && l.msg === 'request completed')).toBe(true),
    );

    const mine = lines.filter((l) => l.traceId === traceId);
    expect(mine.map((l) => l.msg)).toEqual(expect.arrayContaining(['booking confirmed', 'request completed']));
    expect(mine.find((l) => l.msg === 'booking confirmed')).toMatchObject({
      dealershipId: world.dealershipId,
      appointmentId: res.json().id,
      outcome: 'confirmed',
      service: 'scheduler-api',
    });
    expect(mine.find((l) => l.msg === 'request completed')).toMatchObject({
      req: { method: 'POST', url: '/v1/sch/appointments' },
      res: { statusCode: 201 },
      responseTime: expect.any(Number),
    });
    const all = JSON.stringify(lines);
    for (const personal of [customer.email, customer.phone, customer.name].filter(Boolean)) {
      expect(all).not.toContain(personal);
    }
  });

  it('a refused booking is logged with the rule code', async () => {
    // The first test booked technician 1 and bay 1 at this time; another customer asks for the same pair.
    const other = { customerId: world.customers[1], vehicleId: world.vehicles[1] };
    const res = await confirm(app, pinned(world, '2027-01-05T09:00:00Z', other));
    expect(res.json().code).toBe('sch.resource_unavailable');
    await eventually(() =>
      expect(lines).toContainEqual(
        expect.objectContaining({ msg: 'booking refused', outcome: 'conflict', code: 'sch.resource_unavailable' }),
      ),
    );
  });
});

describe('metrics', () => {
  it('counts bookings by outcome, previews, request durations per route, and outbox backlog', async () => {
    const before = await metric('sch_bookings_total', 'outcome="confirmed"');
    await confirm(app, pinned(world, '2027-01-06T09:00:00Z'));
    // Nobody at this dealership can do the EV check: a preview that is not valid.
    await preview(app, booking(world, '2027-01-06T09:00:00Z', { serviceTypeId: world.evCheckId }));
    expect(await metric('sch_bookings_total', 'outcome="confirmed"')).toBe(before + 1);
    expect(await metric('sch_bookings_total', 'outcome="conflict"')).toBeGreaterThanOrEqual(1);
    expect(await metric('sch_booking_conflicts_total', 'code="sch.resource_unavailable"')).toBeGreaterThanOrEqual(1);
    expect(await metric('sch_preview_total', 'valid="false"')).toBe(1);
    expect(
      await metric(
        'http_request_duration_seconds_count',
        'method="POST",route="/v1/sch/appointments",status_code="201"',
      ),
    ).toBeGreaterThanOrEqual(2);
    // Background work is off in this test, so every confirmed event still waits in the outbox.
    const body = (await app.inject({ method: 'GET', url: '/metrics' })).body;
    expect(body).toMatch(/^plt_outbox_pending [1-9]\d*$/m);
    expect(body).toMatch(/^plt_outbox_lag_seconds \d/m);
  });
});

describe('HTTP hardening', () => {
  it('sends security headers and a deny-all CSP on API responses', async () => {
    const res = await app.inject({ method: 'GET', url: '/v1/dlr/dealerships' });
    expect(res.headers['content-security-policy']).toBe("default-src 'none'; frame-ancestors 'none'");
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['strict-transport-security']).toBeDefined();
  });

  it('allows the web client origin with the booking headers, and no other origin', async () => {
    const preflight = (origin: string) =>
      app.inject({
        method: 'OPTIONS',
        url: '/v1/sch/appointments',
        headers: {
          origin,
          'access-control-request-method': 'POST',
          'access-control-request-headers': 'content-type,idempotency-key',
        },
      });
    const ok = await preflight(WEB_ORIGIN);
    expect(ok.headers['access-control-allow-origin']).toBe(WEB_ORIGIN);
    expect(String(ok.headers['access-control-allow-headers'])).toContain('idempotency-key');
    const get = await app.inject({ method: 'GET', url: '/v1/dlr/dealerships', headers: { origin: WEB_ORIGIN } });
    expect(String(get.headers['access-control-expose-headers'])).toContain('location');
    expect((await preflight('https://evil.example.test')).headers['access-control-allow-origin']).toBeUndefined();
  });
});

describe('API docs', () => {
  it('serves the OpenAPI document with every /v1 route, its schemas and error codes', async () => {
    const res = await app.inject({ method: 'GET', url: '/openapi.json' });
    expect(res.statusCode).toBe(200);
    const doc = res.json();
    expect(Object.keys(doc.paths).filter((p) => p.startsWith('/v1/'))).toEqual(
      expect.arrayContaining([
        '/v1/dlr/dealerships',
        '/v1/wks/technicians',
        '/v1/cat/service-types',
        '/v1/cus/customers/{id}/vehicles',
        '/v1/sch/appointments:preview',
        '/v1/sch/appointments',
        '/v1/sch/appointments/{id}',
        '/v1/sch/appointments/{id}:cancel',
      ]),
    );
    const confirmOp = doc.paths['/v1/sch/appointments'].post;
    expect(confirmOp.parameters).toContainEqual(
      expect.objectContaining({ name: 'Idempotency-Key', in: 'header', required: true }),
    );
    expect(confirmOp.responses['201'].content['application/json'].schema).toBeDefined();
    expect(Object.keys(confirmOp.responses['409'].content['application/problem+json'].examples)).toEqual(
      expect.arrayContaining(['sch.resource_unavailable', 'core.idempotency_key_reused']),
    );
    expect(confirmOp.responses['500']).toBeDefined();
    expect(doc.components.schemas.Problem).toBeDefined();
    expect(doc.paths['/metrics']).toBeUndefined();
  });

  it('serves the Scalar reference at /docs with its own CSP', async () => {
    const res = await app.inject({ method: 'GET', url: '/docs' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/html');
    expect(res.body).toContain('/openapi.json');
    expect(res.headers['content-security-policy']).toContain('https://cdn.jsdelivr.net');
  });
});
