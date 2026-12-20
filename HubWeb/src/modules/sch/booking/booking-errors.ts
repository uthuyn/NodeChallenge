import type { Problem } from '@/lib/api/http';

/**
 * Friendly text per stable error code (HubCore docs/modules/sch/README.md "Errors"). The screen never parses the
 * server's message; unknown codes fall back to it.
 */
const TEXT: Record<string, string | ((params: Record<string, unknown>) => string)> = {
  'sch.no_technician_free': 'No technician is free at that time. Try another time.',
  'sch.no_service_bay_free': 'All service bays are taken at that time. Try another time.',
  'sch.no_qualified_technician':
    'No technician at this dealership can do this service. Choose another service or dealership.',
  'sch.outside_opening_hours': "That time is outside the dealership's opening hours.",
  'sch.start_time_not_allowed': (params) =>
    ({
      in_past: 'That time has already passed. Pick a later time.',
      too_far_ahead: 'Bookings open up to 90 days ahead.',
      not_on_grid: 'Appointments start every 15 minutes.',
    })[String(params.reason)] ?? 'That start time cannot be booked.',
  'sch.resource_unavailable': 'Someone booked that technician or bay a moment ago.',
  'sch.vehicle_already_booked': 'This vehicle already has an appointment at that time. Pick another time.',
  'core.value_not_allowed': 'The vehicle does not belong to this customer, or a choice does not fit the dealership.',
  'core.not_found': 'Something you chose no longer exists. Please start again.',
  'core.idempotency_request_in_progress': 'Your booking is still being processed. Wait a moment and try again.',
  'core.service_unavailable': 'The booking service is busy. Please try again in a moment.',
  'core.unexpected_error': 'Something went wrong on our side. Please try again.',
};

export function messageFor(problem: Pick<Problem, 'code' | 'message'> & { params?: Record<string, unknown> }) {
  const text = TEXT[problem.code];
  if (typeof text === 'function') return text(problem.params ?? {});
  return text ?? problem.message;
}
