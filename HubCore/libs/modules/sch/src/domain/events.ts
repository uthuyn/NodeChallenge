import { type EventEnvelope, newEvent } from '@plt/events';
import type { Appointment, NewAppointment } from './appointment.js';

/** Event payloads, ids only (BR-SCH-15, BR-CUS-02). Published types are part of the public API (index.ts). */
export interface AppointmentConfirmedV1 {
  appointmentId: string;
  dealershipId: string;
  customerId: string;
  vehicleId: string;
  serviceTypeId: string;
  technicianId: string;
  serviceBayId: string;
  start: string;
  end: string;
}

export interface AppointmentCancelledV1 {
  appointmentId: string;
  dealershipId: string;
  technicianId: string;
  serviceBayId: string;
  start: string;
  end: string;
  reason: string;
}

export const APPOINTMENT_CONFIRMED = 'sch.appointment.confirmed';
export const APPOINTMENT_CANCELLED = 'sch.appointment.cancelled';

export function appointmentConfirmed(a: NewAppointment, at: Date): EventEnvelope<AppointmentConfirmedV1> {
  return newEvent(APPOINTMENT_CONFIRMED, 1, {
    aggregateId: a.id,
    partitionKey: a.dealershipId,
    occurredAt: at,
    payload: {
      appointmentId: a.id,
      dealershipId: a.dealershipId,
      customerId: a.customerId,
      vehicleId: a.vehicleId,
      serviceTypeId: a.serviceTypeId,
      technicianId: a.technicianId,
      serviceBayId: a.serviceBayId,
      start: a.start.toISOString(),
      end: a.end.toISOString(),
    },
  });
}

export function appointmentCancelled(a: Appointment, reason: string, at: Date): EventEnvelope<AppointmentCancelledV1> {
  return newEvent(APPOINTMENT_CANCELLED, 1, {
    aggregateId: a.id,
    partitionKey: a.dealershipId,
    occurredAt: at,
    payload: {
      appointmentId: a.id,
      dealershipId: a.dealershipId,
      technicianId: a.technicianId,
      serviceBayId: a.serviceBayId,
      start: a.start.toISOString(),
      end: a.end.toISOString(),
      reason,
    },
  });
}
