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
 * `sch_appointment_reference`). 41 bits of milliseconds last until about 2095. Exchanged as a decimal string:
 * JSON numbers lose precision above 2^53.
 */
export const SNOWFLAKE_EPOCH = Date.UTC(2026, 0, 1);
export const DATABASE_WORKER_ID = 1023;
const WORKER_BITS = 10n;
const SEQUENCE_BITS = 12n;
const MAX_SEQUENCE = (1n << SEQUENCE_BITS) - 1n;
const MAX_WORKER = (1 << Number(WORKER_BITS)) - 1;

export interface SnowflakeParts {
  /** Creation time, to the millisecond. */
  at: Date;
  workerId: number;
  sequence: number;
}

export function encodeSnowflake({ at, workerId, sequence }: SnowflakeParts): bigint {
  const ms = BigInt(at.getTime() - SNOWFLAKE_EPOCH);
  if (ms < 0n || ms >= 1n << 41n) throw new RangeError('snowflake: time outside the 41-bit range');
  if (!Number.isInteger(workerId) || workerId < 0 || workerId > MAX_WORKER)
    throw new RangeError('snowflake: worker id');
  if (!Number.isInteger(sequence) || sequence < 0 || BigInt(sequence) > MAX_SEQUENCE) {
    throw new RangeError('snowflake: sequence');
  }
  return (ms << (WORKER_BITS + SEQUENCE_BITS)) | (BigInt(workerId) << SEQUENCE_BITS) | BigInt(sequence);
}

export function decodeSnowflake(id: bigint | string): SnowflakeParts {
  const n = BigInt(id);
  return {
    at: new Date(Number(n >> (WORKER_BITS + SEQUENCE_BITS)) + SNOWFLAKE_EPOCH),
    workerId: Number((n >> SEQUENCE_BITS) & BigInt(MAX_WORKER)),
    sequence: Number(n & MAX_SEQUENCE),
  };
}

/**
 * Hands out increasing Snowflakes for one worker id. Never waits and never goes backwards: if the clock steps back,
 * it keeps counting from the last millisecond; when 4,096 ids are used up within one millisecond, it moves to the
 * next millisecond early.
 */
export class SnowflakeGenerator {
  private lastMs = -1;
  private sequence = 0;

  constructor(
    private readonly clock: Clock,
    private readonly workerId: number,
  ) {
    if (workerId === DATABASE_WORKER_ID) throw new RangeError('snowflake: worker id 1023 is reserved for the database');
    encodeSnowflake({ at: new Date(SNOWFLAKE_EPOCH), workerId, sequence: 0 }); // validates the worker id
  }

  next(): bigint {
    const now = this.clock.now().getTime();
    if (now > this.lastMs) {
      this.lastMs = now;
      this.sequence = 0;
    } else if (this.sequence < Number(MAX_SEQUENCE)) {
      this.sequence++;
    } else {
      this.lastMs++;
      this.sequence = 0;
    }
    return encodeSnowflake({ at: new Date(this.lastMs), workerId: this.workerId, sequence: this.sequence });
  }
}

/** Injection token: the process's generator, worker id from the config. */
export abstract class ReferenceGenerator {
  /** A new Snowflake as a decimal string. */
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
    return this.generator.next().toString();
  }
}

/** Binds ReferenceGenerator for the whole app (needs TimeModule and the config). */
@Global()
@Module({
  providers: [{ provide: ReferenceGenerator, useClass: SnowflakeReferenceGenerator }],
  exports: [ReferenceGenerator],
})
export class IdsModule {}
