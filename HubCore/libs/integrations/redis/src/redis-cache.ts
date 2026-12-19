import { type OnModuleDestroy, type Provider } from '@nestjs/common';
import { Cache, inMemoryCacheProvider } from '@plt/cache';
import type { AppConfig } from '@plt/config';
import { Redis } from 'ioredis';

/**
 * Cache on Redis (ADR-0009): JSON strings with `EX`. Keys are prefixed `hub:` so the instance can be shared.
 * A Redis outage must not break reads of reference data: errors are treated as cache misses.
 */
export class RedisCache extends Cache implements OnModuleDestroy {
  readonly kind = 'redis';
  private readonly redis: Redis;

  constructor(url: string) {
    super();
    this.redis = new Redis(url, { lazyConnect: true, maxRetriesPerRequest: 1, enableOfflineQueue: true });
  }

  async get<T>(key: string): Promise<T | undefined> {
    const raw = await this.redis.get(`hub:${key}`).catch(() => null);
    return raw === null ? undefined : (JSON.parse(raw) as T);
  }

  async set<T>(key: string, value: T, ttlSeconds: number): Promise<void> {
    await this.redis
      .set(`hub:${key}`, JSON.stringify(value), 'EX', Math.max(1, Math.ceil(ttlSeconds)))
      .catch(() => undefined);
  }

  async delete(key: string): Promise<void> {
    await this.redis.del(`hub:${key}`).catch(() => undefined);
  }

  /** Unlike reads, a ping reports the outage (`/ready`). */
  override async ping(): Promise<void> {
    if (this.redis.status === 'wait') await this.redis.connect();
    await this.redis.ping();
  }

  async onModuleDestroy(): Promise<void> {
    this.redis.disconnect();
  }
}

/** Redis when REDIS_URL is set, otherwise the in-memory cache (ADR-0009). */
export function cacheProvider(config: Pick<AppConfig, 'redisUrl'>): Provider {
  const url = config.redisUrl;
  return url ? { provide: Cache, useFactory: () => new RedisCache(url) } : inMemoryCacheProvider;
}
