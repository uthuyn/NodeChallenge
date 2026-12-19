import type { PrismaService } from '@plt/db';

export interface DemoAppointment {
  dealershipId: string;
  customerId: string;
  vehicleId: string;
  serviceTypeId: string;
  durationMinutes: number;
  technicianId: string;
  serviceBayId: string;
  start: Date;
  cancelReason?: string;
  /** When a cancelled demo appointment was cancelled (the time of seeding). */
  cancelledAt?: Date;
}

/**
 * Demo appointments (docs/modules/sch, "Seed data"), so lists and the calendar are not empty and a preview at a busy
 * time shows the automatic pick. Writes only `sch_appointment`; the caller picks resources from what the other
 * seeds returned. The exclusion constraints still guard against overlaps. Seeded rows emit no events.
 */
export async function seedAppointments(
  prisma: PrismaService,
  nextId: () => string,
  appointments: DemoAppointment[],
): Promise<void> {
  for (const a of appointments) {
    await prisma.schAppointment.create({
      data: {
        id: nextId(),
        dealershipId: a.dealershipId,
        customerId: a.customerId,
        vehicleId: a.vehicleId,
        serviceTypeId: a.serviceTypeId,
        technicianId: a.technicianId,
        serviceBayId: a.serviceBayId,
        startAt: a.start,
        endAt: new Date(a.start.getTime() + a.durationMinutes * 60_000),
        ...(a.cancelReason ? { status: 'cancelled', cancelReason: a.cancelReason, cancelledAt: a.cancelledAt } : {}),
      },
    });
  }
}
