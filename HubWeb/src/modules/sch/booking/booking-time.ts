import { TZDate } from '@date-fns/tz';
import { addDays, format } from 'date-fns';
import type { DealershipOpeningHours } from '@/lib/api/generated/model';

/**
 * Time at the edge: the user picks a calendar day and a clock time **in the dealership's time zone**; the API gets
 * UTC instants. Mirrors the server rules (BR-SCH-02 opening hours, BR-SCH-13 grid, future, max days ahead) so the
 * UI only offers times the server would accept; the server still decides.
 */
export const SLOT_GRID_MINUTES = 15;
export const MAX_DAYS_AHEAD = 90;

const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;

/** A calendar date `yyyy-MM-dd`, without a time zone. */
export type LocalDate = string;

export interface Slot {
  /** `HH:mm` in the dealership's zone. */
  label: string;
  /** The UTC instant sent to the API. */
  start: string;
}

const minutesOf = (hhmm: string): number => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const hhmm = (minutes: number): string =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

const parts = (date: LocalDate): [number, number, number] => {
  const [y, m, d] = date.split('-').map(Number);
  return [y!, m!, d!];
};

/** The weekday of a calendar date (no time zone involved: it is a date, not an instant). */
export function weekdayOf(date: LocalDate): (typeof WEEKDAYS)[number] {
  const [y, m, d] = parts(date);
  return WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]!;
}

/** The UTC instant of a local wall-clock time in `timeZone`. */
export function toUtc(date: LocalDate, time: string, timeZone: string): string {
  const [y, m, d] = parts(date);
  const local = new TZDate(y, m - 1, d, Number(time.slice(0, 2)), Number(time.slice(3, 5)), timeZone);
  // TZDate's own toISOString keeps the zone offset (`09:00+01:00`); the API and every comparison use UTC `Z`.
  return new Date(local.getTime()).toISOString();
}

/** Today's date at the dealership. */
export function todayIn(timeZone: string, now: Date): LocalDate {
  return format(new TZDate(now, timeZone), 'yyyy-MM-dd');
}

/** The last bookable date (BR-SCH-13): start at most MAX_DAYS_AHEAD days from now. */
export function lastBookableDate(timeZone: string, now: Date): LocalDate {
  return format(new TZDate(addDays(now, MAX_DAYS_AHEAD), timeZone), 'yyyy-MM-dd');
}

/**
 * Start times on the grid where the whole appointment fits inside that day's opening hours and the start is in the
 * future. Empty on a closed day.
 */
export function slotsFor(
  date: LocalDate,
  openingHours: DealershipOpeningHours,
  timeZone: string,
  durationMinutes: number,
  now: Date,
): Slot[] {
  const hours = openingHours[weekdayOf(date)];
  if (!hours) return [];
  const latest = minutesOf(hours.close) - durationMinutes;
  const limit = addDays(now, MAX_DAYS_AHEAD).getTime();
  const slots: Slot[] = [];
  for (let m = minutesOf(hours.open); m <= latest; m += SLOT_GRID_MINUTES) {
    const label = hhmm(m);
    const start = toUtc(date, label, timeZone);
    const at = Date.parse(start);
    if (at > now.getTime() && at <= limit) slots.push({ label, start });
  }
  return slots;
}

/** Whether a calendar day can be picked at all: open that weekday and inside the bookable window. */
export function isBookableDay(date: LocalDate, openingHours: DealershipOpeningHours, timeZone: string, now: Date) {
  return (
    openingHours[weekdayOf(date)] !== null && date >= todayIn(timeZone, now) && date <= lastBookableDate(timeZone, now)
  );
}

/** `Tue 22 Dec 2026` and `09:00` for an instant, in the dealership's zone. */
export function formatDay(instant: string, timeZone: string): string {
  return format(new TZDate(instant, timeZone), 'EEE d MMM yyyy');
}
export function formatTime(instant: string, timeZone: string): string {
  return format(new TZDate(instant, timeZone), 'HH:mm');
}

/** The short zone name shown next to times, e.g. `CET` or `GMT+1`. */
export function zoneLabel(instant: string, timeZone: string): string {
  return (
    new Intl.DateTimeFormat('en-GB', { timeZone, timeZoneName: 'short' })
      .formatToParts(new Date(instant))
      .find((p) => p.type === 'timeZoneName')?.value ?? timeZone
  );
}

/** A day picked in the calendar (a local `Date` at midnight of the browser) as a calendar date. */
export const toLocalDate = (day: Date): LocalDate => format(day, 'yyyy-MM-dd');
/** A calendar date as the browser-local `Date` the calendar component works with. */
export const fromLocalDate = (date: LocalDate): Date => {
  const [y, m, d] = parts(date);
  return new Date(y, m - 1, d);
};
