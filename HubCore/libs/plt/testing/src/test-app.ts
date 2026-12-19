import { IdsModule } from '@plt/ids';
import { type DynamicModule, Global, Module, type ModuleMetadata, type Type } from '@nestjs/common';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { type AppConfig, ConfigModule, loadConfig } from '@plt/config';
import { inMemoryCacheProvider } from '@plt/cache';
import { DbModule } from '@plt/db';
import { inMemoryEventBusProvider } from '@plt/events';
import { configureHttpApp, createFastifyAdapter, inProcessRateLimitBackendProvider } from '@plt/http';
import { inMemoryJobQueueProvider } from '@plt/jobs';
import { AppLogger, LoggingModule } from '@plt/logging';
import { MetricsModule } from '@plt/metrics';
import type { DestinationStream } from 'pino';
import { Clock, FixedClock, TimeModule } from '@plt/time';

/**
 * Config for tests: defaults plus the test database. Background work (relay timer, event handlers, job consumers)
 * is off unless a test turns it on with `BACKGROUND_WORK: 'on'`, so tests drive it explicitly.
 */
export function testConfig(overrides: Record<string, string | undefined> = {}): AppConfig {
  // Rate limits off: tests fire many requests from one address on purpose (the limit has its own tests).
  return loadConfig({
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    BACKGROUND_WORK: 'off',
    RATE_LIMIT_PER_MINUTE: '0',
    RATE_LIMIT_WRITES_PER_MINUTE: '0',
    ...overrides,
  });
}

/** The in-memory EventBus, JobQueue and Cache, as the apps bind them when no infrastructure is configured. */
@Global()
@Module({
  providers: [
    inMemoryEventBusProvider,
    inMemoryJobQueueProvider,
    inMemoryCacheProvider,
    inProcessRateLimitBackendProvider,
  ],
  exports: [
    inMemoryEventBusProvider.provide,
    inMemoryJobQueueProvider.provide,
    inMemoryCacheProvider.provide,
    inProcessRateLimitBackendProvider.provide,
  ],
})
export class InMemoryInfraModule {}

export interface TestAppOptions extends Pick<ModuleMetadata, 'providers'> {
  /** Replaces the system clock (rules that depend on "now" become repeatable). */
  clock?: FixedClock;
  env?: Record<string, string | undefined>;
  /** Collects the app's JSON log lines (tests of logging); otherwise logs are off (`LOG_LEVEL=silent`). */
  logTo?: DestinationStream;
  /** Replaces providers by token (e.g. an adapter whose ping fails). */
  overrides?: Array<{ provide: unknown; useValue: unknown }>;
}

/**
 * Builds the HTTP app the same way main.ts does (Fastify adapter, validation, problem+json, request id),
 * with the given modules and a real database.
 */
export async function createTestApp(
  databaseUrl: string,
  imports: Array<Type | DynamicModule>,
  options: TestAppOptions = {},
): Promise<NestFastifyApplication> {
  const config = testConfig({
    DATABASE_URL: databaseUrl,
    ...(options.logTo ? { LOG_LEVEL: 'info' } : {}),
    ...options.env,
  });
  let builder = Test.createTestingModule({
    imports: [
      ConfigModule.forRoot(config),
      LoggingModule.forRoot(config, options.logTo),
      MetricsModule,
      DbModule,
      TimeModule,
      IdsModule,
      InMemoryInfraModule,
      ...imports,
    ],
    providers: options.providers ?? [],
  });
  if (options.clock) builder = builder.overrideProvider(Clock).useValue(options.clock);
  for (const o of options.overrides ?? []) builder = builder.overrideProvider(o.provide).useValue(o.useValue);
  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication<NestFastifyApplication>(createFastifyAdapter(config), {
    bufferLogs: true,
  });
  app.useLogger(app.get(AppLogger));
  await configureHttpApp(app);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  return app;
}
