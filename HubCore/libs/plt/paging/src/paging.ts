import { InvalidInputError } from '@plt/errors';
import { z } from 'zod';

/** `limit` and `cursor` query parameters shared by every list endpoint (keyset paging). */
export const pageQueryShape = {
  limit: z.coerce.number().int().min(1).max(100).default(20),
  cursor: z.string().min(1).max(500).optional(),
};

/** Response schema of a list endpoint: `{ items, page: { limit, next } }` (for docs and generated clients). */
export const pageOf = <T extends z.ZodType>(item: T) =>
  z.object({
    items: z.array(item),
    page: z.object({
      limit: z.number().int().min(1).max(100),
      next: z.string().nullable().meta({ description: 'Cursor of the next page; null on the last page' }),
    }),
  });

export interface Page<T> {
  items: T[];
  page: { limit: number; next: string | null };
}

/** Opaque cursor: base64url of the keyset values of the last item. */
export function encodeCursor(key: Record<string, string>): string {
  return Buffer.from(JSON.stringify(key), 'utf8').toString('base64url');
}

export function decodeCursor<T>(cursor: string | undefined, schema: z.ZodType<T>): T | undefined {
  if (cursor === undefined) return undefined;
  try {
    return schema.parse(JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')));
  } catch {
    throw new InvalidInputError([{ field: 'cursor', rule: 'format', message: 'cursor is not a valid page cursor' }]);
  }
}

/**
 * Builds a page from rows fetched with `take: limit + 1`: the extra row only signals that a next page exists.
 */
export function toPage<R, T>(
  rows: R[],
  limit: number,
  cursorOf: (last: R) => Record<string, string>,
  map: (row: R) => T,
): Page<T> {
  const hasMore = rows.length > limit;
  const pageRows = hasMore ? rows.slice(0, limit) : rows;
  const last = pageRows.at(-1);
  return {
    items: pageRows.map(map),
    page: { limit, next: hasMore && last ? encodeCursor(cursorOf(last)) : null },
  };
}

/** Keyset cursor on `id` alone (UUIDv7 ids sort by creation time). */
export const idCursor = z.object({ id: z.uuid() });
