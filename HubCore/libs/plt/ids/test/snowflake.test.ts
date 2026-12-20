import { FixedClock } from '@plt/time';
import { describe, expect, it } from 'vitest';
import {
  DATABASE_WORKER_ID,
  decodeSnowflake,
  encodeSnowflake,
  formatReference,
  parseReference,
  SNOWFLAKE_EPOCH,
  SnowflakeGenerator,
} from '../src/index.js';

const at = new Date('2026-12-19T10:00:00.123Z');
/** A fixed "random" start, so tests know the first sequence of each millisecond. */
const startAt = (n: number) => () => n / 4096;

describe('Snowflake', () => {
  it('packs time, worker id and sequence into 64 bits and unpacks them again', () => {
    const id = encodeSnowflake({ at, workerId: 7, sequence: 42 });
    expect(decodeSnowflake(id)).toEqual({ at, workerId: 7, sequence: 42 });
    expect(decodeSnowflake(id.toString())).toEqual({ at, workerId: 7, sequence: 42 });
    expect(id).toBe((BigInt(at.getTime() - SNOWFLAKE_EPOCH) << 22n) | (7n << 12n) | 42n);
    expect(id < 1n << 63n).toBe(true); // fits a signed bigint column
  });

  it('D-46 starts each millisecond at a random sequence and counts on from there', () => {
    const clock = new FixedClock(at);
    const ids = new SnowflakeGenerator(clock, 3, startAt(1000));
    expect([ids.next(), ids.next(), ids.next()].map((x) => decodeSnowflake(x).sequence)).toEqual([1000, 1001, 1002]);
    clock.advance(1);
    expect(decodeSnowflake(ids.next())).toMatchObject({ sequence: 1000, workerId: 3 });
  });

  it('stays unique when 4,096 ids are used up in one millisecond: wraps, then moves on without waiting', () => {
    const ids = new SnowflakeGenerator(new FixedClock(at), 1, startAt(4090));
    const all = Array.from({ length: 10_000 }, () => ids.next());
    expect(new Set(all).size).toBe(all.length);
    expect(decodeSnowflake(all[6]!).sequence).toBe(0); // 4090…4095, then 0
    expect(decodeSnowflake(all[4096]!)).toMatchObject({ sequence: 4090, at: new Date(at.getTime() + 1) });
    expect(all[4096]! > all[4095]!).toBe(true); // across milliseconds the ids always increase
  });

  it('never goes back to an earlier millisecond when the clock steps back', () => {
    const clock = new FixedClock(at);
    const ids = new SnowflakeGenerator(clock, 1, startAt(0));
    const before = ids.next();
    clock.advance(-5_000);
    const after = ids.next();
    expect(after > before).toBe(true);
    expect(decodeSnowflake(after).at).toEqual(at);
  });

  it('keeps worker 1023 for the database and refuses ids outside the layout', () => {
    expect(DATABASE_WORKER_ID).toBe(1023);
    expect(() => new SnowflakeGenerator(new FixedClock(at), 1023)).toThrow(/reserved/);
    expect(() => new SnowflakeGenerator(new FixedClock(at), 1024)).toThrow(/worker/);
    expect(() => encodeSnowflake({ at: new Date('2025-12-31T23:59:59Z'), workerId: 0, sequence: 0 })).toThrow(/time/);
    expect(() => encodeSnowflake({ at, workerId: 0, sequence: 4096 })).toThrow(/sequence/);
  });
});

describe('D-46 reference text', () => {
  it('writes a Snowflake as Crockford Base32 in groups of four: 12 characters now, 13 from 2034', () => {
    const id = encodeSnowflake({ at: new Date('2027-01-12T09:00:00Z'), workerId: 0, sequence: 1234 });
    expect(formatReference(id)).toBe('3S4H-C2G0-016J');
    const before2034 = encodeSnowflake({ at: new Date('2033-12-31T00:00:00Z'), workerId: 1022, sequence: 4095 });
    expect(formatReference(before2034)).toMatch(/^.{4}-.{4}-.{4}$/);
    const in2095 = encodeSnowflake({ at: new Date('2095-01-01T00:00:00Z'), workerId: 0, sequence: 0 });
    expect(formatReference(in2095)).toMatch(/^.{4}-.{4}-.{4}-.$/);
    expect(formatReference(0n)).toBe('0');
    expect(() => formatReference(-1n)).toThrow(RangeError);
  });

  it('D-46 does not end in -0000 at low traffic: the random start fills the last characters', () => {
    const ids = new SnowflakeGenerator(new FixedClock(at), 0, startAt(1234));
    expect(formatReference(ids.next())).toMatch(/-.{2}6J$/);
  });

  it('reads it back as people type it: any case, without hyphens, O for 0, I and L for 1', () => {
    const id = encodeSnowflake({ at, workerId: 7, sequence: 42 });
    const text = formatReference(id);
    expect(parseReference(text)).toBe(id);
    expect(parseReference(text.toLowerCase().replace(/-/g, ' '))).toBe(id);
    expect(parseReference('3s4h c2go o16j')).toBe(parseReference('3S4H-C2G0-016J'));
    expect(parseReference('IL')).toBe(parseReference('11'));
    for (const bad of ['', 'U', '3S4H-C2G0-016J-0000', '#']) expect(() => parseReference(bad)).toThrow(RangeError);
  });

  it('keeps the order of the ids for texts of the same length, across milliseconds', () => {
    const clock = new FixedClock(at);
    const ids = new SnowflakeGenerator(clock, 1);
    const texts = [0, 1, 2].map(() => {
      clock.advance(1);
      return formatReference(ids.next());
    });
    expect([...texts].sort()).toEqual(texts);
  });
});
