# Stepwise

Stepwise is a browser game where children aged 6–12 learn programming by arranging command blocks that guide a character across a grid to a goal. No sign-up and no personal data are needed to play.

The project also serves as a test bed for the CDAE workflow: the core logic has precise contracts, and the product side has the ambiguity that specification review has to resolve.

> **Status:** Planning. This repository holds only documentation so far. The PRD is approved (v0.2, 10 December 2026, with owner decisions D-01 to D-16). The implementation plan is a **proposed** roadmap: it does not authorize any code changes. Phase 01 (Rules core) has an approved ADR and task contract; no code exists yet.

## Documentation

| Document | Purpose |
| --- | --- |
| [`docs/prd.md`](docs/prd.md) | Product requirements: the source of truth for product decisions |
| [`docs/implementation-plan/`](docs/implementation-plan/) | Proposed phased roadmap derived from the PRD |
| [`docs/adr/`](docs/adr/) | Architecture decision records (ADR 0001: Go layout, toolchain and CI; approved) |
| [`docs/tasks/`](docs/tasks/) | Approved task contracts (Phase 01: Rules core) |

## MVP at a glance

- **Two age pathways, one engine.** Explorer (ages 6–9) and Builder (ages 9–12) share one block language, one interpreter and one level format. They differ in presentation, level content and which blocks are unlocked. Each pathway has 15 levels, unlocked in order.
- **Blocks:** `move`, `turn_left`, `turn_right` and `repeat(n){…}` with n from 2 to 9. Nested repeat is allowed only where the level permits it, at most two levels deep. Every block counts once toward program length and stars, and `repeat` counts as one.
- **The server decides every outcome.** The Go server runs each program and returns a step-by-step trace with exactly one outcome: `reached_goal`, `hit_wall`, `left_grid`, `ended_short` or `step_limit` (more than 200 steps). The React web app only edits programs and animates the trace.
- **Deterministic:** the same level version and program always produce a byte-identical trace.
- **Anonymous profiles:** a server-generated ID with a nickname and an avatar picked from fixed sets. Up to 4 profiles per browser, picked by avatar, for shared family or classroom devices. A single-use 6-character recovery code, newly generated each time it is shown, moves a profile to another device. Players can delete the profile and all their progress.
- **Languages:** Bahasa Indonesia (default) and English, from a single translation file. The language is saved per profile, with a device default.
- **Child safety:** no free-text input, no personal data, no chat or sharing, no third-party tracking and no external links (SP-01 to SP-07).

### Planned architecture

| Part | Choice |
| --- | --- |
| Backend | Go: level validation, interpreter, solvability check, HTTP API (`/api/v1`) |
| Frontend | React (decided 2026-12-08) |
| Storage | SQLite on a mounted volume. The server reads levels only from the database |
| Levels | Authored as versioned JSON in the repository, each with a reference solution; checked in CI and loaded by an import command (D-03, D-08) |
| CI | GitHub Actions, from the first delivery (D-13) |
| Deployment | One Docker image serving the API and the built frontend. Structured JSON logs and `/healthz` |

## Roadmap

These phases are proposed. Each one still needs a scope-readiness review, a bounded task contract and approval before implementation starts.

| Phase | Plan file | Goal | Estimate |
| --- | --- | --- | --- |
| 01 | [Rules core](docs/implementation-plan/01-rules-core.md) | Level format, validation, interpreter and solvability check as a pure Go library; minimal CI | 4–7 days |
| 02 | [Persistence and level store](docs/implementation-plan/02-persistence-and-level-store.md) | SQLite schema for players, progress and levels; level import and drift guard | 2.5–4 days |
| 03 | [HTTP API](docs/implementation-plan/03-http-api.md) | v1 API with anonymous bearer auth, limits, logs, contract and classroom load tests | 3.5–5.5 days |
| 04 | [Web app shell](docs/implementation-plan/04-web-app-shell.md) | Start screen, profile picker, languages, pathway choice, level map, settings | 3.5–6 days |
| 05 | [Play experience](docs/implementation-plan/05-play-experience.md) | Board, trace playback, block editor, failure feedback | 5–8 days |
| 06 | [Level content](docs/implementation-plan/06-level-content.md) | 30 levels and all hints in both languages, all proven solvable | 3–5 days |
| 07 | [Packaging and launch readiness](docs/implementation-plan/07-packaging-and-launch-readiness.md) | Docker image, full CI, privacy review, play tests, MVP sign-off | 2.5–4 days |

