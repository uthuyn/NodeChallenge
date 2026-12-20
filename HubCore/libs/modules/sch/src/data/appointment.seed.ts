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

/** One technician and bay of a dealership that book together in the history, with a service the technician can do. */
export interface HistoryPair {
  dealershipId: string;
  technicianId: string;
  serviceBayId: string;
  serviceTypeId: string;
  durationMinutes: number;
}

export interface HistoryOptions {
  count: number;
  pairs: HistoryPair[];
  /** Vehicles with their owners; at least as many as pairs, so no car is in two places at once (BR-SCH-16). */
  vehicles: Array<{ customerId: string; vehicleId: string }>;
  /** The history ends before this instant (the seed passes the start of the current UTC day). */
  endBefore: Date;
  onProgress?: (inserted: number) => void;
}

const HISTORY_BATCH = 100_000;
const HISTORY_DAY_START_MINUTES = 6 * 60;
const HISTORY_DAY_LENGTH_MINUTES = 14 * 60;

/**
 * Past appointments for load tests (docs/project/load-test-plan.md §3), so the tables have the size of a system with
 * a history and the bookings read is measured against it. Row n goes to pair n mod P in slot n div P; slots are
 * back-to-back blocks as long as the longest service, counted backwards from `endBefore` within 06:00–20:00 UTC, so
 * no technician, bay or vehicle overlaps (vehicle n mod V differs inside a slot because P <= V). Every tenth row is
 * cancelled. Inserted with SQL in batches (the exclusion constraints still check every row); every value is bound.
 * Writes only `sch_appointment`; seeded rows emit no events.
 */
export async function seedHistory(prisma: PrismaService, options: HistoryOptions): Promise<void> {
  const { count, pairs, vehicles, endBefore } = options;
  if (count === 0) return;
  if (pairs.length === 0) throw new Error('seedHistory needs at least one technician/bay pair');
  if (vehicles.length < pairs.length) throw new Error('seedHistory needs at least as many vehicles as pairs');
  const slotMinutes = Math.max(...pairs.map((p) => p.durationMinutes));
  const slotsPerDay = Math.max(1, Math.floor(HISTORY_DAY_LENGTH_MINUTES / slotMinutes));
  const col = <T>(pick: (p: HistoryPair) => T) => pairs.map(pick);

  for (let from = 0; from < count; from += HISTORY_BATCH) {
    const to = Math.min(from + HISTORY_BATCH, count) - 1;
    await prisma.$executeRaw`
      INSERT INTO sch_appointment (id, dealership_id, customer_id, vehicle_id, service_type_id, technician_id,
        service_bay_id, start_at, end_at, status, cancel_reason, cancelled_at, updated_at)
      SELECT uuidv7(), d[p], c[v], vh[v], st[p], t[p], b[p], s, s + make_interval(mins => dur[p]),
        CASE WHEN n % 10 = 9 THEN 'cancelled' ELSE 'confirmed' END,
        CASE WHEN n % 10 = 9 THEN 'Load seed history' END,
        CASE WHEN n % 10 = 9 THEN s - interval '1 day' END,
        now()
      FROM (
        SELECT n, n % cardinality(d) + 1 AS p, n % cardinality(vh) + 1 AS v,
          ${endBefore}::timestamptz
            - make_interval(days => (n / cardinality(d)) / ${slotsPerDay}::int + 1)
            + make_interval(mins => ${HISTORY_DAY_START_MINUTES}::int
                + ((n / cardinality(d)) % ${slotsPerDay}::int) * ${slotMinutes}::int) AS s,
          d, t, b, st, dur, c, vh
        FROM generate_series(${from}::int, ${to}::int) AS n,
          (SELECT ${col((p) => p.dealershipId)}::uuid[] AS d, ${col((p) => p.technicianId)}::uuid[] AS t,
                  ${col((p) => p.serviceBayId)}::uuid[] AS b, ${col((p) => p.serviceTypeId)}::uuid[] AS st,
                  ${col((p) => p.durationMinutes)}::int[] AS dur,
                  ${vehicles.map((v) => v.customerId)}::uuid[] AS c, ${vehicles.map((v) => v.vehicleId)}::uuid[] AS vh) AS a
      ) AS rows`;
    options.onProgress?.(to + 1);
  }
}
