import type { DynamicModule } from '@nestjs/common';
import type { AppConfig } from '@plt/config';
import { LoggerModule } from 'nestjs-pino';
import type { DestinationStream, LoggerOptions } from 'pino';
import type { Options as HttpLoggerOptions } from 'pino-http';

/**
 * Fields that may hold personal data or secrets (system design §10). They are replaced in every log line, wherever
 * they appear one or two levels deep. Code should not log them in the first place; this is the safety net.
 */
export const REDACTED_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["idempotency-key"]',
  'res.headers["set-cookie"]',
  ...['email', 'phone', 'vin', 'firstName', 'lastName', 'password', 'token'].flatMap((f) => [f, `*.${f}`, `*.*.${f}`]),
];

/** Requests that are not worth a log line (probes and scrapes). */
const QUIET_URLS = new Set(['/health', '/ready', '/metrics']);

export function loggerOptions(config: Pick<AppConfig, 'logLevel' | 'role' | 'env'>): LoggerOptions {
  return {
    level: config.logLevel,
    base: { service: config.role === 'worker' ? 'scheduler-worker' : 'scheduler-api' },
    timestamp: () => `,"time":"${new Date().toISOString()}"`,
    redact: { paths: REDACTED_PATHS, censor: '[redacted]' },
    // Readable output on a developer's terminal; JSON lines everywhere else.
    ...(config.env === 'development'
      ? { transport: { target: 'pino-pretty', options: { singleLine: true, translateTime: 'SYS:HH:MM:ss.l' } } }
      : {}),
  };
}

/**
 * JSON logs through nestjs-pino (ADR-0004, system design §10). Every line written while a request runs carries its
 * `traceId`: the Fastify request id (`X-Request-Id` or a new UUIDv7, see @plt/http). Request lines hold method,
 * route, status and latency, never bodies or headers.
 */
export const LoggingModule = {
  forRoot(config: Pick<AppConfig, 'logLevel' | 'role' | 'env'>, destination?: DestinationStream): DynamicModule {
    const options = loggerOptions(config);
    const http: HttpLoggerOptions = {
      ...options,
      // Tests pass a destination; a transport and a destination cannot be combined.
      ...(destination ? { transport: undefined } : {}),
      // Fastify sets `req.raw.id` for middleware; it is the id echoed in X-Request-Id and errors' traceId.
      genReqId: (req) => String((req as { id?: unknown }).id ?? ''),
      // Lines written during a request carry `traceId` (not the whole request); the completion line adds req/res.
      quietReqLogger: true,
      customAttributeKeys: { reqId: 'traceId' },
      autoLogging: { ignore: (req) => QUIET_URLS.has((req.url ?? '').split('?')[0]!) },
      customLogLevel: (_req, res, error): 'error' | 'warn' | 'info' =>
        error || res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info',
      serializers: {
        req: (req: { method?: string; url?: string }) => ({ method: req.method, url: req.url }),
        res: (res: { statusCode?: number }) => ({ statusCode: res.statusCode }),
      },
    };
    return LoggerModule.forRoot({ pinoHttp: destination ? [http, destination] : http });
  },
};
