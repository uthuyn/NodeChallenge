import type { Dealership } from './dealership.js';

/** Port of the dealership domain to its storage (implemented in data/). */
export abstract class DealershipRepository {
  abstract findById(id: string): Promise<Dealership | null>;
  /** Ordered by id; `limit + 1` rows when more exist. */
  abstract list(take: number, afterId?: string): Promise<Dealership[]>;
}
