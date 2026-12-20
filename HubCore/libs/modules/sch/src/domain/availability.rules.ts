/**
 * Pure booking rules (docs/modules/sch/business-rules.md). No I/O: callers pass the data and the current time.
 */
import type { BookingProblem } from './errors.js';
import { localParts, minutesOf } from './local-time.js';
import type { DealershipInfo, ServiceBayInfo, TechnicianInfo } from './ports/directory.types.js';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

/** A half-open time range `[start, end)`. */
export interface Slot {
  start: Date;
  end: Date;
}

/** BR-SCH-01: the server computes the end from the service type's duration. */
export function slotFor(start: Date, durationMinutes: number): Slot {
  return { start, end: new Date(start.getTime() + durationMinutes * MINUTE) };
}

/** Overlap of half-open slots; touching slots do not overlap (BR-SCH-08). */
export function overlaps(a: Slot, b: Slot): boolean {
  return a.start.getTime() < b.end.getTime() && b.start.getTime() < a.end.getTime();
}

export interface StartTimeOptions {
  /** Start times must be on this local grid, in minutes (default 15). */
  gridMinutes: number;
  /** Furthest bookable start, in days from now (default 90). */
  maxDaysAhead: number;
}

export const DEFAULT_START_TIME_OPTIONS: StartTimeOptions = { gridMinutes: 15, maxDaysAhead: 90 };

/** BR-SCH-13: in the future, at most `maxDaysAhead` days ahead, on the local grid of the dealership. */
export function startTimeProblem(
  start: Date,
  now: Date,
  timeZone: string,
  options: StartTimeOptions = DEFAULT_START_TIME_OPTIONS,
): BookingProblem | null {
  const problem = (reason: 'in_past' | 'too_far_ahead' | 'not_on_grid'): BookingProblem => ({
    code: 'sch.start_time_not_allowed',
    params: { reason, start: start.toISOString() },
  });
  if (start.getTime() <= now.getTime()) return problem('in_past');
  if (start.getTime() > now.getTime() + options.maxDaysAhead * DAY) return problem('too_far_ahead');
  const local = localParts(start, timeZone);
  if (start.getUTCMilliseconds() !== 0 || local.second !== 0 || local.minuteOfDay % options.gridMinutes !== 0) {
    return problem('not_on_grid');
  }
  return null;
}

/**
 * BR-SCH-02: the whole slot lies inside the opening hours of its weekday, in the dealership's time zone.
 * Ending exactly at closing time is allowed; a closed day (null) has no bookable time; a slot may not run past
 * local midnight.
 */
export function openingHoursProblem(slot: Slot, dealership: DealershipInfo): BookingProblem | null {
  const start = localParts(slot.start, dealership.timeZone);
  const end = localParts(slot.end, dealership.timeZone);
  const hours = dealership.openingHours[start.weekday];
  const inside =
    hours !== null &&
    start.date === end.date &&
    start.minuteOfDay >= minutesOf(hours.open) &&
    end.minuteOfDay <= minutesOf(hours.close);
  if (inside) return null;
  return {
    code: 'sch.outside_opening_hours',
    params: {
      dealershipId: dealership.id,
      start: slot.start.toISOString(),
      end: slot.end.toISOString(),
      openingHours: dealership.openingHours,
    },
  };
}

/** A confirmed or cancelled appointment as far as availability is concerned. */
export interface BookedSlot extends Slot {
  technicianId: string;
  serviceBayId: string;
  vehicleId: string;
  status: 'confirmed' | 'cancelled';
}

export interface BusyResources {
  technicianIds: Set<string>;
  serviceBayIds: Set<string>;
}

/** BR-SCH-04/05/08/11: resources with a confirmed appointment overlapping the slot; cancelled ones never block. */
export function busyResources(slot: Slot, booked: readonly BookedSlot[]): BusyResources {
  const blocking = booked.filter((b) => b.status === 'confirmed' && overlaps(slot, b));
  return {
    technicianIds: new Set(blocking.map((b) => b.technicianId)),
    serviceBayIds: new Set(blocking.map((b) => b.serviceBayId)),
  };
}

