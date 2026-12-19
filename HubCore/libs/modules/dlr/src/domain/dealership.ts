import { z } from 'zod';

export const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export type Weekday = (typeof WEEKDAYS)[number];

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

/** BR-DLR-01: `HH:mm`, open before close, one range per weekday; `null` = closed. */
const dayHours = z
  .strictObject({ open: z.string().regex(HHMM, 'use HH:mm'), close: z.string().regex(HHMM, 'use HH:mm') })
  .refine((h) => h.open < h.close, { message: 'open must be before close', path: ['close'] });

export const openingHoursSchema = z.strictObject({
  mon: dayHours.nullable(),
  tue: dayHours.nullable(),
  wed: dayHours.nullable(),
  thu: dayHours.nullable(),
  fri: dayHours.nullable(),
  sat: dayHours.nullable(),
  sun: dayHours.nullable(),
});

/** Weekly opening hours in the dealership's local time. */
export type OpeningHours = z.infer<typeof openingHoursSchema>;

export function isIanaTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return value.includes('/') || value === 'UTC';
  } catch {
    return false;
  }
}

export const timeZoneSchema = z.string().refine(isIanaTimeZone, 'unknown IANA time zone');

export interface Dealership {
  id: string;
  code: string;
  name: string;
  timeZone: string;
  openingHours: OpeningHours;
  isActive: boolean;
}
