import { pageOf, pageQueryShape } from '@plt/paging';
import { z } from 'zod';
import type { Customer, Vehicle } from '../domain/customer.js';

export const ListCustomersQuery = z.strictObject({ ...pageQueryShape });
export type ListCustomersQuery = z.infer<typeof ListCustomersQuery>;

export const CustomerIdParam = z.uuid();

export const CustomerSummaryResponse = z.object({ id: z.uuid(), name: z.string() }).meta({ id: 'CustomerSummary' });
export type CustomerSummaryResponse = z.infer<typeof CustomerSummaryResponse>;
export const CustomerPage = pageOf(CustomerSummaryResponse);

export const CustomerResponse = z
  .object({ id: z.uuid(), name: z.string(), email: z.string().nullable(), phone: z.string().nullable() })
  .meta({ id: 'Customer' });
export type CustomerResponse = z.infer<typeof CustomerResponse>;

/** The full VIN never leaves in a list; the last 4 characters are enough to pick a vehicle. */
export const VehicleResponse = z
  .object({
    id: z.uuid(),
    make: z.string(),
    model: z.string(),
    year: z.number().int(),
    registration: z.string().nullable(),
    vinLast4: z.string().length(4).meta({ description: 'Last 4 characters of the VIN (BR-CUS-02)' }),
  })
  .meta({ id: 'Vehicle' });
export type VehicleResponse = z.infer<typeof VehicleResponse>;
export const VehicleList = z.object({ items: z.array(VehicleResponse) });

export const toCustomerSummary = (c: Customer): CustomerSummaryResponse => ({ id: c.id, name: c.name });

export const toCustomerResponse = (c: Customer): CustomerResponse => ({
  id: c.id,
  name: c.name,
  email: c.email,
  phone: c.phone,
});

export const toVehicleResponse = (v: Vehicle): VehicleResponse => ({
  id: v.id,
  make: v.make,
  model: v.model,
  year: v.year,
  registration: v.registration,
  vinLast4: v.vin.slice(-4),
});
