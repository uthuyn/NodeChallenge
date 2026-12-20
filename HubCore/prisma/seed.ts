/**
 * Demo seed (`pnpm db:seed`): empties the module tables and fills them with synthetic data.
 * Faker runs with a fixed seed and ids come from seedId(), so every run produces the same data and ids.
 * `LOAD_DEALERSHIPS=<n>` (`pnpm load:seed`) adds n load-test dealerships with their staff and 10 customers each
 * (docs/project/load-test-plan.md §3), plus `LOAD_APPOINTMENTS` past appointments (default 1,000,000 with load
 * dealerships, else 0) so load tests run against tables with a history. The demo dealerships and bookings stay; other ids differ from the demo seed,
 * because ids are handed out in order. Run `pnpm db:seed` afterwards to get the demo data back.
 * This script is a composition root like an app: it may call every module's seed function.
 */
import { en, Faker } from '@faker-js/faker';
import { seedCatalog } from '@mod/cat';
import { seedCustomers } from '@mod/cus';
import { seedDealerships } from '@mod/dlr';
import { type HistoryPair, seedAppointments, seedHistory } from '@mod/sch';
import { seedWorkshop } from '@mod/wks';
import { loadConfig } from '@plt/config';
import { PrismaService, seedId } from '@plt/db';

const faker = new Faker({ locale: [en] });
faker.seed(20261219);
let n = 0;
const nextId = () => seedId(n++, (count) => Uint8Array.from({ length: count }, () => faker.number.int(255)));

/** Date (YYYY-MM-DD, UTC) of the first Tuesday at least 2 days ahead, so demo bookings are always in the future. */
function nextTuesday(from: Date): string {
  const d = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate() + 2));
  while (d.getUTCDay() !== 2) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

const loadDealerships = Number(process.env.LOAD_DEALERSHIPS ?? 0);
if (!Number.isInteger(loadDealerships) || loadDealerships < 0 || loadDealerships > 5000) {
  throw new Error('LOAD_DEALERSHIPS must be a whole number from 0 to 5000');
}

const loadAppointments = Number(process.env.LOAD_APPOINTMENTS ?? (loadDealerships > 0 ? 1_000_000 : 0));
if (!Number.isInteger(loadAppointments) || loadAppointments < 0 || loadAppointments > 5_000_000) {
  throw new Error('LOAD_APPOINTMENTS must be a whole number from 0 to 5000000');
}

const prisma = new PrismaService(loadConfig(process.env));
try {
  // Fixed statement, no values: order does not matter with CASCADE, the list documents what is reset.
  await prisma.$executeRaw`TRUNCATE plt_outbox, plt_idempotency_key, sch_appointment, wks_technician_skill, wks_technician, wks_service_bay, wks_skill,
    cat_service_type, cus_vehicle, cus_customer, dlr_dealership CASCADE`;

  const dealerships = await seedDealerships(prisma, nextId, loadDealerships);
  const workshop = await seedWorkshop(prisma, faker, nextId, {
    // Nobody in New York can work on EV high-voltage systems: demo of sch.no_qualified_technician.
    dealerships: dealerships.map((d) => ({ id: d.id, withoutSkills: d.code === 'NYC-01' ? ['ev_high_voltage'] : [] })),
  });
  const serviceTypes = await seedCatalog(prisma, nextId);
  const customers = await seedCustomers(prisma, faker, nextId, 20 + loadDealerships * 10);

  // Demo bookings in Berlin on the next Tuesday at 09:00 UTC: a full service for the engine technician and a tyre
  // change for a tyre technician in a second bay; plus one cancelled oil change. A full-service preview at 09:00 then
  // answers sch.no_technician_free, and one at 10:30 finds the technician free again.
  const berlin = dealerships.find((d) => d.code === 'BER-01')!;
  const fullService = serviceTypes.find((s) => s.code === 'full_service')!;
  const oilChange = serviceTypes.find((s) => s.code === 'oil_change')!;
  const tyreChange = serviceTypes.find((s) => s.code === 'tyre_change')!;
  const staff = workshop.technicians.filter((t) => t.dealershipId === berlin.id);
  const engineTechs = staff.filter((t) => t.skills.includes('engine'));
  const tyreTech = staff.find((t) => t.skills.includes('tyres') && !engineTechs.includes(t));
  const generalTech = staff.find((t) => t.skills.includes('general'));
  const bays = workshop.serviceBays.filter((b) => b.dealershipId === berlin.id);
  const day = nextTuesday(new Date());
  const at = (hhmmUtc: string) => new Date(`${day}T${hhmmUtc}:00Z`);
  const demo = [
    { type: fullService, tech: engineTechs[0], bay: bays[0], start: at('09:00') },
    { type: tyreChange, tech: tyreTech, bay: bays[1], start: at('09:00') },
    { type: oilChange, tech: generalTech, bay: bays[2], start: at('13:00'), cancelReason: 'Customer moved it' },
  ].filter((d) => d.tech && d.bay);
  await seedAppointments(
    prisma,
    nextId,
    demo.map((d, i) => ({
      dealershipId: berlin.id,
      customerId: customers[i]!.customerId,
      vehicleId: customers[i]!.vehicleIds[0]!,
      serviceTypeId: d.type.id,
      durationMinutes: d.type.durationMinutes,
      technicianId: d.tech!.id,
      serviceBayId: d.bay!.id,
      start: d.start,
      cancelReason: d.cancelReason,
      cancelledAt: d.cancelReason ? new Date() : undefined,
    })),
  );

  // Load-test history: technician i books with bay i of the same dealership, doing the first service the technician
  // is qualified for; all customers' vehicles take turns. Ends before today, so the future the load test books is free.
  const pairs: HistoryPair[] = dealerships.flatMap((d) => {
    const techs = workshop.technicians.filter((t) => t.dealershipId === d.id);
    const bays = workshop.serviceBays.filter((b) => b.dealershipId === d.id);
    return techs.slice(0, bays.length).flatMap((t, i) => {
      const type = serviceTypes.find((s) => t.skills.includes(s.requiredSkillCode));
      return type
        ? [
            {
              dealershipId: d.id,
              technicianId: t.id,
              serviceBayId: bays[i]!.id,
              serviceTypeId: type.id,
              durationMinutes: type.durationMinutes,
            },
          ]
        : [];
    });
  });
  const vehicles = customers.flatMap((c) => c.vehicleIds.map((vehicleId) => ({ customerId: c.customerId, vehicleId })));
  const today = new Date();
  await seedHistory(prisma, {
    count: loadAppointments,
    pairs,
    vehicles,
    endBefore: new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate())),
    onProgress: (done) =>
      console.log(`History: ${done.toLocaleString('en')} of ${loadAppointments.toLocaleString('en')}`),
  });

  const counts = {
    dealerships: await prisma.dlrDealership.count(),
    technicians: await prisma.wksTechnician.count(),
    serviceBays: await prisma.wksServiceBay.count(),
    serviceTypes: await prisma.catServiceType.count(),
    customers: await prisma.cusCustomer.count(),
    vehicles: await prisma.cusVehicle.count(),
    appointments: await prisma.schAppointment.count(),
  };
  console.log('Seeded', counts);
} finally {
  await prisma.$disconnect();
}
