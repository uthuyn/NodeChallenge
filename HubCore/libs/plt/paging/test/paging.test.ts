import { InvalidInputError } from '@plt/errors';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { decodeCursor, encodeCursor, idCursor, pageQueryShape, toPage } from '../src/index.js';

const id = (n: number) => `019b76da-a800-74cf-87c1-eb4e950ad7${String(n).padStart(2, '0')}`;
const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ id: id(i), name: `row ${i}` }));

describe('keyset paging', () => {
  it('round-trips a cursor', () => {
    expect(decodeCursor(encodeCursor({ id: id(7) }), idCursor)).toEqual({ id: id(7) });
    expect(decodeCursor(undefined, idCursor)).toBeUndefined();
  });

  it('rejects a cursor that is not ours as core.invalid_input on the cursor field', () => {
    for (const bad of ['not-base64-json', encodeCursor({ id: 'not-a-uuid' })]) {
      const error: unknown = (() => {
        try {
          decodeCursor(bad, idCursor);
          return undefined;
        } catch (e) {
          return e;
        }
      })();
      expect(error).toBeInstanceOf(InvalidInputError);
      expect(error).toMatchObject({ code: 'core.invalid_input', details: [{ field: 'cursor', rule: 'format' }] });
    }
  });

  it('uses the extra row only to signal a next page', () => {
    const page = toPage(
      rows(3),
      2,
      (r) => ({ id: r.id }),
      (r) => r.name,
    );
    expect(page.items).toEqual(['row 0', 'row 1']);
    expect(decodeCursor(page.page.next!, idCursor)).toEqual({ id: id(1) });
    expect(
      toPage(
        rows(2),
        2,
        (r) => ({ id: r.id }),
        (r) => r.name,
      ).page,
    ).toEqual({ limit: 2, next: null });
    expect(
      toPage(
        [],
        20,
        (r: { id: string }) => ({ id: r.id }),
        (r) => r,
      ).page.next,
    ).toBeNull();
  });

  it('limits limit to 1–100 with default 20', () => {
    const q = z.object(pageQueryShape);
    expect(q.parse({})).toEqual({ limit: 20 });
    expect(q.parse({ limit: '50' }).limit).toBe(50);
    expect(q.safeParse({ limit: '0' }).success).toBe(false);
    expect(q.safeParse({ limit: '101' }).success).toBe(false);
  });
});
