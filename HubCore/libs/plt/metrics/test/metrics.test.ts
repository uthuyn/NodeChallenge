import { describe, expect, it } from 'vitest';
import { Metrics } from '../src/index.js';

describe('Metrics', () => {
  it('reuses a metric by name and counts per label set', async () => {
    const m = new Metrics();
    m.counter('tst_things_total', 'things', ['kind']).inc({ kind: 'a' });
    m.counter('tst_things_total', 'things', ['kind']).inc({ kind: 'a' }, 2);
    m.counter('tst_things_total', 'things', ['kind']).inc({ kind: 'b' });
    expect(await m.value('tst_things_total', { kind: 'a' })).toBe(3);
    expect(await m.value('tst_things_total', { kind: 'b' })).toBe(1);
  });

  it('reads gauges when scraped and renders the Prometheus text format with process metrics', async () => {
    const m = new Metrics();
    let pending = 4;
    m.gauge('tst_pending', 'pending rows', () => pending);
    expect((await m.scrape()).body).toContain('tst_pending 4');
    pending = 7;
    const { body, contentType } = await m.scrape();
    expect(body).toContain('tst_pending 7');
    expect(body).toContain('process_cpu_user_seconds_total');
    expect(contentType).toContain('text/plain');
  });

  it('keeps registries apart per instance (one per app)', async () => {
    const a = new Metrics();
    const b = new Metrics();
    a.counter('tst_apart_total', 'x').inc();
    expect(await b.value('tst_apart_total')).toBe(0);
  });
});
