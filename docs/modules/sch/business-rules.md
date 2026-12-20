# Business Rules: Scheduling (`sch`)

Every rule has a stable id `BR-SCH-nn`. Each rule has at least one automated test with the id in its name
(for example `it('BR-SCH-04 rejects a technician who is busy in the slot')`), so a reviewer can trace any rule to its test with one search.

Source column: **K1–K3** = the three core requirements of the challenge, **A** = an assumption made to fill a gap (see [system design §3](../../architecture/system-design.md#3-assumptions)).

## Terms
| Term | Meaning |
|---|---|
| Appointment | A confirmed booking of one vehicle for one service type at one dealership, using one technician and one service bay for `[start, end)`. |
| Slot | The time range `[start, end)` an appointment occupies. Half-open: it includes `start` and excludes `end`. |
| Qualified technician | A technician of the same dealership who has the skill the service type requires. |
| Free | A technician or bay is free for a slot when no **confirmed** appointment of theirs overlaps it. Cancelled appointments never block. |
| Overlap | Slots `a` and `b` overlap when `a.start < b.end` and `b.start < a.end`. |
| Preview | A dry run of a booking: runs every rule, changes nothing. |
| Confirm | Creates the appointment: runs every rule again inside a transaction. |

## Rules

| Id | Rule | Source | When broken |
|---|---|---|---|
| **BR-SCH-01** | The end time is computed by the server: `end = start + serviceType.durationMinutes`. Clients never send `end`. | K1, A | – (computed) |
| **BR-SCH-02** | The whole slot lies inside the dealership's opening hours for that weekday, evaluated in the **dealership's time zone**. A slot may end exactly at closing time. A closed day has no opening hours. | A | `422 sch.outside_opening_hours` |
| **BR-SCH-03** | The technician must belong to the dealership and have the skill required by the service type. If the dealership has no technician with that skill at all, booking is impossible. | K2 | `409 sch.no_qualified_technician`; a requested `technicianId` that is not qualified → `422 core.value_not_allowed` |
| **BR-SCH-04** | The technician is free for the **entire** slot. | K2 | Preview: problem `sch.no_technician_free` (automatic pick) or `sch.resource_unavailable` (requested technician). Confirm: `409 sch.resource_unavailable` |
| **BR-SCH-05** | A service bay of the same dealership is free for the **entire** slot. Any bay fits any service type. | K2, A | Preview: problem `sch.no_service_bay_free` (automatic pick) or `sch.resource_unavailable` (requested bay). Confirm: `409 sch.resource_unavailable` |
| **BR-SCH-06** | Technician and bay are reserved **together or not at all**: one transaction creates the appointment with both, or nothing is written. | K2, K3 | – (transaction) |
| **BR-SCH-07** | Automatic pick, in the preview and in conflict suggestions: the first free qualified technician and the first free bay, each ordered by id. The same input on the same data always gives the same result. Confirm never picks (D-41). | A | – |
| **BR-SCH-08** | Back-to-back appointments are allowed: an appointment ending at 10:00 does not block one starting at 10:00 (half-open slots). | A | – |
| **BR-SCH-09** | Confirm requires the technician and bay from the preview (without them: `400 core.invalid_input`, D-41) and checks availability again under a lock (references and time once before it, D-44), because the slot may have been taken after the preview. It never swaps the pair. If the technician or bay was taken, the response is a conflict that carries a new suggestion for the **same start time** (other free technician/bay), or no suggestion if none is free. | K2 | `409 sch.resource_unavailable` with `params.suggestion` |
| **BR-SCH-10** | Confirm requires an `Idempotency-Key` header. Repeating a request with the same key and the same body returns the first response (same appointment, same status code). The same key with a different body is rejected. Keys are kept 24 hours. When confirm finds its technician or bay taken by a confirmed appointment with exactly its own values, that is its own earlier booking and it is returned (`201`), so a retry whose stored response was lost, or the same booking sent again with a new key, never books twice (D-42). | A | missing key → `400 core.invalid_input` (field `Idempotency-Key`, rule `required`); different body → `409 core.idempotency_key_reused`; first request still running → `409 core.idempotency_request_in_progress` |
| **BR-SCH-11** | An appointment is either `confirmed` or `cancelled`. Only `confirmed → cancelled` is allowed, with a reason. Cancelling frees the technician and the bay at once. | K3, A | `409 core.status_change_not_allowed` |
| **BR-SCH-12** | The references in a booking must fit together: the dealership, customer, vehicle and service type exist; the vehicle belongs to the customer; a requested technician or bay belongs to the dealership. | K1, K3 | unknown id → `404 core.not_found`; mismatch → `422 core.value_not_allowed` |
| **BR-SCH-13** | The start time is in the future (server clock) and at most 90 days ahead. Start times are on a 15-minute grid (`:00`, `:15`, `:30`, `:45`). | A | `422 sch.start_time_not_allowed` with `params.reason` = `in_past` \| `too_far_ahead` \| `not_on_grid` |
| **BR-SCH-14** | An appointment that has already started cannot be cancelled. | A | `422 sch.appointment_already_started` |
| **BR-SCH-15** | Confirming an appointment and cancelling one each publish exactly one event (`sch.appointment.confirmed`, `sch.appointment.cancelled`), written to the outbox in the same transaction as the change. Events carry ids only, no personal data. | A | – |
| **BR-SCH-16** | A vehicle has no other confirmed appointment overlapping the slot, at any bay or dealership (half-open ranges: back-to-back is allowed). Checked again under the lock on confirm, and enforced by the database (D-43). | K3 | Preview: problem `sch.vehicle_already_booked`. Confirm: `409 sch.vehicle_already_booked` (no suggestion) |

## Preview vs confirm
| | Preview `POST /v1/sch/appointments:preview` | Confirm `POST /v1/sch/appointments` |
|---|---|---|
| Rules run | BR-SCH-01…05, 07, 12, 13 | all |
| Changes data | never | yes, in one transaction |
| Booking not possible | `200` with `valid: false` and `problems[]` (each problem has an error `code`) | `409` / `422` error |
| Input format wrong | `400 core.invalid_input` | `400 core.invalid_input` |
| Unknown id | `404 core.not_found` | `404 core.not_found` |

## State machine of an appointment

```mermaid
stateDiagram-v2
  [*] --> confirmed : confirm (BR-SCH-01…10, 12, 13)
  confirmed --> cancelled : cancel with reason (BR-SCH-11, 14)
  cancelled --> [*]
```

`cancelled` is terminal. Rescheduling is done as cancel + new booking in release 1 (a `:reschedule` command is future work).
