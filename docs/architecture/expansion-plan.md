# Expansion Plan: Unified Service Scheduler

How the scheduler grows from one service to a platform used by thousands of dealerships.
Each change happens **when a trigger is reached**, not in advance. Release 1 is built so every step below is an addition, not a rewrite.

## 1. Growth assumptions

| # | Assumption |
|---|---|
| A1 | Dealerships grow from tens (pilot) to **20,000+** across several countries and time zones. |
| A2 | A dealership books on average **40 appointments a day**; the busiest hour carries about **10×** the average rate. |
| A3 | Each booking is preceded by about **20 availability previews** (customers try times before confirming). |
| A4 | Every booking stays inside **one dealership**: no appointment uses a technician or bay of another dealership. |
| A5 | New booking channels arrive: customer web/app, call centre, OEM portals, vehicle telematics (car reports a fault → suggests a booking). |
| A6 | New capabilities follow: loan cars, parts reservation, multi-step jobs (several technicians in sequence), recurring maintenance plans, deposits and payments. |
| A7 | Other systems (dealer management, sales, parts, CRM) want booking events in near real time. |
| A8 | Several teams work on the platform; each needs to ship without coordinating every release with the others. |
| A9 | Customer data falls under GDPR and similar laws in each country (data residency, erasure). |

A4 is the key one: the **dealership is the natural partition key**. Locks, data, caches and events can all be split by dealership without cross-partition transactions.

## 2. Capacity estimates

| Phase | Dealerships | Bookings / day | Peak writes / s | Peak previews / s | Appointment data / year |
|---|---|---|---|---|---|
| 0 · Pilot (release 1) | 50 | 2,000 | < 1 | 5 | < 1 GB |
| 1 · One country | 500 | 20,000 | 3 | 50 | ~7 GB |
| 2 · Several countries | 5,000 | 200,000 | 25 | 500 | ~73 GB |
| 3 · Global | 20,000+ | 800,000+ | 100 | 2,000 | ~300 GB |

Worked out from A1–A3: bookings/day = dealerships × 40; peak writes/s = bookings/day ÷ 86,400 × 10; previews = writes × 20; about 1 KB per appointment row with indexes.
**Reading:** write volume stays small even at phase 3; one well-indexed PostgreSQL primary handles it. The pressure comes from **availability reads**, **lock contention inside busy dealerships**, **data growth**, **number of teams** and **regulation**, not from raw booking writes.

## 3. Phases and triggers

### Phase 0: Release 1 (this repository)
Modular monolith (`scheduler-api` + `scheduler-worker`), one PostgreSQL, transactional outbox, ports for EventBus / JobQueue / Cache with in-memory defaults and Kafka / RabbitMQ / Redis adapters switched on by config.
Built in now so later phases are additions:
- Every table and query carries `dealership_id`; every lock and cache key is scoped by dealership.
- Master data lives in its own modules (`dlr` dealership, `wks` workshop, `cat` catalog, `cus` customer), separate from `sch` scheduling; foreign keys across modules only in allowed directions (dropped on a split, D-24), references are ids.
- Module boundaries are enforced by lint; `sch` reaches master data only through ports it declares, so an owner module can move out without touching booking logic.
- Events are versioned (`sch.appointment.confirmed` v1) and carry ids, not personal data.
- Idempotency keys on create; at-least-once delivery with consumer de-duplication.
- Stateless API processes; all state in PostgreSQL (or Redis when configured).

### Phase 1: One country, 500 dealerships
| Trigger | Change |
|---|---|
| p95 preview latency > 300 ms, or DB CPU > 60% at peak | Turn on Redis cache for reference data; add a **read replica** for lists and previews; previews read the replica, confirm always re-checks on the primary. |
| More than one API instance | Run ≥ 3 stateless API pods behind a load balancer, autoscaled on CPU and p95 latency; Kafka and RabbitMQ on (not in-memory).  Each instance needs its own Snowflake worker id (`SNOWFLAKE_WORKER_ID`, D-36): from the pod ordinal (StatefulSet) or leased from a table at start-up; the unique index on `reference` turns a mistake into a failed insert, never a duplicate. |
| Real customers | Authentication (OIDC; staff and customer roles), per-dealership authorization, rate limits per client, audit log of booking changes. Customers list **only their own** appointments: the customer id comes from the verified JWT (`sub` or a customer-id claim), never from the request (`GET /v1/sch/appointments` gets a customer filter set by the server); listing a whole dealership needs a staff role for that dealership. The demo list in HubWeb is replaced by this. |
| Ops on call | SLOs: booking success ≥ 99.9%, p95 confirm < 1 s; alerts on error budget burn, outbox lag, conflict rate. OpenTelemetry tracing end to end. |
| Notifications needed | Real e-mail/SMS sender consuming the notification job; reminders (24 h / 2 h before) as delayed jobs. |
| Staff manage master data (write APIs), or records must be removable | **Soft delete** (see below). |

