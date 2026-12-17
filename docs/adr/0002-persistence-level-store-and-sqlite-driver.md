# ADR 0002 — Persistence, Level Store, Level Delivery and SQLite Driver

**Status:** Approved by the product owner on 2026-12-12, after the independent draft-specification re-review (round 3: `DRAFT_SPEC_READY` on rev 3) and the owner's own check. The approval covers every item marked `PROPOSED`, the exact driver and module set of §3.1 (`modernc.org/sqlite` v1.64.0 and the ten modules listed there, with their licences), the amendments to ADR 0001 in §3.2 and the direct-database-access limit of §5 (option (a)). It constrains implementation once committed. OQ-02-1 and OQ-02-2 (§7) remain open owner inputs.
**Date drafted:** 2026-12-12
**Revision:** rev 3 (2026-12-12): owner decision on the direct-database-access limit (option (a), §5, §7) and P2-DSR-09..11 fixes from the independent draft-specification re-review, round 2 (kept outside this repository). Here: §3.7 structural checks and stray entries (DSR-10); §6 Phase 07 obligations (DSR-10, DSR-11); §3.8 and Appendix A reproduction status (U-1). rev 2 (2026-12-12): P2-DSR-01..08 fixes from the independent draft-specification review, round 1 (kept outside this repository). Here: §3.3 allowlist by module path and version, checked from the module root (DSR-07); §3.7 guard on a structurally invalid directory (DSR-02) and the limits of direct database access (DSR-05); §3.8 owner-only files (DSR-01); §3.9 concurrent migration (DSR-04); §3.1 CI Go version note (U-2) and Appendix A reproduction note (U-1); §5 limits and the live-server note; §6 Phase 07 obligations (DSR-06). The task contract gained verification rows V-19 and V-20 (DSR-01); the optional race-detector row is now V-21.
**Scope:** Engineering decisions that Phase 02 (Persistence and level store) must fix and that Phases 03 and 07 inherit: the SQLite driver and its dependency approval, the amendments this makes to ADR 0001, package boundaries, the shipped level directory and the pathway-order manifest, level import and drift guard, schema and store rules, SQLite settings, migrations, and the operating consequences of PRD D-17 to D-19. Nothing else.
**Sources (basis: commit `d4217c02e05020bcad1b4e289ee7c1bd131f3ebe`, branch `phase-02`; PRD v0.2 with the uncommitted working-tree amendment D-17 to D-19):**
- `docs/prd.md` (SHA-256 in §10) — Data model, FR-01, FR-03, FR-05, FR-06, FR-13, FR-15, NFR-06, SP-02, SP-04, SP-06, Decisions D-02 to D-06, D-11, D-17 to D-19, "Accepted risks".
- `docs/adr/0001-backend-layout-toolchain-and-ci.md` §3.3, §3.4, §5, §6 (approved).
- `docs/tasks/01-rules-core.md` §5, §10 (accepted; Phase 01 is done).
- `docs/implementation-plan/00`, `02`, `03`, `06`, `07` (PROPOSED roadmap documents, not authority).
- The Phase 02 scope-readiness reviews, rounds 1 and 2, the independent draft-specification review, round 1, and the re-review, round 2 (all 2026-12-12; working documents kept outside this repository), and the owner decisions given after round 1 and after round 2.
**Related task:** `docs/tasks/02-persistence-and-level-store.md` (draft task contract, written in the same authoring unit).

Labels: `DOCUMENTED` (read from a source file), `OBSERVED` (seen in the repository or by running a command on 2026-12-12), `REPORTED` (an owner decision relayed from a session message and not yet approved in a repository file other than the PRD draft), `INFERRED`, `PROPOSED`, `UNVERIFIED`.

---

## 1. Context

- **Phase 01 is accepted and merged.** `internal/rules` (pure rules library), `cmd/levelcheck` (the only file-reading command) and `.github/workflows/ci.yml` exist at the basis commit. There is no storage code, no `go.sum` and no shipped level directory. `OBSERVED` (`git ls-files`).
- **Why a decision is needed now.** Plan 02 needs a SQLite driver (a third-party module, a Level 2 request under ADR 0001 §3.3), an answer to how level files reach a running deployment (PRD open question, now D-17), and a place for the shared level checks that both CI and the import command must run (FR-06).
- **Owner decisions this ADR records** (`REPORTED`, 2026-12-12; D-17 to D-19 also drafted in `docs/prd.md`): level files on a mounted directory with the import run against the live database; one file for every level version, a two-way drift guard, level rows never deleted; a pure-Go SQLite driver approved in principle with the exact package named at ADR approval; migrations with the standard library; stable keys for nickname and avatar; an unkeyed hash for the recovery code; pathway order in a per-pathway manifest without changing the level schema. The owner also confirmed three consequences: the drift guard now proves "the database equals the mounted copy" rather than "equals the reviewed commit"; a fresh volume needs an explicit import before the first start; superseded level IDs stay stored forever.
- **Toolchain observed locally:** go1.27.4, `CGO_ENABLED=1` in the shell, network available for evidence gathering. `OBSERVED`.

## 2. Approved decisions this ADR must respect

| Decision | Exact rule (including negative rules) | Source | Where honoured here |
| --- | --- | --- | --- |
| D-02 | At runtime the server reads levels from the database | `prd.md` D-02, data model note | §3.7: the directory is read only at startup, only to compare |
| D-03 | Versioned JSON files in the repository; CI validates and checks solvability; an import command loads them and rejects the whole import on any failure; the server refuses to start if database and repository differ | `prd.md` D-03, FR-06 | §3.5 to §3.7 |
| D-04 | A new version never takes away a solve, unlock or star; best block count compared only within one version; a redesign gets a new level ID | `prd.md` D-04, FR-13 | task contract SR-G1 to SR-G7 |
| D-05, D-06 | New code on each "show code" invalidates the old one; only a hash is stored; single-use; Crockford Base32; forgiving entry; same response for every failure | `prd.md` FR-03, D-05, D-06 | §3.8 |
| D-11 | Language stored with the profile | `prd.md` FR-15, D-11 | §3.8 |
| D-17 | Level files on a mounted directory; import against the live database; "repository" means that directory at runtime; the import repeats every CI check; a fresh volume needs the import first; **no new image per level change** | `prd.md` D-17 (draft) | §3.5 to §3.7 |
| D-18 | One file per level version; the server refuses to start in **both** directions; level rows are **never deleted**; a superseded ID stays stored | `prd.md` D-18 (draft) | §3.6, §3.7 |
| D-19 | Stable keys for nickname and avatar; lists stay fixed | `prd.md` D-19 (draft) | §3.8 |
| NFR-06 | One Docker image; SQLite file on a mounted volume | `prd.md` NFR-06 | §3.9 (directory volume) |
| SP-02 | No personal data stored | `prd.md` SP-02 | §3.8, task contract INV-5 |
| ADR 0001 | Root module; `internal/rules` has no I/O; `permissions: contents: read`; two pinned actions; every third-party module is a Level 2 request | ADR 0001 §3.1, §3.3, §3.4 | §3.1 to §3.3 |

