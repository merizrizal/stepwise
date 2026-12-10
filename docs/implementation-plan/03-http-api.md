# 03. HTTP API

**Phase boundary:** PROPOSED.
**Authority:** This file is a roadmap phase, not an approved implementation task contract.
**Source requirements:** PRD rev 20 — API contract (v1), FR-01, FR-03, FR-05 (unlock rule), FR-08, FR-11, FR-13, FR-15, SP-04, SP-06, NFR-02, NFR-05, NFR-08; PRD DoD item 3; PRD suggested chunk 5.
**Decision gaps:** G-02 (recovery response shape), **G-07** rate limit on `/players/recover`. A settings endpoint for language is not in the v1 table (see Assumptions).

## 03.1 Goal

Expose the rules core and the store through the v1 API so the full server-side loop works without a browser.

Target outcome:

```text
POST /players -> bearer ID -> GET levels -> POST /runs -> trace + outcome + star
  -> progress saved -> next level unlocked -> DELETE /players/me -> 204
```

## 03.2 Estimate

```text
3–5 engineer-days
18–30 focused hours
```

## 03.3 Scope

Included:

* HTTP server, routing, JSON error format, bearer-token auth with the anonymous ID.
* All six v1 endpoints, plus a way to save the language choice (FR-15).
* Unlock rule (level n+1 unlocks when n is solved), request size cap, per-IP rate limits, structured logs, `/healthz`.
* Contract test suite against a running server; latency measurement for `/runs`.

Excluded:

* Serving the built frontend (Phase 07), TLS/reverse proxy (deployment).

## 03.4 Assumptions

- [ ] Language is saved through a small addition to the v1 contract (for example `PATCH /api/v1/players/me`); this is a contract change and needs owner approval.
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
- [ ] Add per-IP rate limits on profile creation, runs and recovery (G-07).
- [ ] Add bearer-token middleware that resolves the player or returns 401.

Done when:

- [ ] Tests cover 401, 413 and 429 responses and show no IP address in log output.

### Step 2 - Player endpoints

Estimate:

```text
0.5–1 engineer-day
3–6 hours
```

Tasks:

- [ ] `POST /api/v1/players`: create profile; return ID, nickname, avatar, recovery code.
- [ ] `POST /api/v1/players/recover`: return the player ID for a valid code; same error for every invalid code.
- [ ] `DELETE /api/v1/players/me`: delete profile and progress; 204.
- [ ] Save the language choice (assumption above).

Done when:

- [ ] Contract tests cover creation, recovery on a "second device" (new client, same code) and deletion followed by 401.

### Step 3 - Level and run endpoints

Estimate:

```text
1–2 engineer-days
6–12 hours
```

Tasks:

- [ ] `GET /api/v1/pathways/{pathway}/levels`: ordered list with locked, solved and star state for the caller.
- [ ] `GET /api/v1/levels/{id}`: level definition with version.
- [ ] `POST /api/v1/runs`: validate program, run interpreter, return trace, outcome and star; save progress on `reached_goal` and unlock the next level.
- [ ] Reject runs on locked levels and unknown pathways with clear errors.

Done when:

- [ ] Contract tests show solving level 1 unlocks level 2, a worse later solve does not lower the best result, and an invalid program returns a validation error, not an outcome.

### Step 4 - Contract suite and performance check

Estimate:

```text
0.5–1 engineer-day
3–6 hours
```

Tasks:

- [ ] Run the contract suite against a real server process with a temporary DB.
- [ ] Measure `POST /runs` p95 with the slowest allowed program (step-limit case) and record the result.

Done when:

- [ ] Every endpoint has passing contract tests (PRD DoD item 3) and p95 ≤ 100 ms locally (NFR-02).

## 03.6 Phase Definition of Done

This phase is done when:

- [ ] The full server-side loop in 03.1 runs with `curl` and with the contract suite.
- [ ] The client cannot submit an outcome; the server computes all outcomes (FR-10).
- [ ] Logs are JSON, contain the anonymous ID only, and `/healthz` reports DB reachability.

## 03.7 Risks

| Risk | Mitigation |
| ---- | ---------- |
| A 6-character recovery code can be brute-forced | Rate limit `/recover` (G-07), uniform errors, consider a larger alphabet |
| The bearer ID leaks through logs or URLs | Header only; log redaction test |
| Adding a language endpoint changes the approved v1 contract | Get owner approval in this phase's spec |

## 03.8 Proposed Requirement Coverage and Handoff

| Requirement / AC source | Proposed phase responsibility | Existing accepted behavior / justified deferral | Risk or unapproved decision |
| --- | --- | --- | --- |
| API contract v1 | All six endpoints | — | Language endpoint not in table |
| FR-01, FR-03 | Player endpoints | UI in 04 | G-02, G-07 |
| FR-05 | Unlock rule | Content in 06 | — |
| FR-08, FR-11, FR-13 | `/runs` and progress save | Rules from 01, store from 02 | — |
| SP-04, SP-06 | Logs without IP; delete endpoint | UI in 04 | — |
| NFR-02, NFR-05, NFR-08 | Measured p95, limits, logs, healthz | — | Local measurement only |

A scope-ready verdict and a separately approved task contract are still required before implementation.
