import { DATABASE_WORKER_ID, decodeSnowflake, formatReference, parseReference } from '@plt/ids';
import pg from 'pg';
import { v7 as uuidv7 } from 'uuid';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { booking, confirm, type Harness, NOW, pinned, preview, startHarness } from './world.js';

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => h?.close());

/** Each test books on its own day so tests do not see each other's appointments. */
const day = (d: number, time = '09:00') => `2027-01-${String(d).padStart(2, '0')}T${time}:00.000Z`;

describe('preview → confirm → read → cancel', () => {
  it('BR-SCH-01 BR-SCH-07 preview proposes the first free technician and bay and computes the end', async () => {
    const res = await preview(h.app, booking(h.world, day(5)));
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      valid: true,
      preview: {
        start: day(5),
        end: day(5, '10:30'),
        technician: { id: h.world.technicians[0] },
        serviceBay: { id: h.world.bays[0], name: 'Bay 1' },
      },
      problems: [],
    });
    expect(await h.prisma.schAppointment.count()).toBe(0); // a preview never writes
  });

  it('BR-SCH-06 BR-SCH-15 confirm books both resources and writes one event, ids only', async () => {
    const proposal = (await preview(h.app, booking(h.world, day(6)))).json().preview;
    const res = await confirm(
      h.app,
      booking(h.world, day(6), { technicianId: proposal.technician.id, serviceBayId: proposal.serviceBay.id }),
    );
    expect(res.statusCode).toBe(201);
    const body = res.json();
    expect(res.headers.location).toBe(`/v1/sch/appointments/${body.id}`);
    expect(body).toMatchObject({
      status: 'confirmed',
      start: day(6),
      end: day(6, '10:30'),
      technician: { id: h.world.technicians[0] },
      serviceBay: { id: h.world.bays[0] },
      serviceType: { id: h.world.fullServiceId, durationMinutes: 90 },
      customerId: h.world.customers[0],
      vehicleId: h.world.vehicles[0],
      cancelReason: null,
      version: 1,
    });

    const events = await h.prisma.pltOutbox.findMany({ where: { aggregateId: body.id } });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      type: 'sch.appointment.confirmed',
      typeVersion: 1,
      partitionKey: h.world.dealershipId,
    });
    expect(events[0]!.payload).toEqual({
      eventId: events[0]!.id,
      type: 'sch.appointment.confirmed',
      version: 1,
      occurredAt: new Date(NOW).toISOString(),
      appointmentId: body.id,
      dealershipId: h.world.dealershipId,
      customerId: h.world.customers[0],
      vehicleId: h.world.vehicles[0],
      serviceTypeId: h.world.fullServiceId,
      technicianId: h.world.technicians[0],
      serviceBayId: h.world.bays[0],
      start: day(6),
      end: day(6, '10:30'),
    });

    const read = await h.app.inject({ method: 'GET', url: res.headers.location as string });
    expect(read.statusCode).toBe(200);
    expect(read.json()).toEqual(body);
  });

  it('BR-SCH-04 BR-SCH-07 the preview skips a busy technician and bay; when all are busy it says which', async () => {
    /** The real flow (D-41): preview, then confirm the previewed pair. */
    const book = async (start: string, n: 0 | 1) => {
      const who = { customerId: h.world.customers[n], vehicleId: h.world.vehicles[n] }; // one car each (BR-SCH-16)
      const p = (await preview(h.app, booking(h.world, start, who))).json().preview;
      return confirm(
        h.app,
        pinned(h.world, start, { ...who, technicianId: p.technician.id, serviceBayId: p.serviceBay.id }),
      );
    };
    const first = await book(day(7), 0);
    const second = await book(day(7, '09:30'), 1);
    expect(first.json()).toMatchObject({
      technician: { id: h.world.technicians[0] },
      serviceBay: { id: h.world.bays[0] },
    });
    expect(second.json()).toMatchObject({
      technician: { id: h.world.technicians[1] },
      serviceBay: { id: h.world.bays[1] },
    });

    const third = { customerId: h.world.customers[2], vehicleId: h.world.vehicles[2] };
    const asPreview = (await preview(h.app, booking(h.world, day(7, '10:00'), third))).json();
    expect(asPreview.valid).toBe(false);
    expect(asPreview.problems.map((p: { code: string }) => p.code)).toEqual([
      'sch.no_technician_free',
      'sch.no_service_bay_free',
    ]);
    expect(asPreview.problems[0].message).toBe('No qualified technician is free at this time.');
    // Confirming a busy pair anyway: a conflict without a suggestion, because nothing is free (BR-SCH-09).
    const busy = await confirm(h.app, pinned(h.world, day(7, '10:00'), third));
    expect(busy.statusCode).toBe(409);
    expect(busy.json()).toMatchObject({ code: 'sch.resource_unavailable' });
    expect(busy.json().params.suggestion).toBeUndefined();
  });

  it('BR-SCH-05 a free technician does not help when every bay is busy', async () => {
    // Tyre-only technician 3 cannot do a full service, so book both bays with technicians 1 and 2, then preview.
    const pair = (n: 0 | 1) => ({
      technicianId: h.world.technicians[n],
      serviceBayId: h.world.bays[n],
      customerId: h.world.customers[n],
      vehicleId: h.world.vehicles[n],
    });
    expect((await confirm(h.app, pinned(h.world, day(8), pair(0)))).statusCode).toBe(201);
    expect((await confirm(h.app, pinned(h.world, day(8), pair(1)))).statusCode).toBe(201);
    const third = { customerId: h.world.customers[2], vehicleId: h.world.vehicles[2] };
    const asPreview = (await preview(h.app, booking(h.world, day(8), third))).json();
    expect(asPreview.valid).toBe(false);
    expect(asPreview.problems.map((p: { code: string }) => p.code)).toContain('sch.no_service_bay_free');
  });

  it('BR-SCH-16 one vehicle cannot be in two appointments at once, at another bay or another dealership', async () => {
    expect((await confirm(h.app, pinned(h.world, day(23)))).statusCode).toBe(201); // vehicle 1, 09:00–10:30
    const otherPair = { technicianId: h.world.technicians[1], serviceBayId: h.world.bays[1] };

    const asPreview = (await preview(h.app, booking(h.world, day(23, '09:30')))).json();
    expect(asPreview).toMatchObject({ valid: false, problems: [{ code: 'sch.vehicle_already_booked' }] });
    const again = await confirm(h.app, pinned(h.world, day(23, '09:30'), otherPair));
    expect(again.statusCode).toBe(409);
    expect(again.json()).toMatchObject({
      code: 'sch.vehicle_already_booked',
      params: { vehicleId: h.world.vehicles[0], start: day(23), end: day(23, '10:30') },
    });
    expect(again.json().params.suggestion).toBeUndefined();

    const elsewhere = await confirm(
      h.app,
      pinned(h.world, day(23), {
        dealershipId: h.world.otherDealershipId,
        technicianId: h.world.otherDealershipTechnicianId,
        serviceBayId: h.world.otherDealershipBayId,
      }),
    );
    expect(elsewhere.statusCode).toBe(409);
    expect(elsewhere.json()).toMatchObject({ code: 'sch.vehicle_already_booked' });

    // Back-to-back is fine (BR-SCH-08).
    expect((await confirm(h.app, pinned(h.world, day(23, '10:30'), otherPair))).statusCode).toBe(201);
  });

  it('BR-SCH-09 confirm requires the technician and bay from the preview (D-41)', async () => {
    const res = await confirm(h.app, booking(h.world, day(9)));
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ code: 'core.invalid_input' });
    expect(res.json().details).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: 'technicianId' }),
        expect.objectContaining({ field: 'serviceBayId' }),
      ]),
    );
    expect(await h.prisma.schAppointment.count({ where: { startAt: new Date(day(9)) } })).toBe(0);
  });

  it('BR-SCH-08 back-to-back appointments on one technician and bay are allowed', async () => {
    const ids = { technicianId: h.world.technicians[0], serviceBayId: h.world.bays[0] };
    expect((await confirm(h.app, pinned(h.world, day(11, '09:00'), ids))).statusCode).toBe(201);
    expect((await confirm(h.app, pinned(h.world, day(11, '10:30'), ids))).statusCode).toBe(201);
  });

  it('BR-SCH-09 a slot taken after the preview gives 409 resource_unavailable with a same-start suggestion', async () => {
    const proposal = (await preview(h.app, booking(h.world, day(12)))).json().preview;
    const chosen = { technicianId: proposal.technician.id, serviceBayId: proposal.serviceBay.id };
    // Someone else confirms the same technician and bay first.
    const other = { customerId: h.world.customers[1], vehicleId: h.world.vehicles[1] };
    expect((await confirm(h.app, pinned(h.world, day(12), { ...chosen, ...other }))).statusCode).toBe(201);

    const late = await confirm(h.app, pinned(h.world, day(12), chosen));
    expect(late.statusCode).toBe(409);
    expect(late.json()).toMatchObject({
      code: 'sch.resource_unavailable',
      params: {
        technicianId: h.world.technicians[0],
        serviceBayId: h.world.bays[0],
        suggestion: {
          technicianId: h.world.technicians[1],
          serviceBayId: h.world.bays[1],
          start: day(12),
          end: day(12, '10:30'),
        },
      },
    });
  });

  it('BR-SCH-11 cancel frees the slot at once and writes one event; cancelling twice is not allowed', async () => {
    const ids = { technicianId: h.world.technicians[0], serviceBayId: h.world.bays[0] };
    const booked = (await confirm(h.app, pinned(h.world, day(13), ids))).json();
    const cancel = (id: string, reason = 'Customer called to cancel') =>
      h.app.inject({ method: 'POST', url: `/v1/sch/appointments/${id}:cancel`, payload: { reason } });

    const res = await cancel(booked.id);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      status: 'cancelled',
      cancelReason: 'Customer called to cancel',
      cancelledAt: new Date(NOW).toISOString(),
      version: 2,
    });
    const events = await h.prisma.pltOutbox.findMany({ where: { aggregateId: booked.id }, orderBy: { id: 'asc' } });
    expect(events.map((e) => e.type)).toEqual(['sch.appointment.confirmed', 'sch.appointment.cancelled']);
    expect(events[1]!.payload).toMatchObject({ appointmentId: booked.id, reason: 'Customer called to cancel' });

    expect((await confirm(h.app, pinned(h.world, day(13), ids))).statusCode).toBe(201);

    const again = await cancel(booked.id);
    expect(again.statusCode).toBe(409);
    expect(again.json()).toMatchObject({
      code: 'core.status_change_not_allowed',
      params: { resource: 'appointment', from: 'cancelled', to: 'cancelled' },
    });
    expect((await cancel(uuidv7())).statusCode).toBe(404);
  });

  it('BR-SCH-14 an appointment that has started cannot be cancelled', async () => {
    const booked = (await confirm(h.app, pinned(h.world, day(14)))).json();
    h.clock.set(day(14, '09:15'));
    try {
      const res = await h.app.inject({
        method: 'POST',
        url: `/v1/sch/appointments/${booked.id}:cancel`,
        payload: { reason: 'Too late' },
      });
      expect(res.statusCode).toBe(422);
      expect(res.json()).toMatchObject({
        code: 'sch.appointment_already_started',
        params: { appointmentId: booked.id },
      });
    } finally {
      h.clock.set(NOW);
    }
  });

  it('lists a dealership calendar by start, with keyset paging, and filters by status', async () => {
    const all = await h.app.inject({
      method: 'GET',
      url: `/v1/sch/appointments?dealershipId=${h.world.dealershipId}&from=${day(5)}&to=${day(20)}&limit=2`,
    });
    expect(all.statusCode).toBe(200);
    const first = all.json();
    expect(first.items).toHaveLength(2);
    expect(first.page.next).toEqual(expect.any(String));

    const seen: string[] = first.items.map((a: { start: string }) => a.start);
    let next: string | null = first.page.next;
    while (next) {
      const page = (
        await h.app.inject({
          method: 'GET',
          url: `/v1/sch/appointments?dealershipId=${h.world.dealershipId}&from=${day(5)}&to=${day(20)}&limit=2&cursor=${next}`,
        })
      ).json();
      seen.push(...page.items.map((a: { start: string }) => a.start));
      next = page.page.next;
    }
    expect(seen).toEqual([...seen].sort());
    expect(seen.length).toBe(
      await h.prisma.schAppointment.count({
        where: { dealershipId: h.world.dealershipId, startAt: { gte: new Date(day(5)), lt: new Date(day(20)) } },
      }),
    );

    const cancelled = (
      await h.app.inject({
        method: 'GET',
        url: `/v1/sch/appointments?dealershipId=${h.world.dealershipId}&from=${day(5)}&to=${day(20)}&status=cancelled`,
      })
    ).json();
    expect(cancelled.items.length).toBeGreaterThan(0);
    expect(cancelled.items.every((a: { status: string }) => a.status === 'cancelled')).toBe(true);
  });
});

