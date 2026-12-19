# ADR-0009: Transactional outbox; Kafka, RabbitMQ and Redis only when configured

| | |
|---|---|
| Status | Accepted |
| Date | 2026-12-18 |
| Deciders | Project owner |
| Log | D-07 |

## Context
Bookings should notify other systems (dealer management, CRM, notifications) and trigger jobs (confirmation messages). The assessment weighs scalability, so the design should show production-grade messaging. At the same time a reviewer must be able to run the project with minimal setup.

## Decision drivers
- An event is published **if and only if** the change committed.
- Show a realistic, scalable integration backbone.
- Run with PostgreSQL alone for reviewers and tests.
- Booking correctness never depends on optional infrastructure.

## Options considered
| Option | For | Against |
|---|---|---|
| Publish to the broker inside the request | Simple | Lost or phantom events when the broker or the transaction fails |
| No messaging, describe it on paper | Least effort | Weak scalability story |
| Always run Kafka, RabbitMQ and Redis | Realistic | Heavy for reviewers; slow tests |
| **Outbox + ports with in-memory default; real adapters switched on by config** | Correct events; realistic when configured; light by default | More code (ports, adapters, config) |

## Decision
- Every state change writes its event to **`plt_outbox` in the same transaction**. A relay (`scheduler-worker`, or in-process when no worker runs) reads unpublished rows with `FOR UPDATE SKIP LOCKED`, publishes them and marks them sent, with retries. Delivery is at least once; consumers de-duplicate by event id.
- Three platform ports with an **in-memory adapter by default** and a real adapter **only when its setting is present**:

| Port | Real adapter | Setting | Used for |
|---|---|---|---|
| `EventBus` | Kafka (`@confluentinc/kafka-javascript`) | `KAFKA_BROKERS` | domain events, keyed by `dealershipId` |
| `JobQueue` | RabbitMQ (`amqplib`) | `RABBITMQ_URL` | notification jobs, retries, dead-letter |
| `Cache` | Redis (`ioredis`) | `REDIS_URL` | reference data (dealerships, service types) |

- `docker compose --profile full up` starts all three; the default profile starts only PostgreSQL.
- Double-booking prevention stays entirely in PostgreSQL (ADR-0006).

**Implementation (step 6)**
- Relay (`@plt/events` `OutboxRelay`): batches of 100 in `created_at` order; a failed publish counts an attempt, stores the error and sets `next_attempt_at` (1 s, 2 s, 4 s … max 5 min). Published rows are deleted after 7 days. Where it runs is decided by D-27.
- Kafka: one topic per event type (created by the app, 3 partitions), key = `partitionKey` (dealership id) so one dealership's events stay in order; idempotent producer, `acks=all`; one consumer group per handler.
- RabbitMQ: queue `<job>`, a `<job>.retry` queue that dead-letters back after the backoff, and `<job>.dlq` after the last attempt (default 3); message id = job id.
- Redis: keys prefixed `hub:`, TTL per entry; a Redis error is a cache miss, never a failed request.
- Each port has one contract test suite (`@plt/testing` `eventBusContract`, `jobQueueContract`, `cacheContract`) run against the in-memory adapter in `pnpm test` and against the real one in `pnpm test:infra`.
- Every process sharing a database must use the same `KAFKA_BROKERS` setting (D-27).

## Consequences
**Positive**
- Reliable events with no dual-write problem.
- One command for reviewers; the full stack is one flag away.
- Adapters are tested individually (Testcontainers, `pnpm test:infra`); the default test run stays fast.

**Negative / risks**
- Behaviour differs slightly between in-memory and real adapters (e.g. delivery timing). Mitigation: same port contract tests run against both kinds.
- More moving parts in production. Mitigation: `/ready` reports each configured adapter; outbox lag is a metric with an alert.

## Links
- [System design §8.3](../system-design.md#83-events-and-jobs) · [Conventions §6](../conventions.md#6-events) · [Expansion plan](../expansion-plan.md)
