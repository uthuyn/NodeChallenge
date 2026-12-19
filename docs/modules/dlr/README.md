# `dlr` · Dealership

| | |
|---|---|
| Layer | master data |
| Code | `HubCore/libs/modules/dlr/` (`@mod/dlr`) |
| Status | release 1, read-only |
| Stands in for | the dealer / organisation master data system |

## Purpose
Holds dealerships with their time zone and weekly opening hours. Other modules read them through the public service. **Not** responsible for staff, bays or bookings.

## Data
### `dlr_dealership`
| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK, UUIDv7 |
| code | varchar(20) | no | unique, e.g. `LDN-01` |
| name | varchar(100) | no | |
| time_zone | varchar(64) | no | IANA name, e.g. `Europe/London` (validated at seed) |
| opening_hours | jsonb | no | `{ "mon": { "open": "08:00", "close": "18:00" }, …, "sun": null }`; `null` = closed |
| is_active | bool | no | |
| created_at / updated_at | timestamptz | no | |

## Public API (`index.ts`)
| Export | Kind | Used by |
|---|---|---|
| `DealershipService.get(id)` | service | `sch` (`DealershipDirectory`) |
| `Dealership`, `OpeningHours` | types | `sch` |

## Ports
None.

## HTTP API
| Method | Path | Request | Response | Success | Errors |
|---|---|---|---|---|---|
| GET | `/v1/dlr/dealerships` | `limit`, `cursor` | `{ items: Dealership[], page }` | 200 | 400 `core.invalid_input` |
| GET | `/v1/dlr/dealerships/{id}` | – | `Dealership` | 200 | 404 `core.not_found` |

`Dealership`: `{ id, code, name, timeZone, openingHours, isActive }`. Cached through the `Cache` port (TTL 5 min).

## Events
None in release 1 (future: `dlr.dealership.updated` when edits are allowed).

## Business rules
| Id | Rule | Error |
|---|---|---|
| BR-DLR-01 | Opening hours use `HH:mm`, `open < close`, one range per weekday. | seed validation |

## Errors
None of its own; uses `core.not_found`, `core.invalid_input`.

## Seed data
3 dealerships in different time zones (for example London, Berlin, New York), Mon–Fri 08:00–18:00, Sat 09:00–13:00, Sun closed.