describe('rejected bookings', () => {
  /** Confirms `body` with technician 1 and bay 1 unless it names its own (D-41). */
  const expectProblem = async (body: object, status: number, code: string, params?: object) => {
    const res = await confirm(h.app, { technicianId: h.world.technicians[0], serviceBayId: h.world.bays[0], ...body });
    expect(res.statusCode, res.body).toBe(status);
    expect(res.json()).toMatchObject({ code, ...(params ? { params } : {}) });
    expect(res.headers['content-type']).toContain('application/problem+json');
  };

  it('BR-SCH-02 outside opening hours, also on a closed day', async () => {
    await expectProblem(booking(h.world, day(5, '17:00')), 422, 'sch.outside_opening_hours');
    await expectProblem(booking(h.world, day(10, '10:00')), 422, 'sch.outside_opening_hours'); // Sunday
  });

  it('BR-SCH-03 nobody at the dealership has the skill (a preview problem; no pair to confirm)', async () => {
    const asPreview = (await preview(h.app, booking(h.world, day(5), { serviceTypeId: h.world.evCheckId }))).json();
    expect(asPreview).toMatchObject({
      valid: false,
      preview: null,
      problems: [
        {
          code: 'sch.no_qualified_technician',
          params: { dealershipId: h.world.dealershipId, skillCode: 'ev_high_voltage' },
        },
      ],
    });
  });

  it('BR-SCH-03 a requested technician without the skill', async () => {
    await expectProblem(
      booking(h.world, day(5), { technicianId: h.world.technicians[2] }),
      422,
      'core.value_not_allowed',
      { field: 'technicianId', reason: 'not_qualified' },
    );
  });

  it('BR-SCH-12 references must exist and fit together', async () => {
    await expectProblem(booking(h.world, day(5), { dealershipId: uuidv7() }), 404, 'core.not_found', {
      resource: 'dealership',
    });
    await expectProblem(booking(h.world, day(5), { vehicleId: h.world.vehicles[1] }), 422, 'core.value_not_allowed', {
      field: 'vehicleId',
      reason: 'not_owned_by_customer',
    });
    await expectProblem(
      booking(h.world, day(5), { technicianId: h.world.otherDealershipTechnicianId }),
      422,
      'core.value_not_allowed',
      { field: 'technicianId', reason: 'other_dealership' },
    );
    const unknownInPreview = await preview(h.app, booking(h.world, day(5), { customerId: uuidv7() }));
    expect(unknownInPreview.statusCode).toBe(404);
  });

  it('BR-SCH-13 start in the past, too far ahead or off the grid', async () => {
    await expectProblem(booking(h.world, '2027-01-04T05:00:00Z'), 422, 'sch.start_time_not_allowed', {
      reason: 'in_past',
    });
    await expectProblem(booking(h.world, '2027-06-01T09:00:00Z'), 422, 'sch.start_time_not_allowed', {
      reason: 'too_far_ahead',
    });
    await expectProblem(booking(h.world, day(5, '09:10')), 422, 'sch.start_time_not_allowed', {
      reason: 'not_on_grid',
    });
  });

  it('malformed input is 400 core.invalid_input with field details', async () => {
    const res = await confirm(h.app, { ...booking(h.world, 'tomorrow'), dealershipId: 'nope', end: day(5, '10:30') });
    expect(res.statusCode).toBe(400);
    expect(res.json().details).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: 'dealershipId', rule: 'format' }),
        expect.objectContaining({ field: 'start', rule: 'format' }),
        expect.objectContaining({ field: 'end', rule: 'unknown_field' }),
      ]),
    );
    const list = await h.app.inject({
      method: 'GET',
      url: `/v1/sch/appointments?dealershipId=${h.world.dealershipId}&from=${day(1)}&to=2027-03-01T00:00:00Z`,
    });
    expect(list.statusCode).toBe(400);
    expect(list.json().details).toEqual([expect.objectContaining({ field: 'to', rule: 'max' })]);
    expect((await h.app.inject({ method: 'GET', url: `/v1/sch/appointments/${uuidv7()}` })).statusCode).toBe(404);
  });
});

