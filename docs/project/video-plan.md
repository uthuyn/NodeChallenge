# Video plan (5–10 minutes)

Plan for the video; the script written from it is [video-script.md](video-script.md).

## What the brief asks for

The challenge asks for a 5–10 minute video with five parts. Each part below is mapped to that list:

1. A brief introduction to yourself and your chosen scenario.
2. A walkthrough of your system design and implementation highlights.
3. A summary of your AI collaboration story (1–2 minutes).
4. A brief demonstration of your application.
5. What you learned and any challenges you faced.

Evaluation weighs design, technical execution, **AI direction and verification**, and communication. This video's focus
is **scalability, reliability and security**, so those three run through parts 2 and 4 as one thread: *each claim is
followed by its proof on screen* (a test, a number, a live request), never by a slide alone.

## Time budget: target 9:35, hard stop 10:00

| # | Part | Time | Running |
|---|---|---|---|
| 1 | Introduction and the problem | 0:30 | 0:30 |
| 4 | **Demo** (brief's part 4, moved up): book in the UI, second tab gets "just taken" | 1:00 | 1:30 |
| 2a | Design, and how it is tested | 1:05 | 2:35 |
| 2b | Reliability and observability | 1:45 | 4:20 |
| 2c | Scalability: k6 results, scale out, modular monolith → services | 1:40 | 6:00 |
| 2d | Security: development, runtime, infrastructure | 1:20 | 7:20 |
| 3 | AI collaboration: requirements → plan → design → build → verify | 1:45 | 9:05 |
| 5 | What I learned, challenges, close | 0:30 | 9:35 |

25 seconds of slack for pauses. If a take runs long, cut 2a first (the docs show it), then trim the
k6 rows of 2c to the first and last; keep 2b, the monolith-to-services part of 2c, 2d and 3 whole.
If it is still long, show one row per security layer in 2d instead of the full tables.

*Order (decided):* demo first, at 0:30, so the viewer sees the result before the design; the live proofs (50-way race,
`429`, `permission denied`) stay in parts 2b and 2d, where they back the claims.

## Part by part: message, proof on screen, file

### 1. Introduction (0:30)
- **Format:** voice only, so the first screen carries the introduction: README title and the requirement table.
- **Say:** who you are (one sentence), Scenario A: replace manual booking with an API that books a technician *and* a
  bay for the whole service duration, never twice. Backend built in full; the UI is a thin client.
- **Show:** README top section (the requirement table).

### Demo, right after the introduction (1:00)
Show the result before the explanation; the "how" follows in part 2.
1. HubWeb: pick dealership, customer, vehicle, service → time → "Check availability" shows the proposed technician
   and bay → **Confirm** → the booking reference (Snowflake). Say: "a technician *and* a bay, for the whole duration."
2. Same slot from a second tab → "just taken" with a new suggestion. Say: "two people, one slot, one booking. How
   that holds under 50 parallel requests is coming up."
3. (10 s, optional) Scalar at `/docs`: the same API without the UI; the contract the brief asks to stub.

### 2a. Design and how it is tested (1:05)
- **Say:** five modules in one deployable (`dlr`, `wks`, `cat`, `cus`, `sch`); booking is preview, then confirm;
  PostgreSQL is the source of truth; Kafka, RabbitMQ and Redis are optional behind ports and the app runs without them.
  (Why a modular monolith, and how it splits, is the scalability section.)
- **Say, on testing (0:15):** one test per business rule with the rule id in its name (`BR-SCH-04 …`), 237 backend
  tests on real PostgreSQL in Testcontainers, 24 UI tests, a Playwright run, k6; and every test suite was checked by
  breaking the code on purpose. **Show:** `pnpm verify` output, or the test list filtered by `BR-SCH`.
- **Show:** the architecture diagram in `docs/architecture/system-design.md`; one glance at `libs/modules/` to show the
  prefix rule (route `/v1/sch/...` → folder `sch` → table `sch_appointment`).

### 2b. Reliability and observability (1:45), the strongest section
| Claim | Proof on screen |
|---|---|
| Three guards against double booking: sorted advisory locks, re-check under the lock, exclusion constraints in the database | README "No double booking" table; `lockResources` in `prisma-appointment.repository.ts` (5 seconds) |
| They hold under a race | **Run live:** `concurrency.e2e.test.ts`: 50 parallel confirms, exactly one `201` (the three races take under 4 s; start the run before you begin talking, as the database container needs a few seconds) |
| …and under sustained load | Load results: 200 users on 5 slots, 163 won, 53,085 lost races, **0 overlaps in 18 runs** |
| A retried confirm never books twice, even if the server dies before answering | Idempotency key stored with the booking (D-35); the "lost response" test |
| Events are never lost or sent without a booking | Transactional outbox, written in the booking transaction; relay with retries; "if the event cannot be written, the appointment is not written either" test |

**Observability, one sentence and one screen (0:15):** every log line is JSON with the request's trace id (also
returned to the client as `X-Request-Id` and in every error); `/metrics` counts bookings by outcome and conflicts;
`/ready` checks the database and each configured broker. **Show:** one error body with its `traceId`, then `grep` that
id in the API log; or `/metrics` filtered by `sch_` (`sch_bookings_total`, `sch_booking_conflicts_total`) and `plt_outbox_lag_seconds`.

