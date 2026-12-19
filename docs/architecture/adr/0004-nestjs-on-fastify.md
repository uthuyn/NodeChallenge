# ADR-0004: NestJS on the Fastify adapter

| | |
|---|---|
| Status | Accepted |
| Date | 2026-12-18 (updated 2026-12-19: latest versions, D-22) |
| Deciders | Project owner |
| Log | D-05, D-22 |

## Context
The backend needs an HTTP framework for a modular monolith with several modules, an API app and a worker app, dependency injection for ports and adapters, validation, and generated API docs.

## Decision drivers
- Clear module structure and dependency injection (ports bound in the app).
- Performance per instance.
- Mature ecosystem for logging, health, OpenAPI and testing.
- Familiar to the team.

## Options considered
| Option | For | Against |
|---|---|---|
| Plain Fastify | Fast, minimal, schema-first | Structure, DI and module wiring are hand-made; grows inconsistent across teams |
| Express + Prisma | Familiar, huge ecosystem | Slower, manual validation and wiring, no structure |
| NestJS on Express (default) | Structure, DI, ecosystem | Express is the slower HTTP engine |
| **NestJS on Fastify** | Nest's modules and DI with Fastify's speed | A few Express-only libraries do not apply; Fastify routing quirks |
| NestJS + TypeORM | Common pairing | TypeORM weaker typing and migrations than Prisma (see ADR-0005) |

## Decision
Use **NestJS 12 with `@nestjs/platform-fastify`** on Node 24, TypeScript 6 strict, as an **ESM** package (Nest 12 is ESM-only). Validation with **Zod 4** through Nest's built-in `StandardSchemaValidationPipe` (Zod implements Standard Schema, so no `nestjs-zod` and no class-validator); logging with `nestjs-pino`; health with `@nestjs/terminus`; security headers with `@fastify/helmet`.

## Consequences
**Positive**
- Nest modules map one-to-one to our modules; ports are injection tokens bound in the apps.
- Fastify gives lower latency and overhead per request.
- One Zod schema per use case gives validation, types and OpenAPI.

**Negative / risks**
- Fastify treats `:` in a path as a parameter, which affects command routes like `appointments:preview`. Spike S-1 (done): `appointments::preview` works; a command on an item needs a regex-limited parameter, `appointments/:id(^[^:]+)::cancel`, built by one helper.
- Some Nest examples assume Express. Mitigation: use Fastify-aware packages (`@fastify/helmet`, `@fastify/cors`, Scalar in Fastify mode).

## Links
- [ADR-0011](0011-contract-first-api-with-scalar.md) · [Decision log S-1](../../project/decisions.md#spikes)
