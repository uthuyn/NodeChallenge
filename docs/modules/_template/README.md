# `<prefix>` · <Module name>

> Copy this folder to `docs/modules/<prefix>/`, replace the placeholders, delete sections that do not apply (write "none" rather than leaving them empty). Conventions: [architecture/conventions.md](../../architecture/conventions.md).

| | |
|---|---|
| Layer | workflow \| master data |
| Code | `HubCore/libs/modules/<prefix>/` (`@mod/<prefix>`) |
| Status | planned \| release N |
| Stands in for | the real system or team that owns this data |

## Purpose
What the module is responsible for, in two or three sentences. What it is **not** responsible for.

## Data
### `<prefix>_<entity>`
| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, UUIDv7 |
| dealership_id | uuid | no | FK `dlr_dealership` (cross-module, `RESTRICT`, D-24) |
| created_at / updated_at | timestamptz | no | |
| version | int | no | |

Constraints and indexes: …

## Public API (`index.ts`)
| Export | Kind | Used by |
|---|---|---|
| `<Name>Service.method()` | service | `sch` (port `…`) |

## Ports
Interfaces this module **needs** from other modules (declared in `domain/ports/`, bound in the app):
| Port | Methods | Bound to |
|---|---|---|

## HTTP API
| Method | Path | Request | Response | Success | Errors |
|---|---|---|---|---|---|

## Events
| Event | Version | When | Payload (ids only) |
|---|---|---|---|

Consumes: …

## Business rules
| Id | Rule | Error |
|---|---|---|
| BR-<PREFIX>-01 | | |

(Move to `business-rules.md` in this folder when the list grows.)

## Errors
| Code | HTTP | Params | Message | Rule |
|---|---|---|---|---|

## Configuration
| Key | Default | Meaning |
|---|---|---|

## Seed data
What `seed.ts` creates.

## Open questions
| # | Question | Default until answered |
|---|---|---|