**Soft delete (phase 1).** Release 1 never deletes: master data is read-only, dealerships, technicians, bays and service types can only be deactivated (`is_active`), customers and vehicles have no flag, and appointments are cancelled, not deleted. Hard deletes would also break history, because appointments keep pointing at their technician, bay, customer and vehicle (`ON DELETE RESTRICT`, D-24). Once staff can edit master data:
- Each deletable table gets `deleted_at` and `deleted_by` (which also answers *who* and *when*, which `is_active` cannot); `is_active` stays for "paused, may come back". A `DELETE` endpoint per resource sets `deleted_at`; it is idempotent and answers `204` again for an already deleted record.
- Every repository reads through one default filter `deleted_at IS NULL`, in the module's `data/` layer, with one test per repository that a deleted row is not returned. Reading a deleted record by id gives `404`; an appointment that refers to one still shows it (history stays readable).
- Unique keys apply to live rows only: partial unique indexes `WHERE deleted_at IS NULL` (a dealership code or a VIN can be used again).
- Booking treats a deleted technician, bay or service type like an inactive one, as it already does today: the automatic pick lists active ones only, and a requested inactive one is refused with `422 core.value_not_allowed`. Deleting a technician or bay with future confirmed appointments is refused (`409 core.status_change_not_allowed`) until they are moved or cancelled.
- Each delete writes an outbox event (`wks.technician.deleted`, …), so other systems and the local copies of phase 2 follow.
- A purge job removes soft-deleted rows only after the retention period and only when nothing refers to them any more; appointments are never purged, only archived with their partition (phase 2).
- **Erasure is not soft delete**: a GDPR erasure request (A9) anonymises the customer's personal data in `cus` (name, contact, VIN) and emits `cus.customer.erased`; the customer and vehicle ids stay, so appointments and statistics stay consistent. A soft-deleted customer still holds personal data, so it never counts as erased.

### Phase 2: Several countries, 5,000 dealerships
| Trigger | Change |
|---|---|
| Second country onboarded | **Multi-tenancy**: tenant = dealer group; PostgreSQL row-level security on `tenant_id`; tenant context set per request and per transaction. Time zones already stored per dealership. |
| Availability previews dominate DB load | **Availability read model**: the worker consumes booking events and keeps a per-dealership, per-day free-capacity table (or Redis bitmaps per technician/bay in 15-minute steps). Previews read it; confirm still checks the source of truth with row locks and the exclusion constraint. |
| `sch_appointment` > ~50 M rows, or slow vacuum | **Partition** appointments by month on `start_at`; archive partitions older than the retention period to cheap storage. Prune the outbox after delivery + 7 days. |
| Busy dealerships queue on the same rows | Lock at the narrowest scope (technician + bay rows, not dealership); retry once on lock timeout; publish conflict metrics per dealership. |
| A second team owns a new capability (loan cars, parts) | New Nx module with its own tables and public API; talks to `sch` through events or a port. Every module keeps the one-prefix rule (folder, route, table, error, event). Team ownership via CODEOWNERS on module folders. |
| Partners integrate (OEM portals, DMS) | Public partner API behind an API gateway: client keys bound to dealership scopes, quotas, webhooks fed from the outbox events. Contract tests against the OpenAPI document. |
| Master data moves to the real source systems (DMS, CRM, HR, catalogue) | First drop the module's cross-module foreign keys (D-24). Then each `sch` port gets a new adapter: either an API client of the source system, or a **local copy** kept up to date from the source system's events (`vehicle.updated`, `technician.updated`). The local copy holds only what booking needs (ids, skills, dealership, duration), so booking never waits on another system. The in-house master-data modules are retired. |
| Data residency demanded | Deploy one stack per region (EU, NA, APAC); a dealership lives in exactly one region; a global directory routes requests by dealership. |

