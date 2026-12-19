import { Injectable, type OnModuleInit, Optional } from '@nestjs/common';
import { PrismaService } from '@plt/db';
import { Metrics } from '@plt/metrics';

/**
 * Outbox health as gauges, read from the table when Prometheus scrapes (system design §10): how many events wait and
 * how old the oldest one is. Lag above 30 s is the proposed alert; it means the relay or the broker is stuck.
 */
@Injectable()
export class OutboxMetrics implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly metrics?: Metrics,
  ) {}

  onModuleInit(): void {
    if (!this.metrics) return;
    this.metrics.gauge('plt_outbox_pending', 'Outbox events not yet published', () =>
      this.prisma.pltOutbox.count({ where: { publishedAt: null } }),
    );
    this.metrics.gauge('plt_outbox_lag_seconds', 'Age of the oldest unpublished outbox event', async () => {
      const [row] = await this.prisma.$queryRaw<Array<{ lag: number | null }>>`
        SELECT EXTRACT(EPOCH FROM (now() - min(created_at)))::float8 AS lag FROM plt_outbox WHERE published_at IS NULL`;
      return row?.lag ?? 0;
    });
  }
}
