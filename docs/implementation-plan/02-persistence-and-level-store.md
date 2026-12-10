# 02. Persistence and Level Store

**Phase boundary:** PROPOSED.
**Authority:** This file is a roadmap phase, not an approved implementation task contract.
**Source requirements:** PRD v0.2 (`docs/prd.md`) — Data model, FR-01 (storage), FR-03 (code hash), FR-06 (enforced on import), FR-13, FR-15 (saved language), SP-02, SP-06; owner decisions D-02 and D-03 (levels authored in the repository, read from the database), D-04 (level versions and progress), D-05/D-06 (recovery code), D-11 (language); PRD suggested chunk 4.
**Decision gaps:** G-10 how a new level version reaches a running deployment without a new Docker image; decide in this phase's spec.

## 02.1 Goal

Durable storage for players, progress and levels in SQLite, with level data that can only enter the store after passing the Phase 01 checks.

Target outcome:

```text
level JSON in repo -> import command: validate + solvability -> stored versioned in DB
server start -> DB levels match repo definitions, or refuse to start
player created -> progress saved (best result) -> profile deleted -> no rows left
```

## 02.2 Estimate

```text
2.5–4 engineer-days
15–24 focused hours
```

## 02.3 Scope

Included:

* SQLite access from Go (proposed: a pure-Go driver so the Docker image needs no C toolchain) and a migration mechanism.
* Tables: `players`, `progress` and `levels`, as in the PRD v0.2 data model.
* Level import command reading the repository's level JSON, rejecting the whole import if any level fails Phase 01 validation or solvability (D-03).
* Drift guard: the server refuses to start if a level in the DB differs from its definition in the repository (D-03).
* Repository functions used by Phase 03.

Excluded:

* HTTP handlers (Phase 03), level content (Phase 06), backups and hosting (outside MVP unless the spec adds them).

## 02.4 Assumptions

- [ ] A level version is immutable once stored; a change creates a new version, and `progress.level_version` points to the version solved.
- [ ] Only the best result per player and level is stored; individual runs are not (PRD).
- [ ] A new level version never takes away a solve, unlock or star; best block count is compared only within one version (D-04).
- [ ] The `language` column on `players` holds the profile's language (D-11).
- [ ] Only the hash of the current recovery code is stored; it is replaced when a new code is generated and cleared when a code is used (D-05, D-06).

## 02.5 Ordered Tasks

### Step 1 - Schema and migrations

Estimate:

```text
1–1.5 engineer-days
6–9 hours
```

Tasks:

- [ ] Add migrations for `players` (id, nickname, avatar, recovery_code_hash, language, created_at), `progress` (player_id, pathway, level_id, level_version, best_blocks, star, solved_at) and `levels` (id, version, pathway, order, definition, created_at).
- [ ] Add foreign keys with cascade delete from players to progress, and a unique key on (player, pathway, level).
- [ ] Apply migrations automatically at startup and refuse to start on a failed migration.

Done when:

- [ ] Migrating an empty DB twice is a no-op the second time; tests run on a temporary DB file.

### Step 2 - Level store and import

Estimate:

```text
0.5–1.5 engineer-days
3–9 hours
```

Tasks:

- [ ] Implement the import command that reads the repository's level JSON (D-03).
- [ ] Run Phase 01 validation and solvability before writing; reject the whole import on any failure.
- [ ] At server start, compare DB levels with the repository definitions and refuse to start on any difference.
- [ ] Decide in the spec how the import runs against a live deployment's mounted DB (G-10).
- [ ] Read levels by pathway in order, and one level by id with its version.

Done when:

- [ ] Importing a bad or unsolvable level changes nothing in the DB and reports why.
- [ ] A DB level edited outside the import makes the server refuse to start.

### Step 3 - Player and progress store

Estimate:

```text
1 engineer-day
6 hours
```

Tasks:

- [ ] Create a player with a random 128-bit ID, nickname from the fixed word list, avatar from the fixed set, a Crockford Base32 recovery code stored as a hash, and the language given by the client (Bahasa Indonesia if none).
- [ ] Find a player by ID and by recovery code; using a code clears its hash (D-06).
- [ ] Replace the recovery-code hash when a new code is generated (D-05); update the language (D-11).
- [ ] Save a solved level, keeping any solve and star already earned; replace the best block count if the new one is lower or the stored one is from an older level version (D-04).
- [ ] Delete a player and all progress in one transaction.

Done when:

- [ ] Tests show best-result updates never get worse within a version, a new version never removes a solve or star, a used or replaced code no longer finds the player, and delete leaves zero rows for that player in every table.

## 02.6 Phase Definition of Done

This phase is done when:

- [ ] G-10 is decided in the approved spec for this phase.
- [ ] No column can hold personal data (SP-02); nicknames and avatars come only from fixed lists.
- [ ] Only levels that pass validation and solvability can exist in the DB (FR-06).
- [ ] Deleting a profile removes all its rows (PRD DoD item 6).

## 02.7 Risks

| Risk | Mitigation |
| ---- | ---------- |
| Levels in the DB drift from what was reviewed and solvability-checked | Import only through the checked command; drift guard refuses to start (D-03) |
| Startup-only import forces a redeploy for every level change | Decide G-10 in the spec |
| SQLite locking under concurrent writes | WAL mode and short transactions; load is small for the MVP |

## 02.8 Proposed Requirement Coverage and Handoff

| Requirement / AC source | Proposed phase responsibility | Existing accepted behavior / justified deferral | Risk or unapproved decision |
| --- | --- | --- | --- |
| Data model | Three tables and migrations | — | — |
| FR-01 | Player creation in store | Endpoint in 03 | — |
| FR-03 | Recovery code hash: create, replace, use up | UI in 04 | D-05, D-06 |
| FR-06 | Import command and drift guard | Logic from 01 | D-03; G-10 |
| FR-13 | Best-result upsert with version rules | — | D-04 |
| FR-15 | Language stored on player | — | D-11 |
| SP-06 | Cascade delete | Endpoint 03, UI 04 | — |

A scope-ready verdict and a separately approved task contract are still required before implementation.
