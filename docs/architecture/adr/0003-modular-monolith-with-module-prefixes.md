# ADR-0003: Modular monolith in an Nx workspace, one prefix per module

| | |
|---|---|
| Status | Accepted |
| Date | 2026-12-18 |
| Deciders | Project owner |
| Log | D-05, D-10 |

## Context
Release 1 is small, but the system is expected to grow to many modules and several teams ([expansion plan](../expansion-plan.md)). The architecture must keep modules independent now without paying the cost of distributed services before it is needed.

## Decision drivers
- Simple to run and debug today (one deployable for the API).
- Module independence that is **enforced**, not just intended.
- A path to extracting a module into its own service without rewriting it.
- Code that is quick to find from any clue (URL, table, error, log line).

## Options considered
| Option | For | Against |
|---|---|---|
| Single package, folders by technical layer (`controllers/`, `services/`) | Fastest start | Business areas tangle; no enforced boundaries |
| Microservices from day one | Independent deploys | Network, consistency and ops cost with no current need |
| **Modular monolith in Nx + pnpm, boundaries by tags** | One process, enforced boundaries, affected-only builds, ready to extract | More setup than a single package |

Naming options: descriptive module names only (`scheduling/`), or **a short prefix used everywhere**.

## Decision
A **modular monolith** in an **Nx + pnpm workspace**: apps (`scheduler-api`, `scheduler-worker`) are composition roots only; business code lives in `libs/modules/<prefix>/`; platform code in `libs/plt/`; adapters in `libs/integrations/`. Boundaries are enforced with `@nx/enforce-module-boundaries` tags (`type:*`, `layer:*`, `scope:<prefix>`) and `import/no-cycle`; only a module's `index.ts` may be imported.
Each module has **one short prefix** used for the folder, docs folder, UI folder, import alias, route `/v1/<prefix>/…`, tables `<prefix>_*`, Prisma file, error codes, events, rule ids and Nx tag.

## Consequences
**Positive**
- Boundaries are checked by CI; extracting a module later is mostly moving its folder and swapping port adapters.
- Any identifier points to its code location (`sch.resource_unavailable` → `libs/modules/sch`).
- Nx runs only affected builds and tests as modules multiply.

**Negative / risks**
- Short prefixes are less self-explanatory. Mitigation: the [module registry](../../modules/README.md) maps prefix → name, with reserved prefixes for future modules.
- Nx adds tooling to learn. Mitigation: conventions and a checklist for adding a module ([conventions §8](../conventions.md#8-adding-a-module)).

## Links
- [Conventions](../conventions.md) · [System design §4.3](../system-design.md#43-modules-inside-hubcore-modular-monolith)
