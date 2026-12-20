# Load test plan (k6)

Status: **approved** 2026-12-19 with these answers to §9: S2 at **every phase volume** of the expansion plan (pilot, phase 1, 2 and 3), a **30-minute** soak, **one** API instance.

## 1. Why
The design states targets that no test proves yet ([system design §1.2](../architecture/system-design.md#12-quality-targets),
[expansion plan §2](../architecture/expansion-plan.md#2-capacity-estimates)):

| Target | Source |
|---|---|
| p95 preview < 150 ms, p95 confirm < 300 ms | quality targets |
| Zero double bookings under concurrent confirms | quality targets (proved by an e2e test with 50 parallel confirms, not under sustained load) |
| One PostgreSQL primary handles phase-1 volume: 50 previews/s, 3 confirms/s | capacity estimates |
| Outbox lag < 30 s | proposed SLOs (§10) |

The load tests answer four questions:
1. **Do we meet the latency targets** at phase-1 volume on one API instance?
2. **Where is the limit** of one instance (the "knee"), and what breaks first: CPU, database connections, locks?
3. **Does booking stay correct under load**: no overlapping appointment, and contention answered with clean `409`s, not `500`s or timeouts?
4. **Does it stay healthy over time**: no memory growth, no growing outbox lag, idempotency table and connection pool stable?

## 2. What a virtual user does
One journey, modelled on how the UI uses the API (open model: requests arrive at a set rate, whatever the response
time, so a slow server cannot hide by slowing the test down):

| Step | Request | Share |
|---|---|---|
| Load reference data | `GET /v1/dlr/dealerships`, `/v1/cat/service-types`, `/v1/cus/customers/{id}/vehicles` | once per journey |
| Look for a time | `POST /v1/sch/appointments:preview` | about 20 per booking (A3 in the expansion plan) |
| Book | `POST /v1/sch/appointments` with a new `Idempotency-Key`, technician and bay from the preview | 1 per journey |
| Retry | the same confirm with the **same** key, for 5 % of bookings | replays must return the stored `201` |
| Cancel | `POST /v1/sch/appointments/{id}:cancel` | 10 % of bookings |
| Read back | `GET /v1/sch/appointments?dealershipId=…` | 1 per journey |

Expected answers count as success: `200`, `201`, `409` (slot taken, nobody free), `422` (closed, outside hours).
Anything else (`5xx`, `400` from our own script, timeouts) is a failure.

## 3. Test data
The demo seed has 3 dealerships with 4–6 technicians each: a few hundred bookings fill it, and from then on every
confirm is a `409`, which measures nothing useful.

- **Load seed**: a seed mode with more data, e.g. `LOAD_DEALERSHIPS=50` (pilot) or `500` (phase 1), each with 6
  technicians and 4 bays, all skills covered. Same code as the demo seed, larger numbers; resets the database.
- **Spread**: each journey picks a random dealership, service type, day within 90 days and start on the 15-minute
  grid, so normal load hits mostly free slots, like real traffic.
- **Hot spot**: the contention scenario (§4, S4) instead points many users at one dealership and a handful of slots.

- **History**: `LOAD_APPOINTMENTS` past appointments (default **1,000,000** with load dealerships) so every run starts
  with the tables of a system that has been in use: technician *i* books with bay *i* of its dealership, doing a
  service it is qualified for; slots are back-to-back, counted back from the start of today, 06:00–20:00 UTC; customers'
  vehicles take turns, so nothing overlaps; every tenth row is cancelled. Inserted with SQL in batches of 100,000 (the
  exclusion constraints still check every row). The future stays free, so booking traffic is not blocked by history.

**Sizes actually used** (`LOAD_DEALERSHIPS=500`, plus the 3 demo dealerships):

| Table | Rows | Note |
|---|---|---|
| Dealerships | 503 | |
| Technicians | 2,519 | about 5 per dealership |
| Service bays | 1,753 | about 3.5 per dealership |
| Customers | 5,020 | |
| Vehicles | 7,592 | about 1.5 per customer |
| Appointments, recorded runs | 3 at the start | the runs booked the rest: up to 3,106 in a load phase, 4,373 in the soak, 6,732 at the end of the stress series (no reseed between its rates); these runs predate the history seed |
| Appointments, next runs | **1,000,003 at the start** | 1,000,000 history (about 2,000 per dealership, 64 days back, 10 % cancelled) + the 3 demo bookings; checked on a throwaway database: no overlaps, no future rows besides the demo, seed time 233 s |

The recorded runs tested throughput and correctness, not table size: a few thousand appointments over 503 dealerships
left each dealership only a handful of past bookings; the history seed closes that gap for the next runs. Query plans at scale were checked separately on **1.08 million
appointments** (500 dealerships, 6 technicians and 6 bays each, 60,000 customers and vehicles, 60 days, 10 %
cancelled, plus 1 million outbox rows and 200,000 idempotency keys), loaded with SQL into a throwaway PostgreSQL 18;
that measurement led to D-45 ([results](load-test-results.md)).

## 4. Scenarios
All rates are **offered requests per second**: every HTTP call k6 tries to start, not only previews. The traffic mix
is fixed (one booking journey per 20 preview journeys; a booking journey averages 6.1 requests), so offered requests/s
= 1.3 × previews/s (`HubCore/load/lib/rates.ts`). Results report **served** requests/s next to it: past the knee the
API serves less than is offered, and k6 counts the iterations it could not start as dropped.

| # | Scenario | Load | Duration | Purpose | Pass when |
|---|---|---|---|---|---|
| S1 | **Smoke** | 1 user | 1 min | script and data are correct | 0 failures, every check passes |
| S2 | **Load per phase** | the expansion plan's peaks in offered requests/s: pilot 6.5, phase 1 65, phase 2 650, phase 3 2,600 (= 5, 50, 500, 2,000 previews/s with the fixed mix below) | 10 min each | the latency targets, and which phase one instance of this size can carry | pilot and phase 1: p95 preview < 150 ms, p95 confirm < 300 ms, failures < 0.1 %; phases 2 and 3: report the result (the expansion plan scales out before them) |
| S3 | **Stress** | steps of 2 min at 100, 200, 250, 300, 350, 400, 600, 800, 1,000, 1,300 offered requests/s | ~22 min | find the knee | report the rate where p95 or failures break the targets, and the cause |
| S4 | **Contention** | 200 users confirm the same 5 overlapping slots of one dealership; every winner cancels after up to 1 s, so the slots keep changing hands | 5 min | correctness under contention | exactly one `201` per technician-slot and bay-slot, the rest `409`; no `5xx`; database check finds no overlap |
| S5 | **Spike** | 65 → 650 → 65 offered requests/s (10× phase 1 for 1 min) | 5 min | recovery | targets met again within 1 min after the spike |
| S6 | **Soak** | phase 1, 65 offered requests/s | 30 min | leaks and drift | steady memory and p95, outbox lag < 30 s, no growing error rate |

S2 at phase-1 volume runs twice: with the default in-memory adapters and with the `full` profile (Kafka, RabbitMQ,
Redis), to show the effect of the Redis cache and the external broker.

## 5. Measurements
- **k6** (per endpoint, tagged by name, not by URL): p50/p95/p99 latency, request rate, failure rate; custom metrics
  `booking_confirmed`, `booking_conflict`, `idempotent_replay`; thresholds as in §4, so a breach fails the run.
- **The API's own metrics**, read from `/metrics` before and after each run: `http_request_duration_seconds` (to
  compare with k6's view), `sch_bookings_total{outcome}`, `sch_booking_conflicts_total`, `plt_outbox_pending`,
  `plt_outbox_lag_seconds`, process memory and event-loop lag.
- **PostgreSQL**: connections, lock waits and the slowest statements during S2–S4 (`pg_stat_activity`,
  `pg_stat_statements` if enabled).
- **Correctness after S4 and S6**: an SQL query that looks for any two confirmed appointments of one technician or
  bay that overlap (expected: none; the exclusion constraints guarantee it, the query proves it), and `201` count =
  new rows.

## 6. How it runs
- **Where**: the dev box (8 CPUs, 8 GB RAM, about 5 GB free, shared), against the **production image** of the API
  (`runtime` target, `NODE_ENV=production`, `LOG_LEVEL=warn`) and PostgreSQL, all as containers with fixed limits
  (§6.1). Never against a shared or production system: the load seed resets the database.
- **k6 without installing it**: the official `grafana/k6` image (2.4.0, the latest stable, D-22) as a Compose service
  in profile `load` on the Compose network, calling the API at `http://api:3000`. Scripts in TypeScript, which k6 runs
  directly; `pnpm typecheck` checks them with `@types/k6` (`load/tsconfig.json`).
- **Files**:
  ```
  HubCore/load/
  ├─ lib/api.ts          typed calls tagged by endpoint: preview, confirm (with key), cancel; expected statuses; counters
  ├─ lib/data.ts         loads dealerships, service types, customers and their vehicles once in setup()
  ├─ lib/time.ts         opening hours → UTC starts (EU and US daylight-saving rules; k6 has no Intl)
  ├─ lib/rates.ts        the phase rates and the two arrival-rate scenarios (browse, book = browse ÷ 20)
  ├─ lib/summary.ts      compact per-endpoint summary + a RESULT JSON line
  ├─ journeys.ts         the journey of §2, and the contention journey of S4
  ├─ scenarios/          smoke.ts, load.ts, stress.ts, contention.ts, spike.ts, soak.ts
  ├─ check-overlaps.sql  the correctness query of §5
  ├─ run.sh              one run: limits, samples every 10 s, k6, overlap check and slowest statements → results/
  └─ suite.sh            S2 (all phases), S3 (steps 100…1,300 offered req/s), S5, S6, reseeding in between
  ```
  ```
- **Commands** (on the Docker host, repository root):
  ```
  docker compose -f docker-compose.yml -f docker-compose.load.yml --profile app up -d postgres migrate api
  HubCore/load/run.sh smoke                  # one scenario; NAME=VALUE pairs go to k6, e.g. PHASE=phase2
  HubCore/load/suite.sh                      # the rest, about 1 h 45 min
  ```
  The `migrate` service runs the load seed (`LOAD_DEALERSHIPS`, default 500; `LOAD_APPOINTMENTS`, default 1,000,000) on
  every start, which takes about 4 minutes with the history; `pnpm load:seed` does the
  same against any database. The smoke scenario can run in CI later; the others are run by hand, because a shared CI
  runner gives numbers that cannot be compared.
- **Caveat written next to every result**: the dev box is shared and k6 runs on the same machine as the API, so the
  numbers are indicative; what matters is the target check, the knee and what limits it.

### 6.1 Resources
Every container gets a hard limit, so results describe a known machine size and do not depend on what else runs on
the box. The limits live in an override file, `docker-compose.load.yml`, used only for load runs
(`docker compose -f docker-compose.yml -f docker-compose.load.yml …`); the normal setup keeps no limits.

| Service | CPU | Memory | Settings that follow from the limit |
|---|---|---|---|
| **API** (`scheduler-api`) | **1** | **1 GB** | Node heap `--max-old-space-size=768` (room for buffers and native memory); database pool 10 connections, a second S3 run with 20 to see whether the pool or the CPU limits first |
| **PostgreSQL** | **2** | **1 GB** | `shared_buffers=256MB`, `effective_cache_size=768MB`, `work_mem=4MB`, `maintenance_work_mem=64MB`, `max_connections=50`, `max_parallel_workers_per_gather=1`, `shared_preload_libraries=pg_stat_statements` |
| Worker (only with Kafka) | 0.5 | 512 MB | `--max-old-space-size=384` |
| Kafka (only `full`) | 0.5 | 768 MB | JVM heap `-Xms384m -Xmx384m` (it uses about 950 MB unlimited today) |
| RabbitMQ (only `full`) | 0.5 | 384 MB | memory high watermark 0.6 |
| Redis (only `full`) | 0.25 | 64 MB | `maxmemory 48mb`, `allkeys-lru` (only reference data is cached) |
| nginx (only multi-instance runs) | 0.5 | 64 MB | |
| **k6** (load generator) | 2 | 2 GB | outside the system under test; 1 GB ran out at 800 VUs in the first suite, so the VUs are also capped (400 browse, 150 book) |

- **Separate cores** (`cpuset`): API on core 1, PostgreSQL on cores 2–3, the `full` services on core 4, k6 on cores
  6–7, so the load generator never takes CPU from the API it measures.
- **Budget**: about 6.25 CPUs and 4.7 GB with the `full` profile, inside what the box has free; the in-memory runs
  need about 5 CPUs and 3 GB.
- **What to watch because of the limits**: one CPU makes the API CPU-bound early (Node runs JavaScript on one
  thread), so S3 also records event-loop lag; with 1 GB, PostgreSQL keeps the hot data (the next 90 days of
  appointments) in memory at phase-1 size, which `pg_stat_statements` and the buffer hit ratio confirm.
- **Before each run**: the limits are read back with `docker inspect` and written into the results, together with
  the image versions.

## 7. Results and follow-up
- `docs/project/load-test-results.md`: machine, versions, configuration, a table per scenario (rate, p95/p99,
  failures, conflicts), the knee and its cause, and the overlap check.
- A finding that changes the design becomes a decision (for example a pool size, an index, or turning on the read
  replica earlier than the expansion plan says).
- README and video: one line and one chart with the phase-1 result and the knee.

## 8. Order of work
1. Load seed mode + `pnpm load:seed`; Compose profile `load` with k6; `docker-compose.load.yml` with the limits of
   §6.1, checked with `docker inspect`.
2. `lib/` and the journey; **S1 smoke** green.
3. **S4 contention** first among the real runs (correctness), with the overlap query.
4. **S2 load** in-memory and `full`; **S3 stress**; **S5 spike**.
5. **S6 soak** (long; run when the box is quiet).
6. Results document, decisions if any, README line, AI log.

## 9. Open questions
1. **Target volume for S2**: phase 1 (50 previews/s) as above, or phase 2 (500 previews/s) to show headroom?
2. **Soak length**: 1 h is enough to see leaks at this size; 2 h if you want it in the video.
3. **Several API instances**: S2 and S3 with 3 API containers (1 CPU, 1 GB each) behind nginx would show horizontal
   scaling and that the locks still hold across instances. It fits the box only with in-memory adapters (about 7 CPUs,
   5 GB). Worth adding, or keep to one instance?
