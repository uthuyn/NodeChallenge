import { describe, expect, it } from 'vitest';
import {
  assignResources,
  busyResources,
  openingHoursProblem,
  overlaps,
  slotFor,
  startTimeProblem,
  vehicleProblem,
} from '../../src/domain/availability.rules.js';
import { bay, booked, dealership, NOW, t, technician } from './fixtures.js';

const slot = (start: string, end: string) => ({ start: t(start), end: t(end) });

describe('BR-SCH-01 end time', () => {
  it('BR-SCH-01 the server computes end = start + duration', () => {
    expect(slotFor(t('2027-01-12T09:00:00Z'), 90)).toEqual(slot('2027-01-12T09:00:00Z', '2027-01-12T10:30:00Z'));
    expect(slotFor(t('2027-01-12T17:15:00Z'), 45).end).toEqual(t('2027-01-12T18:00:00Z'));
  });
});

describe('overlap of half-open slots', () => {
  const a = slot('2027-01-12T09:00:00Z', '2027-01-12T10:00:00Z');
  it.each([
    ['touching after', slot('2027-01-12T10:00:00Z', '2027-01-12T11:00:00Z'), false],
    ['touching before', slot('2027-01-12T08:00:00Z', '2027-01-12T09:00:00Z'), false],
    ['identical', slot('2027-01-12T09:00:00Z', '2027-01-12T10:00:00Z'), true],
    ['contained', slot('2027-01-12T09:15:00Z', '2027-01-12T09:45:00Z'), true],
    ['containing', slot('2027-01-12T08:00:00Z', '2027-01-12T11:00:00Z'), true],
    ['crossing the start', slot('2027-01-12T08:30:00Z', '2027-01-12T09:15:00Z'), true],
    ['crossing the end', slot('2027-01-12T09:45:00Z', '2027-01-12T10:15:00Z'), true],
    ['disjoint', slot('2027-01-12T12:00:00Z', '2027-01-12T13:00:00Z'), false],
  ])('BR-SCH-08 %s → overlaps = %s', (_name, b, expected) => {
    expect(overlaps(a, b)).toBe(expected);
    expect(overlaps(b, a)).toBe(expected);
  });
});

