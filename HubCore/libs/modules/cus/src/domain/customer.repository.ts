import type { Customer, Vehicle } from './customer.js';

export abstract class CustomerRepository {
  abstract findById(id: string): Promise<Customer | null>;
  /** Ordered by id. */
  abstract list(take: number, afterId?: string): Promise<Customer[]>;
  /** Vehicles of one customer, ordered by id. */
  abstract vehicles(customerId: string): Promise<Vehicle[]>;
  abstract vehicle(id: string): Promise<Vehicle | null>;
}
