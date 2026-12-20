/**
 * The database is the last line of defence against double booking (migration cat_sch_constraints).
 * These tests insert rows directly, bypassing the booking service, to prove the constraints on their own.
 * The referenced master data exists, because sch_appointment has foreign keys to dlr, cus, cat and wks (D-24).
 */
import { PrismaClient, type PrismaService } from '@plt/db';
import { startTestDb, type TestDb } from '@plt/testing';
import { PrismaPg } from '@prisma/adapter-pg';
import { v7 as uuidv7 } from 'uuid';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { exclusionViolation, PrismaAppointmentRepository } from '../src/data/prisma-appointment.repository.js';

describe('sch_appointment constraints (PostgreSQL)', () => {
  let db: TestDb;
  let prisma: PrismaClient;
  const dealershipId = uuidv7();
  const customerId = uuidv7();
  const vehicleId = uuidv7();
  const serviceTypeId = uuidv7();
  const at = (hhmm: string) => new Date(`2027-01-12T${hhmm}:00Z`);

  /** A new technician or bay of the test dealership: every test gets its own, so tests do not collide. */
  const technician = async () => (await prisma.wksTechnician.create({ data: { dealershipId, name: 'Tech' } })).id;
  let bayNo = 0;
  const bay = async () => (await prisma.wksServiceBay.create({ data: { dealershipId, name: `Bay ${++bayNo}` } })).id;

  /** A new vehicle of the test customer, so only the constraint under test can fire (BR-SCH-16 covers vehicles). */
  let vinNo = 0;
  const vehicle = async () =>
    (
      await prisma.cusVehicle.create({
        data: {
          customerId,
          vin: `1HGBH41JXMN${String(++vinNo).padStart(6, '0')}`,
          make: 'Make',
          model: 'Model',
          year: 2024,
        },
      })
    ).id;

  const appointment = async (o: {
    technicianId?: string;
    serviceBayId?: string;
    vehicleId?: string;
    start: string;
    end: string;
  }) => ({
    dealershipId,
    customerId,
    vehicleId: o.vehicleId ?? (await vehicle()),
    serviceTypeId,
    technicianId: o.technicianId ?? (await technician()),
    serviceBayId: o.serviceBayId ?? (await bay()),
    startAt: at(o.start),
    endAt: at(o.end),
  });

  beforeAll(async () => {
    db = await startTestDb();
    prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: db.url }) });
    await prisma.dlrDealership.create({
      data: { id: dealershipId, code: 'LDN-T', name: 'Test', timeZone: 'Europe/London', openingHours: {} },
    });
    await prisma.wksSkill.create({ data: { code: 'engine', name: 'Engine' } });
    await prisma.catServiceType.create({
      data: {
        id: serviceTypeId,
        code: 'full_service',
        name: 'Full service',
        durationMinutes: 90,
        requiredSkillCode: 'engine',
      },
    });
    await prisma.cusCustomer.create({
      data: {
        id: customerId,
        name: 'Test Customer',
        vehicles: { create: { id: vehicleId, vin: '1HGBH41JXMN900000', make: 'Make', model: 'Model', year: 2024 } },
      },
    });
  });

  afterAll(async () => {
    await prisma?.$disconnect();
    await db?.stop();
  });

  it('BR-SCH-04 rejects a second confirmed appointment for a technician that overlaps', async () => {
    const technicianId = await technician();
    await prisma.schAppointment.create({ data: await appointment({ technicianId, start: '09:00', end: '10:30' }) });
    await expect(
      prisma.schAppointment.create({ data: await appointment({ technicianId, start: '10:00', end: '11:00' }) }),
    ).rejects.toThrow(/sch_appointment_technician_no_overlap/);
  });

  it('BR-SCH-05 rejects a second confirmed appointment for a service bay that overlaps', async () => {
    const serviceBayId = await bay();
    await prisma.schAppointment.create({ data: await appointment({ serviceBayId, start: '13:00', end: '14:00' }) });
    await expect(
      prisma.schAppointment.create({ data: await appointment({ serviceBayId, start: '12:30', end: '13:15' }) }),
    ).rejects.toThrow(/sch_appointment_service_bay_no_overlap/);
  });

  it('BR-SCH-09 the data layer recognises a real exclusion violation (mapped to sch.resource_unavailable)', async () => {
    const serviceBayId = await bay();
    await prisma.schAppointment.create({ data: await appointment({ serviceBayId, start: '13:00', end: '14:00' }) });
    const error = await prisma.schAppointment
      .create({ data: await appointment({ serviceBayId, start: '13:30', end: '14:30' }) })
      .catch((e: unknown) => e);
    expect(exclusionViolation(error)).toBe('sch_appointment_service_bay_no_overlap');
    expect(exclusionViolation(new Error('connection reset'))).toBeNull();
  });

  it('BR-SCH-16 rejects a second confirmed appointment for a vehicle that overlaps, at another technician and bay', async () => {
    await prisma.schAppointment.create({ data: await appointment({ vehicleId, start: '16:00', end: '17:00' }) });
    const error = await prisma.schAppointment
      .create({ data: await appointment({ vehicleId, start: '16:30', end: '17:30' }) })
      .catch((e: unknown) => e);
    expect(String((error as Error).message)).toMatch(/sch_appointment_vehicle_no_overlap/);
    expect(exclusionViolation(error)).toBe('sch_appointment_vehicle_no_overlap');
    // Back-to-back is allowed for the vehicle too.
    await expect(
      prisma.schAppointment.create({ data: await appointment({ vehicleId, start: '17:00', end: '18:00' }) }),
    ).resolves.toMatchObject({ status: 'confirmed' });
  });

  it('BR-SCH-08 allows back-to-back appointments (half-open ranges)', async () => {
    const technicianId = await technician();
    const serviceBayId = await bay();
    await prisma.schAppointment.create({
      data: await appointment({ technicianId, serviceBayId, start: '08:00', end: '09:00' }),
    });
    await expect(
      prisma.schAppointment.create({
        data: await appointment({ technicianId, serviceBayId, start: '09:00', end: '10:00' }),
      }),
    ).resolves.toMatchObject({ status: 'confirmed' });
  });

  it('BR-SCH-11 a cancelled appointment no longer blocks its technician and bay', async () => {
    const technicianId = await technician();
    const serviceBayId = await bay();
    const first = await prisma.schAppointment.create({
      data: await appointment({ technicianId, serviceBayId, start: '15:00', end: '16:00' }),
    });
    await prisma.schAppointment.update({
      where: { id: first.id },
      data: { status: 'cancelled', cancelReason: 'Customer called', cancelledAt: new Date() },
    });
    await expect(
      prisma.schAppointment.create({
        data: await appointment({ technicianId, serviceBayId, start: '15:00', end: '16:00' }),
      }),
    ).resolves.toMatchObject({ status: 'confirmed' });
  });

  it('D-45 the bookings read returns exactly the overlapping confirmed rows of the dealership, and of the car anywhere', async () => {
    const on13 = (hhmm: string) => new Date(`2027-01-13T${hhmm}:00Z`); // a day no other test uses
    const row = async (start: string, end: string, extra: Record<string, unknown> = {}) =>
      prisma.schAppointment.create({
        data: {
          ...(await appointment({ start: '00:00', end: '00:15' })),
          startAt: on13(start),
          endAt: on13(end),
          ...extra,
        },
      });
    const other = await prisma.dlrDealership.create({
      data: { code: 'LDN-T2', name: 'Other', timeZone: 'Europe/London', openingHours: {} },
    });
    const elsewhere = async () => ({
      dealershipId: other.id,
      technicianId: (await prisma.wksTechnician.create({ data: { dealershipId: other.id, name: 'Tech' } })).id,
      serviceBayId: (await prisma.wksServiceBay.create({ data: { dealershipId: other.id, name: `Bay ${++bayNo}` } }))
        .id,
    });
    const car = await vehicle();

    const inside = await row('09:30', '10:30');
    await row('08:30', '10:00'); // ends when the slot starts
    await row('11:30', '12:00'); // starts when the slot ends
    await row('10:00', '11:00', { status: 'cancelled', cancelReason: 'Customer called', cancelledAt: new Date() });
    await row('10:00', '11:00', await elsewhere()); // another dealership, another car
    const carElsewhere = await row('11:00', '12:00', { ...(await elsewhere()), vehicleId: car });

    const repo = new PrismaAppointmentRepository(prisma as unknown as PrismaService);
    const found = await repo.booked(dealershipId, car, { start: on13('10:00'), end: on13('11:30') });
    expect(found).toEqual([
      expect.objectContaining({ technicianId: inside.technicianId, start: on13('09:30'), end: on13('10:30') }),
      expect.objectContaining({ vehicleId: car, technicianId: carElsewhere.technicianId, start: on13('11:00') }),
    ]);

    // The index can answer the read's predicate (sequential scans switched off, so the plan shows what is usable).
    const plan = await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe('SET LOCAL enable_seqscan = off');
      return tx.$queryRaw<Array<{ 'QUERY PLAN': string }>>`
        EXPLAIN SELECT 1 FROM sch_appointment
        WHERE status = 'confirmed' AND dealership_id = ${dealershipId}::uuid
          AND tstzrange(start_at, end_at, '[)') && tstzrange(${on13('10:00')}::timestamptz, ${on13('11:30')}::timestamptz, '[)')`;
    });
    expect(plan.map((p) => p['QUERY PLAN']).join('\n')).toContain('sch_appointment_dealership_period_idx');
  });

  it('D-24 rejects references to master data that does not exist', async () => {
    await expect(
      prisma.schAppointment.create({
        data: { ...(await appointment({ start: '17:00', end: '18:00' })), technicianId: uuidv7() },
      }),
    ).rejects.toThrow(/sch_appointment_technician_id_fkey/);
    await expect(
      prisma.schAppointment.create({
        data: { ...(await appointment({ start: '17:00', end: '18:00' })), vehicleId: uuidv7() },
      }),
    ).rejects.toThrow(/sch_appointment_vehicle_id_fkey/);
  });

  it('rejects an end before the start, an unknown status and a cancellation without reason', async () => {
    await expect(
      prisma.schAppointment.create({ data: await appointment({ start: '11:00', end: '11:00' }) }),
    ).rejects.toThrow(/sch_appointment_time_order_chk/);
    await expect(
      prisma.schAppointment.create({
        data: { ...(await appointment({ start: '11:00', end: '12:00' })), status: 'pending', cancelReason: 'n/a' },
      }),
    ).rejects.toThrow(/sch_appointment_status_chk/);
    await expect(
      prisma.schAppointment.create({
        data: { ...(await appointment({ start: '11:00', end: '12:00' })), status: 'cancelled' },
      }),
    ).rejects.toThrow(/sch_appointment_cancel_reason_chk/);
  });
});
