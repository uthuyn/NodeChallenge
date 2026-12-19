import { Injectable } from '@nestjs/common';
import { Cache } from '@plt/cache';
import { NotFoundError } from '@plt/errors';
import { decodeCursor, idCursor, type Page, toPage } from '@plt/paging';
import type { Dealership } from './dealership.js';
import { DealershipRepository } from './dealership.repository.js';

export const DEALERSHIP_TTL_SECONDS = 300;

/** Public service of `dlr` (exported from index.ts): used by `sch` through its DealershipDirectory port. */
@Injectable()
export class DealershipService {
  constructor(
    private readonly repository: DealershipRepository,
    private readonly cache: Cache,
  ) {}

  /** Read on every booking; cached for 5 minutes (docs/modules/dlr). Unknown ids are not cached. */
  get(id: string): Promise<Dealership | null> {
    return this.cache.wrap(`dlr:dealership:v1:${id}`, DEALERSHIP_TTL_SECONDS, () => this.repository.findById(id));
  }

  async getOrThrow(id: string): Promise<Dealership> {
    const dealership = await this.get(id);
    if (!dealership) throw new NotFoundError('dealership', id);
    return dealership;
  }

  async list(limit: number, cursor?: string): Promise<Page<Dealership>> {
    const after = decodeCursor(cursor, idCursor);
    const rows = await this.repository.list(limit + 1, after?.id);
    return toPage(
      rows,
      limit,
      (d) => ({ id: d.id }),
      (d) => d,
    );
  }
}
