/** One compact summary per run: per-endpoint latency, rates and counters, plus a JSON line for the results file. */
const NAMES = ['preview', 'confirm', 'replay', 'cancel', 'list', 'dealerships', 'service-types', 'vehicles'];

interface Metric {
  values: Record<string, number>;
  thresholds?: Record<string, { ok: boolean }>;
}
interface Summary {
  metrics: Record<string, Metric>;
  state: { testRunDurationMs: number };
}

const ms = (v: number | undefined) => (v === undefined ? '-' : v.toFixed(1));

export function summarize(run: string) {
  return (s: Summary) => {
    const m = s.metrics;
    const rows = Object.keys(m)
      .filter((k) => k.startsWith('http_req_duration{') && m[k]!.values['count'])
      .sort()
      .map((k) => {
        const v = m[k]!.values;
        const name = k
          .slice('http_req_duration{'.length, -1)
          .replace(/name:/, '')
          .replace(/,phase:/, ' @')
          .replace('expected_response:true', 'all (expected)');
        return { name, count: v['count'], p50: v['med'], p95: v['p(95)'], p99: v['p(99)'], max: v['max'] };
      });
    const count = (k: string) => m[k]?.values['count'] ?? 0;
    const failed = m['http_req_failed']?.values['rate'] ?? 0;
    const thresholds = Object.entries(m).flatMap(([k, v]) =>
      Object.entries(v.thresholds ?? {}).map(([t, r]) => ({ metric: k, threshold: t, ok: r.ok })),
    );
    const result = {
      run,
      durationS: Math.round(s.state.testRunDurationMs / 1000),
      requests: count('http_reqs'),
      rps: Number((m['http_reqs']?.values['rate'] ?? 0).toFixed(1)),
      failedRate: failed,
      dropped: count('dropped_iterations'),
      confirmed: count('booking_confirmed'),
      conflicts: count('booking_conflict'),
      replays: count('idempotent_replay'),
      cancelled: count('booking_cancelled'),
      invalidPreviews: count('preview_invalid'),
      checksRate: m['checks']?.values['rate'] ?? 0,
      endpoints: rows,
      thresholds,
    };
    const table = [
      `\n== ${run}: ${result.requests} requests in ${result.durationS}s (${result.rps}/s), failed ${(failed * 100).toFixed(3)} %, dropped iterations ${result.dropped}`,
      `   confirmed ${result.confirmed}, conflicts ${result.conflicts}, replays ${result.replays}, cancelled ${result.cancelled}, invalid previews ${result.invalidPreviews}, checks ${(result.checksRate * 100).toFixed(2)} %`,
      '   endpoint               count     p50 ms   p95 ms   p99 ms   max ms',
      ...rows.map(
        (r) =>
          `   ${r.name.padEnd(21)} ${String(r.count).padStart(7)} ${ms(r.p50).padStart(10)} ${ms(r.p95).padStart(8)} ${ms(r.p99).padStart(8)} ${ms(r.max).padStart(8)}`,
      ),
      ...thresholds
        .filter((t) => t.threshold !== 'max>=0')
        .map((t) => `   ${t.ok ? 'PASS' : 'FAIL'} ${t.metric} ${t.threshold}`),
      `RESULT ${JSON.stringify(result)}`,
      '',
    ];
    return { stdout: table.join('\n') };
  };
}

/** Sub-metrics per endpoint exist only when a threshold names them: report-only ones use a bound that cannot fail. */
export function endpointThresholds(targets: Record<string, string[]> = {}): Record<string, string[]> {
  const base = Object.fromEntries(NAMES.map((n) => [`http_req_duration{name:${n}}`, targets[n] ?? ['max>=0']]));
  const extra = Object.fromEntries(
    Object.entries(targets)
      .filter(([k]) => !NAMES.includes(k))
      .map(([k, v]) => [`http_req_duration{${k}}`, v]),
  );
  return { ...base, ...extra };
}

export const TREND_STATS = ['avg', 'min', 'med', 'max', 'p(95)', 'p(99)', 'count'];
