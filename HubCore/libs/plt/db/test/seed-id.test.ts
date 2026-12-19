import { describe, expect, it } from 'vitest';
import { seedId } from '../src/seed-id.js';

const bytes = (seed: number) => (count: number) => Uint8Array.from({ length: count }, (_, i) => (seed * 31 + i) % 256);

describe('seedId', () => {
  it('returns valid UUIDv7 ids', () => {
    expect(seedId(0, bytes(1))).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it('is deterministic, and increasing with n (stable demo ids, keyset order = seed order)', () => {
    expect(seedId(5, bytes(2))).toBe(seedId(5, bytes(2)));
    const ids = [0, 1, 2, 3].map((n) => seedId(n, bytes(n)));
    expect([...ids].sort()).toEqual(ids);
  });
});
