import { type OnModuleDestroy, type Provider } from '@nestjs/common';
import type { AppConfig } from '@plt/config';
import { inProcessRateLimitBackendProvider, RateLimitBackend } from '@plt/http';
import { Redis } from 'ioredis';

/**
 * Shared counters for the rate limits on Redis (D-39). Commands wait for the connection (so the first requests after
 * start-up are counted too), but with a short connect timeout and one retry: when Redis is down the limiter skips
 * counting (fails open) instead of holding requests. Connection errors are logged by `/ready`, not thrown here.
 */
export class RedisRateLimitBackend extends RateLimitBackend implements OnModuleDestroy {
  readonly client: Redis;

  constructor(url: string) {
    super();
    this.client = new Redis(url, { connectTimeout: 500, maxRetriesPerRequest: 1, enableOfflineQueue: true });
    this.client.on('error', () => undefined); // an outage shows on /ready (cache ping); here it only skips counting
  }

  async onModuleDestroy(): Promise<void> {
    this.client.disconnect();
  }
}

/** Redis when REDIS_URL is set, otherwise counted per process. */
export function rateLimitBackendProvider(config: Pick<AppConfig, 'redisUrl'>): Provider {
  const url = config.redisUrl;
  return url
    ? { provide: RateLimitBackend, useFactory: () => new RedisRateLimitBackend(url) }
    : inProcessRateLimitBackendProvider;
}
