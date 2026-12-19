import { Module } from '@nestjs/common';
import { CatModule } from '@mod/cat';
import { CusModule } from '@mod/cus';
import { DlrModule } from '@mod/dlr';
import { WksModule } from '@mod/wks';
import { AppointmentController } from './api/appointment.controller.js';
import {
  CatServiceCatalog,
  CusCustomerDirectory,
  DlrDealershipDirectory,
  WksWorkshopDirectory,
} from './data/adapters/directory.adapters.js';
import { PrismaAppointmentRepository } from './data/prisma-appointment.repository.js';
import { AppointmentRepository } from './domain/appointment.js';
import { BookingOutcomes } from './domain/booking-outcomes.js';
import { BookingService } from './domain/booking.service.js';
import { NotifyCustomerHandler } from './handlers/notify-customer.handler.js';
import {
  CustomerDirectory,
  DealershipDirectory,
  ServiceCatalog,
  WorkshopDirectory,
} from './domain/ports/directories.js';

/** Scheduling (docs/modules/sch): preview, confirm, read, list and cancel appointments. */
@Module({
  imports: [DlrModule, WksModule, CatModule, CusModule],
  controllers: [AppointmentController],
  providers: [
    BookingService,
    BookingOutcomes,
    NotifyCustomerHandler,
    { provide: AppointmentRepository, useClass: PrismaAppointmentRepository },
    { provide: DealershipDirectory, useClass: DlrDealershipDirectory },
    { provide: WorkshopDirectory, useClass: WksWorkshopDirectory },
    { provide: ServiceCatalog, useClass: CatServiceCatalog },
    { provide: CustomerDirectory, useClass: CusCustomerDirectory },
  ],
  exports: [BookingService, NotifyCustomerHandler],
})
export class SchModule {}
