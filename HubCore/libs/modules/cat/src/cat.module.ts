import { Module } from '@nestjs/common';
import { ServiceTypeController } from './api/service-type.controller.js';
import { PrismaServiceTypeRepository } from './data/prisma-service-type.repository.js';
import { CatalogService } from './domain/catalog.service.js';
import { ServiceTypeRepository } from './domain/service-type.repository.js';

/** Service catalogue (docs/modules/cat). Read-only in release 1. */
@Module({
  controllers: [ServiceTypeController],
  providers: [CatalogService, { provide: ServiceTypeRepository, useClass: PrismaServiceTypeRepository }],
  exports: [CatalogService],
})
export class CatModule {}
