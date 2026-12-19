import { Inject, Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { APP_CONFIG, type AppConfig, runsBackgroundWork } from '@plt/config';
import { PrismaService } from '@plt/db';
import { Clock } from '@plt/time';
import type { EventEnvelope } from './event.js';
import { EventBus } from './event-bus.js';

const BATCH = 100;
const BACKOFF_BASE_MS = 1_000;
const BACKOFF_MAX_MS = 5 * 60_000;
/** Published rows are kept this long for inspection, then deleted (system design §8.3). */
export const OUTBOX_RETENTION_MS = 7 * 24 * 60 * 60_000;
const CLEANUP_EVERY_POLLS = 120;

interface OutboxRow {
  id: string;
  type: string;
  type_version: number;
  aggregate_id: string;
  partition_key: string;
  payload: Record<string, unknown>;
  attempts: number;
}

/** 1 s, 2 s, 4 s … capped at 5 min. */
export const backoffMs = (attempts: number): number => Math.min(BACKOFF_BASE_MS * 2 ** (attempts - 1), BACKOFF_MAX_MS);

const toEnvelope = (row: OutboxRow): EventEnvelope => {
  const { eventId: _eventId, type: _type, version: _version, occurredAt, ...payload } = row.payload;
  return {
    eventId: row.id,
    type: row.type,
    version: row.type_version,
    occurredAt: String(occurredAt),
    aggregateId: row.aggregate_id,
    partitionKey: row.partition_key,
    payload,
  };
};

/**
 * Publishes outbox rows to the EventBus (ADR-0009). Rows are taken with `FOR UPDATE SKIP LOCKED`, so several
 * relays can run side by side without publishing one row twice at the same time. A failed publish counts an attempt,
 * keeps the error and backs off. Runs only in the process that does background work (D-27).
 */
@Injectable()
export class OutboxRelay implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger('OutboxRelay');
  private timer: NodeJS.Timeout | undefined;
  private running: Promise<unknown> | undefined;
  private stopped = false;
  private polls = 0;

  constructor(
    private readonly prisma: PrismaService,
    private readonly bus: EventBus,
    private readonly clock: Clock,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  onApplicationBootstrap(): void {
    if (!runsBackgroundWork(this.config)) return;
    this.logger.log(`publishing outbox to the ${this.bus.kind} event bus every ${this.config.outboxPollIntervalMs} ms`);
    this.schedule();
  }

  async onModuleDestroy(): Promise<void> {
    this.stopped = true;
    clearTimeout(this.timer);
    await this.running;
  }

  /** One batch: returns the number of events published. */
  async pollOnce(limit = BATCH): Promise<number> {
    const now = this.clock.now();
    const published = await this.prisma.$transaction(
      async (tx) => {
        const rows = await tx.$queryRaw<OutboxRow[]>`
          SELECT id, type, type_version, aggregate_id, partition_key, payload, attempts
          FROM plt_outbox
          WHERE published_at IS NULL AND next_attempt_at <= ${now}
          ORDER BY created_at, id
          LIMIT ${limit}
          FOR UPDATE SKIP LOCKED`;
        if (rows.length === 0) return 0;
        try {
          await this.bus.publish(rows.map(toEnvelope));
        } catch (error) {
          const message = (error instanceof Error ? error.message : String(error)).slice(0, 500);
          for (const row of rows) {
            await tx.pltOutbox.update({
              where: { id: row.id },
              data: {
                attempts: row.attempts + 1,
                lastError: message,
                nextAttemptAt: new Date(now.getTime() + backoffMs(row.attempts + 1)),
              },
            });
          }
          this.logger.warn({ err: error, events: rows.length }, 'publishing outbox events failed; will retry');
          return 0;
        }
        await tx.pltOutbox.updateMany({ where: { id: { in: rows.map((r) => r.id) } }, data: { publishedAt: now } });
        return rows.length;
      },
      { timeout: 30_000 },
    );
    if (++this.polls % CLEANUP_EVERY_POLLS === 0) await this.cleanup();
    return published;
  }

  /** Deletes published rows older than the retention period. */
  async cleanup(): Promise<number> {
    const before = new Date(this.clock.now().getTime() - OUTBOX_RETENTION_MS);
    const { count } = await this.prisma.pltOutbox.deleteMany({ where: { publishedAt: { lt: before } } });
    return count;
  }

  private schedule(): void {
    if (this.stopped) return;
    this.timer = setTimeout(() => {
      this.running = this.drain()
        .catch((error: unknown) => this.logger.error({ err: error }, 'outbox relay poll failed'))
        .finally(() => this.schedule());
    }, this.config.outboxPollIntervalMs);
  }

  /** Polls until a batch is not full, so a backlog drains without waiting for the next tick. */
  private async drain(): Promise<void> {
    while (!this.stopped && (await this.pollOnce()) === BATCH) {
      // keep going
    }
  }
}
