import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig, runsBackgroundWork } from '../src/index.js';

const DB = { DATABASE_URL: 'postgresql://hub:hub@localhost:5432/hub' };

describe('loadConfig', () => {
  it('uses safe defaults when only the database is set', () => {
    const c = loadConfig(DB);
    expect(c).toMatchObject({
      env: 'development',
      host: '0.0.0.0',
      port: 3000,
      apiDocsEnabled: true,
      databasePoolMax: 10,
      http: {
        rateLimitPerMinute: 300,
        rateLimitWritesPerMinute: 30,
        bodyLimitBytes: 16_384,
        timeoutMs: 30_000,
        trustProxy: false,
      },
    });
    expect(c.kafka).toBeUndefined();
    expect(c.rabbitmqUrl).toBeUndefined();
    expect(c.redisUrl).toBeUndefined();
  });

  it('turns API docs off in production unless enabled explicitly', () => {
    expect(loadConfig({ ...DB, NODE_ENV: 'production' }).apiDocsEnabled).toBe(false);
    expect(loadConfig({ ...DB, NODE_ENV: 'production', API_DOCS_ENABLED: 'true' }).apiDocsEnabled).toBe(true);
  });

  it('enables optional infrastructure only when its variable is set', () => {
    const c = loadConfig({
      ...DB,
      KAFKA_BROKERS: 'k1:9092, k2:9092',
      RABBITMQ_URL: 'amqp://u:p@mq:5672',
      REDIS_URL: 'redis://cache:6379',
    });
    expect(c.kafka).toEqual({ brokers: ['k1:9092', 'k2:9092'] });
    expect(c.rabbitmqUrl).toBe('amqp://u:p@mq:5672');
    expect(c.redisUrl).toBe('redis://cache:6379');
  });

  it('D-39 rate limits can be turned off, the body limit stays within 1 KiB…1 MiB, proxies are trusted only on request', () => {
    expect(loadConfig({ ...DB, RATE_LIMIT_PER_MINUTE: '0' }).http.rateLimitPerMinute).toBe(0);
    expect(() => loadConfig({ ...DB, BODY_LIMIT_BYTES: '100' })).toThrow(/BODY_LIMIT_BYTES/);
    expect(() => loadConfig({ ...DB, BODY_LIMIT_BYTES: String(2 ** 21) })).toThrow(/BODY_LIMIT_BYTES/);
    expect(loadConfig({ ...DB, TRUST_PROXY: 'true' }).http.trustProxy).toBe(true);
  });

  it('requires the database URL', () => {
    expect(() => loadConfig({})).toThrow(/DATABASE_URL/);
  });

  it('names every bad variable without echoing secret values', () => {
    const secret = 'mysql://admin:TopSecret@db/x';
    let error: unknown;
    try {
      loadConfig({ PORT: '99999', DATABASE_URL: secret });
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(ConfigError);
    const { problems, message } = error as ConfigError;
    expect(problems.map((p) => p.split(':')[0])).toEqual(['PORT', 'DATABASE_URL']);
    expect(message).not.toContain('TopSecret');
  });
});

describe('D-27 where background work runs', () => {
  const base = { DATABASE_URL: 'postgresql://hub:hub@localhost:5432/hub' };
  it.each([
    ['api', {}, true],
    ['worker', {}, false],
    ['api', { KAFKA_BROKERS: 'k:9092' }, false],
    ['worker', { KAFKA_BROKERS: 'k:9092' }, true],
    ['api', { REDIS_URL: 'redis://r:6379', RABBITMQ_URL: 'amqp://q:5672' }, true],
    ['worker', { BACKGROUND_WORK: 'on' }, true],
    ['api', { BACKGROUND_WORK: 'off' }, false],
  ] as const)('%s with %o → %s', (role, env, expected) => {
    expect(runsBackgroundWork(loadConfig({ ...base, ...env }, role))).toBe(expected);
  });
});
