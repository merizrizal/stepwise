# 00. Implementation Plan Overview

**Roadmap authority:** PROPOSED decomposition; not an approved ADR, task contract, or execution authorization.
**Roadmap status:** ROADMAP_READY_FOR_SCOPE_REVIEW
**Authoritative sources and revision:**
- Code Path — MVP PRD, live doc https://claude.ai/artifact/VieAZdA9Yg9jWHWKdQYuzV, **rev 20** (2026-12-08), snapshot at `docs/prd/code-path-mvp-prd.md`.
- Owner decisions given in chat on 2026-12-08 (not yet written into the PRD, see 00.11):
  - D-01: the frontend uses **React**.
  - D-02: levels are stored **in the database**, not as JSON files in the repository.
- No ADRs, architecture docs or approved task contracts exist yet. The PRD architecture diagram (embedded node) was not inspected.

**Repository/project state:** New project. `code-path/` contains only `docs/`; git initialised on `main`, no commits. Observed toolchain in this workspace: Go 1.24.7, Node 22, Docker 29, git 2.43; no `sqlite3` CLI. No CI provider and no remote repository are connected.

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
| 01 | `01-rules-core.md` | Level format, validation, interpreter and solvability check as a pure Go library | 4.5–8 engineer-days |
| 02 | `02-persistence-and-level-store.md` | SQLite schema for players, progress and levels; level import path | 2.5–4 engineer-days |
| 03 | `03-http-api.md` | v1 API with anonymous bearer auth, limits, logs and contract tests | 3–5 engineer-days |
| 04 | `04-web-app-shell.md` | React app: start screen, languages, profile, pathway choice, level map, settings | 3–5 engineer-days |
| 05 | `05-play-experience.md` | Board, trace playback, block editor, failure feedback | 5–8 engineer-days |
| 06 | `06-level-content.md` | 30 levels and all hints in both languages, all proven solvable | 3–5 engineer-days |
| 07 | `07-packaging-and-launch-readiness.md` | Docker image, CI checks, privacy review, play tests, MVP sign-off | 2.5–4.5 engineer-days |

Estimated MVP total:

```text
23.5–39.5 engineer-days (about 141–237 focused hours)
```

## 00.4 Recommended Build Order

1. **01 Rules core.** Everything else depends on the level format and on the interpreter's outcomes, and it can be tested without I/O. It is also the strictest-contract part of the project, which makes it the best first CDAE delivery.
2. **02 Persistence and level store.** Needs the level type from 01 so levels can be stored and validated on import.
3. **03 HTTP API.** Wires 01 and 02 together. At the end of this phase a run can be submitted with `curl` and progress is saved, which proves the server-side core loop.
4. **04 Web app shell** and **05 Play experience.** Build against the real API. 04 first, so the play screen has profile, language and navigation to sit in.
5. **06 Level content.** Can start once 01 is done (only the validator and solvability check are needed), in parallel with 02–05. Ships content for the final build.
6. **07 Packaging and launch readiness.** Last, because the privacy review and play tests need the whole product.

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
One Explorer level stored in the DB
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
| Goal: every level proven solvable | 01 (checker), 06 (applied), 07 (CI) | — | G-04 solvability method |
| Goal: determinism | 01 | — | NFR-01 |
| FR-01 anonymous profile | 02 (storage), 03 (endpoint), 04 (UI) | — | — |
| FR-02 profile ID in browser | 04 | — | ID is also the bearer token: storage choice is a spec item |
| FR-03 recovery code | 02, 03, 04 | — | **G-02** hash-only storage vs "show code" later |
| FR-04 versioned level JSON | 01 | — | G-03 block counting, nesting depth |
| FR-05 15 levels, ordered unlock | 03 (unlock rule), 06 (content) | — | — |
| FR-06 reject invalid/unsolvable level | 01 (checks), 02 (enforced on import) | — | **G-01** wording assumes level files; D-02 moves levels to DB |
| FR-07 block set | 01 (AST), 05 (editor) | — | G-03 |
| FR-08 server runs program, returns trace | 01, 03 | — | — |
| FR-09 five outcomes, 200-step limit | 01 | — | PRD open question on 200 for 8×8 (G-05, non-blocking) |
| FR-10 client animates only | 05 | — | — |
| FR-11 star rule | 01 (computation), 03 (returned/saved) | — | G-03 block counting |
| FR-12 hints per outcome per age | 05 (display), 06 (text) | — | — |
| FR-13 record best result | 02, 03 | — | — |
| FR-14 level map | 04 | — | — |
| FR-15 two languages, saved with profile | 02 (column), 03, 04 | — | **G-06** `players` table has no language column |
| SP-01 … SP-05 | 04, 05 (built in), 07 (review) | — | — |
| SP-06 delete profile | 02, 03, 04 | — | — |
| SP-07 future privacy review | — | Outside MVP build; process rule | — |
| NFR-01 determinism | 01 | — | — |
| NFR-02 p95 ≤ 100 ms on /runs | 03 | — | Measured locally; no production load target given |
| NFR-03 tablet + laptop, three browsers | 04, 05, 07 | — | Safari test device needed |
| NFR-04 48 px targets, not colour alone | 04, 05 | — | — |
| NFR-05 16 KB body, per-IP rate limits | 03 | — | **G-07** recovery endpoint not listed for rate limiting |
| NFR-06 one Docker image, SQLite volume | 07 | — | — |
| NFR-07 interpreter tests, levels solved in CI | 01, 07 | — | **G-08** no CI provider chosen |
| NFR-08 JSON logs, /healthz | 03 | — | — |
| DoD: play test, two children | 07 | — | PRD open question: who and where (G-09) |
| PRD "Out of scope" list | — | Excluded from all phases | — |

