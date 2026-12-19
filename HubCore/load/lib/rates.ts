/**
 * Arrival-rate scenarios, sized in **offered requests per second** (all HTTP calls, not only previews).
 *
 * The traffic mix is fixed (expansion plan A3): one `book` journey per 20 `browse` journeys. `browse` is 1 request
 * (a preview); `book` averages 6.1 (dealerships, service types, vehicles, preview, then for the 97 % that are valid a
 * confirm and the list, 5 % a replay, 10 % a cancel). So 20 browse + 1 book = 26.1 requests for 20 previews:
 * offered requests/s = 1.3 × previews/s (measured: 50 previews/s gave 65.7 requests/s served).
 */
import type { Scenario } from 'k6/options';

export const REQUESTS_PER_PREVIEW = 1.3;

/** Phase peaks of the expansion plan (50, 500, 2,000 previews/s) in offered requests/s. */
export const PHASES = { pilot: 6.5, phase1: 65, phase2: 650, phase3: 2600 } as const;
export type Phase = keyof typeof PHASES;

export function phaseRate(): { phase: Phase; requests: number } {
  const phase = (__ENV.PHASE ?? 'phase1') as Phase;
  if (!(phase in PHASES)) throw new Error(`PHASE must be one of ${Object.keys(PHASES).join(', ')}`);
  return { phase, requests: PHASES[phase] };
}

// The VU caps keep k6 itself alive past the knee: every VU holds its own copy of the setup data, and at 800 VUs k6
// ran out of its 1 GiB (exit 137). Past the knee more VUs only queue at the API; k6 counts what it cannot start as
// dropped iterations, which is the overload signal.
const vus = (rate: number, perVu: number, cap: number) => ({
  preAllocatedVUs: Math.min(cap, Math.max(2, Math.ceil(rate / perVu))),
  maxVUs: Math.min(cap, Math.max(20, Math.ceil(rate / 2))),
});

/** Constant arrival rate for `requests` offered requests/s: previews for `browse`, a twentieth of that for `book`. */
export function constantLoad(
  requests: number,
  duration: string,
  extra: Partial<Scenario> = {},
): Record<string, Scenario> {
  const previews = requests / REQUESTS_PER_PREVIEW;
  return {
    browse: {
      executor: 'constant-arrival-rate',
      exec: 'browse',
      rate: Math.round(previews * 10),
      timeUnit: '10s',
      duration,
      ...vus(previews, 10, 400),
      ...extra,
    } as Scenario,
    book: {
      executor: 'constant-arrival-rate',
      exec: 'book',
      rate: Math.round(previews * 10),
      timeUnit: '200s',
      duration,
      ...vus(previews / 20, 2, 150),
      ...extra,
    } as Scenario,
  };
}