No product rationale was recorded for D-17 to D-19 beyond the decisions themselves. This ADR attributes none; the consequences it lists are the author's reasoning.

## 3. Decision (PROPOSED unless marked otherwise)

### 3.1 SQLite driver and dependency approval (Level 2 request)

**Approved in principle (`REPORTED`):** a pure-Go SQLite driver, pinned to an exact version; migrations written with the standard library (no migration library). The owner approves the exact package with this ADR.

**Proposal:** `modernc.org/sqlite` at **v1.64.0**, imported only through `database/sql`. Reason the standard library is not enough: Go has no SQLite implementation, and plan 02 line 31 asks for a pure-Go driver so the one Docker image (NFR-06) needs no C toolchain. A cgo driver is therefore not proposed.

**Module set the owner approves** (this is the complete `require` block that `go mod tidy` produced for a module importing only this driver, `OBSERVED` 2026-12-12; licence read from each module's `LICENSE` file):

| Module | Version | Role | Licence |
| --- | --- | --- | --- |
| `modernc.org/sqlite` | v1.64.0 | the driver (direct) | BSD-3-Clause; the embedded SQLite is public domain; a bundled `sqlite_vec` extension is MIT |
| `modernc.org/libc` | v1.80.1 | C runtime for the translated code | BSD-3-Clause |
| `modernc.org/mathutil` | v1.7.1 | indirect, in the build | BSD-3-Clause |
| `modernc.org/memory` | v1.12.1 | indirect, in the build | BSD-3-Clause |
| `github.com/dustin/go-humanize` | v1.1.0 | indirect, in the build | MIT |
| `github.com/google/uuid` | v1.6.0 | indirect, in the build | BSD-3-Clause |
| `github.com/remyoudompheng/bigfft` | v0.0.0-20230129092748-24d4a6f8daec | indirect, in the build | BSD-3-Clause |
| `golang.org/x/sys` | v0.49.0 | indirect, in the build | BSD-3-Clause |
| `github.com/mattn/go-isatty` | v0.0.24 | indirect, in `go.mod`, not compiled on linux/amd64 | MIT |
| `github.com/ncruces/go-strftime` | v1.1.0 | indirect, in `go.mod`, not compiled on linux/amd64 | MIT |

The module graph (`go list -m all`) lists 26 modules, because the driver's own `go.mod` names build tools. Only the ten above appear in `go.mod`, and eight of them supply packages to a linux/amd64 build. `OBSERVED`. The `h1:` hashes of the ten module zips are in Appendix A so the approval is exact; they must match the `go.sum` that the implementation produces.

**Evidence gathered (Appendix A has the procedure and results):** the proxy listed the version and its release date; `go mod verify` passed; a vulnerability scan reported no vulnerability in any third-party module and none that the probe program reaches through the driver; a probe built with cgo disabled showed that foreign keys, WAL and a busy timeout hold on every pooled connection, that cascade delete works, that a write waits for a lock held by another process and then succeeds, and that `-wal` and `-shm` files appear beside the database. A cold build of the probe took about 8 seconds on this machine.

**Choice rationale (reasoned, not owner-supplied):**
- Version 1.x, with a published security policy, a threat model, an SBOM and a licence inventory in the module. `OBSERVED` (module contents).
- The alternative evaluated, `github.com/ncruces/go-sqlite3` v0.39.0 (MIT, WebAssembly runtime, four modules in the build), passed the same behaviour probe but is pre-1.0, and its `embed` package printed a notice to the process output on every start. Printing to output is unwanted noise for a service that must emit structured JSON logs (NFR-08). It remains an acceptable alternative if the owner prefers a smaller module set.
- `zombiezen.com/go/sqlite` v1.4.2 (latest release 2025-05-23) and cgo drivers were not evaluated beyond release metadata.

**Risks the owner accepts with the approval:**
- v1.64.0 was released 2026-12-01, eleven days before this draft, and the driver shipped three minor releases in about four weeks with behaviour notes (connection mutex mode in v1.63.0, statement and connection closing in v1.64.0). `OBSERVED` (module changelog). Choosing an older release is possible, but the evidence in Appendix A must then be repeated for that version.
- The supply chain grows from zero to ten third-party modules. Any later module remains a Level 2 request (§3.2).
- **Toolchain note (not a driver finding).** The vulnerability scan found six standard-library issues in go1.27.4 that are fixed in go1.27.5 (GO-2026-7037, -7038, -7039, -7049, -7051, -7052). One of them (GO-2026-7038, in `encoding/json`) was reached by the alternative driver's probe but not by the proposed driver's probe. CI is expected to resolve the newest 1.27 patch release through `go-version-file: go.mod`, which names only `go 1.27` (`INFERRED`, not checked; a cached older patch release is possible). The implementation report records the Go version the CI run actually used (Level 1). Phase 07 must pin the Docker build image to go1.27.5 or newer.

### 3.2 Amendments to ADR 0001 (effective when this ADR is approved)

| ADR 0001 text | Amendment |
| --- | --- |
| §3.3 first bullet: "Standard library only for the whole module in Phase 01. `go.mod` has no `require` lines; `go.sum` does not exist." | Applies to Phase 01 only. From Phase 02 `go.mod` carries exactly the ten modules of §3.1 and `go.sum` is committed. |
| §3.3 second bullet: "Phase 02's SQLite driver … will be such a request. This ADR does not pre-approve it." | Satisfied by §3.1 once approved. Every other third-party module, in any phase, stays a Level 2 request. |
| §3.4 "Go setup": "The module has no dependencies, so there is nothing to cache." | No longer true. `cache: false` may stay (Level 1). The `ci.yml:24` comment is updated. |
| §5 "Later phases inherit: … the stdlib-only default (every new module is a Level 2 request)"; "no dependency supply chain" | The default stays "a new module is a Level 2 request"; the supply-chain statement is replaced by the module set of §3.1. |
| §3.3 forbidden imports for `internal/rules/...`, §3.4 permissions and two pinned actions, §3.5 conventions | **Unchanged.** |

ADR 0001 itself is not edited by this draft. After approval, a pointer line in ADR 0001's header to this ADR is a Level 1 documentation step. Task 01 INV-7 and V-16 describe Phase 01 and stay as they are.

### 3.3 Module allowlist test (replaces the accepted `TestModuleRequiresNoOtherModules`)

`internal/rules/imports_test.go` (`TestModuleRequiresNoOtherModules`, lines 325–337 at the basis) requires `go list -m all` to print only the main module, so any `require` fails it (`OBSERVED`). `go list -m all` is also the wrong measure now, because it lists 26 modules of the graph (§3.1). The replacement must keep the invariant "every third-party module is Level 2":

- **Mechanism: Level 1.** The required behaviour is: (a) the `require` set of `go.mod` equals the approved list of §3.1 **by module path and version**, so it fails when a module is added, when one is missing and when an approved module is at another version (a version bump is then a deliberate, reviewed change, and a different version than the approved one is a Level 2 request); (b) it fails when a package of the whole module comes from a module that is neither the main module, the standard library nor an approved module. Check (b) must run `go list` from the module root: the existing helpers run it in the test's directory, `internal/rules`, where `./...` lists only the rules packages. The approved list lives in the test as data, with a comment pointing at this ADR. Every third-party module remains a Level 2 request.
- **Unchanged and still required:** `TestRulesPackageHasNoForbiddenDirectImports` and `TestRulesPackageHasNoForbiddenTransitiveDependencies` (rules stay free of I/O packages, `net*` and `database/*`).
- **Added (Level 1 mechanism, required behaviour):** a check that packages under `internal/rules/...` import no package of this module outside `internal/rules/...`, so "storage imports the rules, never the reverse" is enforced and not only intended. Today the transitive test accepts any package of this module.

### 3.4 Package boundaries (names are Level 1)

```text
internal/rules/        unchanged, except the allowlist test of §3.3
internal/levelset/     reads a level tree from a directory (fs.FS), runs the shared checks, reports; no database
internal/store/        SQLite access, migrations, players, progress, levels, import, drift guard
cmd/levelcheck/        the existing CI command; its checks move to internal/levelset; observable behaviour unchanged
cmd/levelimport/       the import command
```

- **Why `internal/levelset` is separate (finding R2-01).** The per-file checks live in `package main` (`cmd/levelcheck/check.go`), which no other package can import. CI and the import must run the same checks (FR-06, D-17). A behaviour-preserving move into a non-main package that both commands call is the smallest way to get one implementation. It edits accepted Phase 01 code, so the task contract lists it in scope, and the existing `cmd/levelcheck` tests are the regression proof.
- **Direction of imports.** `internal/store` and `internal/levelset` import `internal/rules`. `internal/store` also imports `internal/levelset`, because the import and the drift guard use the shared tree and manifest checks. `internal/levelset` does not import `internal/store`. Neither is imported by `internal/rules` (§3.3).
- **The server is not built here.** Phase 02 delivers functions that the Phase 03 server main calls at startup: open and migrate the database, and run the drift guard. "The server refuses to start" is proven by tests of those functions returning an error, not by a running server.
- Only `internal/store` imports the driver (and so registers it); every other package, including both commands, reaches SQLite through `internal/store`.

### 3.5 Shipped level directory and the pathway-order manifest (L-03, L-04)

`PROPOSED`. ADR 0001 §6 left the location to Phase 02/06. The directory is named here and created, with content, by Phase 06; Phase 02 builds and tests the mechanism against fixture trees.

```text
levels/
  explorer/
    order.txt              level IDs of the pathway, one per line, in pathway order
    retired.txt            optional; IDs whose files stay but that are no longer in the pathway
    explorer-01.v1.json    file name is <id>.v<version>.json
    explorer-01.v2.json
  builder/
    order.txt
    ...
```

- **One file per version (D-18).** The file name must equal the `id` and `version` inside the file; a mismatch is a failure. A stored version never loses its file.
- **The manifest is not JSON.** `cmd/levelcheck` treats every `*.json` file of a directory as a level (`isLevelEntry`, Task 01 R-K1), so a JSON manifest would fail as a bad level (finding R2-02). `order.txt` and `retired.txt` are plain text, one ID per line, no blank lines, no comments, `\n` line ends. The exact syntax is Level 1; the behaviour in the task contract is binding.
- **Position** is the 1-based line number in `order.txt`. It belongs to the level ID, so every version of an ID has the same position. No level-schema change is needed (L-03; adding a field would be a `schema_version` change and a Level 2 decision).
- **Every ID that has a file is accounted for** in exactly one of `order.txt` or `retired.txt`. An unlisted ID is a failure, so a forgotten line cannot silently remove a level from play. A retired ID keeps its rows and gets a NULL `position` (finding R2-05).
- **Shared checks beyond Phase 01** (run by `cmd/levelcheck` over the tree and by the import): all Phase 01 file checks; `pathway` equals the directory; the file-name rule; manifest syntax; no ID twice; at most 15 listed IDs per pathway; and the unambiguous part of the pathway table, applied to the **latest version of each listed ID**: Explorer `repeat` not allowed before position 9, Builder `repeat` not before 4, Builder `nesting_allowed` not before 9 (`prd.md` pathway table: "repeat from level 9", "repeat from level 4, nested repeat from level 9"). The stronger reading (a level at or after the unlock point *must* allow the block) is not enforced. Enforcing it would be a content rule the PRD does not state; it needs an owner decision if wanted.
- **"Exactly 15 per pathway"** is a release check for Phase 06 and 07 (PRD "MVP is done"), not a Phase 02 import rule, so that fixtures with fewer levels import.
- **CI.** Phase 02 adds the tree mode to `cmd/levelcheck` and tests it on fixtures. The CI step that points at `levels/` is added by Phase 06, when the directory has content (ADR 0001 §3.4 job table), because `levelcheck` exits 2 on a directory with no level file (Task 01 R-K4).

### 3.6 Level import (D-03, D-17)

- **Command:** `cmd/levelimport <levels-dir> <database-file>` (arguments are Level 1). It uses the same shared checks as CI, then writes in **one transaction** that takes the write lock first. All checks finish before the first write, and the transaction is rolled back on any failure: "reject the whole import" (D-03).
- **Immutable versions.** A stored `(id, version)` is never changed. The same bytes again change nothing (a repeated import is a no-op). Different bytes under the same `(id, version)` reject the whole import. A level ID belongs to one pathway for all versions. A new version must be higher than the highest stored version of that ID (`PROPOSED`, Level 1: keeps "latest" stable).
- **Position is not part of the definition.** The import sets each row's `position` from the manifest and may update it on an existing row. It is the only column the import changes on an existing row. Every position change is listed in the report. Rows are never deleted (D-18).
- **The post-state must pass the drift guard (§3.7).** The import checks, before committing, that every stored `(id, version)` has its file in the directory. A directory that lacks a stored version's file is rejected, because the server would refuse to start.
- **Migrations.** The import applies pending forward migrations with the same runner as the server, and refuses a database whose schema version is newer than it knows. Without this, a one-off container from a newer image could not import into an older database, while the server would refuse to start until the import had run. Consequence: an import from a newer image can change the schema under a still-running older server. For releases that change the schema, the operator stops the server before importing. The runbook is Phase 07.
- **A fresh volume.** A missing or empty database file is created, migrated and filled. This is the first-run path (D-17).
- **Report.** The import prints each level's `id`, `version` and the SHA-256 of its bytes, so the operator can compare them with the reviewed commit. Levels carry no personal data (SP-02).
- **Not allowed without a new owner decision (Level 2):** importing automatically at server start. D-18 makes the server refuse to start when the directory is ahead of the database, so an auto-import would remove that guard.

### 3.7 Drift guard (D-03, D-18)

A function the Phase 03 server calls after opening and migrating the database. It refuses (returns an error that lists every difference, in a deterministic order) when any of these holds:

1. A stored level's bytes differ from the directory file for the same `(id, version)`. Comparison is byte for byte on the raw bytes, not on decoded values.
2. A stored `(id, version)` has no file in the directory.
3. A directory file has no stored row.
4. A stored row's `id`, `version` or `pathway` column differs from the same value inside its own definition (the columns are used for queries; the definition is the truth).
5. A stored row's `position` differs from the manifest position of its ID (NULL for a retired ID; finding R2-03).
6. A stored definition fails `rules.ParseLevel`. The guard always re-parses stored bytes and never builds a `Level` from columns.

- **Structure of the directory.** Before comparing, the guard also runs the structural tree checks of the shared checks (§3.5; task contract SR-K2), including: manifest presence and syntax, no ID twice in a manifest or in both, at most 15 IDs in `order.txt`, every manifest line has a file, every file's ID is listed, file name and content agree, `pathway` equals the directory, and no other entry in the tree; not solvability and not the position rules. It refuses on any failure (task contract SR-F6). Without this, a manifest line for a non-existent ID would move no position and the guard would pass while the next import fails. Consequence: any unexpected entry in the mounted directory (for example `lost+found`, an editor backup or a hidden file) makes the server refuse to start; the runbook says so (§6).
- **What it proves and what it does not.** It proves the database equals the mounted directory and that every stored definition is valid. It does not prove that the directory holds a reviewed commit's files (accepted risk in `prd.md`, D-17). It does not re-run the solvability check at startup (Level 1: the import already did; replaying the stored solutions with the Phase 01 replay is allowed). SQLite has no roles, so it also does not stop someone who holds the database file; the limits are in §5.
- **Raw bytes need stable line endings.** `.gitattributes` has only `*.golden.json -text` at the basis (`OBSERVED`), so a checkout with `core.autocrlf` could change level bytes. The contract adds `levels/** -text` (Level 1).
- **Operating consequence the owner confirmed.** An edit to an already-imported version file that is merged and then copied to the mount makes the import reject, and a restart of the server refuse to start, until the file is reverted or a new version is added. CI cannot see this, because it has no database. Provenance guidance (below) reduces the risk.
- **Provenance of the mounted files (A-03).** `PROPOSED` (Level 1, documented here and carried out in Phase 07): the operator takes the directory from a checkout or archive of a reviewed commit, mounts it read-only into the server, and compares the import report's hashes with that commit. Nothing here needs a new CI action, artifact, secret or write permission. A mechanism that does (an artifact upload, a deploy key, a registry) is Level 2 under ADR 0001 §3.4.
- **Default copy in the image.** Whether the image also carries a default copy of the levels is a Phase 07 choice (Level 1).

### 3.8 Schema and store rules

`PROPOSED`, binding behaviour is in the task contract. Follow the PRD data model (`prd.md` lines 112–116); plan 02's extra `created_at` on `levels` and its `order` column name are not followed (the PRD says `position`; no requirement needs a level timestamp, and `AGENTS.md` says not to scaffold speculative schema).

- **`players`:** `id` (128 bits from `crypto/rand`, stored as 32 lowercase hex characters unless the Phase 03 contract needs another wire form), `nickname` and `avatar` (stable keys, D-19), `recovery_code_hash` (nullable), `language` (`id` or `en`, default `id`; a `CHECK` constraint), `created_at` (injected clock).
- **`progress`:** columns per the PRD; unique `(player_id, pathway, level_id)`; `player_id` references `players` with `ON DELETE CASCADE`; `(level_id, level_version)` references `levels`; `pathway` is derived from the level row, not supplied by the caller. `star` is 0 or 1; `best_blocks` at least 1.
- **`levels`:** `id`, `version`, `pathway` (`CHECK`), `position` (nullable), `definition` (the exact bytes, as a BLOB or exact-preserving text); primary key `(id, version)`.
- **Recovery code.** Six characters from the Crockford Base32 alphabet, drawn uniformly from `crypto/rand`; entry is upper-cased, `O` read as `0`, `I` and `L` as `1`, other characters outside the alphabet rejected as "not found". Stored value: SHA-256 of the canonical code, hex-encoded, in a unique partial index. A collision on generation draws a new code (a small bounded retry). **Unkeyed, as the owner accepted (L-06):** the code space is 2^30, so a copy of the database lets anyone recover every pending code by enumeration, with about 10^9 hash computations (`INFERRED`: minutes, not measured). The hash hides codes from casual reading only. A server secret to key the hash would be a Level 2 decision (new secret to manage).
- **Recovery is atomic.** Finding a player by code and clearing the hash happen as one step, so two concurrent recoveries with one code succeed once.
- **Best result (FR-13, D-04).** The first solve sets `solved_at`; a star once earned stays; within one version the best block count never rises; a solve of a newer version replaces the record, keeping the earlier star and `solved_at`; a result for an older version than the stored one changes nothing; `level_version` never decreases. All in one transaction (task contract SR-G).
- **Delete** removes the player and all progress in one transaction and reports whether the player existed.
- **Nickname and avatar keys.** The key lists are fixed data in Go; the words and the pictures are Phase 04/06 content. The list sizes and content are an owner input needed before Phase 02 acceptance (DR-02-4). Phase 02 tests may use placeholder keys. The display word follows the translation file, so a nickname reads in the profile's current language (`INFERRED` from D-19; the owner should confirm this reading when approving).
- **Personal data.** The database file holds the player ID, which is also the only credential (`prd.md` API contract). The file must therefore be created readable by its owner only (Level 1 mode, such as 0600 for the file and 0700 for its directory). The store creates the file itself with that mode before the driver opens it, because the driver otherwise uses the process umask; the `-wal` and `-shm` files must also be owner-only, which the task contract's V-19 settles for the driver in use. The reproduction (Appendix A) observed the sibling files taking the database file's mode: 0600 when the file is pre-created at 0600, 0644 when the driver creates it under umask 022. V-19 remains the proof for the implementation. No log line may print a player ID beyond what Phase 03 specifies (SP-04).

### 3.9 SQLite settings, volume layout and operations

- **Every connection** has foreign keys on, WAL journalling and a busy timeout. Set through the connection string so each pooled connection gets them (the probe in Appendix A showed this holds on four pooled connections). The busy timeout value, the pool size and the `synchronous` level are Level 1. Locking mode must not be `EXCLUSIVE`, or the import could not write while the server runs.
- **Write transactions take the write lock when they begin** (an immediate transaction), so a read-then-write sequence cannot fail halfway with a lock error.
- **Directory volume.** WAL creates `-wal` and `-shm` files next to the database, so the mounted volume must be a directory, not a single file. `INFERRED` from SQLite behaviour and `OBSERVED` in the probe. SQLite documents that WAL needs shared memory on one host; network filesystems are not supported. Hosting is outside the MVP, so this is a Phase 07 note. The level directory is a separate, read-only mount.
- **Import against a live database.** One writer at a time with readers allowed. The import's transaction waits up to the busy timeout and then fails with a clear message; the server's short transactions cannot starve it. Proven by the two-process test in the task contract (V-12).
- **Configuration.** The database path and the level directory come from arguments or configuration; no secret is needed in this phase (Phase 03 owns configuration). Nothing writes a `.env` or a credential.
- **Migrations (standard library only).** Forward-only SQL files embedded with `embed`, applied in order inside transactions, the applied version kept in the database (for example `PRAGMA user_version`), a repeated run changes nothing, a failed migration or a database newer than the program refuses to start. The version is read and the migration applied inside one transaction that takes the write lock at its begin, so the import and a server start migrating one fresh database together cannot fail with "table exists" (task contract SR-M5). No down migrations.
- **Seams.** The store takes an injected clock and an injected random source (default `crypto/rand`), so time-dependent and collision behaviour are testable. `internal/rules` keeps its no-clock, no-randomness rule.

### 3.10 Repository and CI changes this ADR makes necessary (Level 1)

- `.github/workflows/ci.yml`: update the comment at line 24; optionally add a `go mod verify` step (no new action). The two pinned actions, `permissions: contents: read`, triggers and runner label do not change. Raising `timeout-minutes` is Level 1 if a measured build needs it (cold build of the probe: about 8 seconds locally, `UNVERIFIED` on a runner).
- `.gitignore`: add SQLite files (`*.db`, `*.db-wal`, `*.db-shm`, `*.sqlite`, `*.sqlite3`). At the basis none is ignored (`OBSERVED`, lines 1–34), so a local database with player IDs could be committed (finding R2-06).
- `.gitattributes`: add `levels/** -text`.
- `go.mod` gains the §3.1 `require` lines; `go.sum` appears and is committed.

## 4. Alternatives considered

| Alternative | Status | Reason not proposed |
| --- | --- | --- |
| `github.com/ncruces/go-sqlite3` v0.39.0 | Evaluated; acceptable alternative (Level 2 choice) | Pre-1.0; unwanted start-up notice from its `embed` package; fewer modules (four in the build). The owner may prefer it |
| cgo SQLite driver | Not proposed | Needs a C toolchain in the image; plan 02 line 31 asks for pure Go |
| `zombiezen.com/go/sqlite` | Not evaluated beyond release metadata | Last release 2025-05-23 |
| Level files embedded in the image | Rejected | Contradicts D-17 (no image rebuild per level change) |
| Import automatically at server start | Unapproved (Level 2) | Removes the D-18 refusal when the directory is ahead of the database |
| Build a `Level` from stored columns | Rejected | Columns are query aids; the rules must re-check every level they receive |
| Extra `definition_sha256` column | Not proposed | Redundant with a byte comparison; the PRD data model has no such column |
| Keyed recovery-code hash | Unapproved (Level 2) | Needs a server secret; owner chose unkeyed (L-06) |
| Pathway order inside the level JSON (new `position` field) | Rejected | Changes the level schema (`schema_version`), Level 2; owner chose a manifest |
| JSON manifest in the level directory | Rejected | Collides with the checker's `*.json` rule (R2-02) |
| Migration library, ORM or query builder | Unapproved (Level 2) | New modules; owner approved standard-library migrations only |

## 5. Consequences, risks and compatibility

- **Positive:** one check implementation for CI and the import; levels reach a running deployment without an image rebuild; best-result and recovery rules are testable against the real driver.
- **Weaker provenance (accepted risk, PRD).** The server can no longer tell whether the mounted files are the reviewed commit's.
- **Permanent rows.** A mistaken level cannot be removed; it can only be superseded by a new version or a new ID. Every version file must stay in the repository and the mount for ever, or the server refuses to start (D-18). Retiring or reordering after launch changes what players see unlocked; the mechanism exists (§3.5, §3.6), the **policy is an open owner question** (§7, OQ-02-2).
- **Fresh volume.** The first start after creating a volume needs the import first (D-17). Phase 07's done-when "`docker run` with a fresh volume serves the app" (`07-…:64`) must be reworded to include it.
- **Availability.** A crash-restart between copying files to the mount and running the import makes the server refuse to start.
- **Direct database access (a limit stated next to the provenance risk; accepted by the owner on 2026-12-12, option (a): accepted as written, `REPORTED`; the mitigation is owner-only files and operating practice).** SQLite has no roles; whoever can write the database file is not stopped by anything in this phase. Such a holder can: delete a level row together with its file and manifest line, which nothing detects unless a progress row references it and the editing connection has foreign keys on (they are off by default in a new connection); insert a parseable but unsolvable row with a matching file, which the guard passes because it re-parses but does not replay, so "only checked levels" (task contract INV-3) holds for the store's own code paths only; and edit the database while the server runs, which the guard catches only at the next start. The mitigation is operating practice (Phase 07: owner-only files, no write access for anyone else). The two hardenings stay optional Level 1 choices and neither is mandated: the guard replays the stored solutions (the Phase 01 replay, R-V1), and database triggers refuse DELETE on `levels` and UPDATE of a level's `id`, `version`, `pathway` and `definition`.
- **A running server sees an import at once.** Level reads go to the database (D-02), so after an import commits, a running server serves the new levels and positions before the restart. D-17 says "then restart"; whether the server must be restarted for correctness, or the guard re-run, is a Phase 03 and 07 matter (note, not decided here).
- **Unkeyed recovery hash** is reversible by enumeration (§3.8). Accepted.
- **Dependency growth** from zero to ten modules (§3.1).
- **Compatibility:** there is no existing database or data, so nothing to migrate. The schema is the first version.

## 6. What this ADR deliberately does not decide

- HTTP stack, routes, request limits, logging, `/healthz`, the server's configuration and its use of the guard — Phase 03 (including whether a retired level can still be fetched or run).
- Dockerfile, runtime image, non-root user, volume mount paths, the operator runbook and first-run steps — Phase 07.
- Level content, the 30 levels, hints and the CI step pointing at `levels/` — Phase 06.
- Backup and copy handling of the database file — Phase 07 runbook. Any copy of the file (a backup, a snapshot, a copy to a laptop) is equivalent to every player's credential, because the player ID is the only credential; it needs the same access control as the file itself.
- The run-as user of the one-off import container — Phase 07 runbook. Because the file and its directory are owner-only (§3.8), the import must run as the same user as the server, or it cannot open the file.
- The content of the mounted level directory — Phase 07 runbook. It must contain only the level tree as checked in CI; a stray entry makes the server refuse to start (§3.7).
- The ownership and mode of an existing volume directory — Phase 07 runbook. The store does not change the mode of an existing database directory or file (task contract SR-X3), so the runbook sets the volume directory's ownership and mode (owner-only, not writable by others).
- Nickname and avatar list sizes and content — owner, Phase 04/06; needed before Phase 02 acceptance.
- Post-launch policy for reordering or retiring levels — owner (OQ-02-2).
- Any change to the level schema or to the PRD beyond D-17 to D-19.

## 7. Open questions / required approvals

1. **Approval of the exact driver and module set** (§3.1): **approved** by the owner on 2026-12-12: `modernc.org/sqlite` v1.64.0 and the ten modules. Level 2, decided.
2. **Approval of the amendments to ADR 0001** (§3.2): **approved** on 2026-12-12. Level 2, decided.
3. **PRD wording D-17 to D-19** (`docs/prd.md`): **approved** on 2026-12-12 with this ADR, including the reading in §3.8 that a nickname follows the translation file.
4. **OQ-02-1 (before Phase 02 acceptance):** the sizes and content of the nickname and avatar key lists.
5. **OQ-02-2 (before launch, not blocking):** the policy for changing the order of, or retiring, levels after launch (who may do it, and whether players are told). Phase 02 builds the mechanism without prejudging it.
6. **OQ-02-3 (informational):** a stricter reading of "repeat from level N" (levels at or after N must allow the block) is not enforced (§3.5).
7. **Direct database access limits (§5): decided** by the owner on 2026-12-12, option (a): accepted as written, mitigated by owner-only files and operating practice (Phase 07); guard replay and triggers stay optional Level 1. Confirmed with the approval of this ADR.

No other Level 2 question blocks this ADR.

## 8. Known source discrepancies (reported, not edited)

- Plan `02` line 62 names the ordering column `order`; the PRD says `position` (also ADR 0001 §8). This ADR uses `position`. Plan 02 also lists `created_at` on `levels`, which the PRD does not.
- Plan `02` line 6, plan `00` §00.10 (G-10 "Open") and `README.md` line 76 still describe G-10 as open; D-17 answers it.
- Plan `07` line 64 ("`docker run` with a fresh volume serves the app") needs the first-run import (D-17).
- Plan `00` line 10, README lines 7 and 57, "PD-001–006" and PRD line 173: unchanged known discrepancies from earlier reviews (not material here).

## 9. Traceability and related documents

| Source | Used for |
| --- | --- |
| `prd.md` data model, FR-01, FR-03, FR-13, FR-15, SP-02, SP-06 | §3.8 |
| `prd.md` FR-05 and the pathway table | §3.5 (position, unlock-point rules) |
| `prd.md` FR-06, D-02, D-03, D-17, D-18 | §3.5 to §3.7 |
| `prd.md` D-19 | §3.8 |
| `prd.md` NFR-06 | §3.9 |
| ADR 0001 §3.3, §3.4, §5, §6 | §3.1 to §3.3, §3.10 |
| `docs/tasks/01-rules-core.md` §5, §10, INV-7, V-16 | §3.2, §3.3 |
| `cmd/levelcheck/check.go` (`package main`, `isLevelEntry`) | §3.4, §3.5 |
| `docs/tasks/02-persistence-and-level-store.md` | the contract that uses these conventions |

## 10. Source identity

Drafted against commit `d4217c02e05020bcad1b4e289ee7c1bd131f3ebe` on branch `phase-02`. The only tracked change at drafting is the PRD amendment. Verified with `sha256sum` on 2026-12-12:

```text
032267be4de8a09f7feab254266e0324e2ac922d1fc5b93217af0b7ed524d958  docs/prd.md   (working tree, with the D-17 to D-19 draft; not committed)
f621fad781c893f26c8318d087caffa6c49114c8d6dee7ee5e4b2bf06b397212  docs/implementation-plan/00-implementation-overview.md
b6275f3f7e5b66319f8d198aee88ef84caa11ab407c43161d0eb68c9ec89278e  docs/implementation-plan/02-persistence-and-level-store.md
529d3c15866e3dea5766cfffd4daca2ce01e3e47c8a601fb32821160ec7ed9aa  docs/adr/0001-backend-layout-toolchain-and-ci.md
0003b63938a246b64409aad2b79c959947b2f561647fadfc8c88bc519d3ba2f8  docs/tasks/01-rules-core.md
3adbeb32c5fc9c299390032322740e55cd7938d0c8975685d9c84cb0c7ac6c76  go.mod
d6714286a18d8ed9349e5544e3d3d0f96f583595c6f8b29b4a726a9bcb7a5b64  .github/workflows/ci.yml
d5715da5afb3b0e6b0b6727084ef17a6ea9ebe0611f69e423e49534b4c45dcb7  .gitattributes
bd84dd03bcc0a47fe390ddfb979bfbe8680298f48d229c0115aa398ecc6f156c  .gitignore
79b2f302e83736128c0fea721a150f2b17d6cfa5f3a82dedcffe9cfbabda164b  cmd/levelcheck/check.go
b8a1454b1af10422e2c168c1d852368f6c2edec55556f44d01fd1e8af75b7070  internal/rules/imports_test.go
```

If the PRD draft changes before approval, its hash changes and this list is updated with it.

---

## Appendix A — Driver evidence (gathered 2026-12-12 with network access, all in a scratch module outside the repository)

**Procedure.** A separate empty Go module with its own module cache and build cache, the local go1.27.4 toolchain only (no toolchain download), `CGO_ENABLED=0`. Nothing was run inside the repository and no repository file was changed.

1. `go list -m -json <module>@latest` for each candidate: `modernc.org/sqlite` v1.64.0 (2026-12-01, go 1.26.0), `github.com/ncruces/go-sqlite3` v0.39.0 (2026-12-09, go 1.26.0), `zombiezen.com/go/sqlite` v1.4.2 (2025-05-23, go 1.23.0).
2. For the two evaluated candidates: `go get`, `go mod tidy`, `go list -m all`, `go list -deps -f '{{with .Module}}…{{end}}' .`, `go mod verify`. Result for the proposed driver: 26 modules in the graph, ten in `go.mod` (§3.1), eight supplying packages on linux/amd64, "all modules verified". Result for the alternative: 18 in the graph, four supplying packages, "all modules verified".
3. A probe program (one file, `database/sql` only) built and run against each driver. For the proposed driver, observed output: foreign keys on, busy timeout 5000 and WAL on each of four pooled connections; a cascade delete removed the child rows; an insert with a missing parent was rejected as a foreign-key violation; `-wal` and `-shm` files existed while the database was open; a second process holding a write transaction for 400 ms did not block a read in the first process, and a write in the first process waited about 330 ms and then succeeded; both commits were present afterwards. The alternative passed the same probe (write waited about 252 ms) and printed a notice about importing its `embed` package, twice (once per process). Cold build: about 7.5 s and a 10.1 MB binary (proposed), about 8.6 s and 14.2 MB (alternative).
4. `govulncheck` (latest at the time) on each probe: **0 vulnerabilities affect the proposed probe's code**; findings reported at the module level were all in the Go standard library at go1.27.4 (fixed in go1.27.5) and none in a third-party module. The alternative's probe reached one standard-library issue (GO-2026-7038, `encoding/json/v2`) through its call path.
5. Licences read from each module's `LICENSE` file (§3.1 table).

These checks are evidence for the choice. They are not the future implementation's tests and prove nothing about the repository's code.

**Reproduction status.** The independent draft-specification review, round 1, found this evidence internally consistent but did not reproduce it: it had no network access. The evidence was then reproduced independently on 2026-12-12 (`OBSERVED`), in a scratch module outside the repository with its own caches, local go1.27.4, `GOTOOLCHAIN=local`, `CGO_ENABLED=0`, and network access limited to the Go module proxy and checksum database. Result by claim:

- **Release.** `modernc.org/sqlite` v1.64.0, released 2026-12-01T02:31:14Z, its `go.mod` says go 1.26.0; `@latest` also resolves to v1.64.0. Matches.
- **Module set.** `go get` and `go mod tidy` (nothing pinned) produced exactly the ten `require` lines and versions of §3.1. Matches.
- **Graph.** `go list -m all` printed 26 lines, the main module included (25 dependency modules). Matches.
- **Build.** `go list -deps` showed eight third-party modules supplying packages; `go-isatty` and `go-strftime` are not among them, and the package `modernc.org/sqlite/vec` is not in the build. Matches.
- **Verification.** `go mod verify` printed "all modules verified". Matches.
- **Hashes.** All ten `h1:` lines below are present byte for byte in the scratch `go.sum`. Matches.
- **Licences**, read from the `LICENSE` files. BSD-3-Clause: sqlite, libc, mathutil, memory, uuid, bigfft and `x/sys`. MIT: go-humanize, go-isatty and go-strftime. `LICENSE-SQLITE` says "SQLite Is Public Domain". `LICENSE-SQLITE_VEC` is MIT, and `LICENSE-3RD-PARTY.md` says sqlite-vec is linked only when `modernc.org/sqlite/vec` is imported, which is not in the build. Matches §3.1.
- **Behaviour probe**, rebuilt independently (`database/sql` only; connection string with `_pragma=foreign_keys(1)`, `_pragma=journal_mode(WAL)`, `_pragma=busy_timeout(5000)` and `_txlock=immediate`). Foreign keys on, WAL and busy timeout 5000 held on each of four pooled connections. A cascade delete worked and an insert with a missing parent was rejected as a foreign-key violation. `-wal` and `-shm` existed while the database was open and were gone after close. A second process held `BEGIN IMMEDIATE` for 400 ms: the first process's read did not block, and its write waited about 430 ms (three runs, measured from the child's ready signal) and then succeeded; both commits were present. The 330 ms in step 3 was measured differently; the claim (a write waits, then succeeds) holds. The driver printed nothing to standard output or error. Cold build 7.5 s, binary about 10.1 MiB.
- **File modes** (under umask 022, in a 0700 directory). With the database file pre-created by the program at 0600, the database, `-wal` and `-shm` were all 0600. With the file created by the driver, all three were 0644. So the driver gives the sibling files the database file's mode, and the store must pre-create the file (task contract SR-X3). V-19 remains the proof for the implementation.
- **Alternative.** `github.com/ncruces/go-sqlite3` v0.39.0, released 2026-12-09T15:49:22Z, go 1.26.0 (release metadata only).
- **Not reproduced.** The vulnerability scan of step 4: `govulncheck` was not installed, so no scan was repeated.

