/**
 * Local opening hours → UTC start times, without Intl (k6 has none). Only the time zones of the seed are known; a new
 * one fails loudly instead of producing starts outside the opening hours.
 */
export type Hours = { open: string; close: string } | null;
export type OpeningHours = Record<'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun', Hours>;

const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;
const GRID = 15;

/** Day of month of the n-th (1-based) or last (n = -1) Sunday of a month (UTC calendar). */
function sunday(year: number, month: number, n: number): number {
  if (n > 0) {
    const first = new Date(Date.UTC(year, month, 1)).getUTCDay();
    return 1 + ((7 - first) % 7) + (n - 1) * 7;
  }
  const last = new Date(Date.UTC(year, month + 1, 0));
  return last.getUTCDate() - last.getUTCDay();
}

/** Offset of the zone from UTC in minutes at the given instant (EU and US daylight-saving rules). */
export function offsetMinutes(zone: string, at: Date): number {
  const y = at.getUTCFullYear();
  const t = at.getTime();
  const eu = () => (t >= Date.UTC(y, 2, sunday(y, 2, -1), 1) && t < Date.UTC(y, 9, sunday(y, 9, -1), 1) ? 60 : 0);
  switch (zone) {
    case 'Europe/London':
      return eu();
    case 'Europe/Berlin':
      return 60 + eu();
    case 'America/New_York': // 02:00 local: 07:00 UTC in March (EST), 06:00 UTC in November (EDT)
      return t >= Date.UTC(y, 2, sunday(y, 2, 2), 7) && t < Date.UTC(y, 10, sunday(y, 10, 1), 6) ? -240 : -300;
    default:
      throw new Error(`load test: unknown time zone ${zone}`);
  }
}

const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/**
 * UTC start (ISO) `daysAhead` local days from now at `minuteOfDay`, or null when the dealership is closed that day or
 * the service does not fit. The local date is taken as a calendar date; the offset is read at that local time.
 */
export function startAt(
  zone: string,
  hours: OpeningHours,
  daysAhead: number,
  minuteOfDay: number,
  durationMinutes: number,
): string | null {
  const now = new Date();
  const local = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + daysAhead));
  const day = hours[DAYS[local.getUTCDay()]!];
  if (!day || minuteOfDay < minutes(day.open) || minuteOfDay + durationMinutes > minutes(day.close)) return null;
  // Wall-clock time as if it were UTC; then two steps: guess the offset, re-read it at the guessed instant (the opening
  // hours never fall into the 01:00–03:00 daylight-saving switch, so two steps are exact).
  const wall = local.getTime() + minuteOfDay * 60_000;
  const guess = wall - offsetMinutes(zone, new Date(wall)) * 60_000;
  return new Date(wall - offsetMinutes(zone, new Date(guess)) * 60_000).toISOString();
}

/** A random start on the 15-minute grid, 1–89 days ahead, inside the opening hours (retries closed days). */
export function randomStart(zone: string, hours: OpeningHours, durationMinutes: number): string {
  for (let attempt = 0; attempt < 50; attempt++) {
    const daysAhead = 1 + Math.floor(Math.random() * 89);
    const minuteOfDay = 7 * 60 + GRID * Math.floor(Math.random() * ((12 * 60) / GRID));
    const start = startAt(zone, hours, daysAhead, minuteOfDay, durationMinutes);
    if (start) return start;
  }
  throw new Error('load test: no open slot found in 50 tries; check the opening hours');
}
