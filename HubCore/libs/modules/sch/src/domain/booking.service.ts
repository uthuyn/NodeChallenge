import { Inject, Injectable, Optional } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '@plt/config';
import { DomainError, InvalidInputError, NotFoundError } from '@plt/errors';
import { decodeCursor, encodeCursor, type Page } from '@plt/paging';
import { ReferenceGenerator } from '@plt/ids';
import { Clock } from '@plt/time';
import { v7 as uuidv7 } from 'uuid';
import { z } from 'zod';
import { type Appointment, AppointmentRepository, IdempotencyKeyTakenError, SlotTakenError } from './appointment.js';
import { cancelProblem } from './appointment.state.js';
import { type Assignment, type BookedSlot, type Slot, slotFor, type StartTimeOptions } from './availability.rules.js';
import { type BookingContext, type BookingRequest, checkBooking } from './booking-check.js';
import { BookingOutcomes } from './booking-outcomes.js';
import { type BookingProblem, toError } from './errors.js';
import { appointmentCancelled, appointmentConfirmed } from './events.js';
import { CustomerDirectory, DealershipDirectory, ServiceCatalog, WorkshopDirectory } from './ports/directories.js';

/** Confirm attempts when the automatic pick moves to other resources under contention (each a fresh transaction). */
const MAX_CONFIRM_ATTEMPTS = 3;
const DAY = 24 * 60 * 60_000;

export interface Named {
  id: string;
  name: string;
}

/** An appointment with the names a client shows (from the owner modules, through the ports). */
export interface AppointmentView extends Appointment {
  dealership: Named;
  serviceType: Named & { durationMinutes: number };
  technician: Named;
  serviceBay: Named;
}

export type PreviewResult =
  | { valid: true; start: Date; end: Date; technician: Named; serviceBay: Named }
  | { valid: false; problems: BookingProblem[] };

export interface ListAppointments {
  dealershipId: string;
  from?: Date | undefined;
  to?: Date | undefined;
  status?: Appointment['status'] | undefined;
  limit: number;
  cursor?: string | undefined;
}

const listCursor = z.object({ start: z.iso.datetime(), id: z.uuid() });

/** An unknown id is a 404 even when other problems exist (docs/modules/sch/business-rules.md, preview vs confirm). */
const notFoundFirst = (problems: BookingProblem[]): BookingProblem =>
  problems.find((p) => p.code === 'core.not_found') ?? problems[0]!;

/**
 * The booking use cases (docs/modules/sch, system-design §8): preview, confirm, get, list, cancel.
 * Rules are the pure functions in booking-check / availability.rules; this service loads their input through the
 * ports and the repository, and keeps the confirm race-free (ADR-0006).
 */
@Injectable()
export class BookingService {
  private readonly startTime: StartTimeOptions;
  private readonly listMaxRangeDays: number;

  constructor(
    private readonly dealerships: DealershipDirectory,
    private readonly workshop: WorkshopDirectory,
    private readonly catalog: ServiceCatalog,
    private readonly customers: CustomerDirectory,
    private readonly appointments: AppointmentRepository,
    private readonly clock: Clock,
    private readonly references: ReferenceGenerator,
    @Inject(APP_CONFIG) config: AppConfig,
    @Optional() private readonly outcomes: BookingOutcomes = new BookingOutcomes(),
  ) {
    this.startTime = { gridMinutes: config.sch.slotGridMinutes, maxDaysAhead: config.sch.maxDaysAhead };
    this.listMaxRangeDays = config.sch.listMaxRangeDays;
  }

  /** Dry run (BR-SCH-01…05, 07, 12, 13): never writes. Unknown ids → 404; other problems → `valid: false`. */
  async preview(request: BookingRequest): Promise<PreviewResult> {
    const context = await this.load(request, (d, s) => this.appointments.booked(d, s));
    const check = checkBooking(request, context);
    if (!check.valid) {
      const notFound = check.problems.find((p) => p.code === 'core.not_found');
      if (notFound) throw toError(notFound);
      this.outcomes.previewed(
        request.dealershipId,
        false,
        check.problems.map((p) => p.code),
      );
      return { valid: false, problems: check.problems };
    }
    this.outcomes.previewed(request.dealershipId, true, []);
    const { technician, serviceBay } = this.names(check.assignment, context);
    return { valid: true, start: check.assignment.start, end: check.assignment.end, technician, serviceBay };
  }

