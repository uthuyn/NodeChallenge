import { describe, expect, it } from 'vitest';
import { FixedClock, SystemClock } from '../src/index.js';

describe('clocks', () => {
  it('the fixed clock stands still until set or advanced, and hands out copies', () => {
    const clock = new FixedClock(new Date('2027-01-04T06:00:00Z'));
    const first = clock.now();
    first.setUTCFullYear(2000);
    expect(clock.now().toISOString()).toBe('2027-01-04T06:00:00.000Z');
    clock.advance(15 * 60_000);
    expect(clock.now().toISOString()).toBe('2027-01-04T06:15:00.000Z');
    clock.set('2027-02-01T00:00:00Z');
    expect(clock.now().toISOString()).toBe('2027-02-01T00:00:00.000Z');
  });

  it('the system clock follows real time', () => {
    const before = Date.now();
    const now = new SystemClock().now().getTime();
    expect(now).toBeGreaterThanOrEqual(before);
    expect(now).toBeLessThanOrEqual(Date.now());
  });
});
