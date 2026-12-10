# 07. Packaging and Launch Readiness

**Phase boundary:** PROPOSED.
**Authority:** This file is a roadmap phase, not an approved implementation task contract.
**Source requirements:** PRD rev 20 — NFR-03, NFR-06, NFR-07 (CI), NFR-08; SP-01 to SP-06 review; PRD "The MVP is done when" (all nine items); PRD suggested chunk 10.
**Decision gaps:** **G-08** CI provider and remote repository; **G-09** play-test location and facilitator.

## 07.1 Goal

Ship the MVP as one Docker image and prove every PRD done-criterion, including the play test with children.

Target outcome:

```text
CI: tests + level checks + translation check -> Docker image (API + frontend)
  -> run with SQLite volume -> privacy review -> device check -> play tests -> MVP sign-off
```

## 07.2 Estimate

```text
2.5–4.5 engineer-days
15–27 focused hours (excludes waiting time to arrange play tests)
```

## 07.3 Scope

Included:

* Multi-stage Docker build serving the API and the built frontend; SQLite on a mounted volume.
* CI pipeline running Go tests, frontend tests, translation coverage and level validation/solvability.
* Privacy review against SP-01 to SP-06; device and browser check.
* Play tests with at least one child from each age group.

Excluded:

* Public hosting, domain, TLS and backups unless added by the owner. Monitoring beyond logs and `/healthz`.

## 07.4 Assumptions

- [ ] The image runs as a non-root user and needs no external network at runtime.
- [ ] A parent or guardian is present and consents for each play-test session; no personal data about the children is recorded.

## 07.5 Ordered Tasks

### Step 1 - Docker image

Estimate:

```text
0.5–1 engineer-day
3–6 hours
```

Tasks:

- [ ] Build the Go server and the React app in separate stages; copy both into a small runtime image.
- [ ] Mount the SQLite file on a volume; run migrations and level import at startup per G-01.
- [ ] Add a container health check using `/healthz`.

Done when:

- [ ] `docker run` with a fresh volume serves the app, and data survives a container restart.

### Step 2 - CI pipeline

Estimate:

```text
0.5–1 engineer-day
3–6 hours
```

Tasks:

- [ ] Choose the CI provider and remote (G-08).
- [ ] Run Go tests, frontend tests, translation check, level validation and solvability on every change; fail the build on any failure.
- [ ] Build the Docker image in CI.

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

- [ ] Run play tests with at least one child aged 6–9 and one aged 9–12 (G-09).
- [ ] Record only whether each child finished the first five levels without adult help, and anonymous observations.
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
| Play tests are hard to schedule | Arrange G-09 early, while Phases 02–05 are being built |
| Play tests expose usability problems late | Run a short informal test after Phase 05 with level 1–3 |
| Collecting data about children during tests | Record outcomes only, no names, photos or recordings |

## 07.8 Proposed Requirement Coverage and Handoff

| Requirement / AC source | Proposed phase responsibility | Existing accepted behavior / justified deferral | Risk or unapproved decision |
| --- | --- | --- | --- |
| NFR-06 | Docker image and volume | — | — |
| NFR-07 | CI | Tests from 01–06 | G-08 |
| NFR-08 | Health check in container | Logs/healthz from 03 | — |
| SP-01 … SP-06 | Final review | Built in 03–05 | — |
| DoD items 1–9 | Evidence walk-through | Most produced in earlier phases | G-09 |

A scope-ready verdict and a separately approved task contract are still required before implementation.
