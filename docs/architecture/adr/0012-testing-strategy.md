# ADR-0012: Vitest with Testcontainers; one test per business rule

| | |
|---|---|
| Status | Accepted |
| Date | 2026-12-18 (updated 2026-12-19: latest versions, D-22) |
| Deciders | Project owner |
| Log | D-05, D-22 |

## Context
The core guarantees (no double booking, correct overlap handling across time zones, events written with changes) depend on PostgreSQL behaviour: exclusion constraints, advisory locks, transactions. Much of the code is AI-assisted, so tests are also the main way to verify its output.

## Decision drivers
- Test the real database where correctness depends on it.
- Fast feedback for pure business rules.
- Every business rule traceable to a test.
- Prove concurrency safety, not just assert it.

## Options considered
| Option | For | Against |
|---|---|---|
| Jest 30 + `@swc/jest` | Long-time Nest default | NestJS 12 is ESM-only and Jest runs ESM only in experimental mode; two runners in the repo (Vitest in HubWeb) |
| **Vitest 5 + `unplugin-swc`** | Native ESM, fast, same runner as HubWeb; swc emits the decorator metadata Nest needs | Newer for Nest than Jest; `unplugin-swc` must stay configured (a guard test checks it) |
| Mock the database / in-memory DB | Fast | Cannot test exclusion constraints, locks, real SQL |
| **Testcontainers PostgreSQL** | Real behaviour, isolated per run | Needs Docker; slower than unit tests |

## Decision
- Backend: **Vitest 5 with `unplugin-swc`** (decorator metadata), Fastify `inject` for HTTP, **Testcontainers** for PostgreSQL (and for Kafka, RabbitMQ, Redis in `pnpm test:infra`), faker for synthetic data.
- Levels: unit (pure rules, ports faked) → integration (repositories on PostgreSQL) → end-to-end (HTTP through the app) → concurrency (50 parallel confirms of one technician and bay, exactly one `201`; see `concurrency.e2e.test.ts`).
- **One test per business rule with the rule id in its name** (`BR-SCH-04 …`); state machines table-driven.
- Architecture tests: boundary lint, cross-module foreign keys only in allowed directions (D-24), error catalog ↔ code, committed OpenAPI is current.
- Gates: ≥ 80 % line coverage on `domain/`; every `BR-*` rule mapped to a test.
- HubWeb uses Vitest (Vite-native) with Testing Library, MSW and `vitest-axe`.

## Consequences
**Positive**
- The claims in the docs are executable.
- AI-written code is checked against rules written independently of it.

**Negative / risks**
- Docker required for integration tests. Mitigation: unit tests run without it; CI provides Docker.
- Slower full run. Mitigation: Nx affected-only runs; infra adapter tests separated.

## Links
- [System design §12](../system-design.md#12-testing-strategy) · [Business rules](../../modules/sch/business-rules.md)
