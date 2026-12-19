# Unified Service Scheduler

A booking service for vehicle workshops: a customer asks for a service type at a dealership and a time; the system
books it only if **a service bay and a technician with the right skill are both free for the whole duration**, and
then stores a confirmed appointment that links customer, vehicle, technician and bay.

Interview technical assessment, **Scenario A**, with the **backend implemented in full** (`HubCore/`) and a thin
three-step booking UI as the client (`HubWeb/`). The design is in
**[docs/architecture/system-design.md](docs/architecture/system-design.md)** (the System Design Document).

| | |
|---|---|
| Backend | NestJS 12 on Fastify, TypeScript (ESM), Nx + pnpm modular monolith, Prisma 7 + PostgreSQL 18 |
| Optional infrastructure | Kafka (events), RabbitMQ (jobs), Redis (cache), each used **only when configured**; in-memory otherwise |
| Client | Vite + React 19 + shadcn/ui, typed client generated from the OpenAPI document |
| API reference | Scalar at `/docs`, OpenAPI at `/openapi.json`, committed in [HubCore/openapi/openapi.json](HubCore/openapi/openapi.json) |
| Tests | 237 backend tests (unit, PostgreSQL integration, HTTP end to end, concurrency), 24 UI tests, a Playwright smoke test, k6 load tests |

