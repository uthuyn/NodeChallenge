/** S2 load per phase: PHASE=pilot|phase1|phase2|phase3 (expansion plan peaks, in offered req/s), 10 minutes (DURATION). */
import { browse, book } from '../journeys.ts';
import { loadData } from '../lib/data.ts';
import { constantLoad, phaseRate } from '../lib/rates.ts';
import { endpointThresholds, summarize, TREND_STATS } from '../lib/summary.ts';

const { phase, requests } = phaseRate();
export const options = {
  scenarios: constantLoad(requests, __ENV.DURATION ?? '10m'),
  thresholds: {
    http_req_failed: ['rate<0.001'],
    ...endpointThresholds({ preview: ['p(95)<150'], confirm: ['p(95)<300'] }),
  },
  summaryTrendStats: TREND_STATS,
  setupTimeout: '120s',
};
export const setup = () => loadData();
export { browse, book };
export const handleSummary = summarize(
  `S2 load ${phase} (offered ${requests} req/s${__ENV.LABEL ? `, ${__ENV.LABEL}` : ''})`,
);