describe('BR-SCH-02 opening hours in the dealership time zone', () => {
  const london = dealership();
  const ok = (start: string, end: string, d = london) => openingHoursProblem(slot(start, end), d) === null;

  it('BR-SCH-02 accepts a slot inside the hours and one that ends exactly at closing time', () => {
    expect(ok('2027-01-12T09:00:00Z', '2027-01-12T10:30:00Z')).toBe(true);
    expect(ok('2027-01-12T16:30:00Z', '2027-01-12T18:00:00Z')).toBe(true);
    expect(ok('2027-01-12T08:00:00Z', '2027-01-12T09:00:00Z')).toBe(true);
  });

  it('BR-SCH-02 rejects a slot that starts before opening or runs past closing', () => {
    expect(ok('2027-01-12T07:45:00Z', '2027-01-12T09:15:00Z')).toBe(false);
    expect(ok('2027-01-12T17:00:00Z', '2027-01-12T18:15:00Z')).toBe(false);
  });

  it('BR-SCH-02 uses the hours of the weekday and rejects a closed day', () => {
    expect(ok('2027-01-16T12:00:00Z', '2027-01-16T13:00:00Z')).toBe(true); // Saturday, closes 13:00
    expect(ok('2027-01-16T12:30:00Z', '2027-01-16T13:30:00Z')).toBe(false);
    expect(ok('2027-01-17T10:00:00Z', '2027-01-17T11:00:00Z')).toBe(false); // Sunday, closed
  });

  it('BR-SCH-02 evaluates hours in local time, not UTC', () => {
    const berlin = dealership({ timeZone: 'Europe/Berlin' }); // UTC+1 in January
    const newYork = dealership({ timeZone: 'America/New_York' }); // UTC-5 in January
    expect(ok('2027-01-12T07:00:00Z', '2027-01-12T08:00:00Z', berlin)).toBe(true); // 08:00 in Berlin
    expect(ok('2027-01-12T07:00:00Z', '2027-01-12T08:00:00Z', london)).toBe(false); // 07:00 in London
    expect(ok('2027-01-12T13:00:00Z', '2027-01-12T14:30:00Z', newYork)).toBe(true); // 08:00 in New York
    expect(ok('2027-01-12T22:30:00Z', '2027-01-12T23:00:00Z', newYork)).toBe(true); // 17:30 in New York
    expect(ok('2027-01-12T09:00:00Z', '2027-01-12T10:00:00Z', newYork)).toBe(false); // 04:00 in New York
  });

  it('BR-SCH-02 follows daylight saving time (London moves to BST on 28 March 2027)', () => {
    expect(ok('2027-03-22T08:00:00Z', '2027-03-22T09:00:00Z')).toBe(true); // GMT: 08:00 local
    expect(ok('2027-03-29T07:00:00Z', '2027-03-29T08:00:00Z')).toBe(true); // BST: 08:00 local
    expect(ok('2027-03-29T06:45:00Z', '2027-03-29T07:45:00Z')).toBe(false); // BST: 07:45 local
    expect(ok('2027-03-29T16:30:00Z', '2027-03-29T17:00:00Z')).toBe(true); // BST: ends 18:00 local
    expect(ok('2027-03-29T16:30:00Z', '2027-03-29T17:15:00Z')).toBe(false); // BST: ends 18:15 local
  });

  it('BR-SCH-02 rejects a slot that runs past local midnight', () => {
    const late = dealership({
      openingHours: {
        ...london.openingHours,
        tue: { open: '20:00', close: '23:59' },
        wed: { open: '00:00', close: '23:59' },
      },
    });
    expect(ok('2027-01-12T23:00:00Z', '2027-01-13T00:30:00Z', late)).toBe(false);
  });

  it('BR-SCH-02 reports the dealership, the slot and the hours', () => {
    expect(openingHoursProblem(slot('2027-01-17T10:00:00Z', '2027-01-17T11:00:00Z'), london)).toEqual({
      code: 'sch.outside_opening_hours',
      params: {
        dealershipId: 'd-london',
        start: '2027-01-17T10:00:00.000Z',
        end: '2027-01-17T11:00:00.000Z',
        openingHours: london.openingHours,
      },
    });
  });
});

describe('BR-SCH-13 start time', () => {
  const reason = (start: string, zone = 'Europe/London') =>
    (startTimeProblem(t(start), NOW, zone)?.params as { reason?: string } | undefined)?.reason ?? null;

  it('BR-SCH-13 rejects a start in the past or exactly now', () => {
    expect(reason('2027-01-04T05:45:00Z')).toBe('in_past');
    expect(reason('2027-01-04T06:00:00Z')).toBe('in_past');
    expect(reason('2027-01-04T06:15:00Z')).toBeNull();
  });

  it('BR-SCH-13 allows up to 90 days ahead and no further', () => {
    expect(reason('2027-04-04T06:00:00Z')).toBeNull(); // exactly 90 days
    expect(reason('2027-04-04T06:15:00Z')).toBe('too_far_ahead');
  });

  it('BR-SCH-13 requires the 15-minute grid, whole minutes', () => {
    expect(reason('2027-01-12T09:45:00Z')).toBeNull();
    expect(reason('2027-01-12T09:10:00Z')).toBe('not_on_grid');
    expect(reason('2027-01-12T09:00:30Z')).toBe('not_on_grid');
    expect(reason('2027-01-12T09:00:00.500Z')).toBe('not_on_grid');
  });

  it('BR-SCH-13 checks the grid in local time (zones with 30- and 45-minute offsets)', () => {
    expect(reason('2027-01-12T03:30:00Z', 'Asia/Kolkata')).toBeNull(); // 09:00 local (UTC+5:30)
    expect(reason('2027-01-12T03:15:00Z', 'Asia/Kathmandu')).toBeNull(); // 09:00 local (UTC+5:45)
    expect(reason('2027-01-12T03:00:00Z', 'Asia/Kathmandu')).toBeNull(); // 08:45 local
    expect(reason('2027-01-12T03:05:00Z', 'Asia/Kathmandu')).toBe('not_on_grid'); // 08:50 local
  });
});