Estimated MVP total: **24–39.5 engineer-days**. One engineer-day is about 6 focused hours.

Recommended order: 01 → 02 → 03 → 04 → 05 → 07. Phase 06 can run in parallel with 02–05 once 01 is done. Prove the smallest end-to-end slice first: one Explorer level, a new anonymous profile, a solved run, an animated trace and saved progress. See [00-implementation-overview.md](docs/implementation-plan/00-implementation-overview.md) for details.

**Next gate:** a single implementation plan for Phase 01 (Rules core), then an implementation preflight. Implementation needs its own authorization.

## Development

Run these from the repository root with the Go version named in `go.mod`. The CI workflow runs the same checks.

| Purpose | Command | Passes when |
| --- | --- | --- |
| Build | `go build ./...` | exits 0 |
| Test | `go test ./...` | exits 0; the import check runs as part of this command |
| Vet | `go vet ./...` | exits 0 |
| Format check | `gofmt -l .` | prints nothing |
| Level check | `go run ./cmd/levelcheck internal/rules/testdata/levels/valid` | exits 0; warnings are allowed |
| Level tree check and import | `go run ./cmd/levelcheck -tree <levels-dir>`; `go run ./cmd/levelimport <levels-dir> <database-file>` | the check exits 0; the import exits 0 (1 on a check or import failure, 2 on a usage error) |

To run the API server, import the levels first, then run `go run ./cmd/stepwiseserver -db <database-file> -levels <levels-dir>`. It listens on `:8080` unless `-addr` says otherwise, `STEPWISE_DB`, `STEPWISE_LEVELS` and `STEPWISE_ADDR` can give the same three values, and it refuses to start when the database and the level directory differ. The performance and load tests are skipped unless `STEPWISE_PERF_TESTS=1` is set.

### Web app

The web app is in `web/`. Run these in that folder with the Node version named in `web/.node-version`. The browser tests need Google Chrome, Go and a build first; `npm run review` needs Go and a build.

| Purpose | Command |
| --- | --- |
| Install | `npm ci --ignore-scripts` |
| Development server (needs the API server on port 8080) | `npm run dev` |
| Lint and type check | `npm run lint`; `npm run typecheck` |
| Unit tests | `npm test` |
| Build | `npm run build` |
| Browser tests | `npm run test:browser` |
| Try the built app by hand, after a build | `npm run review` |

`npm run review` serves the built app with a temporary server and prepared players until Ctrl+C. After `--`, `--no-words` hides the words, `--port <number>` sets the port, and `--address <ip>` listens on a network address of the computer, for the time of a check only. The checks done by hand are [on real devices](web/tests/review/devices.md) and [without reading](web/tests/review/without-reading.md).

Once `web/node_modules` exists, `gofmt -l .` also walks into it. Then run the format check as `gofmt -l $(git ls-files -co --exclude-standard -- '*.go')`.

## Open decisions

Decisions D-01 to D-16 are recorded in the [PRD](docs/prd.md) under "Decisions". Two questions remain open (see the [overview, section 00.10](docs/implementation-plan/00-implementation-overview.md#0010-decision-gaps)):

- **G-05:** whether the 200-step limit is right for 8×8 grids with nested loops. Confirmed with the Phase 06 level designs; does not block anything.
- **G-10:** how a new level version reaches a running deployment without a new Docker image. To be decided in the Phase 02 spec.
