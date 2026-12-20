import { http, HttpResponse } from 'msw';
import { getServiceTypeListMockHandler } from '@/lib/api/generated/endpoints/catalog-cat/catalog-cat.msw';
import {
  getCustomerListMockHandler,
  getCustomerVehiclesMockHandler,
} from '@/lib/api/generated/endpoints/customers-cus/customers-cus.msw';
import { getDealershipListMockHandler } from '@/lib/api/generated/endpoints/dealerships-dlr/dealerships-dlr.msw';
import {
  getAppointmentListMockHandler,
  getAppointmentPreviewMockHandler,
} from '@/lib/api/generated/endpoints/scheduling-sch/scheduling-sch.msw';
import type {
  Appointment,
  AppointmentConfirmBody,
  BookingPreview,
  CustomerSummary,
  Dealership,
  ServiceType,
  Vehicle,
} from '@/lib/api/generated/model';
import type { Problem } from '@/lib/api/http';

/**
 * A small deterministic world for `pnpm dev:mock` and the tests, served through the **generated** MSW handlers so
 * the shapes follow the OpenAPI contract (a contract change breaks this file at compile time). Rules kept: one
 * technician per dealership, EV work only in Berlin, a slot taken once is gone.
 */
const HOURS: Dealership['openingHours'] = {
  mon: { open: '08:00', close: '18:00' },
  tue: { open: '08:00', close: '18:00' },
  wed: { open: '08:00', close: '18:00' },
  thu: { open: '08:00', close: '18:00' },
  fri: { open: '08:00', close: '18:00' },
  sat: { open: '09:00', close: '13:00' },
  sun: null,
};

export const DEALERSHIPS: Dealership[] = [
  {
    id: '019b0000-0000-7000-8000-000000000001',
    code: 'BER-01',
    name: 'Hub Motors Berlin',
    timeZone: 'Europe/Berlin',
    openingHours: HOURS,
    isActive: true,
  },
  {
    id: '019b0000-0000-7000-8000-000000000002',
    code: 'NYC-01',
    name: 'Hub Motors New York',
    timeZone: 'America/New_York',
    openingHours: HOURS,
    isActive: true,
  },
];

export const SERVICE_TYPES: ServiceType[] = [
  {
    id: '019b0000-0000-7000-8000-000000000011',
    code: 'oil_change',
    name: 'Oil change',
    durationMinutes: 45,
    requiredSkillCode: 'general',
  },
  {
    id: '019b0000-0000-7000-8000-000000000012',
    code: 'full_service',
    name: 'Full service',
    durationMinutes: 180,
    requiredSkillCode: 'engine',
  },
  {
    id: '019b0000-0000-7000-8000-000000000013',
    code: 'ev_battery_check',
    name: 'EV battery check',
    durationMinutes: 60,
    requiredSkillCode: 'ev',
  },
];

export const CUSTOMERS: CustomerSummary[] = [
  { id: '019b0000-0000-7000-8000-000000000021', name: 'Alex Example' },
  { id: '019b0000-0000-7000-8000-000000000022', name: 'Sam Sample' },
];

export const VEHICLES: Record<string, Vehicle[]> = {
  [CUSTOMERS[0]!.id]: [
    {
      id: '019b0000-0000-7000-8000-000000000031',
      make: 'Volkswagen',
      model: 'Golf',
      year: 2021,
      registration: 'B-HM 1021',
      vinLast4: '4821',
    },
    {
      id: '019b0000-0000-7000-8000-000000000032',
      make: 'Tesla',
      model: 'Model 3',
      year: 2023,
      registration: null,
      vinLast4: '9935',
    },
  ],
  [CUSTOMERS[1]!.id]: [
    {
      id: '019b0000-0000-7000-8000-000000000033',
      make: 'Ford',
      model: 'Focus',
      year: 2019,
      registration: 'NY 4471',
      vinLast4: '1177',
    },
  ],
};

const TEAM: Record<string, { technician: { id: string; name: string }; bays: Array<{ id: string; name: string }> }> = {
  [DEALERSHIPS[0]!.id]: {
    technician: { id: '019b0000-0000-7000-8000-000000000041', name: 'Robin Berlin' },
    bays: [
      { id: '019b0000-0000-7000-8000-000000000051', name: 'Bay 1' },
      { id: '019b0000-0000-7000-8000-000000000052', name: 'Bay 2' },
    ],
  },
  [DEALERSHIPS[1]!.id]: {
    technician: { id: '019b0000-0000-7000-8000-000000000042', name: 'Jordan York' },
    bays: [{ id: '019b0000-0000-7000-8000-000000000053', name: 'Bay A' }],
  },
};

/** A reference like the API's: a Snowflake (D-36, ms since 2026-01-01 UTC, worker 0) in Base32 (D-46). */
const snowflake = () => {
  let id = (BigInt(Date.now() - Date.UTC(2026, 0, 1)) << 22n) | BigInt(Math.floor(Math.random() * 4096));
  let text = '';
  do {
    text = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'[Number(id % 32n)]! + text;
    id /= 32n;
  } while (id > 0n);
  return text.match(/.{1,4}/g)!.join('-');
};

const problem = (status: number, code: string, message: string, params: Record<string, unknown> = {}) =>
  HttpResponse.json<Problem>(
    { code, message, params, traceId: `mock-${code}` },
    { status, headers: { 'content-type': 'application/problem+json' } },
  );

export interface Scenario {
  handlers: ReturnType<typeof http.post>[];
  /** Confirm requests seen, with their Idempotency-Key. */
  confirms: Array<{ key: string | null; body: AppointmentConfirmBody }>;
  /** Mark a dealership's slot as taken (e.g. "someone else booked it between preview and confirm"). */
  take: (dealershipId: string, start: string, by?: 'technician' | 'bay') => void;
  /** Hold confirm answers until the returned function is called (a slow network, for double-click tests). */
  hold: () => () => void;
}

