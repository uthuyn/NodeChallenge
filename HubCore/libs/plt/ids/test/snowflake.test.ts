import { FixedClock } from '@plt/time';
import { describe, expect, it } from 'vitest';
import { decodeSnowflake, encodeSnowflake, SNOWFLAKE_EPOCH, SnowflakeGenerator } from '../src/index.js';

const at = new Date('2026-12-19T10:00:00.123Z');

describe('Snowflake', () => {
  it('packs time, worker id and sequence into 64 bits and unpacks them again', () => {
    const id = encodeSnowflake({ at, workerId: 7, sequence: 42 });
    expect(decodeSnowflake(id)).toEqual({ at, workerId: 7, sequence: 42 });
    expect(decodeSnowflake(id.toString())).toEqual({ at, workerId: 7, sequence: 42 });
    expect(id).toBe((BigInt(at.getTime() - SNOWFLAKE_EPOCH) << 22n) | (7n << 12n) | 42n);
    expect(id < 1n << 63n).toBe(true); // fits a signed bigint column
  });

  it('counts up within one millisecond and starts again at 0 in the next', () => {
    const clock = new FixedClock(at);
    const ids = new SnowflakeGenerator(clock, 3);
    const [a, b, c] = [ids.next(), ids.next(), ids.next()];
    expect([a, b, c].map((x) => decodeSnowflake(x).sequence)).toEqual([0, 1, 2]);
    clock.advance(1);
    expect(decodeSnowflake(ids.next())).toMatchObject({ sequence: 0, workerId: 3 });
  });

  it('stays unique and increasing when 4,096 ids are used up in one millisecond, without waiting', () => {
    const ids = new SnowflakeGenerator(new FixedClock(at), 1);
    const all = Array.from({ length: 10_000 }, () => ids.next());
    expect(new Set(all).size).toBe(all.length);
    expect(all.every((x, i) => i === 0 || x > all[i - 1]!)).toBe(true);
    expect(decodeSnowflake(all[4096]!)).toMatchObject({ sequence: 0, at: new Date(at.getTime() + 1) });
  });

  it('never goes backwards when the clock steps back', () => {
    const clock = new FixedClock(at);
    const ids = new SnowflakeGenerator(clock, 1);
    const before = ids.next();
    clock.advance(-5_000);
    const after = ids.next();
    expect(after > before).toBe(true);
    expect(decodeSnowflake(after).at).toEqual(at);
  });

  it('keeps worker 1023 for the database and refuses ids outside the layout', () => {
    expect(() => new SnowflakeGenerator(new FixedClock(at), 1023)).toThrow(/reserved/);
    expect(() => new SnowflakeGenerator(new FixedClock(at), 1024)).toThrow(/worker/);
    expect(() => encodeSnowflake({ at: new Date('2025-12-31T23:59:59Z'), workerId: 0, sequence: 0 })).toThrow(/time/);
    expect(() => encodeSnowflake({ at, workerId: 0, sequence: 4096 })).toThrow(/sequence/);
  });
});
