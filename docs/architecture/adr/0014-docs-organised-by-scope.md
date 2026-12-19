# ADR-0014: Documentation organised by scope

| | |
|---|---|
| Status | Accepted |
| Date | 2026-12-18 |
| Deciders | Project owner |
| Log | D-20 |

## Context
The first docs were one flat folder (system design, business rules, error catalog, decisions, plan). With many future modules, flat files would mix system-wide rules with module details and grow without structure.

## Decision drivers
- Adding a module adds files, never reorganises existing ones.
- Docs mirror the code layout and the one-prefix rule.
- One home per fact; other docs link.

## Options considered
| Option | For | Against |
|---|---|---|
| Flat `docs/` with one file per topic | Simple now | Topics mix modules; large files; hard to own per team |
| One big spec file | Single place | Unreadable at scale; merge conflicts |
| **By scope: `architecture/`, `modules/<prefix>/`, `clients/`, `project/`** | Mirrors code; module teams own their folder; a template keeps modules uniform | More files and links to maintain |

## Decision
```
docs/
├─ architecture/      system-wide (system design, conventions, error model, expansion plan, adr/)
├─ modules/<prefix>/  one folder per module from _template, plus a registry
├─ clients/           applications that call the API
└─ project/           plan, decision log, AI log
```
Module error codes live in the module doc; the generic model and `core.*` codes in `architecture/errors.md`. A table, route, event or error change updates the module doc in the same commit.

## Consequences
**Positive**
- Teams can own `docs/modules/<prefix>/` alongside `libs/modules/<prefix>/`.
- Readers find module facts by prefix, the same way as code.

**Negative / risks**
- Broken links as files move. Mitigation: a link check (relative links and heading anchors) in CI.

## Links
- [docs index](../../README.md) · [Module registry](../../modules/README.md)
