# ADR-0008: Master data in separate modules behind ports

| | |
|---|---|
| Status | Accepted |
| Date | 2026-12-18 (amended 2026-12-19: cross-module foreign keys kept, D-24) |
| Deciders | Project owner |
| Log | D-08, D-09, D-24 |

## Context
Booking needs dealerships (opening hours), technicians with skills, bays, service types, customers and vehicles. In real dealer systems these are owned elsewhere: organisation data, the workshop/HR system, the service catalogue, the CRM or dealer management system. The first design kept them all as tables of the scheduling module.

## Decision drivers
- Each kind of data has one owner, as in the real domain.
- Booking logic should not change when the data later comes from an external system.
- Personal data kept in one place.
- Any module can later move to its own database.

## Options considered
| Option | For | Against |
|---|---|---|
| All tables inside `sch` | Simple joins | Wrong ownership; scheduling grows into everything; hard to integrate real systems later |
| Call external systems directly from booking | Realistic | No such systems here; booking would depend on their availability |
| **Separate modules (`dlr`, `wks`, `cat`, `cus`) behind ports declared by `sch`** | Real ownership; swappable adapters; testable with fakes | More modules and mapping code |
| No foreign keys across modules (first decision) | Each module can move out with no schema change | No referential integrity in the database; a bug in a port check stores dangling ids |
| **Foreign keys across modules until a module moves out (amended, D-24)** | Database guarantees integrity now; deletes of master data in use are blocked | Dropping the keys becomes a step of each module split |

## Decision
- Four master-data modules own their tables: `dlr` (dealership), `wks` (technicians, skills, bays), `cat` (service types), `cus` (customers, vehicles). `sch` owns only `sch_appointment`.
- `sch` declares **ports** (`DealershipDirectory`, `WorkshopDirectory`, `ServiceCatalog`, `CustomerDirectory`); release 1 binds them to the owner modules' public services in-process.
- **Foreign keys across modules are kept while all modules share one database** (amended, D-24): only in the allowed directions (`sch` → `dlr`/`wks`/`cat`/`cus`, `wks` → `dlr`, `cat` → `wks` by skill code), all `ON DELETE RESTRICT`. They are dropped when a module moves to its own service. Code still validates references through the ports and never queries another module's tables, so the keys are a safety net, not a dependency. Skills are referenced by code.
- Personal data stays in `cus`; `sch` stores only ids.
- Release 1 master data is read-only and seeded per module.
- Consequence for locking: `sch` must not lock `wks` rows, hence advisory locks (ADR-0006).

## Consequences
**Positive**
- Replacing a module with a real CRM, HR or catalogue system is an adapter change (API client or event-fed local copy).
- Unit tests of booking use fake ports, no database.
- Clear privacy boundary.

**Negative / risks**
- Cross-module foreign keys couple the tables, so a module cannot move to its own database without dropping them first, and Prisma needs back-relation fields on the referenced models. Mitigation: keys only along the allowed directions and `ON DELETE RESTRICT`; back-relation fields carry the owner's prefix and are never queried (review rule); an architecture test checks the directions and prints the list of keys, which is the first step of a module split ([expansion plan](../expansion-plan.md)).
- Several calls per preview. Mitigation: in-process calls today; reference data cached (Redis when configured); local copies in later phases.

## Links
- [Module registry](../../modules/README.md) · [Conventions §3–4](../conventions.md#3-layers-and-dependencies) · [Expansion plan, phase 2](../expansion-plan.md#phase-2-several-countries-5000-dealerships)
