import { Controller, Get, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiErrors, ApiOk } from '@plt/http';
import type { Page } from '@plt/paging';
import { CatalogService } from '../domain/catalog.service.js';
import {
  ListServiceTypesQuery,
  ServiceTypePage,
  type ServiceTypeResponse,
  toServiceTypeResponse,
} from './service-type.dto.js';

@ApiTags('Catalog (cat)')
@Controller('v1/cat')
export class ServiceTypeController {
  constructor(private readonly catalog: CatalogService) {}

  @Get('service-types')
  @ApiOperation({ summary: 'List bookable service types with duration and required skill' })
  @ApiOk(ServiceTypePage)
  @ApiErrors('core.invalid_input')
  async list(
    @Query({ schema: ListServiceTypesQuery }) query: ListServiceTypesQuery,
  ): Promise<Page<ServiceTypeResponse>> {
    const page = await this.catalog.list(query.limit, query.cursor);
    return { items: page.items.map(toServiceTypeResponse), page: page.page };
  }
}
