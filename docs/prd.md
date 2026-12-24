# Stepwise — MVP PRD

**Version:** 0.2 — Approved

**Date:** 10 December 2026

**Product owner:** Merizrizal

**Project name:** Stepwise

**Status:** Approved and accepted by the product owner as the current product-requirements baseline. Version 0.2 adds the owner decisions D-03 to D-13 from the 10 December 2026 review of this PRD and its implementation plan, D-14 and D-15 from the Phase 01 scope-readiness review, and D-16 from the Phase 01 draft-specification review, all on the same day, and D-17 to D-19 from the Phase 02 scope-readiness review of 12 December 2026, and D-20 to D-22 from the Phase 03 scope-readiness review of 20 December 2026, and D-23 and D-24 from the Phase 04 scope-readiness review of 24 December 2026 (see "Decisions"). Version 0.1 (8 December 2026) is the previous approved baseline. PD-001–006 are retained; the new and clarified behavioral constraints in this revision are approved product requirements. PRD approval is not approval of an architecture, implementation contract, implementation or deployment.

## Overview

Stepwise is a browser game where children learn programming by arranging command blocks that guide a character across a grid to a goal. The MVP ships one game with two age pathways, a Go backend that owns the rules, and no accounts that hold personal data.

The project also serves as a test bed for the CDAE workflow: its core logic has precise contracts, and its product side has the ambiguity that specification review has to resolve.

**Goals**

- A child aged 6–12 can start playing within one minute of opening the app, with no sign-up.
- Each pathway has 15 levels that introduce sequencing, then loops, at a pace suited to its age.
- Every level is proven solvable by an automated check before it ships.
- Running the same program on the same level always gives the same result.

**Non-goals**

- Teaching typed code (Python, JavaScript) in the MVP.
- Classes, teachers, parents or any social features.
- Monetisation.

## Users and pathways

Both pathways share one block language, one interpreter and one level format; they differ only in presentation, level content and which blocks are unlocked. This keeps the MVP to a single engine while still serving two age groups.

| Aspect | Explorer (ages 6–9) | Builder (ages 9–12) |
| --- | --- | --- |
| Block labels | Icons only, read-aloud audio optional later | Icon plus a short word ("move", "turn left") |
| Grid size | 5×5 to 6×6, square (D-16) | 6×6 to 8×8, square (D-16) |
| Blocks unlocked | Move, turn left, turn right; repeat from level 9 | All of Explorer, repeat from level 4, nested repeat from level 9 |
| Max program length | 12 blocks | 20 blocks |
| Code preview | None | Read-only text view of the program, e.g. `repeat 3 { move() }` |
| Feedback on failure | Animation plus a picture hint | Animation, the step where it failed, and a one-line hint |
| Reading load | No sentences required to play | Short sentences in hints |

**Who uses it**

- **The child** picks a pathway, solves levels and sees progress.
- **A parent or teacher** may set the child up and choose the pathway, but has no separate screen in the MVP.

A child can switch pathways at any time; progress is kept per pathway.

## Gameplay and functional requirements

The core loop is: pick a level, build a program from blocks, press Run, watch the character execute it step by step, then succeed or get a hint and try again.

**Player profile**

- **FR-01** The app creates an anonymous player profile when the child taps Play during the first visit (D-23): a server-generated ID, a nickname chosen from a fixed word list, and an avatar from a fixed set. A "new player" choice on the start screen creates further profiles on the same device.
- **FR-02** Up to 4 profile IDs are stored in the browser so progress survives a reload on the same device. When a browser holds more than one profile, the start screen lets the child pick theirs by avatar and nickname; no text entry is needed (D-09). Anyone using the device can open any profile stored on it. When 4 profiles are stored, "new player" and recovery-code entry are refused until a profile is deleted (D-24).
- **FR-03** A player can show a 6-character recovery code from settings and enter it on another device to continue the same profile. A code can be entered from the start screen as well as from settings (D-23). Each "show code" generates a new code and invalidates the previous one; only a hash of the current code is stored (D-05). A code works once: a successful recovery uses it up. Codes use the Crockford Base32 alphabet; entry ignores case and reads O as 0 and I or L as 1 (D-06).

**Levels**

- **FR-04** Levels are defined as versioned JSON: grid size, walls (each wall is a blocked cell, D-15), start position and direction, goal, allowed blocks, max program length, an optional star target (fewest blocks) and a reference solution. Level definitions are authored as JSON files in the repository under version control (D-03). The reference solution is never sent to the client.
- **FR-05** Each pathway has 15 levels, unlocked in order; the next level unlocks when the current one is solved.
- **FR-06** A level is proven solvable when its reference solution reaches the goal within the max program length and, if the level has a star target, within the star target (D-08). CI rejects any level definition that fails schema validation or this check. The import command that loads levels into the database runs the same checks and rejects the whole import on any failure. The server refuses to start if a level in the database differs from its definition in the repository (D-03).

