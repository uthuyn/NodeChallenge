/** Typed calls of the booking API, tagged by name so results are per endpoint, not per URL. */
import http, { type RefinedResponse } from 'k6/http';
import { check } from 'k6';
import { Counter } from 'k6/metrics';

export const BASE = __ENV.BASE_URL ?? 'http://localhost:3000';

// Business answers are not failures: 409 (taken, nobody free) and 422 (outside the rules) are expected under load.
// Everything else (5xx, a 400 from this script, a timeout) counts in http_req_failed.
http.setResponseCallback(http.expectedStatuses(200, 201, 409, 422));

export const confirmed = new Counter('booking_confirmed');
export const conflicts = new Counter('booking_conflict');
export const replays = new Counter('idempotent_replay');
export const invalidPreviews = new Counter('preview_invalid');
export const cancelled = new Counter('booking_cancelled');

const JSON_HEADERS = { 'Content-Type': 'application/json' };

export interface BookingRequest {
  dealershipId: string;
  customerId: string;
  vehicleId: string;
  serviceTypeId: string;
  start: string;
  technicianId?: string;
  serviceBayId?: string;
}

export interface Preview {
  valid: boolean;
  preview: { technician: { id: string }; serviceBay: { id: string } } | null;
  problems: Array<{ code: string }>;
}

type Res = RefinedResponse<'text'>;
const json = <T>(r: Res): T => JSON.parse(r.body as string) as T;

export function get(path: string, name: string): Res {
  const r = http.get(`${BASE}${path}`, { tags: { name } });
  check(r, { [`${name} 200`]: (x) => x.status === 200 });
  return r;
}

export function getJson<T>(path: string, name: string): T {
  return json<T>(get(path, name));
}

export function preview(body: BookingRequest): Preview | null {
  const r = http.post(`${BASE}/v1/sch/appointments:preview`, JSON.stringify(body), {
    headers: JSON_HEADERS,
    tags: { name: 'preview' },
  });
  if (!check(r, { 'preview 200': (x) => x.status === 200 })) return null;
  const p = json<Preview>(r);
  if (!p.valid) invalidPreviews.add(1, { code: p.problems[0]?.code ?? 'none' });
  return p;
}

/** Confirm; returns the status and the appointment id on 201. Conflicts are counted by error code. */
export function confirm(body: BookingRequest, key: string, name = 'confirm'): { status: number; id?: string } {
  const r = http.post(`${BASE}/v1/sch/appointments`, JSON.stringify(body), {
    headers: { ...JSON_HEADERS, 'Idempotency-Key': key },
    tags: { name },
  });
  check(r, { [`${name} 201 or 409`]: (x) => x.status === 201 || x.status === 409 });
  if (r.status === 201) {
    if (r.headers['Idempotent-Replayed'] === 'true') replays.add(1);
    else confirmed.add(1);
    return { status: 201, id: json<{ id: string }>(r).id };
  }
  if (r.status === 409) conflicts.add(1, { code: json<{ code: string }>(r).code });
  return { status: r.status };
}

export function cancel(id: string): void {
  const r = http.post(`${BASE}/v1/sch/appointments/${id}:cancel`, JSON.stringify({ reason: 'Load test' }), {
    headers: JSON_HEADERS,
    tags: { name: 'cancel' },
  });
  if (check(r, { 'cancel 200': (x) => x.status === 200 })) cancelled.add(1);
}

/** Random version-4 UUID (the Idempotency-Key must be a UUID). */
export function uuid(): string {
  const hex = Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16));
  hex[12] = '4';
  hex[16] = ((parseInt(hex[16]!, 16) & 0x3) | 0x8).toString(16);
  const s = hex.join('');
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20)}`;
}
