import { Module } from '@nestjs/common';
import { WorkshopController } from './api/workshop.controller.js';
import { PrismaWorkshopRepository } from './data/prisma-workshop.repository.js';
import { WorkshopRepository } from './domain/workshop.repository.js';
import { WorkshopService } from './domain/workshop.service.js';

/** Workshop master data: technicians, skills, service bays (docs/modules/wks). Read-only in release 1. */
@Module({
  controllers: [WorkshopController],
  providers: [WorkshopService, { provide: WorkshopRepository, useClass: PrismaWorkshopRepository }],
  exports: [WorkshopService],
})
export class WksModule {}
