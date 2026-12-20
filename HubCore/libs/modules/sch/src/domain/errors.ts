import { DomainError, defineErrors } from '@plt/errors';

/** The sch error codes, exactly as listed in docs/modules/sch/README.md "Errors". Only sch throws them. */
export const SCH_ERRORS = defineErrors('sch', {
  'sch.outside_opening_hours': {
    status: 422,
    message: "The appointment must be inside the dealership's opening hours.",
  },
  'sch.start_time_not_allowed': { status: 422, message: 'This start time cannot be booked ({reason}).' },
  'sch.no_qualified_technician': { status: 409, message: 'No technician at this dealership can do this service.' },
  'sch.no_technician_free': { status: 409, message: 'No qualified technician is free at this time.' },
  'sch.no_service_bay_free': { status: 409, message: 'No service bay is free at this time.' },
  'sch.resource_unavailable': {
    status: 409,
    message: 'The technician or service bay was booked by someone else.',
  },
  'sch.vehicle_already_booked': { status: 409, message: 'This vehicle already has an appointment at this time.' },
  'sch.appointment_already_started': {
    status: 422,
    message: 'An appointment that has started cannot be cancelled.',
  },
});

export type SchErrorCode = keyof typeof SCH_ERRORS;

/** A reason booking is not possible: preview lists them, confirm throws the first as a DomainError. */
export interface BookingProblem {
  code: SchErrorCode | 'core.value_not_allowed' | 'core.not_found' | 'core.status_change_not_allowed';
  params: Record<string, unknown>;
}

export const toError = (problem: BookingProblem): DomainError => new DomainError(problem.code, problem.params);
