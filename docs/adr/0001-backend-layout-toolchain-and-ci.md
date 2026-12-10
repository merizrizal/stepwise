# ADR 0001 — Backend Repository Layout, Go Toolchain and CI Baseline

**Status:** Approved by the product owner on 2026-12-10, after the independent draft-specification review (round 2: `DRAFT_SPEC_READY`) and the owner's own check. Every item marked `PROPOSED` below, including the module path `github.com/merizrizal/stepwise` and the root-module layout, is approved with it. It constrains implementation once committed.
**Date drafted:** 2026-12-10
**Revision:** rev 2 (2026-12-10): DSR-01..04 fixes from independent review round 1 (here: §3.2 lint-tooling citation and §3.4 `AGENTS.md` quote, DSR-01; §3.5 golden-file location, DSR-02).
**Scope:** Engineering decisions that Phase 01 (Rules core) must fix and that later phases inherit: where the Go module lives, the Go toolchain and commands, the rules-core dependency policy, the GitHub Actions baseline, and test conventions. Nothing else.
**Sources (basis: commit `091917ff5b256d5685ae30df3d202962188a1b12`, PRD v0.2):**
- `docs/prd.md` (SHA-256 in §10) — "System architecture", FR-04, FR-06, FR-08–FR-10, NFR-01, NFR-06, NFR-07, SP-01–SP-05, Decisions D-01, D-03, D-08, D-13, D-14, D-15.
- `docs/implementation-plan/00-implementation-overview.md` §00.4–§00.5, §00.10, and `01-rules-core.md` §01.3, §01.5 Step 1 and Step 4, §01.6 (both are **PROPOSED** roadmap documents, not approved architecture).
- Plans `02`–`07` for the parts that use Phase 01 output (§9).
- 002 scope-readiness handoff §6.1 (F-08, F-09, F-10) and §6.3.
**Related task:** `docs/tasks/01-rules-core.md` (task contract, written in the same authoring unit and approved together with this ADR).

