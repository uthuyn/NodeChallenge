import { describe, expect, it } from 'vitest';
import { newEvent } from '../src/index.js';

describe('newEvent', () => {
  const fields = {
    aggregateId: 'a',
    partitionKey: 'd',
    occurredAt: new Date('2027-01-04T06:00:00Z'),
    payload: { x: 1 },
  };

  it('builds an envelope with a UUIDv7 event id and an ISO timestamp', () => {
    const e = newEvent('sch.appointment.confirmed', 1, fields);
    expect(e.eventId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7/);
    expect(e).toMatchObject({ type: 'sch.appointment.confirmed', version: 1, occurredAt: '2027-01-04T06:00:00.000Z' });
    expect(newEvent('sch.appointment.confirmed', 1, fields).eventId).not.toBe(e.eventId);
  });

  it('rejects names that do not follow <prefix>.<entity>.<action>', () => {
    expect(() => newEvent('AppointmentConfirmed', 1, fields)).toThrow(/<prefix>/);
    expect(() => newEvent('scheduling.appointment.confirmed', 1, fields)).toThrow();
  });
});