  /**
   * Books the appointment (BR-SCH-06, 09). Checks once outside the transaction (cheap rejections), then inside one
   * transaction: lock the chosen technician and bay (sorted advisory locks) → re-read their bookings → re-check →
   * insert appointment + event. If the automatic pick has moved to other resources by then, it retries in a fresh
   * transaction so locks are always taken in sorted order.
   */
  async confirm(request: BookingRequest, idempotencyKey?: string): Promise<AppointmentView> {
    try {
      const appointment = await this.book(request, idempotencyKey);
      this.outcomes.confirmed(request.dealershipId, appointment.id);
      return appointment;
    } catch (error) {
      this.outcomes.refused(request.dealershipId, error);
      throw error;
    }
  }

  private async book(request: BookingRequest, idempotencyKey?: string): Promise<AppointmentView> {
    // A retry whose stored response was lost (the process died after the commit, D-35): the appointment remembers
    // its key, so the retry gets that appointment back instead of a second booking.
    if (idempotencyKey) {
      const earlier = await this.appointments.findByIdempotencyKey(idempotencyKey);
      if (earlier) return this.replay(earlier, request, idempotencyKey);
    }
    const context = await this.load(request, (d, s) => this.appointments.booked(d, s));
    let check = checkBooking(request, context);

    for (let attempt = 1; ; attempt++) {
      if (!check.valid) throw toError(notFoundFirst(check.problems));
      const chosen: Assignment = check.assignment;
      const outcome = await this.tryInsert(request, context, chosen, idempotencyKey);
      if (outcome.kind === 'created') return (await this.describe([outcome.appointment]))[0]!;
      if (outcome.kind === 'rejected') throw toError(notFoundFirst(outcome.problems));
      check = outcome.next;
      // Nothing free any more: say why (e.g. no_technician_free for an automatic pick, BR-SCH-04/05).
      if (!check.valid) throw toError(notFoundFirst(check.problems));
      // Still something free, but every attempt lost the race to another booking: a conflict the client may retry.
      if (attempt >= MAX_CONFIRM_ATTEMPTS) {
        throw new DomainError('sch.resource_unavailable', await this.suggestionParams(request, context));
      }
    }
  }

  async get(id: string): Promise<AppointmentView> {
    const appointment = await this.appointments.findById(id);
    if (!appointment) throw new NotFoundError('appointment', id);
    return (await this.describe([appointment]))[0]!;
  }

  /** Appointments of a dealership starting in `[from, to)`, by start then id (D-26). */
  async list(query: ListAppointments): Promise<Page<AppointmentView>> {
    const from = query.from ?? this.clock.now();
    const to = query.to ?? new Date(from.getTime() + this.listMaxRangeDays * DAY);
    if (to.getTime() <= from.getTime()) {
      throw new InvalidInputError([{ field: 'to', rule: 'min', message: 'to must be after from' }]);
    }
    if (to.getTime() - from.getTime() > this.listMaxRangeDays * DAY) {
      throw new InvalidInputError([
        { field: 'to', rule: 'max', message: `to may be at most ${this.listMaxRangeDays} days after from` },
      ]);
    }
    const after = decodeCursor(query.cursor, listCursor);
    const rows = await this.appointments.list({
      dealershipId: query.dealershipId,
      from,
      to,
      status: query.status,
      take: query.limit + 1,
      after: after && { start: new Date(after.start), id: after.id },
    });
    const pageRows = rows.slice(0, query.limit);
    const last = pageRows.at(-1);
    return {
      items: await this.describe(pageRows),
      page: {
        limit: query.limit,
        next: rows.length > query.limit && last ? encodeCursor({ start: last.start.toISOString(), id: last.id }) : null,
      },
    };
  }

