/**
 * Combines the booking rules into one decision. Pure: the booking service loads the context through the ports and
 * the database, then calls checkBooking. Preview returns every problem; confirm throws the first.
 */
import {
  type Assignment,
  assignResources,
  type BookedSlot,
  busyResources,
  DEFAULT_START_TIME_OPTIONS,
  openingHoursProblem,
  type Slot,
  slotFor,
  startTimeProblem,
  vehicleProblem,
  type StartTimeOptions,
} from './availability.rules.js';
import type { BookingProblem } from './errors.js';
import type { DealershipInfo, ServiceBayInfo, ServiceTypeInfo, TechnicianInfo } from './ports/directory.types.js';

export interface BookingRequest {
  dealershipId: string;
  customerId: string;
  vehicleId: string;
  serviceTypeId: string;
  start: Date;
  technicianId?: string | undefined;
  serviceBayId?: string | undefined;
}

/** Confirm books exactly the pair the user saw in the preview; the server never picks on confirm (D-41). */
export type ConfirmRequest = BookingRequest & { technicianId: string; serviceBayId: string };

export interface BookingContext {
  now: Date;
  options?: StartTimeOptions;
  dealership: DealershipInfo | null;
  serviceType: ServiceTypeInfo | null;
  customerExists: boolean;
  /** The requested vehicle and its owner, or null when it does not exist. */
  vehicle: { vehicleId: string; customerId: string } | null;
  /** Active qualified technicians of the dealership, ordered by id. */
  qualifiedTechnicians: TechnicianInfo[];
  /** Active bays of the dealership, ordered by id. */
  serviceBays: ServiceBayInfo[];
  /** Looked up only when requested: undefined = not requested, null = not found. */
  requestedTechnician?: TechnicianInfo | null;
  requestedServiceBay?: ServiceBayInfo | null;
  /** Appointments of the dealership, and of the vehicle anywhere, that may overlap the slot (the rules filter again). */
  booked: BookedSlot[];
}

export type BookingCheck =
  { valid: true; assignment: Assignment } | { valid: false; problems: BookingProblem[]; slot?: Slot };

const notFound = (resource: string, id: string): BookingProblem => ({
  code: 'core.not_found',
  params: { resource, id },
});

const notAllowed = (field: string, reason: string): BookingProblem => ({
  code: 'core.value_not_allowed',
  params: { field, reason },
});

/** BR-SCH-12 (and the requested-technician part of BR-SCH-03): the references fit together. */
function referenceProblems(req: BookingRequest, ctx: BookingContext): BookingProblem[] {
  const problems: BookingProblem[] = [];
  if (!ctx.dealership) problems.push(notFound('dealership', req.dealershipId));
  if (!ctx.serviceType) problems.push(notFound('service_type', req.serviceTypeId));
  else if (!ctx.serviceType.isActive) problems.push(notAllowed('serviceTypeId', 'inactive'));
  if (!ctx.customerExists) problems.push(notFound('customer', req.customerId));
  if (!ctx.vehicle) problems.push(notFound('vehicle', req.vehicleId));
  else if (ctx.customerExists && ctx.vehicle.customerId !== req.customerId) {
    problems.push(notAllowed('vehicleId', 'not_owned_by_customer'));
  }

  if (req.technicianId !== undefined) {
    const t = ctx.requestedTechnician;
    if (!t) problems.push(notFound('technician', req.technicianId));
    else if (t.dealershipId !== req.dealershipId) problems.push(notAllowed('technicianId', 'other_dealership'));
    else if (!t.isActive) problems.push(notAllowed('technicianId', 'inactive'));
    else if (ctx.serviceType && !t.skills.includes(ctx.serviceType.requiredSkillCode)) {
      problems.push(notAllowed('technicianId', 'not_qualified'));
    }
  }
  if (req.serviceBayId !== undefined) {
    const b = ctx.requestedServiceBay;
    if (!b) problems.push(notFound('service_bay', req.serviceBayId));
    else if (b.dealershipId !== req.dealershipId) problems.push(notAllowed('serviceBayId', 'other_dealership'));
    else if (!b.isActive) problems.push(notAllowed('serviceBayId', 'inactive'));
  }
  return problems;
}

/** References and time passed: the slot to check availability for. */
export type RequestCheck = { valid: true; slot: Slot } | { valid: false; problems: BookingProblem[]; slot?: Slot };

/**
 * What does not depend on other bookings: references (12, 03) → time (01, 13, 02). Each stage reports all of its own
 * problems and stops the check if it has any (no slot without a service type, no time check for unknown ids).
 */
export function checkRequest(req: BookingRequest, ctx: BookingContext): RequestCheck {
  const references = referenceProblems(req, ctx);
  if (references.length > 0 || !ctx.dealership || !ctx.serviceType) {
    return { valid: false, problems: references };
  }
  const slot = slotFor(req.start, ctx.serviceType.durationMinutes);
  const timeProblems = [
    startTimeProblem(req.start, ctx.now, ctx.dealership.timeZone, ctx.options ?? DEFAULT_START_TIME_OPTIONS),
    openingHoursProblem(slot, ctx.dealership),
  ].filter((p): p is BookingProblem => p !== null);
  return timeProblems.length > 0 ? { valid: false, problems: timeProblems, slot } : { valid: true, slot };
}

/**
 * What depends on other bookings: vehicle (16) → resources (03, 04, 05, 07, 09), on `booked`. Confirm runs only this
 * part under the lock (D-44); call it only after `checkRequest` passed (it needs the service type).
 */
export function checkAvailability(
  req: BookingRequest,
  ctx: BookingContext,
  slot: Slot,
  booked: readonly BookedSlot[],
): BookingCheck {
  // BR-SCH-16 before the resources: another team does not help a car that is already booked.
  const vehicle = vehicleProblem(req.vehicleId, slot, booked);
  if (vehicle) return { valid: false, problems: [vehicle], slot };

  const result = assignResources({
    dealershipId: req.dealershipId,
    skillCode: ctx.serviceType!.requiredSkillCode,
    slot,
    qualifiedTechnicians: ctx.qualifiedTechnicians,
    serviceBays: ctx.serviceBays,
    busy: busyResources(slot, booked),
    requested: { technicianId: req.technicianId, serviceBayId: req.serviceBayId },
  });
  return result.ok ? { valid: true, assignment: result.assignment } : { valid: false, problems: result.problems, slot };
}

/** The whole check on the context's bookings (preview, suggestions): `checkRequest`, then `checkAvailability`. */
export function checkBooking(req: BookingRequest, ctx: BookingContext): BookingCheck {
  const request = checkRequest(req, ctx);
  return request.valid ? checkAvailability(req, ctx, request.slot, ctx.booked) : request;
}
