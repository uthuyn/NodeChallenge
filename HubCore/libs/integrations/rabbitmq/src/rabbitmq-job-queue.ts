import { Logger, type OnModuleDestroy, type Provider } from '@nestjs/common';
import type { AppConfig } from '@plt/config';
import {
  DEFAULT_MAX_ATTEMPTS,
  type JobHandler,
  JobQueue,
  inMemoryJobQueueProvider,
  type ProcessOptions,
  withJobMetrics,
} from '@plt/jobs';
import { Metrics } from '@plt/metrics';
import { type ChannelModel, type ConfirmChannel, connect } from 'amqplib';

const ATTEMPT_HEADER = 'x-hub-attempt';

/**
 * JobQueue on RabbitMQ (ADR-0009). Per job name three durable queues: `<name>` (work), `<name>.retry` (messages wait
 * there for their backoff, then dead-letter back to `<name>`), `<name>.dlq` (jobs out of attempts). Messages are
 * persistent and published with confirms; a job is acked only after its handler finished or it was moved on.
 */
export class RabbitMqJobQueue extends JobQueue implements OnModuleDestroy {
  readonly kind = 'rabbitmq';
  private readonly logger = new Logger('RabbitMqJobQueue');
  private connection: Promise<ChannelModel> | undefined;
  private publishChannel: Promise<ConfirmChannel> | undefined;
  private readonly consumerChannels: ConfirmChannel[] = [];
  private readonly declared = new Set<string>();

  constructor(
    private readonly url: string,
    private readonly backoffBaseMs = 1_000,
  ) {
    super();
  }

  async enqueue<P>(name: string, payload: P, options: { jobId: string }): Promise<void> {
    const channel = await this.channel();
    await this.declare(channel, name);
    await this.send(channel, name, { payload, attempt: 1 }, options.jobId);
  }

  async process<P>(name: string, handler: JobHandler<P>, options: ProcessOptions = {}): Promise<void> {
    const maxAttempts = options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
    const channel = await (await this.conn()).createConfirmChannel();
    this.consumerChannels.push(channel);
    await this.declare(channel, name);
    await channel.prefetch(options.concurrency ?? 1);
    await channel.consume(name, (message) => {
      if (!message) return;
      void (async () => {
        const jobId = String(message.properties.messageId);
        const body = JSON.parse(message.content.toString('utf8')) as { payload: P; attempt: number };
        try {
          await handler({ id: jobId, name, payload: body.payload, attempt: body.attempt });
        } catch (error) {
          const text = error instanceof Error ? error.message : String(error);
          if (body.attempt >= maxAttempts) {
            await this.send(channel, `${name}.dlq`, { ...body, error: text }, jobId);
            this.onJobFailed(name, true);
            this.logger.error({ jobId, job: name, attempt: body.attempt, error: text }, 'job dead-lettered');
          } else {
            this.onJobFailed(name, false);
            const delay = this.backoffBaseMs * 2 ** (body.attempt - 1);
            await this.send(
              channel,
              `${name}.retry`,
              { payload: body.payload, attempt: body.attempt + 1 },
              jobId,
              delay,
            );
            this.logger.warn({ jobId, job: name, attempt: body.attempt, retryInMs: delay }, 'job failed; retrying');
          }
        }
        channel.ack(message);
      })().catch((error: unknown) => {
        // Could not even move the message on: leave it to RabbitMQ to redeliver.
        this.logger.error({ err: error, job: name }, 'job handling failed');
        channel.nack(message, false, true);
      });
    });
  }

  override async ping(): Promise<void> {
    // A confirm channel only opens on a live connection.
    await this.channel();
  }

  async onModuleDestroy(): Promise<void> {
    await Promise.allSettled(this.consumerChannels.map((c) => c.close()));
    if (this.publishChannel) await (await this.publishChannel).close().catch(() => undefined);
    if (this.connection) await (await this.connection).close().catch(() => undefined);
  }

  private conn(): Promise<ChannelModel> {
    this.connection ??= connect(this.url);
    return this.connection;
  }

  private channel(): Promise<ConfirmChannel> {
    this.publishChannel ??= this.conn().then((c) => c.createConfirmChannel());
    return this.publishChannel;
  }

  private async declare(channel: ConfirmChannel, name: string): Promise<void> {
    if (this.declared.has(name)) return;
    await channel.assertQueue(name, { durable: true });
    await channel.assertQueue(`${name}.retry`, {
      durable: true,
      deadLetterExchange: '',
      deadLetterRoutingKey: name,
    });
    await channel.assertQueue(`${name}.dlq`, { durable: true });
    this.declared.add(name);
  }

  private async send(
    channel: ConfirmChannel,
    queue: string,
    body: object,
    jobId: string,
    delayMs?: number,
  ): Promise<void> {
    channel.sendToQueue(queue, Buffer.from(JSON.stringify(body)), {
      persistent: true,
      messageId: jobId,
      contentType: 'application/json',
      headers: { [ATTEMPT_HEADER]: (body as { attempt?: number }).attempt ?? 1 },
      ...(delayMs === undefined ? {} : { expiration: String(delayMs) }),
    });
    await channel.waitForConfirms();
  }
}

/** RabbitMQ when RABBITMQ_URL is set, otherwise the in-memory queue (ADR-0009). */
export function jobQueueProvider(config: Pick<AppConfig, 'rabbitmqUrl'>): Provider {
  const url = config.rabbitmqUrl;
  return url
    ? {
        provide: JobQueue,
        useFactory: (metrics?: Metrics) => withJobMetrics(new RabbitMqJobQueue(url), metrics),
        inject: [{ token: Metrics, optional: true }],
      }
    : inMemoryJobQueueProvider;
}
