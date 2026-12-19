import { describe, expect, it } from 'vitest';
import { DEALERSHIPS } from '@/lib/api/mock/scenario';
import { formatTime, isBookableDay, slotsFor, toUtc, weekdayOf, zoneLabel } from './booking-time';

const hours = DEALERSHIPS[0]!.openingHours; // Mon–Fri 08–18, Sat 09–13, Sun closed
const MON_10Z = new Date('2026-12-21T10:00:00Z');

describe('booking time (dealership time zone at the edge)', () => {
  it('turns a local wall-clock time into UTC, including across daylight saving', () => {
    expect(toUtc('2026-12-22', '09:00', 'Europe/Berlin')).toBe('2026-12-22T08:00:00.000Z'); // CET, UTC+1
    expect(toUtc('2026-07-14', '09:00', 'Europe/Berlin')).toBe('2026-07-14T07:00:00.000Z'); // CEST, UTC+2
    expect(toUtc('2026-12-22', '09:00', 'America/New_York')).toBe('2026-12-22T14:00:00.000Z');
    expect(formatTime('2026-12-22T08:00:00.000Z', 'Europe/Berlin')).toBe('09:00');
  });

  it('reads the weekday from the calendar date, not from the browser zone', () => {
    expect(weekdayOf('2026-12-21')).toBe('mon');
    expect(weekdayOf('2026-12-27')).toBe('sun');
  });

  it('BR-SCH-02 offers only starts where the whole appointment fits in the opening hours', () => {
    // Saturday 09:00–13:00, full service 3 h: the last start is 10:00.
    const slots = slotsFor('2026-12-26', hours, 'Europe/Berlin', 180, MON_10Z).map((s) => s.label);
    expect(slots).toEqual(['09:00', '09:15', '09:30', '09:45', '10:00']);
  });

  it('BR-SCH-13 puts starts on the 15-minute grid and only in the future', () => {
    // Monday in Berlin; now is 11:00 local, so the first start is 11:15.
    const slots = slotsFor('2026-12-21', hours, 'Europe/Berlin', 45, MON_10Z);
    expect(slots[0]).toEqual({ label: '11:15', start: '2026-12-21T10:15:00.000Z' });
    expect(slots.at(-1)?.label).toBe('17:15');
    expect(slots.every((s) => Number(s.label.slice(3)) % 15 === 0)).toBe(true);
  });

  it('offers nothing on a closed day, and no day outside the bookable window', () => {
    expect(slotsFor('2026-12-27', hours, 'Europe/Berlin', 45, MON_10Z)).toEqual([]);
    expect(isBookableDay('2026-12-27', hours, 'Europe/Berlin', MON_10Z)).toBe(false); // Sunday
    expect(isBookableDay('2026-12-20', hours, 'Europe/Berlin', MON_10Z)).toBe(false); // yesterday
    expect(isBookableDay('2026-12-22', hours, 'Europe/Berlin', MON_10Z)).toBe(true);
    expect(isBookableDay('2027-03-23', hours, 'Europe/Berlin', MON_10Z)).toBe(false); // > 90 days ahead
  });

  it('labels the zone the times are shown in', () => {
    expect(zoneLabel('2026-12-22T08:00:00.000Z', 'Europe/Berlin')).toMatch(/CET|GMT\+1/);
  });
});
