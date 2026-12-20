// Scheduling module (docs/modules/sch): public API.
export { SchModule } from './sch.module.js';
export { BookingService, type AppointmentView, type PreviewResult } from './domain/booking.service.js';
export {
  NotifyCustomerHandler,
  NOTIFY_CUSTOMER,
  NOTIFY_CUSTOMER_GROUP,
  type NotifyCustomerJob,
} from './handlers/notify-customer.handler.js';
export { SCH_ERRORS, type BookingProblem, type SchErrorCode } from './domain/errors.js';
export {
  APPOINTMENT_CANCELLED,
  APPOINTMENT_CONFIRMED,
  type AppointmentCancelledV1,
  type AppointmentConfirmedV1,
} from './domain/events.js';
export {
  seedAppointments,
  seedHistory,
  type DemoAppointment,
  type HistoryOptions,
  type HistoryPair,
} from './data/appointment.seed.js';
