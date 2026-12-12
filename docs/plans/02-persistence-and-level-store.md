# Phase 02 — Persistence and Level Store — Implementation Plan

## 1. Plan Identity and Objective

- **Plan status (planner self-assessment):** `PLAN_READY`. This is **not** independent plan acceptance, not `PREFLIGHT_PASS`, and not permission to implement.
- **Approval:** approved by the product owner on 2026-12-12, after the owner's own check of this plan. No independent plan review was run. Approval alone authorizes no implementation: a commit comes first; then an implementation preflight in a separate fresh session and a separately authorized implementation.
- **Task boundary:** exactly the approved Task 02 contract, `docs/tasks/02-persistence-and-level-store.md` (§4 in scope, §5 excluded). Nothing from Phases 03–07.
- **Objective:** durable SQLite storage for players, progress and levels, plus the level pipeline (shared tree checks, import, drift guard) around the Phase 01 rules core (task §1, outcomes 1–6).
- **Project mode:** **existing project.** Phase 01 is accepted and merged (`d4217c0`, PR #1). `OBSERVED` at planning: 67 tracked files; `internal/rules` (pure rules library), `cmd/levelcheck` and `.github/workflows/ci.yml` exist; there is no storage code, no `go.sum`, no `levels/` directory and no SQLite pattern in `.gitignore`.
- **Planning date:** 2026-12-12.
- **Repository base:**
  - branch `phase-02`;
  - HEAD `5a5560f571430a462e4b462e11f5400aa589e29f` ("docs(phase-02): approve persistence ADR 0002, task 02 and PRD D-17 to D-19");
  - tree `bf0667d9056e43d2ae74dd458845a810baa95f09`; parent `d4217c02e05020bcad1b4e289ee7c1bd131f3ebe` (the Phase 01 merge);
  - clean working tree (`git status --short --untracked-files=all --ignored` printed nothing), no stash;
  - `phase-02` is ahead 1 of the local `origin/phase-02` (`d4217c0`). The remote was not fetched, so its state is `UNVERIFIED`.

  `OBSERVED`. The only change at planning time is this plan file, which is new and untracked.
- **Source-access limits:**
  - None for the repository sources.
  - The PRD's embedded architecture diagram is not readable as text; the "System architecture" text governs.
  - The round 3 re-review report exists only in a past session; its durable record is handoff 032, kept outside this repository.
- **Execution authorization:** **not granted** by this plan. A separate, explicit instruction is required (§12).
- **Requested execution mode:** `UNSELECTED`. The owner did not choose one, and recording a mode would not authorize it.
- **Executor compatibility:** checked against the installed `chunked-implementation` skill (entry point, delivery-execution contract, execution policy and core safety contract) on 2026-12-12. The installed skill carries no version identifier, so compatibility is recorded by content, not by version.
- **Controlling ladder:** **this document is the only controlling chunk ladder for Phase 02.**
  - The roadmap file `docs/implementation-plan/02-persistence-and-level-store.md` (Steps 1–3) is **proposal input only**. It is not a ladder and must not be executed. Where it differs from Task 02 (for example the `order` and `created_at` columns on `levels`, and "apply migrations automatically at startup"), Task 02 governs.
  - No ADS exists.
- **Approval and preflight evidence:**
  - Task 02 and ADR 0002 Status lines read "Approved by the product owner on 2026-12-12, after the independent draft-specification re-review (round 3: `DRAFT_SPEC_READY` on rev 3) and the owner's own check". `DOCUMENTED`.
  - PRD D-17 to D-19 were approved the same day (ADR 0002 §7 items 1–3; task §12). The PRD header still reads "0.2 — Approved / 10 December 2026" (owner's choice). `DOCUMENTED`.
  - All three were committed in `5a5560f`. `OBSERVED`.
  - The round 3 verdict was bound to the rev 3 bytes of ADR 0002 and Task 02. The committed bytes differ from those only by the approval-recording edits (Status lines; ADR §7 items 1–3; task §12 "Unresolved" first two bullets; task Appendix C DR-02-3), as recorded in handoff 032 §3.2. That difference is **explained, not drift**.
  - **Implementation preflight:** `PREFLIGHT_PASS` on 2026-12-12, at base `4a3207b`, in a separate session (§13).

Smallest meaningful outcome within this scope:

```text
levels/ tree -> shared checks (same code as levelcheck) -> import in one transaction -> levels rows (raw bytes, immutable)
open + migrate -> drift guard: database == directory both ways, or an error listing every difference
player create / recover / save result / delete -> players and progress rows per D-04, D-05, D-06, D-11, D-19
```

## 2. Source Materials and Authority

Hashes were verified at planning with plain `sha256sum -c` from the repository root: the 26 repository files below plus the owner's global agent instructions, 27 of 27 OK. `OBSERVED`.

| Source ID | Document or area | Revision / SHA-256 | Role and authority | Access |
| --- | --- | --- | --- | --- |
| S1 | `docs/prd.md` (PRD v0.2, D-01..D-19, "Accepted risks") | hash below; at `5a5560f` | **Product truth.** Governs behaviour | Read in full (215 lines) |
| S2 | `docs/tasks/02-persistence-and-level-store.md` (rev 3, approved) | hash below | **Approved delivery boundary** (SR rules, INV, V rows, §10 authority, §11 completion, Appendices A–C) | Read in full (358 lines) |
| S3 | `docs/adr/0002-persistence-level-store-and-sqlite-driver.md` (rev 3, approved) | hash below | **Approved implementation constraint** (driver and module set, ADR 0001 amendments, package boundaries, manifest, import, guard, schema, settings) | Read in full (353 lines) |
| S4 | `docs/adr/0001-backend-layout-toolchain-and-ci.md` (approved; amended by S3 §3.2) | hash below | Approved constraint (layout, commands, CI, test conventions) | Read in full (206 lines) |
| S5 | `docs/tasks/01-rules-core.md` (accepted) | hash below | Accepted Phase 01 behaviour to preserve (§3.7, §3.9 R-K1..R-K5, §5, §6, §9) | Named sections read |
| S6 | `docs/plans/01-rules-core.md` | hash below | Format precedent only | Structure and §1, §5, §8, §9 (Chunks 0–2, 16), §10–§13 read |
| S7 | `docs/implementation-plan/02-persistence-and-level-store.md` | hash below | **Proposal** (roadmap Steps 1–3) | Read in full |
| S8 | Plans `00`, `03`, `06`, `07` | hashes below | Proposals; consumers of Phase 02 output | Searched for unlock, import, drift, `levels/`, fresh volume, mount |
| S9 | Code at `5a5560f`: `cmd/levelcheck/*.go`, `internal/rules/imports_test.go`, `go doc ./internal/rules`, `.github/workflows/ci.yml`, `go.mod`, `.gitignore`, `.gitattributes` | hashes below | **Current-state evidence** | Read (targeted) |
| S10 | The owner's global agent instructions (`AGENTS.md`, kept outside this repository) | SHA-256 `e5a3858f…744a` | Repository-independent working rules | Read in full |
| S11 | Handoff 032 and its instruction (working documents kept outside this repository) | — | Context: round 3 findings P2-DSR-12..14, approval edits, discrepancies, capability facts | Read in full |
| S12 | Installed `chunked-implementation` executor skill | no version field | Executor contract (§8) | Read |

Full SHA-256 values of the repository sources (verify with plain `sha256sum -c` from the repository root):

```text
032267be4de8a09f7feab254266e0324e2ac922d1fc5b93217af0b7ed524d958  docs/prd.md
2ba244e8b01ace44e021020cd570f43de4f5b20290b7f54ad75bb269f3f67691  docs/adr/0002-persistence-level-store-and-sqlite-driver.md
47cfdacb8d001def409b71db3fa169070a143852c696c42a6f6b2a44e09770b4  docs/tasks/02-persistence-and-level-store.md
529d3c15866e3dea5766cfffd4daca2ce01e3e47c8a601fb32821160ec7ed9aa  docs/adr/0001-backend-layout-toolchain-and-ci.md
0003b63938a246b64409aad2b79c959947b2f561647fadfc8c88bc519d3ba2f8  docs/tasks/01-rules-core.md
9553e161670ed14e395c856adc922f20900db37c7d6592e5986ad5eb2bf89e37  docs/plans/01-rules-core.md
f621fad781c893f26c8318d087caffa6c49114c8d6dee7ee5e4b2bf06b397212  docs/implementation-plan/00-implementation-overview.md
6a7e0b919036df8f4d59d63ef16757770ad413d933376cdb32e1abb1c75cb3f8  docs/implementation-plan/01-rules-core.md
b6275f3f7e5b66319f8d198aee88ef84caa11ab407c43161d0eb68c9ec89278e  docs/implementation-plan/02-persistence-and-level-store.md
61406913a0b13aa21d54a071fd12eb74303e02214e83a4b1028253fde0f6bcd6  docs/implementation-plan/03-http-api.md
bec15416dece9d04442c01f5388aa754b04e3a7092fb7c703f4df03b03badeb4  docs/implementation-plan/04-web-app-shell.md
04603a1c3e1cd1092950b22a4226d455fe0b24379c4b13a171489db5cf4c11c6  docs/implementation-plan/05-play-experience.md
173fcaa886d070b21df3c1140ab2fff8778235fcaeebefbf2c6288fc49c93e28  docs/implementation-plan/06-level-content.md
1c8251015e358f30f13adffa9858b79c8d064697e13e27b655f740259b563bea  docs/implementation-plan/07-packaging-and-launch-readiness.md
1f62d128926f59a9a6c4aa62023cb1b4eb352b781d2ef7733389d2904b163f25  README.md
3adbeb32c5fc9c299390032322740e55cd7938d0c8975685d9c84cb0c7ac6c76  go.mod
d6714286a18d8ed9349e5544e3d3d0f96f583595c6f8b29b4a726a9bcb7a5b64  .github/workflows/ci.yml
d5715da5afb3b0e6b0b6727084ef17a6ea9ebe0611f69e423e49534b4c45dcb7  .gitattributes
bd84dd03bcc0a47fe390ddfb979bfbe8680298f48d229c0115aa398ecc6f156c  .gitignore
c71d239df91726fc519c6eb72d318ec65820627232b2f796219e87dcf35d0ab4  LICENSE
79b2f302e83736128c0fea721a150f2b17d6cfa5f3a82dedcffe9cfbabda164b  cmd/levelcheck/check.go
f5d63dd28f5cb341e591aa3439b5411d69733bb4d9e42ee6e26d2f8a2c98ad6c  cmd/levelcheck/check_test.go
69449f953525099f0d16eec699af1ec1c9786c4235a96223a52ef104efd1ca2c  cmd/levelcheck/fifo_unix_test.go
233def13ffe3de45636ed9573177f0a7213260cafd9e3bbd65d0c0964c8181fd  cmd/levelcheck/main.go
65419479607e51c724c502908d1e7835ceca793ba6f3444e766293066f5d8217  cmd/levelcheck/paths_test.go
b8a1454b1af10422e2c168c1d852368f6c2edec55556f44d01fd1e8af75b7070  internal/rules/imports_test.go
```

**Historical hashes inside the approved documents are not drift.** ADR 0002 §10 and task §12 list the **drafting basis** `d4217c0`. Those hashes still match for every listed file; neither list contains the two documents' own hashes. Use the block above as the current identity.

**Precedence:**
1. The PRD governs product behaviour.
2. ADR 0001, as amended by ADR 0002 §3.2, and ADR 0002 constrain implementation.
3. Task 02 bounds the delivery and fixes the engineering rules (SR-*). Task 01 is the accepted Phase 01 contract that must be preserved.
4. The roadmap plans `00`–`07` are proposals.

The owner's global `AGENTS.md` adds these working rules: read the PRD first; work only on the approved task; no speculative scaffolding; escalate on requirement conflicts, needed architecture changes, scope expansion or weakened safety; never claim an unrun check; implementation and review in separate sessions; no push, merge, deploy or credential changes without an explicit instruction.

**Consistency checks at planning** (`OBSERVED` by reading):
- The ten-module set of ADR 0002 §3.1 equals the ten `h1:` lines of ADR 0002 Appendix A (same modules and versions).
- SR-S1 column sets equal the PRD data model (`prd.md` lines 112–116).
- SR-K3 unlock points equal the PRD pathway table (`prd.md` line 40: Explorer repeat from 9; Builder repeat from 4, nested repeat from 9).
- No conflict found between the PRD, ADR 0002 and Task 02. The known discrepancies are documentation-only (§11 K-12).

## 3. Scope and Guardrails

**Included** (task §4, cited, not copied):
1. `go.mod` and `go.sum` with exactly the ADR 0002 §3.1 module set (SR-D1); the allowlist and import-direction tests in `internal/rules/imports_test.go` (SR-D2, SR-D3), the only `internal/rules` file that changes.
2. `internal/store`: open and connection settings, migrations and embedded SQL, players, recovery, progress, level reads, import, drift guard.
3. `internal/levelset`: the shared checks moved out of `cmd/levelcheck`, plus the tree and manifest checks.
4. `cmd/levelcheck`: moved checks plus tree mode; new `cmd/levelimport`.
5. Test data: fixture trees under `testdata`, temporary databases through `t.TempDir`, a helper process for multi-process tests.
6. Repository files of SR-X6 (`.gitignore`, `.gitattributes`, the `ci.yml` line-24 comment, an optional `go mod verify` step), and an optional short README "Development" note for the new commands.

**Excluded** (task §5): HTTP, routes, server `main`, configuration loading, logs, `/healthz`; the unlock rule and the player-ID wire form; real level content, a filled `levels/` directory and the CI step on it; Dockerfile, mounts, runbook; nickname and avatar words and pictures; the final key lists (OQ-02-1, owner); the retire/reorder policy (OQ-02-2, owner); auto-import at start, a keyed recovery hash, any other module, ORM, query builder, migration library or linter (Level 2); a level-schema change (Level 2); backup handling and the import container's run-as user (Phase 07); editing the PRD, plans, ADR 0001, Task 01 or README beyond the optional note; push, merge, tag, release.

**Protected:** `docs/prd.md`, ADR 0001, ADR 0002, Task 01, Task 02, plan 01, roadmap plans `00`–`07`, `LICENSE`, every README line other than an optional new note, every `internal/rules` file except `imports_test.go` (SR-D5), and the observable behaviour of `cmd/levelcheck` for every argument form it accepts today (Task 01 R-K1..R-K5).

**Invariants** (task §6; acceptance conditions, restated briefly):

| ID | Invariant |
| --- | --- |
| INV-1 | The server is the only judge; the store records what the rules returned and computes no outcome or star |
| INV-2 | `internal/rules/...` free of I/O and of every module package outside itself (SR-D3) |
| INV-3 | Only checked levels enter through this phase's code; definitions re-parsed at every guard run (limit: ADR 0002 §5, option (a), accepted) |
| INV-4 | The solution never reaches a client; store reads are server-internal |
| INV-5 | No personal data; column set exactly SR-S1; no plain recovery code anywhere |
| INV-6 | D-02..D-06, D-11, D-17, D-18, D-19 and FR-13 as worded (task Appendix B) |
| INV-7 | Only the approved module set; any other third-party module is Level 2 |
| INV-8 | CI: `permissions: contents: read`, two actions pinned to full SHAs, no secrets, same triggers and runner |
| INV-9 | Levels are never deleted by this phase's code (limit: ADR 0002 §5, option (a), accepted) |
| INV-10 | A Level 2 matter is reported, never decided by the implementer |

**Authority split** (task §10; applies in every chunk):
- **LEVEL_0, autonomous:** compile, debug, tests, fixtures, in-scope repairs, helper-process scaffolding, temporary databases, scratch modules outside the repository.
- **LEVEL_1, choose and record the reason in the completion report:** names of packages, functions and files; exact SQL and column types; migration naming and version storage; busy timeout, pool size, `synchronous`; file modes; the collision retry bound; manifest syntax details within SR-K2; argument forms of tree mode and `cmd/levelimport`; report wording; how the allowlist test reads `go.mod` and `go list`; the optional guard replay and the optional level triggers; an optional `go mod verify` CI step; a higher `timeout-minutes` if a measured build needs it; the README note.
- **LEVEL_2, stop and ask the owner:** any module beyond the approved set or another driver version; a migration library, ORM, query builder or linter; any CI secret, write permission, new action or artifact; auto-import at server start; a keyed recovery hash or any server secret; a level-schema change; the stronger "repeat from level N" reading; deleting level rows or letting a stored version change; any product-visible rule not settled by the PRD, ADR 0002 or Task 02 (for example OQ-02-2); any change to a PRD requirement or decision, to ADR 0001 beyond ADR 0002 §3.2, to ADR 0002, or to the task §4–§5 boundary; any weaker invariant.

**Documentation and demo obligations:** the ADR 0001 §3.2 commands still work from a fresh clone (V-16), with the module download done by the go tool. An optional README note may name the two commands. There is no UI demo.

## 4. Current State and Baseline Strategy

Every new path and symbol in this plan is **`PROPOSED`** (from ADR 0002 §3.4 and task §4). Chunk 0 and each chunk confirm it before relying on it.

**Observed seams** (`OBSERVED` at `5a5560f`):
- `cmd/levelcheck/check.go` (`package main`): `runCheck(args, stdout, stderr) int`, `collectPaths`, `isLevelEntry`, `dedupeByAbs`, `checkedFile`, `checkFile`, `parseReasons`, `solvabilityReasons`, `checkSet`, `formatReport`; `main.go` calls `runCheck`.
- The `cmd/levelcheck` tests (`check_test.go`, `paths_test.go`, `fifo_unix_test.go`) reach the command **only through `runCheck`** (helpers `checkerRun`, `checkerExpect`, `checkerUsageError`, `checkerWrite`, `checkerLevel`). So the SR-K1 move can keep every test unchanged if `runCheck` keeps its signature and output.
- `internal/rules/imports_test.go`: helpers `goCommand(dir, …)` (`cmd.Dir = dir`, line 113), `listPackages`, `listDependencies`, `modulePath`, `fieldRows`, `hasPackage`, `hasDependency`, `writeFile`, `directViolations`, `transitiveViolations`; `TestModuleRequiresNoOtherModules` (lines 325–337) requires `go list -m all` to print only the main module; synthetic-module negative tests (for example `TestDirectCheckFailsOnForbiddenImportInAnotherModule`) build temporary modules with no requirements.
- `transitiveViolations` flags non-standard packages outside the module, but `listDependencies(".")` lists only the dependencies of `./internal/rules/...`. Adding the driver to `internal/store` therefore does **not** break `TestRulesPackageHasNoForbiddenTransitiveDependencies` (`INFERRED` from the code; Chunk 6 confirms).
- `go doc ./internal/rules`: `ParseLevel`, `ParseLevelDocument`, `CheckSolvable`, `CheckDuplicates`, `ToClient`, `EncodeClientLevel`, `Level` (fields `ID`, `Version`, `Pathway`, `AllowedBlocks`, `NestingAllowed`, …), `ValidationErrors`, `SolvabilityFailure`, `SearchWarning`, `DuplicateLevel`, `MaxSteps`, `SearchBudget`.
- Fixtures: `internal/rules/testdata/levels/valid/` (4 files), `invalid/` (5 files); goldens under `internal/rules/testdata/golden/` (7 files). Fixture file names do not follow `<id>.v<version>.json`, so tree fixtures need their own files.
- `go.mod`: `module github.com/merizrizal/stepwise`, `go 1.27`, no `require`. No `go.sum`.
- `.gitignore`: no SQLite pattern. `.gitattributes`: only `*.golden.json -text`.
- `ci.yml` line 24: "The Go version comes from go.mod; the module has no dependencies to cache." Actions pinned to full SHAs; `permissions: contents: read`; `ubuntu-24.04`; `timeout-minutes: 10`; `cache: false`.
- No `internal/store`, `internal/levelset`, `cmd/levelimport`, `levels/` or migration file exists.

| Check or inspection | Working directory | Command or procedure | State at planning | Evidence |
| --- | --- | --- | --- | --- |
| Repository identity | repository root | plain `git rev-parse HEAD 'HEAD^{tree}'`, `git rev-parse --abbrev-ref HEAD`, `git status --short --untracked-files=all --ignored`, `git stash list`, `git ls-files \| wc -l`, `git branch -vv` | ACTUALLY_RUN | `5a5560f`, tree `bf0667d`, `phase-02`, clean, no stash, 67 files, ahead 1 |
| Source hashes | repository root | plain `sha256sum -c` of the §2 block plus the agent-instructions hash | ACTUALLY_RUN | 27 of 27 OK |
| Toolchain | — | `go version`; `go env GOMODCACHE GOPROXY GOSUMDB CGO_ENABLED GOTOOLCHAIN`; `command -v gcc` | ACTUALLY_RUN | go1.27.4 linux/amd64; default module cache in the user's home; proxy `https://proxy.golang.org,direct`; sumdb `sum.golang.org`; `CGO_ENABLED=1`; `GOTOOLCHAIN=auto`; gcc present |
| Module cache (C-DEP) | — | read-only listing of the cache's `modernc.org` directory | ACTUALLY_RUN | only **older, unapproved** `sqlite@v1.49.1`, `libc@v1.72.1`, `memory@v1.11.0`, `mathutil@v1.7.1`; **not** v1.64.0 |
| Rules API | repository root | `go doc ./internal/rules`, `go doc ./internal/rules Level` (with `GOPROXY=off`) | ACTUALLY_RUN | as listed above |
| Baseline build/vet/test/levelcheck | repository root | V-16 commands | NOT_RUN at planning (documentation-only unit). Scheduled in Chunk 0. Phase 01 recorded 540 PASS at `d4217c0`: earlier evidence, not a claim about this tree | — |

**Known pre-existing failures:** none recorded. Chunk 0 establishes the baseline.

**Prerequisites for every later chunk:**
- Go ≥ 1.27 on `PATH`; `CGO_ENABLED` value recorded (the driver is pure Go; cgo matters only for V-21).
- **No network by construction:** run every go command with `GOTOOLCHAIN=local` and `GOPROXY=off`, except the one acquisition step of Chunk 6 under the C-DEP grant. With `GOPROXY=off`, a missing module fails loudly instead of being downloaded or replaced.
- Never set `GOFLAGS=-insecure`, `GONOSUMDB`, `GONOSUMCHECK`, `GOSUMDB=off` or `GOFLAGS=-mod=mod` in the repository.

## 5. Requirement-to-Chunk Coverage

All rule IDs are Task 02's own (task §3, §6, §9); they are not PRD identifiers. "Impl" is the chunk that implements (or preserves) the item; "Proof" is the chunk whose tests prove it. Chunk 20 reruns every mandatory proof.

### 5.1 Rules (task §3): 61 rules

| ID | Required behaviour (short; see task) | Impl | Proof and expected evidence |
| --- | --- | --- | --- |
| SR-D1 | `go.mod` requires exactly the ten ADR 0002 §3.1 modules and versions; `go.sum` committed; `go mod verify` passes; `go` directive unchanged | 6 | 6: V-1 allowlist (a) passes on the real tree; `go mod verify` "all modules verified"; the ten Appendix A `h1:` lines present in `go.sum` |
| SR-D2 | Allowlist test replaces `TestModuleRequiresNoOtherModules`: (a) require set equals the list by path and version; (b) whole-module package check from the module root; negative tests incl. a version bump | 6 | 6: V-1 negative cases (module added, missing, bumped; package from an unlisted module) each fail; real tree passes |
| SR-D3 | Rules isolation: `internal/rules/...` imports no module package outside itself; the two existing rules tests unchanged | 1 | 1: V-1 new test plus synthetic negative case; existing two tests pass unchanged |
| SR-D4 | Only `internal/store` imports the driver | 6 | 6: V-1 check (real tree passes; a synthetic package list with another importer fails); 20 rerun |
| SR-D5 | No `internal/rules` file other than `imports_test.go` changes | every chunk (preserve) | Every chunk's SPW diff; 20: V-18 `git diff --stat` from the Chunk 0 base |
| SR-M1 | Forward-only embedded SQL migrations, stdlib only, each in a transaction, in order; version stored | 7 | 7: V-2 stored version read back |
| SR-M2 | Empty database migrated fully; second run no-op | 7 | 7: V-2 twice |
| SR-M3 | Failed migration keeps the previous version and errors; a newer schema errors unchanged | 7 | 7: V-2 injected failing migration set; version set above the known maximum |
| SR-M4 | Every pooled connection: foreign keys, WAL, busy timeout; never exclusive locking | 6 | 6: V-2 four pooled connections each report the settings |
| SR-M5 | Version read and pending migrations applied in one write-lock-at-begin transaction; concurrent migrators both succeed | 7 | 7: V-2 two helper processes migrate one fresh database, repeated; 19: rerun with the import command and an open |
| SR-S1 | Column sets exactly the PRD data model; no `order`, no `created_at` on `levels` | 7 | 8: V-14 exact column set of the three tables |
| SR-S2 | Database constraints (language, pathway, uniques, foreign keys with cascade, primary key, `position` NULL or ≥ 1, `best_blocks` ≥ 1, `star` 0/1, unique non-null hash) | 7 | 8: V-3 direct-SQL rejections, **including P2-DSR-13** (§5.5) |
| SR-S3 | No store function deletes a `levels` row or changes `id`, `version`, `pathway`, `definition`; only the import changes `position` | 7 (no such API), 15 | 15: V-3 source search of the store's non-test code; 20 rerun |
| SR-S4 | `definition` holds the exact file bytes | 14 | 14: V-10 CRLF and non-ASCII level stored and read back byte-identical |
| SR-S5 | Timestamps from an injected clock (default system clock); no clock in `internal/rules` | 10, 12 | 10: V-4 `created_at` equals the injected clock; 12: V-7 `solved_at`; INV-2 test unchanged |
| SR-P1 | Create: 128-bit ID from an injected source (32 lowercase hex); keys from the lists; language empty→`id`, `id`/`en` accepted, else rejected and nothing written; returns the plain code once | 10 | 10: V-4 |
| SR-P2 | Find by ID; distinct not-found | 10 | 10: V-4 |
| SR-P3 | Set language `id`/`en` only; no operation that changes or accepts nickname or avatar; unknown player not found | 10 | 10: V-4, V-6 (API review recorded: no such parameter) |
| SR-P4 | Delete in one transaction with all progress; reports existence; others untouched; unknown is not found | 10 | 10: V-8 with progress rows inserted by test SQL; 12: V-8 again with rows saved through the API |
| SR-P5 | Key lists fixed Go data; placeholders allowed and reported; every stored value from its list | 10 | 10: V-4 (injected source walks every key); placeholder status recorded for §10 |
| SR-R1 | Six Crockford Base32 characters, uniform from the injected source | 9 | 9: V-5 format and an alphabet-walking source |
| SR-R2 | Entry upper-cased, `O`→`0`, `I`/`L`→`1`; other chars or length ≠ 6 → not found; no other normalization | 9 | 9: canonicalization table; 11: V-5 recover with lower-case `o`, `i`, `l` |
| SR-R3 | Only hex SHA-256 of the canonical code stored; plain code never stored or logged; unkeyed (L-06) | 9 (hash), 10 (store) | 11: V-5 dump of every column contains no plain code; 19: V-19 error texts and output capture |
| SR-R4 | Unique hash; collision redraws with a small bounded retry; exhaustion errors and changes nothing | 10 | 10: V-5 forced collision; always-colliding source → error, database dump unchanged |
| SR-R5 | Recover = find and clear in one atomic step; one identical error for unknown, used, replaced, malformed; concurrent recoveries succeed once; ID unchanged | 11 | 11: V-5 same error value; concurrent test; ID compared |
| SR-R6 | Replace: new code, hash replaced, old stops working; unknown player not found | 11 | 11: V-5 |
| SR-G1 | Save input; `(id, version)` and player must exist; pathway from the level row; no outcome computation | 12 | 12: V-7 unknown level, unknown player, pathway from row |
| SR-G2 | First solve inserts with `solved_at` from the clock | 12 | 12: V-7 |
| SR-G3 | Same version: lower count wins; star OR; `solved_at`, `level_version` unchanged; equal count no change | 12 | 12: V-7 fewer / more / equal / star kept |
| SR-G4 | Newer version replaces count and version even with more blocks; star OR; `solved_at` kept | 12 | 12: V-7 |
| SR-G5 | Older version changes nothing; `level_version` never decreases | 12 | 12: V-7 |
| SR-G6 | No save removes a solve or star; one transaction; concurrent saves never worse than the best input | 12 | 12: V-7 concurrent saves |
| SR-G7 | List a player's progress rows (all, by pathway); never another player's | 12 | 12: V-7 |
| SR-K1 | Shared checks moved to `internal/levelset`, called by `cmd/levelcheck` and the import; existing tests pass with only import/path edits; output and exit codes unchanged | 2 (move), 14 (import uses it) | 2: existing `cmd/levelcheck` tests pass unmodified (or with only import/path edits, listed); levelcheck output on `valid/` byte-identical to Chunk 0 |
| SR-K2 | Tree checks: pathway = directory; file name rule; `order.txt` present; manifest syntax; no ID twice; listed IDs have a file; every file's ID in exactly one manifest; ≤ 15 in `order.txt`; other entries reported; every failure with path, deterministic order | 3 (manifest syntax, pure), 4 (tree) | 3, 4: V-9 one fixture per failure kind, **16 listed IDs** (§5.5) |
| SR-K3 | Position = 1-based line; latest version of each listed ID: Explorer `repeat` not before 9, Builder `repeat` not before 4, Builder `nesting_allowed` not before 9; no "must allow"; no "exactly 15" | 3 | 3: V-9 positions 3/4/5 and 8/9/10 per rule; a later version decides; 4: tree-level case |
| SR-K4 | `cmd/levelcheck` tree mode; exit 0 / 1 / 2 (usage, including a tree with no level file); directory form unchanged | 5 | 5: V-9 exit codes and the existing directory tests |
| SR-K5 | Shared-check failure sets from levelcheck tree mode and from the import's check stage are identical (empty database) | 4 (one entry point), 14 (import calls it) | 18: V-9 parity test on the same fixtures |
| SR-K6 | Position and manifest rules pure; file reading through `fs.FS` | 3, 4 | 3: tests without files; 4: `fstest.MapFS` and on-disk trees |
| SR-L1 | `cmd/levelimport` runs the SR-K checks first; on failure writes nothing and lists every failure | 14 (check stage), 16 (command) | 14, 16: V-10 bad / unsolvable / duplicate / manifest cases, database dump unchanged |
| SR-L2 | All checks before the first write; write-lock-at-begin transaction; any error (incl. injected midway) rolls back | 14 | 14: V-10 failure injected midway; dump equal |
| SR-L3 | Stored `(id, version)` immutable; same bytes no-op; different bytes reject; pathway fixed per ID; new version higher than stored maximum; each rejection names level and reason | 15 | 15: V-10 |
| SR-L4 | Position from `order.txt` for every version row of a listed ID, NULL when retired; only column changed; every change reported old→new | 15 | 15: V-10 reorder and retire |
| SR-L5 | Rejected import leaves the database identical (full dump of every table) | 14 | 14, 15: V-10 dump comparison on every rejection case |
| SR-L6 | Never deletes; a stored `(id, version)` without a file rejects | 15 | 15: V-10 missing stored file |
| SR-L7 | Same tree twice: every row unchanged; report says so | 15 | 15: V-10 |
| SR-L8 | Import creates and migrates a missing/empty database with the same runner; refuses a newer schema | 14 (store), 16 (command) | 14: V-10 newer schema; 16: fresh path |
| SR-L9 | Report: each level's `id`, `version`, SHA-256 of its bytes, then a summary; no personal data; exit 0 / 1 / 2 | 15 (data), 16 (output, exit codes) | 16: V-10 report content and exit codes (including a repeat → 0) |
| SR-L10 | No function that opens, migrates or guards imports levels | 6, 7, 17 (by construction) | 18: V-17 open/migrate/guard leave `levels` empty |
| SR-F1 | Guard lists every difference, deterministic order: bytes differ; stored row without file; file without row; column vs definition; position vs manifest; stored definition fails `ParseLevel` | 17 | 17: V-11 each alone and several at once |
| SR-F2 | Guard always re-parses stored bytes; never builds a `Level` from columns | 17 | 17: V-11 column-edit case detected via re-parse; code review recorded |
| SR-F3 | Reads use only the database; pathway read = latest version of listed IDs by position, NULL excluded; by ID (latest) and by `(id, version)`; `rules.Level` from re-parsed bytes; server-internal | 13 | 13: V-13 including reads with no directory |
| SR-F4 | Guard writes nothing | 17 | 17: V-11 full dump before and after equal |
| SR-F5 | After a successful import the guard passes; each SR-F1 and SR-F6 kind alone makes it fail | 17 | 17: V-11 (see K-7 for kinds that cannot occur alone) |
| SR-F6 | Guard runs the SR-K2 structural checks first (not solvability, not SR-K3); unparseable directory file is structural; stray entry refuses | 4 (structural entry point), 17 | 17: V-11 every structural kind, **including more than 15 IDs** (§5.5) |
| SR-X1 | Import on a live database waits up to the busy timeout, then succeeds or fails clearly; no corruption, no hang | 6 (settings), 14 (immediate transaction) | 19: V-12 two-process test |
| SR-X2 | Fresh volume: guard fails until the import, then passes; no auto-import | 17 (guard), 14 | 18: V-17 |
| SR-X3 | Store-created database file and directory owner-only; `-wal`, `-shm` too; file pre-created before the driver opens; existing file or directory not changed; also on the import's fresh path | 6 (store), 16 (command path) | 6: V-19 mode bits under umask 022 in a helper process; 16: `cmd/levelimport` fresh path; 19: sweep |
| SR-X4 | Paths are arguments or configuration; no secret, no `.env`, no credential | 6, 16 | 19: V-19 source search of the store and `cmd/levelimport` |
| SR-X5 | The store does not log; no error text contains a plain code | 9–17 (by construction) | 10, 11: error-text checks; 19: V-19 logger and output capture plus source search |
| SR-X6 | `.gitignore` SQLite patterns; `.gitattributes` `levels/** -text`; `ci.yml` comment updated, optional `go mod verify` step | 4 (`.gitignore`, `.gitattributes`), 6 (`ci.yml`) | 20: V-15 recorded file review |

**Count:** SR-D 5, SR-M 5, SR-S 5, SR-P 5, SR-R 6, SR-G 7, SR-K 6, SR-L 10, SR-F 6, SR-X 6 = **61**, all mapped.

### 5.2 Invariants (task §6)

| ID | Impl / preserve | Proof |
| --- | --- | --- |
| INV-1 | 12 (save takes the caller's values; no rules call computes an outcome in the store) | 12: V-7; 20: code review recorded |
| INV-2 | 1 (isolation test), preserved in every chunk | 1: V-1; every chunk's `go test ./...` reruns both existing rules tests and the new one |
| INV-3 | 14 (check stage before writes), 17 (re-parse) | 14: V-10; 17: V-11; limit stated in §11 K-11 |
| INV-4 | 13 (reads documented as server-internal; no client form produced by the store) | 13: V-13; 20: review recorded |
| INV-5 | 7 (schema), 10 (keys only) | 8: V-14; 11: V-5 dump; 20 |
| INV-6 | all store and levelset chunks | §5.4 rows; task Appendix B |
| INV-7 | 6 | 6: V-1; 20: V-1 rerun and `go mod verify` |
| INV-8 | 6 (comment and optional step only) | 20: V-15 review against `5a5560f` |
| INV-9 | 7 (no delete API), 15 (import changes only `position`) | 15: V-3 source search; 20 |
| INV-10 | every chunk (§8.3 escalation) | 20: completion report lists Level 1 choices; no Level 2 decision taken |

### 5.3 Verification items (task §9). Mandatory: V-1..V-20. Optional: V-21

| V | Mandatory? | Built in | Final rerun | Evidence expected |
| --- | --- | --- | --- | --- |
| V-1 | yes | 1 (SR-D3), 6 (SR-D1, D2, D4) | 20 | Each negative case fails, including the version bump; real tree passes; existing rules import tests unchanged and passing; `go mod verify` |
| V-2 | yes | 6 (pooled settings), 7 (migrations, concurrency) | 19 (concurrent rerun with the import), 20 | As task V-2 |
| V-3 | yes | 8 (constraints, **P2-DSR-13**), 15 (source search) | 20 | Each insert rejected by the database; cascade with foreign keys on; search finds only the import's `position` update |
| V-4 | yes | 10 | 20 | Keys always from the lists; defaults and rejections as task §7; no nickname/avatar write path |
| V-5 | yes | 9 (format, canonical), 10 (collisions), 11 (recover, replace, concurrency, dump) | 20 | As task V-5 |
| V-6 | yes | 10 | 20 | As task §7 |
| V-7 | yes | 12 | 20 | Exactly SR-G; no worse result after concurrency |
| V-8 | yes | 10, 12 | 20 | Zero rows for the player in every table; other player intact; unknown not found |
| V-9 | yes | 2 (existing tests), 3, 4, 5, 18 (parity) | 20 | Every failure with a path; existing tests unchanged apart from listed path edits; parity identical |
| V-10 | yes | 14, 15, 16 | 20 | As task V-10 |
| V-11 | yes | 17 (**P2-DSR-12**) | 20 | Pass when clean; each difference and structural failure listed in a stable order; no writes |
| V-12 | yes | 19 | 20 | Import waits and succeeds, or fails with the clear busy message; reads never fail; `-wal`/`-shm` present; no corruption |
| V-13 | yes | 13 | 20 | Ordered by position, latest versions only; retired absent; reads work with no directory |
| V-14 | yes | 8 | 20 | Column set equals SR-S1 |
| V-15 | yes | 4, 6 | 20 | Recorded review: permissions, triggers, runner, two pinned actions unchanged; comment updated; patterns present |
| V-16 | yes | every chunk (SFV) | 20 | All five commands exit 0; levelcheck output on `valid/` unchanged from Chunk 0 |
| V-17 | yes | 18 | 20 | Guard refuses, import, guard passes; open/migrate/guard import nothing |
| V-18 | yes | every chunk (SPW) | 20 | Phase 01 tests pass; `git diff --stat` from the Chunk 0 base lists only task §4 files |
| V-19 | yes | 6 (store modes), 10–11 (error texts), 16 (command fresh path, source search), 19 (capture, sweep) | 20 | No group/other bits on file, `-wal`, `-shm`, created directory; no plain code in any error text; nothing logged or printed by the store; search clean or each match explained |
| V-20 | yes | built progressively in every chunk's report | 20 | Table: SR ID → V row → test name → result, for all 61 rules |
| V-21 | **optional** | — | 20 | `go test -race ./internal/store/...` pass, or reported as not run |

### 5.4 Decision-specific rows (explicit)

| Decision | Rule IDs | Impl | Proof |
| --- | --- | --- | --- |
| **D-17** mounted directory; import against the live database; the import repeats the CI checks; first import before the first start; no image per level change; no auto-import | SR-K1, SR-K5, SR-L1, SR-L8, SR-L10, SR-X1, SR-X2 | 2, 4, 14, 16, 17 | 18: V-9 parity, V-17; 19: V-12; 14/16: V-10 |
| **D-18** one file per version; refuse both ways; rows never deleted | SR-S3, SR-L3, SR-L6, SR-F1 | 7, 15, 17 | 8/15: V-3; 15: V-10; 17: V-11 |
| **D-19** stable keys for nickname and avatar; no word or picture stored; no caller-supplied key | SR-P1, SR-P3, SR-P5 | 10 | 10: V-4 |
| **L-06** unkeyed SHA-256 of the canonical code; no secret | SR-R3 | 9, 10 | 11: V-5; 19: V-19 |
| D-02 serve from the database; directory read only to compare | SR-F3 | 13 | 13: V-13 |
| D-03 whole-import rejection; refuse on difference | SR-L2, SR-F1 | 14, 17 | V-10, V-11 |
| D-04 / FR-13 versions never take a solve, unlock or star; count within one version | SR-G2..SR-G6 | 12 | V-7 |
| D-05, D-06 new code invalidates old; hash only; single use; Crockford Base32; forgiving entry; one failure response | SR-R1..SR-R6 | 9–11 | V-4, V-5, V-19 |
| D-11 language per profile; only `id` and `en`; default `id` | SR-P1, SR-P3, SR-S2 | 7, 10 | V-3, V-4, V-6 |
| SP-02 no personal data; owner-only files | INV-5, SR-S1, SR-X3 | 6, 7, 10 | V-14, V-19 |
| L-03 manifest; no level-schema change | SR-K2, SR-K3 | 3, 4 | V-9 |
| G-05 (open, Phase 01) | — | — | Not touched; `MaxSteps` stays 200 |

### 5.5 Scheduled review findings (round 3, NON_BLOCKING)

These add scenarios the task already requires; they do not change the task.

| Finding | Scenario | Chunk | Rule / V row |
| --- | --- | --- | --- |
| **P2-DSR-12** | The drift guard refuses a tree with **more than 15 IDs in `order.txt`** (and the tree check reports 16 listed IDs) | 4 (tree check, 16 listed IDs) and **17** (guard) | SR-K2, SR-F5, SR-F6; V-9, V-11 |
| **P2-DSR-13** | Database rejects `progress.best_blocks` = 0, `progress.star` = 2, `levels.position` = 0, and a duplicate `levels (id, version)` | **8** | SR-S2; V-3 |
| P2-DSR-14 | ADR 0002 Appendix A "Not reproduced" line versus task §12 / Appendix C (scan re-run) | — (documentation only) | Carried as K-12; not fixed here (task §5) |

### 5.6 Task Appendix A dispositions

| Item | Disposition (task) | Impl | Proof |
| --- | --- | --- | --- |
| DR-02-1 (G-10) | Mounted directory, live import, restart (D-17) | 14–17 | 18 (V-17), 19 (V-12) |
| DR-02-2 | One file per version; two-way refusal; never delete (D-18) | 7, 15, 17 | 15, 17 |
| DR-02-3 | Exact driver and module set (approved) | 6 | 6 (V-1) |
| DR-02-4 | Stable keys; final lists before acceptance | 10 | 10 (V-4); lists are OQ-02-1 |
| L-03 | Per-pathway manifest, no schema change | 3, 4 | 3, 4 (V-9) |
| L-06 | Unkeyed hash | 9 | 11 (V-5) |
| A-01 | Allowlist replaces the module test; rules isolation kept | 1, 6 | 1, 6 (V-1) |
| A-02 | Two-way reading (D-03 literal) | 17 | 17 (V-11) |
| A-03 | One shared check implementation | 2, 4, 14 | 18 (V-9 parity) |
| A-04 | Position from the manifest, updatable by the import | 15 | 15 (V-10) |
| A-05 | Directory volume; WAL siblings | 6 | 19 (V-12) |
| A-06 | Write lock at begin; busy timeout; import migrates | 6, 7, 14 | 7 (V-2), 14 (V-10), 19 (V-12) |
| R2-01 | Shared checks move to `internal/levelset` | 2 | 2 (V-9) |
| R2-02 | Manifest is plain text | 3 | 3 (V-9) |
| R2-03 | Guard compares columns and positions; `levels/** -text` | 4, 17 | 17 (V-11), 20 (V-15) |
| R2-04 | First start needs the import; no auto-import | 14, 17 | 18 (V-17) |
| R2-05 | `retired.txt`; every file's ID accounted for | 3, 4, 15 | 4 (V-9), 15 (V-10) |
| R2-06 | SQLite files ignored by git | 4 | 20 (V-15) |
| Plan 02 `order`, `created_at` | `position` used; no `created_at` on `levels` | 7 | 8 (V-14) |

**Unmapped items:** none. 61 SR rules, 10 invariants, 21 V items (V-1..V-20 mandatory, V-21 optional), 19 Appendix A rows and the decision rows above are all mapped.

## 6. Decisions and Assumptions

Every item below is Level 1 unless marked otherwise. The executor confirms or changes it and **records the choice and its reason** in the chunk report and the completion report (task §11 item 4). Names in this plan are `PROPOSED` placeholders.

| Item | Category | Source / authorization | Proposed choice | Consequence / validation |
| --- | --- | --- | --- | --- |
| DA-1 Package and command names | Level 1 | ADR 0002 §3.4; task §4 | `internal/levelset`, `internal/store`, `cmd/levelimport` | Confirm in Chunk 0 |
| DA-2 `levelset` API shape | Level 1 | SR-K1, SR-K5, SR-F6 | Structured findings (path, reason; warnings separate), produced in a deterministic order. Three entry points: per-file and set checks (moved code); full tree check (file + set + SR-K2 + SR-K3) used by levelcheck tree mode **and** the import; structural-only tree check (SR-K2 plus `ParseLevel`, no replay, no SR-K3) used by the guard. File collection and text formatting stay in `cmd/levelcheck` | Parity (SR-K5) is then structural, not textual. Chunk 18 proves it |
| DA-3 Tree-mode argument form | Level 1 | SR-K4 | A flag form, for example `levelcheck -tree <dir>`, that cannot be read as a path | Chunk 5. A file or directory literally named like the flag must still be reachable (for example after `--`), or the choice is recorded |
| DA-4 `cmd/levelimport` arguments | Level 1 | ADR 0002 §3.6 | `levelimport <levels-dir> <database-file>` | Chunk 16 |
| DA-5 Allowlist mechanism | Level 1 (stdlib only) | SR-D2; ADR 0002 §3.3 | (a) read the require set with `go mod edit -json` run at the module root (offline), compare path and version with the list in the test; (b) find the root with `go list -m -f '{{.Dir}}'` (or `go env GOMOD`) and run `go list -deps -f '<module path> <standard>…' ./...` there. Comparison logic in pure functions | **Negative tests must not need the network** (K-4): use synthetic `go.mod` JSON and synthetic package rows, or temporary modules whose requirements point at local directories through `replace`, run with `GOPROXY=off` and `GOFLAGS=-mod=mod` set **only inside the temporary module's command environment** |
| DA-6 Driver-import check (SR-D4) | Level 1 | SR-D4; V-1 | Pure function over `go list -f '{{.ImportPath}} {{join .Imports " "}}' ./...` rows from the module root; only the store package may import `modernc.org/sqlite` (or any `modernc.org/sqlite/...` package); synthetic negative row | Chunk 6 |
| DA-7 Connection settings | Level 1 (record values) | SR-M4; ADR 0002 §3.9, Appendix A | DSN with `_pragma=foreign_keys(1)`, `_pragma=journal_mode(WAL)`, `_pragma=busy_timeout(<ms>)` and `_txlock=immediate` (the form observed in Appendix A). Busy timeout (for example 5000 ms), pool size and `synchronous` (for example `NORMAL` under WAL) chosen and recorded. Never `locking_mode=EXCLUSIVE` | `_txlock=immediate` makes every `BeginTx` take the write lock: read paths should use plain queries, not transactions (K-9) |
| DA-8 File modes (SR-X3) | Level 1 | SR-X3; ADR 0002 §3.8 | Directory 0700 when created, file pre-created with `O_CREATE|O_EXCL` at 0600; an existing file or directory is left as is | Chunk 6 V-19 mode test |
| DA-9 Migration storage and naming | Level 1 | SR-M1; ADR 0002 §3.9 | `PRAGMA user_version`; files `migrations/0001_<name>.sql` embedded with `embed`; the runner takes an `fs.FS` so tests inject failing or extra migrations | Chunk 7 |
| DA-10 SQL and column types | Level 1 | SR-S1, SR-S2, SR-S4 | `definition` as `BLOB` (exact bytes); `STRICT` tables optional; partial unique index on `recovery_code_hash` where not null | Chunks 7–8 |
| DA-11 Player ID form | Level 1 (task default) | SR-P1 | 32 lowercase hex characters | Phase 03 may need another wire form; then its contract says so |
| DA-12 Recovery collision retry bound | Level 1 | SR-R4 | A small named constant (for example 5) | Chunk 10 |
| DA-13 Store error values | Level 1 | SR-P2, SR-R5 | Sentinel errors, for example `ErrNotFound`, `ErrInvalidLanguage` and **one** `ErrRecoveryFailed` returned for every recovery failure; errors never wrap or quote a plain code | Chunks 10–11; V-19 |
| DA-14 Seams | Level 1 | SR-S5; ADR 0002 §3.9 | Store options for a clock (`func() time.Time`) and a random source (`io.Reader`), defaulting to the system clock and `crypto/rand` | Chunk 10 |
| DA-15 Key lists | Owner input OQ-02-1 | SR-P5 | **Placeholder** lists in a dedicated file (for example `keys.go`), clearly marked as placeholders in a code comment and in every chunk report | Acceptance needs the final lists (§10) |
| DA-16 Optional guard replay | Optional Level 1 | INV-3; ADR 0002 §3.7, §5 | Default: not added. If added: `rules.CheckSolvable` over each stored latest row inside the guard, reported as a guard difference | Chunk 17 records the choice |
| DA-17 Optional level triggers | Optional Level 1 | INV-9; ADR 0002 §5 | Default: not added. If added: triggers refusing `DELETE` on `levels` and `UPDATE` of `id`, `version`, `pathway`, `definition`, placed in the schema migration, with a test | Chunk 8 records the choice |
| DA-18 Optional CI `go mod verify` step | Optional Level 1 | SR-X6; ADR 0002 §3.10 | Recommended: add one `run: go mod verify` step, no new action | Chunk 6 |
| DA-19 Fixture trees | Level 0/1 | task §4 item 5; SR-K6 | Mostly generated in tests (`fstest.MapFS`, or files written under `t.TempDir()`) from a level-JSON helper like `checkerLevel` in `cmd/levelcheck/check_test.go`; a small on-disk valid tree under `internal/levelset/testdata/trees/` for command tests and the parity test | Fixture names must follow `<id>.v<version>.json`; Explorer fixtures before position 9 must not allow `repeat` |
| DA-20 CRLF and non-ASCII level (V-10) | Level 1 | SR-S4; SR-X6 | Generate the file in `t.TempDir()` at test time, so no `.gitattributes` entry beyond `levels/** -text` is needed | Chunk 14 |
| DA-21 Helper process | Level 0/1 | V-2, V-12, V-19 | Re-execute the test binary (`os.Args[0]` with `-test.run=<helper test name>` and an environment marker); set the umask inside the helper (`syscall.Umask`, unix build tag, like `fifo_unix_test.go`) | Umask is process-wide, so it is never changed in the main test process |
| DA-22 Parity test location | Level 1 | SR-K5; SR-D4 | A test file in `cmd/levelcheck` that calls `runCheck` in tree mode and the store's import check stage on the same fixtures. The test imports `internal/store`, never the driver; the SR-D4 check is on non-test imports | Chunk 18. Alternative: compare at the `levelset`-findings level from a store test, if the command output is shown to be a pure rendering of those findings |
| DA-23 Go toolchain patch | Level 1 (task §2) | ADR 0002 §3.1 toolchain note | go1.27.5 if the owner grants the download (C-TOOL); otherwise go1.27.4, recorded | Recorded in Chunk 0 and the completion report |
| DA-24 `timeout-minutes` | Optional Level 1 | ADR 0002 §3.10 | Unchanged (10) unless a measured build needs more | Only with measurement |
| DA-25 README note | Optional Level 1 | task §4 item 6 | One short note in the "Development" section naming `levelcheck -tree` and `levelimport` | Chunk 16 |

**Assumptions** (to be confirmed by the executor; not product rules):
- `go mod tidy` keeps a `require` only if some package imports it (`INFERRED` from Go module behaviour). So the dependency chunk must add an importing package in the same change.
- The driver gives `-wal` and `-shm` the database file's mode (`OBSERVED` in ADR 0002 Appendix A for v1.64.0). V-19 is the proof.
- A zero-byte pre-created file is treated by SQLite as an empty database (`OBSERVED` in the Appendix A probe, which pre-created the file at 0600).

**This plan introduces no new product rule.** OQ-02-2 and OQ-02-3 are not decided.

## 7. Effort and Dependency Summary

Basis: one experienced engineer; 1 engineer-day ≈ 6 focused hours. Waits for capability grants and owner actions are excluded.

| Chunk | Goal | Depends on | Estimate (hours) | State |
| --- | --- | --- | --- | --- |
| 0 | Discovery and baseline | — | 1–2 | Not started |
| 1 | Rules-isolation test | 0 | 1.5–2.5 | Not started |
| 2 | Move the shared checks to `internal/levelset` | 1 | 2–3 | Not started |
| 3 | Manifest syntax and position rules (pure) | 2 | 3–4 | Not started |
| 4 | Tree checks over `fs.FS`; `.gitignore`, `.gitattributes` | 3 | 4–6 | Not started |
| 5 | `cmd/levelcheck` tree mode | 4 | 2–3 | Not started |
| 6 | Driver, module allowlist, store open and owner-only files | 1, 4 (+ C-DEP) | 4–6 | Not started |
| 7 | Migration runner and schema migration | 6 | 3–5 | Not started |
| 8 | Schema constraints and column set | 7 | 3–4 | Not started |
| 9 | Recovery-code primitives (pure) | 6 | 1.5–2.5 | Not started |
| 10 | Players: create, find, language, delete | 8, 9 | 3–5 | Not started |
| 11 | Recover and replace code | 10 | 3–4 | Not started |
| 12 | Progress save and list | 10 | 4–6 | Not started |
| 13 | Level reads | 8 | 2–3 | Not started |
| 14 | Import: check stage and first write | 4, 8 | 4–6 | Not started |
| 15 | Import against stored levels; source search | 14 | 4–6 | Not started |
| 16 | `cmd/levelimport` | 15 | 3–4 | Not started |
| 17 | Drift guard | 15 | 4–6 | Not started |
| 18 | Parity and first run | 5, 16, 17 | 2–3 | Not started |
| 19 | Live database and secrecy sweep | 16, 17 | 4–6 | Not started |
| 20 | Final verification, documentation and cleanup | 0–19 | 2–4 | Not started |

**Total:** 60–91 focused hours ≈ **10–15.2 engineer-days**. The sum covers each of the 21 chunks exactly once.
- Lower bound: 1+1.5+2+3+4+2+4+3+3+1.5+3+3+4+2+4+4+3+4+2+4+2 = 60.
- Upper bound: 2+2.5+3+4+6+3+6+5+4+2.5+5+4+6+3+6+6+4+6+3+6+4 = 91.

This is well above the roadmap's unvalidated 2.5–4 days. The approved contract adds work the roadmap did not size: the shared tree checks and their move, the two-way guard with structural checks, owner-only files, concurrent-migration and two-process tests, the allowlist test, and 21 verification items. The order of the chunks is the recommended order; chunks with satisfied dependencies (for example 9 and 13 after 8) may be reordered by the coordinator, recorded in the handoff.

The estimate is engineering effort. It is neither calendar time nor agent runtime.

## 8. Execution Contract

### 8.1 Resolved execution policy

| Field | Resolved value | Provenance |
| --- | --- | --- |
| Executor | `chunked-implementation` (installed), delivery-contract mode | S12 |
| Execution mode | `UNSELECTED`. The owner chooses `single-chunk` or `continuous-loop` in the execution instruction | Owner (not given) |
| Validation failed-attempt budget | **2** failed validation attempts per current-chunk issue, then stop `BLOCKED`. Finite; never reset by starting a new session | Executor default; no override given |
| Verification commands | ADR 0001 §3.2 plus the new packages, from the repository root (§8.3) | S4, S2 §9 |
| Python environment | **Not needed.** No chunk runs Python | Executor default |
| Handoff, single-chunk | `confirm_before_creating`. Always stop after the selected chunk | Executor default |
| Handoff, continuous-loop | Required after every non-final chunk; fresh session per chunk | Executor invariant |
| **Handoff and evidence location** | **Outside this repository**, at a location the owner names in the execution instruction. **Not** the executor default `docs/handoffs/`: task §11 item 6 allows only task §4 files. Handoff text is never copied into tracked files | Task §11 item 6 overrides the executor default (location only; no core-safety conflict) |
| Environment access | Local repository and local Go only. **No network**, except the scoped C-DEP grant (and C-TOOL, if given) in §8.2. No push, merge, tag, deploy or credentials | `AGENTS.md`; executor default |
| Go command environment | `GOTOOLCHAIN=local` and `GOPROXY=off` on every go command, except the Chunk 6 acquisition step | This plan (§4) |
| Shell convention | The owner's sessions route commands through an output-filtering prefix (`rtk`). Hashes, file inventories, `git status`, test counts and test-discovery evidence must be taken with **plain, unfiltered** commands (handoffs 004 and 032) | Owner practice |
| Diff base for scope audits | The HEAD recorded at Chunk 0 (not `5a5560f` if this plan has been committed since): the plan itself is outside task §4 | Plan 01 preflight finding PF-01 |

**Core safety:** fixed by the executor; no setting can change it.
- Source fidelity, compile safety, the required tests and evidence, and diff review.
- Mode boundaries and the stop/escalation rules.
- No changes to authoritative documents.
- No future-phase scaffolding (no server, no HTTP, no `levels/` content).
- Phase and chunk labels never appear in code symbols, file names or configuration.

### 8.2 Capability Readiness

| ID | Capability | Chunk(s) | Status | Evidence | Authorization source / smallest grant needed |
| --- | --- | --- | --- | --- | --- |
| C-SRC | Source access | all | ESTABLISHED | All §2 sources read at planning | Repository access |
| **C-DEP** | **Dependency acquisition:** `modernc.org/sqlite` v1.64.0 and its requirements | **6** (entry condition) | **UNAVAILABLE** (no grant) | The default module cache holds only older, **unapproved** `sqlite@v1.49.1`, `libc@v1.72.1`, `memory@v1.11.0`, `mathutil@v1.7.1` (`OBSERVED`), not the approved versions | Smallest grant: **"bounded acquisition of `modernc.org/sqlite` v1.64.0 and its requirements from `proxy.golang.org` with checksum verification against `sum.golang.org`, `GOTOOLCHAIN=local`, modifying only `go.mod` and `go.sum`, the result checked against ADR 0002 §3.1 and the Appendix A `h1:` lines"**. Owner gives it in the execution instruction. **Never** substitute a cached older version; **never** disable checksum verification. Without the grant, Chunk 6 stops `BLOCKED` before any network operation, with files unchanged and the budget untouched |
| C-TOOL | Build/runtime: Go toolchain | 0–20 | go1.27.4: **ESTABLISHED**. go1.27.5: **UNKNOWN** | `go version go1.27.4 linux/amd64` (`OBSERVED`). Task §2 asks for the newest available 1.27 patch (go1.27.5 fixes six stdlib advisories) | Either the owner grants **"download or install of the go1.27.5 toolchain from the official Go distribution, checksum-verified, outside the repository"**, or go1.27.4 is used and recorded (DA-23). Not a blocker for any chunk |
| C-VER | Local verification (`go build`, `go vet`, `gofmt`, `go test`, `go list`, `go mod verify`) | 0–20 | ESTABLISHED for 0–5; **CONDITIONAL on C-DEP** for 6–20 | Toolchain present; no services needed; tests use the real driver and temporary files (task §9) | From Chunk 6 on, the modules must be in the module cache (acquired under C-DEP). If the cache is cleared later, re-download needs the same grant |
| C-PROC | Multi-process tests (helper process re-executing the test binary) | 6, 7, 16, 19 | CONDITIONAL on C-DEP | Standard library `os/exec`; unix umask through `syscall` in a build-tagged test file | Local environment |
| C-FS | Filesystem writes | 1–20 | CONDITIONAL | — | Only task §4 files: `go.mod`, `go.sum`, `internal/rules/imports_test.go`, `internal/store/...` (code, tests, embedded migrations), `internal/levelset/...` (code, tests, `testdata`), `cmd/levelcheck/...`, `cmd/levelimport/...`, `.gitignore`, `.gitattributes`, `.github/workflows/ci.yml` (comment and optional `go mod verify` step), optional README note. Databases only under `t.TempDir()` or a scratch directory outside the repository. Authorized by task §4 **plus** a separate execution instruction |
| C-RACE | Race detector (V-21, optional) | 20 | CONDITIONAL | `CGO_ENABLED=1`, gcc on `PATH` (`OBSERVED`); not run | Local environment. If it cannot run, report V-21 as not run |
| C-GH | A green GitHub Actions run | after 20 | Owner step | — | Needs an owner-authorized push. The runner fetches modules itself; `cache: false` may stay (ADR 0002 §3.2). **Not executor work**; reported as not run |
| C-SEC | Security verification | 6, 20 | CONDITIONAL on C-DEP | — | `go mod verify` locally (and optionally in CI, no new action). A vulnerability scanner in the repository or CI is a new tool → **Level 2, not planned**. The round 3 scan of the module set is earlier evidence, not a repository check |
| C-SESS | Session capability | all | UNKNOWN (mode `UNSELECTED`) | — | `single-chunk`: one fresh session per chunk, started by the owner. `continuous-loop`: needs real fresh-session orchestration; if absent, prepare manual next-session prompts and **do not** claim isolation. The independent review after Chunk 20 runs in a separate session |

**Effect on order:** Chunks 1–5 need no dependency and can run while C-DEP is pending. Chunk 6 and everything after it depend on C-DEP. If the grant is not given at Chunk 6, the coordinator stops there; no later chunk can be pulled forward.

### 8.3 Per-chunk rules (embedded executor contract)

- Execute only after an explicit execution instruction naming this plan and the mode.
- **Before every chunk:**
  - re-read this plan, the task, ADR 0002 and the latest handoff;
  - check HEAD and the working tree with plain commands;
  - check the §2 hashes of the PRD, ADR 0001, ADR 0002, Task 01, Task 02 **and this plan**.

  Material drift in any of them means stop and revalidate (§11 K-1).
- **Single-chunk mode:** stop after the selected chunk. Ask before creating an unrequested handoff.
- **Continuous-loop mode:** one fresh session per chunk. The worker does its post-work and writes a handoff; the main agent checks the exit condition before dispatching the next chunk. Never fake fresh sessions.
- **Standard focused validation (SFV),** from the repository root, plain commands, with `GOTOOLCHAIN=local GOPROXY=off`:
  1. `test -z "$(gofmt -l .)"` (fix with `gofmt -w <changed .go files>`).
  2. `go vet ./...` exits 0.
  3. `go build ./...` exits 0.
  4. `go test -count=1 ./...` exits 0.
  5. `go run ./cmd/levelcheck internal/rules/testdata/levels/valid` exits 0 and its output is **byte-identical** to the output recorded in Chunk 0.
  6. The chunk's focused `go test -count=1 -v -run '<pattern>' <packages>` (pattern Level 1). **Inspect the `-v` output:** the expected tests ran, none was skipped, and no expected package reports `[no test files]`.
- **Standard post-work (SPW):**
  - plain `git status --short --untracked-files=all`;
  - `git diff` plus a full read of every new untracked file;
  - confirm every changed file is in the chunk's file list and inside task §4; no `internal/rules` file other than `imports_test.go` changed (SR-D5);
  - confirm every new call site has an existing symbol; no temporary stub returns a success that would be wrong;
  - no database or other artifact left in the repository tree (`git status --ignored` shows nothing new);
  - rerun SFV after any repair;
  - add the chunk's rows to the running V-20 table (SR ID → V row → test name → result);
  - risk assessment: functional, integration, validation gap, rollback note;
  - record actual commands and results (pass, fail, skip, not run).
- **Standard repair and escalation (SRE):**
  - Smallest in-scope repair, within the budget of 2 failed validation attempts.
  - Never weaken a test or an assertion, never edit a golden file by hand, never implement a later chunk to turn the report green.
  - **Stop and escalate on:** any Level 2 matter (§3); a conflict between the PRD and Task 02 or ADR 0002; a need to touch a file outside task §4; unavailable access (C-DEP); any weakened invariant; the budget exhausted.
- **Ladder changes:** if the actual repository requires a different chunk boundary, record the change and its reason in the handoff and propose it to the owner. Editing this plan needs owner authorization (it is not a task §4 file). A ladder change must preserve requirements, scope, coverage and completed evidence.
- **Rollback boundary:** each chunk's changes are self-contained new or edited files. Undo by discarding that chunk's working-tree changes only; never `reset --hard` or `clean` work the chunk did not create.
- **Statuses:** non-final chunks: `CONTINUABLE`, `BLOCKED`, `INCOMPLETE`; Chunk 20: `READY_FOR_REVIEW`, `BLOCKED`, `INCOMPLETE`.

## 9. Implementation Ladder: Phase 02 Persistence and Level Store

Every new path and symbol below is `PROPOSED` until the executor confirms it. Every chunk applies SFV, SPW and SRE (§8.3) and the mode-dependent handoff rule (§8.1: single-chunk asks first; continuous-loop writes the handoff outside the repository). Each chunk names only its own additions and triggers.

### Chunk 0: Discovery and Baseline

- **Goal:** confirm the sources, the repository state, this ladder, the toolchain and the capabilities before any code.
- **Requirements:** all (mapping only; nothing implemented).
- **Dependencies and entry conditions:** an explicit execution instruction; the execution mode chosen; the handoff location named (outside the repository); the owner's C-DEP and C-TOOL answers, if given.
- **Files to inspect:** `docs/prd.md`, Task 02, ADR 0002, ADR 0001, this plan; `cmd/levelcheck/*.go`; `internal/rules/imports_test.go`; `.gitignore`, `.gitattributes`, `.github/workflows/ci.yml`, `go.mod`.
- **Files to change:** none.
- **Tasks:**
  - [ ] Plain `git rev-parse HEAD 'HEAD^{tree}'`, `git status --short --untracked-files=all --ignored`, `git stash list`, `git ls-files | wc -l`. Record them as the **diff base** and record any pre-existing changes (not to be touched).
  - [ ] Plain `sha256sum -c` of the §2 block, plus this plan's own hash. Classify any difference per §11 K-1.
  - [ ] `go version`; `go env GOMODCACHE GOPROXY GOSUMDB CGO_ENABLED GOTOOLCHAIN`; `command -v gcc`. Record the C-TOOL decision (go1.27.4 or go1.27.5) and its reason (DA-23).
  - [ ] Record the C-DEP status: grant given or not; read-only listing of the module cache's `modernc.org` directory (expect no v1.64.0 unless acquired since).
  - [ ] Confirm `internal/store`, `internal/levelset`, `cmd/levelimport`, `levels/` and `go.sum` do not exist (or record what exists).
  - [ ] Baseline with `GOTOOLCHAIN=local GOPROXY=off`: `go build ./...`, `test -z "$(gofmt -l .)"`, `go vet ./...`, `go test -count=1 ./...`, then `go test -count=1 -v ./...` and a plain count of `--- PASS`, `--- FAIL` and `--- SKIP` lines (record the counting command; Phase 01 recorded 540 PASS at `d4217c0`, earlier evidence). Save the exact stdout and exit code of `go run ./cmd/levelcheck internal/rules/testdata/levels/valid` outside the repository as the SFV step 5 reference.
  - [ ] Confirm DA-1..DA-25 or record Level 1 adjustments (in the handoff, not in tracked files). In particular confirm DA-2 (levelset API) against `check.go` and DA-5 (offline negative tests).
  - [ ] Confirm the executor skill content still matches §8 (K-14).
- **Validation and evidence:** the outputs above; the baseline counts.
- **Compile-safe state:** no source changes.
- **Post-work:** `git status` unchanged from the start of the chunk; no file created in the repository.
- **Repair/escalation:** a failing baseline is recorded as pre-existing and reported before Chunk 1; material drift stops the run (K-1).
- **Stop condition:** state, sources, baseline and ladder are confirmed, or a concrete blocker is reported. Do not start Chunk 1.

### Chunk 1: Rules-Isolation Test

- **Goal:** enforce "storage imports the rules, never the reverse" before any new package exists.
- **Requirements:** SR-D3, INV-2; V-1 (rules-isolation part); A-01.
- **Dependencies:** Chunk 0.
- **Files to inspect:** `internal/rules/imports_test.go` (helpers, synthetic-module tests); ADR 0002 §3.3.
- **Files to change (`PROPOSED`):** `internal/rules/imports_test.go` only.
- **Symbols:** a test, for example `TestRulesPackagesImportNoOtherModulePackages`, and a pure helper that flags an import of a module package outside `<module>/internal/rules` (with a whole-segment prefix match).
- **Tasks:**
  - [ ] Pure helper over `listPackages` rows: a package under `internal/rules/...` importing `<module>/...` outside `<module>/internal/rules/...` is a violation. Match whole path segments (`internal/rulesx` is outside).
  - [ ] Real test from the rules directory (`./...` there lists the rules packages), guarded against a vacuous pass (assert the rules package was listed, as the existing tests do).
  - [ ] Negative test: a synthetic temporary module (no requirements, no network) where a `…/internal/rules` package imports `…/internal/store`; the helper reports exactly that violation.
  - [ ] Leave `TestRulesPackageHasNoForbiddenDirectImports`, `TestRulesPackageHasNoForbiddenTransitiveDependencies` and `TestModuleRequiresNoOtherModules` untouched.
- **Excluded:** the allowlist test (Chunk 6); any other file.
- **Compile-safe state:** one more passing test; no production code.
- **Validation:** SFV. Focused: `go test -count=1 -v -run 'Rules|Synthetic|Import' ./internal/rules/` shows the new test and its negative case ran and passed.
- **Repair/escalation triggers:** the synthetic module needing the network → redesign the fixture (no requirement), never set a proxy.
- **Risk/rollback:** false negatives from prefix matching; rollback: revert `imports_test.go`.
- **Stop condition:** SFV green; the new test and negative case evidenced; diff only `imports_test.go`.

### Chunk 2: Move the Shared Checks to `internal/levelset`

- **Goal:** one implementation of the per-file and set checks, callable by both commands, with **no behaviour change**.
- **Requirements:** SR-K1 (move), SR-D5, Task 01 R-K1..R-K5 preserved; V-9 (existing tests); R2-01, A-03.
- **Dependencies:** Chunk 1 (the isolation test exists before `internal/levelset` imports `internal/rules`).
- **Files to inspect:** `cmd/levelcheck/check.go`, `main.go`, all three test files.
- **Files to change (`PROPOSED`):** new `internal/levelset/check.go` (with a package comment); `cmd/levelcheck/check.go`.
- **Symbols:** in `levelset`, exported forms of the moved `checkedFile`, `checkFile`, `parseReasons`, `solvabilityReasons`, `checkSet` (DA-2 shape; names Level 1). `runCheck`, `collectPaths`, `isLevelEntry`, `dedupeByAbs` and `formatReport` stay in `cmd/levelcheck` unless the executor records a reason to move `formatReport`.
- **Tasks:**
  - [ ] Move the per-file checks (parse and validate, replay, advisory warnings) and the set check into `levelset`, taking bytes and a display path in, returning structured failures and warnings in the same order as today.
  - [ ] Make `cmd/levelcheck` call `levelset`; keep reading files and formatting the report there.
  - [ ] Run the **unchanged** `cmd/levelcheck` tests. If an edit is unavoidable, it may only be an import or package-path edit; list it. No assertion is weakened or removed.
  - [ ] Compare `go run ./cmd/levelcheck` output and exit code on `valid/`, on `invalid/`, and on both together, with the Chunk 0 recordings (record the extra two in this chunk before the change if Chunk 0 did not).
- **Excluded:** tree mode, manifest code, `fs.FS` reading (Chunks 3–5); any output-text change.
- **Compile-safe state:** behaviour-preserving refactor; `levelset` has no I/O beyond what it is given.
- **Validation:** SFV. Focused: `go test -count=1 -v ./cmd/levelcheck/` (every existing test ran and passed); output comparisons byte-identical.
- **Repair/escalation triggers:** any changed output byte or exit code → repair; needing to change a test assertion → stop and escalate (SR-K1).
- **Risk/rollback:** order of failures within a file could shift if loops are restructured; rollback: delete `internal/levelset/check.go` and revert `check.go`.
- **Stop condition:** SFV green; existing tests unchanged and passing; byte-identical output evidenced.

### Chunk 3: Manifest Syntax and Position Rules (Pure)

- **Goal:** the manifest and position rules as pure functions over text and parsed levels.
- **Requirements:** SR-K2 (manifest syntax, no ID twice within or across the manifests, ≤ 15 IDs in `order.txt`), SR-K3, SR-K6; V-9; L-03, R2-02, R2-05.
- **Dependencies:** Chunk 2.
- **Files to inspect:** `prd.md` pathway table (line 40); ADR 0002 §3.5; `go doc ./internal/rules Level`.
- **Files to change (`PROPOSED`):** `internal/levelset/manifest.go`, `internal/levelset/manifest_test.go`.
- **Symbols:** for example `ParseManifest(name string, data []byte) ([]string, []Finding)`, `CheckManifests(order, retired []string) []Finding`, `CheckPositions(pathway string, order []string, latest map[string]rules.Level) []Finding`.
- **Tasks:**
  - [ ] Manifest syntax: one ID per line, `\n` line ends, no blank line, no comment, no `\r`; record the Level 1 choice for a missing final newline. Every finding names the manifest path and line.
  - [ ] Duplicates within `order.txt`, within `retired.txt` and across both; more than 15 IDs in `order.txt`.
  - [ ] Position rules on the **latest version** of each listed ID: Explorer `repeat` not before 9; Builder `repeat` not before 4; Builder `nesting_allowed` not before 9. No rule that a level at or after the point must allow the block (OQ-02-3).
  - [ ] Table-driven tests without files: each syntax error; duplicates; 15 and **16** listed IDs; positions 3/4/5 for Builder `repeat`, 8/9/10 for Explorer `repeat` and Builder nesting; an older version that violates while the latest does not (passes), and the reverse (fails); deterministic finding order.
- **Excluded:** reading files; "exactly 15 per pathway" (Phase 06/07).
- **Compile-safe state:** new pure functions, not yet called by a command.
- **Validation:** SFV. Focused: `go test -count=1 -v ./internal/levelset/ -run 'Manifest|Position'`.
- **Repair/escalation triggers:** any temptation to enforce the stronger reading or a count of exactly 15 → stop (Level 2 / out of scope).
- **Risk/rollback:** off-by-one at the unlock points; rollback: delete the two files.
- **Stop condition:** SFV green; every listed case evidenced.

### Chunk 4: Tree Checks over `fs.FS`; `.gitignore` and `.gitattributes`

- **Goal:** the full tree check and the structural-only check, reading through `fs.FS`; repository attributes before any database file can exist.
- **Requirements:** SR-K2 (directory rules), SR-K5 (one entry point, DA-2), SR-K6, SR-F6 (structural entry point), SR-X6 (`.gitignore`, `.gitattributes`); V-9, V-15; R2-03, R2-05, R2-06; **P2-DSR-12** (tree side).
- **Dependencies:** Chunk 3.
- **Files to inspect:** `levelset` from Chunks 2–3; ADR 0002 §3.5, §3.7; `.gitignore`, `.gitattributes`.
- **Files to change (`PROPOSED`):** `internal/levelset/tree.go`, `internal/levelset/tree_test.go`, optional on-disk fixtures under `internal/levelset/testdata/trees/` (DA-19), `.gitignore`, `.gitattributes`. Five paths; justified because the two repository files are one-line, test-free edits that must land before Chunk 6, and the fixtures are test data.
- **Symbols:** for example `CheckTree(fsys fs.FS) (Report, error)` (file + set + SR-K2 + SR-K3; the import and levelcheck tree mode use it) and `CheckTreeStructure(fsys fs.FS) (Report, error)` (SR-K2 plus `rules.ParseLevel`, no replay, no SR-K3; the guard uses it). A distinct "no level file" result for SR-K4's usage error.
- **Tasks:**
  - [ ] Walk the tree root: allowed entries are the pathway directories `explorer/` and `builder/`; inside, `order.txt`, `retired.txt` and `<id>.v<version>.json`. Any other entry (hidden files, `lost+found`, nested directories, editor backups) is a finding with its path.
  - [ ] File name equals the `id` and `version` inside; `pathway` equals the directory; `order.txt` present in each pathway directory with level files; every listed ID has a file; every file's ID is in exactly one manifest.
  - [ ] Full check: per-file checks (Chunk 2) and the set check on all files, manifests (Chunk 3), positions on the latest versions. Structural check: same minus replay, advisory search and positions; a file failing `ParseLevel` is a structural finding.
  - [ ] Deterministic order of all findings (for example sorted by path, then by rule order).
  - [ ] Tests over `fstest.MapFS`, with level JSON generated by a test helper (DA-19): a valid two-pathway tree; each SR-K2 failure alone; **16 IDs in `order.txt`** with a file each; a retired ID; manifest syntax errors; an unknown entry; an empty tree (no level file); the structural check ignores an unsolvable level and a position violation but reports an unparseable file.
  - [ ] `.gitignore`: add `*.db`, `*.db-wal`, `*.db-shm`, `*.sqlite`, `*.sqlite3`. `.gitattributes`: add `levels/** -text`. Keep the existing lines.
- **Excluded:** the command flag (Chunk 5); any database code.
- **Compile-safe state:** new functions, not yet called by a command.
- **Validation:** SFV. Focused: `go test -count=1 -v ./internal/levelset/`. Recorded review of the two repository files (V-15 part). `git check-attr text levels/explorer/a.v1.json` shows `unset` (record).
- **Repair/escalation triggers:** a needed `.gitattributes` entry beyond `levels/** -text` → do not add; generate the fixture at test time instead (DA-20).
- **Risk/rollback:** `fs.FS` path forms (forward slashes) versus display paths; rollback: revert the five paths.
- **Stop condition:** SFV green; every SR-K2 kind and the 16-ID case evidenced; repository lines present.

### Chunk 5: `cmd/levelcheck` Tree Mode

- **Goal:** CI and operators can check a whole level tree with the shared code.
- **Requirements:** SR-K4, SR-K1 (preservation of the directory form); V-9.
- **Dependencies:** Chunk 4.
- **Files to inspect:** `cmd/levelcheck/check.go`, `check_test.go`; Task 01 R-K3, R-K4.
- **Files to change (`PROPOSED`):** `cmd/levelcheck/check.go` (or a new `cmd/levelcheck/tree.go`), new `cmd/levelcheck/tree_test.go`.
- **Tasks:**
  - [ ] Add the DA-3 argument form; pass `os.DirFS(dir)` to `CheckTree`; render findings in the existing `FAIL`/`WARN`/summary style (exact text Level 1, recorded).
  - [ ] Exit 0 with no failure (warnings allowed), 1 with any failure, 2 for a usage error, including a tree with no level file and a missing directory.
  - [ ] Tests (trees written under `t.TempDir()` or the on-disk fixture tree): exit 0 with a warning only; exit 1 with a failure; exit 2 for an empty tree and a bad flag use; the existing directory and file forms still give the recorded output.
  - [ ] Keep every existing test unchanged.
- **Excluded:** the CI step on `levels/` (Phase 06); any change to the existing output.
- **Compile-safe state:** new argument form only; old forms unchanged.
- **Validation:** SFV (step 5 output byte-identical). Focused: `go test -count=1 -v ./cmd/levelcheck/`.
- **Repair/escalation triggers:** an argument form that changes how an existing path argument is read → redesign (SR-K4).
- **Risk/rollback:** flag parsing swallowing a path beginning with `-`; rollback: revert the chunk's files.
- **Stop condition:** SFV green; exit codes evidenced; existing tests unchanged.

### Chunk 6: Driver, Module Allowlist, Store Open and Owner-Only Files (atomic)

- **Goal:** the approved driver enters the module together with its only importer, the allowlist test that admits exactly it, and the CI comment that stops being true.
- **Requirements:** SR-D1, SR-D2, SR-D4, SR-M4, SR-X3 (store side), SR-X4 (paths as arguments), SR-X6 (`ci.yml`), INV-7, INV-8; V-1, V-2 (pooled settings), V-19 (mode bits); DR-02-3, A-01, A-05, A-06.
- **Dependencies and entry conditions:**
  - Chunk 1 (the rules-isolation test exists before `internal/store` imports `internal/rules` later).
  - Chunk 4 (the `.gitignore` SQLite patterns exist before this chunk's tests can create database files).
  - **Capability C-DEP granted** with the §8.2 wording. Without it, stop `BLOCKED` before any network operation; files unchanged; budget untouched.
- **Why one larger chunk (justified):** `go mod tidy` keeps a `require` only if a package imports it, and the allowlist test must equal the approved list. Adding `go.mod`/`go.sum` without the importing store code makes `tidy` drop the driver; adding the store without replacing `TestModuleRequiresNoOtherModules` fails `go test ./...`; leaving the `ci.yml:24` comment makes it false. Owner-only file creation belongs here because this chunk's `Open` is the first code that creates database files (SR-X3).
- **Files to inspect:** ADR 0002 §3.1–§3.3, §3.8, §3.9, Appendix A; `imports_test.go:325–337`; `ci.yml:24`.
- **Files to change (`PROPOSED`):** `go.mod`, `go.sum`, `internal/rules/imports_test.go`, `internal/store/store.go`, `internal/store/store_test.go`, `internal/store/helper_unix_test.go` (helper process, DA-21), `.github/workflows/ci.yml`.
- **Symbols:** for example `store.Open(path string, opts ...Option) (*Store, error)`, `(*Store).Close() error`; the approved module list as data in `imports_test.go` with a comment pointing at ADR 0002 §3.1.
- **Tasks:**
  - [ ] Write `internal/store/store.go` importing `database/sql` and the driver (blank import) **first**, with: directory created at 0700 if missing; file pre-created with `O_CREATE|O_EXCL` at 0600 if missing; existing file or directory left unchanged; DSN per DA-7 (foreign keys, WAL, busy timeout, `_txlock=immediate`); never exclusive locking; recorded pool size and `synchronous`. No logging, no environment reads.
  - [ ] Acquisition under the C-DEP grant only: `GOTOOLCHAIN=local go get modernc.org/sqlite@v1.64.0`, then `GOTOOLCHAIN=local go mod tidy`. Checksum verification stays on. Then, with `GOPROXY=off`: `go mod verify` ("all modules verified"); the `require` block equals the ten modules and versions of ADR 0002 §3.1; all ten Appendix A `h1:` lines are present in `go.sum`; the `go` directive is still `go 1.27`; no `toolchain` line was added. Record `wc -l go.sum` (Appendix A observed 50 lines in its scratch module). Any difference → stop, Level 2 (a different set or version).
  - [ ] Replace `TestModuleRequiresNoOtherModules` with the allowlist test (DA-5): (a) require set equals the list by path **and** version; (b) from the module root, every package's module is the main module, the standard library or an approved module. Add the driver-import check (DA-6, SR-D4). Pure comparison functions with **offline** negative tests: module added, module missing, approved module at another version (a bump), a package from an unlisted module, a non-store package importing the driver.
  - [ ] Keep `TestRulesPackageHasNoForbiddenDirectImports`, `TestRulesPackageHasNoForbiddenTransitiveDependencies` and the Chunk 1 test unchanged and passing (confirm the §4 inference about `transitiveViolations`).
  - [ ] Store tests: open a database in `t.TempDir()`, force four pooled connections (for example with `SetMaxOpenConns(4)` and four held `Conn`s), each reports `foreign_keys=1`, `journal_mode=wal`, the busy timeout; a write and a read succeed. Helper process under umask 022: create the database in a missing directory and in an existing directory, write, keep a second connection open, then check that the file, `-wal`, `-shm` and the created directory have no group or other bits; an existing file's mode is not changed.
  - [ ] `ci.yml`: replace the line-24 comment (the module now has dependencies; `cache: false` kept, or recorded otherwise); optionally add a `go mod verify` step (DA-18). Nothing else changes: permissions, triggers, runner, the two pinned actions, `timeout-minutes`.
- **Excluded:** migrations, tables, any player or level code; a vulnerability scanner (Level 2); any other module.
- **Compile-safe state:** `internal/store` opens a database and does nothing else; nothing calls it yet.
- **Validation:** SFV. Focused: `go test -count=1 -v ./internal/rules/ ./internal/store/`; `go mod verify`; recorded `ci.yml` diff review (V-15 part).
- **Post-work (extra):** record package@version, source, the resulting `require` block, the `go.sum` line count, the ten `h1:` matches and `go mod verify` output.
- **Repair/escalation triggers:** `tidy` producing another set or version; a need for `GOFLAGS=-mod=mod`, `GONOSUMDB` or similar; a cached older version offered → stop (never substitute).
- **Risk/rollback:** the runner must download modules (C-GH); umask helper only on unix. Rollback: revert all seven paths together (they are one atomic change).
- **Stop condition:** SFV green with `GOPROXY=off`; allowlist and negative cases evidenced; mode bits evidenced; diff only the seven paths.

### Chunk 7: Migration Runner and Schema Migration

- **Goal:** a forward-only, concurrent-safe migration runner and the first schema.
- **Requirements:** SR-M1, SR-M2, SR-M3, SR-M5, SR-S1, SR-S2 (implementation), SR-S3 (no delete/update API), SR-L10 (no import in migrate); V-2; A-06.
- **Dependencies:** Chunk 6 (open, helper process).
- **Files to inspect:** ADR 0002 §3.8, §3.9; `prd.md` lines 112–116; task SR-S1, SR-S2.
- **Files to change (`PROPOSED`):** `internal/store/migrate.go`, `internal/store/migrations/0001_init.sql` (name Level 1), `internal/store/migrate_test.go`.
- **Tasks:**
  - [ ] Runner over an `fs.FS` (embedded by default, DA-9): in **one** write-lock-at-begin transaction, read the stored version, refuse a version newer than the highest known (error, no change), apply pending files in order, store the new version, commit. Any error rolls back and returns an error.
  - [ ] Schema: `players`, `progress`, `levels` with exactly the SR-S1 columns and the SR-S2 constraints (`CHECK`s, unique `(player_id, pathway, level_id)`, `ON DELETE CASCADE`, composite foreign key to `levels (id, version)`, primary key `(id, version)`, partial unique index on the hash).
  - [ ] Tests: empty database migrated, version read back; second run changes nothing; an injected failing migration set keeps the previous version and errors; a database with a higher version errors and is unchanged; two helper processes migrate one fresh database at the same time, repeated several times: both succeed, no "already exists" error, one set of tables.
- **Excluded:** constraint tests (Chunk 8); level triggers (DA-17, decided in Chunk 8); calling the runner from `Open` (the caller decides; Phase 03 and the import call it).
- **Compile-safe state:** schema exists; no data functions yet.
- **Validation:** SFV. Focused: `go test -count=1 -v ./internal/store/ -run 'Migrat'`.
- **Repair/escalation triggers:** a need for a migration library → Level 2, stop.
- **Risk/rollback:** concurrency test timing (K-8); rollback: revert the three files.
- **Stop condition:** SFV green; every V-2 migration scenario evidenced.

### Chunk 8: Schema Constraints and Column Set

- **Goal:** prove that the database itself enforces the SR-S2 constraints and that no extra column exists.
- **Requirements:** SR-S1, SR-S2, INV-5; V-3 (constraints), V-14; **P2-DSR-13**; plan 02 `order`/`created_at` disposition.
- **Dependencies:** Chunk 7.
- **Files to inspect:** the schema migration; task V-3, V-14.
- **Files to change (`PROPOSED`):** `internal/store/schema_test.go`; the schema migration only if a test exposes a gap (no data exists yet, so editing `0001` is safe before any release); optional triggers (DA-17).
- **Tasks:**
  - [ ] Direct-SQL negative inserts, each rejected by the database: language `fr`; pathway `x` in `levels` and in `progress`; duplicate progress row; progress for a missing level and for a missing player; duplicate recovery hash; **`best_blocks` = 0, `star` = 2, `levels.position` = 0, a duplicate `levels (id, version)`** (P2-DSR-13).
  - [ ] Positive: `position` NULL accepted; two NULL hashes accepted; deleting a player cascades to its progress with foreign keys on.
  - [ ] Exact column set of the three tables (for example from `PRAGMA table_info`) equals SR-S1; no `order`, no `created_at` on `levels`.
  - [ ] Decide DA-17 (triggers) and record it; if added, test both refusals.
- **Excluded:** store functions.
- **Validation:** SFV. Focused: `go test -count=1 -v ./internal/store/ -run 'Schema|Constraint|Column'`.
- **Repair/escalation triggers:** a needed column outside SR-S1 → Level 2, stop.
- **Risk/rollback:** SQLite type affinity accepting `'2'` for `star` unless `CHECK` is strict; rollback: revert the test and any SQL edit.
- **Stop condition:** SFV green; every constraint case evidenced.

### Chunk 9: Recovery-Code Primitives (Pure)

- **Goal:** generation, canonical entry and hashing of recovery codes, without the database.
- **Requirements:** SR-R1, SR-R2, SR-R3 (hash form); V-5 (format part); L-06.
- **Dependencies:** Chunk 6 (package exists).
- **Files to change (`PROPOSED`):** `internal/store/recovery.go`, `internal/store/recovery_test.go`.
- **Tasks:**
  - [ ] Generate six characters from the Crockford Base32 alphabet (`0-9`, letters without `I`, `L`, `O`, `U`) from an `io.Reader`, uniformly (for example 5 bits per character; record the method).
  - [ ] Canonicalize entry: upper-case, `O`→`0`, `I`/`L`→`1`; any other character outside the alphabet, or a length other than six, is "not a code". No trimming or separators.
  - [ ] Hash: hex SHA-256 of the canonical code. No salt, no secret.
  - [ ] Tests: an injected source walking the whole alphabet; every generated character in the alphabet; length 6; canonicalization table (lower case, `o`, `i`, `l`, `U`, space, length 5 and 7); hash of a known code.
- **Validation:** SFV. Focused: `go test -count=1 -v ./internal/store/ -run 'Recovery|Code'`.
- **Repair/escalation triggers:** any normalization beyond SR-R2 → stop (no new product rule).
- **Risk/rollback:** modulo bias; rollback: delete the two files.
- **Stop condition:** SFV green; format and canonical cases evidenced.

### Chunk 10: Players: Create, Find, Language, Delete

- **Goal:** the player operations with injected clock and randomness.
- **Requirements:** SR-P1..SR-P5, SR-R3 (only the hash stored), SR-R4, SR-S5, SR-X5 (error texts); V-4, V-6, V-8, V-5 (collisions), V-19 (error texts); D-11, D-19, DR-02-4.
- **Dependencies:** Chunks 8, 9.
- **Files to change (`PROPOSED`):** `internal/store/players.go`, `internal/store/keys.go` (placeholder lists, DA-15), `internal/store/players_test.go`. Three files; `keys.go` is data only.
- **Tasks:**
  - [ ] Store options for clock and random source (DA-14).
  - [ ] `CreatePlayer(language)`: language empty → `id`; `id`/`en` accepted; else an error and nothing written. 128-bit ID as 32 lowercase hex; nickname and avatar keys from the lists with the injected source; a recovery code (Chunk 9) whose hash is stored; on a hash collision draw again up to the DA-12 bound; exhaustion returns an error with the database unchanged. Returns the player and the plain code once.
  - [ ] `FindPlayer(id)` with a distinct not-found error. `SetLanguage(id, lang)` for `id`/`en` only; unknown player not found. **No** function that sets or accepts a nickname or avatar.
  - [ ] `DeletePlayer(id)`: one transaction removing the player and its progress; reports not-found for an unknown ID.
  - [ ] Tests: many creations with a source covering every key; unique IDs; `created_at` equals the injected clock; empty, `en` and `fr` language; find unknown; set language `id`, `en`, `fr`, unknown player; forced collision redraws; always-colliding source errors with a full-dump-equal database; delete with progress rows inserted by test SQL (and a level row) leaves zero rows for the player and keeps another player; no error text contains the generated plain code.
- **Excluded:** recover and replace (Chunk 11); progress API (Chunk 12).
- **Validation:** SFV. Focused: `go test -count=1 -v ./internal/store/ -run 'Player|Language|Delete|Collision'`.
- **Post-work (extra):** report the key-list status as **placeholder**.
- **Repair/escalation triggers:** a caller-supplied nickname or avatar path appearing → remove (SR-P3); a need for a keyed hash → Level 2.
- **Risk/rollback:** retry loop correctness; rollback: revert the three files.
- **Stop condition:** SFV green; V-4, V-6, V-8 (first part), collision cases evidenced.

### Chunk 11: Recover and Replace Code

- **Goal:** single-use recovery with one failure response, and code replacement.
- **Requirements:** SR-R2 (entry), SR-R3 (dump), SR-R5, SR-R6, SR-X5; V-5, V-19 (error texts); D-05, D-06.
- **Dependencies:** Chunk 10.
- **Files to change (`PROPOSED`):** `internal/store/players.go` (or `internal/store/recover.go`), `internal/store/recover_test.go`.
- **Tasks:**
  - [ ] `RecoverPlayer(code)`: canonicalize; a malformed code returns the shared error without a query; otherwise find and clear the hash in **one** atomic statement or immediate transaction; return the player ID unchanged.
  - [ ] `ReplaceRecoveryCode(id)`: new code (with the collision retry), hash replaced, plain code returned once; unknown player not found.
  - [ ] Tests: correct code with lower-case `o`, `i`, `l` succeeds; used, replaced, unknown and malformed codes all return the **same error value** (`errors.Is` and identical text); old code after replace is not found; two concurrent recoveries with one code: exactly one success; a dump of every column of every row contains no plain code (generated or entered); error texts never contain the code.
- **Validation:** SFV. Focused: `go test -count=1 -v ./internal/store/ -run 'Recover|Replace'`.
- **Repair/escalation triggers:** any way to distinguish failure kinds → repair; rotating the player ID → out of scope (accepted PRD risk).
- **Risk/rollback:** a read-then-update race; rollback: revert the chunk's files.
- **Stop condition:** SFV green; every V-5 recovery case evidenced.

### Chunk 12: Progress Save and List

- **Goal:** best-result recording exactly per D-04 / FR-13.
- **Requirements:** SR-G1..SR-G7, SR-S5, SR-P4 (second proof), INV-1; V-7, V-8; D-04.
- **Dependencies:** Chunk 10.
- **Files to change (`PROPOSED`):** `internal/store/progress.go`, `internal/store/progress_test.go`.
- **Tasks:**
  - [ ] `SaveResult(playerID, levelID, levelVersion, blocks, star)`: `blocks` ≥ 1; level `(id, version)` and player must exist, else an error and nothing written; pathway from the level row; one immediate transaction applying SR-G2..SR-G5; no rules call, no outcome computation.
  - [ ] `ListProgress(playerID, pathway optional)`.
  - [ ] Tests (levels inserted by test SQL): the task §7 matrix (first solve, fewer, more, equal, star kept, newer version replaces with earlier star and `solved_at`, older version ignored, unknown level, unknown player, pathway from the row); list all and by pathway, never another player's rows; concurrent saves for one player and level never leave a worse result than the best input for that version; delete after saved progress leaves zero rows (V-8 again).
- **Validation:** SFV. Focused: `go test -count=1 -v ./internal/store/ -run 'Progress|Save'`.
- **Repair/escalation triggers:** an ambiguity in the D-04 matrix not settled by SR-G → stop (no new product rule).
- **Risk/rollback:** star OR under concurrency; rollback: revert the two files.
- **Stop condition:** SFV green; full matrix evidenced.

### Chunk 13: Level Reads

- **Goal:** server-internal level reads from the database only.
- **Requirements:** SR-F3, INV-4; V-13; D-02.
- **Dependencies:** Chunk 8.
- **Files to change (`PROPOSED`):** `internal/store/levels.go`, `internal/store/levels_test.go`.
- **Tasks:**
  - [ ] `PathwayLevels(pathway)`: latest version of each ID with a non-NULL position, ordered by position. `LevelByID(id)`: latest version or not-found. `LevelByIDVersion(id, version)`. Each returns a `rules.Level` parsed from the stored bytes with `rules.ParseLevel`. Doc comments state the result includes the solution and is server-internal (Phase 03 uses `rules.ToClient`).
  - [ ] Tests (rows inserted by test SQL with valid level bytes): order and latest versions; a retired (NULL) level absent from the list but readable by ID; not-found; reads after the tree directory is deleted.
- **Validation:** SFV. Focused: `go test -count=1 -v ./internal/store/ -run 'Level'`.
- **Repair/escalation triggers:** a need to decide whether a retired level is fetchable → Phase 03, not here.
- **Risk/rollback:** "latest" query with mixed positions; rollback: revert the two files.
- **Stop condition:** SFV green; V-13 evidenced.

### Chunk 14: Import: Check Stage and First Write

- **Goal:** a checked, all-or-nothing import into an empty or fresh database.
- **Requirements:** SR-L1 (check first), SR-L2, SR-L5, SR-L8, SR-S4, SR-K1 (import side), SR-K5 (same entry point), SR-X1 (immediate transaction), INV-3; V-10; D-03, D-17, R2-04.
- **Dependencies:** Chunks 4, 8.
- **Files to change (`PROPOSED`):** `internal/store/import.go`, `internal/store/import_test.go`.
- **Tasks:**
  - [ ] `Import(fsys fs.FS)`: migrate with the same runner (SR-L8; newer schema refused); run `levelset.CheckTree` (the same function as levelcheck tree mode); any failure → return every failure and write nothing; then one immediate transaction inserting every `(id, version)` row with the exact file bytes and the manifest position (NULL for retired); a test-only failure-injection seam midway; rollback on any error.
  - [ ] Return a structured report (level `id`, `version`, SHA-256 of the bytes; summary). Text and printing are the command's job.
  - [ ] Tests: good tree imported; bad, unsolvable and duplicate levels, name/field mismatch, manifest error, unlisted ID → nothing written (full dump equal); an error injected midway → dump equal; a database with a newer schema → refused, unchanged; a level file with CRLF line ends and non-ASCII bytes, generated in `t.TempDir()` (DA-20), stored and read back byte-identical.
- **Excluded:** rules involving stored rows (Chunk 15); the command (Chunk 16); auto-import anywhere (SR-L10).
- **Validation:** SFV. Focused: `go test -count=1 -v ./internal/store/ -run 'Import'`.
- **Repair/escalation triggers:** a check that only the import runs on file content (would break parity) → move it to `levelset` or stop.
- **Risk/rollback:** partial state on injected failure; rollback: revert the two files.
- **Stop condition:** SFV green; listed V-10 cases evidenced.

### Chunk 15: Import Against Stored Levels; Source Search

- **Goal:** the database-state rules of the import and the proof that levels are never deleted or rewritten.
- **Requirements:** SR-L3, SR-L4, SR-L5, SR-L6, SR-L7, SR-L9 (report data), SR-S3, INV-9; V-10, V-3 (source search); D-18, A-04, R2-05.
- **Dependencies:** Chunk 14.
- **Files to change (`PROPOSED`):** `internal/store/import.go`, `internal/store/import_existing_test.go`, `internal/store/source_test.go`. Three files; the source search is a test-only file.
- **Tasks:**
  - [ ] Before writing, compare with stored rows: same bytes → no change; different bytes under a stored `(id, version)` → reject the whole import; pathway change for an ID → reject; a new version not higher than the stored maximum → reject; any stored `(id, version)` without a file → reject. Each rejection names the level and the reason.
  - [ ] Update `position` (and only `position`) for every version row of each listed ID; NULL for retired; report each change old → new.
  - [ ] Tests: each rejection with a dump-equal database; the same tree twice → no row changed, report says so; reorder and retire → positions updated and reported; no row ever deleted.
  - [ ] Source search test (V-3): the store's non-test `.go` and `.sql` files contain no `DELETE` on `levels` and no `UPDATE` of `levels` other than the import's `position` update (and triggers, if DA-17 added them, are refusals). Record the search patterns.
- **Validation:** SFV. Focused: `go test -count=1 -v ./internal/store/ -run 'Import|Source'`.
- **Repair/escalation triggers:** any path that deletes or rewrites a level row → stop (Level 2).
- **Risk/rollback:** report order; rollback: revert the chunk's files.
- **Stop condition:** SFV green; V-10 database-state cases and V-3 search evidenced.

### Chunk 16: `cmd/levelimport`

- **Goal:** the operator command for the import, including the fresh-volume path.
- **Requirements:** SR-L1, SR-L8, SR-L9, SR-X3 (command fresh path), SR-X4; V-10 (report, exit codes), V-19 (fresh-path modes, source search); D-17.
- **Dependencies:** Chunk 15.
- **Files to change (`PROPOSED`):** `cmd/levelimport/main.go`, `cmd/levelimport/import.go` (`runImport(args, stdout, stderr) int`), `cmd/levelimport/import_test.go`; optional README note (DA-25). Three code files; the README note is one optional line set.
- **Tasks:**
  - [ ] Arguments per DA-4; open (pre-creating owner-only files), migrate, import, print the report (each level's `id`, `version`, SHA-256; position changes; summary); no personal data in output.
  - [ ] Exit 0 on success including no change; 1 on a check or import failure (every failure listed); 2 on a usage error.
  - [ ] Tests: good tree → 0 and the report; repeat → 0 and "no change"; failing tree → 1, every failure listed, database unchanged; usage errors → 2; fresh path in a missing directory and in an existing directory under umask 022 (helper process) → owner-only file, directory, `-wal`, `-shm`.
  - [ ] Source search (V-19): no `os.Getenv`, `os.Environ` or `.env` in `cmd/levelimport` and the store's non-test code.
  - [ ] Optional: README "Development" note naming the two commands (no other README change).
- **Excluded:** import at server start; Docker and runbook (Phase 07).
- **Validation:** SFV. Focused: `go test -count=1 -v ./cmd/levelimport/`; `go run ./cmd/levelimport <fixture-tree> <scratch-dir>/x.db` with the database outside the repository (record output).
- **Repair/escalation triggers:** a need for configuration files or environment variables → stop (Phase 03 owns configuration).
- **Risk/rollback:** the driver linked into the command only through `internal/store` (SR-D4 check reruns); rollback: delete `cmd/levelimport` and the README note.
- **Stop condition:** SFV green; exit codes, report and fresh-path modes evidenced.

### Chunk 17: Drift Guard

- **Goal:** the startup comparison that refuses on any difference, in both directions.
- **Requirements:** SR-F1, SR-F2, SR-F4, SR-F5, SR-F6, SR-L10, INV-3; V-11; **P2-DSR-12**; D-03, D-18, A-02, R2-03.
- **Dependencies:** Chunk 15 (import fixtures), Chunk 4 (structural check).
- **Files to change (`PROPOSED`):** `internal/store/guard.go`, `internal/store/guard_test.go`.
- **Tasks:**
  - [ ] `CheckDrift(fsys fs.FS) error`: run `levelset.CheckTreeStructure`; then compare every stored row with the tree: (1) bytes differ; (2) stored row without file; (3) file without row; (4) `id`/`version`/`pathway` column differs from the re-parsed definition; (5) `position` differs from the manifest (NULL for retired); (6) stored definition fails `rules.ParseLevel`. Return one error listing every structural failure and difference in a deterministic order, or nil. Read-only: no writes, no import.
  - [ ] Decide DA-16 (optional replay) and record it.
  - [ ] Tests: after an import the guard passes; each of the six differences alone, created by direct SQL or by editing the tree; several at once (listed in a stable order); each SR-F6 structural failure: missing `order.txt`, malformed manifest, a manifest line appended for a non-existent ID, an ID with a file but unlisted, name and content disagree, an unparseable directory file, a `pathway` differing from its directory, an unexpected entry, an ID listed twice, and **more than 15 IDs in `order.txt`** (P2-DSR-12; see K-7); a full dump before and after every guard run is equal.
- **Validation:** SFV. Focused: `go test -count=1 -v ./internal/store/ -run 'Drift|Guard'`.
- **Repair/escalation triggers:** a difference kind that cannot be produced alone → assert its presence in the listed set and record why (K-7), never drop the case.
- **Risk/rollback:** deterministic ordering across structural and row differences; rollback: revert the two files.
- **Stop condition:** SFV green; every V-11 case evidenced.

### Chunk 18: Parity and First Run

- **Goal:** prove the two D-17 properties that need both sides: CI and import agree; a fresh volume needs the import.
- **Requirements:** SR-K5, SR-X2, SR-L10; V-9 (parity), V-17; A-03, R2-04.
- **Dependencies:** Chunks 5, 16, 17.
- **Files to change (`PROPOSED`):** `cmd/levelcheck/parity_test.go` (DA-22), `internal/store/firstrun_test.go`.
- **Tasks:**
  - [ ] Parity: for the valid tree and every failing tree fixture, the failure set (path and reason) from levelcheck tree mode equals the failure set from the import's check stage into an empty database. Database-state rejections (SR-L3, SR-L6, SR-L8) are outside the parity.
  - [ ] First run: empty database and a non-empty tree → guard refuses; open, migrate and guard leave `levels` empty (no auto-import); import; guard passes.
- **Validation:** SFV. Focused: `go test -count=1 -v ./cmd/levelcheck/ -run Parity` and `./internal/store/ -run FirstRun`. The SR-D4 check still passes (the test imports `internal/store`, never the driver).
- **Repair/escalation triggers:** a parity difference → fix the shared path in `levelset`, never special-case one side.
- **Risk/rollback:** test-only chunk; rollback: delete the two files.
- **Stop condition:** SFV green; parity and V-17 evidenced.

### Chunk 19: Live Database and Secrecy Sweep

- **Goal:** prove the import against a live database and the no-logging and no-secret properties across the whole store.
- **Requirements:** SR-X1, SR-M5 (rerun with the import), SR-X3, SR-X4, SR-X5, SR-R3; V-12, V-2 (rerun), V-19; A-05, A-06.
- **Dependencies:** Chunks 16, 17.
- **Files to change (`PROPOSED`):** `internal/store/live_test.go`, `internal/store/secrecy_test.go`.
- **Tasks:**
  - [ ] Two processes: a helper holds a write transaction while the import runs; the import waits and succeeds after release, or fails with the clear busy message after the (test-shortened) busy timeout; a second connection reads and writes during the import; reads never fail; `-wal` and `-shm` exist beside the file; an integrity check (`PRAGMA integrity_check`) passes afterwards.
  - [ ] Concurrent migration rerun: the import and an open-and-migrate started together on a fresh database, repeated.
  - [ ] Secrecy: capture the standard logger, `slog` default and the process's standard output and error (in a helper process) during every store call, including forced error paths with a plain code in play (unknown, used, malformed code; exhausted collision retries; a failed migration; a rejected import; a closed database): nothing written; no error text contains a plain code.
  - [ ] Source search of the store's non-test code: `log`, `log/slog`, `fmt.Print`, `os.Stdout`, `os.Stderr`, `os.Getenv`, `os.Environ`, `.env`; each match explained or none.
- **Validation:** SFV. Focused: `go test -count=1 -v ./internal/store/ -run 'Live|Secrecy|Concurrent'`. Run the live test several times (record count) to check for flakiness.
- **Repair/escalation triggers:** a timing-dependent failure → widen the test's timing margins, never remove an assertion; persistent flakiness → stop and report (K-8).
- **Risk/rollback:** test-only chunk; rollback: delete the two files.
- **Stop condition:** SFV green; V-12 and V-19 evidenced.

### Chunk 20: Final Verification, Documentation and Cleanup

- **Goal:** verify the whole scope and report. **No new features.**
- **Requirements:** all mandatory items (V-1..V-20), V-21 (optional), INV-1..INV-10, task §11.
- **Dependencies and entry conditions:** Chunks 0–19 meet their exit conditions.
- **Tasks:**
  - [ ] Plain identity checks: HEAD, `git status --short --untracked-files=all --ignored`, and `sha256sum -c` of the PRD, ADRs, tasks, plan 01, this plan, roadmap plans, README (unless the optional note was added; then read its diff) and `LICENSE`.
  - [ ] V-16 from a clean state with `GOTOOLCHAIN=local GOPROXY=off`: `go build ./...`, `test -z "$(gofmt -l .)"`, `go vet ./...`, `go test -count=1 ./...`, `go run ./cmd/levelcheck internal/rules/testdata/levels/valid`. Run `go test -count=1 -v ./...` once: every expected test ran, none skipped; record the PASS count against Chunk 0.
  - [ ] V-1 rerun and `go mod verify`; the `require` block compared with ADR 0002 §3.1 once more.
  - [ ] V-15 recorded review of `ci.yml` (diff against the Chunk 0 base: comment and optional step only), `.gitignore`, `.gitattributes`.
  - [ ] V-21 (optional): `go test -race ./internal/store/...`. Pass, or report not run with the reason.
  - [ ] V-20: the complete SR → V → test → result table for all 61 rules.
  - [ ] Confirm no placeholder hides required behaviour other than the **reported** placeholder key lists; no stub; no auto-import; no logging in the store.
  - [ ] Full diff from the Chunk 0 base: every created or changed file is inside task §4 (V-18); no `internal/rules` file other than `imports_test.go`. Remove only accidental artifacts the task created (databases, binaries, `*.out`).
  - [ ] Confirm the exclusions hold (no server, HTTP, `levels/` content, Docker, other module, other action).
  - [ ] Completion report per task §11: base revision; changed files; exact working-tree state; the module set and versions as in `go.mod`; the Go version used locally (and, if a run exists, on GitHub); the **key-list status (placeholder or final)**; every Level 1 choice with its reason (§6); skipped or unverified checks (V-21 if not run, the GitHub run); deviations and limitations.
- **Validation:** as above, with actual results only.
- **Repair/escalation:** a defect found here goes to an explicit, bounded repair in the owning chunk's scope; then this gate is repeated. Do not hide feature work in cleanup.
- **Handoff:** none automatic. Return to the owner.
- **Stop condition:** exactly one of `READY_FOR_REVIEW`, `BLOCKED` or `INCOMPLETE` (task §11).

## 10. Final Acceptance and Evidence Obligations

Do not check these during planning.

- [ ] V-1 to V-20 exist and pass locally, with the actual commands and output (task §11 item 1).
- [ ] Every SR rule is implemented and mapped to at least one passing V row in the V-20 table, or the deviation is reported (item 2).
- [ ] The task Appendix A dispositions are implemented as written, or each deviation is reported (item 3; §5.6).
- [ ] Every Level 1 choice made is listed with its reason (item 4; §6).
- [ ] The report includes: base revision; changed files; exact working-tree state; the approved module set and versions as they appear in `go.mod`; the Go version used locally and, if a run exists, the one GitHub Actions used; the key-list status (final or placeholder); skipped or unverified checks (V-21, the GitHub run); deviations and limitations (item 5).
- [ ] Only task §4 files were created or changed (item 6). No handoff, evidence or database file is in the repository.
- [ ] The PRD, ADRs, tasks, plan 01, this plan, the roadmap plans and `LICENSE` are byte-identical to §2 (this plan as committed).
- [ ] **"Phase 02 done", outside the executor's authority** (task §11): the final nickname and avatar key lists (OQ-02-1) replace the placeholders; the owner pushes and the workflow passes on GitHub; an independent review in a separate session accepts the implementation.

## 11. Risks, Open Questions and Escalation

| ID | Risk or unknown | Evidence | Impact | Mitigation / decision needed | Blocking? |
| --- | --- | --- | --- | --- | --- |
| K-1 | Source drift after this plan | §2 hashes | Approval and mapping may no longer cover changed text | Check before every chunk. A change to the PRD, ADR 0001, ADR 0002, Task 01, Task 02, plan 01 or this plan → stop and revalidate. A `README.md`-only change is nonmaterial after reading it | Conditional |
| K-2 | Approved driver not in the module cache; older unapproved versions present | §8.2 C-DEP | Chunk 6 and everything after it | Owner grants the scoped acquisition; never substitute; never disable checksums | Chunk 6 only |
| K-3 | go1.27.4 has six stdlib advisories fixed in go1.27.5 | ADR 0002 §3.1 toolchain note | Local build uses a version with known stdlib issues; CI resolves its own patch | C-TOOL grant, or record go1.27.4 (DA-23); Phase 07 pins the image to ≥ go1.27.5 | No |
| K-4 | Allowlist negative tests could trigger module downloads (locally or in CI) | The existing synthetic tests build temporary modules; a temporary module requiring an unlisted module would fetch it | Network use in tests; flaky CI | DA-5: synthetic JSON and package rows, or local `replace` with `GOPROXY=off` in the temporary module's environment only | No |
| K-5 | The green GitHub run needs an owner push; the runner downloads ten modules | ADR 0002 §3.2 | Phase done waits for the owner; cold build time on the runner `UNVERIFIED` | Owner step; raise `timeout-minutes` only with a measurement (DA-24) | No (owner step) |
| K-6 | Handoffs, evidence or databases written into the repository break task §11 item 6 | §8.1 | Scope violation; a database holds player IDs | Location outside the repository; databases only in `t.TempDir()` or scratch; `.gitignore` patterns from Chunk 4 | No |
| K-7 | Some SR-F6 structural failures cannot occur without an SR-F1 difference (for example a 16th listed ID has no stored row, or a retired ID moved to line 16 changes its position) | SR-F5 "exactly that difference" | A literal "alone" test may be impossible for P2-DSR-12 and similar cases | Assert that the specific failure is present and listed, record which other differences co-occur and why; never drop the case | No |
| K-8 | Timing-dependent tests (concurrent migration, two-process import, busy timeout) | V-2, V-12 | Flaky results | Short test busy timeouts with margins; repeat runs and record the count; never remove an assertion | No |
| K-9 | `_txlock=immediate` makes every `BeginTx` take the write lock | ADR 0002 Appendix A DSN | A read inside a transaction (for example in the guard) would block or be blocked by the import | Reads use plain queries; record the choice (DA-7) | No |
| K-10 | OQ-02-1 key lists open | Task SR-P5, §11 | Acceptance blocked until final lists | Placeholders reported in every report; owner input before Phase 02 acceptance | Not for implementation; yes for "Phase 02 done" |
| K-11 | Direct database access limits (INV-3, INV-9) | ADR 0002 §5 option (a), accepted | A holder of the file can bypass the guard's replay gap and delete rows | Accepted by the owner; optional DA-16 and DA-17 hardening; Phase 07 runbook | No |
| K-12 | Carried discrepancies: **P2-DSR-14** (ADR 0002 Appendix A "Not reproduced" vs task §12 / Appendix C); ADR §3.9 "inside transactions" (plural) vs SR-M5 one transaction (SR-M5 governs); ADR §3.1 `encoding/json` vs Appendix A step 4 `encoding/json/v2` (alternative driver only); Task 02 label list lacks `REPORTED`; plan 02 line 62 `order`/`created_at`; plan 02 line 6, plan 00 §00.10 and README line 76 show G-10 open; plan 07 line 64 fresh volume; plan 00 line 10; README lines 7 and 57; "PD-001–006"; PRD line 173; PRD header date unchanged | Handoff 032 §3.1, §5; task §12; ADR 0002 §8 | None for Phase 02 behaviour | Reported, **not** fixed here (task §5) | No |
| K-13 | Driver recency (v1.64.0 released 2026-12-01) and linux/amd64-only build-module evidence | ADR 0002 §3.1 | Unknown defects; another platform may compile `go-isatty`/`go-strftime` | Accepted with the approval; tests use the real driver | No |
| K-14 | Executor compatibility recorded by content only | §1 | A future executor change | Re-read the installed executor at Chunk 0 | No |
| K-15 | Estimate far above the roadmap | §7 | Planning expectations | The roadmap is unvalidated; the owner may re-baseline | No |
| K-16 | A running server sees an import at once; whether a restart or a guard re-run is needed is undecided | ADR 0002 §5 | Phase 03/07 behaviour | Not decided here (Phase 03 and 07) | No |

**Open Level 2 items:** none blocking. Owner inputs: OQ-02-1 (before Phase 02 acceptance), OQ-02-2 (before launch, not blocking), OQ-02-3 (informational). G-05 stays open (Phase 01/06).

**Escalate** (stop the chunk and report): any Level 2 matter (§3); a conflict between the PRD and Task 02 or ADR 0002; a needed change outside task §4; unavailable access (C-DEP at Chunk 6); any weakened invariant; the failed-validation budget exhausted.

## 12. Suggested Execution Prompt

The planner does not run this prompt. Prerequisites:
1. Owner review and approval of this plan: **given** on 2026-12-12 (§1). No independent plan review was run.
2. The owner commits this plan.
3. An implementation preflight with `specification-readiness-authority` in Implementation preflight mode, on the committed Task 02, ADR 0002 and this plan, in a fresh session independent of the plan author: **done**, `PREFLIGHT_PASS` on 2026-12-12 (§13).
4. A separate execution authorization naming the mode, the handoff location and the C-DEP (and C-TOOL) decisions.

Conservative Chunk 0-only prompt (mode `single-chunk`). Continuous-loop mode must be requested explicitly, and only where real fresh-session orchestration exists.

```text
Use the chunked-implementation skill (with pre-read-discipline and rtk-command-prefix; take hashes,
inventories, git status and test-discovery evidence with plain, unfiltered commands).

Controlling plan: docs/plans/02-persistence-and-level-store.md (the only ladder for Phase 02).
Approved sources: docs/tasks/02-persistence-and-level-store.md,
docs/adr/0002-persistence-level-store-and-sqlite-driver.md,
docs/adr/0001-backend-layout-toolchain-and-ci.md, docs/prd.md.
Mode: single-chunk. Execute Chunk 0 only, then stop.
Resolved policy: plan §8.1 (failed-validation budget 2; no Python; GOTOOLCHAIN=local and GOPROXY=off;
handoffs and evidence outside the repository at <location supplied by the owner>; ask before
creating a handoff).
Capability C-DEP: <granted with the exact plan §8.2 wording | not granted>.
Capability C-TOOL: <go1.27.5 download granted | use go1.27.4 and record it>.
Do not push, commit, or create any file outside task §4.
```

## 13. Implementation Preflight Record

Recorded at the owner's request on 2026-12-12. This is a record of the verdict. It is not an execution authorization.

- **Mode and pass:** `specification-readiness-authority`, Implementation preflight, `INITIAL` pass, round 1. It ran in a fresh session, separate from the session that wrote this plan; no subagent was used.
- **Base:** `phase-02` at `4a3207bd00e12ebbd7fc1017a9654f32dae90c39`, tree `190e8129e50d8f17ab56bedd5ab1537de932275c`. Clean working tree, no stash, 68 tracked files; ahead 2 of the local `origin/phase-02` (remote not fetched, `UNVERIFIED`). `OBSERVED`.
- **Toolchain:** go1.27.4 linux/amd64; `CGO_ENABLED=1`; `GOTOOLCHAIN=auto`; gcc present. The module cache holds only older, unapproved `modernc.org` versions, not v1.64.0. `OBSERVED`.
- **Reviewed content:** the §2 hash block plus this plan at SHA-256 `5483f9edaec1ede22b8be75eed417d283af36641c17de3bc7cf16660339411b4` (946 lines) and the owner's global agent instructions. Plain `sha256sum -c` gave 28 of 28 OK, before and after the review. No drift.
- **Later change to this file:** this §13, the §1 preflight bullet and §12 item 3 were added after the preflight, to record its result. They change no rule, chunk, scope, coverage or policy. A later drift check should read that diff and classify it as record-only.

### 13.1 Gates (skill §2C)

| Gate | Status | Evidence |
| --- | --- | --- |
| Task approved (distinct from Git state) | PASS | Task 02 and ADR 0002 Status lines, this plan §1 and the owner's plan approval agree (2026-12-12) |
| Task committed | PASS | Task 02, ADR 0002 (`5a5560f`) and this plan (`4a3207b`) tracked, `git diff HEAD --` empty |
| Reviewed contract and source freshness | PASS | 28 of 28 hashes OK; HEAD unchanged |
| Base identified | PASS | `4a3207b`, clean tree |
| Complete document, including the ending | PASS | Task 02 (through Appendix C) and this plan (through §12) read in full; ADR 0002, ADR 0001 and the PRD read in full |
| Objectives and outcomes | PASS | Task §1, outcomes 1–6 |
| Scope and exclusions | PASS | Task §4, §5; this plan §3 |
| Acceptance and verification | PASS | Task §9 (V-1..V-20 mandatory, V-21 optional) and §11 |
| Architecture and security | PASS | ADR 0002 §3.1–§3.10, INV-1..INV-10 (ten-module set, driver only in `internal/store`, rules isolation, owner-only files, no logging, unkeyed hash, CI least privilege, no auto-import, levels never deleted, §5 option (a)) |
| Prior implementation dependencies | PASS | Phase 01 present by observation: `go doc ./internal/rules` API, `cmd/levelcheck` functions, fixtures (4 valid, 5 invalid, 7 golden), `ci.yml` with `contents: read` and two SHA-pinned actions |
| No blocking contradiction or missing Level 2 decision | PASS | PRD, ADRs, Task 02 and this plan agree; K-12 discrepancies are documentation-only |

### 13.2 Plan-against-contract checks

- **Coverage:** 61 SR rules, INV-1..10, V-1..V-21 and the 19 Appendix A rows mapped; chunk bodies checked for SR-D2, SR-M5, SR-K1, SR-K5, SR-L2, SR-L6, SR-F6, SR-R5, SR-X3, SR-X5; P2-DSR-12 (Chunks 4, 17) and P2-DSR-13 (Chunk 8) present. Finding PF-03.
- **Fidelity:** no new product rule, except the ordering in PF-01. Judgements:
  - **K-7:** consistent with SR-F5 as a fallback for kinds that truly cannot occur alone (PF-02).
  - **DA-22:** consistent with SR-D4, which concerns non-test imports; the `levelcheck` binary never links the driver.
  - **DA-5:** consistent with SR-D2; `GOPROXY=off` and `GOFLAGS=-mod=mod` only in a temporary module outside the repository; checksum verification untouched.
  - **DA-7 / K-9:** no conflict with SR-M5, SR-L2 or SR-X1; advisory: the guard reads in one snapshot (for example one query).
  - **Chunk 7 without migrate-at-open:** consistent with SR-L8, SR-L10 and ADR 0002 §3.4 (the caller opens, migrates, then guards).
- **Scope:** no finding. Every touched file is in task §4; handoffs and evidence outside the repository (task §11 item 6 overrides the executor default location).
- **Order and compile-safety:** no finding. Isolation test before `levelset`; behaviour-preserving move before tree mode; `.gitignore` before database files; atomic Chunk 6 justified; embed file in Chunk 7; 14 after 4 and 8; 17 after 15 and 4; 18 and 19 after both sides.
- **Executor compatibility:** no blocking finding. Chunks 0–20 consecutive, Chunk 0 discovery, final verification chunk, budget 2, mode-specific handoffs, mode `UNSELECTED`. Finding PF-05a.
- **Capability Readiness:** not blocking (planner step 5b; executor dependency-acquisition rules). C-DEP gates Chunk 6 with the §8.2 grant; C-TOOL falls back to go1.27.4, recorded; C-VER and C-PROC conditional on C-DEP; C-FS limited to task §4; C-RACE optional; C-GH owner step; C-SEC scanner is Level 2, not planned; C-SESS depends on the mode.
- **Privacy:** no finding. `git grep` for local paths and machine details finds nothing at HEAD.
- **Plan observations (§4):** confirmed at HEAD: tests reach `cmd/levelcheck` only through `runCheck`; `imports_test.go` line 113 and lines 325–337; `ci.yml:24` text; fixture counts; no SQLite pattern in `.gitignore`.

### 13.3 Non-blocking findings

Each is closed in the execution instruction. None needs another document change.

| ID | Finding | Closure |
| --- | --- | --- |
| PF-01 | Chunk 14 migrates before `levelset.CheckTree`, and Chunk 16 opens (creating the file) and migrates before importing. SR-L1 runs the checks first and writes nothing on failure; SR-L5 keeps the database identical | Run the tree checks before any migration, write or new-file creation; test that a failing tree on a fresh path or an empty database changes nothing |
| PF-02 | K-7's fallback is not needed for more than 15 IDs: 16 rows seeded by direct SQL (positions 1–16) matching 16 files give that failure alone | Chunk 17 tests it alone; the fallback stays for kinds that truly cannot occur alone, with the reason recorded |
| PF-03 | V-14 "scan stored values" has no explicit chunk | Add a stored-value scan (Chunk 10, 11 or 20) and its V-20 row |
| PF-04 | §8.3 checks this plan's hash, which §2 cannot contain | The execution instruction gives the expected hash of this plan as committed with this §13 |
| PF-05 | (a) Some chunks do not restate exclusions or the compile-safe state, and Chunk 20 has no file list; §3 and §8.3 cover them. (b) Task 02 lines 6, 8, 300, 304 and ADR 0002 lines 7, 13, 280 still say draft or uncommitted; the Status lines govern | (a) State them in each chunk report. (b) No edit (protected documents) |

### 13.4 Inputs the owner gives in the execution instruction

1. The execution mode: `single-chunk` (recommended) or `continuous-loop`.
2. The handoff and evidence location, outside this repository.
3. The C-DEP decision: the §8.2 grant before Chunk 6.
4. The C-TOOL decision: a go1.27.5 download, or go1.27.4 recorded.
5. The PF-01..PF-05 closures above.

Open owner inputs, not blocking implementation: OQ-02-1 (before Phase 02 acceptance), OQ-02-2 (before launch), OQ-02-3 (informational). Level 2 items blocking: none.

**Meaning of the verdict:** a separately authorized `chunked-implementation` run may proceed without routine permission-seeking. The verdict does not authorize edits, a push, a merge or a deployment.

**Verdict:** `PREFLIGHT_PASS`
