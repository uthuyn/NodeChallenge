import { Injectable } from '@nestjs/common';
import { PrismaService } from '@plt/db';
import type { Customer, Vehicle } from '../domain/customer.js';
import { CustomerRepository } from '../domain/customer.repository.js';

const customerFields = { id: true, name: true, email: true, phone: true } as const;
const vehicleFields = {
  id: true,
  customerId: true,
  vin: true,
  make: true,
  model: true,
  year: true,
  registration: true,
} as const;

@Injectable()
export class PrismaCustomerRepository extends CustomerRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  findById(id: string): Promise<Customer | null> {
    return this.prisma.cusCustomer.findUnique({ where: { id }, select: customerFields });
  }

  list(take: number, afterId?: string): Promise<Customer[]> {
    return this.prisma.cusCustomer.findMany({
      where: afterId ? { id: { gt: afterId } } : {},
      select: customerFields,
      orderBy: { id: 'asc' },
      take,
    });
  }

  vehicles(customerId: string): Promise<Vehicle[]> {
    return this.prisma.cusVehicle.findMany({ where: { customerId }, select: vehicleFields, orderBy: { id: 'asc' } });
  }

  vehicle(id: string): Promise<Vehicle | null> {
    return this.prisma.cusVehicle.findUnique({ where: { id }, select: vehicleFields });
  }
}
