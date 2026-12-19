# Video script (voice only, one take, about 9:30)

Written from [video-plan.md](video-plan.md). Read it as spoken text: short sentences, a pause at each blank line.
**Screen** says what is on screen while you speak; `▶` marks a live action. Timings are cumulative. At a normal
pace (about 140 words a minute) each part fits its slot; if you run long, see "If the take runs long" at the end.

Every live command below was run against the local stack on 2026-12-19 and gave the output quoted here.

---

## Before you press record

1. Stack: `docker compose --profile app up -d` (PostgreSQL, migrations as the owner, `hub_app` password, seed, API on
   :3000, UI on :8080). Fresh seed so the demo slots are free.
2. Browser, three tabs: **A** and **B** on `http://localhost:8080`, **C** on `http://localhost:3000/docs`.
   Use the `web` container on :8080, not `pnpm dev`: through its nginx the UI's requests count apart from the
   terminal's `curl` in the rate limits, so the demo's writes don't bring the `429` forward.
   In **tab B**, fill step 1 and 2 with the same dealership, customer, vehicle, service, date and time you will use in
   tab A, press "Check availability", and leave it on the confirm step.
3. Terminal, four tabs (prompt without host name or home path, font about 18 pt):
   - **T1** `cd HubCore/apps/scheduler-api && nvm use 24` → ready to run
     `pnpm exec vitest run test/e2e/concurrency.e2e.test.ts --reporter=verbose` (about 15 s).
   - **T2** `curl -s localhost:3000/metrics | grep -E '^(sch_|plt_outbox)'`
   - **T3** `docker exec hub-postgres-1 psql "postgresql://hub_app:hub_app@localhost:5432/hub" -c 'DROP TABLE sch_appointment;'`
   - **T4** the rate-limit loop:
     `for i in $(seq 31); do curl -s -o /dev/null -w '%{http_code} ' -X POST localhost:3000/v1/sch/appointments -H 'content-type: application/json' -d '{}'; done; echo`
     then `curl -s -X POST localhost:3000/v1/sch/appointments -H 'content-type: application/json' -d '{}' -D - | grep -iE 'retry-after|^\{'`
4. Editor tabs, in this order: `README.md` (top), `docs/architecture/system-design.md` (architecture diagram),
   `prisma-appointment.repository.ts` (`lockResources`), `README.md` ("Measured with k6"),
   `libs/modules/sch/src/domain/ports/directories.ts`, `.github/workflows/ci.yml`, `docs/project/decisions.md`,
   `booking.service.ts` (`describe`), `docs/project/ai-log.md`.
5. Notifications off. Microphone check: record 10 seconds and listen back.

---

## 0:00 – 0:30 · Introduction

**Screen:** README, title and the requirement table.

> Hi, I'm [your name], and this is my solution to Keyloop's Scenario A, the Unified Service Scheduler.
>
> The job: an API that books a service for a vehicle, and only confirms it when a qualified technician *and* a
> service bay are both free for the whole duration. And never twice.
>
> I built the backend in full. The small booking UI is a thin client on top of it. Let me show you the result first.

## 0:30 – 1:30 · Demo

**Screen:** tab **A**, the booking UI.

> Step one: a dealership, a customer, their vehicle, and the service. A full service takes ninety minutes.

▶ Pick dealership, customer, vehicle, service. Next.

> Step two: a date and a time. "Check availability" doesn't book anything. It's a dry run that proposes a technician
> with the right skill and a free bay.

▶ Pick date and time → **Check availability**. The proposal appears.

> Step three: I confirm.

▶ **Confirm booking**. The done step shows the booking reference.

> Confirmed, with a booking reference. That's a Snowflake id: unique across instances and sortable by time.
>
> Now the interesting part. In this second tab, another customer looked at the very same slot a minute ago and saw
> the same proposal.

▶ Switch to tab **B** → **Confirm booking**. "That slot was just taken", with a new suggestion.

