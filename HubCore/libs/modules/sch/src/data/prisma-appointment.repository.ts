import { Injectable } from '@nestjs/common';
import { type Prisma, PrismaService } from '@plt/db';
import { type EventEnvelope, writeOutbox } from '@plt/events';
import {
  type Appointment,
  type AppointmentListQuery,
  AppointmentRepository,
  type AppointmentTransaction,
  IdempotencyKeyTakenError,
  type NewAppointment,
  SlotTakenError,
} from '../domain/appointment.js';
import type { AppointmentStatus } from '../domain/appointment.state.js';
import type { BookedSlot, Slot } from '../domain/availability.rules.js';

type Row = Prisma.SchAppointmentGetPayload<Record<string, never>>;
type Tx = Prisma.TransactionClient;

const EXCLUSION_CONSTRAINTS = ['sch_appointment_technician_no_overlap', 'sch_appointment_service_bay_no_overlap'];

const toAppointment = (r: Row): Appointment => ({
  id: r.id,
  reference: r.reference.toString(),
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

/** Half-open overlap `[start, end)` (BR-SCH-08), confirmed only (BR-SCH-11). */
const bookedIn = async (db: Tx | PrismaService, dealershipId: string, slot: Slot): Promise<BookedSlot[]> => {
  const rows = await db.schAppointment.findMany({
    where: { dealershipId, status: 'confirmed', startAt: { lt: slot.end }, endAt: { gt: slot.start } },
    select: { technicianId: true, serviceBayId: true, startAt: true, endAt: true },
    orderBy: [{ startAt: 'asc' }, { id: 'asc' }],
  });
  return rows.map((r) => ({
    technicianId: r.technicianId,
    serviceBayId: r.serviceBayId,
    start: r.startAt,
    end: r.endAt,
    status: 'confirmed' as const,
  }));
};

/** The exclusion constraint's name if the error is its violation (SQLSTATE 23P01). */
export function exclusionViolation(error: unknown): string | null {
  const text = `${(error as { message?: unknown })?.message ?? ''} ${JSON.stringify((error as { meta?: unknown })?.meta ?? {})}`;
  return EXCLUSION_CONSTRAINTS.find((c) => text.includes(c)) ?? null;
}

/** True if the error is the unique violation on sch_appointment.idempotency_key (Prisma P2002 / SQLSTATE 23505). */
export function idempotencyKeyViolation(error: unknown): boolean {
  const text = `${(error as { message?: unknown })?.message ?? ''} ${JSON.stringify((error as { meta?: unknown })?.meta ?? {})}`;
  return text.includes('idempotency_key');
}

class PrismaAppointmentTransaction implements AppointmentTransaction {
  constructor(private readonly tx: Tx) {}

  async lockResources(ids: string[]): Promise<void> {
    // Sorted, so two transactions wanting the same pair always lock in the same order (no deadlock).
    for (const id of [...new Set(ids)].sort()) {
      await this.tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`sch:${id}`}, 0))`;
    }
  }

  booked(dealershipId: string, slot: Slot): Promise<BookedSlot[]> {
    return bookedIn(this.tx, dealershipId, slot);
  }

  async insert(a: NewAppointment, events: EventEnvelope[]): Promise<Appointment> {
    try {
      const row = await this.tx.schAppointment.create({
        data: {
          id: a.id,
          reference: BigInt(a.reference),
          dealershipId: a.dealershipId,
          customerId: a.customerId,
          vehicleId: a.vehicleId,
          serviceTypeId: a.serviceTypeId,
          technicianId: a.technicianId,
          serviceBayId: a.serviceBayId,
          startAt: a.start,
          endAt: a.end,
          status: 'confirmed',
          idempotencyKey: a.idempotencyKey ?? null,
        },
      });
      await writeOutbox(this.tx, events);
      return toAppointment(row);
    } catch (error) {
      const constraint = exclusionViolation(error);
      if (constraint) throw new SlotTakenError(constraint);
      if (a.idempotencyKey && idempotencyKeyViolation(error)) throw new IdempotencyKeyTakenError(a.idempotencyKey);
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

  async findByIdempotencyKey(key: string): Promise<Appointment | null> {
    const row = await this.prisma.schAppointment.findUnique({ where: { idempotencyKey: key } });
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

  booked(dealershipId: string, slot: Slot): Promise<BookedSlot[]> {
    return bookedIn(this.prisma, dealershipId, slot);
  }

  inTransaction<T>(work: (tx: AppointmentTransaction) => Promise<T>): Promise<T> {
    return this.prisma.$transaction((tx) => work(new PrismaAppointmentTransaction(tx)), {
      maxWait: 5_000,
      timeout: 10_000,
    });
  }
}
