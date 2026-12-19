import { ApiHeader } from '@nestjs/swagger';
import { createHash } from 'node:crypto';
import {
  applyDecorators,
  type CallHandler,
  type ExecutionContext,
  Injectable,
  type NestInterceptor,
  UseInterceptors,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PrismaService } from '@plt/db';
import { DomainError, InvalidInputError } from '@plt/errors';
import { Clock } from '@plt/time';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { catchError, from, mergeMap, type Observable, of } from 'rxjs';

const HEADER = 'idempotency-key';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** A claim older than this may be taken over (the first request died without releasing it). */
export const CLAIM_TTL_MS = 60_000;
/** How long a completed response is replayed (BR-SCH-10). */
export const RESPONSE_TTL_MS = 24 * 60 * 60_000;
/** Nest's metadata key for @HttpCode. */
const HTTP_CODE_METADATA = '__httpCode__';

/** Sorted-key JSON, so `{a,b}` and `{b,a}` are the same request. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

/**
 * Idempotency-Key handling (D-25, docs/architecture/conventions.md §5):
 * - the key (a UUID) is required;
 * - the first request claims the key, runs, and on success stores status, body and Location for 24 h;
 * - a repeat with the same request replays the stored response with `Idempotent-Replayed: true`;
 * - a repeat with a different request → `409 core.idempotency_key_reused`;
 * - a repeat while the first still runs → `409 core.idempotency_request_in_progress` + `Retry-After`;
 * - an error releases the claim, so a retry runs again (nothing was written).
 */
@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly reflector: Reflector,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    return from(this.begin(context)).pipe(
      mergeMap((claim) => {
        if (claim.kind === 'replay') return of(claim.body);
        return next.handle().pipe(
          mergeMap(async (body: unknown) => {
            await this.complete(context, claim.key, body);
            return body;
          }),
          catchError(async (error: unknown) => {
            await this.release(claim.key);
            throw error;
          }),
        );
      }),
    );
  }

  private async begin(
    context: ExecutionContext,
  ): Promise<{ kind: 'run'; key: string } | { kind: 'replay'; body: unknown }> {
    const request = context.switchToHttp().getRequest<FastifyRequest>();
    const reply = context.switchToHttp().getResponse<FastifyReply>();
    const key = request.headers[HEADER];
    if (typeof key !== 'string' || key.length === 0) {
      throw new InvalidInputError([
        { field: 'Idempotency-Key', rule: 'required', message: 'The Idempotency-Key header is required.' },
      ]);
    }
    if (!UUID.test(key)) {
      throw new InvalidInputError([
        { field: 'Idempotency-Key', rule: 'format', message: 'The Idempotency-Key header must be a UUID.' },
      ]);
    }
    const hash = createHash('sha256')
      .update(canonicalJson([request.method, request.routeOptions.url, request.body ?? null]))
      .digest('hex');

    for (let attempt = 0; attempt < 2; attempt++) {
      const now = this.clock.now();
      const claimed = await this.prisma.$executeRaw`
        INSERT INTO plt_idempotency_key (key, request_hash, status, expires_at)
        VALUES (${key}, ${hash}, 'in_progress', ${new Date(now.getTime() + CLAIM_TTL_MS)})
        ON CONFLICT (key) DO UPDATE
          SET request_hash = EXCLUDED.request_hash, status = 'in_progress', status_code = NULL,
              response_body = NULL, location = NULL, created_at = now(), expires_at = EXCLUDED.expires_at
          WHERE plt_idempotency_key.expires_at <= ${now}`;
      if (claimed === 1) return { kind: 'run', key };

      const row = await this.prisma.pltIdempotencyKey.findUnique({ where: { key } });
      if (!row) continue; // released between our insert and read: try to claim again
      if (row.requestHash !== hash) throw new DomainError('core.idempotency_key_reused', { key });
      if (row.status !== 'completed') {
        throw new DomainError('core.idempotency_request_in_progress', { key, retryAfter: 1 });
      }
      void reply.header('idempotent-replayed', 'true');
      if (row.location) void reply.header('location', row.location);
      return { kind: 'replay', body: row.responseBody };
    }
    throw new DomainError('core.idempotency_request_in_progress', { key, retryAfter: 1 });
  }

  private async complete(context: ExecutionContext, key: string, body: unknown): Promise<void> {
    const request = context.switchToHttp().getRequest<FastifyRequest>();
    const reply = context.switchToHttp().getResponse<FastifyReply>();
    const status =
      this.reflector.get<number | undefined>(HTTP_CODE_METADATA, context.getHandler()) ??
      (request.method === 'POST' ? 201 : 200);
    const location = reply.getHeader('location');
    await this.prisma.pltIdempotencyKey.update({
      where: { key },
      data: {
        status: 'completed',
        statusCode: status,
        responseBody: (body ?? null) as object,
        location: typeof location === 'string' ? location : null,
        expiresAt: new Date(this.clock.now().getTime() + RESPONSE_TTL_MS),
      },
    });
  }

  private async release(key: string): Promise<void> {
    await this.prisma.pltIdempotencyKey.deleteMany({ where: { key, status: 'in_progress' } });
  }
}

/** Marks a route as idempotent: `Idempotency-Key` is required and repeats are replayed (D-25). */
export const Idempotent = (): MethodDecorator & ClassDecorator =>
  applyDecorators(
    UseInterceptors(IdempotencyInterceptor),
    ApiHeader({
      name: 'Idempotency-Key',
      required: true,
      description:
        'A new UUID per booking attempt. Retrying with the same key and body replays the first response ' +
        '(`Idempotent-Replayed: true`) instead of booking twice (D-25).',
      schema: { type: 'string', format: 'uuid' },
    }),
  );
