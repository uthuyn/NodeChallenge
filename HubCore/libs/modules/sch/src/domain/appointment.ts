import type { EventEnvelope } from '@plt/events';
import type { AppointmentStatus } from './appointment.state.js';
import type { BookedSlot, Slot } from './availability.rules.js';

export interface Appointment {
  id: string;
  /** Booking reference for people (a Snowflake id as a decimal string, D-36); `id` stays the technical key. */
  reference: string;
  dealershipId: string;
  customerId: string;
  vehicleId: string;
  serviceTypeId: string;
  technicianId: string;
  serviceBayId: string;
  start: Date;
  end: Date;
  status: AppointmentStatus;
  cancelReason: string | null;
  cancelledAt: Date | null;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

export type NewAppointment = Pick<
  Appointment,
  | 'id'
  | 'reference'
  | 'dealershipId'
  | 'customerId'
  | 'vehicleId'
  | 'serviceTypeId'
  | 'technicianId'
  | 'serviceBayId'
  | 'start'
  | 'end'
>;

/** The values a confirm books: a confirmed appointment with exactly these is that confirm's own booking (D-42). */
export type BookingMatch = Pick<
  Appointment,
  'dealershipId' | 'customerId' | 'vehicleId' | 'serviceTypeId' | 'technicianId' | 'serviceBayId' | 'start'
>;

export interface AppointmentListQuery {
  dealershipId: string;
  from: Date;
  to: Date;
  status?: AppointmentStatus | undefined;
  /** Rows to read (page size + 1). */
  take: number;
  /** Keyset: rows after this (start, id). */
  after?: { start: Date; id: string } | undefined;
}

/** Thrown by the data layer when an exclusion constraint rejects an insert (a code path skipped the lock). */
export class SlotTakenError extends Error {
  constructor(readonly constraint: string) {
    super(`slot taken (${constraint})`);
    this.name = 'SlotTakenError';
  }
}

/** Work done inside one database transaction (ADR-0006). */
export interface AppointmentTransaction {
  /** `pg_advisory_xact_lock` on each id, in sorted order (no deadlocks); held until commit or rollback. */
  lockResources(ids: string[]): Promise<void>;
  /** Confirmed appointments overlapping the slot: of the dealership, and of the vehicle at any dealership (BR-SCH-16). */
  booked(dealershipId: string, vehicleId: string, slot: Slot): Promise<BookedSlot[]>;
  /** Inserts the appointment and its events (outbox) together; SlotTakenError on an exclusion violation. */
  insert(appointment: NewAppointment, events: EventEnvelope[]): Promise<Appointment>;
  /** Reads with `SELECT … FOR UPDATE`. */
  findForUpdate(id: string): Promise<Appointment | null>;
  cancel(id: string, reason: string, at: Date, events: EventEnvelope[]): Promise<Appointment>;
}

/** Port to sch's own table; implemented with Prisma in data/. */
export abstract class AppointmentRepository {
  abstract findById(id: string): Promise<Appointment | null>;
  /** The confirmed appointment with exactly these values, if any (BR-SCH-10, D-42). */
  abstract findConfirmed(match: BookingMatch): Promise<Appointment | null>;
  /** Ordered by (start, id). */
  abstract list(query: AppointmentListQuery): Promise<Appointment[]>;
  abstract booked(dealershipId: string, vehicleId: string, slot: Slot): Promise<BookedSlot[]>;
  abstract inTransaction<T>(work: (tx: AppointmentTransaction) => Promise<T>): Promise<T>;
}
