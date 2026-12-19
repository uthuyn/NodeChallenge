import { envSchema } from './env.schema.js';

/** Typed, camelCase configuration. The only place that reads process.env is the app's main.ts, through loadConfig. */
export type ProcessRole = 'api' | 'worker';

export interface AppConfig {
  /** Which app this process is; set by its main.ts. */
  role: ProcessRole;
  env: 'development' | 'test' | 'production';
  host: string;
  port: number;
  logLevel: 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace' | 'silent';
  databaseUrl: string;
  webOrigin: string;
  http: {
    rateLimitPerMinute: number;
    rateLimitWritesPerMinute: number;
    bodyLimitBytes: number;
    timeoutMs: number;
    trustProxy: boolean;
  };
  apiDocsEnabled: boolean;
  /** Set only when the infrastructure is configured; otherwise in-memory adapters are used. */
  kafka: { brokers: string[] } | undefined;
  rabbitmqUrl: string | undefined;
  redisUrl: string | undefined;
  backgroundWork: 'auto' | 'on' | 'off';
  outboxPollIntervalMs: number;
  databasePoolMax: number;
  snowflakeWorkerId: number;
  /** Scheduling settings (docs/modules/sch, "Configuration"). */
  sch: { slotGridMinutes: number; maxDaysAhead: number; listMaxRangeDays: number };
}

export class ConfigError extends Error {
  constructor(readonly problems: string[]) {
    super(`Invalid configuration:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
    this.name = 'ConfigError';
  }
}

/**
 * Validates the environment and returns the typed config. Throws ConfigError naming every bad variable;
 * the values themselves are never echoed, because they may be secrets.
 */
export function loadConfig(source: Record<string, string | undefined>, role: ProcessRole = 'api'): AppConfig {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    throw new ConfigError(parsed.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`));
  }
  const e = parsed.data;
  return {
    role,
    env: e.NODE_ENV,
    host: e.HOST,
    port: e.PORT,
    logLevel: e.LOG_LEVEL,
    databaseUrl: e.DATABASE_URL,
    webOrigin: e.WEB_ORIGIN,
    http: {
      rateLimitPerMinute: e.RATE_LIMIT_PER_MINUTE,
      rateLimitWritesPerMinute: e.RATE_LIMIT_WRITES_PER_MINUTE,
      bodyLimitBytes: e.BODY_LIMIT_BYTES,
      timeoutMs: e.HTTP_TIMEOUT_MS,
      trustProxy: e.TRUST_PROXY,
    },
    apiDocsEnabled: e.API_DOCS_ENABLED ?? e.NODE_ENV !== 'production',
    kafka: e.KAFKA_BROKERS ? { brokers: e.KAFKA_BROKERS } : undefined,
    rabbitmqUrl: e.RABBITMQ_URL,
    redisUrl: e.REDIS_URL,
    backgroundWork: e.BACKGROUND_WORK,
    outboxPollIntervalMs: e.OUTBOX_POLL_INTERVAL_MS,
    databasePoolMax: e.DB_POOL_MAX,
    snowflakeWorkerId: e.SNOWFLAKE_WORKER_ID,
    sch: {
      slotGridMinutes: e.SCH_SLOT_GRID_MINUTES,
      maxDaysAhead: e.SCH_MAX_DAYS_AHEAD,
      listMaxRangeDays: e.SCH_LIST_MAX_RANGE_DAYS,
    },
  };
}

/**
 * D-27: background work (outbox relay, event handlers, job consumers) runs where events arrive. With the in-memory
 * bus that is the API process; with Kafka it is the worker. `BACKGROUND_WORK=on|off` overrides the rule.
 */
export function runsBackgroundWork(config: Pick<AppConfig, 'role' | 'backgroundWork' | 'kafka'>): boolean {
  if (config.backgroundWork !== 'auto') return config.backgroundWork === 'on';
  return config.kafka ? config.role === 'worker' : config.role === 'api';
}
