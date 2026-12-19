import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiErrors, ApiOk, itemPath } from '@plt/http';
import { type Page } from '@plt/paging';
import { CustomerService } from '../domain/customer.service.js';
import {
  CustomerIdParam,
  CustomerPage,
  CustomerResponse,
  type CustomerSummaryResponse,
  ListCustomersQuery,
  toCustomerResponse,
  toCustomerSummary,
  toVehicleResponse,
  VehicleList,
  type VehicleResponse,
} from './customer.dto.js';

@ApiTags('Customers (cus)')
@Controller('v1/cus')
export class CustomerController {
  constructor(private readonly customers: CustomerService) {}

  @Get('customers')
  @ApiOperation({ summary: 'List customers (id and name only)' })
  @ApiOk(CustomerPage)
  @ApiErrors('core.invalid_input')
  async list(@Query({ schema: ListCustomersQuery }) query: ListCustomersQuery): Promise<Page<CustomerSummaryResponse>> {
    const page = await this.customers.list(query.limit, query.cursor);
    return { items: page.items.map(toCustomerSummary), page: page.page };
  }

  @Get(itemPath('customers'))
  @ApiOperation({ summary: 'One customer with contact details' })
  @ApiOk(CustomerResponse)
  @ApiErrors('core.invalid_input', 'core.not_found')
  async get(@Param('id', { schema: CustomerIdParam }) id: string): Promise<CustomerResponse> {
    return toCustomerResponse(await this.customers.getOrThrow(id));
  }

  @Get(`${itemPath('customers')}/vehicles`)
  @ApiOperation({ summary: "A customer's vehicles (VIN shortened to its last 4 characters)" })
  @ApiOk(VehicleList)
  @ApiErrors('core.invalid_input', 'core.not_found')
  async vehicles(@Param('id', { schema: CustomerIdParam }) id: string): Promise<{ items: VehicleResponse[] }> {
    const vehicles = await this.customers.vehiclesOf(id);
    return { items: vehicles.map(toVehicleResponse) };
  }
}
