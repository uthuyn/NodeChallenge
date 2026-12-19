import { describe, expect, it } from 'vitest';
import { ApiErrors } from '../src/index.js';

describe('ApiErrors', () => {
  it('refuses a code that is not in the error catalog, so the docs cannot list a code the API never sends', () => {
    expect(() => ApiErrors('core.not_found', 'core.no_such_code')).toThrow(/unknown error code "core.no_such_code"/);
  });

  it('accepts catalog codes', () => {
    expect(typeof ApiErrors('core.invalid_input', 'core.not_found')).toBe('function');
  });
});
