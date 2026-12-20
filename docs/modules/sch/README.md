# `sch` · Scheduling

| | |
|---|---|
| Layer | workflow |
| Code | `HubCore/libs/modules/sch/` (`@mod/sch`) |
| Status | release 1 |
| Stands in for | the workshop booking system that replaces manual booking |
| Business rules | [business-rules.md](business-rules.md) (BR-SCH-01 … 15) |

## Purpose
Books service appointments: checks that a qualified technician and a service bay are both free for the whole service, proposes them (preview), stores the appointment (confirm) and cancels it. Publishes booking events.
**Not** responsible for: dealerships, technicians, bays, service types, customers or vehicles (read through ports from `dlr`, `wks`, `cat`, `cus`); sending messages (it only enqueues a notification job).

## Data
### `sch_appointment`
| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, UUIDv7 |
| reference | bigint | no | unique; booking reference for people, a Snowflake id (41 bits ms since 2026-01-01 UTC, 10 bits worker, 12 bits sequence starting at a random value each millisecond). Made by the API (`@plt/ids`, worker `SNOWFLAKE_WORKER_ID` 0–1022); default `sch_next_reference()` (worker 1023) for the seed, tests and the backfill (D-36). Sent and shown as Crockford Base32 in groups of four, e.g. `3S4H-C2G0-016J` (D-46) |
| dealership_id | uuid | no | FK `dlr_dealership` (cross-module, `RESTRICT`, D-24) |
| customer_id | uuid | no | FK `cus_customer` (cross-module, `RESTRICT`, D-24) |
| vehicle_id | uuid | no | FK `cus_vehicle` (cross-module, `RESTRICT`, D-24) |
| service_type_id | uuid | no | FK `cat_service_type` (cross-module, `RESTRICT`, D-24) |
| technician_id | uuid | no | FK `wks_technician` (cross-module, `RESTRICT`, D-24) |
| service_bay_id | uuid | no | FK `wks_service_bay` (cross-module, `RESTRICT`, D-24) |
| start_at | timestamptz | no | UTC |
| end_at | timestamptz | no | UTC; `start_at + duration` (BR-SCH-01) |
| status | text | no | `confirmed` \| `cancelled` |
| cancel_reason | varchar(250) | yes | required when cancelled |
| cancelled_at | timestamptz | yes | |
| created_at / updated_at | timestamptz | no | |
| version | int | no | starts at 1 |

Constraints and indexes:
- `CHECK (end_at > start_at)`; `CHECK (status IN ('confirmed','cancelled'))`; `CHECK (status = 'confirmed' OR cancel_reason IS NOT NULL)`.
- `EXCLUDE USING gist (technician_id WITH =, tstzrange(start_at, end_at, '[)') WITH &&) WHERE (status = 'confirmed')` (extension `btree_gist`).
- Same exclusion constraint on `service_bay_id`, and on `vehicle_id` (BR-SCH-16, D-43).
- GiST index `(dealership_id, tstzrange(start_at, end_at, '[)')) WHERE status = 'confirmed'` for the bookings read of preview and confirm (`&&`, D-45).
- Index `(dealership_id, start_at, id)` for calendar lists and keyset paging; indexes on the other foreign-key columns.
- The foreign keys are a safety net: booking still checks every reference through the ports (BR-SCH-12).

## Public API (`index.ts`)
| Export | Kind | Used by |
|---|---|---|
| `SchModule` | Nest module | apps |
| `BookingService` | service (preview, confirm, get, list, cancel) | apps, seeds, future channels |
| `APPOINTMENT_CONFIRMED`, `APPOINTMENT_CANCELLED` | event type names | consumers |
| `AppointmentConfirmedV1`, `AppointmentCancelledV1` | event payload types | consumers (worker, future `ntf`) |

## Ports
Declared in `domain/ports/`; release 1 binds them in the app to the owner modules' public services (in-process). When an owner moves out, only the adapter changes.

