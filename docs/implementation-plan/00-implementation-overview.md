# 00. Implementation Plan Overview

**Roadmap authority:** PROPOSED decomposition; not an approved ADR, task contract, or execution authorization.
**Roadmap status:** ROADMAP_READY_FOR_SCOPE_REVIEW
**Authoritative sources and revision:**
- Stepwise — MVP PRD **v0.2** (2026-12-10), `docs/prd.md`.
- Owner decisions D-01 to D-16, all written into the PRD's "Decisions" section. D-01 (React) and D-02 (levels read from the database) date from 2026-12-08; D-03 to D-13 come from the 2026-12-10 review of the PRD and this plan; D-14 (goal check) and D-15 (wall model) come from the 2026-12-10 Phase 01 scope-readiness review; D-16 (square grids) comes from the 2026-12-10 Phase 01 draft-specification review.
- No ADRs, architecture docs or approved task contracts exist yet. The PRD architecture diagram (embedded node) was not inspected.

**Repository/project state:** New project. The repository contains only `README.md` and `docs/`; git on `main` with a GitHub remote (`origin`). No `.github/` workflows yet; CI will use GitHub Actions (D-13). Toolchain observed when this plan was first written: Go 1.24.7, Node 22, Docker 29, git 2.43; no `sqlite3` CLI.

This directory translates the PRD into **proposed** implementation phases. Every phase still needs its own scope-readiness review, bounded task contract and approval before any code changes.

Each phase file has a goal, scope, assumptions, ordered tasks, estimates, checkboxes, definition of done, risks and requirement coverage.

## 00.1 Directory Name

```text
docs/implementation-plan
```

The content is one plan, not alternative variants, and each file describes work to be implemented in order.

## 00.2 Estimation Rules

```text
1 engineer-day = about 6 focused engineering hours
```

Estimates exclude external delays: arranging play tests with children, hosting/DNS setup, and review or approval time between CDAE gates. They assume one experienced engineer (Go strong, React working knowledge) working with agent assistance under CDAE.

## 00.3 Phase Summary

| Phase | File | Goal | Estimate |
| ----- | ---- | ---- | -------- |
| 00 | `00-implementation-overview.md` | Explain execution plan | Documentation only |
| 01 | `01-rules-core.md` | Level format, validation, interpreter and solvability check as a pure Go library; minimal CI | 4–7 engineer-days |
| 02 | `02-persistence-and-level-store.md` | SQLite schema for players, progress and levels; level import and drift guard | 2.5–4 engineer-days |
| 03 | `03-http-api.md` | v1 API with anonymous bearer auth, limits, logs and contract tests | 3.5–5.5 engineer-days |
| 04 | `04-web-app-shell.md` | React app: start screen, profile picker, languages, pathway choice, level map, settings | 3.5–6 engineer-days |
| 05 | `05-play-experience.md` | Board, trace playback, block editor, failure feedback | 5–8 engineer-days |
| 06 | `06-level-content.md` | 30 levels and all hints in both languages, all proven solvable | 3–5 engineer-days |
| 07 | `07-packaging-and-launch-readiness.md` | Docker image, full CI checks, privacy review, play tests, MVP sign-off | 2.5–4 engineer-days |

Estimated MVP total:

```text
24–39.5 engineer-days (about 144–237 focused hours)
```

Changes since the first estimate (2026-12-10): Phase 01 is lower because the reference solution replaces exhaustive search (D-08); Phase 03 adds two endpoints and a classroom load test (D-05, D-10, D-11); Phase 04 adds the profile picker (D-09); Phase 07 is lower because CI starts in Phase 01 (D-13).

## 00.4 Recommended Build Order

1. **01 Rules core.** Everything else depends on the level format and on the interpreter's outcomes, and it can be tested without I/O. It is also the strictest-contract part of the project, which makes it the best first CDAE delivery.
2. **02 Persistence and level store.** Needs the level type from 01 so levels can be stored and validated on import.
3. **03 HTTP API.** Wires 01 and 02 together. At the end of this phase a run can be submitted with `curl` and progress is saved, which proves the server-side core loop.
4. **04 Web app shell** and **05 Play experience.** Build against the real API. 04 first, so the play screen has profile, language and navigation to sit in.
5. **06 Level content.** Can start once 01 is done (only the validator and solvability check are needed), in parallel with 02–05. Ships content for the final build.
6. **07 Packaging and launch readiness.** Last, because the privacy review and play tests need the whole product. Schedule the play-test sessions (D-12) while 02–05 are being built.

