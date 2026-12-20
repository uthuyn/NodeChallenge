import { catalogEntry, renderMessage } from '@plt/errors';
import { pageOf, pageQueryShape } from '@plt/paging';
import { z } from 'zod';
import type { AppointmentView, PreviewResult } from '../domain/booking.service.js';
import type { BookingRequest, ConfirmRequest } from '../domain/booking-check.js';

/** ISO 8601 instant with an offset (`Z` or `±hh:mm`), turned into a Date. */
const instant = z.iso.datetime({ offset: true }).transform((v) => new Date(v));

/**
 * Preview body (docs/modules/sch, HTTP API). `end` is computed (BR-SCH-01). Without `technicianId` / `serviceBayId`
 * the preview picks them (BR-SCH-07); with them it checks that pair.
 */
export const BookingBody = z.strictObject({
  dealershipId: z.uuid(),
  customerId: z.uuid(),
  vehicleId: z.uuid(),
  serviceTypeId: z.uuid(),
  start: instant,
  technicianId: z.uuid().optional(),
  serviceBayId: z.uuid().optional(),
});
export type BookingBody = z.output<typeof BookingBody>;

export const toBookingRequest = (b: BookingBody): BookingRequest => ({
  dealershipId: b.dealershipId,
  customerId: b.customerId,
  vehicleId: b.vehicleId,
  serviceTypeId: b.serviceTypeId,
  start: b.start,
  technicianId: b.technicianId,
  serviceBayId: b.serviceBayId,
});

/** Confirm body: the preview body with the previewed technician and bay required (D-41). */
export const ConfirmBody = BookingBody.extend({ technicianId: z.uuid(), serviceBayId: z.uuid() });
export type ConfirmBody = z.output<typeof ConfirmBody>;

export const toConfirmRequest = (b: ConfirmBody): ConfirmRequest => ({
  ...toBookingRequest(b),
  technicianId: b.technicianId,
  serviceBayId: b.serviceBayId,
});

export const AppointmentIdParam = z.uuid();

export const ListAppointmentsQuery = z.strictObject({
  dealershipId: z.uuid(),
  from: instant.optional(),
  to: instant.optional(),
  status: z.enum(['confirmed', 'cancelled']).optional(),
  ...pageQueryShape,
});
export type ListAppointmentsQuery = z.output<typeof ListAppointmentsQuery>;

export const CancelBody = z.strictObject({ reason: z.string().trim().min(1).max(250) });
export type CancelBody = z.output<typeof CancelBody>;

const NamedRef = z.object({ id: z.uuid(), name: z.string() });
const isoInstant = z.iso.datetime({ offset: true }).meta({ example: '2027-01-12T09:00:00.000Z' });

export const AppointmentResponse = z
  .object({
    id: z.uuid(),
    reference: z
      .string()
      .regex(/^[0-9A-HJKMNP-TV-Z]{1,4}(-[0-9A-HJKMNP-TV-Z]{1,4}){0,3}$/)
      .meta({
        description:
          'Booking reference for people (quote it on the phone or by e-mail): a Snowflake id (D-36) written in ' +
          'Crockford Base32, in groups of four (D-46). 12 characters until 2034, then 13. Sorted by creation time.',
        example: '3S4H-C2G0-016J',
      }),
    status: z.enum(['confirmed', 'cancelled']),
    start: isoInstant,
    end: isoInstant.meta({ description: 'start + the service type duration (BR-SCH-01)' }),
    dealership: NamedRef,
    serviceType: NamedRef.extend({ durationMinutes: z.number().int() }),
    technician: NamedRef,
    serviceBay: NamedRef,
    customerId: z.uuid().meta({ description: 'Id only: personal data stays in cus (BR-CUS-02)' }),
    vehicleId: z.uuid(),
    cancelReason: z.string().nullable(),
    cancelledAt: isoInstant.nullable(),
    version: z.number().int(),
    createdAt: isoInstant,
    updatedAt: isoInstant,
  })
  .meta({ id: 'Appointment' });
export type AppointmentResponse = z.infer<typeof AppointmentResponse>;
export const AppointmentPage = pageOf(AppointmentResponse);

export const toAppointmentResponse = (a: AppointmentView): AppointmentResponse => ({
  id: a.id,
  reference: a.reference,
  status: a.status,
  start: a.start.toISOString(),
  end: a.end.toISOString(),
  dealership: a.dealership,
  serviceType: a.serviceType,
  technician: a.technician,
  serviceBay: a.serviceBay,
  customerId: a.customerId,
  vehicleId: a.vehicleId,
  cancelReason: a.cancelReason,
  cancelledAt: a.cancelledAt?.toISOString() ?? null,
  version: a.version,
  createdAt: a.createdAt.toISOString(),
  updatedAt: a.updatedAt.toISOString(),
});

export const PreviewResponse = z
  .object({
    valid: z.boolean().meta({ description: 'false when the booking is not possible; see problems' }),
    preview: z
      .object({ start: isoInstant, end: isoInstant, technician: NamedRef, serviceBay: NamedRef })
      .nullable()
      .meta({ description: 'The technician and bay a confirm would take (null when not valid)' }),
    problems: z.array(
      z.object({
        code: z.string().meta({ example: 'sch.no_technician_free' }),
        message: z.string(),
        params: z.record(z.string(), z.unknown()),
      }),
    ),
  })
  .meta({ id: 'BookingPreview' });
export type PreviewResponse = z.infer<typeof PreviewResponse>;

export const toPreviewResponse = (r: PreviewResult): PreviewResponse =>
  r.valid
    ? {
        valid: true,
        preview: {
          start: r.start.toISOString(),
          end: r.end.toISOString(),
          technician: r.technician,
          serviceBay: r.serviceBay,
        },
        problems: [],
      }
    : {
        valid: false,
        preview: null,
        problems: r.problems.map((p) => ({
          code: p.code,
          message: renderMessage(catalogEntry(p.code)?.message ?? p.code, p.params),
          params: p.params,
        })),
      };
