# ADR-0005: PostgreSQL with Prisma

| | |
|---|---|
| Status | Accepted |
| Date | 2026-12-18 |
| Deciders | Project owner |
| Log | D-05 |

## Context
The challenge requires a persistent database. Bookings need strong consistency on overlapping time ranges; the system must grow to many dealerships (replicas, partitioning, possibly sharding by dealership).

## Decision drivers
- Database-level guarantees for time-range conflicts.
- Transactions and locking suitable for concurrent booking.
- Scales with replicas and partitioning.
- Typed data access and reviewable migrations.
- Easy for a reviewer to run.

## Options considered
| Option | For | Against |
|---|---|---|
| SQLite | Zero setup | One writer at a time; no range exclusion constraints; not production-shaped |
| MySQL | Widely used | No exclusion constraints on ranges; weaker range types |
| MongoDB | Flexible documents | Multi-document transactions and overlap guarantees are awkward |
| **PostgreSQL 18** | `tstzrange`, `btree_gist` **exclusion constraints**, advisory locks, partitioning, replicas, JSONB | Needs Docker for local runs |

Data access: TypeORM, Drizzle, Knex, raw `pg`, **Prisma**.

## Decision
**PostgreSQL 18** (Docker Compose locally) with **Prisma 7** via `@prisma/adapter-pg`, a **multi-file schema** (`prisma/schema/<prefix>.prisma`, one per module), migrations committed. Raw SQL only where Prisma has no syntax (exclusion constraints, advisory locks), kept in a module's `data/` with a test. Ids are UUIDv7; instants are `timestamptz` in UTC.

## Consequences
**Positive**
- The database itself can forbid overlapping bookings (ADR-0006).
- Typed queries; schema split by module matches ownership (ADR-0008).
- Clear growth path: read replica → partitioning → sharding by dealership.

**Negative / risks**
- Prisma cannot express exclusion constraints or advisory locks. Mitigation: hand-written SQL migration and a small typed raw query, both tested.
- Reviewers need Docker. Mitigation: one `docker compose up postgres` command; everything else in-memory by default.

## Links
- [ADR-0006](0006-prevent-double-booking-in-the-database.md) · [Expansion plan](../expansion-plan.md)
