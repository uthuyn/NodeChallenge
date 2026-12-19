# Documentation

Docs are organised by **scope**, mirroring the code: what applies to the whole system lives in `architecture/`, everything about one module lives in `modules/<prefix>/` (the same prefix as the code folder `HubCore/libs/modules/<prefix>/`, the route `/v1/<prefix>/…` and the tables `<prefix>_*`). Adding a module adds a folder; nothing else has to be reorganised.

```
docs/
├─ README.md                  this index
├─ architecture/              system-wide: applies to every module
│  ├─ system-design.md        ★ System Design Document (architecture, data flow, tech choices, observability, GenAI in design)
│  ├─ conventions.md          naming, module shape, layering, API style, data and event rules, adding a module
│  ├─ errors.md               error model, response body, generic core.* codes, index of module codes
│  ├─ expansion-plan.md       growth assumptions, capacity, phases with triggers
│  └─ adr/                    Architecture Decision Records (ADR-0001 …), index + template
├─ modules/                   one folder per module = per prefix
│  ├─ README.md               module registry (prefix, layer, tables, routes, events, status)
│  ├─ _template/README.md     copy this to start a new module
│  ├─ sch/                    scheduling: README.md (spec) + business-rules.md
│  ├─ dlr/  wks/  cat/  cus/  master-data modules: README.md each
├─ clients/                   applications that call the API
│  └─ hubweb.md               3-step booking UI
└─ project/                   how the work was run (not system docs)
   ├─ plan.md                 implementation plan and order of work
   ├─ load-test-results.md    k6 results: one instance, every phase, knee, spike, soak
   ├─ video-plan.md           plan for the 5–10 minute video: parts, timings, proofs on screen
   ├─ video-script.md         the spoken script, with screen actions and tested live commands
   ├─ load-test-plan.md       k6 load tests: scenarios, data, targets, limits
   ├─ decisions.md            decision log (D-nn) and open questions
   └─ ai-log.md               AI collaboration log (feeds the README narrative)
```

## Where to start
| You want to… | Read |
|---|---|
| Understand the system in 10 minutes | [architecture/system-design.md](architecture/system-design.md) |
| Know how booking decides availability | [modules/sch/README.md](modules/sch/README.md), then [business-rules.md](modules/sch/business-rules.md) |
| Look up an error code | `core.*` in [architecture/errors.md](architecture/errors.md); `<prefix>.*` in that module's *Errors* section |
| Try the API | Scalar at `http://localhost:3000/docs` (generated from code) |
| Add a module | [architecture/conventions.md §8](architecture/conventions.md#8-adding-a-module) and [modules/_template](modules/_template/README.md) |
| See why something is the way it is | [architecture/adr](architecture/adr/README.md) for the big choices, [project/decisions.md](project/decisions.md) for the full log |
| See how AI was used | [project/ai-log.md](project/ai-log.md) |

## Rules for these docs
1. **One home per fact.** System-wide rules in `architecture/`, module facts in the module folder; other docs link instead of copying.
2. **Module docs follow the template**, so every module is read the same way.
3. **Ids are stable**: business rules `BR-<PREFIX>-nn`, decisions `D-nn`, assumptions `AS-nn`, error codes. Tests use the same ids.
4. **Docs and code change together**: a table, route, event or error change updates the module doc in the same commit. The error-catalog test and the generated OpenAPI keep the two honest.
