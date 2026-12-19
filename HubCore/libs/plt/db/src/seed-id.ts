import { v7 as uuidv7 } from 'uuid';

/** Fixed time base for seed ids: seeded data gets the same ids on every run, so demos and requests.http are stable. */
const SEED_EPOCH_MS = Date.UTC(2026, 0, 1);

/** A valid, deterministic UUIDv7 for seed data: the n-th id of a run, with random bits from the seeded faker. */
export function seedId(n: number, randomBytes: (count: number) => Uint8Array): string {
  return uuidv7({ msecs: SEED_EPOCH_MS + n, random: randomBytes(16) });
}