**Programs and execution**

- **FR-07** The block set is `move`, `turn_left`, `turn_right` and `repeat(n){…}` with n from 2 to 9; nested repeat only where the level allows it, to a maximum depth of 2 (a repeat inside a repeat). Program length and star targets count every block once, and a `repeat` counts as one block in addition to the blocks inside it: `repeat 3 { move, turn_left }` is 3 blocks (D-07). The editor and the server use the same counting rule.
- **FR-08** The client sends the program to the server; the Go interpreter runs it and returns an execution trace: one entry per step with position, direction and event.
- **FR-09** Every run ends in exactly one outcome: `reached_goal`, `hit_wall`, `left_grid`, `ended_short` (program finished away from the goal) or `step_limit` (more than 200 steps). A run ends `reached_goal` as soon as a `move` lands on the goal; any remaining blocks do not run (D-14). A `move` into a wall cell ends the run with `hit_wall` (D-15).
- **FR-10** The client animates the trace; it never decides the outcome itself.
- **FR-11** A run that reaches the goal with no more blocks than the star target earns a star.

**Feedback and progress**

- **FR-12** Each failure outcome maps to a hint written for the pathway's age group.
- **FR-13** The server records each solved level, best block count and star per player per pathway. When a level gets a new version, a solve, unlock or star earned on an earlier version is never taken away; the best block count is compared only within one version, so a solve of the new version replaces the record if it uses fewer blocks or the record is from an older version. A significant redesign gets a new level ID rather than a new version (D-04).
- **FR-14** A level map shows solved, current and locked levels and stars earned.

**Language**

- **FR-15** All interface text comes from one translation file; Bahasa Indonesia and English both ship in the MVP. Bahasa Indonesia is the default, a language switch is on the start screen and in settings, and the choice is saved with the player profile. The browser also remembers the last language used as the device default for the start screen and profile picker; a new profile takes the current language, and opening a profile switches the app to that profile's language (D-11).

## System architecture

The Go server is the single source of truth: it loads levels, runs every program and records progress, while the web app only edits programs and animates the trace it receives. The web app is built with React.

&#91;embedded content: MVP architecture · web app, Go server, storage\]

Because the client never judges a run, the interpreter can be tested in isolation and a modified browser cannot fake progress.

**API contract (v1)**

The anonymous player ID is a random 128-bit value sent as a bearer token; it is the only credential. Logs never carry the ID itself (D-21).

| Method and path | Purpose | Returns |
| --- | --- | --- |
| `POST /api/v1/players` | Create an anonymous profile; the body carries the current language | Player ID, nickname, avatar, recovery code |
| `POST /api/v1/players/recover` | Restore a profile from a recovery code; uses up the code | Player ID; the same error for every failed attempt |
| `POST /api/v1/players/me/recovery-code` | Generate a new recovery code; the previous one stops working | Recovery code |
| `GET /api/v1/players/me` | Read the caller's profile | Profile: nickname key, avatar key, language |
| `PATCH /api/v1/players/me` | Change the profile's language; no other field can be changed | Updated profile |
| `DELETE /api/v1/players/me` | Delete the profile and all progress | 204 |
| `GET /api/v1/pathways/{pathway}/levels` | Level list for Explorer or Builder | Levels with locked, solved and star state |
| `GET /api/v1/levels/{id}` | One level definition | Level JSON with version, without the reference solution |
| `POST /api/v1/runs` | Run a program on a level | Trace, outcome, star; progress saved on success |

**Data model**

| Table | Columns | Notes |
| --- | --- | --- |
| `players` | id, nickname, avatar, recovery\_code\_hash, language, created\_at | No personal data; the hash is cleared when the code is used |
| `progress` | player\_id, pathway, level\_id, level\_version, best\_blocks, star, solved\_at | One row per solved level |
| `levels` | id, version, pathway, position, definition | One row per level version; only levels that pass validation and the solvability check are stored |

Individual runs are not stored; only the best result per level is kept. At runtime the server reads levels only from the database. Level definitions are authored and versioned as JSON files in the repository and loaded into the database by an import command (D-03).

## Child safety and privacy

