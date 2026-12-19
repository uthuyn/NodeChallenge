import { describe, expect, it } from 'vitest';
import { cancelProblem, TRANSITIONS } from '../../src/domain/appointment.state.js';
import { NOW, t } from './fixtures.js';

const future = t('2027-01-12T09:00:00Z');

describe('appointment state machine', () => {
  it.each([
    ['confirmed', 'cancelled', true],
    ['confirmed', 'confirmed', false],
    ['cancelled', 'cancelled', false],
    ['cancelled', 'confirmed', false],
  ] as const)('BR-SCH-11 %s → %s allowed = %s', (from, to, allowed) => {
    expect(TRANSITIONS[from].includes(to)).toBe(allowed);
  });

  it('BR-SCH-11 a confirmed future appointment can be cancelled', () => {
    expect(cancelProblem({ id: 'a-1', status: 'confirmed', start: future }, NOW)).toBeNull();
  });

  it('BR-SCH-11 cancelling twice is core.status_change_not_allowed', () => {
    expect(cancelProblem({ id: 'a-1', status: 'cancelled', start: future }, NOW)).toEqual({
      code: 'core.status_change_not_allowed',
      params: { resource: 'appointment', from: 'cancelled', to: 'cancelled', allowed: [] },
    });
  });

  it('BR-SCH-14 an appointment that has started (or starts now) cannot be cancelled', () => {
    for (const start of [NOW, t('2027-01-04T05:00:00Z')]) {
      expect(cancelProblem({ id: 'a-1', status: 'confirmed', start }, NOW)).toEqual({
        code: 'sch.appointment_already_started',
        params: { appointmentId: 'a-1', start: start.toISOString() },
      });
    }
  });
});
