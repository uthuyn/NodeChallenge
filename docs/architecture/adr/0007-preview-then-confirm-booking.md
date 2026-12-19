# ADR-0007: Preview, then confirm; automatic assignment; no holds

| | |
|---|---|
| Status | Accepted |
| Date | 2026-12-18 |
| Deciders | Project owner |
| Log | D-03, D-04, D-15 |

## Context
The challenge asks to check availability of a bay **and** a qualified technician *before confirming*, then create the appointment. Between showing availability and confirming, someone else may book the same resources.

## Decision drivers
- The user should see who and where before committing.
- No stale reservations to clean up.
- Retry-safe confirmation.
- Clear, actionable feedback when a slot is no longer free.

## Options considered
| Option | For | Against |
|---|---|---|
| One-step booking (`POST` and done) | Simplest | User does not see the technician/bay before committing |
| **Preview (dry run) then confirm with re-check** | Matches the brief; stateless; nothing to expire | Preview can be stale; needs good conflict handling |
| Preview with a temporary hold (TTL) | Slot guaranteed during review | Expiry jobs, abandoned holds, more state and edge cases |

Assignment: customer chooses technician; **automatic first-free**; load-balanced policy.

## Decision
- `POST /v1/sch/appointments:preview` runs every availability rule and changes nothing; it returns the proposed technician, bay and end time, or `valid: false` with problems.
- `POST /v1/sch/appointments` (with `Idempotency-Key`) takes the proposed technician and bay, re-checks under a lock (ADR-0006) and creates the appointment, or returns `409 sch.resource_unavailable` with a **suggestion for the same start time**.
- If technician/bay are omitted, the server assigns them: **first free by id** (deterministic).
- Distinct problems are distinct codes: `sch.no_qualified_technician` (nobody has the skill), `sch.no_technician_free`, `sch.no_service_bay_free`.
- **No holds** in release 1.

## Consequences
**Positive**
- Stateless and simple; matches "check before confirming".
- Races end in a helpful conflict, not a failure.
- Deterministic assignment makes tests repeatable.

**Negative / risks**
- A busy slot may be lost between preview and confirm. Mitigation: suggestion in the `409`; measure the stale-preview rate; holds are an option later (open question Q-2).
- First-free assignment can load some technicians more than others. Mitigation: assignment is one pure function, replaceable by a policy (expansion plan, phase 3).

## Links
- [Scheduling spec](../../modules/sch/README.md) · [Business rules](../../modules/sch/business-rules.md) · [HubWeb flow](../../clients/hubweb.md)