**`go.sum` `h1:` hashes of the ten module zips** (from `go mod tidy` in the scratch module; the implementation's `go.sum` must contain these lines):

```text
github.com/dustin/go-humanize v1.1.0 h1:dbKTrvD0klcbBV/h4AWJdMuZogJACoMlvWIWZ5b2xWg=
github.com/google/uuid v1.6.0 h1:NIvaJDMOsjHA8n1jAhLSgzrAzy1Hgr+hNrb57e+94F0=
github.com/mattn/go-isatty v0.0.24 h1:tGZZoVgT/KiqK1c8ocVLeDS8BSWMRd47J3Lbz7vsReI=
github.com/ncruces/go-strftime v1.1.0 h1:vtPmPWMkb539RGV9WpWT9EwJGvrOCKvMNI4obWL47Hk=
github.com/remyoudompheng/bigfft v0.0.0-20230129092748-24d4a6f8daec h1:W09IVJc94icq4NjY3clb7Lk8O1qJ8BdBEF8z0ibU0rE=
golang.org/x/sys v0.49.0 h1:XbzkgYJHdqh/8m2Uu0W/dQv8nktxx4BFHp1M0gROTXA=
modernc.org/libc v1.80.1 h1:ejn7HtTV3GknNKbklqWQ1nvUrfX8mTxs1D+xp/JQwy4=
modernc.org/mathutil v1.7.1 h1:GCZVGXdaN8gTqB1Mf/usp1Y/hSqgI2vAGGP4jZMCxOU=
modernc.org/memory v1.12.1 h1:nFMiWrpStgZczNl6XI9GnIk/rWhYIyHGUaR04pGbp9g=
modernc.org/sqlite v1.64.0 h1:xCoLcRc2g33gLkmaRrcsJLitr4TRMQGGb3H4HYs3mbM=
```

The scratch `go.sum` has 50 lines in total: 25 `/go.mod` hashes and 25 zip hashes. The 15 zip hashes beyond the ten above belong to modules of the graph that are not in `go.mod`. Only the ten lines above are part of the approval.

## Appendix B — Decision fidelity

| Decision | Affirmative rules | Negative rules | This ADR | Task contract | Evidence |
| --- | --- | --- | --- | --- | --- |
| D-02 | Serve levels from the database | The server does not serve a level from a file | §3.7 | SR-F3 | V-13 |
| D-03 | Import rejects the whole batch; guard refuses to start on difference | No partial import | §3.6, §3.7 | SR-L2, SR-F1 | V-10, V-11 |
| D-04 | New version never removes a solve, unlock or star | Best count not compared across versions | §3.8 | SR-G2 to SR-G6 | V-7 |
| D-05, D-06 | New code invalidates old; hash only; single use; forgiving entry | Plain code never stored; no distinguishable failure | §3.8 | SR-R1 to SR-R6 | V-4, V-5, V-19 |
| D-11 | Language stored; default `id` | Only `id` and `en` | §3.8 | SR-P1, SR-P3, SR-S2 | V-4, V-6 |
| D-17 | Mounted directory; import against live database; import repeats CI checks; first import before first start | No new image per level change; no auto-import | §3.5 to §3.7 | SR-K1, SR-K5, SR-L1, SR-L8, SR-L10, SR-X1, SR-X2 | V-9, V-10, V-12, V-17 |
| D-18 | One file per version; two-way refusal; rows never deleted | No row deletion by any function | §3.6, §3.7 | SR-S3, SR-L3, SR-L6, SR-F1 | V-3, V-10, V-11 |
| D-19 | Stable keys for nickname and avatar | No word or art stored | §3.8 | SR-P1, SR-P3, SR-P5 | V-4 |
| Owner (L-06) | Unkeyed SHA-256 hash of the canonical code | No server secret | §3.8 | SR-R3 | V-5 |
| Owner (L-03) | Pathway order in a manifest | No level-schema change | §3.5 | SR-K2, SR-K3 | V-9 |
