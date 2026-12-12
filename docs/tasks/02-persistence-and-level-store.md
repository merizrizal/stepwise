# Task 02 — Persistence and Level Store (SQLite, Level Import, Drift Guard, Shared Level Checks)

**Status:** Approved by the product owner on 2026-12-12, after the independent draft-specification re-review (round 3: `DRAFT_SPEC_READY` on rev 3) and the owner's own check, together with ADR 0002 and the PRD amendment D-17 to D-19. Approval alone authorizes no implementation: a commit comes first, then implementation preflight, then a separately authorized implementation.
**Revision:** rev 3 (2026-12-12): owner decision on direct database access (option (a), accepted as written; ADR 0002 §5) and P2-DSR-09..11 fixes from the independent draft-specification re-review, round 2 (kept outside this repository). Here: §3.2 SR-M3 wording; §3.8 SR-F6; §9 V-11, V-19, V-20; §6 INV-3, INV-9; §5; §12 and Appendix C (driver evidence reproduced, ADR 0002 Appendix A). rev 2 (2026-12-12): P2-DSR-01..08 fixes from the independent draft-specification review, round 1 (kept outside this repository). Here: §3.1 SR-D2 and §9 V-1 (allowlist by module and version, DSR-07); §3.2 SR-M5 and V-2 (concurrent migration, DSR-04); §3.6 SR-K5 and V-9 (parity limited to the shared checks, DSR-03); §3.7 SR-L4 (DSR-08); §3.8 SR-F6 and V-11 (guard on a structurally invalid directory, DSR-02); §3.9 SR-X3 and §9 V-19 (DSR-01); §6 INV-3, INV-9 and §5 (direct database access and backups, DSR-05, DSR-06); §8 (DSR-08); §9 V-4, V-5, V-7, V-10, V-19, V-20 and §11 items 2 and 5 (SR-to-evidence coverage, DSR-01); §2 and §11 (CI Go version, U-2).
**Delivery:** Phase 02 of the proposed roadmap (`docs/implementation-plan/02-persistence-and-level-store.md`). This bounded capability only.
**Product source:** Stepwise — MVP PRD v0.2 (`docs/prd.md`), including the uncommitted working-tree amendment D-17 to D-19 (hash in §12).
**Scope verdict in force:** Phase 02 `SCOPE_READY` (scope-readiness review, round 2, 2026-12-12), bound to commit `d4217c02e05020bcad1b4e289ee7c1bd131f3ebe`. That verdict authorizes only the writing of this contract and ADR 0002.
**Architecture:** `docs/adr/0001-backend-layout-toolchain-and-ci.md` (approved) as amended by `docs/adr/0002-persistence-level-store-and-sqlite-driver.md` (**draft**; the amendments take effect only when ADR 0002 is approved).
**Required previous work:** Phase 01 (accepted, merged at the basis commit). **Gates before implementation preflight** (`REQUIRED_BEFORE_PREFLIGHT`): ADR 0002 approved and committed with the exact driver and module set named; PRD D-17 to D-19 approved and committed; this contract approved and committed.