CI grows with the phases (D-13): 01 adds Go vet, tests and the level checker; 04 adds frontend tests and the translation-key check; 07 adds the Docker build.

Prove the smallest end-to-end workflow (00.6) before building all 30 levels or polishing animation.

## 00.5 Cross-Phase Principles

- [ ] The Go server decides every outcome; the client only edits programs and animates traces (FR-10).
- [ ] Same level version + same program ⇒ byte-identical trace (NFR-01). No maps iterated for output order, no time or randomness in the interpreter.
- [ ] No personal data anywhere: no free-text input, no third-party scripts, no external links (SP-01 to SP-05). Every phase's review checks this.
- [ ] Every user-visible string goes through the translation file, in both Bahasa Indonesia and English, from the first screen built (FR-15).
- [ ] Progress state changes (profile created, level solved, profile deleted) are logged as structured JSON with the anonymous player ID only (NFR-08, SP-04).
- [ ] Tests check behaviour at public boundaries: interpreter outcomes, API contracts, translation-key coverage.
- [ ] Phase/chunk labels stay in planning documents, not in code or config.

## 00.6 Recommended MVP Slice

```text
One Explorer level authored as JSON, checked in CI, imported into the DB
  -> new anonymous profile created on first visit (no sign-up)
  -> child builds "move, move, turn_right, move" with blocks
  -> POST /api/v1/runs -> Go interpreter -> trace + reached_goal
  -> board animates the trace
  -> progress row saved, level 2 unlocks, survives reload
```

## 00.7 Tracking Format

```text
- [ ] Task not started
- [x] Task completed
```

Check a task only when the behaviour exists and has been verified. Planning never checks a box.

## 00.8 Definition of MVP Done

```text
open app (no sign-up, Bahasa by default, switch to English)
  -> pick Explorer or Builder
  -> solve levels 1..15 with blocks; failures show the age-appropriate hint
  -> stars and unlocks shown on the level map, kept per pathway
  -> reload keeps progress; recovery code restores it on a second device
  -> delete profile removes every row
  -> runs in one Docker image with SQLite on a mounted volume
```

All nine PRD "MVP is done when" checks must pass, including the play test with one child from each age group.

## 00.9 Requirement-to-Phase Traceability

| PRD requirement / acceptance criterion | Proposed phase | Deferred/outside current slice | Evidence and decision gap |
| --- | --- | --- | --- |
| Goal: play within one minute, no sign-up | 04 | — | DoD check in 07 |
| Goal: 15 levels per pathway | 06 | — | — |
| Goal: every level proven solvable | 01 (checker, CI), 06 (applied), 07 (full CI) | — | D-08 reference solution |
| Goal: determinism | 01 | — | NFR-01 |
| FR-01 anonymous profile | 02 (storage), 03 (endpoint), 04 (UI) | — | — |
| FR-02 profile IDs in browser | 04 | — | D-09 up to 4 profiles; ID is also the bearer token, storage choice is a spec item |
| FR-03 recovery code | 02, 03, 04 | — | D-05 new code on each show; D-06 single-use, Crockford Base32 |
| FR-04 versioned level JSON with reference solution | 01 | — | D-03, D-08 |
| FR-05 15 levels, ordered unlock | 03 (unlock rule), 06 (content) | — | — |
| FR-06 reject invalid/unsolvable level | 01 (checks), 02 (import, drift guard), 01/07 (CI) | — | D-03, D-08 |
| FR-07 block set, counting, depth 2 | 01 (AST), 05 (editor) | — | D-07 |
| FR-08 server runs program, returns trace | 01, 03 | — | — |
| FR-09 five outcomes, 200-step limit | 01 | — | PRD open question on 200 for 8×8 (G-05, non-blocking) |
| FR-10 client animates only | 05 | — | — |
| FR-11 star rule | 01 (computation), 03 (returned/saved) | — | D-07 counting |
| FR-12 hints per outcome per age | 05 (display), 06 (text) | — | — |
| FR-13 record best result, version rules | 02, 03 | — | D-04 |
| FR-14 level map | 04 | — | — |
| FR-15 two languages, saved with profile, device default | 02 (column), 03 (endpoints), 04 | — | D-11 |
| SP-01 … SP-05 | 04, 05 (built in), 07 (review) | — | — |
| SP-06 delete profile | 02, 03, 04 | — | — |
| SP-07 future privacy review | — | Outside MVP build; process rule | — |
| NFR-01 determinism | 01 | — | — |
| NFR-02 p95 ≤ 100 ms on /runs | 03 | — | Measured locally; no production load target given |
| NFR-03 tablet + laptop, three browsers | 04, 05, 07 | — | Safari test device needed |
| NFR-04 48 px targets, not colour alone | 04, 05 | — | — |
| NFR-05 16 KB body, classroom-sized rate limits | 03 | — | D-06, D-10; classroom load test |
| NFR-06 one Docker image, SQLite volume | 07 | — | — |
| NFR-07 interpreter tests, levels solved in CI | 01, 04, 07 | — | D-13 GitHub Actions from Phase 01 |
| NFR-08 JSON logs, /healthz | 03 | — | — |
| DoD: play test, two children | 07 | — | D-12 protocol |
| PRD "Out of scope" list | — | Excluded from all phases | — |

