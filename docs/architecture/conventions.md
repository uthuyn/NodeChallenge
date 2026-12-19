# Conventions

Rules every module follows. Module docs only describe what is specific to them.

## 1. One prefix per module
Each module has a short, unique, lower-case prefix (2–4 letters). It is used **everywhere**, so any clue (URL, log line, table, error, event) leads to the code.

| Where | Pattern | Example (`sch`) |
|---|---|---|
| Code folder | `HubCore/libs/modules/<prefix>/` | `libs/modules/sch/` |
| Docs folder | `docs/modules/<prefix>/` | `docs/modules/sch/` |
| UI folder | `HubWeb/src/modules/<prefix>/` | `src/modules/sch/booking/` |
| Import alias | `@mod/<prefix>` (public `index.ts` only); platform `@plt/<name>` | `@mod/sch` |
| API route | `/v1/<prefix>/<plural-kebab-resource>` | `/v1/sch/appointments` |
| Table | `<prefix>_<entity>` (snake_case, singular) | `sch_appointment` |
| Prisma schema file | `prisma/schema/<prefix>.prisma` | `prisma/schema/sch.prisma` |
| Error code | `<prefix>.<reason>`; generic `core.<reason>` | `sch.resource_unavailable` |
| Event | `<prefix>.<entity>.<action>` (past tense), versioned | `sch.appointment.confirmed` v1 |
| Business rule | `BR-<PREFIX>-nn` | `BR-SCH-04` |
| Nx tags | `type:module`, `layer:<layer>`, `scope:<prefix>` | `scope:sch` |
| Metrics | `<prefix>_<name>_<unit>` | `sch_bookings_total` |
| Config keys | `<PREFIX>_<NAME>` for module settings | `SCH_MAX_DAYS_AHEAD` |

Prefixes in use and reserved: see the [module registry](../modules/README.md). `plt` (platform) and `core` (generic errors) are reserved.

## 2. Module shape
Every module has the same folders, so any module can be read without a guide:
```
libs/modules/<prefix>/
├─ README.md               short pointer to docs/modules/<prefix>/
├─ project.json            Nx project with tags
└─ src/
   ├─ index.ts             PUBLIC API: Nest module, service interfaces, DTO types, event types. Nothing else.
   ├─ <prefix>.module.ts
   ├─ api/                 controllers + Zod DTOs (one file per use case); map DTO ⇄ service, no logic
   ├─ domain/              business rules: no HTTP, no Prisma
   │  ├─ <entity>.rules.ts      pure functions
   │  ├─ <entity>.service.ts    use cases
   │  ├─ <entity>.state.ts      state machine (if any)
   │  ├─ ports/                 interfaces this module needs from others
   │  ├─ events/                events this module publishes (names + payload types)
   │  └─ errors.ts              this module's error codes
   ├─ data/                the only code that imports Prisma
   │  ├─ <entity>.repository.ts commands
   │  ├─ <entity>.queries.ts    reads
   │  ├─ mappers/               row ⇄ domain object
   │  └─ adapters/              implementations of this module's ports
   ├─ handlers/            consumers of other modules' events
   ├─ jobs/                background jobs
   └─ seed.ts              seed data for this module's tables
test/ unit/ integration/   (e2e lives in the app)
```
Files are kebab-case with a role suffix: `appointment.controller.ts`, `booking.service.ts`, `create-appointment.dto.ts`. A file over ~400 lines is split by use case.

## 3. Layers and dependencies
```
apps  ──►  modules (workflow)  ──►  modules (master data)  ──►  plt
                     └────────────────────────────────────────►  plt
integrations ──► plt
```
| Layer (Nx tag) | Modules | May depend on |
|---|---|---|
| `type:app` | `scheduler-api`, `scheduler-worker` | anything |
| `layer:workflow` | `sch` | `layer:master-data` public API, `plt` |
| `layer:master-data` | `dlr`, `wks`, `cat`, `cus` | `plt` only |
| `type:integration` | `integrations/*` | `plt` |
| `type:platform` | `plt` | nothing above it |

- Enforced by `@nx/enforce-module-boundaries` and `import/no-cycle`; CI fails on violations.
- Only `index.ts` of another module may be imported; deep imports fail lint.
- Two workflow modules never call each other directly: they use **events** or a **port** declared by the caller and bound in the app.
- A module never reads or writes another module's tables.

