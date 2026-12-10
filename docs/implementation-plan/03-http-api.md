# 03. HTTP API

**Phase boundary:** PROPOSED.
**Authority:** This file is a roadmap phase, not an approved implementation task contract.
**Source requirements:** PRD v0.2 (`docs/prd.md`) — API contract (v1), FR-01, FR-03, FR-05 (unlock rule), FR-08, FR-11, FR-13, FR-15, SP-04, SP-06, NFR-02, NFR-05, NFR-08; PRD DoD item 3; PRD suggested chunk 5.
**Decisions applied:** D-05 (new recovery code on demand), D-06 (recovery security), D-08 (solution never sent to the client), D-10 (classroom-sized rate limits), D-11 (language endpoints).
**Decision gaps:** None blocking.

## 03.1 Goal

Expose the rules core and the store through the v1 API so the full server-side loop works without a browser.

Target outcome:

```text
POST /players -> bearer ID -> GET levels -> POST /runs -> trace + outcome + star
  -> progress saved -> next level unlocked -> DELETE /players/me -> 204
```

## 03.2 Estimate

```text
3.5–5.5 engineer-days
21–33 focused hours
```

## 03.3 Scope

Included:

* HTTP server, routing, JSON error format, bearer-token auth with the anonymous ID.
* All eight v1 endpoints in the PRD v0.2 API table, including `POST /players/me/recovery-code` and `PATCH /players/me`.
* Unlock rule (level n+1 unlocks when n is solved), request size cap, rate limits per NFR-05, structured logs, `/healthz`.
* Contract test suite against a running server; latency measurement for `/runs`; classroom load test.

Excluded:

* Serving the built frontend (Phase 07), TLS/reverse proxy (deployment).

## 03.4 Assumptions

- [ ] `PATCH /api/v1/players/me` accepts only `language`; any other field is rejected (D-11, approved).
- [ ] `POST /runs` rejects runs on locked levels.
- [ ] Rate limits are in-process (single instance), which is enough for one Docker container.
- [ ] IP addresses are used in memory for rate limiting only, never logged (SP-04).

## 03.5 Ordered Tasks

### Step 1 - Server skeleton and cross-cutting behaviour

Estimate:

```text
1 engineer-day
6 hours
```

Tasks:

- [ ] Add the HTTP server with graceful shutdown, `/healthz`, JSON error responses and structured JSON request logs carrying only the anonymous player ID.
- [ ] Cap request bodies at 16 KB and return a clear error above it.
- [ ] Add rate limits per NFR-05 (D-06, D-10): profile creation about 60 per IP per hour with bursts; runs about 60 per minute per player ID with a per-IP ceiling of about 1,500 per minute; recovery about 30 per IP per 10 minutes; a server-wide cap on failed recovery attempts that logs an alert.
- [ ] Add bearer-token middleware that resolves the player or returns 401.

Done when:

- [ ] Tests cover 401, 413 and 429 responses, the failed-recovery alert, and show no IP address in log output.

### Step 2 - Player endpoints

Estimate:

```text
1–1.5 engineer-days
6–9 hours
```

Tasks:

- [ ] `POST /api/v1/players`: create profile with the language from the body; return ID, nickname, avatar, recovery code.
- [ ] `POST /api/v1/players/recover`: accept a Crockford Base32 code (case-insensitive, O as 0, I/L as 1); return the player ID and use up the code; same error for every failure.
- [ ] `POST /api/v1/players/me/recovery-code`: generate a new code and invalidate the previous one (D-05).
- [ ] `PATCH /api/v1/players/me`: change the language only (D-11).
- [ ] `DELETE /api/v1/players/me`: delete profile and progress; 204.

Done when:

- [ ] Contract tests cover creation, recovery on a "second device" (new client, same code), reuse of a used code failing, an old code failing after a new one is generated, a language change, and deletion followed by 401.

### Step 3 - Level and run endpoints

Estimate:

```text
1–2 engineer-days
6–12 hours
```

Tasks:

- [ ] `GET /api/v1/pathways/{pathway}/levels`: ordered list with locked, solved and star state for the caller.
- [ ] `GET /api/v1/levels/{id}`: level definition with version, without the reference solution (D-08).
- [ ] `POST /api/v1/runs`: validate program, run interpreter, return trace, outcome and star; save progress on `reached_goal` and unlock the next level.
- [ ] Reject runs on locked levels and unknown pathways with clear errors.

Done when:

- [ ] Contract tests show solving level 1 unlocks level 2, a worse later solve does not lower the best result, an invalid program returns a validation error, not an outcome, and no level response contains the reference solution.

### Step 4 - Contract suite and performance check

Estimate:

```text
0.5–1 engineer-day
3–6 hours
```

Tasks:

- [ ] Run the contract suite against a real server process with a temporary DB.
- [ ] Measure `POST /runs` p95 with the slowest allowed program (step-limit case) and record the result.
- [ ] Classroom load test: 30 parallel clients from one IP create profiles and submit runs (D-10).

Done when:

- [ ] Every endpoint has passing contract tests (PRD DoD item 3), p95 ≤ 100 ms locally (NFR-02), and all 30 classroom clients succeed without a 429.

## 03.6 Phase Definition of Done

This phase is done when:

- [ ] The full server-side loop in 03.1 runs with `curl` and with the contract suite.
- [ ] The client cannot submit an outcome; the server computes all outcomes (FR-10).
- [ ] Logs are JSON, contain the anonymous ID only, and `/healthz` reports DB reachability.

## 03.7 Risks

| Risk | Mitigation |
| ---- | ---------- |
| A 6-character recovery code can be brute-forced | Per-IP limit, server-wide failure cap with alert, single-use codes, uniform errors (D-06) |
| A recovered profile stays open to whoever recovered it, even after a new code | Accepted risk for the MVP; rotate the player ID on recovery if many players are expected |
| Rate limits block a classroom on one shared IP | Limits sized per D-10; classroom load test |
| The bearer ID leaks through logs or URLs | Header only; log redaction test |

## 03.8 Proposed Requirement Coverage and Handoff

| Requirement / AC source | Proposed phase responsibility | Existing accepted behavior / justified deferral | Risk or unapproved decision |
| --- | --- | --- | --- |
| API contract v1 | All eight endpoints | — | — |
| FR-01, FR-03, FR-15 | Player endpoints | UI in 04 | D-05, D-06, D-11 |
| FR-05 | Unlock rule | Content in 06 | — |
| FR-08, FR-11, FR-13 | `/runs` and progress save | Rules from 01, store from 02 | — |
| SP-04, SP-06 | Logs without IP; delete endpoint | UI in 04 | — |
| NFR-02, NFR-05, NFR-08 | Measured p95, limits, classroom load test, logs, healthz | — | Local measurement only; D-10 |

A scope-ready verdict and a separately approved task contract are still required before implementation.
