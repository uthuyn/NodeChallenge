import { Inject, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { APP_CONFIG, type AppConfig, runsBackgroundWork } from '@plt/config';
import { EventBus, type EventEnvelope } from '@plt/events';
import { type Job, JobQueue } from '@plt/jobs';
import { APPOINTMENT_CANCELLED, APPOINTMENT_CONFIRMED } from '../domain/events.js';

/** Job name (docs/modules/sch, Events: "handler enqueues the `sch.notify-customer` job"). */
export const NOTIFY_CUSTOMER = 'sch.notify-customer';
/** Consumer group of the handler on the event bus. */
export const NOTIFY_CUSTOMER_GROUP = 'sch.notify-customer';

export interface NotifyCustomerJob {
  eventId: string;
  eventType: string;
  appointmentId: string;
  customerId?: string;
}

/**
 * Turns booking events into a "notify customer" job. Release 1 only logs the notification, with ids only (no
 * personal data, BR-CUS-02); a future `ntf` module would fetch contact details from `cus` and send it. The job id is
 * the event id, and the job remembers which events it already handled, so a redelivered event notifies once.
 * Registers in onModuleInit, before the outbox relay starts, so no event is published before it listens.
 */
@Injectable()
export class NotifyCustomerHandler implements OnModuleInit {
  private readonly logger = new Logger('NotifyCustomer');
  private readonly handled = new Set<string>();
  /** Notifications "sent" by this process (tests and metrics). */
  readonly sent: NotifyCustomerJob[] = [];

  constructor(
    private readonly bus: EventBus,
    private readonly jobs: JobQueue,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async onModuleInit(): Promise<void> {
    if (!runsBackgroundWork(this.config)) return;
    await this.jobs.process<NotifyCustomerJob>(NOTIFY_CUSTOMER, (job) => this.notify(job), { concurrency: 4 });
    await this.bus.subscribe(NOTIFY_CUSTOMER_GROUP, [APPOINTMENT_CONFIRMED, APPOINTMENT_CANCELLED], (e) =>
      this.onEvent(e),
    );
  }

  async onEvent(event: EventEnvelope): Promise<void> {
    const payload = event.payload as { appointmentId: string; customerId?: string };
    await this.jobs.enqueue<NotifyCustomerJob>(
      NOTIFY_CUSTOMER,
      {
        eventId: event.eventId,
        eventType: event.type,
        appointmentId: payload.appointmentId,
        ...(payload.customerId ? { customerId: payload.customerId } : {}),
      },
      { jobId: event.eventId },
    );
  }

  async notify(job: Job<NotifyCustomerJob>): Promise<void> {
    if (this.handled.has(job.id)) return; // at-least-once delivery: notify once per event in this process
    this.handled.add(job.id);
    this.sent.push(job.payload);
    this.logger.log(
      { jobId: job.id, eventType: job.payload.eventType, appointmentId: job.payload.appointmentId },
      'customer notification sent (release 1: logged only)',
    );
  }
}