## 4. Data
- Ids: UUIDv7. Instants: `timestamptz`, always UTC; local time zones are applied in the application.
- **Foreign keys across modules are kept while all modules share one database** (D-24), only in the allowed directions (`sch` → `dlr`/`wks`/`cat`/`cus`, `wks` → `dlr`, `cat` → `wks`) and always `ON DELETE RESTRICT`. Code still validates cross-module references through ports and never reads or writes another module's tables; Prisma back-relation fields on the referenced model are named with the owner's prefix (`DlrDealership.wksTechnicians`) and are never queried. When a module moves to its own service, its cross-module keys are dropped first. Foreign keys inside a module are expected.
- Every table that belongs to a dealership carries `dealership_id` (future partition key).
- Audit columns on mutable tables: `created_at`, `updated_at`, `version`.
- Raw SQL only in `data/`, with a comment and a test (exclusion constraints, advisory locks).
- Migrations are reviewed with the module doc: a table change updates `docs/modules/<prefix>/README.md` in the same commit.

## 5. API style
- `/v1/<prefix>/<resources>`; resources plural kebab-case; at most two path levels.
- JSON camelCase; instants ISO 8601 UTC with `Z`; ids as strings.
- `GET` reads; `POST` on a collection creates (`201` + `Location`); state changes are **commands** `POST /<resource>/{id}:<verb>` (`:cancel`); dry runs `POST /<resource>:preview`. In controllers, build these paths with the route helper from `@plt/http` (`commandPath('appointments', 'preview')`, `itemCommandPath('appointments', 'cancel')`); Fastify needs `::` for a literal colon and a regex-limited `:id(^[^:]+)` before it (spike S-1).
- Single resources returned without a wrapper; lists as `{ items, page: { limit, next } }`, keyset paging with `limit` (1–100, default 20) and `cursor`.
- Concept and entity references in responses as short objects `{ id, name }`.
- Unknown fields and unknown query parameters are rejected (`400 core.invalid_input`).
- Creating endpoints that cost money or resources require `Idempotency-Key`.
- Headers: `X-Request-Id` in and out, `Location` on `201`, `Retry-After` on `409 core.idempotency_request_in_progress`, `429 core.rate_limited` and `503`, `X-RateLimit-Limit`/`-Remaining`/`-Reset` on rate-limited routes, `Idempotent-Replayed: true` on a replayed response.
- Idempotency (D-25): `@Idempotent()` from `@plt/http` on the route. Only successful responses are stored (24 h); a failed request releases its key, so the retry runs again. The stored response is written after the work commits, so a resource whose creation must never repeat also stores the key in its own row, in the same transaction, with a unique index (`sch_appointment.idempotency_key`, D-35).
- Errors: [errors.md](errors.md).
- Contract: OpenAPI generated from the Zod DTOs, browsable in Scalar at `/docs`; changes inside `/v1` are additive only.

## 6. Events
- Written to `plt_outbox` in the same transaction as the change; published by the relay; delivered at least once.
- Name `<prefix>.<entity>.<action>`, payload versioned (`version: 1`), ids only, no personal data.
- Kafka key = `dealershipId` (ordering per dealership).
- Consumers are idempotent (de-duplicate by `eventId`).
- Every event a module publishes is listed in its module doc.

## 7. Tests
- Domain rules: unit tests without a database. State machines: table-driven tests.
- Data layer: integration tests on PostgreSQL (Testcontainers).
- API: end-to-end tests per module in the app.
- One test per business rule, with the rule id in the test name.
- Synthetic data only (faker); never real customer data.

## 8. Adding a module
1. Pick a prefix; add a row to the [module registry](../modules/README.md).
2. Copy [`modules/_template`](../modules/_template/README.md) to `docs/modules/<prefix>/` and fill it in (purpose, tables, API, events, rules, errors).
3. Generate the Nx library under `libs/modules/<prefix>/` with tags `type:module`, `layer:<layer>`, `scope:<prefix>`; add the `@mod/<prefix>` alias.
4. Add `prisma/schema/<prefix>.prisma`; tables start with `<prefix>_`.
5. Register the Nest module in the apps that expose it.
6. Add its error codes to `domain/errors.ts` and its doc; the catalog test checks both.
7. Add the module's tag rule to the boundary lint if it introduces a new layer.
8. Record the decision in [project/decisions.md](../project/decisions.md).
