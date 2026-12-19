import type { DealershipInfo, ServiceBayInfo, ServiceTypeInfo, TechnicianInfo } from './directory.types.js';

/** Ports sch declares for the master data it reads (docs/modules/sch, "Ports"). Abstract classes = DI tokens. */
export abstract class DealershipDirectory {
  abstract get(dealershipId: string): Promise<DealershipInfo | null>;
}

export abstract class WorkshopDirectory {
  /** Active technicians of the dealership with the skill, ordered by id (BR-SCH-07). */
  abstract qualifiedTechnicians(dealershipId: string, skillCode: string): Promise<TechnicianInfo[]>;
  /** Active bays of the dealership, ordered by id (BR-SCH-07). */
  abstract serviceBays(dealershipId: string): Promise<ServiceBayInfo[]>;
  abstract technician(id: string): Promise<TechnicianInfo | null>;
  abstract serviceBay(id: string): Promise<ServiceBayInfo | null>;
  /** Batch lookups for showing appointments: one call per list, not one per id. Unknown ids are left out. */
  abstract techniciansByIds(ids: readonly string[]): Promise<TechnicianInfo[]>;
  abstract serviceBaysByIds(ids: readonly string[]): Promise<ServiceBayInfo[]>;
}

export abstract class ServiceCatalog {
  abstract serviceType(id: string): Promise<ServiceTypeInfo | null>;
  /** Batch lookup for showing appointments. Unknown ids are left out. */
  abstract serviceTypesByIds(ids: readonly string[]): Promise<ServiceTypeInfo[]>;
}

/**
 * Ids only: personal data stays in cus (BR-CUS-02). Two questions instead of one "does it belong", so booking can
 * tell an unknown id (404) from a vehicle of another customer (422), as BR-SCH-12 requires.
 */
export abstract class CustomerDirectory {
  abstract customerExists(customerId: string): Promise<boolean>;
  /** The vehicle's owner, or null when the vehicle does not exist. */
  abstract vehicle(vehicleId: string): Promise<{ vehicleId: string; customerId: string } | null>;
}
