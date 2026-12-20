# System Design: Unified Service Scheduler

**Scenario A, domain Ownership.** A service that replaces manual workshop booking: a customer (or a service advisor) asks for a service on a vehicle at a dealership at a chosen time; the system checks that a **qualified technician** and a **service bay** are both free for the **whole** service, shows the proposal, and on confirmation stores the appointment.

| | |
|---|---|
| Implemented in full | **HubCore**: the backend (REST API, PostgreSQL, worker) |
| Client stand-in | **HubWeb**: a thin 3-step booking UI; plus the OpenAPI contract browsable in Scalar at `/docs`, cURL examples and `requests.http` |
| Related documents | [ADRs](adr/README.md) · [Conventions](conventions.md) · [Error model](errors.md) · [Expansion plan](expansion-plan.md) · [Module registry](../modules/README.md) · [Scheduling spec](../modules/sch/README.md) · [Booking rules](../modules/sch/business-rules.md) · [HubWeb](../clients/hubweb.md) · [Decisions](../project/decisions.md) · [AI log](../project/ai-log.md) |

---

## 1. Requirements

### 1.1 Functional (from the challenge)
| # | Requirement | How it is met |
|---|---|---|
| K1 | **Resource-constrained booking**: request an appointment for a vehicle, service type and dealership at a desired time. | `POST /v1/sch/appointments:preview` and `POST /v1/sch/appointments`; input validated per use case; end time computed from the service type (BR-SCH-01). |
| K2 | **Real-time availability check** of a ServiceBay **and** a qualified Technician for the **entire** duration, before confirming. | Preview runs the availability rules (BR-SCH-02…05, 07) against live data; confirm runs them again under a lock (BR-SCH-09). Overlap uses half-open ranges over the whole slot. |
| K3 | **Confirmed appointment record** associating customer, vehicle, technician and bay, persisted. | One transaction inserts `sch_appointment` with all four references and writes the outbox event (BR-SCH-06, 15); PostgreSQL exclusion constraints make a double booking impossible even if code is wrong. |

