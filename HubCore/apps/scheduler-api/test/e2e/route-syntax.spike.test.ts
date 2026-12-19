/**
 * Spike S-1 (docs/project/decisions.md): can NestJS 12 on Fastify serve the API's command routes
 * `POST /v1/sch/appointments:preview` and `POST /v1/sch/appointments/{id}:cancel`?
 * Fastify's router treats `:` as the start of a path parameter; `::` is its escape for a literal colon.
 * Finding: `appointments/:id::cancel` does NOT work: the router reads one parameter named `id::cancel`
 * (value `123:cancel`), because the escape does not end a parameter name. A regex-limited parameter does:
 * `appointments/:id(^[^:]+)::cancel` gives `{ id }` and still 404s on unknown commands. The controller below
 * builds both paths with the @plt/http helpers, so this test also guards those helpers.
 * Also checks two things the rest of the build relies on: Zod 4 validation through Nest's built-in
 * StandardSchemaValidationPipe, and constructor injection by type (swc decorator metadata) under Vitest.
 */
import { Body, Controller, Injectable, Param, Post, StandardSchemaValidationPipe } from '@nestjs/common';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { commandPath, itemCommandPath } from '@plt/http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';

const PreviewBody = z.object({ startAt: z.iso.datetime({ offset: true }) });

@Injectable()
class EchoService {
  echo<T>(value: T): { echoed: T } {
    return { echoed: value };
  }
}

@Controller('v1/sch')
class SpikeController {
  constructor(private readonly service: EchoService) {}

  @Post(commandPath('appointments', 'preview'))
  preview(@Body({ schema: PreviewBody }) body: z.infer<typeof PreviewBody>) {
    return this.service.echo({ route: 'preview', ...body });
  }

  @Post(itemCommandPath('appointments', 'cancel'))
  cancel(@Param('id', { schema: z.uuid() }) id: string) {
    return this.service.echo({ route: 'cancel', id });
  }

  @Post('appointments')
  create() {
    return this.service.echo({ route: 'create' });
  }
}

describe('S-1 spike: colon command routes on NestJS 12 + Fastify', () => {
  let app: NestFastifyApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [SpikeController],
      providers: [EchoService],
    }).compile();
    app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
    app.useGlobalPipes(new StandardSchemaValidationPipe());
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('serves POST /v1/sch/appointments:preview and injects the service by type', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/v1/sch/appointments:preview',
      payload: { startAt: '2027-01-04T09:00:00+01:00' },
    });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toEqual({ echoed: { route: 'preview', startAt: '2027-01-04T09:00:00+01:00' } });
  });

  it('serves POST /v1/sch/appointments/{id}:cancel with the id as a parameter', async () => {
    const id = '0193f1c2-7d4e-7a00-8000-000000000001';
    const res = await app.inject({ method: 'POST', url: `/v1/sch/appointments/${id}:cancel` });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toEqual({ echoed: { route: 'cancel', id } });
  });

  it('keeps the plain collection route separate', async () => {
    const res = await app.inject({ method: 'POST', url: '/v1/sch/appointments' });
    expect(res.json()).toEqual({ echoed: { route: 'create' } });
  });

  it('rejects an invalid body through the Zod schema (400)', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/v1/sch/appointments:preview',
      payload: { startAt: 'tomorrow' },
    });
    expect(res.statusCode).toBe(400);
  });

  it('rejects a malformed id through the Zod param schema (400)', async () => {
    const res = await app.inject({ method: 'POST', url: '/v1/sch/appointments/not-a-uuid:cancel' });
    expect(res.statusCode).toBe(400);
  });

  it('does not treat an unknown command as a route (404)', async () => {
    const res = await app.inject({ method: 'POST', url: '/v1/sch/appointments:explode' });
    expect(res.statusCode).toBe(404);
    const onItem = await app.inject({
      method: 'POST',
      url: '/v1/sch/appointments/0193f1c2-7d4e-7a00-8000-000000000001:explode',
    });
    expect(onItem.statusCode).toBe(404);
  });
});
