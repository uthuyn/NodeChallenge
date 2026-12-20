/** What one virtual user does (load-test plan §2). */
import { sleep } from 'k6';
import { cancel, confirm, get, preview, uuid, type BookingRequest } from './lib/api.ts';
import { type Data, pick } from './lib/data.ts';
import { randomStart } from './lib/time.ts';

export function randomRequest(data: Data): BookingRequest {
  const dealership = pick(data.dealerships);
  const serviceType = pick(data.serviceTypes);
  const customer = pick(data.customers);
  return {
    dealershipId: dealership.id,
    customerId: customer.id,
    vehicleId: pick(customer.vehicleIds),
    serviceTypeId: serviceType.id,
    start: randomStart(dealership.timeZone, dealership.openingHours, serviceType.durationMinutes),
  };
}

/** Looking for a time: one preview (about 20 per booking, expansion plan A3). */
export function browse(data: Data): void {
  preview(randomRequest(data));
}

/** A booking: reference data as the UI loads it, preview, confirm, sometimes a retry or a cancel, then the list. */
export function book(data: Data): void {
  const request = randomRequest(data);
  get('/v1/dlr/dealerships?limit=20', 'dealerships');
  get('/v1/cat/service-types', 'service-types');
  get(`/v1/cus/customers/${request.customerId}/vehicles`, 'vehicles');

  const p = preview(request);
  if (!p?.valid || !p.preview) return;
  const body = { ...request, technicianId: p.preview.technician.id, serviceBayId: p.preview.serviceBay.id };
  const key = uuid();
  const result = confirm(body, key);
  if (result.status === 201 && result.id) {
    if (Math.random() < 0.05) confirm(body, key, 'replay'); // a client retry: the stored 201 comes back
    if (Math.random() < 0.1) cancel(result.id);
  }
  get(`/v1/sch/appointments?dealershipId=${request.dealershipId}`, 'list');
}

/**
 * Contention (S4): many users on a few overlapping slots of one dealership, each previewing then confirming. Every winner cancels again after up to a
 * second, so the slots keep changing hands and confirms keep racing for the lock (a winner who kept the slot would end
 * the race after a few seconds).
 */
export function contend(data: Data, starts: string[], dealershipId: string, serviceTypeId: string): void {
  // One customer per simulated user: two users with the same customer, car and slot would be one booking retried
  // (D-42), not a race, and the second cancel would fail.
  const customer = data.customers[(__VU - 1) % data.customers.length]!;
  const body = {
    dealershipId,
    serviceTypeId,
    customerId: customer.id,
    vehicleId: pick(customer.vehicleIds),
    start: pick(starts),
  };
  // The real flow (D-41): preview, then confirm the previewed pair; other users race for the same pair meanwhile.
  const p = preview(body);
  if (!p?.valid || !p.preview) return;
  const result = confirm(
    { ...body, technicianId: p.preview.technician.id, serviceBayId: p.preview.serviceBay.id },
    uuid(),
  );
  if (result.status === 201 && result.id) {
    sleep(Math.random());
    cancel(result.id);
  }
}
