/** S5 spike: phase-1 load, 10× for one minute, back; the last minute must meet the targets again. */
import type { Scenario } from 'k6/options';
import { browse, book } from '../journeys.ts';
import { loadData } from '../lib/data.ts';
import { constantLoad, PHASES } from '../lib/rates.ts';
import { endpointThresholds, summarize, TREND_STATS } from '../lib/summary.ts';

const base = PHASES.phase1;
const window = (phase: string, requests: number, start: string, duration: string): Record<string, Scenario> =>
  Object.fromEntries(
    Object.entries(constantLoad(requests, duration, { startTime: start, tags: { phase } })).map(([k, v]) => [
      `${k}_${phase}`,
      v,
    ]),
  );

export const options = {
  scenarios: {
    ...window('before', base, '0s', '2m'),
    ...window('spike', base * 10, '2m', '1m'),
    ...window('settle', base, '3m', '1m'),
    ...window('recovered', base, '4m', '1m'),
  },
  thresholds: {
    'http_req_failed{phase:recovered}': ['rate<0.001'],
    ...endpointThresholds({
      'name:preview,phase:recovered': ['p(95)<150'],
      'name:confirm,phase:recovered': ['p(95)<300'],
      'name:preview,phase:before': ['max>=0'],
      'name:preview,phase:spike': ['max>=0'],
      'name:preview,phase:settle': ['max>=0'],
    }),
  },
  summaryTrendStats: TREND_STATS,
  setupTimeout: '120s',
};
export const setup = () => loadData();
export { browse, book };
export const handleSummary = summarize(`S5 spike offered ${base} → ${base * 10} → ${base} req/s`);
