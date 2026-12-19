# Load-test results

Results of the runs planned in [load-test-plan.md](load-test-plan.md), 2026-12-19, second run (D-37). **Indicative, not
a benchmark:** the dev box is shared with other work, and k6 runs on the same machine (on its own cores). The numbers
show where one small instance stands and what limits it; they are not a promise for production hardware.

## Setup

| | |
|---|---|
| API | Production image (`HubCore/Dockerfile`), **1 CPU, 1 GiB** (pinned to core 1), Node heap 768 MB, `DB_POOL_MAX=10`, `LOG_LEVEL=warn`, in-memory event bus, queue and cache; rate limits off (`0`) |
| PostgreSQL 18 | **2 CPUs, 1 GiB** (cores 2–3), `shared_buffers` 256 MB, `max_connections` 50, `pg_stat_statements` |
| k6 2.4.0 | 2 CPUs, 2 GiB (cores 6–7), TypeScript scripts in `HubCore/load/`, open model (the arrival rate is fixed, a slow server cannot slow the test down) |
| Data | Load seed: 503 dealerships, 2,519 technicians, 1,753 bays, 5,020 customers, 7,592 vehicles |
| Traffic | Per simulated customer: master data, about 20 previews, one confirm with an `Idempotency-Key` (5 % retried with the same key), 10 % cancelled, a list |
| Code | Built 11:32 UTC: includes the batch name lookups, D-35 and D-36; not yet D-39 (rate limits, off here anyway) or D-40 |

**Units.** Every rate is in **requests per second (req/s), all endpoints together**. *Offered* is what k6 was told to
send; *served* is what the API answered. When the API keeps up the two match; past its limit k6 drops the iterations it
cannot start in time ("dropped"), and served stays below offered. Latency columns are milliseconds. The container limits
were read back with `docker inspect` before each run (`*.limits` files).

## Summary

- **Phase 1 fits easily.** At 65 req/s: preview p95 **9.3 ms**, confirm p95 **45.0 ms**, against targets of 150 and
  300 ms. **No failed request in any of the 18 runs.**
- **No double booking, ever.** After every run an SQL check looks for overlapping confirmed appointments per technician
  and per bay: **0 and 0 in all 18 runs**, including the contention run with 53,085 lost races.
- **One instance serves at most about 300 req/s.** Served rises with offered up to 300 req/s, peaks at **303 req/s**,
  then stays near 280 however much more is offered (up to 1,300). At that point the API's single CPU is at 100 % while
  PostgreSQL uses about 65 % of its two cores: the limit is the Node process, not the database. Nothing fails; latency
  grows and k6 drops what it cannot send.
- **Phase 2 (650 req/s) and phase 3 (2,600 req/s) do not fit one instance**, as the expansion plan assumes: phase 2 needs
  about 3 instances of this size (the API is stateless; the locks and constraints sit in PostgreSQL).
- **It recovers from a 10× spike** within the first minute after it, and **runs 30 minutes at phase-1 load without
  drift**.
- **With Kafka, RabbitMQ and Redis** phase 1 still passes: every event published, 98.6 % cache hits.

## Results

### S2 load, 10 minutes per phase

| Phase | Offered req/s | Served req/s | Preview p50 / p95 / p99 | Confirm p50 / p95 / p99 | Dropped | Failed | Targets |
|---|---|---|---|---|---|---|---|
| Pilot | 6.5 | 7.0 | 5.0 / 9.1 / 15.5 | 29.9 / 37.6 / 58.4 | 0 | 0 | pass |
| **Phase 1** | **65** | **65.7** | 4.7 / 9.3 / 22.8 | 29.3 / 45.0 / 81.1 | 3 | 0 | **pass** |
| Phase 2 | 650 | 279.5 | 935 / 1,182 / 1,301 | 3,129 / 3,461 / 3,803 | 157,702 | 0 | fail (latency) |
| Phase 3 | 2,600 | 286.7 | 1,535 / 1,850 / 2,012 | 5,090 / 5,553 / 5,765 | 1,103,972 | 0 | fail (latency) |

