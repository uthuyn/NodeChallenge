import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { catalogEntry, renderMessage } from './catalog.js';
import { DomainError, type ErrorDetail } from './domain-error.js';

export interface ProblemBody {
  code: string;
  message: string;
  params: Record<string, unknown>;
  details?: ErrorDetail[];
  traceId: string;
}

/** Fastify errors raised before a route runs (body parsing, content type). */
const FASTIFY_UNREADABLE = new Set([
  'FST_ERR_CTP_INVALID_JSON_BODY',
  'FST_ERR_CTP_EMPTY_JSON_BODY',
  'FST_ERR_CTP_INVALID_MEDIA_TYPE',
  'FST_ERR_CTP_BODY_TOO_LARGE',
  'FST_ERR_CTP_INVALID_CONTENT_LENGTH',
]);

/**
 * Renders every error as `application/problem+json` with the body of docs/architecture/errors.md §2.
 * Unknown errors become `500 core.unexpected_error`; their details go to the log, never to the client.
 */
@Catch()
export class ProblemJsonFilter implements ExceptionFilter {
  private readonly logger = new Logger('HTTP');

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<FastifyRequest>();
    const reply = http.getResponse<FastifyReply>();
    const traceId = String(request.id);

    const error = this.toDomainError(exception);
    const entry = catalogEntry(error.code) ?? catalogEntry('core.unexpected_error')!;
    const code = catalogEntry(error.code) ? error.code : 'core.unexpected_error';
    const params = code === 'core.unexpected_error' ? { traceId } : error.params;

    if (entry.status >= 500) {
      this.logger.error({ err: exception, traceId, method: request.method, url: request.url }, 'request failed');
    }

    const body: ProblemBody = {
      code,
      message: renderMessage(entry.message, params),
      params,
      ...(error.details ? { details: error.details } : {}),
      traceId,
    };
    void reply.status(entry.status).header('content-type', 'application/problem+json; charset=utf-8');
    // conventions.md §5: Retry-After on 409 core.idempotency_request_in_progress, 429 core.rate_limited and 503.
    if (typeof params.retryAfter === 'number') void reply.header('retry-after', String(params.retryAfter));
    void reply.send(body);
  }

  private toDomainError(exception: unknown): DomainError {
    if (exception instanceof DomainError) return exception;
    // Nest wraps Fastify's parser errors in an HttpException and keeps the original as `cause`.
    const raw = exception as { code?: unknown; cause?: { code?: unknown } } | null;
    const fastifyCode = raw?.code ?? raw?.cause?.code;
    if (typeof fastifyCode === 'string' && FASTIFY_UNREADABLE.has(fastifyCode)) {
      return new DomainError('core.unreadable_request');
    }
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      if (status === 404) return new DomainError('core.not_found', { resource: 'route', id: '' });
      if (status === 400) return new DomainError('core.invalid_input', {}, []);
      if (status === 413 || status === 415) return new DomainError('core.unreadable_request');
      if (status === 429) return new DomainError('core.rate_limited', { retryAfter: 60 });
      if (status === 503) return new DomainError('core.service_unavailable');
    }
    return new DomainError('core.unexpected_error');
  }
}
