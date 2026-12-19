# ADR-0013: HubWeb on Vite, React and shadcn/ui

| | |
|---|---|
| Status | Accepted |
| Date | 2026-12-18 |
| Deciders | Project owner |
| Log | D-12 |

## Context
A small booking UI demonstrates the flow (ADR-0002). It must be quick to build, accessible, typed against the API and runnable without the backend for demos.

## Decision drivers
- Small and fast to build; no framework overhead for a single page.
- Accessible components out of the box.
- Typed API access generated from the contract.
- Same module prefixes as the backend.

## Options considered
| Option | For | Against |
|---|---|---|
| Next.js | Full framework | Server features not needed for one client page |
| **Vite + React 19** | Fast, minimal, static output | Routing and data fetching chosen separately |
| Component library (MUI, Ant Design) | Ready-made | Heavy, harder to restyle, dependency on its release cycle |
| **shadcn/ui (Radix + Tailwind 4)** | Accessible primitives; components copied into the repo and owned | We maintain the copied code |

## Decision
Vite + React 19 + TypeScript; **shadcn/ui** components (Radix, Tailwind 4, lucide-react); TanStack Query for server state; react-hook-form + Zod for forms; date-fns for time zones; **orval**-generated client and MSW mocks (ADR-0011). No router: the three steps are one page with local state. Served by Vite in development and nginx in Docker. Folders follow the backend prefixes (`src/modules/sch/booking`, `dlr`, `cat`, `cus`).

## Consequences
**Positive**
- Small bundle and quick build; accessible by default (axe-core checks each step; `vitest-axe` was dropped because it is unmaintained, axe-core is called directly).
- Runs fully on mocks (`VITE_API_MOCK=true`) for demos and tests.

**Negative / risks**
- No routing or state library to grow into. Mitigation: add TanStack Router when a second screen appears.
- Copied shadcn code must be updated by hand. Mitigation: only the components used are added.

## Implementation (step 8)
- shadcn CLI 4 added the components into `src/components/ui/`. It also installed an extra package (`cn`) and rewrote the imports to it; they were pointed back at the local `cn()` helper and the package removed, so the copied code depends only on what `components.json` names.
- TypeScript 6, like HubCore (D-22). The Playwright browser runs from a Compose service where the host lacks browser libraries (D-31).
- Behaviour decisions: re-preview after a taken slot, a new idempotency key for a changed body (D-30).

## Links
- [HubWeb](../../clients/hubweb.md) · [ADR-0002](0002-scenario-a-backend-first.md)
