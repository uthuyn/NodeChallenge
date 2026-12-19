import { Module } from '@nestjs/common';
import { OutboxMetrics } from './outbox-metrics.js';
import { OutboxRelay } from './outbox-relay.js';

/**
 * Provides the outbox relay (it starts itself only in the process that runs background work, D-27) and the outbox
 * gauges.
 */
@Module({ providers: [OutboxRelay, OutboxMetrics], exports: [OutboxRelay] })
export class OutboxModule {}
