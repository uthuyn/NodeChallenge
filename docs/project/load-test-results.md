# Load-test results

Results of the runs planned in [load-test-plan.md](load-test-plan.md), 2026-12-20, third run: the first with
**1,000,000 past appointments** in the table. **Indicative, not
a benchmark:** the dev box is shared with other work, and k6 runs on the same machine (on its own cores). The numbers
show where one small instance stands and what limits it; they are not a promise for production hardware.

## Setup

| | |
|---|---|
| API | Production image (`HubCore/Dockerfile`), **1 CPU, 1 GiB** (pinned to core 1), Node heap 768 MB, `DB_POOL_MAX=10`, `LOG_LEVEL=warn`, in-memory event bus, queue and cache; rate limits off (`0`) |
| PostgreSQL 18 | **2 CPUs, 1 GiB** (cores 2–3), `shared_buffers` 256 MB, `max_connections` 50, `pg_stat_statements` |
| k6 2.4.0 | 2 CPUs, 2 GiB (cores 6–7), TypeScript scripts in `HubCore/load/`, open model (the arrival rate is fixed, a slow server cannot slow the test down) |
| Data | Load seed: 503 dealerships, 2,519 technicians, 1,753 bays, 5,020 customers, 7,592 vehicles, and **1,000,000 past appointments** (10 % cancelled, [plan §3](load-test-plan.md#3-test-data)) plus 3 demo ones. Reseeded before each load phase, the stress series and the spike and soak runs; the stress series does not reseed between rates and ends at **1,006,905 appointments** |
| Traffic | Per simulated customer: master data, about 20 previews, one confirm with an `Idempotency-Key` (5 % retried with the same key), 10 % cancelled, a list |
| Code | Built 2026-12-20 08:53 UTC: includes everything up to D-45 (confirm the previewed pair, one car at a time, one bookings read under the lock, the range index) and the first form of D-46; rate limits off (`0`) |

**Table size.** Every run starts with a million past appointments, so the bookings read and the insert work against a
table of production size. With the GiST range index of D-45 the bookings read stays at **0.08 ms** (phase 1, 32,954
calls); the earlier runs, with at most 6,732 rows, measured 0.01 ms. The read was also measured on its own at 1.08 million
rows: the old btree read 1,134 rows to return 12 (2.0 ms) and grew with history, the range index reads exactly 12
(0.18 ms).

**Units.** Every rate is in **requests per second (req/s), all endpoints together**. *Offered* is what k6 was told to
send; *served* is what the API answered. When the API keeps up the two match; past its limit k6 drops the iterations it
cannot start in time ("dropped"), and served stays below offered. Latency columns are milliseconds. The container limits
were read back with `docker inspect` before each run (`*.limits` files).

## Summary

- **Phase 1 fits easily, with a million rows.** At 65 req/s: preview p95 **8.6 ms**, confirm p95 **41.6 ms**, against
  targets of 150 and 300 ms. **No failed request in any of the 19 runs.**
- **No double booking, ever.** After every run an SQL check looks for overlapping confirmed appointments per technician,
  per bay and per car: **0, 0 and 0 in all 19 runs**, including the contention run with 20,072 lost races.
- **One instance serves at most about 310 req/s.** Served rises with offered up to 300 req/s, peaks at **312 req/s**,
  then stays near 280 however much more is offered (up to 1,300). At that point the API's single CPU is at 93–100 % while
  PostgreSQL uses 63–75 % of its two cores: the limit is the Node process, not the database. Nothing fails; latency
  grows and k6 drops what it cannot send.
- **About 250 req/s per instance within the targets**, slightly more headroom than before: at 250 req/s preview p95 is
  142 ms and confirm p95 191 ms (the 2026-12-19 run, with 3 appointments at start: 177 and 282 ms).
- **Phase 2 (650 req/s) and phase 3 (2,600 req/s) do not fit one instance**, as the expansion plan assumes: phase 2 needs
  about 3 instances of this size (the API is stateless; the locks and constraints sit in PostgreSQL).
- **It recovers from a 10× spike** within the first minute after it, and **runs 30 minutes at phase-1 load without
  drift** (memory flat, outbox under half a second behind).
- **With Kafka, RabbitMQ and Redis** phase 1 still passes, and the outbox never had more than 2 events waiting.

## Results

### S2 load, 10 minutes per phase

| Phase | Offered req/s | Served req/s | Preview p50 / p95 / p99 | Confirm p50 / p95 / p99 | Dropped | Failed | Targets |
|---|---|---|---|---|---|---|---|
| Pilot | 6.5 | 7.0 | 5.3 / 10.0 / 16.8 | 31.4 / 41.9 / 48.7 | 0 | 0 | pass |
| **Phase 1** | **65** | **65.6** | 4.9 / 8.6 / 16.1 | 29.4 / 41.6 / 60.9 | 1 | 0 | **pass** |
| Phase 2 | 650 | 284.5 | 919 / 1,171 / 1,286 | 2,860 / 3,213 / 3,498 | 155,385 | 0 | fail (latency) |
| Phase 3 | 2,600 | 288.6 | 1,535 / 1,854 / 1,968 | 4,713 / 5,097 / 5,304 | 1,103,461 | 0 | fail (latency) |

API CPU averaged 9 % (pilot), 27 % (phase 1), and about 100 % in phases 2 and 3; PostgreSQL 7 %, 22 %, 72 %, 70 %.
Phase 1 matches the 2026-12-19 run (preview p95 9.3 ms, confirm p95 45.0 ms) although the table is 150 times larger.

### S3 stress, 2 minutes per step

| Offered req/s | Served req/s | Preview p50 / p95 | Confirm p50 / p95 | Dropped | API CPU avg | PostgreSQL CPU avg | Event-loop p99 max |
|---|---|---|---|---|---|---|---|
| 100 | 102.1 | 4.9 / 11.2 | 32.9 / 52.0 | 4 | 48 % | 29 % | 20 ms |
| 200 | 202.1 | 4.5 / 55.8 | 28.4 / 125.8 | 23 | 62 % | 49 % | 21 ms |
| **250** | **251.5** | 5.2 / 141.9 | 30.8 / 190.7 | 68 | 77 % | 63 % | 24 ms |
| 300 | 298.3 | 9.6 / 259.8 | 41.7 / 520.5 | 285 | 85 % | 74 % | 29 ms |
| **350** | **312.1** | 331 / 632 | 983 / 1,549 | 2,157 | **94 %** | 75 % | 38 ms |
| 400 | 296.6 | 545 / 755 | 1,709 / 1,967 | 6,841 | 100 % | 69 % | 40 ms |
| 600 | 278.8 | 882 / 1,116 | 2,695 / 3,028 | 27,012 | 94 % | 73 % | 41 ms |
| 800 | 279.6 | 1,142 / 1,389 | 3,537 / 3,814 | 45,773 | 93 % | 68 % | 42 ms |
| 1,000 | 282.4 | 1,391 / 1,701 | 4,334 / 4,618 | 64,403 | 98 % | 63 % | 44 ms |
| 1,300 | 280.9 | 1,490 / 1,763 | 4,577 / 4,911 | 93,998 | 93 % | 64 % | 40 ms |

- **Up to 300 req/s served keeps up with offered.** Latency rises from 200 req/s (preview p95 56 ms); at 250 req/s both
  preview p95 (142 ms) and confirm p95 (191 ms) are inside their targets of 150 and 300 ms: **about 250 req/s is the
  comfortable limit of one instance with the targets met.** At 300 req/s both are outside.
- **Above 350 req/s** served drops slightly (to about 280) and latency keeps growing as requests queue for the single
  JavaScript thread; the event-loop p99 stays under 50 ms, so the process is busy, not blocked.
- **Confirm is about 3× slower than preview under load**: it takes three advisory locks (technician, bay, car) and runs
  in a transaction, so it waits for a pool connection behind the previews.
- **Against the 2026-12-19 run:** the same shape and limit, with the peak 3 % higher (312 against 303 req/s) and confirm
  p95 lower between 250 and 400 req/s (for example 191 against 282 ms at 250). The single bookings read under the lock
  (D-44) saves a query per confirm; the larger table costs nothing that shows here.

### S4 contention: 200 users on 5 overlapping slots, 5 minutes

| Served req/s | Confirm p50 / p95 / p99 | Confirmed (new bookings) | Lost races (409) | Previews already taken | Failed | Overlaps (technician / bay / car) |
|---|---|---|---|---|---|---|
| 204.7 | 1,497 / 1,841 / 2,911 | 120 (115) | 20,072 | 21,040 | 0 | **0 / 0 / 0** |

Each user previews, then confirms the previewed pair (D-41), as the UI does; every winner cancels again within a second,
so the five slots keep being fought over for the whole run. Half the previews already find the slot taken; of the
20,192 confirms, 120 won and 20,072 lost the race with `409 sch.resource_unavailable`. The lock is where the time goes
(`pg_advisory_xact_lock`: 60,576 calls, three per confirm, mean 10.4 ms, mostly waiting), which is the point of it.

**8 failed checks (0.01 %), a fault of the test script.** k6 counted 120 confirms but the database 115 new bookings:
five times, two simulated users had picked the same customer, car, slot and pair, so D-42 treated the second confirm as
a retry and answered with the first user's booking. Both users then cancelled it, and the second cancel was refused
(`409 core.status_change_not_allowed`). The script now gives each simulated user its own customer; the next run
measures it.

### S5 spike: 65 → 650 → 65 req/s

| Window | Preview p50 / p95 / p99 | Confirm p95 |
|---|---|---|
| Before (2 min) | 4.9 / 9.2 / 17.5 | |
| Spike (650 offered, 1 min) | 956 / 1,270 / 2,147 | 3,184 (whole run) |
| First minute after | 4.8 / 8.5 / 37.2 | |
| Recovered (last minute) | 4.8 / 7.8 / 12.1 | 42.1 |

Served 107 req/s over the 5 minutes, 0 failed, 16,450 dropped during the spike. Latency was back to normal within the
first minute after the spike; the "recovered" thresholds passed. Same picture as the 2026-12-19 run.

### S6 soak: 65 req/s for 30 minutes

| Served req/s | Preview p50 / p95 / p99 | Confirm p50 / p95 / p99 | Failed | Dropped | Overlaps (technician / bay / car) |
|---|---|---|---|---|---|
| 65.3 | 4.8 / 9.0 / 22.9 | 29.2 / 42.2 / 75.3 | 0 | 10 | 0 / 0 / 0 |

- **Memory flat:** API resident memory averaged 222 MB in the first 15 minutes and 226 MB in the second, 224–227 MB in
  the last 20 minutes; the JS heap moved between 49 and 86 MB with garbage collection and did not climb.
- **Outbox:** at most 0.42 s behind; 4,344 bookings and 437 cancels, on top of the million already in the table.
- **Connections:** at most 11 (the pool of 10 plus the sampler).

### Phase 1 with Kafka, RabbitMQ and Redis

Same load and image, with the three services configured and the worker running (minimum sizes, D-34):

| Adapters | Served req/s | Preview p50 / p95 / p99 | Confirm p50 / p95 / p99 | Failed | Overlaps |
|---|---|---|---|---|---|
| In memory | 65.6 | 4.9 / 8.6 / 16.1 | 29.4 / 41.6 / 60.9 | 0 | 0 / 0 / 0 |
| **Kafka, RabbitMQ, Redis, worker** | 65.6 | 5.2 / 11.5 / 48.1 | 30.5 / 51.6 / 102.4 | 0 | 0 / 0 / 0 |

- **Passes all targets.** The extra network hops cost a few milliseconds at p95 and more at p99; API CPU averaged 29 %.
- **Events flowed through Kafka:** sampled every 10 seconds, the outbox never held more than 2 unpublished events, at
  most 0.41 s old.
- **Not collected this time:** the Redis hit rate (the 2026-12-19 run measured 98.6 % for dealerships and service
  types) and the worker's notification count. The worker logs at `warn` here and has no metrics port (AS-12); the
  adapter tests and the step-6 smoke test cover that path.

## What the database spends its time on (phase 1)

Top statements by total time from `pg_stat_statements` (10 minutes, a million rows in `sch_appointment`):

| Statement | Calls | Mean | 2026-12-19 (≤ 6,732 rows) |
|---|---|---|---|
| Bookings of a dealership in the window (`sch`, range index D-45) | 32,954 | 0.08 ms | 0.01 ms |
| Insert appointment (`sch`) | 1,453 | 1.21 ms | 0.35 ms |
| Technicians of a dealership with skills (`wks`) | 32,954 | 0.05 ms | 0.05 ms |
| Bays of a dealership (`wks`) | 32,954 | 0.02 ms | 0.02 ms |
| Customer by id (`cus`) | 34,755 | 0.02 ms | 0.02 ms |

A million rows make the two `sch` statements slower but still small: the bookings read stays under a tenth of a
millisecond because the range index reads only the rows in the window, and the insert (1.2 ms) now maintains larger
indexes, among them the three exclusion constraints. Each preview costs about five small queries; the time still goes
into the Node process that makes them (Prisma, validation, JSON), which is why one CPU is the limit.

## What to do with this

1. **Scale out before phase 2**, as planned: 3 API instances of 1 CPU each (about 250 req/s each within the targets)
   cover 650 req/s. The pool (10 × 3 = 30) stays below `max_connections` 50. With Redis configured the rate limits are
   shared by the instances (D-40); each instance needs its own `SNOWFLAKE_WORKER_ID`.
2. **If one instance must carry more**, cheaper previews help most: cache the technicians and bays of a dealership for a
   short time (they change rarely), or answer preview from the precomputed availability model of phase 2.
3. **Phase 3 (2,600 req/s)** needs about 11 instances of this size and a PostgreSQL that serves them: at 300 req/s the
   database already used about three quarters of its two cores. That is why the expansion plan moves previews off the
   primary before then: a read replica (phase 1), the availability read model (phase 2), sharding by dealership
   (phase 3).

## Notes

- **Earlier runs.** The first suite (before D-37) planned rates in previews/s and gave k6 only 1 GiB, which ran out of
  memory. The second (2026-12-19) started with 3 appointments and confirmed without a technician and bay (before D-41);
  where this page compares, it means that run. Both agree with this one within noise where they measured the same thing.
- **Raw files** of this run: `HubCore/load/results/20261220T*` (k6 summary, SQL checks, resource samples every 10 s,
  limits). They are committed with the repository; the sync to the dev box no longer deletes them (AI log #40). The
  2026-12-19 files were removed; they remain in the git history.
