import { describe, expect, it } from 'vitest';
import { commandPath, itemCommandPath, itemPath } from '../src/index.js';

describe('route paths', () => {
  it('escapes the colon of a collection command', () => {
    expect(commandPath('appointments', 'preview')).toBe('appointments::preview');
  });

  it('stops the item parameter at the colon of an item command', () => {
    expect(itemCommandPath('appointments', 'cancel')).toBe('appointments/:id(^[^:]+)::cancel');
  });

  it('builds a plain item path', () => {
    expect(itemPath('service-bays')).toBe('service-bays/:id');
  });

  it('rejects names that would break the route', () => {
    expect(() => commandPath('appointments', 'Pre:view')).toThrow(/kebab-case/);
    expect(() => itemCommandPath('Appointments', 'cancel')).toThrow(/kebab-case/);
  });
});
