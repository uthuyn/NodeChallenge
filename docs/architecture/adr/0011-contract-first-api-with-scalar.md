# ADR-0011: OpenAPI generated from Zod, Scalar reference, generated client

| | |
|---|---|
| Status | Accepted |
| Date | 2026-12-18 (updated 2026-12-19: latest versions, D-22) |
| Deciders | Project owner |
| Log | D-12, D-13, D-22 |

## Context
The challenge asks to stub the client side with a test harness, cURL examples or an API contract. The API must stay consistent across many modules, and clients must not drift from it.

## Decision drivers
- One source of truth for validation, types and documentation.
- Reviewers can explore and try the API without extra tools.
- The UI client cannot silently diverge from the API.

## Options considered
| Option | For | Against |
|---|---|---|
| Hand-written OpenAPI file | Design-first | Drifts from code |
| Decorator-based Swagger (class-validator DTOs) | Common in Nest | Second schema system next to Zod; verbose |
| **Zod DTOs → generated OpenAPI** | One schema for runtime validation, types and docs | Needs a document builder step |

Reference UI: Swagger UI, Redoc, **Scalar**. Client: hand-written fetch, **orval** (client + hooks + MSW mocks).

## Decision
- DTOs are Zod 4 schemas, validated by Nest's built-in `StandardSchemaValidationPipe`; the OpenAPI document is generated from them by the `@nestjs/swagger` 12 document builder, which converts Standard Schema to JSON Schema (no Swagger UI). It writes **OpenAPI 3.0.0** (the builder's target; found in the step 7 spike, D-28). Request schemas come from `@Body`/`@Param`/`@Query`; responses from `ApiOk(zodSchema)`; error responses from `ApiErrors(...codes)`, which takes status and message from the error catalog and refuses unknown codes. Reusable schemas get a name with `.meta({ id })` and appear under `components.schemas`.
- **Scalar** (`@scalar/nestjs-api-reference`, Fastify mode) serves the reference at `/docs`; the raw document at `/openapi.json`; enabled by `API_DOCS_ENABLED`.
- `pnpm openapi:export` writes `HubCore/openapi/openapi.json` (no database needed); a test in `pnpm verify` (so also CI) fails if the committed file is stale.
- The Scalar page loads its script from a CDN, so `/docs` has its own Content Security Policy; every API response gets `default-src 'none'`.
- HubWeb generates its typed client, TanStack Query hooks and MSW mocks with **orval** from that file (`pnpm api:generate`; `pnpm api:check` fails when the output is stale). The strict validator of orval found two errors in the document that Scalar had accepted (a header without `schema`; a `$ref` into a local `definitions` block); both are now tests in HubCore (`openapi.test.ts`).
- Changes inside `/v1` are additive only.

## Consequences
**Positive**
- Docs cannot drift from code; the UI fails to compile when the contract breaks it.
- Scalar's "try it" lets reviewers run preview → confirm in the browser.
- Mocks for UI tests come from the same contract.

**Negative / risks**
- Generated docs need examples and descriptions to be useful. Mitigation: descriptions and examples on the Zod schemas; reviewed with each endpoint.

## Links
- [Conventions §5](../conventions.md#5-api-style) · [HubWeb](../../clients/hubweb.md)