Labels used: `DOCUMENTED` (read from a source file at the basis commit), `OBSERVED` (seen in the repository or local shell on 2026-12-10), `INFERRED`, `PROPOSED` (this ADR's recommendation, awaiting owner approval), `UNVERIFIED`.

---

## 1. Context

- **New project.** At the basis commit the repository tracks only `.gitignore`, `LICENSE`, `README.md`, `docs/prd.md` and `docs/implementation-plan/00…07`. There is no `go.mod`, no `package.json` and no `.github/`. `OBSERVED` (`git ls-files`).
- **Approved architecture direction (product level only).** The Go server owns every rule. The React web app only edits programs and animates traces (`prd.md` "System architecture", FR-10, D-01). Everything ships as one Docker image serving the API and the built frontend, with SQLite on a mounted volume (NFR-06). `DOCUMENTED`.
- **No approved ADR exists.** This is the first one. There is no ADR numbering or path convention, so the path `docs/adr/0001-…` and the 4-digit numbering are `PROPOSED`.
- **Why a decision is needed now.** Plan 01 Step 1 creates the Go module, the commands and the first GitHub Actions workflow (`01-rules-core.md` lines 65–67). Phases 02, 03 and 07 build on the same module and workflow. Choices that are cheap now (module path, root directory, Go version, CI permissions) are expensive to change later.
- **Toolchain observed locally:** `go version go1.27.4 linux/amd64`, `git version 2.56.1` (2026-12-10). `OBSERVED`. Plan 00 line 10 still records "Go 1.24.7 … git 2.43". That line is **stale**. This ADR does not edit it; it is reported for the owner (§8).
- **Remote:** `origin` = `git@github.com:merizrizal/stepwise.git`. `OBSERVED` (`git remote -v`).

## 2. Approved product decisions this ADR must respect

| Decision | Exact rule (including negative rules) | Source | Where honoured here |
| --- | --- | --- | --- |
| D-01 | Frontend framework is React | `prd.md` line 184 | §3.1 keeps room for the React app; it does not pick its tooling |
| D-03 | Level definitions are versioned JSON files **in the repository**; CI validates them and checks they are solvable; an import command loads them; the server refuses to start on drift | `prd.md` line 186, FR-06 | §3.1 (checker command), §3.4 (CI job). Import and drift guard are Phase 02 |
| D-08 | Each level carries a reference solution that **CI replays**; a search for shorter programs **only warns**; the solution is **never sent to the client** | `prd.md` line 191 | §3.4 (checker job fails only on validation/replay failures), §3.5 (fixture layout) |
| D-13 | CI is **GitHub Actions** on the project repository, **starting with the first delivery** | `prd.md` line 196 | §3.4 |
| NFR-01 | Same level version and program ⇒ **byte-identical** trace | `prd.md` line 136 | §3.3 (no clock/randomness), §3.5 (committed golden files) |
| NFR-06 | **One Docker image** serving the API and the built frontend; SQLite on a mounted volume | `prd.md` line 141 | §3.1 keeps one repository layout compatible with one image; the image itself is Phase 07 |
| NFR-07 | Interpreter covered by table-driven tests for every outcome; every shipped level solved in CI; GitHub Actions from the first delivery; the time-limited search only warns | `prd.md` line 142 | §3.4, §3.5 |

D-07, D-14 and D-15 are product rules for the interpreter. They are recorded in the task contract (`docs/tasks/01-rules-core.md` §3), not here, because this ADR decides no game rule.

No product rationale was recorded for D-13 beyond the decision itself. This ADR does not attribute one.

## 3. Decision (PROPOSED)

### 3.1 Repository layout

**Proposal:** one Go module at the **repository root**.

```text
go.mod                         module github.com/merizrizal/stepwise
internal/rules/                the rules core: level, program, interpreter, trace, star, solvability
internal/rules/testdata/       fixtures and golden files (ignored by the go tool as a package dir)
cmd/levelcheck/                the level-checker command: the only Phase 01 code that reads files
.github/workflows/ci.yml       the single CI workflow
docs/                          unchanged
```

- `internal/rules` may be split into sub-packages under `internal/rules/` (for example `internal/rules/level`) at the implementer's discretion (Level 1). Every package under `internal/rules/...` is bound by the same I/O ban (§3.3).
- **I/O boundary.** The rules packages take bytes or already-decoded values and return values and errors. They never open files, read the environment, read the clock, use randomness or touch the network. `cmd/levelcheck` reads files, prints results and sets the exit code (`01-rules-core.md` §01.6 line 140; 002 handoff §3.2 item 6). `INFERRED` from those sources, `PROPOSED` as the mechanism.
- **Later phases (named, not specified).** Phase 02 adds storage and the import command, Phase 03 the HTTP server, Phase 04 the React app, Phase 07 the Dockerfile. The internal layout of those is **not decided here**. The only constraint this ADR places on them: they live in the same repository and the same Go module, so one Docker build can produce one image (NFR-06). The React app is expected to sit in its own top-level directory chosen by the Phase 04 specification.
- **Module path:** `github.com/merizrizal/stepwise`. `INFERRED` from the remote URL. `PROPOSED`: the owner confirms it by approving this ADR.

**Why the root rather than a `backend/` subdirectory (Level 1 reasoning):** the Go commands, the CI steps and the module path stay simplest (`go test ./...` from the root, no `working-directory`), and Go's `internal/` keeps the rules packages private to this module. The cost is that a future frontend directory sits inside the Go module tree. See §5 for the consequence and §4 for the rejected alternative.

### 3.2 Go toolchain and commands

- **`go.mod` directive:** `go 1.27`. Evidence: local go1.27.4 (`OBSERVED`). Whether `actions/setup-go` can install Go 1.27.x on GitHub-hosted runners is **`UNVERIFIED`** (no network check was made while drafting). If it cannot, the implementer lowers the directive to the newest version the runner supports, and records the evidence. That is Level 1, provided nothing in the code needs a newer version.
- **No `toolchain` directive** and **no `require` directives** in Phase 01 (§3.3).
- **Documented commands** (plan 01 Step 1: "one documented command each for build, test, vet/lint and format check"). They are run from the repository root and **specified here for the future implementer, not run during drafting**:

  | Purpose | Command | Pass condition |
  | --- | --- | --- |
  | Build | `go build ./...` | exit 0 |
  | Test | `go test ./...` | exit 0 |
  | Vet (lint) | `go vet ./...` | exit 0 |
  | Format check | `gofmt -l .` | prints nothing (CI step: `test -z "$(gofmt -l .)"`) |
  | Format fix (local only) | `gofmt -w .` | — |
  | Level check (from plan 01 Step 4 on) | `go run ./cmd/levelcheck internal/rules/testdata/levels/valid` | exit 0; warnings allowed |
  | Rules import check | see §3.3 | no forbidden import listed |

- **Lint tooling (G2-L = `toolchain-only`, the default; the owner gave no G2-L answer).** Only `go vet` and `gofmt`, which ship with Go. `golangci-lint`, `staticcheck` and any other linter are **unapproved alternatives** (§4). Adopting one is a Level 2 request. The user's `AGENTS.md` says "Do not scaffold speculative modules, schemas, APIs, or infrastructure." and requires stopping to report when "an approved architectural constraint would need to change" (this toolchain-only rule, once approved) or when "correct completion requires expanding the approved task scope". The `specification-readiness-authority` skill's LEVEL_2 list also names "unapproved infrastructure/dependency".
- **Where the commands are documented:** in this ADR and in the task contract §9. The implementer may also add a short "Development" section to `README.md` listing them (Level 1). It must not change any other README text.

### 3.3 Dependency policy for the rules core

- **Standard library only for the whole module in Phase 01.** `go.mod` has no `require` lines; `go.sum` does not exist. Test code uses the standard `testing` package only (no assertion libraries).
- **Any third-party Go module, in any phase, is a Level 2 request.** It needs an owner decision with the package, version, licence, and the reason the standard library is not enough. Phase 02's SQLite driver (plan 02 line 31, "proposed: a pure-Go driver") will be such a request. This ADR does not pre-approve it.
- **Forbidden direct imports in any package under `internal/rules/...` (non-test files):** `os` and `os/*`, `io/fs`, `io/ioutil`, `path/filepath`, `syscall`, `net` and `net/*`, `database/*`, `time`, `math/rand`, `math/rand/v2`, `crypto/rand`, `log` and `log/*`, `unsafe`, `runtime/cgo`, `plugin`. Test files (`*_test.go`) may use `os` to read `testdata/` and golden files.
- **Why the check is split (evidence).** `go list -deps encoding/json fmt sort errors strconv strings slices` lists `os`, `time`, `io/fs` and `syscall` transitively, and no `net` or `database` package (`OBSERVED`, go1.27.4, 2026-12-10). A transitive ban on `os` or `time` would therefore fail for any package that uses `fmt` or `encoding/json`. So:
  1. **Direct-import check** (clock, filesystem, randomness, logging): `go list -f '{{.ImportPath}}: {{join .Imports " "}}' ./internal/rules/...` must contain none of the packages above.
  2. **Transitive check** (network, database, third-party): `go list -deps -f '{{if not .Standard}}{{.ImportPath}}{{end}}' ./internal/rules/...` lists only packages of this module, and `go list -deps ./internal/rules/...` lists no `net`, `net/*` or `database/*` package.
  - The implementer encodes both checks as a Go test (for example in `internal/rules` or a dedicated test package) or as a CI shell step. Level 1, but the check **must run in CI**.

### 3.4 CI baseline (D-13)

One workflow file, `.github/workflows/ci.yml` (`PROPOSED` name):

- **Triggers:** `push` (all branches) and `pull_request`. Plan 01 asks for "every push" (`01-rules-core.md` lines 36 and 67). `pull_request` is a Level 1 addition so that a pull request from a fork is also checked. No `pull_request_target`, no `workflow_run`, no schedule.
- **Permissions:** top-level `permissions: contents: read`, and no job raises it. No secrets, no tokens beyond the default read-only one, no deployment, no caching service that needs write access. Anything that needs credentials, secrets or write permissions is Level 2.
- **Actions:** only `actions/checkout` and `actions/setup-go`, GitHub's own actions, used because D-13 chose GitHub Actions. Each is **pinned to a full commit SHA** with the release tag as a trailing comment (for example `uses: actions/checkout@<40-hex-sha> # vX.Y.Z`). The SHAs are resolved and recorded by the implementer at implementation time. They are **not** known to this ADR (`UNVERIFIED`). Any other action (marketplace or third-party) is Level 2.
- **Runner:** `ubuntu-24.04` (pinned label rather than `ubuntu-latest`, so the image changes only when the label is changed on purpose). Availability on the date of implementation is `UNVERIFIED`. Choosing another pinned Ubuntu label is Level 1.
- **Go setup:** `actions/setup-go` with `go-version-file: go.mod` and `cache: false`. The module has no dependencies, so there is nothing to cache. A missing `go.sum` with caching enabled is expected to produce a cache warning (`INFERRED`, not verified).
- **Job timeout:** `timeout-minutes: 10` (Level 1 value).
- **Jobs grow with the phases:**

  | Added in | Job / steps | Notes |
  | --- | --- | --- |
  | Phase 01 Step 1 | `go`: checkout → setup-go → `go build ./...` → format check → `go vet ./...` → `go test ./...` → rules import check (§3.3) | The import check can also live in `go test ./...`; then no separate step is needed |
  | Phase 01 Step 4 | Level-checker step (or a separate `levels` job): `go run ./cmd/levelcheck internal/rules/testdata/levels/valid` | Runs over **valid fixtures only**; failing fixtures are exercised from Go tests (§3.5; 002 handoff F-10) |
  | Phase 04 (later) | Frontend lint, type-check, tests, build, translation-key check | **Named only**; specified by the Phase 04 contract (`04-web-app-shell.md` lines 37, 66, 84) |
  | Phase 06 (later) | The level-checker step pointed at the shipped level directory | The directory is chosen by the Phase 02/06 specifications (D-03) |
  | Phase 07 (later) | Docker image build; a check that every job gates merges | **Named only** (`07-packaging-and-launch-readiness.md` lines 32, 77–78) |

- **Plan 01's "workflow passes on GitHub"** (`01-rules-core.md` line 71) needs a push. Only the owner can authorize a push (`AGENTS.md`: "Do not push, merge, deploy, or modify credentials unless explicitly instructed."). The implementer proves the same commands pass locally. The green GitHub run is an owner-triggered acceptance step (task contract §11).

### 3.5 Testing conventions

- **Framework:** the standard `testing` package. Table-driven tests with named sub-tests (`t.Run`). No third-party test libraries (§3.3).
- **Golden files** (NFR-01, 002 handoff F-09):
  - Location: `internal/rules/testdata/golden/`, or `testdata/golden/` of the `internal/rules/...` sub-package that owns the test (for example `internal/rules/level/testdata/golden/`). Golden files are not placed under `testdata/levels/`.
  - Name: `<case-name>.golden.json`. **Never `*.out`**: `.gitignore` line 15 ignores `*.out` (`OBSERVED`), so such files would silently not be committed.
  - Content: the canonical encoding of the run result defined in the task contract §3.6, followed by exactly one `\n`.
  - Comparison: byte for byte against the committed file. A `-update` test flag that rewrites golden files is allowed (Level 1). CI must never pass it, and a golden change must show up in the diff for review.
  - Optional (Level 1): a `.gitattributes` entry marking `*.golden.json` as `-text`, so a Windows checkout with `core.autocrlf` cannot change the bytes. CI runs on Linux, so this is not required for CI.
- **Level fixtures** (002 handoff F-10):

  ```text
  internal/rules/testdata/levels/valid/     levels that must pass validation and solvability (warnings allowed);
                                            the CI level-checker step runs over this directory
  internal/rules/testdata/levels/invalid/   levels that must fail (schema, validation, replay or star target);
                                            exercised only from Go tests, each with its expected failure
  ```

  - The "star target can be beaten" fixture (plan 01 Step 4, result **warn**) belongs in `valid/`, because a warning never fails the check (D-08).
  - Fixture JSON contains no personal data and no free text (SP-01–SP-05). The level schema has no free-text field (task contract §3.1).
- **The checker command is tested from Go.** `cmd/levelcheck` exposes a function that takes arguments and output writers and returns an exit code (Level 1 shape), so tests can run it on `valid/` and `invalid/` without spawning a process.

## 4. Alternatives considered

| Alternative | Status | Reason not proposed |
| --- | --- | --- |
| Go module in a `backend/` subdirectory (module path `…/stepwise/backend`) | Rejected (Level 1) | Isolates Go from the future frontend directory, but every command and CI step needs a `working-directory`, and the module path is longer. Acceptable if the owner prefers it; nothing in the PRD forbids it |
| Separate Go modules per component (`go.work`) | Rejected (Level 1) | More moving parts for one small service. `.gitignore` already ignores `go.work` (`OBSERVED`, line 26) |
| `golangci-lint` / `staticcheck` | **Unapproved alternative** (Level 2) | A new development tool. Not adopted under G2-L = `toolchain-only`. The owner may approve one later, with a pinned version |
| Third-party assertion library (for example testify) | **Unapproved alternative** (Level 2) | A new dependency. The standard `testing` package is enough |
| JSON Schema validator library | **Unapproved alternative** (Level 2) | A new dependency. Validation is written in Go with field paths (task contract §3.1) |
| `Makefile` or task runner | Not proposed (Level 1) | Plain `go` commands are enough. `make` may be added later without changing this decision |
| Actions pinned to major tags (`@v4`) | Rejected (Level 1) | Tags can move. Full-SHA pinning matches "pinned action versions" in the 002 instruction §3.1 |
| `ubuntu-latest` | Rejected (Level 1) | The image changes without a commit. A pinned label is reproducible |
| Rules package reads level files itself | Rejected | Violates plan 01 §01.6 ("no imports of network, database or clock packages") in spirit, and makes the rules untestable without the filesystem. File reading belongs to `cmd/levelcheck` |
| Wall-clock timer inside the advisory search | Rejected | Needs `time` in the rules package (forbidden, §3.3) and makes warnings machine-dependent. The search uses a deterministic budget (task contract §3.7) |

## 5. Consequences, risks and compatibility

- **Positive:** the rules core can be tested with no I/O. CI needs no credentials. The module has no dependency supply chain. Golden files make NFR-01 a committed fact rather than an in-process repeat.
- **Frontend inside the Go module tree.** `go build ./...` matches every directory under the root that contains `.go` files, except `testdata`, `vendor` and names starting with `.` or `_`. A frontend dependency directory (for example `node_modules`) that happened to contain `.go` files would be picked up. `INFERRED` from Go's package-pattern rules. The Phase 04 specification must keep Go sources out of the frontend tree, for example with a nested empty `go.mod` or a leading-underscore directory. It is recorded here so it is not discovered late.
- **Go version risk.** If GitHub's setup tooling lacks Go 1.27.x, the `go` directive must drop. The code must then not use features newer than the chosen version (`UNVERIFIED`, §3.2).
- **SHA pinning maintenance.** Pinned actions do not update themselves. The owner updates SHAs on purpose. No automated updater is proposed (it would need write permissions: Level 2).
- **Later phases inherit:** the module path, the root layout, the stdlib-only default (every new module is a Level 2 request), `permissions: contents: read`, and the golden and fixture conventions.
- **Compatibility:** there is no existing code, schema or data, so there is nothing to migrate. `not yet applicable`.

## 6. What this ADR deliberately does not decide

- SQLite driver, schema, migrations, the level import command, and **G-10** (how a new level version reaches a running deployment) — Phase 02.
- Where the **shipped** level JSON files live in the repository, and how pathway order (`levels.position`) is authored — Phase 02/06 (task contract §5, F-06).
- HTTP stack, routing, request limits, logging library, `/healthz` — Phase 03.
- React build tool, styling, drag-and-drop library, frontend directory name — Phase 04/05.
- Dockerfile, runtime image, non-root user, volume layout — Phase 07.
- Branch protection and required status checks — owner repository settings (Phase 07 "every job gates merges").
- Any game rule. Those are in the task contract.

## 7. Open questions / required approvals

- **Approval of this ADR as a whole** (owner): **given** on 2026-12-10 (see Status), including the module path `github.com/merizrizal/stepwise` and the root-module layout.
- **No Level 2 question blocks this ADR.** Recorded unapproved alternatives (§4) stay unapproved unless the owner decides otherwise.

## 8. Known source discrepancies (reported, not edited)

- Plan `00` line 10 lists the toolchain as "Go 1.24.7 … git 2.43" and the repository as "only `README.md` and `docs/`". Observed: go1.27.4, git 2.56.1, and `.gitignore` and `LICENSE` are also tracked (002 handoff §5 item 1).
- Plan `02` line 62 names the ordering column `order`; the PRD data model (line 116) calls it `position` (002 handoff §5 item 4). Relevant to F-06; Phase 02's specification resolves it.

## 9. Traceability and related documents

| Source | Used for |
| --- | --- |
| `prd.md` "System architecture" (lines 87–93), FR-10 | Server is the only judge; rules isolated from I/O |
| `prd.md` NFR-01, NFR-06, NFR-07 | §3.3, §3.1, §3.4–§3.5 |
| `prd.md` D-01, D-03, D-08, D-13 | §2, §3.1, §3.4 |
| `01-rules-core.md` §01.3, Step 1 (lines 65–71), Step 4 (lines 128–134), §01.6 (lines 140–145) | Layout, commands, checker, CI, no-I/O rule |
| `00-implementation-overview.md` §00.4 line 62 | "CI grows with the phases" |
| `02-…` lines 31–34, `03-…` lines 102–103, `04-…` lines 37, 66, `07-…` lines 32, 77–78 | Later additions named, not specified |
| `.gitignore` lines 15, 26 | Golden naming (`*.out` ignored), `go.work` ignored |
| 002 handoff §6.1 F-08, F-09, F-10; §6.3 | Deterministic search budget, golden files, CI split, dependency policy |
| `docs/tasks/01-rules-core.md` | The approved task contract that uses these conventions |

## 10. Source identity

Drafted against commit `091917ff5b256d5685ae30df3d202962188a1b12` on `main` (clean working tree). Verified with plain `sha256sum -c` (10 of 10 OK) on 2026-12-10:

```text
ba37a469af03a455c1fac2b691142f64f4064dafbfd1d0d715ca3ff5919afb18  docs/prd.md
2828c69c04f61f28430bc7dbd2bb9422fb5ebd84b34fc523425a7898e85adce9  docs/implementation-plan/00-implementation-overview.md
6a7e0b919036df8f4d59d63ef16757770ad413d933376cdb32e1abb1c75cb3f8  docs/implementation-plan/01-rules-core.md
```

The remaining source hashes are listed in the task contract §12.
