import { describe, expect, it } from 'vitest';
import { isIanaTimeZone, openingHoursSchema } from '../src/domain/dealership.js';

const closedWeek = { mon: null, tue: null, wed: null, thu: null, fri: null, sat: null, sun: null };

describe('dealership opening hours', () => {
  it('BR-DLR-01 accepts HH:mm ranges with open before close, and closed days', () => {
    const hours = { ...closedWeek, mon: { open: '08:00', close: '18:00' }, sat: { open: '09:00', close: '13:00' } };
    expect(openingHoursSchema.parse(hours)).toEqual(hours);
  });

  it('BR-DLR-01 rejects close before or equal to open', () => {
    expect(openingHoursSchema.safeParse({ ...closedWeek, mon: { open: '18:00', close: '08:00' } }).success).toBe(false);
    expect(openingHoursSchema.safeParse({ ...closedWeek, mon: { open: '09:00', close: '09:00' } }).success).toBe(false);
  });

  it('BR-DLR-01 rejects other time formats, missing weekdays and extra keys', () => {
    expect(openingHoursSchema.safeParse({ ...closedWeek, mon: { open: '8:00', close: '18:00' } }).success).toBe(false);
    expect(openingHoursSchema.safeParse({ ...closedWeek, mon: { open: '08:00', close: '24:00' } }).success).toBe(false);
    const { sun: _sun, ...missingSunday } = closedWeek;
    expect(openingHoursSchema.safeParse(missingSunday).success).toBe(false);
    expect(openingHoursSchema.safeParse({ ...closedWeek, holiday: null }).success).toBe(false);
  });

  it('accepts IANA time zones only', () => {
    expect(isIanaTimeZone('Europe/London')).toBe(true);
    expect(isIanaTimeZone('America/New_York')).toBe(true);
    expect(isIanaTimeZone('Mars/Olympus')).toBe(false);
    expect(isIanaTimeZone('CET')).toBe(false);
  });
});
