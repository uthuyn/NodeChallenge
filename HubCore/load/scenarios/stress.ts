/** S3 stress, one step: RATE offered req/s (the fixed mix of lib/rates.ts) for STEP (2 min); rising RATE finds the knee. */
import { browse, book } from '../journeys.ts';
import { loadData } from '../lib/data.ts';
import { constantLoad } from '../lib/rates.ts';
import { endpointThresholds, summarize, TREND_STATS } from '../lib/summary.ts';

const rate = Number(__ENV.RATE ?? 100);
export const options = {
  scenarios: constantLoad(rate, __ENV.STEP ?? '2m'),
  // Report only: the step's numbers decide where the knee is.
  thresholds: { http_req_failed: ['rate<1'], ...endpointThresholds() },
  summaryTrendStats: TREND_STATS,
  setupTimeout: '120s',
};
export const setup = () => loadData();
export { browse, book };
export const handleSummary = summarize(`S3 stress offered ${rate} req/s${__ENV.LABEL ? ` (${__ENV.LABEL})` : ''}`);
