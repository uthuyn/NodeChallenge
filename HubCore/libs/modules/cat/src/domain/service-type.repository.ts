import type { ServiceType } from './service-type.js';

export abstract class ServiceTypeRepository {
  abstract findById(id: string): Promise<ServiceType | null>;
  /** Service types with these ids in one query (any order; unknown ids are left out). */
  abstract findByIds(ids: readonly string[]): Promise<ServiceType[]>;
  /** Active service types ordered by id. */
  abstract listActive(take: number, afterId?: string): Promise<ServiceType[]>;
}
