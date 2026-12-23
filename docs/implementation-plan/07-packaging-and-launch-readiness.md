# 07. Packaging and Launch Readiness

**Phase boundary:** PROPOSED.
**Authority:** This file is a roadmap phase, not an approved implementation task contract.
**Source requirements:** PRD v0.2 (`docs/prd.md`) — NFR-03, NFR-06, NFR-07 (CI), NFR-08; SP-01 to SP-06 review; PRD "The MVP is done when" (all nine items); PRD suggested chunk 10.
**Decisions applied:** D-12 (play-test protocol), D-13 (GitHub Actions, started in Phase 01).
**Decision gaps:** G-10 affects how the image runs the level import; decided in the Phase 02 spec. The behaviour of the server while its database is locked for a long time is open and needs an owner decision before launch (07.4.1).

## 07.1 Goal

Ship the MVP as one Docker image and prove every PRD done-criterion, including the play test with children.

Target outcome:

```text
CI: tests + level checks + translation check -> Docker image (API + frontend)
  -> run with SQLite volume -> privacy review -> device check -> play tests -> MVP sign-off
```

## 07.2 Estimate

```text
2.5–4 engineer-days
15–24 focused hours (excludes waiting time to arrange play tests)
```

## 07.3 Scope

Included:

* Multi-stage Docker build serving the API and the built frontend; SQLite on a mounted volume.
* Completing the GitHub Actions workflow started in Phase 01: Docker image build, and a check that every job gates merges.
* Privacy review against SP-01 to SP-06; device and browser check.
* Play tests under the D-12 protocol: at least one child from each age group, ideally three.

Excluded:

* Public hosting, domain, TLS and backups unless added by the owner. Monitoring beyond logs and `/healthz`.

## 07.4 Assumptions

- [ ] The image runs as a non-root user and needs no external network at runtime.
- [ ] A parent or guardian is present and gives verbal consent for each play-test session; notes only, with no video, audio, photos, names or schools (D-12).

### 07.4.1 Open before launch: a database that stays locked

Found in the Phase 03 follow-up review (2026-12-23) and reproduced there on a real server. No solution is chosen yet.

- **Trigger:** something outside the server holds the write lock of the SQLite file for many seconds. No client request is known to cause this.
- **Cause:** the store has four connections and a busy timeout of 5 seconds, and its calls take no context. Calls beyond the first four queue for a connection, four at a time, and neither a client that leaves nor a shutdown ends that wait.
- **Effect:** with 24 recovery requests at once and the database locked, 12 clients got no answer, and a shutdown passed its 15-second drain time and exited with code 1. The other routes that write to the store should behave the same way; this follows from the code and was not run.
- **Owner decision:** accept the risk for the MVP, limit the number of concurrent store calls in the server, or give the store calls a context. The last one changes the signature of the store, which is a Level 2 matter (`docs/tasks/03-http-api.md` §10).

## 07.5 Ordered Tasks

### Step 1 - Docker image

Estimate:

```text
0.5–1 engineer-day
3–6 hours
```

Tasks:

- [ ] Build the Go server and the React app in separate stages; copy both into a small runtime image.
- [ ] Mount the SQLite file on a volume; run migrations and the level import as decided for G-10 in the Phase 02 spec; the drift guard runs at startup (D-03).
- [ ] Add a container health check using `/healthz`.
- [ ] Get the owner decision of 07.4.1 and apply it; check that nothing in the image or its operation (level import, backup, maintenance) holds the write lock for long while the server runs.

Done when:

- [ ] `docker run` with a fresh volume serves the app, and data survives a container restart.

### Step 2 - CI pipeline

Estimate:

```text
0.5 engineer-day
3 hours
```

Tasks:

- [ ] Confirm the GitHub Actions workflow runs Go tests, frontend tests, translation check, level validation and solvability on every change, and fails on any failure (D-13).
- [ ] Add the Docker image build to the workflow.

Done when:

- [ ] A deliberately broken level or missing translation key fails CI.

### Step 3 - Privacy and device review

Estimate:

```text
1 engineer-day
6 hours
```

Tasks:

- [ ] Review screens, network requests, logs and the DB schema against SP-01 to SP-06; record findings.
- [ ] Confirm no third-party requests in the browser network panel.
- [ ] Check the full loop on a 10-inch tablet and a laptop in current Chrome, Safari and Firefox.

Done when:

- [ ] The review finds no violations (PRD DoD item 8) and the device check passes (NFR-03).

### Step 4 - Play tests and MVP sign-off

Estimate:

```text
0.5–1.5 engineer-days
3–9 hours
```

Tasks:

- [ ] The product owner runs play tests with children of family or friends: at least one child aged 6–9 and one aged 9–12, ideally three per group (D-12).
- [ ] The adult may open the app and hand over the device; any later help is logged as help.
- [ ] Record only age band, pathway, levels finished, where the child got stuck, and help given with a timestamp.
- [ ] Walk the nine PRD done-criteria and record evidence for each.

Done when:

- [ ] Every PRD done-criterion has recorded evidence (PRD DoD item 9 included).

## 07.6 Phase Definition of Done

This phase is done when:

- [ ] One Docker image runs the whole product with SQLite on a volume (NFR-06).
- [ ] CI enforces tests, level checks and translation coverage (NFR-07).
- [ ] Privacy review, device check and play tests are complete with evidence.

## 07.7 Risks

| Risk | Mitigation |
| ---- | ---------- |
| Play tests are hard to schedule | Schedule the D-12 sessions while Phases 02–05 are being built |
| Play tests expose usability problems late | Run a short informal test after Phase 05 with level 1–3 |
| A database that stays locked leaves requests without an answer and makes a shutdown fail (07.4.1) | Owner decision before launch; keep long write locks away from a running server |
| Collecting data about children during tests | Record outcomes only, no names, photos or recordings |

## 07.8 Proposed Requirement Coverage and Handoff

| Requirement / AC source | Proposed phase responsibility | Existing accepted behavior / justified deferral | Risk or unapproved decision |
| --- | --- | --- | --- |
| NFR-06 | Docker image and volume | — | — |
| NFR-07 | CI completed with the Docker build | Workflow from 01, frontend jobs from 04 | D-13 |
| NFR-08 | Health check in container | Logs/healthz from 03 | — |
| SP-01 … SP-06 | Final review | Built in 03–05 | — |
| DoD items 1–9 | Evidence walk-through | Most produced in earlier phases | D-12 |

A scope-ready verdict and a separately approved task contract are still required before implementation.
