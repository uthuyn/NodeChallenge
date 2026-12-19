import { pageOf, pageQueryShape } from '@plt/paging';
import { z } from 'zod';
import type { ServiceType } from '../domain/service-type.js';

export const ListServiceTypesQuery = z.strictObject({ ...pageQueryShape });
export type ListServiceTypesQuery = z.infer<typeof ListServiceTypesQuery>;

export const ServiceTypeResponse = z
  .object({
    id: z.uuid(),
    code: z.string().meta({ example: 'full_service' }),
    name: z.string(),
    durationMinutes: z.number().int().meta({ description: 'Fixed duration; the appointment end is start + this' }),
    requiredSkillCode: z.string().meta({ description: 'Skill a technician needs for it', example: 'engine' }),
  })
  .meta({ id: 'ServiceType' });
export type ServiceTypeResponse = z.infer<typeof ServiceTypeResponse>;
export const ServiceTypePage = pageOf(ServiceTypeResponse);

export const toServiceTypeResponse = (s: ServiceType): ServiceTypeResponse => ({
  id: s.id,
  code: s.code,
  name: s.name,
  durationMinutes: s.durationMinutes,
  requiredSkillCode: s.requiredSkillCode,
});
