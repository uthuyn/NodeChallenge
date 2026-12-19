/** S6 soak: phase-1 load for 30 minutes (DURATION to change); memory and outbox lag are sampled outside k6. */
import { browse, book } from '../journeys.ts';
import { loadData } from '../lib/data.ts';
import { constantLoad, PHASES } from '../lib/rates.ts';
import { endpointThresholds, summarize, TREND_STATS } from '../lib/summary.ts';

export const options = {
  scenarios: constantLoad(PHASES.phase1, __ENV.DURATION ?? '30m'),
  thresholds: {
    http_req_failed: ['rate<0.001'],
    ...endpointThresholds({ preview: ['p(95)<150'], confirm: ['p(95)<300'] }),
  },
  summaryTrendStats: TREND_STATS,
  setupTimeout: '120s',
};
export const setup = () => loadData();
export { browse, book };
export const handleSummary = summarize(`S6 soak offered ${PHASES.phase1} req/s`);