Contents: [Run it](#run-it) · [Test it](#test-it) · [Try the API](#try-the-api) · [How it works](#how-it-works) ·
[Repository layout](#repository-layout) · [AI Collaboration Narrative](#ai-collaboration-narrative) ·
[Limits and next steps](#limits-and-next-steps)

---

## Run it

### Option 1: Docker only (nothing else to install)
```bash
docker compose --profile app up -d --build
```
| URL | What |
|---|---|
| <http://localhost:8080> | Booking UI (nginx; it proxies `/v1` to the API) |
| <http://localhost:3000/docs> | API reference (Scalar), "Test request" works from here |
| <http://localhost:3000/ready> | Readiness: database and adapters |

A one-shot `migrate` container applies the migrations and loads the demo data **on every start** (the seed resets
it). Ports can be moved: `HUB_WEB_PORT=8081 HUB_API_PORT=3001 docker compose --profile app up -d`.
Stop with `docker compose --profile app down` (add `-v` to drop the database volume).

### Option 2: development setup
Needs Node 24, pnpm 12 (`corepack enable` picks the version from `package.json`) and Docker.
```bash
docker compose up -d                      # PostgreSQL only

cd HubCore
pnpm install
cp .env.example .env                      # local settings; the defaults match the Compose database
pnpm db:migrate && pnpm db:seed
pnpm start:dev                            # API on http://localhost:3000 (watch mode)

cd ../HubWeb                              # second terminal
pnpm install
pnpm dev                                  # UI on http://localhost:5173, /v1 proxied to :3000
```
`pnpm dev:mock` in `HubWeb/` runs the UI on a built-in mock API instead, without HubCore.

**Production build** (what the Docker images run):
```bash
cd HubCore && pnpm build && pnpm start    # swc → dist/, then node dist/apps/scheduler-api/src/main.js
cd HubWeb && pnpm build                   # typecheck + vite build → dist/ (served by nginx in the image)
```

### Option 3: with Kafka, RabbitMQ and Redis
```bash
docker compose --profile full up -d       # PostgreSQL + Kafka + RabbitMQ + Redis
# in HubCore/.env uncomment:
#   KAFKA_BROKERS=localhost:9092
#   RABBITMQ_URL=amqp://hub:hub@localhost:5672
#   REDIS_URL=redis://localhost:6379

pnpm db:migrate && pnpm db:seed
pnpm start:dev                            # API
pnpm start:worker:dev                     # worker: outbox relay + notification jobs (needed once Kafka is set)
```
Without these variables the same code runs with in-memory adapters, and the API does the background work itself
(decision D-27). Every process that shares a database must use the same `KAFKA_BROKERS` setting.

### Configuration (HubCore)
| Variable | Default | Meaning |
|---|---|---|
| `DATABASE_URL` | (required) | PostgreSQL connection. The API and worker use the runtime role `hub_app`, migrations and the seed the owner `hub` (D-40) |
| `APP_DB_PASSWORD` | (for `pnpm db:app-role`) | password given to `hub_app` after migrating; Compose takes it from `HUB_APP_DB_PASSWORD` (local default `hub_app`) |
| `SNOWFLAKE_WORKER_ID` | `0` | Worker id in booking references (0–1022, 1023 is the database's); **unique per running API instance** |
| `DB_POOL_MAX` | `10` | Database connections per process (keep instances × this below PostgreSQL's `max_connections`) |
| `PORT`, `HOST` | `3000`, `0.0.0.0` | HTTP listener |
| `LOG_LEVEL` | `info` | pino level; JSON lines (pretty in development) |
| `WEB_ORIGIN` | `http://localhost:5173` | the only origin CORS allows |
| `RATE_LIMIT_PER_MINUTE` | `300` | requests per client IP per minute; `0` = off |
| `RATE_LIMIT_WRITES_PER_MINUTE` | `30` | state-changing requests (confirm, cancel) per client IP per minute, counted apart; `0` = off |
| `BODY_LIMIT_BYTES` | `16384` | largest request body; a booking is about 300 bytes |
| `HTTP_TIMEOUT_MS` | `30000` | longest time for one request (headers and body) and for an idle connection; slow clients are cut off |
| `TRUST_PROXY` | `false` | take the client IP from `X-Forwarded-For`; only when the API is reachable through the proxy alone |
| `API_DOCS_ENABLED` | on outside production | Scalar at `/docs`, `/openapi.json` |
| `KAFKA_BROKERS`, `RABBITMQ_URL`, `REDIS_URL` | unset | switch an adapter from in-memory to the real one |
| `BACKGROUND_WORK` | `auto` | `auto`: the API runs the outbox relay and jobs unless Kafka is configured |
| `SCH_SLOT_GRID_MINUTES`, `SCH_MAX_DAYS_AHEAD`, `SCH_LIST_MAX_RANGE_DAYS` | `15`, `90`, `31` | booking rules BR-SCH-13 and the list range |

Settings are validated at start-up; a wrong value stops the process with a message that never prints secrets.

---

## Test it

| Command | Where | What |
|---|---|---|
| `pnpm verify` | `HubCore/` | format, lint (module boundaries, layer rules), typecheck, **all tests**. Needs Docker: integration tests start their own PostgreSQL with Testcontainers. |
| `pnpm test:infra` | `HubCore/` | the event bus, job queue and cache contract tests against real Kafka, RabbitMQ and Redis containers |
| `pnpm verify` | `HubWeb/` | format, lint, typecheck, generated client up to date with `openapi.json`, unit and flow tests |
| `pnpm test:e2e` | `HubWeb/` | Playwright: starts the API and the UI, books an appointment through the browser, checks accessibility (needs the seeded database) |
| `node scripts/check-doc-links.mjs docs README.md` | root | every link and anchor in the docs and this README resolves |

What the backend tests prove:
- **Every business rule has a test named after it** (`BR-SCH-04 …`), and a test fails when a rule in the docs has
  none ([business rules](docs/modules/sch/business-rules.md)).
- **No double booking under concurrency**: many parallel confirms for one slot give exactly one `201`
  ([concurrency.e2e.test.ts](HubCore/apps/scheduler-api/test/e2e/concurrency.e2e.test.ts)); the database's exclusion
  constraints are tested on their own as the second guard.
- **Time is handled at the edges**: opening hours in the dealership's time zone, including daylight-saving days and
  half-hour zones; back-to-back bookings allowed (half-open ranges).
- **Idempotency and the outbox**: a retried confirm replays the first answer; a booking and its event are written in
  one transaction; a failed publish is retried with backoff; two relays never send the same event.
- **The contract cannot drift**: the error codes in the docs match the code, the committed `openapi.json` matches the
  API, and the UI's generated client matches `openapi.json`.

CI (`.github/workflows/ci.yml`) runs the docs check and both `verify` commands, plus the security checks:
`pnpm audit` for both packages, OSV-Scanner on both lock files, a gitleaks secret scan of the whole history, Trivy on
the Dockerfiles and Compose files and on the built images, and dependency review on pull requests. CodeQL (`.github/workflows/codeql.yml`) analyses the code on every change and
weekly; Dependabot (`.github/dependabot.yml`) proposes updates weekly. Every check fails the build.

---

## Try the API

[requests.http](requests.http) walks the whole flow with nothing to fill in (VS Code REST Client or JetBrains HTTP
client): preview, confirm, replay, conflict, cancel and the error cases. The same with cURL and `jq`:

```bash
API=http://localhost:3000
DEALERSHIP=$(curl -s $API/v1/dlr/dealerships | jq -r '.items[] | select(.code=="BER-01") | .id')
SERVICE=$(curl -s $API/v1/cat/service-types | jq -r '.items[] | select(.code=="oil_change") | .id')
CUSTOMER=$(curl -s "$API/v1/cus/customers?limit=1" | jq -r '.items[0].id')
VEHICLE=$(curl -s $API/v1/cus/customers/$CUSTOMER/vehicles | jq -r '.items[0].id')
# A Tuesday 1-2 weeks ahead, 10:00 UTC (inside Berlin's opening hours and the 90-day window)
START=$(jq -nr '(now / 86400 | floor) as $day | (($day + 4) % 7) as $wd
  | (($day + ((2 - $wd + 7) % 7) + 7) * 86400 + 36000) | todate')
BODY=$(jq -n --arg d $DEALERSHIP --arg c $CUSTOMER --arg v $VEHICLE --arg s $SERVICE --arg t $START \
  '{dealershipId:$d, customerId:$c, vehicleId:$v, serviceTypeId:$s, start:$t}')

# 1. Preview (dry run): which technician and bay would be booked, or why it is not possible
curl -s -X POST "$API/v1/sch/appointments:preview" -H 'Content-Type: application/json' -d "$BODY" | jq

# 2. Confirm: re-checks under a lock and books; sending the same Idempotency-Key again replays the answer
KEY=$(uuidgen)
BOOKED=$(curl -s -X POST $API/v1/sch/appointments -H 'Content-Type: application/json' -H "Idempotency-Key: $KEY" -d "$BODY")
echo "$BOOKED" | jq '{id, status, start, end, technician: .technician.name, serviceBay: .serviceBay.name}'
ID=$(echo "$BOOKED" | jq -r .id)

# 3. Someone else asks for the same technician and bay at that time: 409 sch.resource_unavailable,
#    with params.suggestion naming another free pair when there is one.
#    (Without technicianId/serviceBayId the server would simply pick another free pair.)
TAKEN=$(echo "$BODY" | jq --argjson b "$BOOKED" '. + {technicianId: $b.technician.id, serviceBayId: $b.serviceBay.id}')
curl -s -X POST $API/v1/sch/appointments -H 'Content-Type: application/json' -H "Idempotency-Key: $(uuidgen)" -d "$TAKEN" | jq

# 4. Cancel (frees technician and bay)
curl -s -X POST "$API/v1/sch/appointments/$ID:cancel" -H 'Content-Type: application/json' -d '{"reason":"Customer called"}' | jq
```

| Method | Path | Purpose |
|---|---|---|
| POST | `/v1/sch/appointments:preview` | Dry run: proposed technician and bay, or the problems |
| POST | `/v1/sch/appointments` | Confirm (requires `Idempotency-Key`); `201` + `Location` |
| GET | `/v1/sch/appointments?dealershipId=…&from=…&to=…` | A dealership's appointments, keyset paging |
| GET | `/v1/sch/appointments/{id}` | One appointment |
| POST | `/v1/sch/appointments/{id}:cancel` | Cancel with a reason |
| GET | `/v1/dlr/dealerships`, `/v1/wks/technicians`, `/v1/wks/service-bays`, `/v1/cat/service-types`, `/v1/cus/customers`, `/v1/cus/customers/{id}/vehicles` | Master data (read-only) |
| GET | `/health`, `/ready`, `/metrics` | Liveness, readiness, Prometheus metrics |

Every error is `application/problem+json` with a stable code, e.g.
`{"code":"sch.no_technician_free","message":"No qualified technician is free at this time.","params":{…},"traceId":"…"}`;
the codes are listed in [errors.md](docs/architecture/errors.md) and each module's spec.

---

## How it works

```mermaid
flowchart LR
  UI[HubWeb<br/>3-step booking] -->|/v1| API
  subgraph HubCore[HubCore: modular monolith]
    API[scheduler-api<br/>HTTP, validation, errors]
    API --> SCH[sch: scheduling<br/>rules, booking, outbox]
    SCH -->|ports| DLR[dlr: dealerships] & WKS[wks: technicians, bays] & CAT[cat: service types] & CUS[cus: customers, vehicles]
    WRK[scheduler-worker<br/>outbox relay, jobs]
  end
  SCH --> PG[(PostgreSQL)]
  WRK --> PG
  WRK -.->|if configured| K[[Kafka]] & R[[RabbitMQ]]
  API -.->|if configured| RD[(Redis)]
```

- **Preview, then confirm.** The UI first asks for a preview (no changes, no locks) and shows the proposed technician
  and bay; the user confirms. Confirm checks everything again, because the slot may have been taken in between.
  Code: [`appointment.controller.ts`](HubCore/libs/modules/sch/src/api/appointment.controller.ts) (routes),
  [`booking.service.ts`](HubCore/libs/modules/sch/src/domain/booking.service.ts) (preview, confirm, cancel, list),
  [`availability.rules.ts`](HubCore/libs/modules/sch/src/domain/availability.rules.ts) and
  [`booking-check.ts`](HubCore/libs/modules/sch/src/domain/booking-check.ts) (the rules BR-SCH-01…13, pure functions).
  Tests: [`availability.rules.test.ts`](HubCore/libs/modules/sch/test/unit/availability.rules.test.ts),
  [`booking-check.test.ts`](HubCore/libs/modules/sch/test/unit/booking-check.test.ts) (each named after its rule, no
  database), [`booking.e2e.test.ts`](HubCore/apps/scheduler-api/test/e2e/booking.e2e.test.ts) (HTTP on PostgreSQL).
- **Modules own their data.** Each module has one prefix used everywhere: folder `libs/modules/sch`, route
  `/v1/sch/…`, table `sch_appointment`, error `sch.resource_unavailable`, event `sch.appointment.confirmed`, rule
  `BR-SCH-04`. Scheduling reads master data only through ports, so a module can later move to its own microservice
  ([expansion plan](docs/architecture/expansion-plan.md)). Lint enforces the boundaries.
  Code: the ports in [`directories.ts`](HubCore/libs/modules/sch/src/domain/ports/directories.ts), their adapters in
  [`directory.adapters.ts`](HubCore/libs/modules/sch/src/data/adapters/directory.adapters.ts), the boundary rules in
  [`eslint.config.mjs`](HubCore/eslint.config.mjs). Tests:
  [`architecture.test.ts`](HubCore/tools/test/architecture.test.ts) (cross-module foreign keys only in allowed
  directions), `pnpm lint`.
- **Events never get lost.** A booking writes its event to an outbox table in the same transaction; a relay publishes
  it (Kafka or in-memory) and a handler queues the customer notification (RabbitMQ or in-memory), deduplicated by
  event id. Code: [`outbox.ts`](HubCore/libs/plt/events/src/outbox.ts),
  [`outbox-relay.ts`](HubCore/libs/plt/events/src/outbox-relay.ts),
  [`notify-customer.handler.ts`](HubCore/libs/modules/sch/src/handlers/notify-customer.handler.ts), adapters in
  [`libs/integrations/`](HubCore/libs/integrations). Tests:
  [`outbox-relay.test.ts`](HubCore/libs/plt/events/test/outbox-relay.test.ts) (two relays never publish a row twice,
  retries, cleanup), [`events.e2e.test.ts`](HubCore/apps/scheduler-api/test/e2e/events.e2e.test.ts), and
  `pnpm test:infra` against real Kafka, RabbitMQ and Redis.
- **Observability.** JSON logs with a `traceId` on every line (also in every error body and `X-Request-Id`), personal
  data redacted; Prometheus metrics for requests, booking outcomes, conflicts, outbox backlog and failed jobs;
  `/ready` checks the database and each configured adapter. Code:
  [`logging.ts`](HubCore/libs/plt/logging/src/logging.ts), [`metrics.ts`](HubCore/libs/plt/metrics/src/metrics.ts),
  [`health.controller.ts`](HubCore/libs/plt/health/src/health.controller.ts). Tests:
  [`observability.e2e.test.ts`](HubCore/apps/scheduler-api/test/e2e/observability.e2e.test.ts),
  [`logging.test.ts`](HubCore/libs/plt/logging/test/logging.test.ts).

### No double booking: how race conditions are prevented
Two people confirming the same technician or bay at the same moment must not both win. Three layers, all in
PostgreSQL, so they hold across any number of API instances (nothing depends on Redis or a broker):

| Layer | Technology | What it does |
|---|---|---|
| 1. Serialise per resource | `pg_advisory_xact_lock` on the technician id and the bay id, taken **in sorted order** | Confirms for the same technician or bay wait for each other; confirms for other resources run in parallel. Sorted order means two confirms can never deadlock. The locks end with the transaction. |
| 2. Re-check under the lock | The overlap rules (BR-SCH-04/05) run again on bookings read **after** the lock, in the same transaction as the insert | What preview saw may be stale; the decision is made on fresh data. Half-open ranges `[start, end)`: back-to-back bookings are allowed. |
| 3. The database refuses overlaps | **Exclusion constraints** (`btree_gist`): no two confirmed rows may have the same technician (or bay) and overlapping `tstzrange(start_at, end_at, '[)')` | Even a bug in layers 1–2, a second code path or a manual insert cannot store an overlap. A violation (SQLSTATE `23P01`) is treated as a lost race. |

A lost race is retried up to three times with the next free pair (automatic pick, BR-SCH-07), then answered with
`409 sch.resource_unavailable` and a suggestion, or `sch.no_technician_free` when nobody is free any more. Cancelled
appointments are outside the constraints, so cancelling frees the slot at once.

| | Where |
|---|---|
| Code | Layers 1 and 3 in action: [`prisma-appointment.repository.ts`](HubCore/libs/modules/sch/src/data/prisma-appointment.repository.ts) (`lockResources`, the insert, `23P01` → lost race). Layer 2 and the retry: `confirm` in [`booking.service.ts`](HubCore/libs/modules/sch/src/domain/booking.service.ts). The constraints: [migration `cat_sch_constraints`](HubCore/prisma/migrations/20261219015200_cat_sch_constraints/migration.sql) |
| Tests | [`concurrency.e2e.test.ts`](HubCore/apps/scheduler-api/test/e2e/concurrency.e2e.test.ts): **50 confirms at once** for one technician and bay → exactly one `201`, 49 × `409` with a suggestion; 50 automatic confirms for 2 technicians and 2 bays → two win, never sharing one; one key sent 50 times → one booking. [`appointment-constraints.test.ts`](HubCore/libs/modules/sch/test/appointment-constraints.test.ts): the database itself refuses overlaps and allows back-to-back. [`booking.service.test.ts`](HubCore/libs/modules/sch/test/unit/booking.service.test.ts): the retry after a lost race |
| Under load | 200 users racing for five overlapping slots for 5 minutes (57,013 lost races) left 0 overlaps, as did every other load run ([load-test results](docs/project/load-test-results.md)) |

### Idempotent confirm
A network retry or a double click must not book twice. `POST /v1/sch/appointments` requires an `Idempotency-Key`
(a UUID); the UI creates one when the confirm step opens and reuses it on every retry.
- The first request **claims** the key with `INSERT … ON CONFLICT` in `plt_idempotency_key`, together with a SHA-256
  hash of method, route and body (keys sorted, so field order does not matter).
- On success the status, body and `Location` are stored for **24 hours**; a repeat with the same body gets the stored
  `201` again, marked `Idempotent-Replayed: true`, and books nothing.
- The same key with a different body → `409 core.idempotency_key_reused`; a repeat while the first is still running →
  `409 core.idempotency_request_in_progress` with `Retry-After: 1`.
- A failed request (for example a `409` conflict) releases the claim, so a retry is decided again on fresh data.
- **Crash-safe**: the stored response is written just after the booking commits, so a crash in that moment would
  lose it. The appointment therefore also stores the key that created it, in the same insert, with a **unique index**
  (`sch_appointment.idempotency_key`). A retry then finds that appointment and returns it (a different body with the
  same key is still refused), and even two such retries racing cannot book twice: the loser's insert fails on the
  index and it answers with the winner's appointment.

Code: [`idempotency.ts`](HubCore/libs/plt/http/src/idempotency.ts) (claim, replay, release) and `book` / `replay` in
[`booking.service.ts`](HubCore/libs/modules/sch/src/domain/booking.service.ts) (the key on the appointment). Tests:
the `BR-SCH-10` block in [`booking.e2e.test.ts`](HubCore/apps/scheduler-api/test/e2e/booking.e2e.test.ts) (replay,
different body, missing key, lost response, unique key, release after a failure) and the 50-at-once race in
[`concurrency.e2e.test.ts`](HubCore/apps/scheduler-api/test/e2e/concurrency.e2e.test.ts).

### Security
| Layer | What is in place | Code | Tests |
|---|---|---|---|
| Input | Zod schema on every body, query and path; unknown fields rejected; body limit 16 KiB, refused before parsing; slow clients cut off after 30 s | DTOs in `libs/modules/*/src/api/`, [`http-app.ts`](HubCore/libs/plt/http/src/http-app.ts) | `core.invalid_input` cases in [`booking.e2e.test.ts`](HubCore/apps/scheduler-api/test/e2e/booking.e2e.test.ts), [`http-protection.e2e.test.ts`](HubCore/apps/scheduler-api/test/e2e/http-protection.e2e.test.ts) |
| Rate limits | Per client IP: 300 requests and 30 state-changing requests per minute (`@fastify/rate-limit`); `429 core.rate_limited` with `Retry-After`; probes and metrics exempt; counted in Redis when configured, so all instances share one budget | `registerRateLimits` in [`http-app.ts`](HubCore/libs/plt/http/src/http-app.ts), [`redis-rate-limit.ts`](HubCore/libs/integrations/redis/src/redis-rate-limit.ts) | [`http-protection.e2e.test.ts`](HubCore/apps/scheduler-api/test/e2e/http-protection.e2e.test.ts), two instances on one Redis in [`rate-limit.infra.test.ts`](HubCore/libs/integrations/redis/test/rate-limit.infra.test.ts) |
| Database | The API and worker connect as `hub_app`: rows only, no schema changes, no migration history; migrations run as the owner | [migration](HubCore/prisma/migrations/20261219140000_plt_app_role/migration.sql), [`app-role.ts`](HubCore/prisma/app-role.ts) | [`db-roles.e2e.test.ts`](HubCore/apps/scheduler-api/test/e2e/db-roles.e2e.test.ts); every API test runs as `hub_app` |
| Headers | Helmet (HSTS, `nosniff`, frame and referrer policies); CSP `default-src 'none'` on the API; CORS for the web origin only | [`http-app.ts`](HubCore/libs/plt/http/src/http-app.ts) | security-header and CORS tests in [`observability.e2e.test.ts`](HubCore/apps/scheduler-api/test/e2e/observability.e2e.test.ts) |
| Data | Parameterised SQL only; no personal data in logs, events or errors; customer data stays in `cus` | [`logging.ts`](HubCore/libs/plt/logging/src/logging.ts) (redaction) | [`logging.test.ts`](HubCore/libs/plt/logging/test/logging.test.ts), [`observability.e2e.test.ts`](HubCore/apps/scheduler-api/test/e2e/observability.e2e.test.ts) |
| Containers | Non-root users in both images; no `npm` in the API image; Alpine packages upgraded at build | [`HubCore/Dockerfile`](HubCore/Dockerfile), [`HubWeb/Dockerfile`](HubWeb/Dockerfile) | Trivy on the Dockerfiles and on the built images in CI |
| Supply chain | `pnpm audit`, OSV-Scanner, gitleaks, Trivy, CodeQL, dependency review, Dependabot; transitive fixes as pnpm overrides; the one accepted exception (`tar` 7, install-time only) listed with its reason and an expiry | [`ci.yml`](.github/workflows/ci.yml), [`codeql.yml`](.github/workflows/codeql.yml), [`pnpm-workspace.yaml`](HubCore/pnpm-workspace.yaml), [`osv-scanner.toml`](osv-scanner.toml), [`.trivyignore.yaml`](.trivyignore.yaml) | the CI jobs themselves |

Not in this release: **authentication and authorisation** (OIDC, staff and customer roles, per-dealership access: the
first item of the expansion plan's phase 1). Without Redis, each instance counts its rate limits on its own. Details:
[system design §11](docs/architecture/system-design.md#11-cross-cutting-qualities), D-38, D-39, D-40.

### Performance
| Choice | Effect |
|---|---|
| **Fastify** under NestJS (not Express) | Lower per-request overhead of the HTTP layer |
| **Preview never writes or locks** | The frequent call (about 20 previews per booking) is read-only; only confirm takes locks, and only on two ids |
| **Narrow locks** | One technician and one bay, not the dealership: a busy site's other technicians book in parallel |
| **Indexes for the hot queries** | `(dealership_id, start_at, id)` serves the list and its keyset paging; the exclusion constraints keep GiST indexes on (technician, time range) and (bay, time range) |
| **Keyset paging** | Lists use a cursor on `(start, id)`, never `OFFSET`: page 100 costs the same as page 1 |
| **Batch lookups for names** | A list page asks each owner module once (`techniciansByIds`, …), not once per appointment: no N+1 queries |
| **Cache for reference data** | Dealerships and service types cached for 5 minutes (Redis when configured, else in memory); availability is never cached |
| **Work off the request path** | Events and customer notifications go through the outbox and a relay (worker with Kafka, or in-process), so a booking does not wait for them |
| **Bounded connection pool** | `DB_POOL_MAX` (default 10) per process, sized against PostgreSQL's `max_connections` |

**Measured with k6** on one instance (API 1 CPU, 1 GB; PostgreSQL 2 CPUs, 1 GB; 503 dealerships), indicative because
the dev box is shared ([plan](docs/project/load-test-plan.md), [results](docs/project/load-test-results.md)):

All rates are requests per second across all endpoints; *offered* is what k6 sent, *served* what the API answered.

| Load | Offered req/s | Served req/s | Preview p95 | Confirm p95 | Failed |
|---|---|---|---|---|---|
| Phase 1, 10 min | 65 | 65.7 | 9.3 ms | 45.0 ms | 0 |
| Phase 1, 30-minute soak | 65 | 65.3 | 10.0 ms | 46.8 ms | 0; memory flat, outbox lag < 0.5 s |
| Phase 1 with Kafka, RabbitMQ, Redis | 65 | 65.7 | 13.5 ms | 56.0 ms | 0; every event published, 98.6 % cache hits |
| Highest load within the targets | 250 | 249.6 | 177 ms | 282 ms | 0 |
| Ceiling of one instance | 350–1,300 | 277–303 | 0.7–1.8 s | 1.7–5.3 s | 0 |

Targets: preview p95 under 150 ms, confirm p95 under 300 ms. **0 double bookings in all 18 runs**, including 200 users
fighting over 5 slots (163 won, 53,085 lost races). At the ceiling the API's single CPU is full while PostgreSQL uses
about two thirds of its two cores, so the next step is more API instances (the expansion plan does this before phase 2),
not a bigger database.

The full design, with assumptions, data model, sequence diagrams, technology choices and their reasons, is in the
[System Design Document](docs/architecture/system-design.md); 14 [ADRs](docs/architecture/adr/README.md) record the
significant choices and [decisions.md](docs/project/decisions.md) the smaller ones.

---

## Repository layout
```
├─ HubCore/                     backend (Nx + pnpm workspace)
│  ├─ apps/scheduler-api/       HTTP composition root; e2e and concurrency tests
│  ├─ apps/scheduler-worker/    outbox relay and job consumers (used with Kafka)
│  ├─ libs/modules/<prefix>/    dlr, wks, cat, cus, sch: api/ domain/ data/ handlers/ test/
│  ├─ libs/plt/<name>/          platform: config, http, errors, db, events, jobs, cache, logging, metrics, health …
│  ├─ libs/integrations/        Kafka, RabbitMQ, Redis adapters
│  ├─ prisma/                   schema per module, migrations, seed
│  └─ openapi/openapi.json      exported contract
├─ HubWeb/                      booking UI (src/modules/<prefix>/ like the backend)
├─ docs/                        design, module specs, ADRs, plan, decisions, AI log (start at docs/README.md)
├─ requests.http                the API flow, ready to run
├─ docker-compose.yml           PostgreSQL; profiles full (Kafka, RabbitMQ, Redis), app, e2e
└─ CLAUDE.md, .claude/          rules, reviewer agent and hooks for the AI agent
```

---

## AI Collaboration Narrative

I built this with an AI coding agent (Claude Code) doing most of the typing. My job was to decide, to constrain and
to verify. The dated record of what I asked, what the agent did and what I changed is
[docs/project/ai-log.md](docs/project/ai-log.md) (46 entries); this is the short version.

### Strategy: decide first, then let the agent build inside fences
1. **Plan before code, in a file.** The agent was not allowed to write code until a written plan had been through
   several review rounds ([plan.md](docs/project/plan.md)). Every change of direction became a dated decision
   ([decisions.md](docs/project/decisions.md)) and, when significant, an ADR.
2. **My conventions, not generic ones.** I gave the agent the design specs of my own earlier project: layering, DTO and
   error model, API style with `:command` routes, module layout, outbox, observability, test levels and dependencies.
   It mapped them to this scope; the full mapping is entry 4 of the AI log. Several of its first proposals were replaced:
   a single package instead of an Nx workspace, all infrastructure always on, master data inside the scheduling
   module, one-step booking. I chose: infrastructure only when configured, master data in its own modules because a
   real dealer system owns it elsewhere, one prefix per module everywhere, preview then confirm, and keeping
   cross-module foreign keys while the modules share a database.
3. **Specs the code can be checked against.** Each module spec lists numbered rules (`BR-SCH-01…15`) and error codes;
   the agent had to name tests after rules and keep the error catalog in sync with the code. That turns "the AI says
   it works" into something a test can refute.
4. **Rules the agent cannot talk its way around.** [CLAUDE.md](CLAUDE.md) and [.claude/rules/backend.md](.claude/rules/backend.md)
   hold the layer and data rules; ESLint enforces module boundaries and keeps Prisma, HTTP and the clock out of the
   domain; permission settings stop the agent from reading secrets (it hit them twice: once reaching for the dev box's
   connection file, once naming the env template in a command; both calls were refused and logged).
5. **Small steps with a stop.** Ten steps, each ending with a green `verify` and a report before the next one started.

### Verification: assume the AI is wrong until a check says otherwise
- **Every step ends with `pnpm verify`** on a Linux box with real PostgreSQL, never on "it compiles".
- **Mutation checks.** After each step I had the agent break its own code on purpose (about eight breaks per step: remove
  a lock, ignore daylight saving, reuse an idempotency key …) and confirm a test fails for each. Tests that passed on
  the first run were treated as suspect, not as good news.
- **Real systems, not only mocks.** The adapters are tested against real Kafka, RabbitMQ and Redis; `requests.http`
  was replayed with cURL against the seeded API; the Playwright run's booking was checked in the database.
- **Review.** A read-only reviewer agent ([.claude/agents/reviewer.md](.claude/agents/reviewer.md)) checks the code
  against the docs, rules and error catalog; its findings and what was done about them are in the log.

### What that caught (examples from the log)
| What went wrong | How it was caught |
|---|---|
| The agent's locking design locked rows in tables that, after my module split, scheduling no longer owned | Reviewing the knock-on effects of a design change; replaced by advisory locks + exclusion constraints |
| A route `/{id}:cancel` silently became one parameter called `id::cancel` in Fastify | A spike before building on it |
| A booking event was marked sent but never reached Kafka. The agent's first theory (unchecked error codes) was wrong | Reading the client's source disproved it; the cause was a dev server the agent had left running with an in-memory relay. Now an operating rule (D-27) |
| The agent's first diagnosis of missing `traceId` in logs was wrong, and its "fix" did nothing | A mutation check showed the change was not needed; removed |
| The date library sent `09:00+01:00` instead of UTC; the API accepted it, so nothing failed loudly | UI tests comparing exact instants |
| A double-click test passed even with both double-click guards removed: the mock answered before the second click | Mutation check; the test now holds the answer while clicking |
| The OpenAPI document had two errors that Scalar displayed without complaint | The strict client generator; both are now HubCore tests |
| `requests.http` had a wrong date range, a preview where a confirm was meant, and promised a suggestion that could not exist | Replaying it step by step |

### How I kept ownership of the quality
- I made the calls on architecture, scope and trade-offs; the agent's suggestions went into the log next to my
  decision, including the ones I rejected.
- Nothing is claimed in the docs that a test or a run did not show; what is not done is written down as not done
  (see below), not described as done.
- Fixed gates: `verify` green, every rule tested, contract checks green, docs links valid, no secrets, host names or
  local paths in the repository (a pre-commit hook scans for them).

---

## Limits and next steps
- **No authentication or authorisation** (out of scope; the design says how: OIDC at the gateway, dealership-scoped
  permissions).
- **The appointment list in HubWeb is a demo**: it lists every appointment of a dealership without sign-in, to check a
  booking. A real customer sees only their own: the API takes the customer id from the verified JWT, never from the
  request ([HubWeb spec](docs/clients/hubweb.md#appointment-list-demo)).
- **The trace id stops at the request**: events and jobs are followed by event and appointment ids; filling the
  outbox `trace_id` and OpenTelemetry tracing are the next step (D-29).
- **Nothing is deleted**: master data is read-only and can only be deactivated (`is_active`), customers and vehicles
  have no flag, and appointments are cancelled, never deleted. Soft delete (`deleted_at`, live-row unique keys, a
  default filter, delete events) and GDPR erasure by anonymisation are planned in the
  [expansion plan, phase 1](docs/architecture/expansion-plan.md#phase-1-one-country-500-dealerships).
- **No temporary holds** between preview and confirm: a slot can be taken in between, and the UI then offers the
  next free technician and bay.
- Growth beyond one database (partitioning, splitting modules into services, read models for availability) is planned
  step by step in the [expansion plan](docs/architecture/expansion-plan.md).
