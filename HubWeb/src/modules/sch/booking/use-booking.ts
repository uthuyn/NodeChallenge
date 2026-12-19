import { useReducer } from 'react';
import type { Appointment, CustomerSummary, Dealership, ServiceType, Vehicle } from '@/lib/api/generated/model';

/**
 * The wizard as a state machine (docs/clients/hubweb.md): details → time → confirm → done. Pure reducer, so the
 * transitions are tested without rendering.
 */
export interface Details {
  dealership: Dealership;
  customer: CustomerSummary;
  vehicle: Vehicle;
  serviceType: ServiceType;
}

export interface Proposal {
  start: string;
  end: string;
  technician: { id: string; name: string };
  serviceBay: { id: string; name: string };
}

export type BookingState =
  | { step: 'details'; details?: Details }
  | { step: 'time'; details: Details; start?: string; notice?: string }
  | {
      step: 'confirm';
      details: Details;
      proposal: Proposal;
      /** One key per confirmation; kept across retries of the same request (BR-SCH-10). */
      idempotencyKey: string;
      /** Set when the first proposal was taken and this is the next free one. */
      retaken?: boolean;
    }
  | { step: 'done'; details: Details; appointment: Appointment };

export type BookingAction =
  | { type: 'details'; details: Details }
  | { type: 'previewed'; proposal: Proposal; key: string }
  | { type: 'retaken'; proposal: Proposal; key: string }
  | { type: 'refused'; notice: string }
  | { type: 'confirmed'; appointment: Appointment }
  | { type: 'back' }
  | { type: 'restart' };

export function bookingReducer(state: BookingState, action: BookingAction): BookingState {
  switch (action.type) {
    case 'details':
      return { step: 'time', details: action.details };
    case 'previewed':
      return state.step === 'time'
        ? { step: 'confirm', details: state.details, proposal: action.proposal, idempotencyKey: action.key }
        : state;
    case 'retaken':
      // The body changes (another technician or bay), so it is a new confirmation with a new key.
      return state.step === 'confirm'
        ? { ...state, proposal: action.proposal, idempotencyKey: action.key, retaken: true }
        : state;
    case 'refused':
      return state.step === 'confirm'
        ? { step: 'time', details: state.details, start: state.proposal.start, notice: action.notice }
        : state;
    case 'confirmed':
      return state.step === 'confirm'
        ? { step: 'done', details: state.details, appointment: action.appointment }
        : state;
    case 'back':
      if (state.step === 'time') return { step: 'details', details: state.details };
      if (state.step === 'confirm') return { step: 'time', details: state.details, start: state.proposal.start };
      return state;
    case 'restart':
      return { step: 'details' };
  }
}

export const useBooking = () => useReducer(bookingReducer, { step: 'details' } as BookingState);

export const STEPS = [
  { id: 'details', title: 'Details' },
  { id: 'time', title: 'Time' },
  { id: 'confirm', title: 'Confirm' },
] as const;
