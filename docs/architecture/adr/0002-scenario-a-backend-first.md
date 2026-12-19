# ADR-0002: Build Scenario A, backend in full, thin UI as client stand-in

| | |
|---|---|
| Status | Accepted |
| Date | 2026-12-18 |
| Deciders | Project owner |
| Log | D-01, D-11, D-12 |

## Context
The challenge offers four scenarios (A scheduler, B inventory dashboard, C sales leads, D document viewer) and asks to implement **one layer** (backend or frontend) fully, stubbing the other. Evaluation covers design, technical execution with tests, AI direction and verification, and communication.

## Decision drivers
- Enough real business logic to design, test and discuss (not only CRUD).
- Room to show scalability, reliability and concurrency thinking.
- Fits the team's strongest skills (Node/TypeScript backend).
- Easy to demonstrate in a short video.

## Options considered
| Option | For | Against |
|---|---|---|
| **A · Scheduler, backend** | Time-overlap rules, skill matching, concurrent booking, clear state; strongest design story | Scope can grow; needs firm assumptions |
| D · Document viewer, backend | Parallel calls, timeouts, partial failure; small | Little persistence or domain logic to test |
| B · Inventory, frontend | Visual, filtering, dashboards | Mostly CRUD; suits a frontend submission |
| C · Leads | Simple | Plain CRUD; hard to stand out |

For the client side of A: cURL and an OpenAPI file only; or **a thin UI in addition**.

## Decision
Build **Scenario A** with the **backend implemented in full** (`HubCore/`). Provide the client side as the OpenAPI contract (Scalar at `/docs`), cURL and `requests.http`, plus a **thin 3-step booking UI** (`HubWeb/`) that is explicitly a client stand-in, not the graded layer. Both live in one repository with shared docs.

## Consequences
**Positive**
- The core problem (both resources free for the whole duration, under concurrency) gives depth for design, tests and the video.
- The UI makes the demo concrete and shows contract-first integration.

**Negative / risks**
- Two code bases to maintain. Mitigation: the UI is small, generated from the contract, and out of the critical path.
- Assessors might judge the UI as the main layer. Mitigation: docs and README state its role clearly.

## Links
- [System design §1–2](../system-design.md#1-requirements) · [HubWeb](../../clients/hubweb.md)
