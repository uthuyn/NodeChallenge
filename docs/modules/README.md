# Module Registry

One row per module. The prefix is used for the code folder, docs folder, route, tables, error codes, events and Nx scope tag ([conventions §1](../architecture/conventions.md#1-one-prefix-per-module)).

| Prefix | Module | Layer | Owns tables | Routes | Publishes events | Status |
|---|---|---|---|---|---|---|
| [`sch`](sch/README.md) | scheduling | workflow | `sch_appointment` | `/v1/sch/appointments` | `sch.appointment.confirmed`, `sch.appointment.cancelled` | release 1 |
| [`dlr`](dlr/README.md) | dealership | master data | `dlr_dealership` | `/v1/dlr/dealerships` | – | release 1 (read-only) |
| [`wks`](wks/README.md) | workshop | master data | `wks_technician`, `wks_skill`, `wks_technician_skill`, `wks_service_bay` | `/v1/wks/technicians`, `/v1/wks/service-bays` | – | release 1 (read-only) |
| [`cat`](cat/README.md) | catalog | master data | `cat_service_type` | `/v1/cat/service-types` | – | release 1 (read-only) |
| [`cus`](cus/README.md) | customer | master data | `cus_customer`, `cus_vehicle` | `/v1/cus/customers` | – | release 1 (read-only) |
| `plt` | platform (kernel, not a business module) | platform | `plt_outbox`, `plt_idempotency_key` | `/health`, `/ready`, `/metrics`, `/docs` | – | release 1 |

## Reserved prefixes (future modules)
Reserved so names stay consistent as the system grows ([expansion plan](../architecture/expansion-plan.md)).

| Prefix | Module | Purpose |
|---|---|---|
| `ntf` | notification | e-mail, SMS, push; reminders; templates |
| `iam` | identity and access | users, roles, dealership scopes |
| `ten` | tenant | dealer groups, tenant settings |
| `lcr` | loan car | courtesy vehicles reserved with appointments |
| `prt` | parts | parts reservation for jobs |
| `pay` | payment | deposits, payments, refunds |
| `rpt` | reporting | read models and reports |

## Dependency picture
```mermaid
flowchart TB
  SCH[sch · scheduling] --> DLR[dlr · dealership]
  SCH --> WKS[wks · workshop]
  SCH --> CAT[cat · catalog]
  SCH --> CUS[cus · customer]
  SCH & DLR & WKS & CAT & CUS --> PLT[plt · platform]
```
