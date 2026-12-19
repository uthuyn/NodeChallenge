# ADR-0001: Record architecture decisions

| | |
|---|---|
| Status | Accepted |
| Date | 2026-12-18 |
| Deciders | Project owner |
| Log | D-02 |

## Context
The system is designed with an AI coding agent that proposes options quickly. Without a written record, the reasons behind choices get lost, proposals are accepted without scrutiny, and reviewers cannot see why the design looks the way it does. The assessment also weighs how AI output is directed and verified.

## Decision drivers
- Decisions must be reviewable before code exists.
- Reviewers and future maintainers need the "why", not only the "what".
- Low overhead: small decisions should not need a full document.

## Options considered
| Option | For | Against |
|---|---|---|
| No records; explain in code comments and README | No overhead | Reasons scattered or lost; nothing to review before code |
| Decision log only (one table) | Cheap, complete timeline | Too short for decisions with real trade-offs |
| **Decision log + ADRs for significant decisions** | Timeline for everything, depth where it matters | Two places to keep in sync |

## Decision
Keep the short **decision log** ([project/decisions.md](../../project/decisions.md)) for every decision, and write an **ADR** (this folder, light MADR format) for each significant, hard-to-reverse choice. Plans and design docs are reviewed before implementation starts.

## Consequences
**Positive**
- Each important choice shows its alternatives and trade-offs; AI proposals are accepted or rejected explicitly.
- New contributors can read the ADR index to understand the architecture's shape.

**Negative / risks**
- Log and ADRs can drift. Mitigation: each ADR names its D-nn entries; the ADR index lists them.

## Links
- [ADR index](README.md) · [Decision log](../../project/decisions.md) · [AI log](../../project/ai-log.md)
