import { Clock } from '@plt/time';

/**
 * Port for a shared cache of JSON values (ADR-0009). Used only for slow-changing reference data; booking
 * correctness never depends on it (availability is always read from PostgreSQL).
 */
export abstract class Cache {
  abstract get<T>(key: string): Promise<T | undefined>;
  abstract set<T>(key: string, value: T, ttlSeconds: number): Promise<void>;
  abstract delete(key: string): Promise<void>;
  abstract readonly kind: string;
  /** Throws when the backing service cannot be reached (`/ready`). The in-memory adapter is always reachable. */
  async ping(): Promise<void> {}

  /** Returns the cached value or loads, stores and returns it. `null`/`undefined` are not cached. */
  async wrap<T>(key: string, ttlSeconds: number, load: () => Promise<T>): Promise<T> {
    const hit = await this.get<T>(key);
    if (hit !== undefined) return hit;
    const value = await load();
    if (value !== null && value !== undefined) await this.set(key, value, ttlSeconds);
    return value;
  }
}

/** Default adapter when REDIS_URL is not set: per process, TTL on the injected clock, oldest entry evicted first. */
// Built with a factory, not by Nest's injector: the constructor takes a plain number.
export class InMemoryCache extends Cache {
  readonly kind: string = 'in-memory';
  private readonly entries = new Map<string, { json: string; expiresAt: number }>();

  constructor(
    private readonly clock: Clock,
    private readonly maxEntries = 10_000,
  ) {
    super();
  }

  async get<T>(key: string): Promise<T | undefined> {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= this.clock.now().getTime()) {
      this.entries.delete(key);
      return undefined;
    }
    // Stored as JSON, like Redis, so callers see the same types with either adapter.
    return JSON.parse(entry.json) as T;
  }

  async set<T>(key: string, value: T, ttlSeconds: number): Promise<void> {
    this.entries.delete(key);
    this.entries.set(key, { json: JSON.stringify(value), expiresAt: this.clock.now().getTime() + ttlSeconds * 1000 });
    if (this.entries.size > this.maxEntries) this.entries.delete(this.entries.keys().next().value!);
  }

  async delete(key: string): Promise<void> {
    this.entries.delete(key);
  }
}

/** Binds Cache to the in-memory adapter (the default when Redis is not configured). */
export const inMemoryCacheProvider = {
  provide: Cache,
  useFactory: (clock: Clock) => new InMemoryCache(clock),
  inject: [Clock],
};
