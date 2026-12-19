/**
 * Rate limits shared through Redis (D-39): two instances of an HTTP app count in the same place, so a client gets the
 * limit once, not once per instance. Real Redis in a container (`pnpm test:infra`).
 */
import { Controller, Get } from '@nestjs/common';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { ConfigModule } from '@plt/config';
import { configureHttpApp, createFastifyAdapter, RateLimitBackend } from '@plt/http';
import { testConfig } from '@plt/testing';
import { RedisContainer, type StartedRedisContainer } from '@testcontainers/redis';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RedisRateLimitBackend } from '../src/index.js';

@Controller()
class PingController {
  @Get('ping')
  ping() {
    return { ok: true };
  }
}

const LIMIT = 3;
let redis: StartedRedisContainer;
const apps: NestFastifyApplication[] = [];

async function instance(): Promise<NestFastifyApplication> {
  const config = testConfig({
    DATABASE_URL: 'postgresql://unused/db',
    API_DOCS_ENABLED: 'false',
    RATE_LIMIT_PER_MINUTE: String(LIMIT),
    REDIS_URL: redis.getConnectionUrl(),
  });
  const moduleRef = await Test.createTestingModule({
    imports: [ConfigModule.forRoot(config)],
    controllers: [PingController],
    providers: [{ provide: RateLimitBackend, useFactory: () => new RedisRateLimitBackend(redis.getConnectionUrl()) }],
  }).compile();
  const app = moduleRef.createNestApplication<NestFastifyApplication>(createFastifyAdapter(config));
  await configureHttpApp(app);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  apps.push(app);
  return app;
}

beforeAll(async () => {
  redis = await new RedisContainer('redis:8-alpine').start();
}, 180_000);
afterAll(async () => {
  for (const app of apps) await app.close();
  await redis?.stop();
});

describe('shared rate limits (D-39)', () => {
  it('two instances count one client together: the limit holds across both', async () => {
    const [a, b] = [await instance(), await instance()];
    const ping = (app: NestFastifyApplication) =>
      app.inject({ method: 'GET', url: '/ping', remoteAddress: '10.9.0.1' });
    const statuses = [await ping(a), await ping(b), await ping(a), await ping(b), await ping(a)].map(
      (r) => r.statusCode,
    );
    expect(statuses).toEqual([200, 200, 200, 429, 429]);
    const limited = await ping(b);
    expect(limited.json()).toMatchObject({ code: 'core.rate_limited', params: { limit: LIMIT } });
  });
});
