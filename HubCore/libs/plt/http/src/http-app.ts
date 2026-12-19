import type { IncomingMessage } from 'node:http';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import { StandardSchemaValidationPipe } from '@nestjs/common';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { APP_CONFIG, type AppConfig } from '@plt/config';
import type { FastifyRequest } from 'fastify';
import { DomainError, InvalidInputError, issuesToDetails, ProblemJsonFilter } from '@plt/errors';
import { Metrics } from '@plt/metrics';
import { v7 as uuidv7 } from 'uuid';
import { registerApiDocs } from './api-docs.js';
import { RateLimitBackend } from './rate-limit-backend.js';

const SAFE_REQUEST_ID = /^[A-Za-z0-9._-]{1,128}$/;

/** The JSON API never serves pages: nothing may load, nothing may frame it. */
const API_CSP = "default-src 'none'; frame-ancestors 'none'";
/** The Scalar page at /docs loads its script and fonts from a CDN and calls the API on this origin. */
export const DOCS_CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net",
  "style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net https://fonts.googleapis.com",
  "font-src 'self' data: https://cdn.jsdelivr.net https://fonts.scalar.com https://fonts.gstatic.com",
  "img-src 'self' data: https:",
  "connect-src 'self' https://cdn.jsdelivr.net",
  "worker-src 'self' blob:",
  "frame-ancestors 'none'",
].join('; ');

/** Headers the HubWeb client sends and reads (ADR-0013); everything else stays same-origin. */
const CORS_ALLOWED_HEADERS = ['content-type', 'idempotency-key', 'x-request-id'];
const CORS_EXPOSED_HEADERS = [
  'location',
  'x-request-id',
  'idempotent-replayed',
  'retry-after',
  'x-ratelimit-limit',
  'x-ratelimit-remaining',
  'x-ratelimit-reset',
];

/** Probes and scraping are never rate limited: an orchestrator or Prometheus must always get through. */
const UNLIMITED_ROUTES = new Set(['/health', '/ready', '/metrics']);
const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/** State-changing request: a write method, except dry-run commands (`…:preview`), which never change anything. */
export const isWrite = (req: Pick<FastifyRequest, 'method' | 'url'>): boolean =>
  WRITE_METHODS.has(req.method) && !req.url.split('?')[0]!.endsWith(':preview');

const DEFAULT_HTTP = { bodyLimitBytes: 16_384, timeoutMs: 30_000, trustProxy: false };

/**
 * The Fastify adapter every HTTP app and test uses. The request id comes from `X-Request-Id` when it is safe to log
 * (letters, digits, `._-`, at most 128 chars), otherwise a new UUIDv7; it is the `traceId` of errors and logs.
 * Bodies above `BODY_LIMIT_BYTES` are refused before they are parsed; a request that takes longer than `HTTP_TIMEOUT_MS`
 * (a client sending its body byte by byte) and an idle connection are closed (D-39).
 */
export function createFastifyAdapter(config?: Pick<AppConfig, 'http'>): FastifyAdapter {
  const http = config?.http ?? DEFAULT_HTTP;
  return new FastifyAdapter({
    bodyLimit: http.bodyLimitBytes,
    requestTimeout: http.timeoutMs,
    connectionTimeout: http.timeoutMs,
    trustProxy: http.trustProxy,
    requestIdHeader: false,
    genReqId: (req: IncomingMessage) => {
      const header = req.headers['x-request-id'];
      return typeof header === 'string' && SAFE_REQUEST_ID.test(header) ? header : uuidv7();
    },
  });
}

/**
 * Shared HTTP setup of main.ts and the tests: Zod validation → `core.invalid_input` details, problem+json errors,
 * `X-Request-Id` echo, security headers, CORS for the web client only, request metrics, and the API docs when enabled.
 */
export async function configureHttpApp(app: NestFastifyApplication): Promise<void> {
  const config = app.get<AppConfig>(APP_CONFIG);
  app.useGlobalPipes(
    new StandardSchemaValidationPipe({
      exceptionFactory: (issues) => new InvalidInputError(issuesToDetails(issues)),
    }),
  );
  app.useGlobalFilters(new ProblemJsonFilter());

  await app.register(helmet, { contentSecurityPolicy: false, crossOriginResourcePolicy: { policy: 'same-site' } });
  await registerRateLimits(app, config);
  app.enableCors({
    origin: [config.webOrigin],
    methods: ['GET', 'POST'],
    allowedHeaders: CORS_ALLOWED_HEADERS,
    exposedHeaders: CORS_EXPOSED_HEADERS,
    maxAge: 600,
  });

  const fastify = app.getHttpAdapter().getInstance();
  fastify.addHook('onSend', async (request, reply) => {
    void reply.header('x-request-id', request.id);
    void reply.header('content-security-policy', API_CSP);
  });

  const metrics = optional(() => app.get(Metrics, { strict: false }));
  if (metrics) {
    const duration = metrics.histogram(
      'http_request_duration_seconds',
      'HTTP requests by route and status (RED: rate, errors, duration)',
      ['method', 'route', 'status_code'],
      [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
    );
    fastify.addHook('onResponse', async (request, reply) => {
      const route = request.routeOptions.url ?? 'unmatched';
      if (route === '/metrics') return;
      duration.observe({ method: request.method, route, status_code: reply.statusCode }, reply.elapsedTime / 1000);
    });
  }

  if (config.apiDocsEnabled) registerApiDocs(app, DOCS_CSP);
}

/**
 * Rate limits per client IP (D-39): all requests, and separately the state-changing ones. Over the limit →
 * `429 core.rate_limited` (problem+json, `Retry-After`). Counted in Redis when a `RateLimitBackend` is bound (shared by
 * every instance; a Redis outage lets requests through rather than failing them), otherwise in this process.
 */
async function registerRateLimits(app: NestFastifyApplication, config: AppConfig): Promise<void> {
  const { rateLimitPerMinute: all, rateLimitWritesPerMinute: writes } = config.http;
  if (all === 0 && writes === 0) return;
  const unlimited = Number.MAX_SAFE_INTEGER;
  const shared = app.get(RateLimitBackend, { strict: false }).client;
  await app.register(rateLimit, {
    ...(shared ? { redis: shared as never, nameSpace: 'hub:rl:', skipOnError: true } : {}),
    global: true,
    hook: 'onRequest',
    timeWindow: 60_000,
    // Two buckets per client: writes are counted apart from everything else, each with its own maximum.
    keyGenerator: (req) => `${req.ip}|${isWrite(req) ? 'w' : 'r'}`,
    max: (req) => (isWrite(req) ? writes || unlimited : all || unlimited),
    allowList: (req) => UNLIMITED_ROUTES.has(req.url.split('?')[0]!),
    addHeadersOnExceeding: { 'x-ratelimit-limit': true, 'x-ratelimit-remaining': true, 'x-ratelimit-reset': true },
    addHeaders: {
      'x-ratelimit-limit': true,
      'x-ratelimit-remaining': true,
      'x-ratelimit-reset': true,
      'retry-after': true,
    },
    errorResponseBuilder: (_req, context) =>
      new DomainError('core.rate_limited', {
        retryAfter: Math.max(1, Math.ceil(context.ttl / 1000)),
        limit: context.max,
      }),
  });
}

function optional<T>(get: () => T): T | undefined {
  try {
    return get();
  } catch {
    return undefined;
  }
}
