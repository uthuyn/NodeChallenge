import { pageOf, pageQueryShape } from '@plt/paging';
import { z } from 'zod';
import { type Dealership, openingHoursSchema } from '../domain/dealership.js';

export const ListDealershipsQuery = z.strictObject({ ...pageQueryShape });
export type ListDealershipsQuery = z.infer<typeof ListDealershipsQuery>;

export const DealershipIdParam = z.uuid();

export const DealershipResponse = z
  .object({
    id: z.uuid(),
    code: z.string().meta({ example: 'BER-01' }),
    name: z.string(),
    timeZone: z
      .string()
      .meta({ description: 'IANA time zone; opening hours are local to it', example: 'Europe/Berlin' }),
    openingHours: openingHoursSchema,
    isActive: z.boolean(),
  })
  .meta({ id: 'Dealership' });
export type DealershipResponse = z.infer<typeof DealershipResponse>;
export const DealershipPage = pageOf(DealershipResponse);

export const toDealershipResponse = (d: Dealership): DealershipResponse => ({
  id: d.id,
  code: d.code,
  name: d.name,
  timeZone: d.timeZone,
  openingHours: d.openingHours,
  isActive: d.isActive,
});