### 1.2 Quality targets
| Area | Target (release 1) |
|---|---|
| Correctness | **Zero double bookings** under concurrent confirms (proved by a test that fires parallel confirms for one slot). |
| Latency | p95 < 150 ms for preview, < 300 ms for confirm, at pilot volume (see [Expansion plan §2](expansion-plan.md#2-capacity-estimates)). |
| Reliability | Every confirm is retry-safe (idempotency key); every state change produces its event exactly once in the outbox, delivered at least once. |
| Operability | One command to run (`docker compose up`); health, readiness, metrics, structured logs with a trace id. |
| Maintainability | One prefix per module used in folder, route, table, error and event; module boundaries enforced by lint; every business rule traceable to a test. |

---

## 2. Scope
**In:** booking preview (automatic or requested technician/bay) and confirm of the previewed pair, read and list appointments, cancel, read-only master data (dealerships, technicians, bays, skills, service types, customers, vehicles), events and notification jobs, API docs, a demo UI.
**Out (with how it would be added in [expansion-plan.md](expansion-plan.md)):** authentication and permissions, multi-tenancy, editing master data, deleting records (soft delete; release 1 only deactivates master data and cancels appointments), technician shifts/leave, temporary slot holds, rescheduling as one command, "next free time" search, waitlists and overbooking, payments and deposits, localization.

---

## 3. Assumptions
The challenge leaves these open; each is a deliberate choice and is listed again in [decisions](../project/decisions.md).

| # | Assumption |
|---|---|
| AS-1 | Master data (dealerships, bays, technicians, skills, service types, customers, vehicles) exists already and is owned by other systems. Release 1 keeps a copy per module, filled by a seed script; the API only reads it. |
| AS-2 | A service type has a **fixed duration** and requires **exactly one skill**. |
| AS-3 | Technicians and bays belong to exactly one dealership. A booking never uses resources of two dealerships. |
| AS-4 | Technicians work whenever the dealership is open (no shifts, breaks or leave in release 1). |
| AS-5 | Any bay suits any service type (no lift/alignment-rig types yet). |
| AS-6 | Opening hours are weekly per dealership, in the dealership's own time zone; instants are stored and exchanged in UTC. |
| AS-7 | Start times are on a 15-minute grid, in the future and at most 90 days ahead. |
| AS-8 | The person booking has already identified the customer and vehicle (no login, no search in release 1). |
| AS-9 | When the requested resources are taken at confirm time, a suggestion for the **same start time** is enough; finding the next free time is future work. |
| AS-10 | Notifications are "send a confirmation/cancellation message"; release 1 logs them instead of sending e-mail or SMS. |
| AS-11 | The Docker images are for running and reviewing the solution, so their defaults are kept: a Debian-based Node image with the production `node_modules` (API image about 600 MB). Slimmer images and a release pipeline that builds, scans and publishes them are part of a production rollout, not of this release (D-32). |

---

## 4. Architecture

### 4.1 Context
```mermaid
flowchart LR
  Advisor([Service advisor / customer]) -->|browser| Web[HubWeb<br/>3-step booking UI]
  Dev([Developer / partner]) -->|Scalar /docs, cURL| API
  Web -->|REST JSON /v1| API[HubCore<br/>Scheduler API]
  API --> DB[(PostgreSQL)]
  API -. events .-> Bus[[Event bus<br/>Kafka or in-memory]]
  Bus -. later .-> Other[Other dealer systems<br/>DMS, CRM, notifications]
```

### 4.2 Containers
```mermaid
flowchart TB
  subgraph Client
    WEB[HubWeb<br/>Vite + React + shadcn<br/>orval client from OpenAPI]
  end

  subgraph HubCore
    direction TB
    API[scheduler-api<br/>NestJS on Fastify<br/>stateless, N instances]
    WRK[scheduler-worker<br/>outbox relay + job consumers]
  end

  DB[(PostgreSQL 18<br/>dlr_ wks_ cat_ cus_ sch_ plt_ tables)]
  REDIS[(Redis<br/>optional cache)]
  KAFKA[[Kafka<br/>optional event bus]]
  RMQ[[RabbitMQ<br/>optional job queue]]

  WEB -->|HTTPS /v1| API
  API -->|SQL, row-level transactions| DB
  API -.->|reference data cache| REDIS
  WRK -->|poll outbox FOR UPDATE SKIP LOCKED| DB
  WRK -.->|publish sch.appointment.*| KAFKA
  KAFKA -.->|consume| WRK
  WRK -.->|notify-customer job| RMQ
  RMQ -.->|consume| WRK
```
Dotted lines are **optional**: each infrastructure adapter is selected at start-up from configuration. With no `REDIS_URL`, `KAFKA_BROKERS` or `RABBITMQ_URL`, in-memory adapters are bound and the system runs on PostgreSQL alone (the API process then also runs the relay and consumers). Correctness never depends on the optional parts.

### 4.3 Modules inside HubCore (modular monolith)
```mermaid
flowchart TB
  subgraph apps[apps: composition roots]
    A1[scheduler-api]
    A2[scheduler-worker]
  end
  subgraph workflow[layer: workflow]
    SCH[sch · scheduling<br/>appointments, availability, booking]
  end
  subgraph master[layer: master data]
    DLR[dlr · dealership]
    WKS[wks · workshop<br/>technicians, bays, skills]
    CAT[cat · catalog<br/>service types]
    CUS[cus · customer<br/>customers, vehicles]
  end
  subgraph kernel[platform + integrations]
    PLT[plt · config, logging, errors, http,<br/>db, events/outbox, jobs, cache, health, api-docs]
    INT[integrations · kafka, rabbitmq, redis adapters]
  end
  A1 & A2 --> SCH & DLR & WKS & CAT & CUS & PLT & INT
  SCH -->|ports, public index.ts only| DLR & WKS & CAT & CUS
  SCH & DLR & WKS & CAT & CUS --> PLT
  INT --> PLT
```
Allowed dependencies point **down only** and are enforced by lint (`@nx/enforce-module-boundaries`, `import/no-cycle`). Master-data modules never import `sch`. A module is reached only through its public `index.ts`; deep imports fail CI.

---

## 5. Components and their roles

| Component | Role |
|---|---|
| **scheduler-api** (app) | Composition root for HTTP: wires modules, platform and the adapters chosen by config; serves `/v1/...`, `/health`, `/ready`, `/metrics`, `/docs`, `/openapi.json`. No business code. |
| **scheduler-worker** (app) | Composition root for background work: outbox relay and event/job consumers. Same code base and image as the API, different entry point, scaled separately. |
| **sch** (scheduling) | Owns `sch_appointment`. Availability rules (pure functions), booking service (preview, confirm, cancel), appointment state machine, events `sch.appointment.*`, notification handler. Declares the **ports** it needs from master data. |
| **dlr** (dealership) | Owns `dlr_dealership`: name, time zone, weekly opening hours. Read endpoints. |
| **wks** (workshop) | Owns `wks_technician`, `wks_skill`, `wks_technician_skill`, `wks_service_bay`. Answers "qualified technicians of dealership X for skill Y" and "bays of dealership X". |
| **cat** (catalog) | Owns `cat_service_type`: name, duration, required skill code. |
| **cus** (customer) | Owns `cus_customer` and `cus_vehicle`. The only module that holds personal data. |
| **plt** (platform) | Technical kernel, no business rules: typed config (Zod), logging (pino), error model and global filter, request id, idempotency, paging, CORS, Prisma client and transaction helper, outbox writer and relay, `EventBus` / `JobQueue` / `Cache` ports with in-memory adapters, health and metrics, OpenAPI + Scalar. |
| **integrations** | Adapters behind the platform ports: Kafka (`EventBus`), RabbitMQ (`JobQueue`), Redis (`Cache`). |
| **HubWeb** | Thin client: three steps (details → time and availability → confirm). Typed client and MSW mocks generated from the OpenAPI document. |

### 5.1 Inside a module
Every module has the same shape (`api/` → `domain/` → `data/`, plus `ports/`, `events/`, `handlers/`, `jobs/`); see [conventions §2](conventions.md#2-module-shape). Each module's tables, endpoints, ports, events and error codes are specified in its own folder under [docs/modules](../modules/README.md).

---

## 6. Data model

Each module owns its tables (prefix = module). **Foreign keys between modules are kept while all modules share one database** (D-24): only in the allowed directions, `ON DELETE RESTRICT`, and dropped when a module moves to its own database. The code does not rely on them: references are still checked through the ports, and no module queries another module's tables.

```mermaid
erDiagram
  dlr_dealership {
    uuid id PK
    string name
    string time_zone "IANA, e.g. Europe/London"
    jsonb opening_hours "mon..sun: open/close HH:mm or null"
  }
  wks_service_bay {
    uuid id PK
    uuid dealership_id "FK dlr_dealership"
    string name
    bool is_active
  }
  wks_technician {
    uuid id PK
    uuid dealership_id "FK dlr_dealership"
    string name
    bool is_active
  }
  wks_skill {
    uuid id PK
    string code UK
    string name
  }
  wks_technician_skill {
    uuid technician_id FK
    uuid skill_id FK
  }
  cat_service_type {
    uuid id PK
    string code UK
    string name
    int duration_minutes
    string required_skill_code "ref wks_skill.code (code only)"
  }
  cus_customer {
    uuid id PK
    string name
    string email
    string phone
  }
  cus_vehicle {
    uuid id PK
    uuid customer_id FK
    string vin UK
    string make
    string model
    int year
  }
  sch_appointment {
    uuid id PK
    bigint reference UK "Snowflake, D-36"
    uuid dealership_id "ref dlr"
    uuid customer_id "ref cus"
    uuid vehicle_id "ref cus"
    uuid service_type_id "ref cat"
    uuid technician_id "ref wks"
    uuid service_bay_id "ref wks"
    timestamptz start_at
    timestamptz end_at
    string status "confirmed | cancelled"
    string cancel_reason
    int version
    timestamptz created_at
    timestamptz updated_at
  }
  plt_outbox {
    uuid id PK
    string type "sch.appointment.confirmed"
    int type_version
    string aggregate_id
    string partition_key "dealership id"
    jsonb payload "ids only"
    string trace_id
    timestamptz created_at
    timestamptz published_at
    int attempts
  }
  plt_idempotency_key {
    string key PK
    string request_hash "method + route + canonical body"
    string status "in_progress | completed"
    int status_code
    jsonb response_body
    string location
    timestamptz expires_at "claim 60 s, response 24 h (D-25)"
  }

  wks_technician ||--o{ wks_technician_skill : has
  wks_skill ||--o{ wks_technician_skill : "given to"
  cus_customer ||--o{ cus_vehicle : owns
  dlr_dealership ||--o{ wks_technician : "employs (cross-module FK)"
  dlr_dealership ||--o{ wks_service_bay : "has (cross-module FK)"
  wks_technician ||--o{ sch_appointment : "assigned (cross-module FK)"
  wks_service_bay ||--o{ sch_appointment : "used (cross-module FK)"
  cus_vehicle ||--o{ sch_appointment : "serviced (cross-module FK)"
  cat_service_type ||--o{ sch_appointment : "of type (cross-module FK)"
```
All lines are foreign keys; those labelled *cross-module FK* are the ones dropped when a module moves to its own service (D-24). Not drawn: `sch_appointment` also references `dlr_dealership` and `cus_customer`, and `cat_service_type.required_skill_code` references `wks_skill.code`.

**Key constraints and indexes on `sch_appointment`**
- `CHECK (end_at > start_at)`.
- Exclusion constraints (extension `btree_gist`), the database-level guarantee against double booking:
  `EXCLUDE USING gist (technician_id WITH =, tstzrange(start_at, end_at, '[)') WITH &&) WHERE (status = 'confirmed')`
  and the same for `service_bay_id` and `vehicle_id` (a car is never in two appointments at once, BR-SCH-16).
- Index `(dealership_id, start_at)` for calendar lists (keyset paging by `start_at, id`).
- GiST index `(dealership_id, tstzrange(start_at, end_at, '[)')) WHERE status = 'confirmed'`: the "who is busy at this dealership in this range" read of preview and confirm (D-45).
- The vehicle exclusion constraint also serves as the GiST index for "is this car booked in this range".

Ids are UUIDv7 (time-ordered, index-friendly). All instants are `timestamptz` in UTC; the dealership time zone is applied in the application.

---

## 7. API

Full contract: **Scalar at `/docs`** (generated from the Zod DTOs, so it cannot drift from the code), raw document at `/openapi.json`, committed copy in `HubCore/openapi/openapi.json` (CI fails if it is stale).

Conventions: `/v1/<module-prefix>/<plural-kebab-resource>`; camelCase JSON; resources returned without a wrapper; lists as `{ items, page: { limit, next } }` with keyset paging; state changes as **commands** `POST /<resource>/{id}:<verb>`; dry runs as `:preview`; errors per [errors.md](errors.md).

| Method | Path | Purpose | Success |
|---|---|---|---|
| POST | `/v1/sch/appointments:preview` | Dry run: proposed technician, bay and end time, or `problems[]` | 200 |
| POST | `/v1/sch/appointments` | Confirm a booking (`Idempotency-Key` required) | 201 + `Location` |
| GET | `/v1/sch/appointments/{id}` | One appointment | 200 |
| GET | `/v1/sch/appointments?dealershipId&from&to&status&limit&cursor` | Calendar list | 200 |
| POST | `/v1/sch/appointments/{id}:cancel` | Cancel with `{ reason }` | 200 |
| GET | `/v1/dlr/dealerships`, `/v1/dlr/dealerships/{id}` | Dealerships and opening hours | 200 |
| GET | `/v1/wks/technicians?dealershipId&skillCode`, `/v1/wks/service-bays?dealershipId` | Workshop resources | 200 |
| GET | `/v1/cat/service-types` | Service types with duration and skill | 200 |
| GET | `/v1/cus/customers`, `/v1/cus/customers/{id}`, `/v1/cus/customers/{id}/vehicles` | Customers and their vehicles | 200 |
| GET | `/health`, `/ready`, `/metrics`, `/docs`, `/openapi.json` | Operations and docs | 200 |

**Preview request and response**
```http
POST /v1/sch/appointments:preview
Content-Type: application/json

{ "dealershipId": "…", "customerId": "…", "vehicleId": "…", "serviceTypeId": "…", "start": "2027-01-12T09:00:00Z" }
```
```json
{
  "valid": true,
  "preview": {
    "start": "2027-01-12T09:00:00Z",
    "end": "2027-01-12T10:30:00Z",
    "technician": { "id": "…", "name": "Sam Carter" },
    "serviceBay": { "id": "…", "name": "Bay 2" }
  },
  "problems": []
}
```
When booking is not possible: `{ "valid": false, "preview": null, "problems": [{ "code": "sch.no_technician_free", "message": "…", "params": { … } }] }`.

**Confirm** takes the same body plus the **required** `technicianId` / `serviceBayId` from the preview (D-41). The server never swaps them: if either was taken meanwhile, the answer is `409 sch.resource_unavailable` with a suggestion, the client previews again, and with nobody free it asks for another time.

---

## 8. Data flow

### 8.1 Preview → confirm (happy path and race)
```mermaid
sequenceDiagram
  autonumber
  actor U as User (HubWeb)
  participant C as sch controller
  participant B as BookingService
  participant P as Ports (dlr / wks / cat / cus)
  participant DB as PostgreSQL

  U->>C: POST /v1/sch/appointments:preview
  C->>B: preview(input)
  B->>P: dealership hours, service type, vehicle of customer, qualified technicians, bays
  B->>DB: busy technicians / bays overlapping [start, end)
  B-->>C: { valid, preview: technician + bay + end }
  C-->>U: 200 preview
  Note over U: user reviews and presses Confirm

  U->>C: POST /v1/sch/appointments (Idempotency-Key, technicianId, serviceBayId)
  C->>C: idempotency check (plt): replay stored response if key seen
  C->>B: confirm(input)
  B->>B: check references and time (no database read of bookings, D-44)
  B->>DB: BEGIN
  B->>DB: pg_advisory_xact_lock(technicianId), (serviceBayId), (vehicleId) in sorted order
  B->>DB: read bookings, check overlaps for the pair and the vehicle
  alt all still free
    B->>DB: INSERT sch_appointment + INSERT plt_outbox (sch.appointment.confirmed)
    B->>DB: COMMIT
    C-->>U: 201 Created + Location + appointment
  else taken since the preview
    B->>DB: ROLLBACK
    B->>B: own booking? (a retry, D-42) else pick another free technician/bay for the same start
    C-->>U: 409 sch.resource_unavailable + params.suggestion (or 201 with the own booking)
  end
```

Why both a lock **and** a constraint: the advisory lock serialises the two competing transactions so the loser sees the winner's row and gets a clean `409` with a suggestion; the exclusion constraint is the last line of defence if any code path ever skips the lock (it is mapped to the same `409`). The lock keys are the resource ids, so bookings for different technicians and bays never wait for each other, and `sch` never locks rows of the `wks` tables it does not own.

### 8.2 Availability algorithm (pure, in `availability.rules.ts`)
1. `end = start + serviceType.durationMinutes` (BR-SCH-01).
2. Convert `[start, end)` to the dealership's time zone; it must fit that weekday's opening hours (BR-SCH-02).
3. Candidates: active technicians of the dealership with the required skill, and active bays of the dealership, each ordered by id (BR-SCH-03, 07). No qualified technician at all → `sch.no_qualified_technician`.
4. One query each returns the ids of candidates with a confirmed appointment where `start_at < end AND end_at > start` (BR-SCH-04, 05, 08).
5. First free technician and first free bay win. None free → `sch.no_technician_free` / `sch.no_service_bay_free`.
Steps 1–3 and 5 are pure functions with no I/O, unit-tested on their own; step 4 is one indexed query per resource type.

### 8.3 Events and jobs
```mermaid
sequenceDiagram
  participant TX as Booking transaction
  participant OB as plt_outbox
  participant R as Outbox relay (worker)
  participant EB as EventBus (Kafka / in-memory)
  participant H as sch notify handler
  participant Q as JobQueue (RabbitMQ / in-memory)

  TX->>OB: INSERT event row (same transaction as the appointment)
  loop every 500 ms
    R->>OB: SELECT unpublished FOR UPDATE SKIP LOCKED LIMIT 100
    R->>EB: publish (key = dealershipId)
    R->>OB: mark published_at (retry with backoff on failure)
  end
  EB->>H: sch.appointment.confirmed
  H->>Q: enqueue notify-customer (dedupe by event id)
  Q->>H: run job → log "confirmation sent"
```
- Delivery is **at least once**; consumers de-duplicate by event id.
- Event payload v1: `{ eventId, type, version, occurredAt, appointmentId, dealershipId, customerId, vehicleId, serviceTypeId, technicianId, serviceBayId, start, end }`, ids only.
- Kafka messages are keyed by `dealershipId`, so events of one dealership stay in order.
- Published outbox rows are deleted after 7 days.

### 8.4 Cancel
`POST /v1/sch/appointments/{id}:cancel` → load with `SELECT … FOR UPDATE` → state machine allows `confirmed → cancelled` only, and only before start (BR-SCH-11, 14) → update + outbox `sch.appointment.cancelled` in one transaction → `200` with the updated appointment. The exclusion constraints only cover `confirmed` rows, so the slot is free immediately.

---

## 9. Technology choices
Each significant choice has an Architecture Decision Record with the options that were weighed: [adr/](adr/README.md).

| Concern | Choice | Why |
|---|---|---|
| Runtime | Node 24 LTS, TypeScript (strict) | Long support window; one language for API, worker and UI; types shared through the OpenAPI document. |
| Framework | **NestJS 12 on Fastify** (ESM) | Nest gives modules, dependency injection and clear layering that scale to many teams; Fastify is the faster HTTP engine with low overhead per request. |
| Validation and contract | **Zod 4** (Nest's built-in Standard Schema pipe), OpenAPI 3.0 generated from the same schemas | One schema gives runtime validation, TypeScript types and documentation, so they cannot drift. |
| API docs | **Scalar** at `/docs` | Clean, searchable reference with "try it" requests; good for reviewers and partners. |
| Database | **PostgreSQL 18** | Transactions, advisory locks and **exclusion constraints on time ranges**: the database itself can forbid overlapping bookings. Mature replicas, partitioning and JSONB for later phases. |
| Data access | **Prisma 7** (`@prisma/adapter-pg`), multi-file schema (one file per module) | Typed queries and migrations; raw SQL only where Prisma has no syntax (range queries, exclusion constraints, advisory locks), kept in `data/` with tests. |
| Events | Transactional **outbox** + `EventBus` port; **Kafka** adapter | Outbox gives "event if and only if the change committed". Kafka is the usual backbone for dealer-system integration, with ordering per key and replay. |
| Jobs | `JobQueue` port; **RabbitMQ** adapter | Per-message acknowledgement, retries, delayed and dead-letter queues suit notification jobs better than a log. |
| Cache | `Cache` port; **Redis** adapter | Shared cache across API instances for reference data; in-memory TTL map when absent. |
| Monorepo | **Nx + pnpm** workspaces | Module-boundary lint, affected-only builds and tests, cached tasks; strict, fast package manager. |
| Logging | **pino** (`nestjs-pino`) | Structured JSON, very low overhead, redaction of sensitive fields. |
| Metrics / health | `prom-client`, `@nestjs/terminus` | Prometheus is the common scrape format; readiness reflects real dependencies. |
| Tests | **Vitest 5 + swc**, Fastify `inject`, **Testcontainers**, faker | Fast unit tests; integration tests on a real PostgreSQL (exclusion constraints and locks cannot be faked). |
| UI | Vite, React 19, **shadcn/ui** (Radix + Tailwind 4), TanStack Query, react-hook-form + Zod, **orval** | Accessible components owned in the repo; client, hooks and MSW mocks generated from the contract. |
| Delivery | Docker Compose with profiles; GitHub Actions | `docker compose up` for a reviewer; `--profile full` adds Kafka, RabbitMQ and Redis. |

---

## 10. Observability

| Signal | What | How |
|---|---|---|
| **Logs** | One JSON line per request and per booking decision: `traceId`, route, status, latency, `dealershipId`, `appointmentId`, outcome, rule/error code. | pino via `nestjs-pino`; `X-Request-Id` accepted or generated, returned to the client and put on every log line; customer names, e-mails, phones and VINs are **never** logged (redaction list + review rule). |
| **Metrics** | RED per route: `http_request_duration_seconds{method,route,status_code}` (histogram; count = rate, `5xx` = errors); `sch_bookings_total{outcome}` (confirmed, conflict, rejected), `sch_booking_conflicts_total{code}`, `sch_preview_total{valid}`, `sch_cancellations_total`; `plt_outbox_pending`, `plt_outbox_lag_seconds`; `plt_jobs_failed_total{job,final}`; Node process metrics. | `prom-client` through `@plt/metrics` (one registry per app) at `/metrics` of the API. |
| **Tracing** | Release 1: `traceId` (the request id, `X-Request-Id`) on every log line of a request and in every error body; events and jobs are followed by `eventId` (= job id) and `appointmentId`. Next: fill `plt_outbox.trace_id` from the request (AsyncLocalStorage), pass it as a Kafka header and into jobs; then the OpenTelemetry SDK with auto-instrumentation for Fastify, Prisma/pg, Kafka and RabbitMQ, exported over OTLP. | W3C `traceparent` accepted on input (next step). |
| **Health** | `/health` = process alive. `/ready` = PostgreSQL reachable and every **configured** adapter (Kafka, RabbitMQ, Redis) reachable. | `@nestjs/terminus`. |
| **Alerts** (proposed SLOs) | Booking success ≥ 99.9 % (excluding business conflicts); p95 confirm < 300 ms; outbox lag < 30 s; conflict rate spike per dealership. | Prometheus rules on the metrics above. |

---

## 11. Cross-cutting qualities

**Scalability.** The API is stateless and scales horizontally; the worker scales separately (`SKIP LOCKED` lets several relays share the outbox). Locks are per technician and per bay, so contention is limited to genuinely competing bookings. Every table and key carries `dealership_id`, the natural partition key for later sharding. Growth path with triggers: [expansion-plan.md](expansion-plan.md).

**Performance.** Preview = a handful of indexed reads (GiST range indexes for busy resources); reference data cached; no N+1 queries (one busy query per resource type). Lists are keyset-paged and capped (`limit ≤ 100`).

**Reliability.** Idempotent confirm; outbox for events; at-least-once delivery with de-duplication; retries with backoff on the relay and jobs; graceful shutdown drains HTTP and stops the relay cleanly; database is the single source of truth.

**Maintainability.** One prefix per module everywhere (folder, route, table, error code, event, rule id, Nx tag); thin controllers, pure domain rules, Prisma confined to `data/`; boundary lint; error catalog checked by a test; decisions recorded in [decisions](../project/decisions.md).

**Security (release 1 baseline).**

| Area | Measure |
|---|---|
| Input | Zod validation on every body, query and path (unknown fields rejected); request body limited to `BODY_LIMIT_BYTES` (16 KiB), refused before parsing; requests and idle connections closed after `HTTP_TIMEOUT_MS` (30 s); parameterised SQL only |
| Abuse | Rate limits per client IP (`@fastify/rate-limit`): 300 requests and, counted apart, 30 state-changing requests per minute; `429 core.rate_limited` with `Retry-After`; probes and metrics exempt (D-39); counted in Redis when configured, so every instance shares one budget (D-40) |
| Database | Two roles: the owner `hub` runs migrations; the apps connect as `hub_app` (rows, sequences, functions; no DDL, no migration history) (D-40) |
| Browser | Security headers (`@fastify/helmet`, HSTS); CSP `default-src 'none'` on the API; CORS limited to the configured web origin, `GET`/`POST` and a fixed header list |
| Data | No personal data in logs, events or errors (log redaction tested); customer data stays in `cus`, lists show the last 4 VIN characters |
| Containers | Non-root users in both images; no `npm` in the API image; Dockerfiles, Compose files and the built images checked by Trivy (fixable HIGH/CRITICAL fail the build) |
| Supply chain | `pnpm audit` (moderate and up) and OSV-Scanner for both lock files, transitive fixes pinned as pnpm overrides, the one accepted exception (`tar` 7, install-time only) with a reason and expiry; secret scan of the whole history (gitleaks); CodeQL static analysis; dependency review on pull requests; Dependabot for packages, actions and base images (D-38) |
| Secrets | From the environment only, never committed; `.env` git-ignored; a pre-commit hook blocks local paths and forbidden words |

Not in release 1: authentication (OIDC with staff/customer roles) and per-dealership authorisation, the first items of
phase 1; a secrets store for the database passwords; TLS (terminated at the ingress).

---

## 12. Testing strategy

| Level | Scope | Tooling |
|---|---|---|
| Unit | Availability rules, opening hours across time zones and DST, overlap edge cases (touching, contained, identical), resource picking, state machine (table-driven) | Vitest, no database, ports faked |
| Integration | Repositories, exclusion constraints, advisory locks, outbox writes | Vitest + Testcontainers PostgreSQL |
| End-to-end (API) | Preview → confirm; automatic and requested resources in the preview; confirm without the pair → `400`; every error code of the catalog; idempotent replay; cancel frees the slot | Vitest + Fastify `inject` against the real app and a real database |
| Concurrency | 50 parallel confirms of one technician and bay from two customers → one booking: the winner's identical requests get it back (`201`), the other customer's `409` with a suggestion; 50 confirms over three overlapping technician/bay pairs → at most two win, never sharing a technician or bay; one `Idempotency-Key` sent 50 times at once → one booking | e2e (`concurrency.e2e.test.ts`) |
| Contract | Committed `openapi.json` equals the generated one; HubWeb client compiles against it | CI |
| Architecture | Boundary lint; cross-module foreign keys only in allowed directions and `RESTRICT`; error catalog ↔ code | ESLint, tests |
| Load | Every growth phase, stress steps to the knee, contention, spike and a 30-minute soak on one size-limited instance; latency targets of §1.2 as thresholds; an SQL overlap check after every run ([plan](../project/load-test-plan.md), [results](../project/load-test-results.md)) | k6 in Docker |
| UI | Each step, error display, idempotent retry; accessibility (`vitest-axe`); one Playwright smoke test on the real API | Vitest, Testing Library, MSW, Playwright |

Gates: every `BR-SCH-*` rule has a test with its id in the name; ≥ 80 % line coverage on `domain/`.

---

## 13. Deployment and run

```mermaid
flowchart LR
  subgraph compose[docker compose]
    PG[(postgres)]
    subgraph app[profile: app]
      MIG[/migrate + seed/]
      API[scheduler-api :3000]
      WEB[hubweb nginx :8080]
    end
    WRK[scheduler-worker]
    subgraph full[profile: full]
      K[[kafka]]
      R[[rabbitmq]]
      RD[(redis)]
    end
  end
  WEB -- /v1 proxy --> API --> PG
  MIG --> PG
  WRK --> PG
  API -.-> RD
  WRK -.-> K & R
```
- `docker compose --profile app up -d --build`: the whole application with nothing else installed. A one-shot `migrate` container applies the migrations and the demo seed, then the API (non-root, health-checked on `/ready`) and nginx serving the UI start; nginx proxies `/v1` to the API, so the browser sees one origin.
- `docker compose up -d` (PostgreSQL only) + `pnpm start:dev` in `HubCore/` + `pnpm dev` in `HubWeb/`: the development setup, everything in-memory except the database.
- `docker compose --profile full up`: adds Kafka, RabbitMQ and Redis; the apps pick them up from `KAFKA_BROKERS`, `RABBITMQ_URL`, `REDIS_URL`.
- Images: `HubCore/Dockerfile` has the targets `build` (toolchain; migrations and seed), `runtime` (API, production dependencies only) and `worker`; `HubWeb/Dockerfile` builds the UI and serves it with unprivileged nginx.
- Production shape: API and worker as separate deployments of one image, ≥ 3 API replicas behind a load balancer, managed PostgreSQL with point-in-time recovery, migrations run as a release step.

---

## 14. Use of GenAI in the design phase

The design was produced with an AI coding agent (Claude Code) acting as a pair architect, with me deciding and verifying. The detailed, dated record is in [ai-log.md](../project/ai-log.md); the short version:

1. **Reading the brief.** The agent read the challenge PDF and compared the four scenarios against the scoring criteria. It recommended Scenario A as the backend because it has real business logic (time overlap, skill matching, concurrency) to test and discuss. I agreed.
2. **Plan before code.** I asked for a written plan, reviewed in a file, before any code. The plan (`docs/project/plan.md`) went through several review rounds; each change of mine is a dated entry in [decisions](../project/decisions.md).
3. **Feeding my own conventions.** Rather than accept generic choices, I gave the agent the design specs of my own earlier project as reference (layering, DTO and error model, API style with `:command` verbs, module layout, outbox and broker topology, observability, test levels, dependencies) and asked it to adapt them to this scope; what was taken and changed is entry 4 of the [AI log](../project/ai-log.md). This replaced its first suggestion (Fastify + Vitest + single package) with NestJS on Fastify, Testcontainers and an Nx workspace. (Jest later went back to Vitest once NestJS 12 turned out to be ESM-only: D-22.)
4. **Steering the architecture.** Key corrections came from me: keep Kafka, RabbitMQ, Redis and the outbox for the scalability story but **only when configured**; give master data its own modules because real dealer systems own it elsewhere; one prefix per module across folder, route and table; a three-step UI; Scalar for the API reference.
5. **Checking the AI's consequences.** When master data moved to separate modules, the agent's original locking plan (`SELECT … FOR UPDATE` on technician rows) would have made `sch` lock tables it no longer owns. The design was changed to advisory locks on resource ids plus exclusion constraints in `sch`'s own table. I review every such knock-on change against the module rules before accepting it.
6. **Guarding the output.** The agent is asked to state assumptions explicitly (§3), to tie every rule to a test id, and to keep the error catalog and the code in sync by test, so its claims are checkable rather than taken on trust.