### 2c. Scalability (1:40): modular monolith today, services when a trigger says so
Three steps, each with its proof:

**1. Measured where one instance stands (k6, 1 CPU / 1 GB API, 2 CPU / 1 GB PostgreSQL, 503 dealerships)**
| Say | Show |
|---|---|
| "At the expected phase-1 load, 65 requests a second, previews answer in 9 ms at p95 and confirms in 45." | README "Measured with k6" table |
| "One instance stays within the targets up to about 250 req/s; its ceiling is about 300. Past that nothing fails, it only queues." | stress table: offered vs served req/s flattens at ~280–303 |
| "At the ceiling the API's CPU is full while PostgreSQL still has a third of its two cores free: the limit is the stateless tier." | stress table CPU columns |
| "Thirty minutes at phase-1 load without drift, and back to normal within a minute after a 10× spike." | soak and spike rows |

**2. So the first step is more instances, not microservices**
- The API is stateless: locks and constraints live in PostgreSQL, rate limits are shared through Redis, each instance
  takes its own Snowflake worker id. About 3 instances cover phase 2 (650 req/s).
- Before splitting anything, the expansion plan's cheaper steps come first, each on a measured trigger: Redis cache and
  a read replica for previews (phase 1), an availability read model, partitioning by month, multi-tenancy (phase 2),
  sharding by dealership, which is the natural partition key (phase 3).

**3. Why the modular monolith can become microservices without a rewrite**
| Say | Show |
|---|---|
| "Each module already behaves like a service inside one process: its own prefix, tables, public API and events." | `libs/modules/` folders; the prefix rule `/v1/sch` → `sch/` → `sch_appointment` → `sch.appointment.confirmed` |
| "Modules only talk through ports and public `index.ts` files; lint fails the build otherwise." | `eslint.config.mjs` boundary tags, or one lint error from a deliberate cross-module import |
| "Booking reaches master data only through four ports. Extracting a module swaps the in-process adapter for an HTTP client or an event-fed local copy; the booking rules do not change." | `domain/ports/directories.ts` in `sch` |
| "Cross-module foreign keys are a safety net while we share one database, kept in allowed directions; the architecture test lists exactly the ones to drop on a split." | D-24, `tools/test/architecture.test.ts` |
| "Events already leave through a transactional outbox to Kafka, so an extracted service subscribes instead of being called." | ADR-0009 |
| "Extraction is a phase-3 step with a trigger, a module that needs its own scaling or release cycle; first candidates: notifications and the availability read model. Splitting before that would add network calls and distributed failure for no gain." | expansion plan, phase 3 row "Extract the service (strangler pattern)" |

Close the section with one line: **"Scale out first, split on evidence, and the seams are already in the code."**

### 2d. Security (1:20): three layers, development, runtime, infrastructure
Open with one sentence: **"Security is checked where the code is written, where requests arrive, and where it runs."**
Then one table per layer; each has at least one proof the viewer sees.

