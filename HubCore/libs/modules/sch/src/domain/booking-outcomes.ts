import { Injectable, Logger, Optional } from '@nestjs/common';
import { DomainError } from '@plt/errors';
import { type CounterMetric, Metrics } from '@plt/metrics';

/** Booking decisions that are about free capacity: the client can try another time (409 `sch.*`). */
const CONFLICTS = new Set([
  'sch.resource_unavailable',
  'sch.no_technician_free',
  'sch.no_service_bay_free',
  'sch.no_qualified_technician',
]);

const noop: CounterMetric = { inc: () => undefined };

/**
 * Counts and logs every booking decision (docs/modules/sch, "Metrics"; system design §10). One log line per
 * decision with ids and the rule's error code, never customer data. Without a metrics registry (unit tests) it only
 * logs.
 */
@Injectable()
export class BookingOutcomes {
  private readonly logger = new Logger('Booking');
  private readonly bookings: CounterMetric<'outcome'>;
  private readonly conflicts: CounterMetric<'code'>;
  private readonly previews: CounterMetric<'valid'>;
  private readonly cancellations: CounterMetric;

  constructor(@Optional() metrics?: Metrics) {
    this.bookings = metrics?.counter('sch_bookings_total', 'Confirm attempts by outcome', ['outcome']) ?? noop;
    this.conflicts =
      metrics?.counter('sch_booking_conflicts_total', 'Confirms refused for lack of free capacity', ['code']) ?? noop;
    this.previews = metrics?.counter('sch_preview_total', 'Previews by result', ['valid']) ?? noop;
    this.cancellations = metrics?.counter('sch_cancellations_total', 'Cancelled appointments') ?? noop;
  }

  previewed(dealershipId: string, valid: boolean, codes: string[]): void {
    this.previews.inc({ valid: String(valid) });
    this.logger.log({ dealershipId, valid, codes }, 'booking previewed');
  }

  confirmed(dealershipId: string, appointmentId: string): void {
    this.bookings.inc({ outcome: 'confirmed' });
    this.logger.log({ dealershipId, appointmentId, outcome: 'confirmed' }, 'booking confirmed');
  }

  /** A confirm that threw: business refusals are counted and logged; anything else is left to the error filter. */
  refused(dealershipId: string, error: unknown): void {
    if (!(error instanceof DomainError)) return;
    const outcome = CONFLICTS.has(error.code) ? 'conflict' : 'rejected';
    this.bookings.inc({ outcome });
    if (outcome === 'conflict') this.conflicts.inc({ code: error.code });
    this.logger.log({ dealershipId, outcome, code: error.code }, 'booking refused');
  }

  cancelled(dealershipId: string, appointmentId: string): void {
    this.cancellations.inc();
    this.logger.log({ dealershipId, appointmentId }, 'appointment cancelled');
  }
}