The MVP collects no personal data from children, so it stays clear of the consent duties that child-data rules impose (Indonesia's PDP Law, and COPPA if the app is ever offered in the US). These rules are hard constraints for specification review, not preferences.

- **SP-01** No free-text input anywhere a child can type a name, message or other personal detail. Nicknames come from a fixed word list.
- **SP-02** No email, phone number, birth date, school, location or photo is requested or stored.
- **SP-03** No chat, comments, sharing or public leaderboard.
- **SP-04** No third-party analytics, advertising or tracking scripts. Operational logs hold a non-reversible tag derived from the anonymous player ID, not the ID itself (D-21), and never IP addresses beyond what the reverse proxy needs for rate limiting. The server itself keeps IP addresses in memory only, for rate limiting.
- **SP-05** No external links a child can follow out of the app.
- **SP-06** A player can delete their profile and all progress from the settings screen.
- **SP-07** Any later feature that adds accounts, adult users or user-generated content needs a new privacy review before specification.

## Non-functional requirements

| ID | Area | Requirement |
| --- | --- | --- |
| NFR-01 | Determinism | Same level version and program always produce a byte-identical trace |
| NFR-02 | Performance | `POST /runs` responds within 100 ms at p95 for programs within the step limit |
| NFR-03 | Devices | Playable on a 10-inch tablet and a laptop in current Chrome, Safari and Firefox; touch and mouse both work |
| NFR-04 | Accessibility | Tap targets at least 48 px; outcome never shown by colour alone |
| NFR-05 | Abuse limits | Request body capped at 16 KB. Limits are sized so a class of 30 on one shared IP is never blocked (D-10): profile creation about 60 per IP per hour, with bursts allowed; runs about 60 per minute per player ID, with a per-IP ceiling of about 1,500 per minute; recovery about 30 attempts per IP per 10 minutes, plus a server-wide cap on failed recovery attempts that raises an alert in the logs and, when it is reached, also blocks recovery for a cooldown (D-06, D-22) |
| NFR-06 | Deployment | One Docker image serving the API and the built frontend; SQLite file on a mounted volume |
| NFR-07 | Testing | Interpreter covered by table-driven tests for every outcome; every shipped level solved in CI. CI runs on GitHub Actions from the first delivery (D-13). A time-limited search for programs shorter than the star target only warns (D-08) |
| NFR-08 | Observability | Structured JSON logs and a `/healthz` endpoint |

## Out of scope and definition of done

**Out of scope for the MVP**

- Accounts with email or password, teacher and parent dashboards, classes
- Typed code (Python, JavaScript) and any sandbox for running it
- Level editor, user-made levels, sharing
- Badges, streaks, sound and music
- Offline play

**The MVP is done when**

- [ ] All 30 levels (15 per pathway) pass schema validation and the CI solvability check
- [ ] Interpreter tests cover every outcome in FR-09, including nested repeat and the step limit
- [ ] An API contract test suite passes against the running server for every endpoint
- [ ] A new player can go from opening the app to solving level 1 with no sign-up
- [ ] Progress survives a reload, and a recovery code restores it on a second device
- [ ] Deleting a profile removes all its rows
- [ ] Every screen, hint and level text exists in Bahasa Indonesia and English, with no missing translation keys
- [ ] A review against SP-01 to SP-06 finds no violations
- [ ] At least two children, one from each age group (ideally three per group), finish the first five levels of their pathway without adult help, under the play-test protocol in D-12

## Suggested delivery chunks and open questions

The chunks run from pure logic outward, so each one builds on behaviour already verified. This is input for the roadmap and planning Skills, not an approved plan.

1. **Level schema and loader (Go).** JSON schema, versioning, validation errors.
2. **Interpreter (Go).** Block AST, execution, trace, all five outcomes, step limit.
3. **Solvability checker (Go).** Search for a valid solution per level; runs in CI over all level files.
4. **Persistence.** SQLite schema and migrations for players and progress.
5. **HTTP API.** Endpoints, request limits, rate limiting, contract tests.
6. **Frontend shell.** Pathway choice, profile creation, level map, translation file.
7. **Board and animation.** Grid rendering and trace playback.
8. **Block editor.** Drag and drop, repeat nesting, length limits, Builder's code preview.
9. **Level content.** All 30 levels, hints per outcome and age, in both languages.
10. **Packaging.** Docker image, health check, logs.

**Decisions**

- **D-01** Frontend framework: React. Decided 2026-12-08.
- **D-02** Level storage: at runtime the server reads levels from the database. Decided 2026-12-08; authoring clarified by D-03.
- **D-03** Level authoring and loading: definitions are versioned JSON files in the repository; CI validates them and checks they are solvable; an import command loads them into the database and rejects the whole import on any failure; the server refuses to start if the database and the repository differ. Decided 2026-12-10.
- **D-04** Level versions and progress: a new version never takes away a solve, unlock or star; best block count is compared only within one version; a significant redesign gets a new level ID. Decided 2026-12-10.
- **D-05** Recovery code display: "show code" generates a new code and invalidates the old one; only the hash is stored. Decided 2026-12-10.
- **D-06** Recovery security: per-IP limit plus a server-wide cap on failed attempts with a log alert and a recovery block for a cooldown (D-22); single-use codes; Crockford Base32 with forgiving entry; the same response for every failure. Decided 2026-12-10.
- **D-07** Block counting: every block counts once and `repeat` counts as one block; nesting depth at most 2. Decided 2026-12-10.
- **D-08** Solvability proof: each level carries a reference solution that CI replays through the interpreter; the solution must reach the goal within the max length and meet the star target when there is one; a search for shorter programs only warns; the solution is never sent to the client. Decided 2026-12-10.
- **D-09** Shared devices: up to 4 profiles per browser, picked by avatar and nickname. Decided 2026-12-10.
- **D-10** Rate limits are sized for a classroom on one shared IP (NFR-05). Decided 2026-12-10.
- **D-11** Language: saved per profile, with the last language used as the device default. Decided 2026-12-10.
- **D-12** Play tests: run by the product owner with children of family or friends, at least one and ideally three per age group; a parent gives verbal consent and is present; notes only, with no video, audio, photos, names or schools; the adult may open the app and hand over the device, and any later help is logged as help; sessions are scheduled early in the packaging phase. Decided 2026-12-10.
- **D-13** CI: GitHub Actions on the project repository, starting with the first delivery. Decided 2026-12-10.
- **D-14** Goal check: a run ends `reached_goal` as soon as a `move` lands on the goal, and the blocks after it do not run; `ended_short` means the program finished without ever landing on the goal. Decided 2026-12-10.
- **D-15** Wall model: a wall is a blocked cell, not a line between cells; the start and goal cannot be wall cells, and a `move` into a wall cell ends the run with `hit_wall`. Decided 2026-12-10.
- **D-16** Grid shape: every level grid is square (width equals height), within its pathway's range: 5×5 or 6×6 for Explorer, 6×6, 7×7 or 8×8 for Builder. Decided 2026-12-10 for now; allowing non-square grids would need a new decision.
- **D-17** Level delivery to a running deployment: the level files sit on a directory mounted into the running deployment, so a level change needs no new Docker image. The operator puts the files of a reviewed commit in that directory, runs the import command against the live database, then restarts the server. At runtime, "the repository" in FR-06 and D-03 means that mounted directory. The import command repeats every CI check (FR-06) and rejects the whole import on any failure. The server still reads levels only from the database to serve them; it reads the directory at startup only to compare it with the database. On a fresh volume the import therefore comes before the first start. Decided 2026-12-12.
- **D-18** Level drift and retention: the repository and the mounted directory keep one file for every level version. The server refuses to start if a level in the database differs from the directory or is missing in it, and also if a level in the directory has not been imported (both directions of D-03). Level rows are never deleted, so a level ID that a redesign replaces (D-04) stays stored and its files stay in the directory. Decided 2026-12-12.
- **D-19** Profile list entries: a profile stores a stable key for its nickname and for its avatar. The words come from the translation files and the pictures from the bundled art; both lists stay fixed (SP-01). Decided 2026-12-12.
- **D-20** Profile read: the caller reads its own profile with `GET /api/v1/players/me` (nickname key, avatar key, language). The recovery response still returns only the player ID. Decided 2026-12-20.
- **D-21** Log tag: operational logs carry a derived, non-reversible tag of the player ID and never the ID itself. The tag is for the 128-bit player ID only. Decided 2026-12-20.
- **D-22** Recovery cap: when the server-wide cap on failed recovery attempts is reached, the server logs an alert and blocks recovery for a cooldown. The numbers are set in the Phase 03 task contract. Decided 2026-12-20.
- **D-23** First profile: the first visit shows the start screen; the first profile is created when the child taps Play, with no sign-up; the start screen also offers recovery-code entry. Decided 2026-12-24.
- **D-24** Full browser: when 4 profiles are stored, "new player" and recovery-code entry are refused before the server is called; a profile must be deleted first. Decided 2026-12-24.

**Accepted risks**

- The player ID does not change when a profile is recovered, so someone who once recovered a profile keeps access after a new code is generated. Deferred for the MVP; becomes required if many players are expected at launch.
- Anyone using a shared device can open any profile stored on it.
- At runtime the drift guard compares the database with the mounted level directory, not with the repository. That the directory holds the files of a reviewed commit is an operating step that the server cannot check (D-17).
- After the server-wide cap on failed recovery attempts is reached, recovery on a new device can be denied for the cooldown (D-22). Play on the first device continues.
- The log tag is pseudonymous, not anonymous: someone who holds a player ID can compute its tag (D-21).

**Open questions**

- [x] How are level definitions authored and loaded into the database, and what does the CI solvability check run against? Answered by D-03 and D-08.
- [ ] Is the step limit of 200 right for 8×8 grids with nested loops? To be confirmed with the real level designs.
- [x] How does a new level version reach a running deployment without a new Docker image? Answered by D-17 and D-18.
- [x] Where will the play tests with children happen, and who runs them? Answered by D-12.