**Development: problems are stopped before they merge (0:25)**
| Measure | Show |
|---|---|
| Every CI run fails on: `pnpm audit` and OSV-Scanner (known vulnerabilities in both lock files), gitleaks (secrets in the whole history), CodeQL (code analysis), dependency review on pull requests | `.github/workflows/ci.yml` job list |
| Dependabot proposes updates weekly; latest versions are the rule (D-22) | `.github/dependabot.yml` |
| The one accepted exception (`tar` 7, used only at install time) is written down with its reason and an expiry date, in all three scanners | `osv-scanner.toml` |
| Pre-commit hook blocks local paths and private names; synthetic data only (faker); secrets only from the environment, `.env` git-ignored; the AI agent is not allowed to read `.env` | `.githooks/pre-commit`, `CLAUDE.md` "Never" list |

**Runtime: every request passes the same gates (0:30)**
| Measure | Show |
|---|---|
| Zod schema on every body, query and path; unknown fields rejected; body limit 16 KiB, refused before parsing; slow clients cut off after 30 s | README "Security" table |
| Rate limits per client IP: 300 requests and, separately, 30 writes a minute; shared across instances through Redis | **Live:** 31 empty `POST /v1/sch/appointments` in a loop: 30 × `400` (invalid input still counts), the 31st `429 core.rate_limited` with `Retry-After`; nothing is booked |
| Helmet headers (HSTS, `nosniff`, frame and referrer policy), CSP `default-src 'none'` on the API, CORS for the web origin only | `curl -I` on one endpoint shows the headers |
| Errors never leak internals: an unknown error is `500 core.unexpected_error` with a trace id, details only in the log; logs redact personal data | `problem-json.filter.ts`, logging test |

**Infrastructure: least privilege in the containers and the database (0:25)**
| Measure | Show |
|---|---|
| The app's database role `hub_app` reads and writes rows only: no DDL, no migration history; migrations run as the owner; every API test runs as `hub_app` | **Live:** `psql` as `hub_app`: `DROP TABLE sch_appointment` → `permission denied` |
| Containers run as non-root users; the API image has no `npm` or `corepack`; the web image upgrades its Alpine packages at build | `HubCore/Dockerfile` runtime stage |
| Images are scanned after build (Trivy, fixable HIGH/CRITICAL fail CI), and Dockerfiles and Compose files are checked for misconfiguration | `ci.yml` `images` job |

Close with the limit, said openly: **"What is not there yet is authentication: OIDC with customer and staff roles,
and the customer id taken from the JWT. It is the first item of phase 1."**

### 3. AI collaboration: the flow from requirements to design to final code (1:45)
Told as the order in which the work happened; each stage names who did what, and one screen backs it.

| Stage | Time | Say | Show |
|---|---|---|---|
| **Requirements** | 0:15 | "I gave the agent the challenge PDF. It compared the four scenarios against the scoring criteria; I chose Scenario A, backend first. Where the brief was unclear we wrote assumptions down instead of guessing." | system design §3 assumptions |
| **Plan** | 0:15 | "Before any code I asked for a plan in a file, and reviewed it in several rounds." | `docs/project/plan.md`, the 10 steps |
| **Design** | 0:25 | "I didn't start from a blank prompt: I gave the agent the design specs of my own earlier project, and it adapted them to this scope. Then the agent proposed and I decided: preview then confirm, master data in its own modules, one prefix per module, Kafka and Redis only when configured, latest versions. Every decision is dated, the big ones are ADRs, and the design docs were reviewed before code started." | `docs/project/decisions.md` (D-01…D-40), `docs/architecture/adr/` (14 ADRs) |
| **Build** | 0:25 | "The agent wrote the code and the tests inside fences I set: `CLAUDE.md` rules, lint for module boundaries, one test per business rule. Ten steps, each ending with a green `verify` and a report before the next. And I kept reading the code: when I saw the appointment list look up each technician's name separately, I asked whether that was an N+1 problem. It was; now each page asks the workshop module once, in a batch, with a test that counts the calls." | `CLAUDE.md`; `describe()` in `booking.service.ts` with `techniciansByIds` |
| **Verify** | 0:20 | "A green test only counts if it can fail. The concurrency test, 50 confirms racing for one slot, passed at once, so we broke the code on purpose: without the lock it still passed, because the database constraint is the second guard; without the lock *and* the constraint handling, it failed. Now I know the test guards something real. The same check ran on every step, and k6 measured the rest." | `concurrency.e2e.test.ts`; AI log #42 |
| **Own** | 0:05 | "Every request, what the agent did and what I corrected is in the AI log: 46 entries." | `docs/project/ai-log.md` |