  /** BR-SCH-11, 14: confirmed → cancelled, with a reason, before the start; frees technician and bay at once. */
  async cancel(id: string, reason: string): Promise<AppointmentView> {
    const now = this.clock.now();
    const cancelled = await this.appointments.inTransaction(async (tx) => {
      const appointment = await tx.findForUpdate(id);
      if (!appointment) throw new NotFoundError('appointment', id);
      const problem = cancelProblem(appointment, now);
      if (problem) throw toError(problem);
      return tx.cancel(id, reason, now, [appointmentCancelled(appointment, reason, now)]);
    });
    this.outcomes.cancelled(cancelled.dealershipId, cancelled.id);
    return (await this.describe([cancelled]))[0]!;
  }

  /** The appointment an earlier confirm with this key created; the same key for another booking is refused. */
  private async replay(earlier: Appointment, request: BookingRequest, key: string): Promise<AppointmentView> {
    const same =
      earlier.dealershipId === request.dealershipId &&
      earlier.customerId === request.customerId &&
      earlier.vehicleId === request.vehicleId &&
      earlier.serviceTypeId === request.serviceTypeId &&
      earlier.start.getTime() === request.start.getTime() &&
      (request.technicianId === undefined || earlier.technicianId === request.technicianId) &&
      (request.serviceBayId === undefined || earlier.serviceBayId === request.serviceBayId);
    if (!same) throw new DomainError('core.idempotency_key_reused', { key });
    return (await this.describe([earlier]))[0]!;
  }

  private async tryInsert(
    request: BookingRequest,
    context: BookingContext,
    chosen: Assignment,
    idempotencyKey?: string,
  ): Promise<
    | { kind: 'created'; appointment: Appointment }
    | { kind: 'rejected'; problems: BookingProblem[] }
    | { kind: 'moved'; next: ReturnType<typeof checkBooking> }
  > {
    try {
      return await this.appointments.inTransaction(async (tx) => {
        await tx.lockResources([chosen.technicianId, chosen.serviceBayId]);
        const booked = await tx.booked(request.dealershipId, chosen);
        const recheck = checkBooking(request, { ...context, booked });
        if (!recheck.valid) return { kind: 'rejected' as const, problems: recheck.problems };
        const same =
          recheck.assignment.technicianId === chosen.technicianId &&
          recheck.assignment.serviceBayId === chosen.serviceBayId;
        if (!same) return { kind: 'moved' as const, next: recheck };

        const appointment = {
          id: uuidv7(),
          reference: this.references.next(),
          dealershipId: request.dealershipId,
          customerId: request.customerId,
          vehicleId: request.vehicleId,
          serviceTypeId: request.serviceTypeId,
          technicianId: chosen.technicianId,
          serviceBayId: chosen.serviceBayId,
          start: chosen.start,
          end: chosen.end,
        };
        const created = await tx.insert({ ...appointment, idempotencyKey }, [
          appointmentConfirmed(appointment, this.clock.now()),
        ]);
        return { kind: 'created' as const, appointment: created };
      });
    } catch (error) {
      // Two retries of one lost response raced (D-35): the other one booked; answer with its appointment.
      if (error instanceof IdempotencyKeyTakenError) {
        const winner = await this.appointments.findByIdempotencyKey(error.key);
        if (winner) return { kind: 'created', appointment: winner };
      }
      // The exclusion constraint caught what the lock should have prevented: treat it like a lost race.
      if (!(error instanceof SlotTakenError)) throw error;
      const fresh = await this.appointments.booked(request.dealershipId, chosen);
      return { kind: 'moved', next: checkBooking(request, { ...context, booked: fresh }) };
    }
  }

  /** `sch.resource_unavailable` params with a same-start suggestion when one exists (BR-SCH-09). */
  private async suggestionParams(request: BookingRequest, context: BookingContext): Promise<Record<string, unknown>> {
    const slot = slotFor(request.start, context.serviceType!.durationMinutes);
    const booked = await this.appointments.booked(request.dealershipId, slot);
    const auto = checkBooking({ ...request, technicianId: undefined, serviceBayId: undefined }, { ...context, booked });
    if (!auto.valid) return {};
    const { technicianId, serviceBayId, start, end } = auto.assignment;
    return { suggestion: { technicianId, serviceBayId, start: start.toISOString(), end: end.toISOString() } };
  }

