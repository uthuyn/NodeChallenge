import { Module } from '@nestjs/common';
import { CustomerController } from './api/customer.controller.js';
import { PrismaCustomerRepository } from './data/prisma-customer.repository.js';
import { CustomerRepository } from './domain/customer.repository.js';
import { CustomerService } from './domain/customer.service.js';

/** Customers and vehicles, the only module with personal data (docs/modules/cus). Read-only in release 1. */
@Module({
  controllers: [CustomerController],
  providers: [CustomerService, { provide: CustomerRepository, useClass: PrismaCustomerRepository }],
  exports: [CustomerService],
})
export class CusModule {}
