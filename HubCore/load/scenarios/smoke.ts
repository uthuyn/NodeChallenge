/** S1 smoke: one user, a few journeys; every check must pass (script and data are right). */
import { browse, book } from '../journeys.ts';
import { loadData } from '../lib/data.ts';
import { endpointThresholds, summarize, TREND_STATS } from '../lib/summary.ts';

export const options = {
  scenarios: {
    book: { executor: 'per-vu-iterations', exec: 'book', vus: 1, iterations: 10 },
    browse: { executor: 'per-vu-iterations', exec: 'browse', vus: 1, iterations: 20 },
  },
  thresholds: {
    checks: ['rate==1'],
    http_req_failed: ['rate==0'],
    booking_confirmed: ['count>0'],
    ...endpointThresholds(),
  },
  summaryTrendStats: TREND_STATS,
};
export const setup = () => loadData();
export { browse, book };
export const handleSummary = summarize('S1 smoke');
