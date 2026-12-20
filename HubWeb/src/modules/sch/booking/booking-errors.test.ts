import { describe, expect, it } from 'vitest';
import { messageFor } from './booking-errors';

describe('error messages by code', () => {
  it('maps the sch codes to friendly text, using params where the code has variants', () => {
    expect(messageFor({ code: 'sch.no_technician_free', message: 'x' })).toMatch(/No technician is free/);
    expect(messageFor({ code: 'sch.vehicle_already_booked', message: 'x' })).toMatch(/already has an appointment/);
    expect(messageFor({ code: 'sch.start_time_not_allowed', message: 'x', params: { reason: 'in_past' } })).toMatch(
      /already passed/,
    );
    expect(
      messageFor({ code: 'sch.start_time_not_allowed', message: 'x', params: { reason: 'too_far_ahead' } }),
    ).toMatch(/90 days/);
  });

  it("falls back to the server's message for a code it does not know", () => {
    expect(messageFor({ code: 'xyz.new_rule', message: 'Server says no.' })).toBe('Server says no.');
  });
});