  private async load(
    request: BookingRequest,
    bookedIn: (dealershipId: string, slot: Slot) => Promise<BookedSlot[]>,
  ): Promise<BookingContext> {
    const [dealership, serviceType, customerExists, vehicle, requestedTechnician, requestedServiceBay] =
      await Promise.all([
        this.dealerships.get(request.dealershipId),
        this.catalog.serviceType(request.serviceTypeId),
        this.customers.customerExists(request.customerId),
        this.customers.vehicle(request.vehicleId),
        request.technicianId === undefined ? undefined : this.workshop.technician(request.technicianId),
        request.serviceBayId === undefined ? undefined : this.workshop.serviceBay(request.serviceBayId),
      ]);
    const [qualifiedTechnicians, serviceBays, booked] =
      dealership && serviceType
        ? await Promise.all([
            this.workshop.qualifiedTechnicians(dealership.id, serviceType.requiredSkillCode),
            this.workshop.serviceBays(dealership.id),
            bookedIn(dealership.id, slotFor(request.start, serviceType.durationMinutes)),
          ])
        : [[], [], []];
    return {
      now: this.clock.now(),
      options: this.startTime,
      dealership,
      serviceType,
      customerExists,
      vehicle,
      qualifiedTechnicians,
      serviceBays,
      ...(requestedTechnician === undefined ? {} : { requestedTechnician }),
      ...(requestedServiceBay === undefined ? {} : { requestedServiceBay }),
      booked,
    };
  }

  private names(assignment: Assignment, context: BookingContext): { technician: Named; serviceBay: Named } {
    const technician = [...context.qualifiedTechnicians, context.requestedTechnician].find(
      (t) => t?.id === assignment.technicianId,
    )!;
    const serviceBay = [...context.serviceBays, context.requestedServiceBay].find(
      (b) => b?.id === assignment.serviceBayId,
    )!;
    return {
      technician: { id: technician.id, name: technician.name },
      serviceBay: { id: serviceBay.id, name: serviceBay.name },
    };
  }

  /**
   * Adds names from the owner modules with one batch call per kind, whatever the page size (no lookup per row).
   * Dealerships go one by one: a list is for one dealership, and each lookup is cached by dlr.
   */
  private async describe(appointments: Appointment[]): Promise<AppointmentView[]> {
    if (!appointments.length) return [];
    const ids = <K extends keyof Appointment>(key: K) => [...new Set(appointments.map((a) => a[key] as string))];
    const byId = <T extends { id: string }>(rows: T[]) => new Map(rows.map((r) => [r.id, r]));
    const [dealerships, serviceTypes, technicians, serviceBays] = await Promise.all([
      Promise.all(ids('dealershipId').map((id) => this.dealerships.get(id))).then((ds) =>
        byId(ds.filter((d): d is NonNullable<typeof d> => d !== null)),
      ),
      this.catalog.serviceTypesByIds(ids('serviceTypeId')).then(byId),
      this.workshop.techniciansByIds(ids('technicianId')).then(byId),
      this.workshop.serviceBaysByIds(ids('serviceBayId')).then(byId),
    ]);
    const unknown = (id: string): Named => ({ id, name: '(unknown)' });

    return appointments.map((a) => {
      const [d, s, t, b] = [
        dealerships.get(a.dealershipId),
        serviceTypes.get(a.serviceTypeId),
        technicians.get(a.technicianId),
        serviceBays.get(a.serviceBayId),
      ];
      return {
        ...a,
        dealership: d ? { id: d.id, name: d.name } : unknown(a.dealershipId),
        serviceType: s
          ? { id: s.id, name: s.name, durationMinutes: s.durationMinutes }
          : { ...unknown(a.serviceTypeId), durationMinutes: (a.end.getTime() - a.start.getTime()) / 60_000 },
        technician: t ? { id: t.id, name: t.name } : unknown(a.technicianId),
        serviceBay: b ? { id: b.id, name: b.name } : unknown(a.serviceBayId),
      };
    });
  }
}