export function createScenario(): Scenario {
  /** `${dealershipId}|${start}` → which resource is taken there. */
  const taken = new Map<string, 'technician' | 'bay'>();
  const confirms: Scenario['confirms'] = [];
  const answered = new Map<string, Appointment>();
  let gate: Promise<void> = Promise.resolve();

  // Declared, so `'code' in result` narrows (an inferred union of literals gives every member an optional `code`).
  type Refusal = { code: string; message: string };
  type Proposal = NonNullable<BookingPreview['preview']>;

  const decide = (body: { dealershipId: string; serviceTypeId: string; start: string }): Refusal | Proposal => {
    const type = SERVICE_TYPES.find((s) => s.id === body.serviceTypeId)!;
    const team = TEAM[body.dealershipId]!;
    const end = new Date(Date.parse(body.start) + type.durationMinutes * 60_000).toISOString();
    if (type.requiredSkillCode === 'ev' && body.dealershipId !== DEALERSHIPS[0]!.id) {
      return {
        code: 'sch.no_qualified_technician',
        message: 'No technician at this dealership can do this service.',
      } as const;
    }
    const hit = taken.get(`${body.dealershipId}|${body.start}`);
    if (hit === 'technician')
      return { code: 'sch.no_technician_free', message: 'No qualified technician is free at this time.' } as const;
    // A taken bay leaves the second bay (Berlin) free.
    const bay = hit === 'bay' ? team.bays[1] : team.bays[0];
    if (!bay) return { code: 'sch.no_service_bay_free', message: 'No service bay is free at this time.' } as const;
    return { start: body.start, end, technician: team.technician, serviceBay: bay };
  };

  const handlers = [
    getDealershipListMockHandler({ items: DEALERSHIPS, page: { limit: 100, next: null } }),
    getServiceTypeListMockHandler({ items: SERVICE_TYPES, page: { limit: 100, next: null } }),
    getCustomerListMockHandler({ items: CUSTOMERS, page: { limit: 100, next: null } }),
    getCustomerVehiclesMockHandler(({ params }) => ({ items: VEHICLES[params.id] ?? [] })),
    // Appointments confirmed in this session, per dealership, by start (the demo list page).
    getAppointmentListMockHandler(({ request }) => {
      const dealershipId = new URL(request.url).searchParams.get('dealershipId');
      const items = [...answered.values()]
        .filter((a) => a.dealership.id === dealershipId)
        .sort((a, b) => a.start.localeCompare(b.start));
      return { items, page: { limit: 20, next: null } };
    }),
    getAppointmentPreviewMockHandler(async ({ request }): Promise<BookingPreview> => {
      const body = await request.json();
      const result = decide(body);
      return 'code' in result
        ? { valid: false, preview: null, problems: [{ code: result.code, message: result.message, params: {} }] }
        : { valid: true, preview: result, problems: [] };
    }),
    // Confirm has error answers with their own status, so it is written by hand (typed by the generated models).
    http.post<never, AppointmentConfirmBody>('*/v1/sch/appointments', async ({ request }) => {
      const key = request.headers.get('idempotency-key');
      const body = await request.json();
      confirms.push({ key, body });
      await gate;
      if (!key) return problem(400, 'core.invalid_input', 'The request is not valid.');
      const replay = answered.get(key);
      if (replay) return HttpResponse.json(replay, { status: 201, headers: { 'idempotent-replayed': 'true' } });
      const result = decide(body);
      // Confirm books only the previewed pair (D-41): with nobody free it is a conflict without a suggestion.
      if ('code' in result)
        return problem(409, 'sch.resource_unavailable', 'The technician or service bay was booked by someone else.');
      if (body.technicianId !== result.technician.id || body.serviceBayId !== result.serviceBay.id) {
        return problem(409, 'sch.resource_unavailable', 'The technician or service bay was booked by someone else.', {
          suggestion: {
            technicianId: result.technician.id,
            serviceBayId: result.serviceBay.id,
            start: result.start,
            end: result.end,
          },
        });
      }
      taken.set(`${body.dealershipId}|${body.start}`, 'technician');
      const type = SERVICE_TYPES.find((s) => s.id === body.serviceTypeId)!;
      const dealership = DEALERSHIPS.find((d) => d.id === body.dealershipId)!;
      const now = new Date().toISOString();
      const appointment: Appointment = {
        id: `019b0000-0000-7000-8000-${String(answered.size + 1).padStart(12, '0')}`,
        reference: snowflake(),
        status: 'confirmed',
        start: result.start,
        end: result.end,
        dealership: { id: dealership.id, name: dealership.name },
        serviceType: { id: type.id, name: type.name, durationMinutes: type.durationMinutes },
        technician: result.technician,
        serviceBay: result.serviceBay,
        customerId: body.customerId,
        vehicleId: body.vehicleId,
        cancelReason: null,
        cancelledAt: null,
        version: 1,
        createdAt: now,
        updatedAt: now,
      };
      answered.set(key, appointment);
      return HttpResponse.json(appointment, {
        status: 201,
        headers: { location: `/v1/sch/appointments/${appointment.id}` },
      });
    }),
  ];

  return {
    handlers,
    confirms,
    take: (dealershipId, start, by = 'technician') => taken.set(`${dealershipId}|${start}`, by),
    hold: () => {
      let release = () => {};
      gate = new Promise<void>((resolve) => (release = resolve));
      return release;
    },
  };
}