| Port | Methods | Bound to |
|---|---|---|
| `DealershipDirectory` | `get(dealershipId) → { id, name, timeZone, openingHours }` | `dlr` |
| `WorkshopDirectory` | `qualifiedTechnicians(dealershipId, skillCode) → Technician[]` (active, ordered by id); `serviceBays(dealershipId) → Bay[]` (active, ordered by id); `technician(id)`, `serviceBay(id)`; `techniciansByIds(ids)`, `serviceBaysByIds(ids)` (batch: names for a page of appointments in one call per kind, no lookup per row) | `wks` |
| `ServiceCatalog` | `serviceType(id) → { id, name, durationMinutes, requiredSkillCode, isActive }`; `serviceTypesByIds(ids)` (batch for lists) | `cat` |
| `CustomerDirectory` | `customerExists(customerId) → boolean`; `vehicle(vehicleId) → { vehicleId, customerId } \| null` (ids only; two questions so booking can tell an unknown id, 404, from a vehicle of another customer, 422: BR-SCH-12) | `cus` |

## HTTP API
Contract with full schemas: Scalar at `/docs`. All bodies are JSON; unknown fields are rejected.

| Method | Path | Request | Response | Success | Errors |
|---|---|---|---|---|---|
| POST | `/v1/sch/appointments:preview` | `{ dealershipId, customerId, vehicleId, serviceTypeId, start, technicianId?, serviceBayId? }` | `{ valid, preview: { start, end, technician, serviceBay } \| null, problems: [{ code, message, params }] }` | 200 | 400 `core.invalid_input`, 404 `core.not_found` (booking problems are `200` with `valid: false`) |
| POST | `/v1/sch/appointments` | same as preview, but `technicianId` and `serviceBayId` are **required** (the preview's pair, D-41); header `Idempotency-Key` (UUID) required | `Appointment` + `Location` (a repeat with the same key and body replays it with `Idempotent-Replayed: true`, D-25) | 201 | 400 `core.invalid_input`; 404 `core.not_found`; 409 `sch.resource_unavailable`, `sch.vehicle_already_booked`, `core.idempotency_key_reused`, `core.idempotency_request_in_progress`; 422 `sch.outside_opening_hours`, `sch.start_time_not_allowed`, `core.value_not_allowed` |
| GET | `/v1/sch/appointments/{id}` | – | `Appointment` | 200 | 404 `core.not_found` |
| GET | `/v1/sch/appointments` | query `dealershipId` (required), `from` (default now), `to` (default `from` + 31 days; at most 31 days after `from`; appointments **starting** in `[from, to)`, D-26), `status`, `limit`, `cursor` | `{ items: Appointment[], page: { limit, next } }` ordered by `start` | 200 | 400 `core.invalid_input` |
| POST | `/v1/sch/appointments/{id}:cancel` | `{ reason }` (1–250 chars) | `Appointment` | 200 | 400 `core.invalid_input`; 404 `core.not_found`; 409 `core.status_change_not_allowed`; 422 `sch.appointment_already_started` |

`Appointment`:
```json
{
  "id": "…", "status": "confirmed",
  "start": "2027-01-12T09:00:00Z", "end": "2027-01-12T10:30:00Z",
  "dealership": { "id": "…", "name": "…" },
  "serviceType": { "id": "…", "name": "Full service", "durationMinutes": 90 },
  "technician": { "id": "…", "name": "…" },
  "serviceBay": { "id": "…", "name": "Bay 2" },
  "customerId": "…", "vehicleId": "…",
  "cancelReason": null, "cancelledAt": null,
  "version": 1, "createdAt": "…", "updatedAt": "…"
}
```
Customer and vehicle are returned as ids only: personal data stays in `cus`; clients fetch it from `/v1/cus/...` when needed.

## Events
| Event | Version | When | Payload (ids only) |
|---|---|---|---|
| `sch.appointment.confirmed` | 1 | appointment created | `eventId, occurredAt, appointmentId, dealershipId, customerId, vehicleId, serviceTypeId, technicianId, serviceBayId, start, end` |
| `sch.appointment.cancelled` | 1 | appointment cancelled | `eventId, occurredAt, appointmentId, dealershipId, technicianId, serviceBayId, start, end, reason` |

Consumes: its own events. `NotifyCustomerHandler` (`src/handlers/`, consumer group `sch.notify-customer`) enqueues the `sch.notify-customer` job with job id = event id; the job is de-duplicated by that id and, in release 1, logs ids only (no personal data). Runs only in the process that does background work (D-27).

## Business rules
See [business-rules.md](business-rules.md): terms, BR-SCH-01 … 15, preview vs confirm, state machine.

## Errors
| Code | HTTP | Params | Message | Rule |
|---|---|---|---|---|
| `sch.outside_opening_hours` | 422 | `dealershipId`, `start`, `end`, `openingHours` | The appointment must be inside the dealership's opening hours. | BR-SCH-02 |
| `sch.start_time_not_allowed` | 422 | `reason` (`in_past` \| `too_far_ahead` \| `not_on_grid`), `start` | This start time cannot be booked ({reason}). | BR-SCH-13 |
| `sch.no_qualified_technician` | 409 | `dealershipId`, `skillCode` | No technician at this dealership can do this service. | BR-SCH-03 (preview problem) |
| `sch.no_technician_free` | 409 | `dealershipId`, `start`, `end` | No qualified technician is free at this time. | BR-SCH-04 (preview problem) |
| `sch.no_service_bay_free` | 409 | `dealershipId`, `start`, `end` | No service bay is free at this time. | BR-SCH-05 (preview problem) |
| `sch.resource_unavailable` | 409 | `technicianId?`, `serviceBayId?`, `suggestion?` | The technician or service bay was booked by someone else. | BR-SCH-04, 05, 09 |
| `sch.vehicle_already_booked` | 409 | `vehicleId`, `start`, `end` (the existing appointment) | This vehicle already has an appointment at this time. | BR-SCH-16 |
| `sch.appointment_already_started` | 422 | `appointmentId`, `start` | An appointment that has started cannot be cancelled. | BR-SCH-14 |

Generic codes used: `core.invalid_input`, `core.not_found`, `core.status_change_not_allowed`, `core.idempotency_key_reused`, `core.idempotency_request_in_progress`, `core.value_not_allowed` ([errors.md](../../architecture/errors.md)).

## Configuration
| Key | Default | Meaning |
|---|---|---|
| `SCH_SLOT_GRID_MINUTES` | 15 | Start times must be on this grid (BR-SCH-13) |
| `SCH_MAX_DAYS_AHEAD` | 90 | Furthest bookable start (BR-SCH-13) |
| `SCH_LIST_MAX_RANGE_DAYS` | 31 | Largest `from`–`to` range of the list endpoint |

## Metrics
`sch_bookings_total{outcome}` (`confirmed`, `replayed`, `conflict`, `rejected`), `sch_booking_conflicts_total`, `sch_preview_total{valid}`, `sch_cancellations_total`.

## Seed data
Three demo appointments in Berlin (`BER-01`) on the first Tuesday at least two days after seeding, at 09:00 UTC: a full service for an engine technician and a tyre change for a tyre technician in a second bay, so a full-service preview at 09:00 answers `sch.no_technician_free` and one at 10:30 is valid; plus one cancelled oil change at 13:00 UTC. `seedAppointments` writes only `sch_appointment`, from the ids the other modules' seeds return; times are inside opening hours and on the grid, and the exclusion constraints still reject overlaps. Seeded rows emit no events.

## Open questions
See [project/decisions.md](../../project/decisions.md#open-questions-product-owner) Q-1 … Q-5.
