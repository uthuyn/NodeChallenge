import { Injectable } from '@nestjs/common';
import { type Prisma, PrismaService } from '@plt/db';
import { type EventEnvelope, writeOutbox } from '@plt/events';
import { formatReference, parseReference } from '@plt/ids';
import {
  type Appointment,
  type AppointmentListQuery,
  AppointmentRepository,
  type AppointmentTransaction,
  type BookingMatch,
  type NewAppointment,
  SlotTakenError,
} from '../domain/appointment.js';
import type { AppointmentStatus } from '../domain/appointment.state.js';
import type { BookedSlot, Slot } from '../domain/availability.rules.js';

type Row = Prisma.SchAppointmentGetPayload<Record<string, never>>;
type Tx = Prisma.TransactionClient;

const EXCLUSION_CONSTRAINTS = [
  'sch_appointment_technician_no_overlap',
  'sch_appointment_service_bay_no_overlap',
  'sch_appointment_vehicle_no_overlap',
];

const toAppointment = (r: Row): Appointment => ({
  id: r.id,
  reference: formatReference(r.reference),
  dealershipId: r.dealershipId,
  customerId: r.customerId,
  vehicleId: r.vehicleId,
  serviceTypeId: r.serviceTypeId,
  technicianId: r.technicianId,
  serviceBayId: r.serviceBayId,
  start: r.startAt,
  end: r.endAt,
  status: r.status as AppointmentStatus,
  cancelReason: r.cancelReason,
  cancelledAt: r.cancelledAt,
  version: r.version,
  createdAt: r.createdAt,
  updatedAt: r.updatedAt,
});

/**
 * Confirmed appointments overlapping `[start, end)` (BR-SCH-08, 11): the dealership's, plus the vehicle's at any
 * dealership (BR-SCH-16). Raw SQL because Prisma has no range operator: `&&` on `tstzrange` lets the GiST indexes
 * read only the overlapping rows, whatever the history (D-45): `sch_appointment_dealership_period_idx` for the
 * dealership half, `sch_appointment_vehicle_no_overlap` for the vehicle half. Every value is bound.
 */
const bookedIn = async (
  db: Tx | PrismaService,
  dealershipId: string,
  vehicleId: string,
  slot: Slot,
): Promise<BookedSlot[]> => {
  const rows = await db.$queryRaw<
    Array<{ technician_id: string; service_bay_id: string; vehicle_id: string; start_at: Date; end_at: Date }>
  >`
    SELECT technician_id, service_bay_id, vehicle_id, start_at, end_at
    FROM sch_appointment
    WHERE status = 'confirmed'
      AND tstzrange(start_at, end_at, '[)') && tstzrange(${slot.start}::timestamptz, ${slot.end}::timestamptz, '[)')
      AND (dealership_id = ${dealershipId}::uuid OR vehicle_id = ${vehicleId}::uuid)
    ORDER BY start_at, id`;
  return rows.map((r) => ({
    technicianId: r.technician_id,
    serviceBayId: r.service_bay_id,
    vehicleId: r.vehicle_id,
    start: r.start_at,
    end: r.end_at,
    status: 'confirmed' as const,
  }));
};

/** The exclusion constraint's name if the error is its violation (SQLSTATE 23P01). */
export function exclusionViolation(error: unknown): string | null {
  const text = `${(error as { message?: unknown })?.message ?? ''} ${JSON.stringify((error as { meta?: unknown })?.meta ?? {})}`;
  return EXCLUSION_CONSTRAINTS.find((c) => text.includes(c)) ?? null;
}

class PrismaAppointmentTransaction implements AppointmentTransaction {
  constructor(private readonly tx: Tx) {}

  async lockResources(ids: string[]): Promise<void> {
    // Sorted, so two transactions wanting the same ids always lock in the same order (no deadlock).
    for (const id of [...new Set(ids)].sort()) {
      await this.tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`sch:${id}`}, 0))`;
    }
  }

  booked(dealershipId: string, vehicleId: string, slot: Slot): Promise<BookedSlot[]> {
    return bookedIn(this.tx, dealershipId, vehicleId, slot);
  }

  async insert(a: NewAppointment, events: EventEnvelope[]): Promise<Appointment> {
    try {
      const row = await this.tx.schAppointment.create({
        data: {
          id: a.id,
          reference: parseReference(a.reference),
          dealershipId: a.dealershipId,
          customerId: a.customerId,
          vehicleId: a.vehicleId,
          serviceTypeId: a.serviceTypeId,
          technicianId: a.technicianId,
          serviceBayId: a.serviceBayId,
          startAt: a.start,
          endAt: a.end,
          status: 'confirmed',
        },
      });
      await writeOutbox(this.tx, events);
      return toAppointment(row);
    } catch (error) {
      const constraint = exclusionViolation(error);
      if (constraint) throw new SlotTakenError(constraint);
      throw error;
    }
  }

  async findForUpdate(id: string): Promise<Appointment | null> {
    const locked = await this.tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM sch_appointment WHERE id = ${id}::uuid FOR UPDATE`;
    if (locked.length === 0) return null;
    const row = await this.tx.schAppointment.findUnique({ where: { id } });
    return row && toAppointment(row);
  }

  async cancel(id: string, reason: string, at: Date, events: EventEnvelope[]): Promise<Appointment> {
    const row = await this.tx.schAppointment.update({
      where: { id },
      data: { status: 'cancelled', cancelReason: reason, cancelledAt: at, version: { increment: 1 } },
    });
    await writeOutbox(this.tx, events);
    return toAppointment(row);
  }
}

@Injectable()
export class PrismaAppointmentRepository extends AppointmentRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async findById(id: string): Promise<Appointment | null> {
    const row = await this.prisma.schAppointment.findUnique({ where: { id } });
    return row && toAppointment(row);
  }

  async findConfirmed(m: BookingMatch): Promise<Appointment | null> {
    const row = await this.prisma.schAppointment.findFirst({
      where: {
        status: 'confirmed',
        dealershipId: m.dealershipId,
        customerId: m.customerId,
        vehicleId: m.vehicleId,
        serviceTypeId: m.serviceTypeId,
        technicianId: m.technicianId,
        serviceBayId: m.serviceBayId,
        startAt: m.start,
      },
    });
    return row && toAppointment(row);
  }

  async list(q: AppointmentListQuery): Promise<Appointment[]> {
    const rows = await this.prisma.schAppointment.findMany({
      where: {
        dealershipId: q.dealershipId,
        startAt: { gte: q.from, lt: q.to },
        ...(q.status ? { status: q.status } : {}),
        ...(q.after
          ? { OR: [{ startAt: { gt: q.after.start } }, { startAt: q.after.start, id: { gt: q.after.id } }] }
          : {}),
      },
      orderBy: [{ startAt: 'asc' }, { id: 'asc' }],
      take: q.take,
    });
    return rows.map(toAppointment);
  }

  booked(dealershipId: string, vehicleId: string, slot: Slot): Promise<BookedSlot[]> {
    return bookedIn(this.prisma, dealershipId, vehicleId, slot);
  }

  inTransaction<T>(work: (tx: AppointmentTransaction) => Promise<T>): Promise<T> {
    return this.prisma.$transaction((tx) => work(new PrismaAppointmentTransaction(tx)), {
      maxWait: 5_000,
      timeout: 10_000,
    });
  }
}
