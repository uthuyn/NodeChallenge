import { pageOf, pageQueryShape } from '@plt/paging';
import { z } from 'zod';
import type { ServiceBay, Technician } from '../domain/workshop.js';

export const ListTechniciansQuery = z.strictObject({
  dealershipId: z.uuid(),
  skillCode: z
    .string()
    .regex(/^[a-z][a-z0-9_]*$/)
    .max(40)
    .optional(),
  ...pageQueryShape,
});
export type ListTechniciansQuery = z.infer<typeof ListTechniciansQuery>;

export const ListServiceBaysQuery = z.strictObject({ dealershipId: z.uuid(), ...pageQueryShape });
export type ListServiceBaysQuery = z.infer<typeof ListServiceBaysQuery>;

export const TechnicianResponse = z
  .object({
    id: z.uuid(),
    name: z.string(),
    skills: z.array(z.string()).meta({ example: ['engine', 'tyres'] }),
    isActive: z.boolean(),
  })
  .meta({ id: 'Technician' });
export type TechnicianResponse = z.infer<typeof TechnicianResponse>;
export const TechnicianPage = pageOf(TechnicianResponse);

export const ServiceBayResponse = z
  .object({ id: z.uuid(), name: z.string().meta({ example: 'Bay 2' }), isActive: z.boolean() })
  .meta({ id: 'ServiceBay' });
export type ServiceBayResponse = z.infer<typeof ServiceBayResponse>;
export const ServiceBayPage = pageOf(ServiceBayResponse);

export const toTechnicianResponse = (t: Technician): TechnicianResponse => ({
  id: t.id,
  name: t.name,
  skills: t.skills,
  isActive: t.isActive,
});

export const toServiceBayResponse = (b: ServiceBay): ServiceBayResponse => ({
  id: b.id,
  name: b.name,
  isActive: b.isActive,
});