### Phase 3: Global, 20,000+ dealerships
| Trigger | Change |
|---|---|
| One regional primary near its limits (writes, storage, connections) | **Shard by dealership** within a region (Citus, or several PostgreSQL clusters with a dealership → shard map). A4 guarantees no booking spans shards. |
| A module needs its own scaling or release cycle | **Extract the service** (strangler pattern): the module already has its own tables, public API and events; **drop its cross-module foreign keys** (the architecture test lists them), move it to its own deployable and database; the old in-process port becomes an HTTP/gRPC client. Candidates first: notifications, availability read model. |
| Cross-system reporting | Change-data-capture (Debezium) or Kafka topics into a data warehouse; reporting never queries the booking database. |
| Event consumers multiply | Schema registry with compatibility checks; topics partitioned by `dealershipId` so per-dealership ordering holds; dead-letter topics and replay tooling. |
| Smarter scheduling | Assignment strategy becomes a pluggable policy: load balancing, technician preference, skill level, parts availability, multi-step jobs; offline optimization suggests better slots. |

## 4. Target architecture (phase 3, one region)

```mermaid
flowchart LR
  subgraph Clients
    W[Customer web/app] ; S[Staff app] ; P[Partners / OEM]
  end
  W & S & P --> GW[API gateway<br/>auth, quotas, routing by dealership]
  GW --> API[scheduler-api pods<br/>stateless, autoscaled]
  API -->|preview| RM[(Availability read model<br/>Redis / replica)]
  API -->|confirm: lock + check + insert| DB[(PostgreSQL shards<br/>by dealership, partitioned by month)]
  DB -->|outbox| RL[Outbox relay]
  RL --> K[[Kafka<br/>topics keyed by dealershipId]]
  K --> AV[Availability projector] --> RM
  K --> NT[Notification service] --> MQ[[RabbitMQ<br/>delayed jobs]] --> SND[E-mail / SMS / push]
  K --> INT[Integrations: DMS, CRM, parts, webhooks]
  K --> DW[(Data warehouse)]
```

## 5. What never changes
1. **PostgreSQL is the source of truth for bookings.** Caches and read models only speed up previews; confirm always checks the primary under a row lock, backed by the exclusion constraint.
2. **One dealership, one partition.** No transaction crosses dealerships.
3. **Events come from the outbox**, written in the same transaction as the change.
4. **Contracts are additive** inside `/v1` and event v1; breaking changes get a new version and a deprecation window.
5. **No personal data in events, logs or caches**: ids only; lookups go to the owning service.

## 6. Risks and mitigations
| Risk | Mitigation |
|---|---|
| Read model shows a slot that was just taken | Expected; confirm re-checks and returns `409` with a new suggestion. Measure the stale-preview rate. |
| Outbox relay falls behind | Alert on outbox lag; relay scales out with `FOR UPDATE SKIP LOCKED`; consumers are idempotent. |
| Hot dealership (very large site) | Lock scope is per technician and bay, not per dealership; can move to its own shard. |
| Soft-deleted rows leak into results (a forgotten filter) | One default filter per repository in `data/`, a test per repository, and a lint rule against raw queries on deletable tables outside it. |
| Too early extraction into services | Extract only on a trigger from §3; the module boundary is enforced from day one so waiting costs nothing. |
| Regional outage | Multi-AZ PostgreSQL with point-in-time recovery; target RPO ≤ 5 min, RTO ≤ 1 h; runbooks tested quarterly. |
| Cost growth | Partition archiving, outbox pruning, autoscaling down off-peak, per-tenant usage metrics. |

## 7. Open questions for the product owner
1. Can one booking ever use resources from two dealerships (shared body shop, mobile technicians)? If yes, A4 and the sharding plan change.
2. Is overbooking or a waitlist wanted for busy dealerships?
3. Should customers hold a slot for a few minutes while paying a deposit (needs temporary holds with expiry)?
4. Which regions need data residency first?
