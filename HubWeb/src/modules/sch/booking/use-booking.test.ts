import { describe, expect, it } from 'vitest';
import { CUSTOMERS, DEALERSHIPS, SERVICE_TYPES, VEHICLES } from '@/lib/api/mock/scenario';
import { type BookingState, bookingReducer, type Details, type Proposal } from './use-booking';

const details: Details = {
  dealership: DEALERSHIPS[0]!,
  customer: CUSTOMERS[0]!,
  vehicle: VEHICLES[CUSTOMERS[0]!.id]![0]!,
  serviceType: SERVICE_TYPES[0]!,
};
const proposal = (bay: string): Proposal => ({
  start: '2026-12-22T08:00:00.000Z',
  end: '2026-12-22T08:45:00.000Z',
  technician: { id: 't1', name: 'Robin' },
  serviceBay: { id: bay, name: bay },
});

describe('booking wizard state', () => {
  it('walks details → time → confirm → done', () => {
    let s: BookingState = { step: 'details' };
    s = bookingReducer(s, { type: 'details', details });
    expect(s.step).toBe('time');
    s = bookingReducer(s, { type: 'previewed', proposal: proposal('b1'), key: 'k1' });
    expect(s).toMatchObject({ step: 'confirm', idempotencyKey: 'k1' });
    s = bookingReducer(s, { type: 'confirmed', appointment: { id: 'a1' } as never });
    expect(s).toMatchObject({ step: 'done', appointment: { id: 'a1' } });
  });

  it('BR-SCH-10 keeps one Idempotency-Key per confirmation, and a new one when the proposal changes', () => {
    const confirm = bookingReducer(
      { step: 'time', details },
      { type: 'previewed', proposal: proposal('b1'), key: 'k1' },
    );
    const retaken = bookingReducer(confirm, { type: 'retaken', proposal: proposal('b2'), key: 'k2' });
    expect(retaken).toMatchObject({
      step: 'confirm',
      idempotencyKey: 'k2',
      retaken: true,
      proposal: { serviceBay: { id: 'b2' } },
    });
  });

  it('a refused confirmation goes back to the time step with the reason and the chosen start', () => {
    const confirm = bookingReducer(
      { step: 'time', details },
      { type: 'previewed', proposal: proposal('b1'), key: 'k1' },
    );
    expect(bookingReducer(confirm, { type: 'refused', notice: 'No technician is free' })).toEqual({
      step: 'time',
      details,
      start: '2026-12-22T08:00:00.000Z',
      notice: 'No technician is free',
    });
  });

  it('back keeps what was chosen; events that do not fit the step are ignored', () => {
    expect(bookingReducer({ step: 'time', details }, { type: 'back' })).toEqual({ step: 'details', details });
    expect(bookingReducer({ step: 'details' }, { type: 'confirmed', appointment: {} as never })).toEqual({
      step: 'details',
    });
  });
});
