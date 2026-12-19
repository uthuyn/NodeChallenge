import kafkaLib from '@confluentinc/kafka-javascript';
import { Logger, type OnModuleDestroy, type Provider } from '@nestjs/common';
import type { AppConfig } from '@plt/config';
import { EventBus, type EventEnvelope, type EventHandler, inMemoryEventBusProvider } from '@plt/events';

const { KafkaJS } = kafkaLib;
type Producer = ReturnType<InstanceType<typeof KafkaJS.Kafka>['producer']>;
type Consumer = ReturnType<InstanceType<typeof KafkaJS.Kafka>['consumer']>;
type Admin = ReturnType<InstanceType<typeof KafkaJS.Kafka>['admin']>;

const PARTITIONS = 3;

/**
 * EventBus on Kafka (ADR-0009): one topic per event type (`sch.appointment.confirmed`), message key = partition key
 * (dealership id), so the events of one dealership stay in order. Idempotent producer with `acks=all`; publish
 * resolves after the brokers acknowledged. A consumer group per subscriber; a handler error makes the consumer read
 * the message again (at least once).
 */
export class KafkaEventBus extends EventBus implements OnModuleDestroy {
  readonly kind = 'kafka';
  private readonly logger = new Logger('KafkaEventBus');
  private readonly kafka: InstanceType<typeof KafkaJS.Kafka>;
  private producer: Promise<Producer> | undefined;
  private admin: Promise<Admin> | undefined;
  private readonly knownTopics = new Set<string>();
  private readonly consumers: Consumer[] = [];

  constructor(brokers: string[], clientId = 'hub') {
    super();
    this.kafka = new KafkaJS.Kafka({ kafkaJS: { brokers, clientId, logLevel: KafkaJS.logLevel.WARN } });
  }

  async publish(events: EventEnvelope[]): Promise<void> {
    if (events.length === 0) return;
    await this.ensureTopics(events.map((e) => e.type));
    const producer = await this.getProducer();
    const byTopic = new Map<string, EventEnvelope[]>();
    for (const e of events) byTopic.set(e.type, [...(byTopic.get(e.type) ?? []), e]);
    await producer.sendBatch({
      topicMessages: [...byTopic].map(([topic, list]) => ({
        topic,
        messages: list.map((e) => ({
          key: e.partitionKey,
          value: JSON.stringify(e),
          headers: { eventId: e.eventId, type: e.type, version: String(e.version) },
        })),
      })),
    });
  }

  async subscribe(group: string, types: string[], handler: EventHandler): Promise<void> {
    await this.ensureTopics(types);
    const consumer = this.kafka.consumer({ kafkaJS: { groupId: group, fromBeginning: true } });
    await consumer.connect();
    await consumer.subscribe({ topics: types });
    await consumer.run({
      eachMessage: async ({ message, topic }) => {
        if (!message.value) return;
        const event = JSON.parse(message.value.toString('utf8')) as EventEnvelope;
        try {
          await handler(event);
        } catch (error) {
          this.logger.warn(
            { err: error, group, topic, eventId: event.eventId },
            'handler failed; message is read again',
          );
          throw error;
        }
      },
    });
    this.consumers.push(consumer);
  }

  override async ping(): Promise<void> {
    this.admin ??= (async () => {
      const a = this.kafka.admin();
      await a.connect();
      return a;
    })();
    await (await this.admin).listTopics();
  }

  async onModuleDestroy(): Promise<void> {
    await Promise.allSettled(this.consumers.map((c) => c.disconnect()));
    if (this.producer) await (await this.producer).disconnect().catch(() => undefined);
    if (this.admin) await (await this.admin).disconnect().catch(() => undefined);
  }

  private getProducer(): Promise<Producer> {
    this.producer ??= (async () => {
      const p = this.kafka.producer({ kafkaJS: { idempotent: true, acks: -1 } });
      await p.connect();
      return p;
    })();
    return this.producer;
  }

  /** Creates missing topics once per process (brokers may have auto-creation off). */
  private async ensureTopics(types: string[]): Promise<void> {
    const missing = [...new Set(types)].filter((t) => !this.knownTopics.has(t));
    if (missing.length === 0) return;
    this.admin ??= (async () => {
      const a = this.kafka.admin();
      await a.connect();
      return a;
    })();
    const admin = await this.admin;
    const existing = new Set(await admin.listTopics());
    const create = missing.filter((t) => !existing.has(t));
    if (create.length > 0) {
      await admin
        .createTopics({ topics: create.map((topic) => ({ topic, numPartitions: PARTITIONS })) })
        .catch((error: unknown) => {
          // Another process created it in the meantime.
          if (!String((error as Error).message).includes('exists')) throw error;
        });
    }
    for (const t of missing) this.knownTopics.add(t);
  }
}

/** Kafka when KAFKA_BROKERS is set, otherwise the in-memory bus (ADR-0009). */
export function eventBusProvider(config: Pick<AppConfig, 'kafka'>): Provider {
  const kafka = config.kafka;
  return kafka ? { provide: EventBus, useFactory: () => new KafkaEventBus(kafka.brokers) } : inMemoryEventBusProvider;
}