describe('busy resources', () => {
  const s = slot('2027-01-12T09:00:00Z', '2027-01-12T10:30:00Z');

  it('BR-SCH-04 BR-SCH-05 a confirmed overlapping appointment makes its technician and bay busy', () => {
    const busy = busyResources(s, [booked('t-1', 'b-2', '2027-01-12T10:00:00Z', '2027-01-12T11:00:00Z')]);
    expect([...busy.technicianIds]).toEqual(['t-1']);
    expect([...busy.serviceBayIds]).toEqual(['b-2']);
  });

  it('BR-SCH-08 an appointment that ends when the slot starts does not block', () => {
    const busy = busyResources(s, [booked('t-1', 'b-1', '2027-01-12T08:00:00Z', '2027-01-12T09:00:00Z')]);
    expect(busy.technicianIds.size + busy.serviceBayIds.size).toBe(0);
  });

  it('BR-SCH-11 a cancelled appointment never blocks', () => {
    const busy = busyResources(s, [booked('t-1', 'b-1', '2027-01-12T09:00:00Z', '2027-01-12T10:30:00Z', 'cancelled')]);
    expect(busy.technicianIds.size + busy.serviceBayIds.size).toBe(0);
  });
});

describe('BR-SCH-16 one vehicle, one appointment at a time', () => {
  const s = slot('2027-01-12T09:00:00Z', '2027-01-12T10:30:00Z');
  const of = (vehicleId: string, start: string, end: string, status: 'confirmed' | 'cancelled' = 'confirmed') =>
    booked('t-9', 'b-9', start, end, status, vehicleId);

  it('BR-SCH-16 the vehicle booked at another bay in an overlapping slot is refused, naming that appointment', () => {
    expect(vehicleProblem('v-1', s, [of('v-1', '2027-01-12T10:00:00Z', '2027-01-12T11:00:00Z')])).toEqual({
      code: 'sch.vehicle_already_booked',
      params: { vehicleId: 'v-1', start: '2027-01-12T10:00:00.000Z', end: '2027-01-12T11:00:00.000Z' },
    });
  });

  it('BR-SCH-16 back-to-back, cancelled or another vehicle does not block', () => {
    expect(vehicleProblem('v-1', s, [of('v-1', '2027-01-12T10:30:00Z', '2027-01-12T11:00:00Z')])).toBeNull();
    expect(
      vehicleProblem('v-1', s, [of('v-1', '2027-01-12T09:00:00Z', '2027-01-12T10:30:00Z', 'cancelled')]),
    ).toBeNull();
    expect(vehicleProblem('v-1', s, [of('v-2', '2027-01-12T09:00:00Z', '2027-01-12T10:30:00Z')])).toBeNull();
  });
});

