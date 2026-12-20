import type { BookedSlot } from '../../src/domain/availability.rules.js';
import type { BookingContext, BookingRequest, ConfirmRequest } from '../../src/domain/booking-check.js';
import type {
  DealershipInfo,
  ServiceBayInfo,
  ServiceTypeInfo,
  TechnicianInfo,
  WeeklyHours,
} from '../../src/domain/ports/directory.types.js';

/** Instant from an ISO string, for readable tests. */
export const t = (iso: string) => new Date(iso);

/** "Now" for every test: Monday 4 January 2027, 06:00 UTC. */
export const NOW = t('2027-01-04T06:00:00Z');

export const WEEK: WeeklyHours = {
  mon: { open: '08:00', close: '18:00' },
  tue: { open: '08:00', close: '18:00' },
  wed: { open: '08:00', close: '18:00' },
  thu: { open: '08:00', close: '18:00' },
  fri: { open: '08:00', close: '18:00' },
  sat: { open: '09:00', close: '13:00' },
  sun: null,
};

export const dealership = (o: Partial<DealershipInfo> = {}): DealershipInfo => ({
  id: 'd-london',
  name: 'London',
  timeZone: 'Europe/London',
  openingHours: WEEK,
  ...o,
});

export const technician = (id: string, o: Partial<TechnicianInfo> = {}): TechnicianInfo => ({
  id,
  dealershipId: 'd-london',
  name: `Tech ${id}`,
  isActive: true,
  skills: ['engine'],
  ...o,
});

export const bay = (id: string, o: Partial<ServiceBayInfo> = {}): ServiceBayInfo => ({
  id,
  dealershipId: 'd-london',
  name: `Bay ${id}`,
  isActive: true,
  ...o,
});

export const fullService = (o: Partial<ServiceTypeInfo> = {}): ServiceTypeInfo => ({
  id: 'st-full',
  name: 'Full service',
  durationMinutes: 90,
  requiredSkillCode: 'engine',
  isActive: true,
  ...o,
});

export const booked = (
  technicianId: string,
  serviceBayId: string,
  start: string,
  end: string,
  status: BookedSlot['status'] = 'confirmed',
  vehicleId = 'v-other',
): BookedSlot => ({ technicianId, serviceBayId, vehicleId, start: t(start), end: t(end), status });

/** Tuesday 12 January 2027, 09:00 in London (GMT, so also 09:00 UTC). */
export const request = (o: Partial<BookingRequest> = {}): BookingRequest => ({
  dealershipId: 'd-london',
  customerId: 'c-1',
  vehicleId: 'v-1',
  serviceTypeId: 'st-full',
  start: t('2027-01-12T09:00:00Z'),
  ...o,
});

/** A confirm of the pair a preview of `request()` proposes (t-1, b-1), D-41. */
export const confirmRequest = (o: Partial<ConfirmRequest> = {}): ConfirmRequest => ({
  ...request(),
  technicianId: 't-1',
  serviceBayId: 'b-1',
  ...o,
});

export const context = (o: Partial<BookingContext> = {}): BookingContext => ({
  now: NOW,
  dealership: dealership(),
  serviceType: fullService(),
  customerExists: true,
  vehicle: { vehicleId: 'v-1', customerId: 'c-1' },
  qualifiedTechnicians: [technician('t-1'), technician('t-2')],
  serviceBays: [bay('b-1'), bay('b-2')],
  booked: [],
  ...o,
});