### 5. Learned and challenges (0:30)
- Learned: the agent is fastest when the fences are written down; the value of a test is proven only by breaking the
  code; measure before claiming scale.
- Challenges: Fastify's `:` routes, time zones and DST in opening hours, keeping three vulnerability-exception lists in
  step, a shared dev box.
- Close: one sentence on next steps (authentication, scale-out, availability model), link to the repo.

## Preparation checklist
- [ ] Stack up locally: `docker compose --profile app up -d`, then `pnpm dev` in `HubWeb/` (or the `web` service).
- [ ] Rate limits **on** for the demo (default 30 writes/min); seed fresh (`pnpm db:seed`) so the slots are free.
- [ ] Terminal tabs ready: (1) concurrency test, (2) `psql` as `hub_app`, (3) the 429 loop, (4) `curl -I` for the headers.
- [ ] Editor tabs: README, system-design diagram, load results, ai-log, `prisma-appointment.repository.ts`.
- [ ] Browser: HubWeb in two tabs, Scalar `/docs`.
- [ ] **Hide personal and private details:** no host names, IP addresses, home paths or e-mail in the terminal prompt,
      window titles or editor sidebar; do not open `.env` or `.dev-remote`.
- [ ] **Record the demo before the 429 loop**, or wait a minute after it: the loop uses up the write budget of your IP,
      and a demo retake right after it would get `429` too.
- [ ] Fresh-clone check again before recording (last one was before D-40): clone, follow the README from zero, book once.
- [ ] Screen: 1080p or higher, editor and terminal font large (about 18 pt), notifications off, one desktop.
- [ ] Two full dry runs with a timer, in one take each, as the real recording will be.
- [ ] Microphone: a headset or external mic, a quiet room; record 10 seconds and listen back before the real take.
- [ ] Order of live actions in the take: demo (UI) → concurrency test (started during 2a) → `/metrics` and the trace
      id → `psql` as `hub_app` → the 429 loop last, after every write the demo needs.

## Suggestions

- **S-1, open with the demo.** Decided: demo at 0:30. Format decided: **voice only, one take.**
- **S-2, one number per quality**, said out loud and shown: reliability "0 double bookings in 18 load runs and 50-way
  races"; scalability "about 250 req/s per instance within targets, scale out from there"; security "the app's database
  role cannot drop a table". Viewers remember three numbers, not a table.
- **S-3, two stories in part 3 (decided).** "Build": the N+1 question that led to batch lookups, which shows you
  read and steered the code, not only the plan. "Verify": the concurrency test checked by breaking the code on purpose,
  which shows how you made sure the tests prove something. Both are short and need no backstory.
- **S-4, say the limits yourself** (no authentication yet, numbers from a shared box, worker metrics not scraped).
  Owning them reads as judgement, not as a gap someone else found.
- **S-5, show code only twice** (the lock and one test). Everything else from the README and docs, which reviewers will
  open anyway; the video should point them to the right place.
- **S-6, one take: script in spoken sentences, rehearsed twice.** Short sentences with the on-screen action next to
  each, as a teleprompter or on a second screen. No cuts means no fixes: rehearse the full run twice with a timer, and
  keep going after a small slip (say it again, do not restart). Restart only if a live command fails.
- **S-7, start slow commands before you need them.** Kick off the concurrency test in its terminal tab while you talk
  through 2a, so it has finished when 2b shows it; the demo stack and seed are ready before you press record.

## Before you can submit (not part of the video, but the video points to it)
- [ ] **Git repository:** `git init`, `git config core.hooksPath .githooks`, commit, push to GitHub (public or shared
      with the reviewers); check that CI runs green there, since several jobs (CodeQL, dependency review, the image scan)
      have only run locally so far.
- [ ] Check `cp .env.example .env` in the README yourself (the agent may not read `.env` files).
- [ ] Read the first-person parts (README "AI Collaboration Narrative", system design §14) as your own words.
- [ ] Video host: unlisted YouTube, Loom or a shared drive link that works without sign-in; test the link logged out.
- [ ] The reply email: repository link and video link.

## Open questions for you

None. Decided: demo first; voice only; one take; part 3 stories: the N+1 batch lookups and the concurrency test broken on purpose.