> They lose. The system says the slot was just taken, and offers the next free technician and bay instead.
> Two people, one slot, one booking. How that holds with fifty requests at once is coming up.

▶ (Optional, 5 s) tab **C**, Scalar at `/docs`: "The same API, documented and testable without the UI."

## 1:30 – 2:35 · Design, and how it's tested

**Screen:** system design, architecture diagram.

▶ In **T1**, start the concurrency test now, so it's done by 2b.

> The backend is NestJS on Fastify, with PostgreSQL as the source of truth. It's one deployable with five modules:
> dealerships, workshop, catalogue, customers, and scheduling.
>
> Booking works in two steps: preview, then confirm. Preview only reads. Confirm locks, checks again, and writes.
>
> Kafka, RabbitMQ and Redis sit behind interfaces, and they're used only when they're configured. Without them, the app
> runs on PostgreSQL alone, with in-memory adapters.

**Screen:** `libs/modules/`, open `sch`.

> Each module has one prefix used everywhere: the route, the folder, the table, the error codes and the events.
>
> On testing: every business rule has its own test with the rule id in its name. That's 237 backend tests, running on a
> real PostgreSQL in containers, plus UI tests, a browser test, and k6 load tests.

## 2:35 – 4:20 · Reliability and observability

**Screen:** README, "No double booking" table.

> Reliability starts with the core promise: no double booking. There are three guards.
>
> One: confirm takes database locks on the technician and the bay, always in the same order, so two bookings can't
> deadlock.

▶ Editor: `lockResources`, five seconds.

> Two: under the lock it checks for overlaps again, in the same transaction as the insert.
>
> Three: the database itself has exclusion constraints. Two confirmed appointments for one technician, or one bay,
> can't overlap. Not even through a bug, or a manual insert.

▶ **T1**, the finished test run.

> This test fires fifty confirms for one slot at the same moment. Exactly one gets "201 created", and forty-nine get a
> conflict with a new suggestion.
>
> Under sustained load, two hundred users fought over five slots for five minutes: 53 thousand lost races, and zero
> overlaps. Zero after every one of eighteen load runs.

**Screen:** README, idempotency section.

> Retries are safe too. Every confirm carries an idempotency key, stored with the booking itself. So if the server
> dies after saving but before answering, the retry gets the same booking, not a second one.
>
> Events go out through a transactional outbox, in the same transaction as the booking. So there's never a booking
> without its event, or an event without its booking.

▶ **T2**, the metrics.

> For observability, every log line carries the request's trace id, which the client also gets back in every error.
> The metrics count bookings, conflicts and outbox lag, and the readiness check tests every dependency.

## 4:20 – 6:00 · Scalability

**Screen:** README, "Measured with k6".

> Scalability: I measured it with k6. One API instance with one CPU, PostgreSQL with two, five hundred dealerships.
>
> At the expected load, 65 requests a second, a preview answers in 9 milliseconds at p95, a confirm in 45.
> One instance stays within target up to about 250 requests a second, and tops out near 300. Past that nothing fails;
> it queues. At that point the API's CPU is full while the database still has headroom.
>
> So the first step is more instances, not microservices. The API is stateless: locks live in PostgreSQL, rate limits
> are shared through Redis. About three instances cover the next phase.

**Screen:** `libs/modules/`, then `sch/src/domain/ports/directories.ts`.

> And can this modular monolith become microservices without a rewrite? Yes. Each module already behaves like a
> service: its own tables, public API and events, and lint fails the build if a module reaches into another.
>
> Scheduling reaches the others only through these four ports. To extract a module, you swap the in-process adapter
> for an HTTP client or an event-fed copy; the booking rules don't change. A test lists the foreign keys to drop on a
> split, and events already flow through Kafka.
>
> The expansion plan extracts a service only when a module needs its own scaling, after cheaper steps like a read
> replica and sharding by dealership. Scale out first, split on evidence. The seams are already in the code.

