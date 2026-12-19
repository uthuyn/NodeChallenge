import { Injectable } from '@nestjs/common';
import { decodeCursor, idCursor, type Page, toPage } from '@plt/paging';
import type { ServiceBay, Technician } from './workshop.js';
import { WorkshopRepository } from './workshop.repository.js';

/** A dealership has a handful of technicians and bays; the booking lists read them all at once. */
const ALL = 1000;

/**
 * Public service of `wks` (exported from index.ts), used by `sch` through its WorkshopDirectory port.
 * The booking lists return active resources only, ordered by id (BR-SCH-07 relies on that order).
 */
@Injectable()
export class WorkshopService {
  constructor(private readonly repository: WorkshopRepository) {}

  qualifiedTechnicians(dealershipId: string, skillCode: string): Promise<Technician[]> {
    return this.repository.technicians({ dealershipId, skillCode, activeOnly: true }, ALL);
  }

  serviceBays(dealershipId: string): Promise<ServiceBay[]> {
    return this.repository.serviceBays({ dealershipId, activeOnly: true }, ALL);
  }

  technician(id: string): Promise<Technician | null> {
    return this.repository.technician(id);
  }

  serviceBay(id: string): Promise<ServiceBay | null> {
    return this.repository.serviceBay(id);
  }

  /** Batch lookups for lists (one query each, not one per id). Unknown ids are left out; any order. */
  techniciansByIds(ids: readonly string[]): Promise<Technician[]> {
    return this.repository.techniciansByIds([...new Set(ids)]);
  }

  serviceBaysByIds(ids: readonly string[]): Promise<ServiceBay[]> {
    return this.repository.serviceBaysByIds([...new Set(ids)]);
  }

  async listTechnicians(
    filter: { dealershipId: string; skillCode?: string },
    limit: number,
    cursor?: string,
  ): Promise<Page<Technician>> {
    const after = decodeCursor(cursor, idCursor);
    const rows = await this.repository.technicians(filter, limit + 1, after?.id);
    return toPage(
      rows,
      limit,
      (t) => ({ id: t.id }),
      (t) => t,
    );
  }

  async listServiceBays(filter: { dealershipId: string }, limit: number, cursor?: string): Promise<Page<ServiceBay>> {
    const after = decodeCursor(cursor, idCursor);
    const rows = await this.repository.serviceBays(filter, limit + 1, after?.id);
    return toPage(
      rows,
      limit,
      (b) => ({ id: b.id }),
      (b) => b,
    );
  }
}