describe('resource assignment', () => {
  const s = slot('2027-01-12T09:00:00Z', '2027-01-12T10:30:00Z');
  const base = {
    dealershipId: 'd-london',
    skillCode: 'engine',
    slot: s,
    qualifiedTechnicians: [technician('t-2'), technician('t-1'), technician('t-3')],
    serviceBays: [bay('b-2'), bay('b-1')],
    busy: { technicianIds: new Set<string>(), serviceBayIds: new Set<string>() },
  };
  const busy = (technicianIds: string[], serviceBayIds: string[] = []) => ({
    technicianIds: new Set(technicianIds),
    serviceBayIds: new Set(serviceBayIds),
  });

  it('BR-SCH-07 picks the first free technician and bay by id, whatever the input order', () => {
    expect(assignResources(base)).toEqual({
      ok: true,
      assignment: { technicianId: 't-1', serviceBayId: 'b-1', start: s.start, end: s.end },
    });
    expect(assignResources({ ...base, busy: busy(['t-1'], ['b-1']) })).toMatchObject({
      ok: true,
      assignment: { technicianId: 't-2', serviceBayId: 'b-2' },
    });
  });

  it('BR-SCH-03 reports no_qualified_technician when nobody at the dealership has the skill', () => {
    expect(assignResources({ ...base, qualifiedTechnicians: [] })).toEqual({
      ok: false,
      problems: [{ code: 'sch.no_qualified_technician', params: { dealershipId: 'd-london', skillCode: 'engine' } }],
    });
  });

  it('BR-SCH-04 reports no_technician_free when every qualified technician is busy', () => {
    const result = assignResources({ ...base, busy: busy(['t-1', 't-2', 't-3']) });
    expect(result).toEqual({
      ok: false,
      problems: [
        {
          code: 'sch.no_technician_free',
          params: { dealershipId: 'd-london', start: '2027-01-12T09:00:00.000Z', end: '2027-01-12T10:30:00.000Z' },
        },
      ],
    });
  });

  it('BR-SCH-05 reports no_service_bay_free when every bay is busy, and both problems when both are', () => {
    expect(assignResources({ ...base, busy: busy([], ['b-1', 'b-2']) })).toMatchObject({
      ok: false,
      problems: [{ code: 'sch.no_service_bay_free' }],
    });
    expect(assignResources({ ...base, busy: busy(['t-1', 't-2', 't-3'], ['b-1', 'b-2']) })).toMatchObject({
      ok: false,
      problems: [{ code: 'sch.no_technician_free' }, { code: 'sch.no_service_bay_free' }],
    });
  });

  it('BR-SCH-06 never assigns one resource without the other', () => {
    const result = assignResources({ ...base, busy: busy([], ['b-1', 'b-2']) });
    expect(result.ok).toBe(false);
    expect('assignment' in result).toBe(false);
  });

  it('uses requested resources that are free', () => {
    expect(assignResources({ ...base, requested: { technicianId: 't-3', serviceBayId: 'b-2' } })).toMatchObject({
      ok: true,
      assignment: { technicianId: 't-3', serviceBayId: 'b-2' },
    });
  });

  it('BR-SCH-09 a requested technician who is busy gives resource_unavailable with a same-start suggestion', () => {
    const result = assignResources({
      ...base,
      busy: busy(['t-3']),
      requested: { technicianId: 't-3', serviceBayId: 'b-2' },
    });
    expect(result).toEqual({
      ok: false,
      problems: [
        {
          code: 'sch.resource_unavailable',
          params: {
            technicianId: 't-3',
            suggestion: {
              technicianId: 't-1',
              serviceBayId: 'b-2', // the requested bay is still free, so it stays
              start: '2027-01-12T09:00:00.000Z',
              end: '2027-01-12T10:30:00.000Z',
            },
          },
        },
      ],
    });
  });

  it('BR-SCH-09 a requested bay that is busy is replaced by the first free bay in the suggestion', () => {
    const result = assignResources({ ...base, busy: busy([], ['b-1']), requested: { serviceBayId: 'b-1' } });
    expect(result).toMatchObject({
      ok: false,
      problems: [
        {
          code: 'sch.resource_unavailable',
          params: { serviceBayId: 'b-1', suggestion: { technicianId: 't-1', serviceBayId: 'b-2' } },
        },
      ],
    });
  });

  it('BR-SCH-09 gives no suggestion when nothing else is free at that start', () => {
    const result = assignResources({ ...base, busy: busy(['t-1', 't-2', 't-3']), requested: { technicianId: 't-1' } });
    expect(result).toEqual({
      ok: false,
      problems: [{ code: 'sch.resource_unavailable', params: { technicianId: 't-1' } }],
    });
  });
});
