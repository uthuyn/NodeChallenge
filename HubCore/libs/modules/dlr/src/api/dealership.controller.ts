import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiErrors, ApiOk, itemPath } from '@plt/http';
import { type Page } from '@plt/paging';
import { DealershipService } from '../domain/dealership.service.js';
import {
  DealershipIdParam,
  DealershipPage,
  DealershipResponse,
  ListDealershipsQuery,
  toDealershipResponse,
} from './dealership.dto.js';

@ApiTags('Dealerships (dlr)')
@Controller('v1/dlr')
export class DealershipController {
  constructor(private readonly dealerships: DealershipService) {}

  @Get('dealerships')
  @ApiOperation({ summary: 'List dealerships' })
  @ApiOk(DealershipPage)
  @ApiErrors('core.invalid_input')
  async list(@Query({ schema: ListDealershipsQuery }) query: ListDealershipsQuery): Promise<Page<DealershipResponse>> {
    const page = await this.dealerships.list(query.limit, query.cursor);
    return { items: page.items.map(toDealershipResponse), page: page.page };
  }

  @Get(itemPath('dealerships'))
  @ApiOperation({ summary: 'One dealership with its opening hours' })
  @ApiOk(DealershipResponse)
  @ApiErrors('core.invalid_input', 'core.not_found')
  async get(@Param('id', { schema: DealershipIdParam }) id: string): Promise<DealershipResponse> {
    return toDealershipResponse(await this.dealerships.getOrThrow(id));
  }
}
