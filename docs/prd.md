# Stepwise — MVP PRD

**Version:** 0.1 — Approved

**Date:** 8 December 2026

**Product owner:** Merizrizal

**Project name:** Stepwise

**Status:** Approved and accepted by the product owner as the current product-requirements baseline. Version 0.1 (10 November 2026) remains the historical approved baseline. PD-001–006 are retained; the new and clarified behavioral constraints in this revision are approved product requirements. PRD approval is not approval of an architecture, implementation contract, implementation or deployment.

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
| Grid size | 5×5 to 6×6 | 6×6 to 8×8 |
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

- **FR-01** The app creates an anonymous player profile on first visit: a server-generated ID, a nickname chosen from a fixed word list, and an avatar from a fixed set.
- **FR-02** The profile ID is stored in the browser so progress survives a reload on the same device.
- **FR-03** A player can show a 6-character recovery code and enter it on another device to continue the same profile.

**Levels**

- **FR-04** Levels are defined as versioned JSON: grid size, walls, start position and direction, goal, allowed blocks, max program length and an optional star target (fewest blocks).
- **FR-05** Each pathway has 15 levels, unlocked in order; the next level unlocks when the current one is solved.
- **FR-06** The server rejects any level that fails schema validation or has no valid solution.

**Programs and execution**

- **FR-07** The block set is `move`, `turn_left`, `turn_right` and `repeat(n){…}` with n from 2 to 9; nested repeat only where the level allows it.
- **FR-08** The client sends the program to the server; the Go interpreter runs it and returns an execution trace: one entry per step with position, direction and event.
- **FR-09** Every run ends in exactly one outcome: `reached_goal`, `hit_wall`, `left_grid`, `ended_short` (program finished away from the goal) or `step_limit` (more than 200 steps).
- **FR-10** The client animates the trace; it never decides the outcome itself.
- **FR-11** A run that reaches the goal with no more blocks than the star target earns a star.

**Feedback and progress**

- **FR-12** Each failure outcome maps to a hint written for the pathway's age group.
- **FR-13** The server records each solved level, best block count and star per player per pathway.
- **FR-14** A level map shows solved, current and locked levels and stars earned.

**Language**

- **FR-15** All interface text comes from one translation file; Bahasa Indonesia and English both ship in the MVP. Bahasa Indonesia is the default, a language switch is on the start screen and in settings, and the choice is saved with the player profile.

## System architecture

The Go server is the single source of truth: it loads levels, runs every program and records progress, while the web app only edits programs and animates the trace it receives. The web app is built with React.

&#91;embedded content: MVP architecture · web app, Go server, storage\]

Because the client never judges a run, the interpreter can be tested in isolation and a modified browser cannot fake progress.

**API contract (v1)**

The anonymous player ID is a random 128-bit value sent as a bearer token; it is the only credential.

| Method and path | Purpose | Returns |
| --- | --- | --- |
| `POST /api/v1/players` | Create an anonymous profile | Player ID, nickname, avatar, recovery code |
| `POST /api/v1/players/recover` | Restore a profile from a recovery code | Player ID |
| `DELETE /api/v1/players/me` | Delete the profile and all progress | 204 |
| `GET /api/v1/pathways/{pathway}/levels` | Level list for Explorer or Builder | Levels with locked, solved and star state |
| `GET /api/v1/levels/{id}` | One level definition | Level JSON with version |
| `POST /api/v1/runs` | Run a program on a level | Trace, outcome, star; progress saved on success |

**Data model**

| Table | Columns | Notes |
| --- | --- | --- |
| `players` | id, nickname, avatar, recovery\_code\_hash, created\_at | No personal data |
| `progress` | player\_id, pathway, level\_id, level\_version, best\_blocks, star, solved\_at | One row per solved level |
| `levels` | id, version, pathway, position, definition | One row per level version; only levels that pass validation and the solvability check are stored |

Individual runs are not stored; only the best result per level is kept. Levels are stored in the database, not as files in the repository.

## Child safety and privacy

The MVP collects no personal data from children, so it stays clear of the consent duties that child-data rules impose (Indonesia's PDP Law, and COPPA if the app is ever offered in the US). These rules are hard constraints for specification review, not preferences.

- **SP-01** No free-text input anywhere a child can type a name, message or other personal detail. Nicknames come from a fixed word list.
- **SP-02** No email, phone number, birth date, school, location or photo is requested or stored.
- **SP-03** No chat, comments, sharing or public leaderboard.
- **SP-04** No third-party analytics, advertising or tracking scripts. Operational logs hold the anonymous player ID, never IP addresses beyond what the reverse proxy needs for rate limiting.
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
| NFR-05 | Abuse limits | Request body capped at 16 KB; per-IP rate limit on profile creation and runs |
| NFR-06 | Deployment | One Docker image serving the API and the built frontend; SQLite file on a mounted volume |
| NFR-07 | Testing | Interpreter covered by table-driven tests for every outcome; every shipped level solved in CI |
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
- [ ] At least two children, one from each age group, finish the first five levels of their pathway without adult help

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

- Frontend framework: React. Decided 2026-12-08.
- Level storage: levels are stored in the database, not as JSON files in the repository. Decided 2026-12-08.

**Open questions**

- [ ] How are level definitions authored and loaded into the database, and what does the CI solvability check run against?
- [ ] Is the step limit of 200 right for 8×8 grids with nested loops?
- [ ] Where will the play tests with children happen, and who runs them?
