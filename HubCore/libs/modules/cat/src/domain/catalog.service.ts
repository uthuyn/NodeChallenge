import { Injectable } from '@nestjs/common';
import { Cache } from '@plt/cache';
import { decodeCursor, idCursor, type Page, toPage } from '@plt/paging';
import type { ServiceType } from './service-type.js';
import { ServiceTypeRepository } from './service-type.repository.js';

export const SERVICE_TYPE_TTL_SECONDS = 300;
const key = (id: string) => `cat:service-type:v1:${id}`;

/** Public service of `cat` (exported from index.ts), used by `sch` through its ServiceCatalog port. */
@Injectable()
export class CatalogService {
  constructor(
    private readonly repository: ServiceTypeRepository,
    private readonly cache: Cache,
  ) {}

  /** Read on every booking; cached for 5 minutes (docs/modules/cat). Unknown ids are not cached. */
  serviceType(id: string): Promise<ServiceType | null> {
    return this.cache.wrap(key(id), SERVICE_TYPE_TTL_SECONDS, () => this.repository.findById(id));
  }

  /** Batch lookup for lists: cache first, then one query for the misses (cached in turn). Unknown ids are left out. */
  async serviceTypesByIds(ids: readonly string[]): Promise<ServiceType[]> {
    const unique = [...new Set(ids)];
    const cached = await Promise.all(unique.map((id) => this.cache.get<ServiceType>(key(id))));
    const hits = cached.filter((s): s is ServiceType => s !== undefined);
    const misses = unique.filter((_, i) => cached[i] === undefined);
    const loaded = await this.repository.findByIds(misses);
    await Promise.all(loaded.map((s) => this.cache.set(key(s.id), s, SERVICE_TYPE_TTL_SECONDS)));
    return [...hits, ...loaded];
  }

  async list(limit: number, cursor?: string): Promise<Page<ServiceType>> {
    const after = decodeCursor(cursor, idCursor);
    const rows = await this.repository.listActive(limit + 1, after?.id);
    return toPage(
      rows,
      limit,
      (s) => ({ id: s.id }),
      (s) => s,
    );
  }
}
