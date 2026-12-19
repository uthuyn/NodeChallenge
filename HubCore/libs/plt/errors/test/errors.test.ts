import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { catalogEntry, defineErrors, issuesToDetails, NotFoundError, renderMessage } from '../src/index.js';

describe('error catalog', () => {
  it('maps every core code to exactly one status', () => {
    expect(catalogEntry('core.not_found')?.status).toBe(404);
    expect(catalogEntry('core.invalid_input')?.status).toBe(400);
    expect(catalogEntry('core.idempotency_key_reused')?.status).toBe(409);
    expect(catalogEntry('core.value_not_allowed')?.status).toBe(422);
  });

  it('only accepts codes of the defining area in snake_case', () => {
    expect(() => defineErrors('sch', { 'core.sneaky': { status: 400, message: 'x' } })).toThrow(/sch\.<reason>/);
    expect(() => defineErrors('sch', { 'sch.NotSnake': { status: 400, message: 'x' } })).toThrow();
  });

  it('refuses to redefine a code with another status', () => {
    expect(() => defineErrors('core', { 'core.not_found': { status: 410, message: 'gone' } })).toThrow(
      /already defined/,
    );
  });

  it('fills message placeholders from params and keeps unknown ones', () => {
    expect(renderMessage('{resource} was not found.', { resource: 'dealership' })).toBe('dealership was not found.');
    expect(renderMessage('{resource} {missing}', { resource: 'x' })).toBe('x {missing}');
    expect(new NotFoundError('customer', 'id-1')).toMatchObject({
      code: 'core.not_found',
      params: { resource: 'customer', id: 'id-1' },
    });
  });
});

describe('issuesToDetails', () => {
  const schema = z.strictObject({
    id: z.uuid(),
    name: z.string().min(2).max(5),
    limit: z.number().max(100),
    status: z.enum(['confirmed', 'cancelled']),
    nested: z.strictObject({ start: z.iso.datetime() }),
  });

  it('names fields and rules as in docs/architecture/errors.md §5', () => {
    const result = schema.safeParse({
      id: 'x',
      name: 'a',
      limit: 500,
      status: 'pending',
      nested: { start: 'soon' },
      extra: 1,
    });
    expect(result.success).toBe(false);
    const details = issuesToDetails(result.error!.issues);
    expect(details).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: 'id', rule: 'format' }),
        expect.objectContaining({ field: 'name', rule: 'min_length' }),
        expect.objectContaining({ field: 'limit', rule: 'max' }),
        expect.objectContaining({ field: 'status', rule: 'enum' }),
        expect.objectContaining({ field: 'nested.start', rule: 'format' }),
        expect.objectContaining({ field: 'extra', rule: 'unknown_field' }),
      ]),
    );
  });

  it('tells a missing field from a wrong type', () => {
    const details = issuesToDetails(z.object({ a: z.string(), b: z.string() }).safeParse({ b: 1 }).error!.issues);
    expect(details).toEqual([
      expect.objectContaining({ field: 'a', rule: 'required' }),
      expect.objectContaining({ field: 'b', rule: 'type' }),
    ]);
  });
});
