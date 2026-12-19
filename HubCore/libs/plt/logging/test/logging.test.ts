import { Writable } from 'node:stream';
import { pino } from 'pino';
import { describe, expect, it } from 'vitest';
import { loggerOptions, REDACTED_PATHS } from '../src/index.js';

const capture = () => {
  const lines: Array<Record<string, unknown>> = [];
  const stream = new Writable({
    write(chunk: Buffer, _enc, done) {
      for (const line of chunk.toString('utf8').split('\n').filter(Boolean)) lines.push(JSON.parse(line));
      done();
    },
  });
  return { lines, stream };
};

describe('logging', () => {
  it('writes JSON lines with service, level and ISO time; pretty output only in development', () => {
    const { lines, stream } = capture();
    const options = loggerOptions({ logLevel: 'info', role: 'worker', env: 'production' });
    expect(options.transport).toBeUndefined();
    pino(options, stream).info({ appointmentId: 'a-1' }, 'booked');
    expect(lines[0]).toMatchObject({ level: 30, service: 'scheduler-worker', appointmentId: 'a-1', msg: 'booked' });
    expect(String(lines[0]!.time)).toMatch(/^\d{4}-\d\d-\d\dT/);
    expect(loggerOptions({ logLevel: 'info', role: 'api', env: 'development' }).transport).toBeDefined();
  });

  it('redacts personal data and secrets wherever they appear (up to two levels deep)', () => {
    const { lines, stream } = capture();
    const log = pino({ ...loggerOptions({ logLevel: 'info', role: 'api', env: 'test' }) }, stream);
    log.info({
      email: 'top@example.test',
      customer: { email: 'a@example.test', phone: '+49 30 000000', name: 'kept: not personal by itself' },
      vehicle: { details: { vin: 'WVWZZZ1JZXW000001' } },
      req: { headers: { authorization: 'Bearer secret', 'idempotency-key': 'k-1' } },
    });
    const text = JSON.stringify(lines[0]);
    for (const secret of [
      'top@example.test',
      'a@example.test',
      '+49 30 000000',
      'WVWZZZ1JZXW000001',
      'Bearer secret',
    ]) {
      expect(text).not.toContain(secret);
    }
    expect(text).toContain('[redacted]');
    expect(REDACTED_PATHS).toContain('*.*.vin');
  });
});
