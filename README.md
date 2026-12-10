# Stepwise

Stepwise is a browser game where children aged 6–12 learn programming by arranging command blocks that guide a character across a grid to a goal. No sign-up and no personal data are needed to play.

The project also serves as a test bed for the CDAE workflow: the core logic has precise contracts, and the product side has the ambiguity that specification review has to resolve.

> **Status:** Planning. This repository holds only documentation so far. The PRD is approved (v0.1, 8 December 2026). The implementation plan is a **proposed** roadmap: it does not authorize any code changes. No phase has an approved task contract yet.

## Documentation

| Document | Purpose |
| --- | --- |
| [`docs/prd.md`](docs/prd.md) | Product requirements: the source of truth for product decisions |
| [`docs/implementation-plan/`](docs/implementation-plan/) | Proposed phased roadmap derived from the PRD |

## MVP at a glance

- **Two age pathways, one engine.** Explorer (ages 6–9) and Builder (ages 9–12) share one block language, one interpreter and one level format. They differ in presentation, level content and which blocks are unlocked. Each pathway has 15 levels, unlocked in order.
- **Blocks:** `move`, `turn_left`, `turn_right` and `repeat(n){…}` with n from 2 to 9. Nested repeat is allowed only where the level permits it.
- **The server decides every outcome.** The Go server runs each program and returns a step-by-step trace with exactly one outcome: `reached_goal`, `hit_wall`, `left_grid`, `ended_short` or `step_limit` (more than 200 steps). The React web app only edits programs and animates the trace.
- **Deterministic:** the same level version and program always produce a byte-identical trace.
- **Anonymous profiles:** a server-generated ID with a nickname and an avatar picked from fixed sets. A 6-character recovery code moves the profile to another device. Players can delete the profile and all their progress.
- **Languages:** Bahasa Indonesia (default) and English, from a single translation file.
- **Child safety:** no free-text input, no personal data, no chat or sharing, no third-party tracking and no external links (SP-01 to SP-07).

### Planned architecture

| Part | Choice |
| --- | --- |
| Backend | Go: level validation, interpreter, solvability check, HTTP API (`/api/v1`) |
| Frontend | React (decided 2026-12-08) |
| Storage | SQLite on a mounted volume. Levels are stored in the database, not as repository files (decided 2026-12-08) |
| Deployment | One Docker image serving the API and the built frontend. Structured JSON logs and `/healthz` |

## Roadmap

These phases are proposed. Each one still needs a scope-readiness review, a bounded task contract and approval before implementation starts.

| Phase | Plan file | Goal | Estimate |
| --- | --- | --- | --- |
| 01 | [Rules core](docs/implementation-plan/01-rules-core.md) | Level format, validation, interpreter and solvability check as a pure Go library | 4.5–8 days |
| 02 | [Persistence and level store](docs/implementation-plan/02-persistence-and-level-store.md) | SQLite schema for players, progress and levels; level import path | 2.5–4 days |
| 03 | [HTTP API](docs/implementation-plan/03-http-api.md) | v1 API with anonymous bearer auth, limits, logs and contract tests | 3–5 days |
| 04 | [Web app shell](docs/implementation-plan/04-web-app-shell.md) | Start screen, languages, profile, pathway choice, level map, settings | 3–5 days |
| 05 | [Play experience](docs/implementation-plan/05-play-experience.md) | Board, trace playback, block editor, failure feedback | 5–8 days |
| 06 | [Level content](docs/implementation-plan/06-level-content.md) | 30 levels and all hints in both languages, all proven solvable | 3–5 days |
| 07 | [Packaging and launch readiness](docs/implementation-plan/07-packaging-and-launch-readiness.md) | Docker image, CI checks, privacy review, play tests, MVP sign-off | 2.5–4.5 days |

Estimated MVP total: **23.5–39.5 engineer-days**. One engineer-day is about 6 focused hours.

Recommended order: 01 → 02 → 03 → 04 → 05 → 07. Phase 06 can run in parallel with 02–05 once 01 is done. Prove the smallest end-to-end slice first: one Explorer level, a new anonymous profile, a solved run, an animated trace and saved progress. See [00-implementation-overview.md](docs/implementation-plan/00-implementation-overview.md) for details.

**Next gate:** a scope-readiness review of Phase 01 (Rules core).

## Open decisions

The plan lists these gaps (full list in the [overview, section 00.10](docs/implementation-plan/00-implementation-overview.md#0010-decision-gaps)):

- **G-01:** how level definitions are authored and loaded into the database, and what the CI solvability check runs against. Must be settled before the Phase 02 spec.
- **G-02:** whether the recovery code can be shown again after creation, given that only its hash is stored. Must be settled before the Phase 02 spec.
- **G-03 / G-04:** how blocks are counted, the maximum nesting depth, and the solvability method. To be decided in the Phase 01 spec.
- **G-07:** a rate limit for `POST /api/v1/players/recover`.
- **G-08:** no CI provider or remote repository has been chosen yet.
- **G-09:** where the play tests with children happen, and who runs them.
