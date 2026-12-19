/**
 * State machine of an appointment (docs/modules/sch/business-rules.md, BR-SCH-11 and 14):
 * confirmed → cancelled (with a reason, not after the start); cancelled is terminal.
 */
import type { BookingProblem } from './errors.js';

export type AppointmentStatus = 'confirmed' | 'cancelled';

export const TRANSITIONS: Readonly<Record<AppointmentStatus, readonly AppointmentStatus[]>> = {
  confirmed: ['cancelled'],
  cancelled: [],
};

export interface CancellableAppointment {
  id: string;
  status: AppointmentStatus;
  start: Date;
}

/** Why the appointment cannot be cancelled now, or null when it can. */
export function cancelProblem(appointment: CancellableAppointment, now: Date): BookingProblem | null {
  if (!TRANSITIONS[appointment.status].includes('cancelled')) {
    return {
      code: 'core.status_change_not_allowed',
      params: {
        resource: 'appointment',
        from: appointment.status,
        to: 'cancelled',
        allowed: [...TRANSITIONS[appointment.status]],
      },
    };
  }
  if (appointment.start.getTime() <= now.getTime()) {
    return {
      code: 'sch.appointment_already_started',
      params: { appointmentId: appointment.id, start: appointment.start.toISOString() },
    };
  }
  return null;
}
