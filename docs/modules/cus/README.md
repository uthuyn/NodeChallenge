# `cus` · Customer

| | |
|---|---|
| Layer | master data |
| Code | `HubCore/libs/modules/cus/` (`@mod/cus`) |
| Status | release 1, read-only |
| Stands in for | the CRM / dealer management system |

## Purpose
Holds customers and their vehicles. It is the **only module that stores personal data**; other modules keep ids only. **Not** responsible for consent, marketing or identity (future).

## Data
### `cus_customer`
| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK |
| name | varchar(100) | no | personal data |
| email | varchar(254) | yes | personal data |
| phone | varchar(30) | yes | personal data, E.164 |
| created_at / updated_at | timestamptz | no | |

### `cus_vehicle`
| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK |
| customer_id | uuid | no | FK `cus_customer` |
| vin | char(17) | no | unique; treated as personal data (never logged) |
| make / model | varchar(50) | no | |
| year | int | no | |
| registration | varchar(20) | yes | |
| created_at / updated_at | timestamptz | no | |

## Public API (`index.ts`)
| Export | Kind | Used by |
|---|---|---|
| `CustomerService.exists(customerId)`, `CustomerService.vehicleOwner(vehicleId) → { vehicleId, customerId } \| null` (ids only) | service | `sch` (`CustomerDirectory`) |

## Ports
None.

## HTTP API
| Method | Path | Request | Response | Success | Errors |
|---|---|---|---|---|---|
| GET | `/v1/cus/customers` | `limit`, `cursor` | `{ items: [{ id, name }], page }` | 200 | 400 `core.invalid_input` |
| GET | `/v1/cus/customers/{id}` | – | `{ id, name, email, phone }` | 200 | 404 `core.not_found` |
| GET | `/v1/cus/customers/{id}/vehicles` | – | `{ items: [{ id, make, model, year, registration, vinLast4 }] }` | 200 | 404 `core.not_found` |

The full VIN is never returned in lists; `vinLast4` is enough to pick a vehicle.

## Events
None in release 1 (future: `cus.vehicle.updated`, `cus.customer.erased` for GDPR erasure).

## Business rules
| Id | Rule | Error |
|---|---|---|
| BR-CUS-01 | A vehicle belongs to exactly one customer. | DB FK |
| BR-CUS-02 | Personal data (name, e-mail, phone, VIN) never leaves this module in events, logs or error params. | review + log redaction test |

## Errors
None of its own.

## Seed data
20 customers with 1–2 vehicles each (faker, synthetic only).
