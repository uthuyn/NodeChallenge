---
paths:
  - "HubCore/**"
---

# Backend rules (HubCore)

Full conventions: `docs/architecture/conventions.md`. Error model: `docs/architecture/errors.md`.

## Layout
- `apps/<name>/` composition roots only (`scheduler-api`, `scheduler-worker`): wiring, no business rules.
- `libs/plt/<name>/` technical platform (config, http, paging, errors, db, events, jobs, cache, health, testing). No business rules. `@plt/paging` is storage- and HTTP-neutral, so domain services may use it; `@plt/http` is for `api/` and apps only.
- `libs/integrations/<name>/` adapters for Kafka, RabbitMQ, Redis. Depend on platform only.
- `libs/modules/<prefix>/` one module per prefix, same shape in each:
  `src/index.ts` (public API) · `<prefix>.module.ts` · `api/` (controllers, `dto/` Zod schemas) · `domain/` (pure rules, services, ports, errors) · `data/` (Prisma repositories, mappers, adapters) · `handlers/` · `test/`.
- Every lib has a `project.json` with tags: `type:*`, plus `layer:*` and `scope:<prefix>` for modules. Lint enforces them.

## Layers
- Controllers map DTO ⇄ service and nothing else. Paths come from the `@plt/http` helpers (`commandPath`, `itemCommandPath`, `itemPath`).
- `domain/` has no HTTP, no Nest request objects and no Prisma, and never imports its own `api/` or `data/`. It calls `data/` through an interface it owns (a port). Lint enforces this, plus no `new Date()` / `Date.now()` there.
- Responses are mapped explicitly; never return a Prisma row.
- `sch` reaches master data only through its ports (`DealershipDirectory`, `WorkshopDirectory`, `ServiceCatalog`, `CustomerDirectory`); master-data modules never import `sch`.

## Code
- ESM: relative imports end in `.js` (`./booking.service.js`); libs are imported by alias (`@plt/config`, `@mod/wks`).
- DTOs are Zod 4 schemas, one per use case, attached with `@Body({ schema })` / `@Param('id', { schema })` / `@Query({ schema })`. Nest's `StandardSchemaValidationPipe` validates them.
- Config only through `@plt/config` (`APP_CONFIG`). Time through an injected clock, never `new Date()` in domain code.
- Errors extend `DomainError(code, params)`; the HTTP status comes from the catalog. Codes are `core.<reason>` or `<prefix>.<reason>`, and only the owning module throws its own codes.
- Ids are UUIDv7. Instants are `timestamptz` in UTC; local time only at the edges (opening hours, display).

## Data
- Tables `<prefix>_<entity>`, schema file `prisma/schema/<prefix>.prisma`. A module writes only its own tables.
- Foreign keys across modules are kept while modules share one database (D-24): allowed directions only (`sch` → `dlr`/`wks`/`cat`/`cus`, `wks` → `dlr`, `cat` → `wks`), `onDelete: Restrict`. Back-relation fields on the referenced model are named `<ownerPrefix><Entities>` (`wksTechnicians`) and never used in queries. References are still checked through the ports; the keys are a safety net.
- Apps connect as the runtime role `hub_app` (rows only, D-40); migrations run as the owner `hub`. A new table needs no grant (default privileges), and the `db-roles` test checks every table.
- Migrations are forward-only. Raw SQL only where Prisma has no syntax (exclusion constraints, advisory locks, range queries such as `&&`), with every value bound.

## Tests
- Vitest. Unit tests for pure rules (no DB); integration tests on Testcontainers PostgreSQL; e2e through `app.inject`.
- Test apps connect with `db.appUrl` (as `hub_app`); only fixtures that need DDL (fault-injection triggers) use the owner's `db.url`.
- Name tests after the rule: `it('BR-SCH-04 rejects a technician who is already booked', ...)`.
- `vitest.shared.ts` keeps swc's `decoratorMetadata` on; without it Nest injection silently yields `undefined`.