/** BR-SCH-16: the vehicle's confirmed appointment overlapping the slot, at any bay or dealership (D-43). */
export function vehicleProblem(vehicleId: string, slot: Slot, booked: readonly BookedSlot[]): BookingProblem | null {
  const clash = booked.find((b) => b.status === 'confirmed' && b.vehicleId === vehicleId && overlaps(slot, b));
  return clash
    ? {
        code: 'sch.vehicle_already_booked',
        params: { vehicleId, start: clash.start.toISOString(), end: clash.end.toISOString() },
      }
    : null;
}

export interface Assignment {
  technicianId: string;
  serviceBayId: string;
  start: Date;
  end: Date;
}

export interface AssignmentInput {
  dealershipId: string;
  skillCode: string;
  slot: Slot;
  /** Active qualified technicians of the dealership, ordered by id. */
  qualifiedTechnicians: readonly TechnicianInfo[];
  /** Active bays of the dealership, ordered by id. */
  serviceBays: readonly ServiceBayInfo[];
  busy: BusyResources;
  /** Already validated to belong to the dealership (and, for a technician, to be qualified): BR-SCH-12, BR-SCH-03. */
  requested?: { technicianId?: string | undefined; serviceBayId?: string | undefined };
}

export type AssignmentResult = { ok: true; assignment: Assignment } | { ok: false; problems: BookingProblem[] };

const byId = <T extends { id: string }>(items: readonly T[]) => [...items].sort((a, b) => (a.id < b.id ? -1 : 1));

/**
 * BR-SCH-03/04/05/07/09: picks the technician and the bay.
 * - Automatic: the first free qualified technician and the first free bay, each by id (deterministic).
 * - Requested: that resource must be free; if it is not, `sch.resource_unavailable` carries a suggestion for the
 *   same start (the requested resources that are free, plus the first free others), or none if nothing is free.
 */
export function assignResources(input: AssignmentInput): AssignmentResult {
  const { slot, busy, requested = {} } = input;
  const technicians = byId(input.qualifiedTechnicians);
  const bays = byId(input.serviceBays);
  const span = { dealershipId: input.dealershipId, start: slot.start.toISOString(), end: slot.end.toISOString() };

  if (technicians.length === 0) {
    return {
      ok: false,
      problems: [
        {
          code: 'sch.no_qualified_technician',
          params: { dealershipId: input.dealershipId, skillCode: input.skillCode },
        },
      ],
    };
  }

  const firstFreeTechnician = technicians.find((t) => !busy.technicianIds.has(t.id))?.id;
  const firstFreeBay = bays.find((b) => !busy.serviceBayIds.has(b.id))?.id;

  const technicianTaken = requested.technicianId !== undefined && busy.technicianIds.has(requested.technicianId);
  const bayTaken = requested.serviceBayId !== undefined && busy.serviceBayIds.has(requested.serviceBayId);

  if (technicianTaken || bayTaken) {
    const suggestedTechnician = technicianTaken ? firstFreeTechnician : (requested.technicianId ?? firstFreeTechnician);
    const suggestedBay = bayTaken ? firstFreeBay : (requested.serviceBayId ?? firstFreeBay);
    const suggestion =
      suggestedTechnician && suggestedBay
        ? { technicianId: suggestedTechnician, serviceBayId: suggestedBay, start: span.start, end: span.end }
        : undefined;
    return {
      ok: false,
      problems: [
        {
          code: 'sch.resource_unavailable',
          params: {
            ...(technicianTaken ? { technicianId: requested.technicianId } : {}),
            ...(bayTaken ? { serviceBayId: requested.serviceBayId } : {}),
            ...(suggestion ? { suggestion } : {}),
          },
        },
      ],
    };
  }

  const technicianId = requested.technicianId ?? firstFreeTechnician;
  const serviceBayId = requested.serviceBayId ?? firstFreeBay;
  const problems: BookingProblem[] = [];
  if (!technicianId) problems.push({ code: 'sch.no_technician_free', params: span });
  if (!serviceBayId) problems.push({ code: 'sch.no_service_bay_free', params: span });
  if (!technicianId || !serviceBayId) return { ok: false, problems };

  return { ok: true, assignment: { technicianId, serviceBayId, start: slot.start, end: slot.end } };
}
