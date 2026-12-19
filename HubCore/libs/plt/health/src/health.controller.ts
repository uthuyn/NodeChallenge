import { Controller, Get, Header, HttpCode, Res, ServiceUnavailableException } from '@nestjs/common';
import { HealthCheckService, type HealthCheckResult, HealthIndicatorService } from '@nestjs/terminus';
import { ApiExcludeEndpoint, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Cache } from '@plt/cache';
import { PrismaService } from '@plt/db';
import { EventBus } from '@plt/events';
import { JobQueue } from '@plt/jobs';
import { Metrics } from '@plt/metrics';
import type { FastifyReply } from 'fastify';

/** A dependency that does not answer within this time counts as down. */
export const READY_TIMEOUT_MS = 2_000;

const withTimeout = <T>(work: Promise<T>, ms: number): Promise<T> =>
  Promise.race([
    work,
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error(`no answer within ${ms} ms`)), ms).unref()),
  ]);

/**
 * Probes and metrics (system design §10). `/health`: the process is alive (liveness). `/ready`: PostgreSQL and every
 * configured adapter answer (readiness; in-memory adapters are always up). `/metrics`: Prometheus text format.
 */
@ApiTags('Operations')
@Controller()
export class HealthController {
  constructor(
    private readonly checks: HealthCheckService,
    private readonly indicator: HealthIndicatorService,
    private readonly prisma: PrismaService,
    private readonly bus: EventBus,
    private readonly jobs: JobQueue,
    private readonly cache: Cache,
    private readonly metrics: Metrics,
  ) {}

  @Get('health')
  @ApiOperation({ summary: 'Liveness: the process is running' })
  @ApiResponse({ status: 200, description: '`{ "status": "ok" }`' })
  health(): { status: 'ok' } {
    return { status: 'ok' };
  }

  @Get('ready')
  @ApiOperation({ summary: 'Readiness: PostgreSQL and every configured adapter (Kafka, RabbitMQ, Redis) answer' })
  @ApiResponse({ status: 200, description: 'Ready; `details` lists each dependency and its adapter kind' })
  @ApiResponse({ status: 503, description: 'A dependency is down; `error` names it' })
  async ready(@Res({ passthrough: true }) reply: FastifyReply): Promise<HealthCheckResult> {
    try {
      return await this.checks.check([
        () => this.probe('database', 'postgresql', () => this.prisma.$queryRaw`SELECT 1`),
        () => this.probe('eventBus', this.bus.kind, () => this.bus.ping()),
        () => this.probe('jobQueue', this.jobs.kind, () => this.jobs.ping()),
        () => this.probe('cache', this.cache.kind, () => this.cache.ping()),
      ]);
    } catch (error) {
      if (!(error instanceof ServiceUnavailableException)) throw error;
      // Terminus' own body, not problem+json: load balancers and humans read it as is.
      void reply.status(503);
      return error.getResponse() as HealthCheckResult;
    }
  }

  @Get('metrics')
  @HttpCode(200)
  @Header('cache-control', 'no-store')
  @ApiExcludeEndpoint()
  async scrape(@Res({ passthrough: true }) reply: FastifyReply): Promise<string> {
    const { contentType, body } = await this.metrics.scrape();
    void reply.type(contentType);
    return body;
  }

  private async probe(key: string, kind: string, ping: () => Promise<unknown>) {
    const check = this.indicator.check(key);
    try {
      await withTimeout(ping(), READY_TIMEOUT_MS);
      return check.up({ kind });
    } catch (error) {
      return check.down({ kind, message: error instanceof Error ? error.message : String(error) });
    }
  }
}
