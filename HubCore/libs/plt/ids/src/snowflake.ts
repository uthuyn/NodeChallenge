import { Global, Inject, Injectable, Module } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '@plt/config';
import { Clock } from '@plt/time';

/**
 * Snowflake ids (the 64-bit layout Twitter published), used as human-facing references (D-36):
 *
 *   | 1 bit 0 | 41 bits ms since SNOWFLAKE_EPOCH | 10 bits worker id | 12 bits sequence |
 *
 * Sortable by creation time, unique without a database round trip as long as every process has its own worker id
 * (`SNOWFLAKE_WORKER_ID`, 0–1022; 1023 is reserved for ids made by the database, see migration
 * `sch_appointment_reference`). 41 bits of milliseconds last until about 2095. People see it as short Base32 text
 * (`formatReference`, D-46); it is stored as a bigint.
 */
export const SNOWFLAKE_EPOCH = Date.UTC(2026, 0, 1);
export const DATABASE_WORKER_ID = 1023;
const WORKER_BITS = 10n;
const SEQUENCE_BITS = 12n;
const SEQUENCE_SIZE = 1 << Number(SEQUENCE_BITS);
const MAX_WORKER = (1 << Number(WORKER_BITS)) - 1;
const MAX_ID = (1n << 63n) - 1n;

export interface SnowflakeParts {
  /** Creation time, to the millisecond. */
  at: Date;
  workerId: number;
  sequence: number;
}

export function encodeSnowflake({ at, workerId, sequence }: SnowflakeParts): bigint {
  const ms = BigInt(at.getTime() - SNOWFLAKE_EPOCH);
  if (ms < 0n || ms >= 1n << 41n) throw new RangeError('snowflake: time outside the 41-bit range');
  if (!Number.isInteger(workerId) || workerId < 0 || workerId > MAX_WORKER) {
    throw new RangeError('snowflake: worker id');
  }
  if (!Number.isInteger(sequence) || sequence < 0 || sequence >= SEQUENCE_SIZE) {
    throw new RangeError('snowflake: sequence');
  }
  return (ms << (WORKER_BITS + SEQUENCE_BITS)) | (BigInt(workerId) << SEQUENCE_BITS) | BigInt(sequence);
}

export function decodeSnowflake(id: bigint | string): SnowflakeParts {
  const n = BigInt(id);
  return {
    at: new Date(Number(n >> (WORKER_BITS + SEQUENCE_BITS)) + SNOWFLAKE_EPOCH),
    workerId: Number((n >> SEQUENCE_BITS) & BigInt(MAX_WORKER)),
    sequence: Number(n & BigInt(SEQUENCE_SIZE - 1)),
  };
}

/** Crockford's Base32: digits and capitals without I, L, O and U, so it reads aloud and types without mix-ups. */
const BASE32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/**
 * A Snowflake as people see it (D-46): Crockford Base32 in groups of four, e.g. `3S4H-C2G0-07KD`. 12 characters
 * until 2034, 13 after. Texts of the same length sort like the ids.
 */
export function formatReference(id: bigint): string {
  if (id < 0n || id > MAX_ID) throw new RangeError('reference: outside 0..2^63-1');
  let n = id;
  let text = '';
  do {
    text = BASE32[Number(n % 32n)]! + text;
    n /= 32n;
  } while (n > 0n);
  return text.match(/.{1,4}/g)!.join('-');
}

/**
 * Reads a reference as people type it back: case, hyphens and spaces don't matter, and O, I and L count as 0, 1 and
 * 1 (Crockford). Throws a RangeError for anything else.
 */
export function parseReference(text: string): bigint {
  const clean = text.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  if (clean.length === 0 || clean.length > 13) throw new RangeError('reference: length');
  let n = 0n;
  for (const ch of clean) {
    const digit = BASE32.indexOf(ch);
    if (digit < 0) throw new RangeError('reference: character');
    n = n * 32n + BigInt(digit);
  }
  if (n > MAX_ID) throw new RangeError('reference: outside 0..2^63-1');
  return n;
}

/**
 * Hands out Snowflakes for one worker id. Each millisecond's sequence starts at a random value (D-46), so the text
 * doesn't end in zeros, and wraps around: up to 4,096 ids a millisecond. It never waits and never goes back to an
 * earlier millisecond: if the clock steps back it keeps the last one, and when a millisecond's 4,096 ids are used up
 * it moves on to the next early. Across milliseconds the ids always increase; within one the sequence may wrap.
 */
export class SnowflakeGenerator {
  private lastMs = -1;
  private start = 0;
  private used = 0;

  constructor(
    private readonly clock: Clock,
    private readonly workerId: number,
    private readonly random: () => number = Math.random,
  ) {
    if (workerId === DATABASE_WORKER_ID) throw new RangeError('snowflake: worker id 1023 is reserved for the database');
    encodeSnowflake({ at: new Date(SNOWFLAKE_EPOCH), workerId, sequence: 0 }); // validates the worker id
  }

  next(): bigint {
    const now = this.clock.now().getTime();
    if (now > this.lastMs) this.newMillisecond(now);
    else if (this.used === SEQUENCE_SIZE) this.newMillisecond(this.lastMs + 1);
    const sequence = (this.start + this.used++) % SEQUENCE_SIZE;
    return encodeSnowflake({ at: new Date(this.lastMs), workerId: this.workerId, sequence });
  }

  private newMillisecond(ms: number): void {
    this.lastMs = ms;
    this.start = Math.floor(this.random() * SEQUENCE_SIZE);
    this.used = 0;
  }
}

/** Injection token: the process's generator, worker id from the config. */
export abstract class ReferenceGenerator {
  /** A new Snowflake as people see it (`formatReference`, D-46). */
  abstract next(): string;
}

@Injectable()
export class SnowflakeReferenceGenerator extends ReferenceGenerator {
  private readonly generator: SnowflakeGenerator;

  constructor(clock: Clock, @Inject(APP_CONFIG) config: AppConfig) {
    super();
    this.generator = new SnowflakeGenerator(clock, config.snowflakeWorkerId);
  }

  next(): string {
    return formatReference(this.generator.next());
  }
}

/** Binds ReferenceGenerator for the whole app (needs TimeModule and the config). */
@Global()
@Module({
  providers: [{ provide: ReferenceGenerator, useClass: SnowflakeReferenceGenerator }],
  exports: [ReferenceGenerator],
})
export class IdsModule {}