API CPU averaged 7 % (pilot), 28 % (phase 1), and 100 % in phases 2 and 3; PostgreSQL 6 %, 20 %, 68 %, 67 %.

### S3 stress, 2 minutes per step

| Offered req/s | Served req/s | Preview p50 / p95 | Confirm p50 / p95 | Dropped | API CPU avg | PostgreSQL CPU avg | Event-loop p99 max |
|---|---|---|---|---|---|---|---|
| 100 | 102 | 4.9 / 13.8 | 31.7 / 59.6 | 15 | 48 % | 25 % | 20 ms |
| 200 | 200.5 | 4.6 / 76.0 | 28.5 / 148.8 | 192 | 61 % | 49 % | 31 ms |
| 250 | 249.6 | 5.1 / 177.4 | 30.5 / 282.3 | 319 | 84 % | 50 % | 27 ms |
| 300 | 297.5 | 22.2 / 306.0 | 67.7 / 613.1 | 403 | 88 % | 68 % | 30 ms |
| **350** | **303** | 361 / 669 | 1,144 / 1,726 | 2,732 | **101 %** | 70 % | 43 ms |
| 400 | 288.8 | 568 / 773 | 1,902 / 2,195 | 7,506 | 94 % | 68 % | 44 ms |
| 600 | 277.4 | 875 / 1,134 | 2,972 / 3,296 | 27,107 | 99 % | 62 % | 40 ms |
| 800 | 280.9 | 1,131 / 1,364 | 3,808 / 4,065 | 45,590 | 98 % | 63 % | 41 ms |
| 1,000 | 277 | 1,432 / 1,717 | 4,755 / 5,089 | 65,101 | 95 % | 65 % | 44 ms |
| 1,300 | 277.3 | 1,492 / 1,790 | 4,949 / 5,303 | 94,373 | 97 % | 68 % | 47 ms |

- **Up to 300 req/s served keeps up with offered.** Latency already rises from 200 req/s (preview p95 76 ms), and at
  250 req/s confirm p95 (282 ms) is just inside its 300 ms target: **about 250 req/s is the comfortable limit of one
  instance with the targets met.**
- **Above 350 req/s** served drops slightly (to about 280) and latency keeps growing as requests queue for the single
  JavaScript thread; the event-loop p99 stays under 50 ms, so the process is busy, not blocked.
- **Confirm is about 3× slower than preview under load**: it takes the two advisory locks and runs in a transaction, so
  it waits for a pool connection behind the previews.

### S4 contention: 200 users on 5 overlapping slots, 5 minutes

| Served req/s | Confirm p50 / p95 / p99 | Confirmed | Lost races (409) | Failed | Overlaps (technician / bay) |
|---|---|---|---|---|---|
| 177.7 | 1,092 / 1,515 / 1,907 | 163 | 53,085 | 0 | **0 / 0** |

Every winner cancels again at once, so the slots keep being fought over for the whole run. The database count matches
k6: 176 appointments afterwards, the 163 winners plus the 13 of the smoke run before it. The advisory lock is where the
time goes (`pg_advisory_xact_lock`: 37,026 calls, mean 12.4 ms, mostly waiting), which is the point of it.

### S5 spike: 65 → 650 → 65 req/s

| Window | Preview p50 / p95 / p99 | Confirm p95 |
|---|---|---|
| Before | 4.9 / 10.7 / 31.8 | |
| Spike (650 offered) | 944 / 1,238 / 1,306 | 3,347 (whole run) |
| First minute after | 4.8 / 11.4 / 38.4 | |
| Recovered | 4.8 / 8.1 / 13.1 | 40.9 |

Served 108.3 req/s over the 5 minutes, 0 failed, 16,015 dropped during the spike. Latency was back to normal within the
first minute after the spike; the "recovered" thresholds passed.

### S6 soak: 65 req/s for 30 minutes

