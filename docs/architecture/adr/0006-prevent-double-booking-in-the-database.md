# ADR-0006: Prevent double booking in the database

| | |
|---|---|
| Status | Accepted |
| Date | 2026-12-18 |
| Deciders | Project owner |
| Log | D-06, D-09 |

## Context
Two customers can confirm the same technician or bay for overlapping times at the same moment. A check-then-insert in application code alone has a race window. The technician and bay tables are owned by the `wks` module, not by `sch` (ADR-0008), so `sch` must not lock their rows.

## Decision drivers
- **Zero double bookings**, provable by a concurrency test.
- A clean `409` with a suggestion for the loser, not a raw database error.
- Contention only between bookings that really compete (same technician or bay).
- No dependency on optional infrastructure (Redis, brokers).
- Respect module ownership of tables.

## Options considered
| Option | For | Against |
|---|---|---|
| Application check only | Simple | Race condition: double bookings under load |
| `SELECT … FOR UPDATE` on technician and bay rows | Standard pattern | Locks rows of tables owned by `wks`; couples modules |
| `SERIALIZABLE` isolation with retries | No explicit locks | Retry storms under contention; harder to give a clean 409 |
| Redis distributed lock | Works across services | Correctness depends on Redis; extra failure mode |
| Lock per dealership | Very simple | Serialises unrelated bookings in a busy dealership |
| **Advisory transaction locks on technician id and bay id + exclusion constraints** | Narrow locks inside `sch`; database is the final guard | Raw SQL; lock order must be fixed |

## Decision
In the confirm transaction, `sch` takes `pg_advisory_xact_lock` on a hash of the chosen **technician id** and **bay id** (and the **vehicle id**, D-43), always **in sorted order** (no deadlocks), re-checks overlaps in `sch_appointment`, then inserts. As the final guard, `sch_appointment` has **exclusion constraints** (`btree_gist`): no two `confirmed` rows may share a technician, a bay or (since D-43) a vehicle, with overlapping `tstzrange(start_at, end_at, '[)')`. A constraint violation is mapped to the same `409 sch.resource_unavailable`.

## Consequences
**Positive**
- Correct even if a future code path forgets the lock.
- The loser of a race gets a meaningful `409` with a new suggestion.
- Bookings for different technicians and bays never wait on each other.
- `sch` never touches `wks` tables.

**Negative / risks**
- Advisory lock keys are hashes; a collision would only cause an unnecessary wait, never a wrong result (the constraint stays the guard).
- Raw SQL in migrations and the repository. Mitigation: isolated in `data/`, covered by integration tests and a parallel-confirm test (20 requests → exactly one `201`).

## Links
- [Scheduling spec](../../modules/sch/README.md) · [BR-SCH-04, 05, 06, 09](../../modules/sch/business-rules.md) · [System design §8.1](../system-design.md#81-preview--confirm-happy-path-and-race)
