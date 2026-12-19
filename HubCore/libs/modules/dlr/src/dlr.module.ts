import { Module } from '@nestjs/common';
import { DealershipController } from './api/dealership.controller.js';
import { PrismaDealershipRepository } from './data/prisma-dealership.repository.js';
import { DealershipRepository } from './domain/dealership.repository.js';
import { DealershipService } from './domain/dealership.service.js';

/** Dealership master data (docs/modules/dlr). Read-only in release 1. */
@Module({
  controllers: [DealershipController],
  providers: [DealershipService, { provide: DealershipRepository, useClass: PrismaDealershipRepository }],
  exports: [DealershipService],
})
export class DlrModule {}