describe('D-36 booking reference', () => {
  it('each booking gets a Snowflake reference from the API worker, unique; D-46 shown as 12 Base32 characters', async () => {
    const a = (await confirm(h.app, pinned(h.world, day(25)))).json();
    const b = (await confirm(h.app, pinned(h.world, day(26)))).json();
    for (const x of [a, b])
      expect(x.reference).toMatch(/^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/);
    // Same millisecond on the test clock: unique, but the random start may wrap, so not ordered.
    expect(b.reference).not.toBe(a.reference);
    // Made by this API process (worker 0) at booking time; the database default uses worker 1023.
    expect(decodeSnowflake(parseReference(a.reference))).toMatchObject({ at: new Date(NOW), workerId: 0 });
    const row = await h.prisma.schAppointment.findUniqueOrThrow({ where: { id: a.id } });
    expect(formatReference(row.reference)).toBe(a.reference);
    // Read back, listed and replayed with the same reference.
    expect((await h.app.inject({ method: 'GET', url: `/v1/sch/appointments/${a.id}` })).json().reference).toBe(
      a.reference,
    );
  });

  it('rows inserted without one get a reference from the database, on the reserved worker id 1023', async () => {
    const row = await h.prisma.schAppointment.findFirstOrThrow();
    const copy = await h.prisma.schAppointment.create({
      data: {
        ...row,
        id: uuidv7(),
        reference: undefined,
        startAt: new Date(day(27, '13:00')),
        endAt: new Date(day(27, '14:30')),
      },
    });
    expect(copy.reference).not.toBe(row.reference);
    expect(decodeSnowflake(copy.reference)).toMatchObject({ workerId: DATABASE_WORKER_ID });
  });
});

