/** Loads the reference data once in setup(); every VU gets a copy. */
import http from 'k6/http';
import { BASE, getJson } from './api.ts';
import type { OpeningHours } from './time.ts';

export interface Dealership {
  id: string;
  code: string;
  timeZone: string;
  openingHours: OpeningHours;
}
export interface ServiceType {
  id: string;
  code: string;
  durationMinutes: number;
}
export interface Customer {
  id: string;
  vehicleIds: string[];
}
export interface Data {
  dealerships: Dealership[];
  serviceTypes: ServiceType[];
  customers: Customer[];
}

interface Page<T> {
  items: T[];
  page: { next: string | null };
}

function all<T>(path: string, name: string, max = Infinity): T[] {
  const items: T[] = [];
  let cursor: string | null = null;
  do {
    const sep = path.includes('?') ? '&' : '?';
    const page: Page<T> = getJson<Page<T>>(
      `${path}${sep}limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
      name,
    );
    items.push(...page.items);
    cursor = page.page.next;
  } while (cursor && items.length < max);
  return items.slice(0, max);
}

export function loadData(customerCount = Number(__ENV.CUSTOMERS ?? 300)): Data {
  const dealerships = all<Dealership>('/v1/dlr/dealerships', 'setup');
  const serviceTypes = all<ServiceType>('/v1/cat/service-types', 'setup');
  const people = all<{ id: string }>('/v1/cus/customers', 'setup', customerCount);
  const responses = http.batch(
    people.map((c) => ['GET', `${BASE}/v1/cus/customers/${c.id}/vehicles`, null, { tags: { name: 'setup' } }]),
  );
  const customers = people.map((c, i) => ({
    id: c.id,
    vehicleIds: (JSON.parse(responses[i]!.body as string) as { items: Array<{ id: string }> }).items.map((v) => v.id),
  }));
  if (!dealerships.length || !serviceTypes.length || !customers.length) {
    throw new Error('load test: no reference data; run the load seed first');
  }
  return { dealerships, serviceTypes, customers };
}

export const pick = <T>(xs: readonly T[]): T => xs[Math.floor(Math.random() * xs.length)]!;
