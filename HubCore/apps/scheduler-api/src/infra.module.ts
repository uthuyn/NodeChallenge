import { type DynamicModule, Global, Module } from '@nestjs/common';
import { eventBusProvider } from '@int/kafka';
import { jobQueueProvider } from '@int/rabbitmq';
import { cacheProvider, rateLimitBackendProvider } from '@int/redis';
import { Cache } from '@plt/cache';
import type { AppConfig } from '@plt/config';
import { EventBus } from '@plt/events';
import { RateLimitBackend } from '@plt/http';
import { JobQueue } from '@plt/jobs';

/**
 * Binds the EventBus, JobQueue and Cache ports (ADR-0009): Kafka, RabbitMQ and Redis only when their setting is
 * present, otherwise the in-memory adapters. With Redis the rate limits are also counted there (D-39).
 */
@Global()
@Module({})
export class InfraModule {
  static register(config: AppConfig): DynamicModule {
    return {
      module: InfraModule,
      providers: [
        eventBusProvider(config),
        jobQueueProvider(config),
        cacheProvider(config),
        rateLimitBackendProvider(config),
      ],
      exports: [EventBus, JobQueue, Cache, RateLimitBackend],
    };
  }
}
