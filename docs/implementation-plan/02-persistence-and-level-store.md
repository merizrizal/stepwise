# 02. Persistence and Level Store

**Phase boundary:** PROPOSED.
**Authority:** This file is a roadmap phase, not an approved implementation task contract.
**Source requirements:** PRD rev 20 — Data model, FR-01 (storage), FR-03 (code hash), FR-06 (enforced on import), FR-13, FR-15 (saved language), SP-02, SP-06; owner decision D-02 (levels in the database); PRD suggested chunk 4.
**Decision gaps:** **G-01** how levels enter the DB and what CI checks; **G-02** recovery code retrievability; G-06 language column. G-01 and G-02 must be settled before this phase's spec.

## 02.1 Goal

Durable storage for players, progress and levels in SQLite, with level data that can only enter the store after passing the Phase 01 checks.

Target outcome:

```text
level definitions -> validate + solvability -> stored versioned in DB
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
* Tables: `players`, `progress`, and a new `levels` table (D-02).
* Level import path per G-01, rejecting any level that fails Phase 01 validation or solvability.
* Repository functions used by Phase 03.

Excluded:

* HTTP handlers (Phase 03), level content (Phase 06), backups and hosting (outside MVP unless the spec adds them).

## 02.4 Assumptions

- [ ] A level version is immutable once stored; a change creates a new version, and `progress.level_version` points to the version solved.
- [ ] Only the best result per player and level is stored; individual runs are not (PRD).
- [ ] A `language` column on `players` is acceptable as the fix for G-06.

## 02.5 Ordered Tasks

### Step 1 - Schema and migrations

Estimate:

```text
1–1.5 engineer-days
6–9 hours
```

Tasks:

- [ ] Add migrations for `players` (id, nickname, avatar, recovery code per G-02, language, created_at), `progress` (player_id, pathway, level_id, level_version, best_blocks, star, solved_at) and `levels` (id, version, pathway, order, definition, created_at).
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

- [ ] Implement the G-01 import path (for example, a seed migration or import command reading level JSON).
- [ ] Run Phase 01 validation and solvability before writing; reject the whole import on any failure.
- [ ] Read levels by pathway in order, and one level by id with its version.

Done when:

- [ ] Importing a bad or unsolvable level changes nothing in the DB and reports why.

### Step 3 - Player and progress store

Estimate:

```text
1 engineer-day
6 hours
```

Tasks:

- [ ] Create a player with a random 128-bit ID, nickname from the fixed word list, avatar from the fixed set, recovery code per G-02, default language Bahasa Indonesia.
- [ ] Find a player by ID and by recovery code.
- [ ] Save a solved level, keeping the best (fewest) block count and any star already earned.
- [ ] Delete a player and all progress in one transaction.

Done when:

- [ ] Tests show best-result updates never get worse, and delete leaves zero rows for that player in every table.

## 02.6 Phase Definition of Done

This phase is done when:

- [ ] G-01 and G-02 are decided and reflected in the PRD.
- [ ] No column can hold personal data (SP-02); nicknames and avatars come only from fixed lists.
- [ ] Only levels that pass validation and solvability can exist in the DB (FR-06).
- [ ] Deleting a profile removes all its rows (PRD DoD item 6).

## 02.7 Risks

| Risk | Mitigation |
| ---- | ---------- |
| Levels in the DB drift from what was reviewed and solvability-checked | Import only through the checked path; keep the source definitions under version control (G-01) |
| Recovery-code design weakens security or contradicts FR-03 | Decide G-02 before spec; store only a hash if the code is not shown again |
| SQLite locking under concurrent writes | WAL mode and short transactions; load is small for the MVP |

## 02.8 Proposed Requirement Coverage and Handoff

| Requirement / AC source | Proposed phase responsibility | Existing accepted behavior / justified deferral | Risk or unapproved decision |
| --- | --- | --- | --- |
| Data model + D-02 | Three tables and migrations | — | `levels` table not in PRD yet |
| FR-01 | Player creation in store | Endpoint in 03 | — |
| FR-03 | Recovery code storage/lookup | UI in 04 | G-02 |
| FR-06 | Enforced on import | Logic from 01 | G-01 |
| FR-13 | Best-result upsert | — | — |
| FR-15 | Language stored on player | — | G-06 |
| SP-06 | Cascade delete | Endpoint 03, UI 04 | — |

A scope-ready verdict and a separately approved task contract are still required before implementation.
