# Architecture Decision Records

One record per significant, hard-to-reverse choice: the context, the options that were considered, the decision and its consequences. Smaller decisions stay in the short log [project/decisions.md](../../project/decisions.md); each ADR names the log entries (D-nn) it expands.

| ADR | Title | Status | Log |
|---|---|---|---|
| [0001](0001-record-architecture-decisions.md) | Record architecture decisions | Accepted | D-02 |
| [0002](0002-scenario-a-backend-first.md) | Build Scenario A, backend in full, thin UI as client stand-in | Accepted | D-01, D-11, D-12 |
| [0003](0003-modular-monolith-with-module-prefixes.md) | Modular monolith in an Nx workspace, one prefix per module | Accepted | D-05, D-10 |
| [0004](0004-nestjs-on-fastify.md) | NestJS on the Fastify adapter | Accepted | D-05 |
| [0005](0005-postgresql-and-prisma.md) | PostgreSQL with Prisma | Accepted | D-05 |
| [0006](0006-prevent-double-booking-in-the-database.md) | Prevent double booking in the database | Accepted | D-06, D-09 |
| [0007](0007-preview-then-confirm-booking.md) | Preview, then confirm; automatic assignment; no holds | Accepted | D-03, D-04, D-15 |
| [0008](0008-master-data-in-separate-modules.md) | Master data in separate modules behind ports | Accepted | D-08, D-09 |
| [0009](0009-outbox-and-optional-infrastructure.md) | Transactional outbox; Kafka, RabbitMQ and Redis only when configured | Accepted | D-07 |
| [0010](0010-error-model-and-catalog.md) | One error model with a code catalog | Accepted | D-15, D-18 |
| [0011](0011-contract-first-api-with-scalar.md) | OpenAPI generated from Zod, Scalar reference, generated client | Accepted | D-12, D-13 |
| [0012](0012-testing-strategy.md) | Vitest with Testcontainers; one test per business rule | Accepted | D-05, D-22 |
| [0013](0013-hubweb-stack.md) | HubWeb on Vite, React and shadcn/ui | Accepted | D-12 |
| [0014](0014-docs-organised-by-scope.md) | Documentation organised by scope | Accepted | D-20 |

## Writing a new ADR
1. Copy [template.md](template.md) to `NNNN-short-title.md` with the next number.
2. Fill in context, options (at least two, including "do nothing" where it makes sense), decision and consequences.
3. Status starts as **Proposed**; it becomes **Accepted** when the project owner agrees.
4. Never edit an accepted ADR's decision. To change it, write a new ADR and mark the old one **Superseded by ADR-NNNN**.
5. Add a row to the table above and a D-nn entry to the decision log.