| Served req/s | Preview p50 / p95 / p99 | Confirm p50 / p95 / p99 | Failed | Dropped | Overlaps |
|---|---|---|---|---|---|
| 65.3 | 4.8 / 10.0 / 31.5 | 29.1 / 46.8 / 110.4 | 0 | 38 | 0 / 0 |

- **Memory flat:** API resident memory averaged 236 MB in the first 15 minutes and 240 MB in the second, 237–241 MB in
  the last 20 minutes; the JS heap moved between 51 and 86 MB with garbage collection and did not climb.
- **Outbox:** at most 0.48 s behind; 4,370 bookings and 453 cancels.
- **Connections:** at most 11 (the pool of 10 plus the sampler).

### Phase 1 with Kafka, RabbitMQ and Redis

Same load and image, with the three services configured and the worker running (minimum sizes, D-34):

| Adapters | Served req/s | Preview p50 / p95 / p99 | Confirm p50 / p95 / p99 | Failed | Overlaps |
|---|---|---|---|---|---|
| In memory | 65.7 | 4.7 / 9.3 / 22.8 | 29.3 / 45.0 / 81.1 | 0 | 0 / 0 |
| **Kafka, RabbitMQ, Redis, worker** | 65.7 | 5.0 / 13.5 / 51.9 | 29.0 / 56.0 / 105.2 | 0 | 0 / 0 |

- **Passes all targets.** The extra network hops cost a few milliseconds at p95 and more at p99; API CPU averaged 31 %.
- **Events flowed through Kafka:** after the run **0 of 1,620** outbox rows were unpublished.
- **Redis served the cache:** 70,197 hits and 1,020 misses (98.6 % hit rate) for dealerships and service types.
- **Not shown by this run:** that the worker sent every notification. It logs at `warn` in this setup and has no metrics
  port (AS-12), so its job count was not collected. The adapter tests and the step-6 smoke test cover that path.

## What the database spends its time on (phase 1)

Top statements by total time from `pg_stat_statements` (10 minutes):

| Statement | Calls | Mean |
|---|---|---|
| Technicians of a dealership with skills (`wks`) | 32,960 | 0.05 ms |
| Customer by id (`cus`) | 34,761 | 0.02 ms |
| Bays of a dealership (`wks`) | 32,960 | 0.02 ms |
| Vehicle by id (`cus`) | 32,960 | 0.02 ms |
| Insert appointment (`sch`) | 1,461 | 0.35 ms |
| Overlapping appointments (`sch`) | 34,421 | 0.01 ms |

Every statement is well under a millisecond, so indexes are not a problem at this size. Each preview costs about five
small queries; the time goes into the Node process that makes them (Prisma, validation, JSON), which is why one CPU is
the limit.

## What to do with this

1. **Scale out before phase 2**, as planned: 3 API instances of 1 CPU each (about 250 req/s each within the targets)
   cover 650 req/s. The pool (10 × 3 = 30) stays below `max_connections` 50. With Redis configured the rate limits are
   shared by the instances (D-40); each instance needs its own `SNOWFLAKE_WORKER_ID`.
2. **If one instance must carry more**, cheaper previews help most: cache the technicians and bays of a dealership for a
   short time (they change rarely), or answer preview from the precomputed availability model of phase 2.
3. **Phase 3 (2,600 req/s)** needs about 11 instances of this size and a PostgreSQL that serves them: at 300 req/s the
   database already used about two thirds of its two cores. That is why the expansion plan moves previews off the
   primary before then: a read replica (phase 1), the availability read model (phase 2), sharding by dealership
   (phase 3).

## Notes

- **First run.** The first suite (before D-37) planned rates in previews/s and gave k6 only 1 GiB, which ran out of
  memory in phase 3 and the top stress step. Its results were deleted before this run; the numbers that both runs
  measured agree within noise (phase 1 then: 65.7 req/s, preview p95 8.6 ms, confirm p95 41.5 ms).
- **Raw files** of this run: `HubCore/load/results/` (k6 summary, SQL checks, resource samples every 10 s, limits).
  They are committed with the repository; the sync to the dev box no longer deletes them (AI log #40).
