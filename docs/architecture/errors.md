# Error Model and Generic Codes

How every module reports errors, and the generic `core.*` codes shared by all modules. **Each module lists its own codes** in the *Errors* section of `docs/modules/<prefix>/README.md`; together they form the error catalog.
The code has a typed copy of each list (`HubCore/libs/plt/errors/core.errors.ts`, `HubCore/libs/modules/<prefix>/src/domain/errors.ts`); a test reads these docs and fails when docs and code differ. HubWeb shows errors by `code`, never by parsing `message`.

## 1. Rules
1. A code is `<area>.<reason>` in lower case. `area` is `core` for generic errors or the module prefix (`sch`, `dlr`, `wks`, `cat`, `cus`) for domain errors. `reason` is `snake_case` and reads like the problem: *what* + *is/has/cannot…*.
2. Codes are **stable forever**. A changed meaning gets a new code; the old one is deprecated, never reused.
3. A **domain code** exists only when a client must react differently (show a suggestion, pick another time). Otherwise a generic `core.*` code with `params` is used (`core.not_found` with `params.resource`, never `sch.appointment_not_found`).
4. Each code has exactly one HTTP status. Format problems → 400, missing → 404, state or conflict → 409, business rule → 422, our fault → 500/503.
5. `params` hold ids and values only, **never personal data** (no names, e-mails, phone numbers, VINs).
6. Adding a code: add a row to the owning module's *Errors* table (or §3 here for `core`), add it to that module's `errors.ts`, and add a test that produces it.
7. Only the owning module may throw its codes; other modules see them only as HTTP responses or translate them.

## 2. Response body
Every error uses the same shape and content type `application/problem+json`:

```json
{
  "code": "sch.resource_unavailable",
  "message": "The technician or service bay was booked by someone else.",
  "params": {
    "technicianId": "0193f6a2-…",
    "serviceBayId": "0193f6a2-…",
    "suggestion": { "technicianId": "0193f6a3-…", "serviceBayId": "0193f6a2-…", "start": "2027-01-12T09:00:00Z", "end": "2027-01-12T10:30:00Z" }
  },
  "traceId": "4bf92f3577b34da6a3ce929d0e0e4736"
}
```

Validation errors add `details[]`:

```json
{
  "code": "core.invalid_input",
  "message": "The request is invalid. Check the highlighted fields.",
  "params": {},
  "details": [{ "field": "start", "rule": "format", "message": "start must be an ISO 8601 instant in UTC" }],
  "traceId": "…"
}
```

`traceId` is also returned in the `X-Request-Id` header and written on every log line of the request.

## 3. Generic codes (`core`)
| Code | HTTP | Params | Message |
|---|---|---|---|
| `core.invalid_input` | 400 | `details[]` | The request is invalid. Check the highlighted fields. |
| `core.unreadable_request` | 400 | – | The request body could not be read. |
| `core.not_found` | 404 | `resource`, `id` | {resource} was not found. |
| `core.status_change_not_allowed` | 409 | `resource`, `from`, `to`, `allowed[]` | Cannot change {resource} from {from} to {to}. |
| `core.idempotency_key_reused` | 409 | `key` | This idempotency key was already used with a different request. |
| `core.idempotency_request_in_progress` | 409 | `key`, `retryAfter` | The same request is still being processed. Try again in {retryAfter} seconds. |
| `core.rate_limited` | 429 | `retryAfter`, `limit` | Too many requests. Try again in {retryAfter} seconds. |
| `core.value_not_allowed` | 422 | `field`, `reason` | The value of {field} is not allowed here. |
| `core.unexpected_error` | 500 | `traceId` | An unexpected error occurred. Quote reference {traceId} to support. |
| `core.service_unavailable` | 503 | `retryAfter?` | The service is temporarily unavailable. |

## 4. Module codes
| Module | Area | Codes listed in |
|---|---|---|
| scheduling | `sch.*` | [modules/sch](../modules/sch/README.md#errors) |
| dealership | `dlr.*` | none yet ([modules/dlr](../modules/dlr/README.md#errors)) |
| workshop | `wks.*` | none yet ([modules/wks](../modules/wks/README.md#errors)) |
| catalog | `cat.*` | none yet ([modules/cat](../modules/cat/README.md#errors)) |
| customer | `cus.*` | none yet ([modules/cus](../modules/cus/README.md#errors)) |

## 5. Validation rules (`details[].rule`)
`required`, `type`, `format` (`uuid`, `date-time`), `min`, `max`, `min_length`, `max_length`, `enum`, `unknown_field` (unknown properties are rejected), `read_only` (server-computed fields such as `end`, `status`, `id`).

## 6. Where clients meet each code
Each module's *API* section lists the codes per endpoint. Every endpoint can also return `500 core.unexpected_error`, `503 core.service_unavailable`, `429 core.rate_limited` (per-client limits, D-39; not `/health`, `/ready`, `/metrics`) and `400 core.unreadable_request` for a body above `BODY_LIMIT_BYTES`.
