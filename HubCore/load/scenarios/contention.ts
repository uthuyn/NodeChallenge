/**
 * S4 contention: 200 users confirm 5 overlapping full-service starts at one load dealership for 5 minutes, letting the
 * server pick technician and bay; every winner cancels again, so the slots keep changing hands. Pass: no failure
 * (only 201 and 409), then check-overlaps.sql finds no overlap.
 */
import { contend } from '../journeys.ts';
import { cancel, getJson } from '../lib/api.ts';
import { type Data, loadData } from '../lib/data.ts';
import { startAt } from '../lib/time.ts';
import { endpointThresholds, summarize, TREND_STATS } from '../lib/summary.ts';

export const options = {
  scenarios: { contend: { executor: 'constant-vus', exec: 'run', vus: 200, duration: __ENV.DURATION ?? '5m' } },
  thresholds: { http_req_failed: ['rate==0'], checks: ['rate==1'], ...endpointThresholds() },
  summaryTrendStats: TREND_STATS,
  setupTimeout: '120s',
};

interface Setup {
  data: Data;
  starts: string[];
  dealershipId: string;
  serviceTypeId: string;
}

export function setup(): Setup {
  const data = loadData();
  const dealership = data.dealerships.find((d) => d.code === (__ENV.DEALERSHIP ?? 'LOAD-0001'));
  const serviceType = data.serviceTypes.find((s) => s.code === 'full_service');
  if (!dealership || !serviceType) throw new Error('contention: run the load seed (LOAD-0001, full_service)');
  for (let day = 7; day < 14; day++) {
    // 10:00, 10:15 … 11:00 local on the first open weekday a week ahead: every start overlaps the others.
    const starts = [600, 615, 630, 645, 660].map((min) =>
      startAt(dealership.timeZone, dealership.openingHours, day, min, serviceType.durationMinutes),
    );
    if (starts.every((s) => s !== null)) {
      const freed = clearWindow(dealership.id, starts as string[], serviceType.durationMinutes);
      console.log(
        `contention: ${dealership.code} ${serviceType.code} at ${starts.join(', ')}; freed ${freed} left over`,
      );
      return { data, starts: starts as string[], dealershipId: dealership.id, serviceTypeId: serviceType.id };
    }
  }
  throw new Error('contention: no open weekday found');
}

/** Cancels confirmed bookings left in the window by an earlier run, so every run starts with free slots. */
function clearWindow(dealershipId: string, starts: string[], durationMinutes: number): number {
  const from = starts[0]!;
  const to = new Date(Date.parse(starts[starts.length - 1]!) + durationMinutes * 60_000).toISOString();
  const list = getJson<{ items: Array<{ id: string }> }>(
    `/v1/sch/appointments?dealershipId=${dealershipId}&status=confirmed&from=${from}&to=${to}&limit=100`,
    'setup',
  );
  for (const a of list.items) cancel(a.id);
  return list.items.length;
}

export function run(s: Setup): void {
  contend(s.data, s.starts, s.dealershipId, s.serviceTypeId);
}
export const handleSummary = summarize('S4 contention 200 users on 5 overlapping starts');
