import { describe, expect, it } from 'vitest';
import { checkBooking } from '../../src/domain/booking-check.js';
import { bay, booked, context, fullService, request, t, technician } from './fixtures.js';

const codes = (result: ReturnType<typeof checkBooking>) => (result.valid ? [] : result.problems.map((p) => p.code));

describe('checkBooking', () => {
  it('BR-SCH-01 BR-SCH-07 a valid request gets the first free technician and bay and a computed end', () => {
    expect(checkBooking(request(), context())).toEqual({
      valid: true,
      assignment: {
        technicianId: 't-1',
        serviceBayId: 'b-1',
        start: t('2027-01-12T09:00:00Z'),
        end: t('2027-01-12T10:30:00Z'),
      },
    });
  });

  it('BR-SCH-07 the same input on the same data always gives the same result', () => {
    const ctx = context({ booked: [booked('t-1', 'b-9', '2027-01-12T09:30:00Z', '2027-01-12T10:00:00Z')] });
    const first = checkBooking(request(), ctx);
    expect(checkBooking(request(), ctx)).toEqual(first);
    expect(first).toMatchObject({ valid: true, assignment: { technicianId: 't-2', serviceBayId: 'b-1' } });
  });

  it('BR-SCH-12 reports every unknown reference as core.not_found', () => {
    const result = checkBooking(
      request(),
      context({ dealership: null, serviceType: null, customerExists: false, vehicle: null }),
    );
    expect(result.valid).toBe(false);
    expect(result.valid ? [] : result.problems).toEqual([
      { code: 'core.not_found', params: { resource: 'dealership', id: 'd-london' } },
      { code: 'core.not_found', params: { resource: 'service_type', id: 'st-full' } },
      { code: 'core.not_found', params: { resource: 'customer', id: 'c-1' } },
      { code: 'core.not_found', params: { resource: 'vehicle', id: 'v-1' } },
    ]);
  });

  it('BR-SCH-12 rejects a vehicle that belongs to another customer', () => {
    const result = checkBooking(request(), context({ vehicle: { vehicleId: 'v-1', customerId: 'c-2' } }));
    expect(result).toEqual({
      valid: false,
      problems: [{ code: 'core.value_not_allowed', params: { field: 'vehicleId', reason: 'not_owned_by_customer' } }],
    });
  });

  it('BR-SCH-12 rejects a requested technician or bay of another dealership', () => {
    const result = checkBooking(
      request({ technicianId: 't-x', serviceBayId: 'b-x' }),
      context({
        requestedTechnician: technician('t-x', { dealershipId: 'd-berlin' }),
        requestedServiceBay: bay('b-x', { dealershipId: 'd-berlin' }),
      }),
    );
    expect(result.valid ? [] : result.problems.map((p) => p.params)).toEqual([
      { field: 'technicianId', reason: 'other_dealership' },
      { field: 'serviceBayId', reason: 'other_dealership' },
    ]);
  });

  it('BR-SCH-03 rejects a requested technician without the required skill', () => {
    const result = checkBooking(
      request({ technicianId: 't-x' }),
      context({ requestedTechnician: technician('t-x', { skills: ['tyres'] }) }),
    );
    expect(result).toEqual({
      valid: false,
      problems: [{ code: 'core.value_not_allowed', params: { field: 'technicianId', reason: 'not_qualified' } }],
    });
  });

  it('BR-SCH-12 reports an unknown requested technician or bay, and rejects inactive ones', () => {
    expect(codes(checkBooking(request({ technicianId: 't-x' }), context({ requestedTechnician: null })))).toEqual([
      'core.not_found',
    ]);
    const inactive = checkBooking(
      request({ serviceBayId: 'b-x' }),
      context({ requestedServiceBay: bay('b-x', { isActive: false }) }),
    );
    expect(inactive.valid ? [] : inactive.problems[0]!.params).toEqual({ field: 'serviceBayId', reason: 'inactive' });
    const retired = checkBooking(request(), context({ serviceType: fullService({ isActive: false }) }));
    expect(retired.valid ? [] : retired.problems[0]!.params).toEqual({ field: 'serviceTypeId', reason: 'inactive' });
  });

  it('BR-SCH-02 BR-SCH-13 reports all time problems together and does not look at resources', () => {
    const result = checkBooking(
      request({ start: t('2027-01-03T07:10:00Z') }), // Sunday, in the past, off the grid
      context({ qualifiedTechnicians: [] }),
    );
    expect(codes(result)).toEqual(['sch.start_time_not_allowed', 'sch.outside_opening_hours']);
  });

  it('BR-SCH-04 BR-SCH-05 reports busy resources once the time is bookable', () => {
    const result = checkBooking(
      request(),
      context({
        qualifiedTechnicians: [technician('t-1')],
        serviceBays: [bay('b-1')],
        booked: [booked('t-1', 'b-1', '2027-01-12T10:00:00Z', '2027-01-12T11:00:00Z')],
      }),
    );
    expect(codes(result)).toEqual(['sch.no_technician_free', 'sch.no_service_bay_free']);
  });

  it('BR-SCH-16 a vehicle already booked elsewhere is refused even when a team is free, before resources', () => {
    const result = checkBooking(
      request(),
      context({ booked: [booked('t-9', 'b-9', '2027-01-12T09:30:00Z', '2027-01-12T10:00:00Z', 'confirmed', 'v-1')] }),
    );
    expect(codes(result)).toEqual(['sch.vehicle_already_booked']);
  });

  it('BR-SCH-09 a requested resource that was taken gives a suggestion for the same start', () => {
    const result = checkBooking(
      request({ technicianId: 't-1', serviceBayId: 'b-1' }),
      context({
        requestedTechnician: technician('t-1'),
        requestedServiceBay: bay('b-1'),
        booked: [booked('t-1', 'b-1', '2027-01-12T09:00:00Z', '2027-01-12T10:30:00Z')],
      }),
    );
    expect(result).toMatchObject({
      valid: false,
      problems: [
        {
          code: 'sch.resource_unavailable',
          params: {
            technicianId: 't-1',
            serviceBayId: 'b-1',
            suggestion: { technicianId: 't-2', serviceBayId: 'b-2', start: '2027-01-12T09:00:00.000Z' },
          },
        },
      ],
    });
  });
});
