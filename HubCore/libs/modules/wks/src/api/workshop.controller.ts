import { Controller, Get, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiErrors, ApiOk } from '@plt/http';
import type { Page } from '@plt/paging';
import { WorkshopService } from '../domain/workshop.service.js';
import {
  ListServiceBaysQuery,
  ListTechniciansQuery,
  ServiceBayPage,
  TechnicianPage,
  type ServiceBayResponse,
  type TechnicianResponse,
  toServiceBayResponse,
  toTechnicianResponse,
} from './workshop.dto.js';

@ApiTags('Workshop (wks)')
@Controller('v1/wks')
export class WorkshopController {
  constructor(private readonly workshop: WorkshopService) {}

  @Get('technicians')
  @ApiOperation({ summary: "A dealership's technicians, optionally only those with a skill" })
  @ApiOk(TechnicianPage)
  @ApiErrors('core.invalid_input')
  async technicians(
    @Query({ schema: ListTechniciansQuery }) query: ListTechniciansQuery,
  ): Promise<Page<TechnicianResponse>> {
    const { limit, cursor, ...filter } = query;
    const page = await this.workshop.listTechnicians(filter, limit, cursor);
    return { items: page.items.map(toTechnicianResponse), page: page.page };
  }

  @Get('service-bays')
  @ApiOperation({ summary: "A dealership's service bays" })
  @ApiOk(ServiceBayPage)
  @ApiErrors('core.invalid_input')
  async serviceBays(
    @Query({ schema: ListServiceBaysQuery }) query: ListServiceBaysQuery,
  ): Promise<Page<ServiceBayResponse>> {
    const { limit, cursor, ...filter } = query;
    const page = await this.workshop.listServiceBays(filter, limit, cursor);
    return { items: page.items.map(toServiceBayResponse), page: page.page };
  }
}