## 6:00 – 7:20 · Security

> Security is checked in three places: where the code is written, where requests arrive, and where it runs.

**Screen:** `.github/workflows/ci.yml`, the job list.

> In development, CI fails on known vulnerabilities, with pnpm audit and OSV-Scanner, on leaked secrets with
> gitleaks, and on code issues with CodeQL. Dependabot proposes updates weekly, and the AI agent can't read secret
> files.

**Screen:** README, "Security" table.

> At runtime, every request passes the same gates: a schema for every input, a body size limit, a timeout for slow
> clients, security headers, CORS for the web app only, and rate limits: three hundred requests a minute, and thirty
> writes.

▶ **T4**, the loop, then the second command.

> Thirty-one quick requests: thirty rejected as invalid, and the thirty-first gets 429, with a Retry-After header.
>
> In the infrastructure, least privilege. Containers run as non-root, images are scanned in CI, and the app doesn't
> connect to the database as its owner.

▶ **T3**.

> As the app's role, dropping the appointments table fails: "must be owner of table". The app reads and writes rows,
> but never changes the schema.
>
> What's not there yet is authentication, with customer and staff roles. It's the first item of the next phase.

## 7:20 – 9:05 · AI collaboration: from requirements to code

**Screen:** system design, §3 assumptions.

> Now, how I worked with the AI agent, from requirements to the final code.
>
> I gave the agent the challenge PDF; it compared the scenarios, and I chose A, backend first. Where the brief was
> unclear, we wrote assumptions down instead of guessing.

**Screen:** `docs/project/plan.md`, the ten steps.

> Before any code, I asked for a plan in a file, and reviewed it over several rounds.

**Screen:** `docs/project/decisions.md`.

> I didn't start from a blank prompt: I gave the agent the design specs of my own earlier project, and it adapted them.
> Then the agent proposed and I decided: preview then confirm, master data in its own modules, one prefix per module,
> brokers only when configured. Every decision is dated here; the big ones are ADRs.

**Screen:** `CLAUDE.md`, then `booking.service.ts`, `describe`.

> The agent wrote the code and tests inside fences I set: written rules, boundary lint, one test per business rule,
> and ten steps, each ending with a green verify.
>
> And I kept reading the code. When I saw the appointment list look up each technician's name separately, I asked if
> that was an N+1 problem. It was; now each page asks the workshop module once, in a batch, and a test counts the calls.

**Screen:** `concurrency.e2e.test.ts`.

> A green test only counts if it can fail. The concurrency test passed at once, so we broke the code on purpose.
> Without the lock it still passed, because the constraint is the second guard. Without both, it failed. So the test
> guards something real. We did that in every step.

**Screen:** `docs/project/ai-log.md`.

> Every request, what the agent did, and what I corrected is in this log.

## 9:05 – 9:35 · What I learned, and close

**Screen:** README, top.

> What I learned: the agent is fastest when the rules are written down, a test proves something only once you've seen
> it fail, and scale needs measuring. The hard parts were time zones and daylight saving, and keeping a shared dev box
> clean.
>
> Next: authentication, more instances, and the availability read model. It's all in the repository, starting from the
> README. Thanks for watching.

---

## If the take runs long

1. Skip the Scalar line in the demo.
2. In "Design", drop the prefix paragraph.
3. In "Scalability", keep only the first and the last k6 sentences.
4. In "Security", say one sentence per layer, and keep the two live proofs.

Keep reliability, the monolith-to-services part, and the AI collaboration whole.

## If a live command fails during the take

- **Concurrency test still running in 2b:** say "it's finishing", talk through the guards, and come back to T1 at the
  end of the section.
- **`429` doesn't appear:** the limit may be set to `0`. Say the limits and show the README table instead.
- **UI tab B books instead of "just taken":** tab B's preview was for another slot. Carry on: "the full race is in the
  test I'll show next."