## 00.10 Decision Gaps

Level 2 (product/owner) decisions are marked **L2**. None blocks Phase 01.

| ID | Gap | Affects | Kind |
| --- | --- | --- | --- |
| G-01 | D-02 puts levels in the DB, but the PRD still says levels are repo files loaded at startup, and FR-06 talks about "level files". How do levels get into the DB (seed from JSON in the repo via migration, an import command, or something else), and what is the CI solvability check run against? | 02, 06, 07 | **L2**, needed before Phase 02 spec |
| G-02 | FR-03 says a player can *show* their recovery code, but the data model stores only `recovery_code_hash` and only `POST /players` returns the code. Show once at creation, regenerate on demand, or store it retrievably? | 02, 03, 04 | **L2**, needed before Phase 02 spec |
| G-03 | How blocks are counted for max length and star target (does `repeat` count as one block plus its body?), and the maximum nesting depth. | 01, 05, 06 | Spec decision for Phase 01; owner confirms |
| G-04 | Solvability method: exhaustive search within max length, a reference solution stored with each level and verified, or both. | 01 | Spec decision for Phase 01 |
| G-05 | PRD open question: is 200 steps right for 8×8 with nested loops? | 01, 06 | Non-blocking; Phase 06 data can confirm |
| G-06 | FR-15 saves the language with the profile, but `players` has no language column. | 02 | Spec fix; low risk |
| G-07 | NFR-05 rate-limits profile creation and runs but not `/players/recover`; a 6-character code is guessable without a limit. | 03 | **L2** security decision |
| G-08 | No CI provider or remote repository; NFR-07 requires levels solved in CI. | 07 (and 01 test entry point) | **L2** |
| G-09 | PRD open question: where play tests happen and who runs them. | 07 | **L2**, non-blocking until 07 |

## 00.11 Source Conflict to Resolve

The PRD (rev 20) still states that levels live as JSON files in the repository and lists the frontend framework and level storage as open questions. D-01 and D-02 supersede those points, but until the PRD is updated the written source of truth and the owner's decisions disagree. Recommended: update the PRD (close both open questions, reword the level-storage sentence and FR-06, add a `levels` table and a language column) before the Phase 02 scope review, then refresh the snapshot.

## 00.12 Next Governance Gate

This roadmap is a planning proposal. Recommended first delivery: **Phase 01 — Rules core**. Run `specification-readiness-authority` in **scope readiness** mode on that phase, then author its ADS/task contract under separate authorization. Only an approved, committed contract can proceed to implementation preflight; this overview does not authorize code changes.
