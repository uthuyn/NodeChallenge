# `cat` · Catalog

| | |
|---|---|
| Layer | master data |
| Code | `HubCore/libs/modules/cat/` (`@mod/cat`) |
| Status | release 1, read-only |
| Stands in for | the service catalogue (often OEM-defined) |

## Purpose
Holds the service types a dealership offers, each with a fixed duration and the skill it requires. **Not** responsible for prices or parts (future modules).

## Data
### `cat_service_type`
| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK |
| code | varchar(40) | no | unique, e.g. `full_service` |
| name | varchar(100) | no | |
| duration_minutes | int | no | `CHECK > 0 AND % 15 = 0` (fits the booking grid) |
| required_skill_code | varchar(40) | no | FK `wks_skill.code` by **code** (cross-module, `RESTRICT`, D-24) |
| is_active | bool | no | |
| created_at / updated_at | timestamptz | no | |

## Public API (`index.ts`)
| Export | Kind | Used by |
|---|---|---|
| `CatalogService.serviceType(id)` | service | `sch` (`ServiceCatalog`) |
| `CatalogService.serviceTypesByIds(ids)` | service: batch for lists; cache first, one query for the misses; unknown ids left out | `sch` (`ServiceCatalog`) |

## Ports
None.

## HTTP API
| Method | Path | Request | Response | Success | Errors |
|---|---|---|---|---|---|
| GET | `/v1/cat/service-types` | `limit`, `cursor` | `{ items: [{ id, code, name, durationMinutes, requiredSkillCode }], page }` | 200 | 400 `core.invalid_input` |

Cached through the `Cache` port (TTL 5 min).

## Events
None in release 1.

## Business rules
| Id | Rule | Error |
|---|---|---|
| BR-CAT-01 | Duration is a positive multiple of 15 minutes. | DB check |
| BR-CAT-02 | Every service type requires exactly one skill. | DB not-null |

## Errors
None of its own.

## Seed data
`oil_change` 30 min (`general`), `tyre_change` 45 min (`tyres`), `brake_pads` 60 min (`brakes`), `full_service` 90 min (`engine`), `ev_battery_check` 120 min (`ev_high_voltage`).