## 00.10 Decision Gaps

The owner settled every Level 2 gap except G-05 in the 2026-12-10 review. Decisions are recorded in the PRD (v0.2, "Decisions").

| ID | Gap | Affects | Status |
| --- | --- | --- | --- |
| G-01 | How levels get into the DB, and what the CI solvability check runs against | 02, 06, 07 | **Decided, D-03:** versioned JSON in the repo, checked in CI, loaded by an import command that rejects the whole batch on failure; server refuses to start on drift |
| G-02 | Showing a recovery code when only its hash is stored | 02, 03, 04 | **Decided, D-05:** "show code" generates a new code and invalidates the old one; `POST /api/v1/players/me/recovery-code` |
| G-03 | Block counting for max length and star target; maximum nesting depth | 01, 05, 06 | **Decided, D-07:** every block counts once, `repeat` counts as one; depth at most 2 |
| G-04 | Solvability method | 01 | **Decided, D-08:** reference solution per level replayed in CI, must meet max length and star target; search for shorter programs only warns; solution never sent to the client |
| G-05 | Is 200 steps right for 8×8 with nested loops? | 01, 06 | **Open**, non-blocking; Phase 06 data confirms |
| G-06 | Where the language is saved | 02, 03, 04 | **Decided, D-11:** `language` column on `players`, set by `POST /players`, changed by `PATCH /players/me` (language only); device default in the browser |
| G-07 | Brute-forcing the 6-character recovery code | 03 | **Decided, D-06:** per-IP limit plus server-wide failure cap with log alert; single-use codes; Crockford Base32; uniform errors. Player-ID rotation on recovery deferred as an accepted risk |
| G-08 | CI provider | 01, 04, 07 | **Decided, D-13:** GitHub Actions, minimal CI from Phase 01 |
| G-09 | Who runs play tests and where | 07 | **Decided, D-12:** owner with children of family or friends; consent, notes only, "help" defined |
| G-10 | How a new level version reaches a running deployment without a new Docker image | 02, 07 | **Open**, decide in the Phase 02 spec |

Further decisions from the same review: D-04 (level versions never take away a solve, unlock or star), D-09 (up to 4 profiles per browser) and D-10 (rate limits sized for a classroom on one IP).

## 00.11 Source Alignment

The PRD v0.2 now records D-01 to D-16, the `levels` table, the `language` column and the two new endpoints. The source conflict noted in the first version of this plan (levels as repository files vs D-02) is resolved by D-03. No known conflict remains between the PRD and this plan.

## 00.12 Next Governance Gate

This roadmap is a planning proposal. Recommended first delivery: **Phase 01 — Rules core**; its blocking gaps (G-03, G-04) are now decided. Run `specification-readiness-authority` in **scope readiness** mode on that phase, then author its ADS/task contract under separate authorization. Only an approved, committed contract can proceed to implementation preflight; this overview does not authorize code changes.
