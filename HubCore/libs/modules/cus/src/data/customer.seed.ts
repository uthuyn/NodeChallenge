import type { Faker } from '@faker-js/faker';
import type { PrismaService } from '@plt/db';

/** Seeds synthetic customers with 1–2 vehicles each (docs/modules/cus, "Seed data"). Faker only, no real data. */
export async function seedCustomers(
  prisma: PrismaService,
  faker: Faker,
  nextId: () => string,
  count = 20,
): Promise<Array<{ customerId: string; vehicleIds: string[] }>> {
  const seeded: Array<{ customerId: string; vehicleIds: string[] }> = [];
  const vins = new Set<string>();
  for (let i = 0; i < count; i++) {
    const firstName = faker.person.firstName();
    const lastName = faker.person.lastName();
    const vehicles = Array.from({ length: faker.number.int({ min: 1, max: 2 }) }, () => {
      let vin = faker.vehicle.vin();
      while (vins.has(vin)) vin = faker.vehicle.vin();
      vins.add(vin);
      return {
        id: nextId(),
        vin,
        make: faker.vehicle.manufacturer().slice(0, 50),
        model: faker.vehicle.model().slice(0, 50),
        year: faker.number.int({ min: 2012, max: 2026 }),
        registration: faker.vehicle.vrm(),
      };
    });
    const customerId = nextId();
    seeded.push({ customerId, vehicleIds: vehicles.map((v) => v.id) });
    await prisma.cusCustomer.create({
      data: {
        id: customerId,
        name: `${firstName} ${lastName}`,
        email: faker.internet.email({ firstName, lastName, provider: 'example.com' }).toLowerCase(),
        phone: `+4477${faker.string.numeric(8)}`,
        vehicles: { create: vehicles },
      },
    });
  }
  return seeded;
}
