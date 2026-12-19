import { Injectable } from '@nestjs/common';
import { NotFoundError } from '@plt/errors';
import { decodeCursor, idCursor, type Page, toPage } from '@plt/paging';
import type { Customer, Vehicle } from './customer.js';
import { CustomerRepository } from './customer.repository.js';

/** Public service of `cus` (exported from index.ts), used by `sch` through its CustomerDirectory port. */
@Injectable()
export class CustomerService {
  constructor(private readonly repository: CustomerRepository) {}

  async exists(customerId: string): Promise<boolean> {
    return (await this.repository.findById(customerId)) !== null;
  }

  /** Owner of a vehicle as ids only (BR-CUS-02); null when the vehicle does not exist. */
  async vehicleOwner(vehicleId: string): Promise<{ vehicleId: string; customerId: string } | null> {
    const vehicle = await this.repository.vehicle(vehicleId);
    return vehicle ? { vehicleId: vehicle.id, customerId: vehicle.customerId } : null;
  }

  async getOrThrow(id: string): Promise<Customer> {
    const customer = await this.repository.findById(id);
    if (!customer) throw new NotFoundError('customer', id);
    return customer;
  }

  async list(limit: number, cursor?: string): Promise<Page<Customer>> {
    const after = decodeCursor(cursor, idCursor);
    const rows = await this.repository.list(limit + 1, after?.id);
    return toPage(
      rows,
      limit,
      (c) => ({ id: c.id }),
      (c) => c,
    );
  }

  async vehiclesOf(customerId: string): Promise<Vehicle[]> {
    await this.getOrThrow(customerId);
    return this.repository.vehicles(customerId);
  }
}