describe('BR-SCH-10 idempotency', () => {
  it('BR-SCH-10 the same key and body replays the first response and books once', async () => {
    const key = uuidv7();
    const body = pinned(h.world, day(15));
    const first = await confirm(h.app, body, key);
    const again = await confirm(h.app, { ...body }, key);
    expect(first.statusCode).toBe(201);
    expect(again.statusCode).toBe(201);
    expect(again.json()).toEqual(first.json());
    expect(again.headers.location).toBe(first.headers.location);
    expect(again.headers['idempotent-replayed']).toBe('true');
    expect(await h.prisma.schAppointment.count({ where: { startAt: new Date(day(15)) } })).toBe(1);
  });

  it('BR-SCH-10 the same key with a different body is rejected', async () => {
    const key = uuidv7();
    await confirm(h.app, pinned(h.world, day(18)), key);
    const res = await confirm(h.app, pinned(h.world, day(18, '11:00')), key);
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ code: 'core.idempotency_key_reused', params: { key } });
  });

  it('BR-SCH-10 the key is required and must be a UUID', async () => {
    const missing = await h.app.inject({
      method: 'POST',
      url: '/v1/sch/appointments',
      payload: pinned(h.world, day(19)),
    });
    expect(missing.statusCode).toBe(400);
    expect(missing.json().details).toEqual([expect.objectContaining({ field: 'Idempotency-Key', rule: 'required' })]);
    const bad = await confirm(h.app, pinned(h.world, day(19)), 'abc');
    expect(bad.json().details).toEqual([expect.objectContaining({ field: 'Idempotency-Key', rule: 'format' })]);
  });

  it('BR-SCH-10 a retry after the stored response was lost gets the same appointment and books nothing (D-42)', async () => {
    const key = uuidv7();
    const body = pinned(h.world, day(21));
    const first = await confirm(h.app, body, key);
    expect(first.statusCode).toBe(201);
    // The process died after the booking committed, before the response was stored: no replayable answer is left.
    await h.prisma.pltIdempotencyKey.deleteMany({ where: { key } });

    const retry = await confirm(h.app, body, key);
    expect(retry.statusCode).toBe(201);
    expect(retry.json().id).toBe(first.json().id);
    expect(retry.headers.location).toBe(first.headers.location);
    expect(await h.prisma.schAppointment.count({ where: { startAt: new Date(day(21)) } })).toBe(1);
    expect(await h.prisma.pltOutbox.count({ where: { aggregateId: first.json().id } })).toBe(1); // one event only
  });

  it('BR-SCH-10 the same booking sent again with a new key gets the same appointment (two tabs, D-42)', async () => {
    const body = pinned(h.world, day(22));
    const first = await confirm(h.app, body, uuidv7());
    const second = await confirm(h.app, body, uuidv7());
    expect(first.statusCode).toBe(201);
    expect(second.statusCode).toBe(201);
    expect(second.json().id).toBe(first.json().id);
    expect(await h.prisma.schAppointment.count({ where: { startAt: new Date(day(22)) } })).toBe(1);
    expect(await h.prisma.pltOutbox.count({ where: { aggregateId: first.json().id } })).toBe(1);

    // Another customer on the same technician and bay is a real conflict, not a replay.
    const other = await confirm(
      h.app,
      pinned(h.world, day(22), { customerId: h.world.customers[1], vehicleId: h.world.vehicles[1] }),
    );
    expect(other.statusCode).toBe(409);
    expect(other.json()).toMatchObject({ code: 'sch.resource_unavailable' });
  });

  it('BR-SCH-10 a failed request releases its key, so the retry runs again (D-25)', async () => {
    const key = uuidv7();
    const body = pinned(h.world, day(19, '17:00')); // ends after closing
    const first = await confirm(h.app, body, key);
    expect(first.statusCode).toBe(422);
    const retry = await confirm(h.app, body, key);
    expect(retry.statusCode).toBe(422);
    expect(retry.headers['idempotent-replayed']).toBeUndefined();
    expect(await h.prisma.pltIdempotencyKey.count({ where: { key } })).toBe(0);
  });
});

describe('BR-SCH-06 all or nothing', () => {
  it('BR-SCH-06 BR-SCH-15 if the event cannot be written, the appointment is not written either', async () => {
    // The fault is injected as the schema owner: the API's role (hub_app, D-40) may not create triggers.
    const owner = new pg.Client({ connectionString: h.db.url });
    await owner.connect();
    await owner.query(`
      CREATE FUNCTION test_fail_outbox() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'outbox unavailable (test)'; END $$`);
    await owner.query(
      'CREATE TRIGGER test_fail_outbox BEFORE INSERT ON plt_outbox FOR EACH ROW EXECUTE FUNCTION test_fail_outbox()',
    );
    try {
      const before = await h.prisma.schAppointment.count();
      const res = await confirm(h.app, pinned(h.world, day(20)));
      expect(res.statusCode).toBe(500);
      expect(res.json()).toMatchObject({ code: 'core.unexpected_error' });
      expect(await h.prisma.schAppointment.count()).toBe(before);
    } finally {
      await owner.query('DROP TRIGGER test_fail_outbox ON plt_outbox');
      await owner.query('DROP FUNCTION test_fail_outbox()');
      await owner.end();
    }
  });
});
