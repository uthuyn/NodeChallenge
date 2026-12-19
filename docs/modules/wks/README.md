# `wks` · Workshop

| | |
|---|---|
| Layer | master data |
| Code | `HubCore/libs/modules/wks/` (`@mod/wks`) |
| Status | release 1, read-only |
| Stands in for | the workshop / HR system that owns technicians, skills and bays |

## Purpose
Holds the bookable workshop resources of each dealership: technicians with their skills, and service bays. Answers "which technicians of dealership X can do skill Y" and "which bays does dealership X have". **Not** responsible for whether a resource is busy; that is `sch`.

## Data
### `wks_skill`
| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK |
| code | varchar(40) | no | unique, e.g. `engine`, `brakes`, `ev_high_voltage` |
| name | varchar(100) | no | |

### `wks_technician`
| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK |
| dealership_id | uuid | no | FK `dlr_dealership` (cross-module, `RESTRICT`, D-24) |
| name | varchar(100) | no | |
| is_active | bool | no | inactive technicians are never assigned |
| created_at / updated_at | timestamptz | no | |

### `wks_technician_skill`
| Column | Type | Null | Notes |
|---|---|---|---|
| technician_id | uuid | no | FK `wks_technician` |
| skill_id | uuid | no | FK `wks_skill` |
PK `(technician_id, skill_id)`.

### `wks_service_bay`
| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK |
| dealership_id | uuid | no | FK `dlr_dealership` (cross-module, `RESTRICT`, D-24) |
| name | varchar(50) | no | unique per dealership |
| is_active | bool | no | |
| created_at / updated_at | timestamptz | no | |

Indexes: `(dealership_id, is_active, id)` on technicians and bays.

## Public API (`index.ts`)
| Export | Kind | Used by |
|---|---|---|
| `WorkshopService.qualifiedTechnicians(dealershipId, skillCode)` | service | `sch` (`WorkshopDirectory`) |
| `WorkshopService.serviceBays(dealershipId)` | service | `sch` |
| `WorkshopService.technician(id)`, `serviceBay(id)` | service | `sch` |
| `WorkshopService.techniciansByIds(ids)`, `serviceBaysByIds(ids)` | service: batch for lists, one query each; unknown ids left out | `sch` |

All lists are active resources ordered by id (BR-SCH-07 relies on it).

## Ports
None.

## HTTP API
| Method | Path | Request | Response | Success | Errors |
|---|---|---|---|---|---|
| GET | `/v1/wks/technicians` | `dealershipId` (required), `skillCode`, `limit`, `cursor` | `{ items: [{ id, name, skills: string[], isActive }], page }` | 200 | 400 `core.invalid_input` |
| GET | `/v1/wks/service-bays` | `dealershipId` (required), `limit`, `cursor` | `{ items: [{ id, name, isActive }], page }` | 200 | 400 `core.invalid_input` |

## Events
None in release 1 (future: `wks.technician.updated`, `wks.service_bay.updated`, used by `sch` when it keeps a local copy).

## Errors
None of its own.

## Seed data
Per dealership: 4–6 technicians with 1–3 skills each (at least one skill held by nobody at one dealership, to demo `sch.no_qualified_technician`), 3–4 bays. Skills: `general`, `engine`, `brakes`, `tyres`, `ev_high_voltage`.
