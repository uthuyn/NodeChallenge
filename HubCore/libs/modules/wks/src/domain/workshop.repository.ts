import type { ServiceBay, Technician } from './workshop.js';

export interface TechnicianFilter {
  dealershipId: string;
  skillCode?: string;
  activeOnly?: boolean;
}

export interface BayFilter {
  dealershipId: string;
  activeOnly?: boolean;
}

/** Port of the workshop domain to its storage. Lists are ordered by id. */
export abstract class WorkshopRepository {
  abstract technicians(filter: TechnicianFilter, take: number, afterId?: string): Promise<Technician[]>;
  abstract serviceBays(filter: BayFilter, take: number, afterId?: string): Promise<ServiceBay[]>;
  abstract technician(id: string): Promise<Technician | null>;
  abstract serviceBay(id: string): Promise<ServiceBay | null>;
  /** Technicians with these ids in one query (any order; unknown ids are left out). */
  abstract techniciansByIds(ids: readonly string[]): Promise<Technician[]>;
  /** Bays with these ids in one query (any order; unknown ids are left out). */
  abstract serviceBaysByIds(ids: readonly string[]): Promise<ServiceBay[]>;
}