Labels: `DOCUMENTED`, `OBSERVED`, `INFERRED`, `PROPOSED (Level 1)` (this contract's engineering choice, approved with it), `UNVERIFIED`. Rule IDs `SR-…` are introduced by this contract so the verification matrix is traceable; they are not PRD identifiers.

---

## 1. Objective and observable outcomes

Add durable storage and the level pipeline around the Phase 01 rules core:

```text
levels/ tree (files + manifests) ──shared checks (same as CI)──▶ import ──one transaction──▶ levels table (versioned, raw bytes)
server start (Phase 03) ──▶ open + migrate ──▶ drift guard: database == mounted directory, both ways, or refuse
player operations ──▶ players / progress (best result, recovery code hash, language) ──▶ delete leaves no rows
```

Observable results when done:

1. A level tree is accepted or rejected by one shared check, with every failure listed. `cmd/levelcheck` and the import run the same code and give the same verdict (FR-06, D-17).
2. An import writes all levels or none; re-importing the same tree changes nothing; a stored level version is never changed or deleted (D-18).
3. A drift function refuses when the database and the directory differ in any of six ways, in either direction (D-03, D-18).
4. Players can be created, found, recovered by a single-use code, given a new code, given a language, and deleted with all progress; best results follow D-04.
5. The migration runner creates the schema once, repeats safely and refuses a failed or too-new schema.
6. The module has exactly the approved SQLite driver modules and every other third-party module still fails the allowlist test.

## 2. Prerequisites and accepted interfaces

- **Baseline:** commit `d4217c0`, branch `phase-02`. `internal/rules` exports (`OBSERVED`, `go doc ./internal/rules`): `ParseLevel`, `ParseLevelDocument`, `ParseProgram`, `ValidateProgram`, `CheckSolvable`, `CheckDuplicates`, `ToClient`, `EncodeClientLevel`, `Run`, `ComputeResult`, `CountBlocks`, `MaxSteps`, `Level`, `Program` and the error and result types. `cmd/levelcheck` exists in `package main` with `runCheck`, `collectPaths`, `isLevelEntry`, `checkFile`, `parseReasons`, `solvabilityReasons`, `checkSet` and `formatReport`. The earlier result (540 PASS at `d4217c0`) is earlier evidence, not a claim about the working tree.
- **Preserved without change:** every `internal/rules` file except the allowlist test `imports_test.go` (§3.1); the observable behaviour of `cmd/levelcheck` for every argument form it accepts today (Task 01 R-K1 to R-K5); CI permissions, triggers, runner and the two pinned actions.
- **Consumers (not built here):**
  - Phase 03 calls open, migrate, the drift guard, the player and progress operations and the level reads. It computes the unlock rule, serves the client form of a level through `rules.ToClient`, and decides whether a retired level can be fetched or run.
  - Phase 06 fills `levels/` and adds the CI step that checks it.
  - Phase 07 packages the image, the two mounts and the operator runbook.
- **Toolchain observed:** go1.27.4 (`OBSERVED`). Standard-library vulnerabilities fixed in go1.27.5 were reported by a scan in the ADR evidence; the implementer uses the newest available 1.27 patch release and records it, together with the Go version the GitHub Actions run actually used (`go-version-file: go.mod` names only `go 1.27`; the patch release it resolves was not checked) (Level 1).

## 3. Authoritative product rules and the rules this contract fixes

Approved product rules are quoted from `docs/prd.md` with their IDs. Engineering rules fixed here are `PROPOSED (Level 1)` unless a source is cited. Appendix B is the decision-fidelity table.

### 3.1 Dependencies and module approval (ADR 0001 §3.3, ADR 0002 §3.1 to §3.3)

- **SR-D1.** `go.mod` has `require` lines for **exactly** the module set and versions that ADR 0002 §3.1 lists at its approval, and no other module. `go.sum` is committed and `go mod verify` passes. The `go` directive is unchanged. If the owner names a different driver at approval, the set in ADR 0002 §3.1 governs and the implementation follows it.
- **SR-D2.** The accepted test `TestModuleRequiresNoOtherModules` (`internal/rules/imports_test.go`) is replaced by an allowlist test that (a) compares the `require` set of `go.mod` with the approved list **by module path and version** and fails on any difference: a module added, a module missing, or an approved module at another version; and (b) fails when any package of the whole module comes from a module that is not the main module, the standard library or an approved module. Check (b) runs `go list` from the **module root**, not from `internal/rules` (the existing helpers run in the test's directory, where `./...` lists only the rules packages). How the test reads `go.mod` is Level 1 but may use no third-party module. A negative test proves each failure path, including a version bump, as the existing tests do for the direct and transitive checks. The approved list is data in the test, with a comment pointing at ADR 0002 §3.1. Replacing the test must not weaken the rule "every third-party module is a Level 2 request".
- **SR-D3.** `TestRulesPackageHasNoForbiddenDirectImports` and `TestRulesPackageHasNoForbiddenTransitiveDependencies` stay and pass unchanged. A new test proves packages under `internal/rules/...` import no package of this module outside `internal/rules/...` (so storage and level-set packages cannot be imported by the rules), with a negative test.
- **SR-D4.** Only `internal/store` imports the SQLite driver. No other package, including both commands, imports it.
- **SR-D5.** No file under `internal/rules` other than `imports_test.go` is changed.

### 3.2 Schema, migrations and connection settings (FR-01, FR-03, FR-13, FR-15, data model, SP-02; ADR 0002 §3.8, §3.9)

- **SR-M1.** Migrations are forward-only SQL files embedded in the program, using the standard library only. Each is applied inside a transaction, in order. The applied schema version is stored in the database.
- **SR-M2.** Migrating an empty database applies every migration. A second run changes nothing.
- **SR-M3.** A migration that fails leaves the database at the version it had before the run (SR-M5 applies all pending migrations in one transaction) and returns an error, so the server can refuse to start. A database whose schema version is newer than the program knows returns an error and is not changed.
- **SR-M4.** Opening a database sets foreign keys on, WAL journalling and a busy timeout on **every** connection of the pool, not only the first. The locking mode is never exclusive. The busy timeout value, pool size and `synchronous` level are Level 1 and are recorded.
- **SR-M5 Concurrent migration.** The schema version is read, and the pending migrations are applied, inside one transaction that takes the write lock when it begins. Two processes that migrate one fresh database at the same time (the import and a server start) therefore leave one that migrates and one that finds the schema current; neither fails with an "already exists" error and the data stays intact.
- **SR-S1.** Tables and columns follow the PRD data model: `players` (id, nickname, avatar, recovery_code_hash, language, created_at), `progress` (player_id, pathway, level_id, level_version, best_blocks, star, solved_at), `levels` (id, version, pathway, position, definition). No other data-bearing column is added. Plan 02's `created_at` on `levels` and the name `order` are not used. Technical indexes and constraints are allowed.
- **SR-S2.** Constraints in the database, not only in code: `players.language` in (`id`, `en`); `pathway` in (`explorer`, `builder`) in `progress` and `levels`; `progress` unique on (player_id, pathway, level_id); `progress.player_id` references `players` with cascade delete; `(progress.level_id, progress.level_version)` references `levels (id, version)`; `levels` primary key (id, version); `levels.position` null or at least 1; `progress.best_blocks` at least 1; `progress.star` 0 or 1; `players.recovery_code_hash` unique when not null.
- **SR-S3.** No function of the store deletes a `levels` row or changes its `id`, `version`, `pathway` or `definition` (D-18, plan 02 assumption "a level version is immutable once stored"). The import is the only code that changes `levels.position`.
- **SR-S4.** `definition` holds the exact bytes read from the level file, with no re-encoding, so a byte comparison is meaningful.
- **SR-S5.** Timestamps come from an injected clock. The default clock is the system clock. `internal/rules` is not given a clock.

### 3.3 Players (FR-01, FR-15, D-11, D-19, SP-01, SP-02)

- **SR-P1 Create.** Generates a 128-bit ID from an injected random source (default `crypto/rand`), stored as 32 lowercase hex characters unless the Phase 03 contract needs another form. Picks the nickname key and the avatar key from the fixed key lists with the same source. Takes the language from the caller: empty means `id`, `id` and `en` are accepted, anything else is rejected and nothing is written. Returns the player (ID, keys, language) and the plain recovery code, once.
- **SR-P2 Find.** Find by ID returns a distinct not-found result for an unknown ID.
- **SR-P3 Language.** Set language accepts only `id` and `en`. The store has **no** operation that changes a nickname or an avatar, and none that takes a nickname or avatar from the caller (PRD API: "no other field can be changed"). An unknown player is not found.
- **SR-P4 Delete.** One transaction removes the player and all of that player's progress and reports whether the player existed. Other players are untouched. Deleting an unknown player is a not-found result, not a success.
- **SR-P5 Key lists.** The nickname and avatar key lists are fixed data in Go (names Level 1). Their content and size are an owner input needed **before Phase 02 acceptance** (OQ-02-1). Placeholder keys may be used in tests and during development and are reported as placeholders; acceptance needs the final lists. Every stored value is an element of its list.

### 3.4 Recovery code (FR-03, D-05, D-06; owner decision L-06, unkeyed hash)

- **SR-R1 Format.** Six characters from the Crockford Base32 alphabet (digits and letters without `I`, `L`, `O`, `U`), drawn uniformly from the injected random source.
- **SR-R2 Entry.** Entry is upper-cased, `O` is read as `0`, `I` and `L` as `1` (FR-03, D-06). A code that has a character outside the alphabet after that, or a length other than six, is treated as not found. The store does no other normalization (no trimming, no separators); the PRD states none.
- **SR-R3 Storage.** Only the SHA-256 of the canonical code, hex-encoded, is stored. The plain code is never stored in any column and never logged. No salt or server secret (a keyed hash is a Level 2 decision).
- **SR-R4 Collisions.** The hash is unique. A collision while generating draws a new code, with a small bounded retry. Exhausting the retries returns an error and changes nothing.
- **SR-R5 Recover.** Finding the player by code and clearing the hash are one atomic step (D-06: single use). An unknown, used, replaced or malformed code returns **one and the same** error value, so the caller cannot tell the cases apart. Two concurrent recoveries with one code succeed exactly once. The player ID does not change (accepted risk, PRD).
- **SR-R6 Replace.** Replacing generates a new code, stores its hash in place of the old one and returns the new plain code once; the old code stops working (D-05). An unknown player is not found.

### 3.5 Progress (FR-13, D-04)

- **SR-G1 Input.** Save takes player ID, level ID, level version, block count (at least 1) and star. The level `(id, version)` must exist in `levels` and the player must exist; otherwise an error and nothing is written. The pathway is taken from the level row, never from the caller. The store does not compute outcomes or stars: Phase 03 passes what the rules returned (INV-1).
- **SR-G2 First solve.** No row for (player, pathway, level): insert it with `solved_at` from the clock.
- **SR-G3 Same version.** `best_blocks` becomes the lower of the stored and new counts; `star` becomes stored OR new (a star once earned stays); `solved_at` and `level_version` do not change. An equal count changes nothing.
- **SR-G4 Newer version.** The new version's result replaces the record (`best_blocks` and `level_version`), even with more blocks, because the count is compared only within one version (FR-13); `star` stays stored OR new; `solved_at` does not change.
- **SR-G5 Older version.** A result for a version lower than the stored one changes nothing. `level_version` never decreases.
- **SR-G6 Never taken away.** No save removes a solve or a star. The only removal of progress is deleting the player. A save is one transaction, and concurrent saves for one player and level never leave a result worse than the best input for that version.
- **SR-G7 Read.** The store lists a player's progress rows (all, or by pathway) for Phase 03's unlock rule. The unlock rule is not computed here.

### 3.6 Level tree, manifest and shared checks (FR-05, FR-06, D-03, D-17; ADR 0002 §3.4, §3.5)

Layout, proposed in ADR 0002 §3.5: `levels/<pathway>/<id>.v<version>.json`, plus `order.txt` and an optional `retired.txt` per pathway directory. The directory is **not created with content here** (Phase 06); fixtures live under `testdata`.

- **SR-K1 One implementation.** The per-file checks (parse and validate, solvability replay, advisory warnings) and the set check (duplicates) are implemented once, in a package outside `internal/rules` (`internal/levelset`, name Level 1), and called by `cmd/levelcheck` and the import. Moving the code out of `package main` is behaviour-preserving: the existing `cmd/levelcheck` tests pass with only the import or package-path edits the move requires, no assertion is weakened or removed, and the output text and exit codes for every existing argument form are unchanged.
- **SR-K2 Tree checks.** In addition to the file checks, a level tree is checked for: `pathway` equals the pathway directory; the file name equals `<id>.v<version>.json`; `order.txt` exists in each pathway directory that has level files; `order.txt` and `retired.txt` are plain text with one level ID per line, no blank line, no comment, `\n` line ends; no ID twice in a manifest or in both; every listed ID has at least one version file in its directory; **every ID that has a file is listed in exactly one of `order.txt` or `retired.txt`**; at most 15 IDs in `order.txt`; any other entry in the tree is reported. Every failure is listed, with its path, in a deterministic order.
- **SR-K3 Position rules.** The position of a listed ID is its 1-based line number in `order.txt`. For the **latest version** of each listed ID: Explorer `repeat` is not in `allowed_blocks` before position 9; Builder `repeat` is not before 4; Builder `nesting_allowed` is not true before 9 (pathway table, `prd.md`). A level at or after an unlock point is **not** required to allow the block. "Exactly 15 per pathway" is a release check (Phase 06/07), not enforced here.
- **SR-K4 Command.** `cmd/levelcheck` gains a tree mode selected by an argument form that cannot be confused with a path (form is Level 1). Exit codes: 0 when no failure (warnings allowed), 1 when any failure, 2 for a usage error, including a tree with no level file. A directory of level files still works as before.
- **SR-K5 Parity.** For any tree, the failure set of the shared checks (the file checks, the set check and SR-K2 and SR-K3) from `cmd/levelcheck` tree mode and the failure set from the import's check stage are identical, when the import runs into an empty database. Rejections that depend on database state (SR-L3, SR-L6, SR-L8) exist only in the import and are outside the parity. A test runs both on the same fixtures.
- **SR-K6 Pure.** The position and manifest rules are pure functions of parsed levels and manifest text, so they are testable without files. File reading is done through an `fs.FS` so tests use in-memory or temporary trees.

### 3.7 Level import (FR-06, D-03, D-17, D-18; ADR 0002 §3.6)

- **SR-L1 Command.** `cmd/levelimport` imports a level tree into a database file (argument form Level 1). It runs the SR-K checks first. On any failure it writes nothing and lists every failure.
- **SR-L2 One transaction.** All checks finish before the first write. The write transaction takes the write lock when it begins. Any error, including one injected midway by a test, rolls everything back: "rejects the whole import on any failure" (FR-06, D-03).
- **SR-L3 Immutability.** A stored `(id, version)` is never changed. The same bytes again change nothing. **Different bytes under the same `(id, version)` reject the whole import.** A level ID's pathway cannot change between versions. A new version must be higher than the highest stored version of that ID. Each of these rejections names the level and the reason.
- **SR-L4 Position.** The import sets `position` from `order.txt` for every version row of each listed ID, and to NULL for a retired ID. It is the only code that changes an existing `levels` row, and `position` is the only column it changes. Every position change (old value to new value) is in the report.
- **SR-L5 Nothing partial.** After a rejected import the database content is identical to before it (tests compare a full dump of every table).
- **SR-L6 Never deletes.** An import never deletes a row. If any stored `(id, version)` has no file in the tree, the import is rejected, because the guard would refuse to start (D-18).
- **SR-L7 Repeat.** Importing the same tree twice leaves every row unchanged and the report says so.
- **SR-L8 Schema.** The import creates and migrates a missing or empty database file, applies pending forward migrations with the same runner as the server, and refuses a database whose schema is newer than it knows (SR-M3). This is the first-run path (D-17).
- **SR-L9 Report and exit codes.** The report lists each level's `id`, `version` and the SHA-256 of its bytes, then a summary. It holds no personal data. Exit 0 on success (including no change), 1 on a check or import failure, 2 on a usage error.
- **SR-L10 No auto-import.** No function that opens the database, migrates it or runs the drift guard imports levels. Importing automatically at server start would need a new owner decision (Level 2).

### 3.8 Drift guard and level reads (FR-06, D-02, D-03, D-18; ADR 0002 §3.7)

- **SR-F1 Refuse on difference.** A function takes the open database and the level directory (as an `fs.FS`) and returns an error listing **every** difference, in a deterministic order, or nil. The differences are: (1) a stored definition's bytes differ from the file for the same `(id, version)`; (2) a stored `(id, version)` has no file; (3) a file has no stored row; (4) a stored `id`, `version` or `pathway` column differs from the same value inside its definition; (5) a stored `position` differs from the manifest position of its ID (NULL for a retired ID); (6) a stored definition fails `rules.ParseLevel`.
- **SR-F2 Re-parse.** The guard always parses stored bytes with `rules.ParseLevel` and never builds a `Level` from columns.
- **SR-F3 Reads serve from the database.** The level reads (a pathway's levels, one level by ID, one level by ID and version) use only the database and never read the directory. A pathway read returns the latest version of each listed ID, ordered by position, and leaves out levels with a NULL position. A read by ID returns the latest version, or a not-found result. Each returns a `rules.Level` from re-parsed bytes. The reads are server-internal: the `Level` includes the reference solution, which is never sent to a client (FR-04, D-08); Phase 03 sends `rules.ToClient` output only.
- **SR-F4 No writes.** The guard writes nothing.
- **SR-F5 Agreement.** After a successful import of a tree, the guard on the same tree passes. For each difference kind in SR-F1 and each structural kind in SR-F6, a test that creates exactly that difference makes the guard fail.
- **SR-F6 Structure.** Before comparing, the guard also runs the structural tree checks of SR-K2 on the directory (not solvability, and not the SR-K3 position rules), including: a missing `order.txt`, a malformed `order.txt` or `retired.txt`, an ID listed twice in a manifest or in both, more than 15 IDs in `order.txt`, a manifest line with no file, a file whose ID is in no manifest, a file whose name and content disagree, a pathway that differs from its directory, and an entry that is not a level file or a manifest. A directory file that fails `rules.ParseLevel` counts as a structural failure. Any failure is refused and listed with the differences of SR-F1. An unexpected entry in the mounted directory therefore refuses the start (ADR 0002 §3.7, §6). Without this, a manifest line appended for a non-existent ID would move no position and the guard would pass while the next import fails.

### 3.9 Operations (D-17, NFR-06; ADR 0002 §3.9, §3.10)

- **SR-X1 Live database.** The import can run while another process reads and writes the same database file. The import waits for the write lock up to the busy timeout and then fails with a clear message; it does not corrupt data or hang. Proven with two processes (V-12).
- **SR-X2 Fresh volume.** On an empty database with a non-empty level tree, the guard fails until the import has run, and passes afterwards (V-17). The store exposes no auto-import (SR-L10).
- **SR-X3 Files.** A database file and its directory created by the store are readable by their owner only (Level 1 modes, such as 0600 and 0700), and so are the `-wal` and `-shm` files beside the database. The store creates the file itself with that mode before the driver opens it, because the driver otherwise uses the process umask, and this holds on the fresh-volume import path too. An existing file or directory is not changed. The database holds the player ID, which is the only credential (`prd.md` API contract; SP-02, SP-04).
- **SR-X4 Parameters.** The database path and the level directory are arguments or configuration. No secret, no `.env`, no credential is read or written.
- **SR-X5 No logging in the store.** The store returns errors and does not log. No error text contains a plain recovery code, whether generated by the store or entered by the caller. Phase 03 owns logging and SP-04.
- **SR-X6 Repository files.** `.gitignore` ignores SQLite files (`*.db`, `*.db-wal`, `*.db-shm`, `*.sqlite`, `*.sqlite3`); `.gitattributes` marks `levels/** -text`; `ci.yml` updates its line-24 comment and may add a `go mod verify` step (no new action, same permissions, triggers and pinned actions).

## 4. In-scope implementation boundary

Authorized for the future implementer, once ADR 0002, the PRD amendment and this contract are approved and committed:

1. `go.mod` and `go.sum` (SR-D1); the allowlist and import-direction tests in `internal/rules/imports_test.go` (SR-D2, SR-D3) — the only `internal/rules` file that changes.
2. `internal/store`: open and settings, migrations and embedded SQL, players, recovery, progress, level reads, import, drift guard (SR-M, SR-S, SR-P, SR-R, SR-G, SR-L, SR-F, SR-X).
3. `internal/levelset`: the shared checks moved out of `cmd/levelcheck`, the tree and manifest checks (SR-K).
4. `cmd/levelcheck`: moved checks plus tree mode (SR-K1, SR-K4); `cmd/levelimport` (SR-L).
5. Test data: fixture trees under `testdata` (valid, each invalid kind, manifests), temporary databases through `t.TempDir`, a helper process for the two-process test.
6. Repository files of SR-X6, and an optional short note in the README "Development" section for the new commands (ADR 0001 §3.2 allows this; no other README change).
7. Package, function and file names, exact SQL and the column types are Level 1 (§10).

## 5. Explicit exclusions and deferrals

| Excluded | Goes to | Reason |
| --- | --- | --- |
| HTTP handlers, routes, the server `main`, configuration loading, request limits, logs, `/healthz`, contract tests | Phase 03 | Plan 02 exclusions; Phase 03 calls the store |
| The unlock rule, `GET /levels` shape, whether a retired level can be fetched or run, the player-ID wire form | Phase 03 | Store supplies progress rows and level reads only |
| Real level content, the filled `levels/` directory, the CI step that checks `levels/`, "exactly 15 per pathway" | Phase 06 (and 07) | `levelcheck` exits 2 on a directory with no level file |
| Dockerfile, image layout, mount paths, the operator runbook, first-run steps, base-image pin | Phase 07 | ADR 0001 §6 |
| Nickname and avatar words, pictures, translation files | Phases 04 and 06 | D-19 |
| Final nickname and avatar key lists (content and size) | Owner, before Phase 02 acceptance | OQ-02-1 |
| Post-launch policy for reordering or retiring levels | Owner, before launch | OQ-02-2 |
| Automatic import at server start; a keyed recovery-code hash; any other third-party module, ORM, query builder, migration library or linter | Level 2 | ADR 0002 §4 |
| Changing the level schema (for example a `position` field) | Level 2 | `schema_version` change |
| Backup and copy handling of the database file (a copy holds every player ID, so it is as sensitive as the credentials), and the run-as user of the one-off import container (it must be the server's user, because the file and directory are owner-only) | Phase 07 runbook | ADR 0002 §6 |
| The mounted level directory holds only the checked tree (a stray entry refuses the start); the ownership and mode of an existing volume directory (the store does not change an existing mode, SR-X3) | Phase 07 runbook | ADR 0002 §6 |
| Editing `docs/prd.md`, plans, ADR 0001, README text beyond the §4 item 6 note, Task 01 | — | Source documents; discrepancies are reported (§12) |
| Push, merge, tag, release | Owner | `AGENTS.md` |

## 6. Architecture and data constraints (invariants; acceptance conditions)

- **INV-1 Server is the only judge.** The store records and returns what the rules produced. It computes no outcome and no star.
- **INV-2 Rules stay free of I/O.** `internal/rules/...` imports no I/O, clock, randomness, logging, network or database package, and no package of this module outside itself (SR-D3).
- **INV-3 Only checked levels in the database.** Every definition stored through the code of this phase passed the shared checks at import and is re-parsed at every guard run (SR-F1, SR-F2). A holder of the database file can bypass this (ADR 0002 §5): the guard re-parses but does not replay a stored solution, so a parseable but unsolvable row with a matching file would pass it. This is a stated limit, not a Phase 02 requirement to close; replaying the stored solutions in the guard is a Level 1 option (§10). The owner accepted this limit on 2026-12-12 (ADR 0002 §5, option (a)); the Level 1 option stays optional.
- **INV-4 The solution never reaches a client.** Store reads are server-internal; the client form is `rules.ToClient` (Phase 03).
- **INV-5 No personal data.** The schema's column set is exactly SR-S1; nicknames and avatars are keys from fixed lists; no column holds free text or a plain recovery code (SP-01, SP-02).
- **INV-6 Decision fidelity.** D-02 to D-06, D-11, D-17, D-18, D-19 and FR-13 are applied as worded in the PRD (Appendix B).
- **INV-7 Dependencies.** Only the approved module set (SR-D1). Every other third-party module is a Level 2 request.
- **INV-8 Least privilege in CI.** `permissions: contents: read`, two actions pinned to full SHAs, no secrets, no write permission.
- **INV-9 Levels are never deleted** (SR-S3, SR-L6) by any code of this phase. SQLite has no roles: a holder of the file can delete a level row together with its file and manifest line, which nothing detects unless progress references the row and the editing connection has foreign keys on (ADR 0002 §5). Database triggers refusing DELETE and UPDATE of a level's `id`, `version`, `pathway` or `definition` are a Level 1 option (§10). The owner accepted this limit on 2026-12-12 (ADR 0002 §5, option (a)); the Level 1 option stays optional.
- **INV-10 A Level 2 matter is reported, never decided by the implementer.**

Authorization, audit events and an actor model are `not applicable`: this phase has no HTTP layer, and the caller is Phase 03 code in the same process. The store must be safe to call concurrently (SR-G6, SR-R5) because Phase 03 serves concurrent requests.

## 7. Domain outcomes and edge cases

| Case | Required result |
| --- | --- |
| Create with language `fr` | Rejected; no row written |
| Create with empty language | Stored as `id` |
| Recover with a used, replaced, unknown or malformed code | The same error in every case |
| Recover with `o`, `i`, `l` in lower case for the right code | Succeeds (forgiving entry) |
| Two concurrent recoveries with one code | One success, one failure |
| Replace code, then use the old code | Not found |
| Save result: no row / fewer blocks / more blocks / equal blocks (same version) | Insert / lower count / unchanged / unchanged |
| Save result with a star, later without | Star stays |
| Save for a newer version after an older-version solve | Record replaced by the new version's result; earlier star and `solved_at` kept |
| Save for an older version after a newer-version solve | No change |
| Save for a level `(id, version)` that does not exist | Error; nothing written |
| Delete player | All that player's rows gone, others untouched; unknown player is not found |
| Import: bad file, unsolvable level, duplicate `(id, version)`, name/field mismatch, manifest error, unlisted ID | Nothing written; every failure listed |
| Import: same `(id, version)` with different bytes | Whole import rejected |
| Import: the same tree again | No change |
| Import: a stored version whose file is missing from the tree | Rejected |
| Import: manifest changes a position / retires an ID | Position updated or set to NULL, reported; no row deleted |
| Guard: edited database definition, edited file, extra row, extra file, edited column, edited position, unparseable definition | Refuses, listing every difference |
| Guard on an empty database with a non-empty tree | Refuses until the import has run |
| Guard on a structurally invalid directory (missing or malformed manifest, a manifest line with no file, an unlisted ID, name and content disagree) | Refuses, listing every failure |
| Two processes migrate one fresh database at once | One migrates, one finds it current; neither fails |
| Migrate twice / failed migration / database newer than the program | Second run no-op / previous version kept, error / error, unchanged |
| Import while another process writes | Waits up to the busy timeout, then succeeds or fails with a clear message |

## 8. Requirement and acceptance traceability

Dispositions: **CURRENT** (this task), **ALREADY_ACCEPTED** (Phase 01, preserved), **DEFERRED** (named phase), **OUTSIDE**, **GAP**.

| PRD item | Requirement (short) | Disposition | Acceptance evidence (§9) |
| --- | --- | --- | --- |
| Data model | Three tables | CURRENT (SR-S1, SR-S2) | V-3, V-14 |
| FR-01 | Anonymous profile, server ID, keys from fixed lists | CURRENT: store. DEFERRED (03, 04): endpoint, UI | V-4 |
| FR-02 | Profile IDs in the browser | OUTSIDE (04) | — |
| FR-03 | Recovery code, hash only, single use, forgiving entry, new code invalidates old | CURRENT: store. DEFERRED (03, 04) | V-4, V-5 |
| FR-04 | Levels are versioned JSON; solution never sent | ALREADY_ACCEPTED (format, client form). CURRENT: stored raw; reads are server-internal | V-10, V-13 |
| FR-05 | 15 levels in order, unlocked in order | CURRENT: manifest position and unlock-point rules. DEFERRED (03): unlock rule. DEFERRED (06): the 15 levels | V-9 |
| FR-06 | CI rejects failing levels; the import runs the same checks and rejects the whole import; the server refuses to start on difference | CURRENT: shared checks, import, guard. ALREADY_ACCEPTED: the checks. DEFERRED (03): the server wiring | V-9, V-10, V-11 |
| FR-13 | Best result, versions never take a solve away | CURRENT: SR-G | V-7 |
| FR-15 | Language saved with the profile | CURRENT: column, set language. DEFERRED (03, 04) | V-4, V-6 |
| SP-01 | No free-text input; nicknames from a fixed word list | CURRENT: store (SR-P3, SR-P5, INV-5). DEFERRED (04): UI | V-4, V-14 |
| SP-02 | No personal data stored | CURRENT: INV-5 | V-14 |
| SP-04 | Logs hold the anonymous player ID only | CURRENT: the store does not log (SR-X5). DEFERRED (03): logging | V-19 |
| SP-06 | Delete profile and all progress | CURRENT: SR-P4. DEFERRED (03, 04): endpoint, UI | V-8 |
| NFR-03, NFR-04 | Devices; accessibility | OUTSIDE (04, 05, 07: frontend and final check) | — |
| NFR-06 | One image; SQLite file on a mounted volume | OUTSIDE (07). CURRENT: directory-volume constraint, WAL behaviour, owner-only files | V-12, V-19 |
| NFR-07 | Levels solved in CI; GitHub Actions | ALREADY_ACCEPTED. DEFERRED (06): CI step on `levels/` | V-15 |
| D-02 | Serve levels from the database | CURRENT (SR-F3) | V-13 |
| D-03, D-17, D-18 | Import, guard, mounted directory, one file per version, two-way refusal, never delete | CURRENT | V-9 to V-12, V-17 |
| D-04 | Versions and progress | CURRENT (SR-G) | V-7 |
| D-05, D-06 | Recovery code rules | CURRENT: store (SR-R) | V-5 |
| D-11 | Language per profile | CURRENT: store | V-4, V-6 |
| D-19 | Keys for nickname and avatar | CURRENT: store; final lists before acceptance | V-4 |
| NFR-01, NFR-02, NFR-05, NFR-08, FR-07 to FR-12, FR-14 | Rules, API, logs, UI | ALREADY_ACCEPTED (01) / DEFERRED (03 to 05) | — |
| DoD item 6 | Deleting a profile removes all its rows | CURRENT (store); end-to-end in 03 | V-8 |
| G-10 | Level updates in deployment | CURRENT: decided by D-17; mechanism here, runbook in 07 | V-12, V-17 |

**GAP:** none found. OQ-02-1 and OQ-02-2 are owner inputs, not requirement gaps (Appendix C).

## 9. Verification contract (for the future implementation; nothing here has been run)

Commands are those of ADR 0001 §3.2 plus the commands for the new packages, run from the repository root. "Mandatory" items gate `READY_FOR_REVIEW`. Tests use the **real driver** and temporary database files; mocks do not stand in for SQLite behaviour.

| ID | Required behaviour | Positive and negative scenarios | Seam | Required observed outcome |
| --- | --- | --- | --- | --- |
| V-1 | Dependencies (SR-D1 to SR-D5) | The `go.mod` require set equals the approved list by module path and version; a module added to a temporary copy; a module removed; an approved module at another version (a version bump, as `go get -u` would make); a package from an unlisted module, found by a check that runs from the module root; a rules package importing a store or level-set package; a package other than `internal/store` importing the driver (SR-D4; a synthetic package list or temporary module); `go mod verify` | Go test using the existing `go list` helpers (run from the module root for the whole-module check) and a temporary module; local shell | Each negative case fails the test, including the version bump; the real tree passes; Phase 01 import tests unchanged and passing |
| V-2 | Migrations and settings (SR-M1 to SR-M5) | Empty database twice; the stored schema version read back; failing migration; newer schema; four pooled connections each report foreign keys on, WAL, busy timeout; two processes migrate one fresh database at once (for example the import and an open, started together, repeated several times) | Temporary DB file; helper process | Second run no-op; version stored; failure keeps the previous version and errors; newer schema errors unchanged; every connection has the settings; concurrent migrations both succeed with no "already exists" error and one set of tables |
| V-3 | Constraints (SR-S2, SR-S3) | Language `fr`; pathway `x`; duplicate progress row; progress for a missing level or player; orphan after delete; duplicate hash; no function deletes or edits a level row (a search of the store's source finds no DELETE of `levels` and no UPDATE of `levels` other than the import's `position`) | Temporary DB, direct SQL for the negative cases; source search | Each insert rejected by the database; cascade proven with foreign keys on; the search finds nothing else |
| V-4 | Create and profile fields (SR-P1 to SR-P5, SR-S5) | Many creations with an injected source covering the whole key list; unique IDs; `created_at` equal to the injected clock; empty and invalid language; find unknown ID; set language; no function takes a nickname or avatar | Unit with injected random source and clock | Keys always from the lists; defaults and rejections as §7; no write path for nickname or avatar |
| V-5 | Recovery (SR-R1 to SR-R6) | Canonical entry (`o`, `i`, `l`, lower case); malformed, unknown, used and replaced codes; generated codes (six characters, every one in the alphabet, and an injected source that walks the whole alphabet; SR-R1); a collision forced by the injected source, and a source that always collides, which returns an error after the bounded retries with the database unchanged (SR-R4); two concurrent recoveries; plain code searched for in a dump of every column of every row | Unit and concurrent test | One identical error for all failures; format as SR-R1; collision redraws; exhausted retries error and change nothing; exactly one concurrent success; plain code absent from the dump |
| V-6 | Language (SR-P3) | `id`, `en`, `fr`, unknown player | Unit | As §7 |
| V-7 | Progress (SR-G1 to SR-G7) | The §7 matrix: first solve, same version fewer/more/equal blocks, star kept, newer version replaces with earlier star and `solved_at`, older version ignored, unknown level, unknown player, pathway taken from the level row, listing a player's progress rows (all, and by pathway; never another player's rows; SR-G7), concurrent saves | Unit with injected clock; concurrent test | Results exactly as SR-G; no worse result after concurrency |
| V-8 | Delete (SR-P4) | Player with progress and another player; unknown player | Unit | Zero rows for the player in every table; the other player intact |
| V-9 | Shared checks, tree and manifest (SR-K1 to SR-K6) | Valid tree; each failure of SR-K2 and SR-K3 on its own fixture; position at and around 4 and 9; 16 listed IDs; a retired ID; manifest syntax errors; unknown entry; empty tree; existing `cmd/levelcheck` tests; levelcheck tree mode exit codes 0 (warnings only), 1 (a failure), 2 (usage error, a tree with no level file) and a directory of level files as before (SR-K4); levelcheck tree mode and the import into an empty database on the same fixtures | Table-driven tests over `fs.FS`; `cmd/levelcheck` tests | Every case reports its failure with a path; the existing tests pass unchanged apart from path edits; the failure sets of the shared checks from levelcheck and from the import are identical (SR-K5; database-state rejections are outside the parity) |
| V-10 | Import (SR-L1 to SR-L10) | Good tree; bad, unsolvable and duplicate levels; same `(id, version)` with different bytes; lower version; pathway change; missing stored file; the same tree twice; manifest reorder and retire; a failure injected midway; a database newer than the program; a level file with CRLF line ends and non-ASCII bytes, stored and read back (SR-S4); the report content (each level's `id`, `version` and the SHA-256 of its bytes, a summary, no personal data) and the exit codes 0 (including a repeat), 1 (check or import failure) and 2 (usage error) (SR-L9) | Temporary DB; failure injection | Rejections change nothing (full table dump equal); re-import changes nothing; positions updated and reported; no row deleted; stored bytes equal the file bytes; the report holds the hash of each file's exact bytes; exit codes as SR-L9 |
| V-11 | Drift guard (SR-F1, SR-F2, SR-F4 to SR-F6) | After an import: pass. Then each of the six differences alone, and several at once; each structural failure of SR-F6 alone (missing `order.txt`, malformed manifest, a manifest line appended for a non-existent ID, an ID with a file but unlisted, name and content disagree, an unparseable directory file, a level file whose `pathway` differs from its directory, an unexpected entry in the tree, an ID listed twice) | Temporary DB; edit the database through direct SQL and the tree on disk | Pass when clean; each difference and each structural failure refused and listed in a stable order; nothing written by the guard |
| V-12 | Live database (SR-X1) | A helper process holds a write transaction while the import runs; a second connection reads and writes during the import; `-wal` and `-shm` present beside the file | Test binary re-executed as a helper process | The import waits and succeeds, or fails with the clear busy message after the timeout; reads never fail; no corruption |
| V-13 | Level reads (SR-F3) | Pathway list order and latest version; retired level absent from the list; get by ID and by `(id, version)`; reads with the directory deleted | Temporary DB | List ordered by position, latest versions only; reads work with no directory |
| V-14 | No personal data (INV-5, SR-S1) | Assert the exact column set of the three tables; scan stored values | Unit | Column set equals SR-S1; no free-text column |
| V-15 | CI and repository files (SR-X6, INV-8) | Review the workflow, `.gitignore`, `.gitattributes` | Read the files | Permissions, triggers, runner and the two pinned actions unchanged; comment updated; SQLite patterns ignored; `levels/** -text` present |
| V-16 | Repository commands | `go build ./...`, `test -z "$(gofmt -l .)"`, `go vet ./...`, `go test ./...`, `go run ./cmd/levelcheck internal/rules/testdata/levels/valid` | Local shell | All exit 0; output recorded |
| V-17 | First run (SR-X2, SR-L10) | Empty database and a non-empty tree: guard refuses; run the import; guard passes; confirm opening and guarding import nothing | Temporary DB and tree | As stated |
| V-18 | Phase 01 regression and scope (SR-D5) | Full `go test ./...`; list changed files | Local shell, `git diff --stat` | Phase 01 tests pass; only §4 files changed |
| V-19 | Files, secrecy and no logging (SR-X3, SR-X4, SR-X5, SR-R3) | Under a permissive umask (for example 022, set in a helper process): the store, and `cmd/levelimport` on a fresh path, create a database in a missing directory and in an existing directory; after writes, with a second connection open, check the mode bits of the database file, `-wal`, `-shm` and the created directory; forced error paths with the plain code in play (unknown, used and malformed code; exhausted collision retries; a failed migration; a rejected import; a closed database); capture the standard logger and the process's standard output and error during every store call; search the store's non-test source for the `log` and `log/slog` imports, `fmt.Print`, `os.Stdout`, `os.Stderr`, `os.Getenv`, `os.Environ` and `.env`; search `cmd/levelimport` for `os.Getenv`, `os.Environ` and `.env` too (SR-X4; the logging and print search stays limited to the store, because the command legitimately prints its report) | Helper process, temporary directory, source search | The database file, `-wal`, `-shm` and the created directory have no group or other permission bits (this also settles whether the driver gives the sibling files the database's mode); no error text contains the plain code generated or entered; the store writes nothing to the logger, output or error; no match in the search, or each match explained |
| V-20 | Rule coverage (all SR rules of §3) | Build the table SR ID, V row and test name, result, for every SR rule | The completion report | Every SR rule has passing evidence, or its deviation is reported (§11 item 2) |
| V-21 | Race detector (optional) | `go test -race ./internal/store/...` | Local shell (needs cgo) | Pass, or reported as not run |

Mandatory: V-1 to V-20. Optional: V-21. A green GitHub Actions run is owner-triggered after an authorized push (as in Task 01 §11).

## 10. Implementation authority

- **LEVEL_0** (autonomous): compiling, debugging, writing tests and fixtures, in-scope repairs, helper-process test scaffolding, temporary databases and scratch modules for experiments outside the repository.
- **LEVEL_1** (choose and record the reasoning in the completion report): package, function and file names; exact SQL and column types; migration file naming and version storage; the busy timeout value, pool size and `synchronous` level; file modes; the retry bound for recovery-code collisions; manifest syntax details within SR-K2; the argument form of tree mode and of `cmd/levelimport`; report wording; how the allowlist test reads `go.mod` and `go list`; whether the guard replays the stored solutions (`rules.CheckSolvable`; ADR 0002 §3.7) and whether database triggers refuse DELETE and UPDATE of a level's `id`, `version`, `pathway` and `definition` (both optional; neither is required here); whether to add `go mod verify` to CI; a higher `timeout-minutes` if a measured build needs it; the README note.
- **LEVEL_2** (stop and ask the owner): any third-party module beyond the approved set, or a different driver or version than the approved one; a migration library, ORM, query builder or linter; any CI secret, write permission, new action or artifact; importing automatically at server start; a keyed recovery-code hash or any server secret; a change to the level schema; enforcing the stronger reading of "repeat from level N"; deleting level rows or any rule that lets a stored version change; any product-visible rule not settled by the PRD, ADR 0002 or this contract (for example the retire and reorder policy); any change to a PRD requirement or decision, to ADR 0001 beyond ADR 0002 §3.2, or to the phase boundary in §4 and §5; any weaker version of an invariant in §6.

## 11. Completion criteria and evidence (for the future executor)

The executor may finish with **`READY_FOR_REVIEW`** only when all of these hold:

1. V-1 to V-20 exist and pass locally, with the actual commands and output in the report.
2. Every SR rule of §3 is implemented and mapped to at least one passing V row in the V-20 table, or the deviation is reported.
3. The Appendix A dispositions are implemented as written, or each deviation is reported.
4. Every Level 1 choice of §10 that was made is listed with its reason.
5. The report includes: the base revision; the changed files; the exact working-tree state; the approved module set and versions as they appear in `go.mod`; the Go version used locally and, if a run exists, the one the GitHub Actions run used; the final key-list status (final or placeholder); skipped or unverified checks (for example V-21 and the GitHub run); deviations and limitations.
6. Only the files in §4 were created or changed.

Otherwise it finishes **`BLOCKED`** (a Level 2 question, missing access or tooling) or **`INCOMPLETE`** (evidence missing).

**Phase 02 done** additionally needs, outside the executor's authority: the final nickname and avatar key lists (OQ-02-1); the owner pushes and the workflow passes on GitHub; an independent review accepts the implementation.

These verdicts are for the future implementation, not for the session that drafted this contract.

## 12. Sources and unresolved matters

**Basis:** commit `d4217c02e05020bcad1b4e289ee7c1bd131f3ebe`; the same `sha256sum` list as ADR 0002 §10. `docs/prd.md` is the **working-tree draft** with D-17 to D-19 (SHA-256 `032267be4de8a09f7feab254266e0324e2ac922d1fc5b93217af0b7ed524d958`), not committed. Also used: `cmd/levelcheck/check.go` (`package main`, `isLevelEntry`), `internal/rules/imports_test.go` lines 285–340, `.github/workflows/ci.yml`, `go.mod`, `.gitattributes`, `.gitignore`, `go doc ./internal/rules`, the Phase 02 scope-readiness reviews, the independent draft-specification review, round 1 (2026-12-12), and the independent draft-specification re-review, round 2 (2026-12-12) (working documents kept outside this repository) and the owner's global agent instructions, also kept outside this repository.

**Unresolved:**
- **Approval of ADR 0002 and the exact driver:** approved by the owner on 2026-12-12 (`modernc.org/sqlite` v1.64.0 and the ten modules of ADR 0002 §3.1). The driver evidence was reproduced independently on 2026-12-12 (ADR 0002 Appendix A, "Reproduction status"), and the re-review, round 3, re-ran the vulnerability scan: no third-party finding, none reached; the standard-library findings are fixed in go1.27.5.
- **PRD D-17 to D-19:** approved by the owner on 2026-12-12, including the reading that a nickname follows the translation file. Commit pending with this contract.
- **OQ-02-1** final nickname and avatar key lists (before Phase 02 acceptance).
- **OQ-02-2** policy for reordering or retiring levels after launch (before launch; not blocking).
- **OQ-02-3** the stronger reading of "repeat from level N" is not enforced (SR-K3).
- **G-05** (open, non-blocking, Phase 01 and 06): the 200-step limit.

**Known source discrepancies (reported, not edited):** plan 02 line 62 (`order`, `created_at`) versus the PRD data model; plan 02 line 6, plan 00 §00.10 and `README.md` line 76 (G-10 still "open"); plan 07 line 64 (fresh-volume done-when needs the first import); plan 00 line 10; README lines 7 and 57; "PD-001–006" and PRD line 173.

---

## Appendix A — Disposition of the Phase 02 scope-readiness findings

| Item | Disposition | Where |
| --- | --- | --- |
| DR-02-1 (G-10) | **Decided** (owner): mounted level directory, import against the live database, then restart. Recorded as PRD D-17 (draft) | §3.7, §3.9, SR-L, SR-X |
| DR-02-2 | **Decided**: one file per version; two-way refusal; never delete. PRD D-18 (draft) | SR-S3, SR-L6, SR-F1 |
| DR-02-3 | **Approved in principle**; exact package named in ADR 0002 §3.1 and approved with it | SR-D1 to SR-D5 |
| DR-02-4 | **Decided**: stable keys (PRD D-19 draft); final lists before acceptance | SR-P5 |
| L-03 | **Decided**: per-pathway manifest, no level-schema change | SR-K2, SR-K3 |
| L-06 | **Decided**: unkeyed hash | SR-R3 |
| A-01 | Allowlist test replaces the module test; rules isolation kept | SR-D2, SR-D3 |
| A-02 | Two-way reading adopted (D-03 literal) | SR-F1 |
| A-03 | One shared check implementation; provenance procedure in ADR 0002 §3.7 | SR-K1, SR-K5 |
| A-04 | Position derives from the manifest and may be updated by the import; policy is OQ-02-2 | SR-L4 |
| A-05 | Directory volume; WAL siblings observed | SR-X1, V-12 |
| A-06 | Write lock at begin, busy timeout, import applies migrations | SR-M4, SR-M5, SR-L2, SR-L8, SR-X1 |
| R2-01 | Shared checks move to `internal/levelset` | SR-K1 |
| R2-02 | Manifest is plain text, not `*.json` | SR-K2 |
| R2-03 | Guard compares columns and positions, not only bytes; `-text` for `levels/**` | SR-F1, SR-X6 |
| R2-04 | First start needs the import; no auto-import | SR-L8, SR-L10, SR-X2 |
| R2-05 | `retired.txt`; every file's ID is accounted for | SR-K2, SR-L4 |
| R2-06 | SQLite files ignored by git | SR-X6 |
| Plan 02 `order`, `created_at` | `position` used; `created_at` on `levels` dropped | SR-S1 |

## Appendix B — Decision fidelity

| Decision | Affirmative rules | Negative rules | ADR 0002 | This contract | Evidence |
| --- | --- | --- | --- | --- | --- |
| D-02 | Serve levels from the database | The directory is read only to compare | §3.7 | SR-F3 | V-13 |
| D-03 | Import rejects the whole batch; guard refuses to start on difference | No partial import | §3.6, §3.7 | SR-L2, SR-F1 | V-10, V-11 |
| D-04 | A new version never takes away a solve, unlock or star; count compared within one version | No result worse within a version; no loss on a new version | §3.8 | SR-G2 to SR-G6 | V-7 |
| D-05, D-06 | New code invalidates the old; hash only; single use; Crockford Base32; forgiving entry; same response for every failure | Plain code never stored; failures not distinguishable | §3.8 | SR-R1 to SR-R6 | V-4, V-5, V-19 |
| D-11 | Language stored with the profile | Only `id` and `en` | §3.8 | SR-P1, SR-P3, SR-S2 | V-4, V-6 |
| D-17 | Mounted directory; import against the live database; the import repeats the CI checks; first import before first start | No image rebuild per level change; no auto-import | §3.5 to §3.7 | SR-K1, SR-K5, SR-L1, SR-L8, SR-L10, SR-X1, SR-X2 | V-9, V-10, V-12, V-17 |
| D-18 | One file per version; refuse both ways; rows never deleted | No function deletes or edits a level row | §3.6, §3.7 | SR-S3, SR-L3, SR-L6, SR-F1 | V-3, V-10, V-11 |
| D-19 | Stable keys for nickname and avatar | No word or picture stored; no caller-supplied key | §3.8 | SR-P1, SR-P3, SR-P5 | V-4 |
| SP-02 | No personal data | No free-text column; owner-only database files | §3.8 | INV-5, SR-S1, SR-X3 | V-14, V-19 |
| L-03, L-06 | Manifest; unkeyed hash | No level-schema change; no secret | §3.5, §3.8 | SR-K2, SR-R3 | V-9, V-5 |

## Appendix C — Decision requests and owner inputs

- **DR-02-3 (Level 2): decided.** Approved by the owner on 2026-12-12 with ADR 0002. The request was: approve `modernc.org/sqlite` v1.64.0 and the ten-module set of ADR 0002 §3.1, or name another driver or version (the evidence in ADR 0002 Appendix A is then repeated). The evidence in ADR 0002 Appendix A was reproduced independently on 2026-12-12 (see its "Reproduction status"), and the re-review, round 3, re-ran the vulnerability scan (§12).
- **OQ-02-1 (owner input):** sizes and content of the nickname and avatar key lists. **Needed:** before Phase 02 acceptance. **Independent work possible:** all implementation with placeholders.
- **OQ-02-2 (owner policy, not blocking):** after launch, who may reorder or retire a level and whether players are told. Recommendation: decide before Phase 07 sign-off; until then treat order and retirement as a deliberate, reported operator act. **Independent work possible:** all of it.
- **OQ-02-3 (informational):** a stricter reading of "repeat from level N" would need an owner decision and a change to SR-K3.
