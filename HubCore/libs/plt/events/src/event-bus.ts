import { Injectable, Logger } from '@nestjs/common';
import type { EventEnvelope } from './event.js';

export type EventHandler = (event: EventEnvelope) => Promise<void>;

/**
 * Port for publishing domain events and consuming them (ADR-0009). Delivery is at least once: a handler may see an
 * event twice and must de-duplicate by `eventId` (conventions §6). Publish resolves once the bus has accepted the
 * events durably; the outbox relay marks rows published only then.
 */
export abstract class EventBus {
  abstract publish(events: EventEnvelope[]): Promise<void>;
  /** `group` names the consumer: each group receives every event of the given types once (Kafka consumer group). */
  abstract subscribe(group: string, types: string[], handler: EventHandler): Promise<void>;
  /** Short name for logs and /ready. */
  abstract readonly kind: string;
  /** Throws when the backing service cannot be reached (`/ready`). The in-memory adapter is always reachable. */
  async ping(): Promise<void> {}
}

/**
 * Default adapter when KAFKA_BROKERS is not set: delivers to the handlers of this process, in order. A failing
 * handler fails the publish, so the relay retries the event (at least once). Events of a type nobody subscribes to
 * are accepted and dropped.
 */
@Injectable()
export class InMemoryEventBus extends EventBus {
  readonly kind: string = 'in-memory';
  private readonly logger = new Logger('EventBus');
  private readonly subscriptions: { group: string; types: Set<string>; handler: EventHandler }[] = [];

  async publish(events: EventEnvelope[]): Promise<void> {
    for (const event of events) {
      for (const s of this.subscriptions) {
        if (!s.types.has(event.type)) continue;
        try {
          await s.handler(event);
        } catch (error) {
          this.logger.warn({ err: error, group: s.group, eventId: event.eventId, type: event.type }, 'handler failed');
          throw error;
        }
      }
    }
  }

  async subscribe(group: string, types: string[], handler: EventHandler): Promise<void> {
    this.subscriptions.push({ group, types: new Set(types), handler });
  }
}

/** Binds EventBus to the in-memory adapter (the default when Kafka is not configured). */
export const inMemoryEventBusProvider = { provide: EventBus, useClass: InMemoryEventBus };
