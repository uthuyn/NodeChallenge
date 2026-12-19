import { z } from 'zod';

const commaList = z
  .string()
  .transform((v) =>
    v
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  )
  .pipe(z.array(z.string().min(1)).min(1));

/** Environment variables read at start-up. Optional infrastructure stays off when its variable is unset. */
export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().min(1).default('0.0.0.0'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  /** Connections per process; size it with PostgreSQL's max_connections in mind (instances × this < max). */
  DB_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
  WEB_ORIGIN: z.url().default('http://localhost:5173'),
  // HTTP protection (D-39). Requests per client IP per minute; 0 turns the limit off (tests, load tests).
  RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(0).max(100_000).default(300),
  /** State-changing requests (POST/PUT/PATCH/DELETE except `:preview` dry runs) per client IP per minute; 0 = off. */
  RATE_LIMIT_WRITES_PER_MINUTE: z.coerce.number().int().min(0).max(10_000).default(30),
  /** Largest request body accepted; a booking is about 300 bytes. Larger → 400 core.unreadable_request. */
  BODY_LIMIT_BYTES: z.coerce.number().int().min(1024).max(1_048_576).default(16_384),
  /** Longest time a request (headers and body) or an idle connection may take before it is closed (slowloris). */
  HTTP_TIMEOUT_MS: z.coerce.number().int().min(1000).max(300_000).default(30_000),
  /** Take the client IP from X-Forwarded-For. Only when the API is reachable through the proxy alone. */
  TRUST_PROXY: z.stringbool().default(false),
  API_DOCS_ENABLED: z.stringbool().optional(),
  KAFKA_BROKERS: commaList.optional(),
  RABBITMQ_URL: z.url({ protocol: /^amqps?$/ }).optional(),
  REDIS_URL: z.url({ protocol: /^rediss?$/ }).optional(),
  // Where the outbox relay, event handlers and job consumers run (D-27).
  BACKGROUND_WORK: z.enum(['auto', 'on', 'off']).default('auto'),
  /** Snowflake worker id of this process (D-36): unique per running instance; 1023 is reserved for the database. */
  SNOWFLAKE_WORKER_ID: z.coerce.number().int().min(0).max(1022).default(0),
  OUTBOX_POLL_INTERVAL_MS: z.coerce.number().int().min(50).max(60_000).default(500),
  // Scheduling (docs/modules/sch, "Configuration").
  SCH_SLOT_GRID_MINUTES: z.coerce.number().int().min(5).max(60).default(15),
  SCH_MAX_DAYS_AHEAD: z.coerce.number().int().min(1).max(365).default(90),
  SCH_LIST_MAX_RANGE_DAYS: z.coerce.number().int().min(1).max(366).default(31),
});

export type Env = z.output<typeof envSchema>;
