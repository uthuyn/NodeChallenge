# ADR-0010: One error model with a code catalog

| | |
|---|---|
| Status | Accepted |
| Date | 2026-12-18 |
| Deciders | Project owner |
| Log | D-15, D-18 |

## Context
Clients (HubWeb, partners) must react differently to different failures: show a suggestion, ask for another time, fix a field. Free-text messages are not a stable contract, and each module inventing its own error shape does not scale to many modules.

## Decision drivers
- Machine-readable, stable error identifiers.
- One shape for every endpoint and module.
- No personal data in errors.
- Docs and code cannot drift.

## Options considered
| Option | For | Against |
|---|---|---|
| HTTP status + message only | Simple | Clients parse text; many failures share one status |
| Plain RFC 9457 problem details with `type` URLs | Standard | URLs per error are heavy; still needs a catalog |
| **Problem-details style body with stable `code` + catalog** | Stable, simple to match; documented; testable | Discipline to keep the catalog current |

## Decision
- Every error is `application/problem+json` with `{ code, message, params, details?, traceId }`.
- Codes are `<area>.<reason>`: generic `core.*` shared by all modules, domain codes `<prefix>.*` only when a client must react differently (for example `sch.no_qualified_technician` vs `sch.no_technician_free`).
- Each code has exactly one HTTP status. Codes are stable forever.
- Domain errors extend `DomainError(code, params)`; one global filter maps them; the status comes from the catalog, never from the caller.
- The catalog lives in docs (`errors.md` for `core.*`, each module doc for its own codes) and in code; a test fails when they differ.

## Consequences
**Positive**
- HubWeb maps codes to friendly text without parsing messages.
- Adding a module adds its own codes without touching others.

**Negative / risks**
- Two copies (docs and code). Mitigation: the catalog test.
- Temptation to add codes for everything. Mitigation: rule 3 of the error model (prefer `core.*` with params).

## Links
- [Error model](../errors.md) · [Scheduling errors](../../modules/sch/README.md#errors)
