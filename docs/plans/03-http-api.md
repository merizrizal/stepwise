# Phase 03 — HTTP API — Implementation Plan

## 1. Plan Identity and Objective

- **Plan status (planner self-assessment):** `PLAN_READY`. This is **not** independent plan acceptance, not `PREFLIGHT_PASS`, and not permission to implement. The contract-level `PREFLIGHT_PASS` of the Phase 03 task contract (on `436c516`) does **not** cover this plan (it ran when no plan existed).
- **Approval:** approved by the product owner on 2026-12-20 (the owner's message "For now I accept and approve the document", `REPORTED`), recorded by the committing session at commit time. No independent plan review was run. Approval alone authorizes no implementation. The recommended path from here is: a plan-level implementation preflight in a fresh session, recorded as a later section of this file (the Phase 02 plan §13 is the precedent); then a separately authorized `chunked-implementation` run. The preflight ran on 2026-12-20 and returned `PREFLIGHT_PASS` (§13).
- **Task boundary:** exactly the approved task contract `docs/tasks/03-http-api.md` (§4 in scope, §5 excluded), governed by ADR 0003 and the PRD amendment D-20 to D-22. Nothing from Phases 04 to 07.
- **Objective:** expose the rules core and the store through the v1 API so the whole server-side loop works without a browser: the nine PRD endpoints plus `/healthz`, a server command that refuses to listen unless the database equals the mounted level directory, request limits and the failed-recovery cap, JSON logs with a derived player tag, and the contract, performance and load suites (task §1).
- **Project mode:** **partially implemented (existing project).** Phases 01 and 02 are accepted and merged. `OBSERVED` at planning: 114 tracked files; `internal/rules`, `internal/levelset`, `internal/store`, `cmd/levelcheck`, `cmd/levelimport` and `.github/workflows/ci.yml` exist. There is no HTTP server, no configuration code, no logging code, no limiter and no `/healthz`; no `internal/api`, `internal/limit`, `internal/applog` or `cmd/stepwiseserver`.
- **Planning date:** 2026-12-20.
- **Repository base:**
  - branch `phase-03`;
  - HEAD `436c5161177ca7efa5072f784953a45bb9db17af` ("docs(api): approve Phase 03 PRD amendment, ADR 0003 and task contract");
  - tree `89f69c581c1331358dc195eba60cc84ad5d266a3`; parent `d97693560df15c2570a8b5734eb35ae94c3648be` (the Phase 02 merge, `d976935`);
  - clean working tree (`git status --short --untracked-files=all --ignored` printed nothing), no stash;
  - the local `origin/phase-03` equals HEAD and `origin/main` is `d976935`. The remote was **not** fetched, so its state, and the state of CI on `436c516`, is `UNVERIFIED`.

  `OBSERVED`. The only change at the end of planning was this plan file, which was new and untracked until it was committed.
- **Source-access limits:**
  - None for the repository sources.
  - The PRD's embedded architecture diagram is not readable as text; the PRD text governs.
  - The contract-level preflight report was reply-only. Its durable record is handoff 060 (Appendix A), **kept outside this repository**; the findings P3-PF-01 to P3-PF-07 are restated here in §6 and §11.
  - The two independent draft reviews of the contract (rev 1 and rev 2) are working documents kept outside this repository. Rev 3 was **never independently reviewed as a draft** (task 03 status line).
  - `docs/implementation-plan/03-http-api.md` is a roadmap proposal; it is input, not a ladder.
- **Execution authorization:** **not granted** by this plan. A separate, explicit instruction is required (§12).
- **Requested execution mode:** `UNSELECTED` (gate G60-X not given). Recording a mode would not authorize it.
- **Executor compatibility:** checked against the installed `chunked-implementation` skill (entry point, core safety contract, delivery-execution contract, execution policy) on 2026-12-20. The installed skill carries no version identifier, so compatibility is recorded by content, not by version (§8).
- **Controlling ladder:** **this document is the only controlling chunk ladder for Phase 03.**
  - The roadmap file `docs/implementation-plan/03-http-api.md` is **proposal input only**. Its estimate (3.5 to 5.5 engineer-days), its "eight endpoints", its "None blocking" and its logging and cap wording are superseded by the approved contract (§11 K-12). It must not be executed or overwritten.
  - No ADS exists.
- **Approval and preflight evidence:**
  - PRD amendment D-20 to D-22: the owner's message of 2026-12-20, "I accept and approve the documents" (`REPORTED`); decisions DR-1 to DR-3 given earlier the same day (`REPORTED`). Committed in `436c516` (eight hunks, `OBSERVED` by handoff 060).
  - ADR 0003 (rev 3) and task 03 (rev 3): the Status lines read "Approved by the product owner on 2026-12-20". `DOCUMENTED`. The approval was added to those lines by the committing session at commit time, not as owner-authored text. Two independent reviews covered rev 1 and rev 2 (both `DRAFT_SPEC_READY`, no blocking finding); rev 3 applies their findings and was not re-reviewed. The committed bytes differ from the authoring session's rev 3 text only by that status-line edit (handoff 059 §1.2): **explained, not drift**.
  - Contract-level preflight: `PREFLIGHT_PASS`, `INITIAL` pass, round 1, on `436c516`, in a fresh session (`REPORTED`; ten of ten gates `PASS`; findings P3-PF-01 to P3-PF-07, none blocking, no Level 2 request). **It checked no plan.**
  - Owner confirmation of Q4 to Q8: **not given as a separate statement** (gate G60-Q default). The defaults of task 03 §12 stand as the defaults approved with the documents (finding P3-PF-03); an explicit owner line is an open, non-blocking owner item (§11 K-3).

Smallest meaningful outcome within this scope:

```text
POST /players -> bearer ID -> GET /players/me -> GET levels -> POST /runs -> EncodeResult bytes + progress saved
  -> next level unlocked -> DELETE /players/me -> 204 -> next call 401
start: Open -> Migrate -> CheckDrift(level dir) -> listen; any error exits non-zero before listening
```

## 2. Source Materials and Authority

Hashes were verified at planning with plain `sha256sum -c` from the repository root: the 37 repository files below plus the owner's global agent instructions, 38 of 38 OK. `OBSERVED`.

| Source ID | Document or area | Revision / SHA-256 | Role and authority | Access |
| --- | --- | --- | --- | --- |
| S1 | `docs/prd.md` (PRD v0.2, D-01..D-22, "Accepted risks") | hash below; at `436c516` | **Product truth.** Governs behaviour | Read in full (221 lines) |
| S2 | `docs/tasks/03-http-api.md` (rev 3, approved) | hash below | **Approved delivery boundary** (HR rules, INV, V rows, §10 authority, §11 completion, Appendices A to C) | Read in full (402 lines) |
| S3 | `docs/adr/0003-http-server-api-conventions-and-operations.md` (rev 3, approved) | hash below | **Approved implementation constraint** (stack, layout, configuration, startup, logging, limits, cap, wire conventions, run and unlock rules, health, verification environment) | Read in full (343 lines) |
| S4 | `docs/adr/0001-backend-layout-toolchain-and-ci.md` (approved; amended by ADR 0002 §3.2) | hash below | Approved constraint (layout, commands, CI, test conventions) | Read in full (206 lines) |
| S5 | `docs/adr/0002-persistence-level-store-and-sqlite-driver.md` (approved) | hash below | Approved constraint: module set, store boundaries, drift guard, K-16, §5 and §6 consequences | Read §1 to §9 (lines 1 to 289) in full; the §10 hash list and Appendix A (driver reproduction) not read |
| S6 | `docs/tasks/02-persistence-and-level-store.md` (accepted) | hash below | Accepted Phase 02 behaviour to preserve (SR-X4, SR-X5, SR-P, SR-R, SR-G) | Named rules read; the file was not re-read in full. Its rules are restated by S3, S2 and `go doc` |
| S7 | `docs/tasks/01-rules-core.md` (accepted) | hash below | Accepted Phase 01 behaviour (§3.2 program format and strict parse, R-P1 to R-P7, §3.5 star rule) | §3.2 to §3.5 read |
| S8 | `docs/plans/02-persistence-and-level-store.md` and `01-rules-core.md` | hashes below | **Format precedent** only | Plan 02 read in lines 1 to 590 and 850 to 1014 (identity, §2 to §8, Chunks 0 to 4, Chunk 20, §10 to §13); Chunks 5 to 19 not re-read (same structure). Plan 01 not re-read |
| S9 | Roadmap plans `docs/implementation-plan/00` and `03` to `07` | hashes below | **Proposals**; consumers of Phase 03 | Plan 03 read in full; plan 00 lines 1 to 20 and a search for logging, G-07, estimates; plans 04 to 07 searched for health, client, import and mount expectations only |
| S10 | Code at `436c516`: `go doc` of `internal/store` and `internal/rules`; `cmd/levelimport/{main,import}.go`; `.github/workflows/ci.yml`, `go.mod`, `.gitignore`, `.gitattributes`; `internal/store/{keys,store}.go` (settings); `internal/rules/imports_test.go` (names); `internal/store/{helper_unix,live,secrecy}_test.go` and `cmd/levelimport/import_unix_test.go` (seam names); fixtures; the standard library facts `net/http/server.go:1964` and `:2925`, `request.go` `MaxBytesError` | hashes below for the listed files | **Current-state evidence** | Read (targeted) |
| S11 | The owner's global agent instructions (kept outside this repository) | SHA-256 `e5a3858f…744a` | Repository-independent working rules | Read in full |
| S12 | Handoff 060 and its instruction; handoffs 059 and 058 (working documents kept outside this repository) | — | Context: preflight ledger, discrepancies, risks, corrections to the label paths | 060 and its instruction read in full; 059 §0.1, §5, §6; 058 §3, §5, §6 and Appendices A to D |
| S13 | Installed `chunked-implementation` executor skill | no version field | Executor contract (§8) | Read (entry point and three references) |
| S14 | Installed planner skill and references | no version field | This plan's form | Read |

Full SHA-256 values of the repository sources (verify with plain `sha256sum -c` from the repository root):

```text
ac6b1c7730a3ee5df8600efd61c59a9fb4cfc4d70f9001dda9d8617eaa4c1d79  docs/prd.md
f621fad781c893f26c8318d087caffa6c49114c8d6dee7ee5e4b2bf06b397212  docs/implementation-plan/00-implementation-overview.md
6a7e0b919036df8f4d59d63ef16757770ad413d933376cdb32e1abb1c75cb3f8  docs/implementation-plan/01-rules-core.md
b6275f3f7e5b66319f8d198aee88ef84caa11ab407c43161d0eb68c9ec89278e  docs/implementation-plan/02-persistence-and-level-store.md
61406913a0b13aa21d54a071fd12eb74303e02214e83a4b1028253fde0f6bcd6  docs/implementation-plan/03-http-api.md
bec15416dece9d04442c01f5388aa754b04e3a7092fb7c703f4df03b03badeb4  docs/implementation-plan/04-web-app-shell.md
04603a1c3e1cd1092950b22a4226d455fe0b24379c4b13a171489db5cf4c11c6  docs/implementation-plan/05-play-experience.md
173fcaa886d070b21df3c1140ab2fff8778235fcaeebefbf2c6288fc49c93e28  docs/implementation-plan/06-level-content.md
1c8251015e358f30f13adffa9858b79c8d064697e13e27b655f740259b563bea  docs/implementation-plan/07-packaging-and-launch-readiness.md
529d3c15866e3dea5766cfffd4daca2ce01e3e47c8a601fb32821160ec7ed9aa  docs/adr/0001-backend-layout-toolchain-and-ci.md
2ba244e8b01ace44e021020cd570f43de4f5b20290b7f54ad75bb269f3f67691  docs/adr/0002-persistence-level-store-and-sqlite-driver.md
292280f8d830acf301e2bca2d8220ed215da55a44536c84a2d42aac063b82ef5  docs/adr/0003-http-server-api-conventions-and-operations.md
0003b63938a246b64409aad2b79c959947b2f561647fadfc8c88bc519d3ba2f8  docs/tasks/01-rules-core.md
47cfdacb8d001def409b71db3fa169070a143852c696c42a6f6b2a44e09770b4  docs/tasks/02-persistence-and-level-store.md
5b8c4eec5f8d6a24b87002f56afa6b3488b128f80e906df594f9833deeb3533a  docs/tasks/03-http-api.md
9553e161670ed14e395c856adc922f20900db37c7d6592e5986ad5eb2bf89e37  docs/plans/01-rules-core.md
833721f6e49c1114458fba315feebc4df36840143f11d2f8e7bedec63df09a2c  docs/plans/02-persistence-and-level-store.md
c7ff575f3d21a91bf4247c4b5ce9bb4f55e80a131131c2e52e0ed6753101b263  README.md
8cb2503c443f3598c1c0d03683e8e0b53a94fd350b45251344a92cbaf73c01de  go.mod
24bf32b0b94b1fd084238b2df1c77a788bc0f503e647e2f6b534ac549d26af8a  go.sum
825438e1b831983d8ce72f34260e9e6de9101b4b048cf16c2537fb132a1edef4  .github/workflows/ci.yml
af28b57833adde030f3dcb61bbe9e5bc347a59a85eb77b2cb415e07ad442bb05  .gitattributes
f30dcda4362cadcadfa8594088a194f09ff2383aa0197d763ebd8b92f2432ae3  .gitignore
8051777548000aa9e2cc63ca9de18b87c184e82ad9737889ed682df5cb625de8  internal/store/keys.go
4416171e389c24ef55d9399cb42f6ac21e75a49e69ffabae953670c9628c7725  internal/store/store.go
345576327ab711f9335ae25991cf5b71f603bcc0b91c705bd765fad7ef3b6022  internal/store/migrate.go
c07430fc3423f691d40923f002ae24e51bf8b7e46f6be5d9fe6c3ff07278385a  internal/store/players.go
83a2b6c2a89a355bf20355d7e5da14c65bc6d59d50f23fe72c6fda92f48eae1c  internal/store/progress.go
7f3436c3509491cdf372addd963023d5f80f4d2f0b43b02130663a4b1c33f682  internal/store/levels.go
bdab1870b8ae5c60beff1cd5861fe0f40e429460a1431a9da390dcdd8b473460  internal/store/guard.go
0cbcb392b11b343cb497f2aa8c2e26b2ae39a13d5055f1a72be9efebc2aaf42b  internal/store/import.go
3fbdf58b57d195511cfc4658956c892fe2a6f5d6370faba7e0b5d82e9e8390a8  internal/store/recover.go
33e6b51a642c7f239e619624e924ca556e4802a2e6eac4f2bfc8cbdaafe57b49  internal/store/recovery.go
0c9a0c4c92b908872ff795320989a9d7d8b89ff8ddd64db272c6de9d51379706  cmd/levelimport/main.go
8966fe390e9829bdd137127a364c99d75a4e00218a765f5bc9dd8647f1254818  cmd/levelimport/import.go
83d586524f18bbd55b3506d2b4a3b1f69d4a8ec34076b0d317266a28090c5de8  cmd/levelcheck/check.go
68eeef05797118fa30a0697e59825c1ddf29e8ffe7419730091f625235b97609  internal/rules/imports_test.go
```

The tree hash `89f69c581c1331358dc195eba60cc84ad5d266a3` pins every other tracked file. This plan itself is **not** in the block; once it is committed, Chunk 0 records its hash (the execution instruction names the expected value, as Phase 02 preflight finding PF-04 required).

**Historical text inside the approved documents is not drift.** Task 03 lines 6, 8, 12, 45 and 305 and ADR 0003 lines 7, 53 and §10 still say "uncommitted", "draft" or "not committed" and list a drafting basis (`d976935`). The Status lines and commit `436c516` control (preflight finding P3-PF-01). The plan does not edit them.

**Precedence:**
1. The PRD governs product behaviour.
2. ADR 0001 (as amended by ADR 0002 §3.2), ADR 0002 and ADR 0003 constrain implementation.
3. Task 03 bounds the delivery and fixes the engineering rules (HR-*). Tasks 01 and 02 are accepted predecessors that must be preserved.
4. The roadmap plans `00` to `07` are proposals.

The owner's global instructions add these working rules: read the PRD first; work only on the approved task; no speculative scaffolding; escalate on requirement conflicts, needed architecture changes, scope expansion or weakened safety; never claim an unrun check; implementation and review in separate sessions; no push, merge, deploy or credential changes without an explicit instruction.

**Privacy rule (owner; mandatory for every tracked file, this plan and all executor output that lands in the repository):** no absolute local path, user name, machine detail or handoff-folder path. Outside documents are named by role.

**Label corrections carried from handoff 060 §0.1** (the invoking messages of the earlier units mislabelled two documents): the contract this plan serves is `docs/tasks/03-http-api.md`; the architecture decision is `docs/adr/0003-http-server-api-conventions-and-operations.md`; `docs/tasks/02-persistence-and-level-store.md` is the accepted Phase 02 predecessor, **not** the target; `docs/implementation-plan/03-http-api.md` is a roadmap proposal, not the file this plan replaces.

**Consistency checks at planning** (`OBSERVED` by reading):
- The nine endpoints plus `/healthz` agree across the PRD API table, ADR 0003 §3.9 and task 03 §3.
- The precedence lists, the error vocabulary, the cap numbers (100 / 10 min / 10 min), the first-window maxima (120, 80, 1,800, 60) and the unlock rule agree between ADR 0003 and task 03.
- The log-tag derivation and both known-answer vectors agree between ADR 0003 §3.5 and HR-G4.
- The task lists 61 `HR-` rules: D 6, S 7, A 5, P 7, L 9, U 3, R 10, G 7, E 7. `HR-L9` is written between `HR-L6` and `HR-L7` in the file (order L1 to L6, L9, L7, L8). The coverage map lists all 61 by ID.
- No conflict found between the PRD, ADR 0003 and task 03. Known documentation-only discrepancies are in §11 K-12.

## 3. Scope and Guardrails

**Included** (task §4, cited, not copied):
1. `cmd/stepwiseserver` (new): configuration, `run`, startup, shutdown (HR-S).
2. `internal/api` (new): routing, authentication, handlers, error and wire shapes, the run flow, the unlock rule, the health probe (HR-A, HR-P, HR-L, HR-U, HR-E, HR-S7).
3. `internal/limit` (new): limiters, the injectable clock, the failed-recovery cap (HR-R).
4. `internal/applog` (new): slog setup, the tag, the log helpers (HR-G).
5. Test files and fixtures for all of the above: fixture level trees written to `t.TempDir()` and seeded through `Store.Import`; helper processes; a standard-library load generator in test code.
6. An optional short note in the README "Development" section for the new command and the gating variable (no other README change).

**Excluded** (task §5): Dockerfile, image, mounts, TLS, reverse proxy, serving the frontend, hosting, container health check, runbook, first-run steps (Phase 07); the frontend, typed client, picker, play screen (Phases 04 and 05); level content and the CI step for `levels/` (Phase 06); automatic import at server start; any third-party module, keyed tag, server secret or trusted forwarded header; any change to store, rules or levelset code or signatures (`Ping`, `context`, a position accessor); the post-launch reorder and retire policy (OQ-02-2) and the stricter "repeat from level N" (OQ-02-3); profile fields in the recovery response (DR-1 option (b)); editing the PRD, plans, ADRs, tasks 01 and 02, `ci.yml`, `.gitignore`, `.gitattributes`; push, merge, tag, release, deploy.

**Protected:** `docs/prd.md`, ADRs 0001 to 0003, tasks 01 to 03, plans `01` and `02`, roadmap plans `00` to `07`, `LICENSE`, every README line other than an optional new note, every file of `internal/rules`, `internal/levelset`, `internal/store`, `cmd/levelcheck`, `cmd/levelimport` and the migrations, `go.mod`, `go.sum`, `.github/workflows/ci.yml`, `.gitignore`, `.gitattributes`, and the observable behaviour of `cmd/levelcheck` and `cmd/levelimport` (HR-D5).

**Invariants** (task §6; acceptance conditions, restated briefly):

| ID | Invariant |
| --- | --- |
| INV-1 | The server is the only judge: the client never submits an outcome, star or count; the response body of a run is the `EncodeResult` bytes unchanged |
| INV-2 | No personal data in any table or log; IP addresses live in memory for limiting only and are never logged; nicknames and avatars are keys |
| INV-3 | The reference solution never reaches a client; the client form is `rules.ToClient` output |
| INV-4 | The player ID is the only credential; it travels in a header, never in a URL or a log line; the log tag derives from the 128-bit ID only |
| INV-5 | Standard library by default; `go.mod` and `go.sum` stay byte-identical; every third-party module is a Level 2 request |
| INV-6 | CI keeps `permissions: contents: read`, no secrets, only the two approved actions; `ci.yml` is not changed |
| INV-7 | `internal/rules` stays free of I/O; only `internal/store` imports the driver; level reads go to the database; the server reads the level directory at startup only to compare; levels are never deleted; no auto-import |
| INV-8 | Accepted Phase 01 and Phase 02 code is protected; the four allowlist tests and the two forbidden-import tests pass unchanged |
| INV-9 | Determinism over HTTP (NFR-01): the same level version and program give a byte-identical response body |
| INV-10 | A Level 2 matter is reported, never decided by the implementer |

**Authority split** (task §10; applies in every chunk):
- **LEVEL_0, autonomous:** compile, debug, tests, fixtures, helper processes, temporary databases and trees under `t.TempDir()`, in-scope repairs, scratch modules outside the repository.
- **LEVEL_1, choose and record the reason in the completion report:** command, package, file and type names; handler structure and middleware order; JSON member naming inside the PRD contract; the bucket sizes whose sustained rates equal the PRD figures and the cap numbers inside the bounds of HR-R7 to HR-R9; map entry caps, sweep period and eviction detail; timeout and drain values; the default listen address and environment variable names; the health-probe mechanism; whether a cache of immutable parsed `(id, version)` levels is added (never of position lists); how router 404 and 405 become JSON; test helpers; the load-generator shape; the README note.
- **LEVEL_2, stop and ask the owner:** any third-party module or tool; a keyed tag or any server secret; trusting a forwarded client-IP header; any change to a store, rules or levelset signature or to accepted Phase 01 or 02 code (including a `Ping`, a `context` or a position accessor); importing levels at server start; any CI secret, write permission, new action or artifact; any PRD change beyond the committed hunks; any change to D-14 to D-22 or the accepted risks; choosing DR-1 option (b); weakening any invariant of task §6; any product-visible rule not settled by the PRD, ADR 0003 or task 03 (for example the retire and reorder policy); a plan or document change that would need an approved document to be edited.

**Documentation and demo obligations:** the ADR 0001 §3.2 commands still work from a fresh clone; an optional README note names `stepwiseserver` and the gating variable. There is no UI demo. The server-side loop of §1 is demonstrated by the contract suite (and may be shown with `curl` against a locally started server, as a manual check at Chunk 25 if safely possible).

## 4. Current State and Baseline Strategy

Every new path and symbol in this plan is **`PROPOSED`** (names are Level 1). Chunk 0 and each chunk confirm them before relying on them.

**Observed seams** (`OBSERVED` at `436c516`):
- `internal/store` (`go doc -all`): `Open(path string, opts ...Option) (*Store, error)` (no options exist); `Migrate`; `CheckDrift(fs.FS)` (a `*DriftError`, also for a tree with no level file); `Import(fs.FS) (ImportReport, error)`; `Close`; `CreatePlayer(language string, opts ...PlayerOption) (Player, string, error)`; `FindPlayer(id)`; `SetLanguage(id, language)`; `DeletePlayer(id)`; `RecoverPlayer(code) (string, error)`; `ReplaceRecoveryCode(id, opts...) (string, error)`; `SaveResult(playerID, levelID string, levelVersion, blocks int, star bool, opts ...PlayerOption) error`; `ListProgress(playerID, pathway) ([]Progress, error)`; `PathwayLevels(pathway) ([]rules.Level, error)`; `LevelByID(id)`; `LevelByIDVersion(id, version)`. Sentinel errors `ErrPlayerNotFound`, `ErrRecoveryFailed`, `ErrInvalidLanguage`, `ErrInvalidPathway`, `ErrLevelNotFound`, `ErrInvalidBlocks`. `Player` has `ID`, `Nickname`, `Avatar`, `Language`, `CreatedAt`. **No method takes a `context.Context`; there is no exported ping; the store does not log.** `Open` does not migrate. `PathwayLevels` fails the whole read on an unparsable row (never a partial list) and leaves retired IDs out; `LevelByID` returns the latest version including a retired one.
- Connection string (`internal/store/store.go`): foreign keys, WAL, busy timeout 5,000 ms, `synchronous(NORMAL)`, `_txlock=immediate`; pool of four connections (`poolSize = 4`, `busyTimeoutMillis = 5000`).
- `internal/rules` (`go doc`): `ParseProgram(data []byte) (Program, error)` (a `ValidationErrors` value on failure; a duplicate member inside the program document is reported at the second occurrence's path), `ValidateProgram(Program, Level) (ValidatedProgram, error)` (a plain error, not `ValidationErrors`, for a level that failed the level rules), `ComputeResult`, `EncodeResult` (compact canonical JSON, **no trailing newline**), `ToClient`, `EncodeClientLevel`, `Run`, `Result{Outcome, Star, BlockCount, Steps}`, `ValidationError{Code, Path, Message}`. `Level` carries no position or retirement flag. `ClientLevel` has no field that can hold a program.
- `cmd/levelimport/{main,import}.go`: `main` is `os.Exit(runImport(os.Args[1:], os.Stdout, os.Stderr))`; `runImport(args []string, stdout, stderr io.Writer) int` is the pattern the new command copies; `cmd/levelcheck/check.go` has `runCheck` likewise.
- Tests: `internal/rules/imports_test.go` holds `TestModuleRequiresOnlyApprovedModules`, `TestModulePackagesComeFromApprovedModules`, `TestOnlyStoreImportsTheDriver`, `TestRulesPackagesImportNoOtherModulePackages`, `TestRulesPackageHasNoForbiddenDirectImports`, `TestRulesPackageHasNoForbiddenTransitiveDependencies` and the synthetic negative tests; its helpers (`goCommand`, `listPackages`, `moduleRoot`, …) are **unexported** and cannot be imported. Helper-process pattern: `internal/store/helper_unix_test.go` (`STORE_HELPER_CASE`, `STORE_HELPER_DIR`, `-test.run=^TestStoreHelperProcess$`, `syscall.Umask` in the helper), `internal/store/live_test.go` (`startLiveProcess`, two-process tests), `cmd/levelimport/import_unix_test.go`; all with a unix build constraint by file name. Output capture: `internal/store/secrecy_test.go` (the parent re-executes the test binary and reads `cmd.Stdout` and `cmd.Stderr`; inside the helper `slog.SetDefault` and `log.SetOutput` write to buffers; the parent also strips a coverage trailer from stdout).
- Fixtures: `internal/rules/testdata/levels/valid/` (four level files; `explorer-straight-run.json` is a 5×5 level with a wall at (2,1), start (0,0) east, goal (4,0), `star_target` 4, solution four `move`s), `internal/levelset/testdata/trees/valid/{explorer,builder}/` (one level and an `order.txt` each), `internal/rules/testdata/golden/*.golden.json` (seven files). **`INFERRED` and `UNVERIFIED`:** the four-move program on `explorer-straight-run` reproduces `reached_goal.golden.json` (outcome `reached_goal`, star true, block count 4, four steps); the executor confirms by reading the file (task V-5). Golden files end in exactly one `\n`; the inputs are unexported helpers in `internal/rules/golden_test.go`.
- `.github/workflows/ci.yml`: push and pull_request; `permissions: contents: read`; `ubuntu-24.04`; `timeout-minutes: 10`; two actions pinned to full SHAs; steps build, `go mod verify`, format check, vet, `go test ./...`, level check. CI does not run `-race` and does not set the gating variable.
- `go.mod`: `module github.com/merizrizal/stepwise`, `go 1.27`, `require modernc.org/sqlite v1.64.0` plus nine indirect modules. `.gitignore` already ignores `*.db`, `*.db-wal`, `*.db-shm`, `*.sqlite`, `*.sqlite3`. `.gitattributes`: `*.golden.json -text` and `levels/** -text`.
- No `internal/api`, `internal/limit`, `internal/applog`, `cmd/stepwiseserver` or `docs/plans/03-*.md` exists.

| Check or inspection | Working directory | Command or procedure | State at planning | Evidence |
| --- | --- | --- | --- | --- |
| Repository identity | repository root | plain `git rev-parse HEAD 'HEAD^{tree}'`, `git rev-parse --abbrev-ref HEAD`, `git status --short --untracked-files=all --ignored`, `git stash list`, `git ls-files \| wc -l`, `git branch -vv`, `git rev-parse origin/phase-03 origin/main` | ACTUALLY_RUN | `436c516`, tree `89f69c58`, `phase-03`, clean, no stash, 114 files; origin refs as in §1 |
| Source hashes | repository root | plain `sha256sum -c` of the §2 block plus the agent-instructions hash | ACTUALLY_RUN | 38 of 38 OK |
| Toolchain | — | `go version`; `go env GOTOOLCHAIN GOPROXY GOSUMDB CGO_ENABLED GOMODCACHE`; `command -v gcc` | ACTUALLY_RUN | go1.27.5 linux/amd64; `GOTOOLCHAIN=auto`; proxy `https://proxy.golang.org,direct`; sumdb `sum.golang.org`; `CGO_ENABLED=1`; gcc 15.2.0; default module cache under the user's home |
| Module cache | — | read-only listing of the `modernc.org` cache directory; `GOTOOLCHAIN=local GOPROXY=off go list -m all` | ACTUALLY_RUN | `libc@v1.80.1`, `memory@v1.12.1`, `mathutil@v1.7.1` present; the offline module list printed 26 modules (the approved set resolves with no network) |
| Store and rules API | repository root | `GOTOOLCHAIN=local GOPROXY=off go doc -all ./internal/store`; `go doc ./internal/rules` and per symbol | ACTUALLY_RUN | as listed above |
| Baseline build, vet, test, race, levelcheck | repository root | task V-10 commands; `go test -race ./...` | NOT_RUN at planning (documentation-only unit; handoff 060 §4 recorded `OBSERVED` results at `436c516`: build, gofmt, vet, `go mod verify`, levelcheck exit 0 with `files=4 failed=0 warnings=2`; `go test -count=1 -v ./...` **989 PASS, 324 top-level, 0 FAIL, 0 SKIP**; `go test -race -count=1 ./...` ok for all five packages, `internal/store` 33.6 s). Earlier evidence, not a claim about this session | Scheduled in Chunk 0 |

**Known pre-existing failures:** none recorded. Chunk 0 establishes the baseline.

**Prerequisites for every later chunk:**
- Go 1.27 or newer on `PATH`; `CGO_ENABLED` recorded (the race detector needs cgo and gcc).
- **No network by construction:** run every go command with `GOTOOLCHAIN=local` and `GOPROXY=off`. With these set, a missing module or toolchain fails loudly instead of being downloaded. The contract fixes `go.mod` and `go.sum` byte-identical (HR-D1), so no acquisition step exists in this ladder.
- Never set `GOFLAGS=-insecure`, `GONOSUMDB`, `GONOSUMCHECK`, `GOSUMDB=off` or `GOFLAGS=-mod=mod` in the repository.

## 5. Requirement-to-Chunk Coverage

All rule IDs are task 03's own (task §3, §6, §9); they are not PRD identifiers. "Impl" is the chunk that implements (or preserves) the item; "Proof" is the chunk whose tests prove it. Chunk 25 reruns every mandatory proof. Chunk numbers refer to §9.

### 5.1 Rules (task §3): 61 rules

| ID | Required behaviour (short; see task) | Impl | Proof and expected evidence |
| --- | --- | --- | --- |
| HR-D1 | `go.mod` and `go.sum` byte-identical; no module added; standard library only | every chunk (preserve) | 0: hashes recorded; each chunk's SPW diff; 25: `sha256sum` of both files unchanged, `go mod verify` "all modules verified" |
| HR-D2 | The four allowlist tests and the two forbidden-import tests pass unchanged; no edit to `internal/rules` | every chunk (preserve) | every chunk's `go test ./...`; 8: named rerun of the six tests; 25: `git diff --stat` shows no `internal/rules` path |
| HR-D3 | Import direction: `cmd/stepwiseserver` → api, limit, applog, store; api → store, rules, limit, applog; limit and applog import no other package of the module; nothing imports `cmd/stepwiseserver` or `internal/api`; a test with a synthetic negative | 8 | 8: real tree passes, each synthetic negative row fails; 25 rerun |
| HR-D4 | Only `internal/store` imports the SQLite driver (existing test) | every chunk (preserve) | 8 and 25: `TestOnlyStoreImportsTheDriver` passes unchanged |
| HR-D5 | No file outside the task §4 boundary changes | every chunk (preserve) | every chunk's SPW; 25: `git diff --stat` from the Chunk 0 base lists only task §4 files |
| HR-D6 | Handlers get a `rules.Program` only from `ParseProgram` and a `rules.Level` only from store reads; no `rules.Program{` or `rules.Level{` outside test files | 8 (search test), 19 | 8: source-search test (synthetic positive and negative); 19, 25: rerun |
| HR-S1 | `run(args, stdout, stderr) int`, and a function taking a bound `net.Listener`, a context and the injectable clock | 20 (`run`), 21 (listener function) | 20, 21: both functions called from tests |
| HR-S2 | Flag, then environment variable, then default; database path and level directory required, no default; address defaults to `:8080`; no secret, no `.env`; limiter numbers constants, injectable; a configuration error exits non-zero before the database is opened and prints no secret-like value | 20 | 20: precedence table, missing values, unparsable address, no database file created on a configuration error |
| HR-S3 | `Open`, `Migrate`, `CheckDrift(os.DirFS(dir))`, then listen; any error exits non-zero **before listening** (drift, empty tree, newer database, unopenable database, bad configuration) | 20 | 20: in-process refusal cases; 21: helper process, a connection attempt is refused after each refusal; passes after `Store.Import` |
| HR-S4 | No auto-import; the directory is read only at startup through `CheckDrift`; a request never reads it | 20 | 20: first run before the import refuses; source search for `Import(` in non-test code; 22: no request path reads the directory |
| HR-S5 | SIGINT or SIGTERM: stop accepting, drain up to 15 s, `Store.Close`, exit 0 after a clean drain; in-flight requests finish | 21 | 21: helper process with a signal and an in-flight request; exit 0; store closed |
| HR-S6 | K-16: every level read goes to the database; an import is served without restart | 18, 19 (reads) | 22: `Store.Import` in a second connection, then the next list and run see the new levels |
| HR-S7 | `GET /healthz`: unauthenticated; `200 {"status":"ok"}` or `503 {"status":"unavailable"}`; no counts, paths, versions or error text; probe is `FindPlayer` with the all-zero ID, healthy on `ErrPlayerNotFound` | 14 | 14: exact bodies, closed database gives 503; 21: live server; 23: no health text in logs beyond fixed kind |
| HR-A1 | `Authorization: Bearer <id>`, exactly 32 lowercase hex characters **before any database call** | 13 | 13, 22: malformed bearer table with a store wrapper that fails the test on any call |
| HR-A2 | Missing header, wrong scheme, malformed, unknown and deleted ID give one 401: same status, body and headers | 13 | 13, 22: byte and header equality across all eight cases |
| HR-A3 | Unauthenticated endpoints are exactly `POST /api/v1/players`, `POST /api/v1/players/recover`, `GET /healthz` | 13 | 22: every route table row, with and without a bearer |
| HR-A4 | Bearer only in the header; never in a URL or query string; never logged | 13 | 13: a valid bearer in a query string is ignored (401); 23: not in any captured byte |
| HR-A5 | `ErrPlayerNotFound` at a later store call (`SaveResult`, `SetLanguage`, `ReplaceRecoveryCode`, `ListProgress`, and `DeletePlayer` per P3-PF-04) gives 401 with no result; a narrow seam inside `internal/api` | 13 (seam), 17, 18, 19 (uses) | 17: language, replace, delete; 18: list; 19: run; each by a wrapper that deletes the player after authentication |
| HR-P1 | `POST /players`: body `{"language":"id"\|"en"\|""}`; `201` with `player_id`, `nickname`, `avatar`, `recovery_code`; empty is `id`; other values `422 invalid_language`, nothing written; no other member; `no-store` | 16 | 16: create with `""`, `id`, `en`, `fr`, extra member, empty body, `{}` |
| HR-P2 | `POST /players/recover`: `200 {"player_id"}` only; every failure one identical `404 recovery_failed`, bytes and headers; code used up; two concurrent recoveries succeed once | 16 | 16: used, replaced, unknown, malformed codes compared byte for byte; concurrency; recovery response has only `player_id` |
| HR-P3 | `POST /players/me/recovery-code`: `200 {"recovery_code"}`, `no-store`; the old code stops | 17 | 17: replace then recover with the old code fails |
| HR-P4 | `GET /players/me`: `200` with exactly `nickname`, `avatar`, `language`; `no-store`; 401 for unknown and deleted | 17 | 17: member-allowlist test fails when a member is added |
| HR-P5 | `PATCH /players/me`: only `language`; other members `400`; invalid value `422 invalid_language`; `200` with the profile equal to the next `GET` | 17 | 17 |
| HR-P6 | `DELETE /players/me`: `204`, no body; zero rows of the player in **any** table (database check); next call 401 | 17 | 17: direct SQL on the temporary database; 22 rerun |
| HR-P7 | No endpoint accepts a nickname or avatar from a client | 16, 17 | 16, 17: member rejected; 22: SQL read shows keys unchanged |
| HR-L1 | `GET /pathways/{pathway}/levels`: `explorer` or `builder`, else `404 unknown_pathway`; body `{"pathway","levels":[{"id","version","position","state","star","best_blocks"}]}` | 18 | 18 |
| HR-L2 | `GET /levels/{id}`: body exactly `EncodeClientLevel(ToClient(level))`; no solution (type-level and byte-level); unknown or retired `404 unknown_level`; a locked level is readable | 18 | 18: bytes equal the computed encoding; no `solution` member; handler response type is `ClientLevel` |
| HR-L3 | `POST /runs`: body `{"level_id","level_version","program"}`; `program` goes to `ParseProgram` as raw bytes; no outcome, star or count member; unknown member `400`; 16 KB cap | 19 (envelope), 10 (cap) | 19 |
| HR-L4 | `ValidateProgram` then `ComputeResult` once on the exact stored `(id, version)`; failure `422 invalid_program` with `details` of `{code, path}`, never `Message`, never an outcome; success body is the `EncodeResult` bytes unchanged, equal to the Phase 01 golden bytes without the trailing `\n` | 19 | 19: computed bytes and golden bytes; a `Message` string is absent |
| HR-L5 | Only `reached_goal` saves, with exactly the rules' `BlockCount` and `Star`; a failed save is `500 internal_error`; the server computes no outcome | 19 | 19: other outcomes save nothing; a failing store wrapper gives 500 with no result |
| HR-L6 | Order: unknown `(id, version)` or retired ID `404 unknown_level`; version not the latest `409 level_version_outdated`; locked `403 level_locked`; nothing saved | 19 | 19 |
| HR-L9 | Precedence of checks for runs, recover, create and other endpoints; the first failing check decides | 19 (runs), 16 (recover, create), 17 and 18 (others) | 19, 16, 17, 18; 22: precedence table with a program invalid only under `ValidateProgram` on a locked level giving 403 while a `ParseProgram` error gives 422 first, and an unauthenticated invalid body giving 401 |
| HR-L7 | Read sequence `LevelByID`, `LevelByIDVersion` only when the version differs, `PathwayLevels`, `ListProgress`; a cache only for immutable parsed `(id, version)` levels, never position lists | 18, 19 | 19: a counting wrapper shows the sequence; no cache of position lists (reviewed) |
| HR-L8 | After `Store.Import` commits in another connection, the next `GET` list and `POST` run see the new levels without restart | 18, 19 | 22 |
| HR-U1 | Position 1 unlocked; position n unlocked when n−1 solved, or itself solved, or any later level solved; **an open unsolved level after the last solved one can re-lock** after an insert or move | 18 | 18: pure-function table including the B solved, C open, X inserted case; 22 over HTTP |
| HR-U2 | A solved level is never locked; solved means a progress row exists in any version; a new version removes no solve, unlock or star | 18 | 18, 22: import a new version, list again |
| HR-U3 | Retired levels not listed and not playable | 18, 19 | 18, 19: retired ID gives 404 on read and run |
| HR-R1 | Every body read through `http.MaxBytesReader` at 16,384 bytes; above it `413 request_too_large` | 10 | 10: 16,384 passes the cap, 16,385 gives 413 |
| HR-R2 | Four limiters keyed and sized as ADR 0003 §3.7 (60 per IP per hour with burst; 60 per minute per player; per-IP ceiling about 1,500 per minute; recovery 30 per IP per 10 minutes); first-window maxima 120, 80, 1,800, 60; `429 rate_limited` with `limit` and `Retry-After` | 5 (engine and numbers), 15 (HTTP) | 5: maxima from a full bucket with an injected clock; 15: `limit` member for each key, `Retry-After`; 24 |
| HR-R3 | Client IP is the peer address only; a forwarded header is ignored | 15 | 15: `X-Forwarded-For` and `Forwarded` do not change the key |
| HR-R4 | IPv6 keyed by /64; IPv4 whole; IPv4-mapped converted to IPv4 first | 4 | 4: same /64 shares a bucket, distinct IPv4 do not, mapped and plain forms of one address do |
| HR-R5 | Every limiter map has an entry cap, an eviction rule and an idle sweep; per-player map only after authentication | 3 (engine), 15 (order) | 3: cap, eviction, sweep with an injected clock; 15: unknown IDs never reach the per-player map |
| HR-R6 | Every limiter and the cap take an injected clock; tests do not sleep | 3, 6 | 3, 6, 7: no `time.Sleep` in the limit tests (a source search) |
| HR-R7 | Failed-recovery threshold strictly above the most one address can do in one window (60 for the proposed bucket, so at least 61) | 5 (constants), 6 (assertion) | 6: constant assertion; one address hammering a whole window gets 429 and never trips |
| HR-R8 | At the threshold within the window: one alert and a block with a fixed end; blocked requests decided before the body is read, check and consume no code, count nowhere; same `429 recovery_blocked`; O(1) state; tumbling window; decision under one lock; in-flight overshoot not counted | 6 (cap), 7 (composition), 16 (HTTP) | 6: **200 concurrent failures give exactly one alert and one block** (`-race`); window and block reset; 7: failure during a block not counted; 16: blocked request not read, a correct code during the block not consumed |
| HR-R9 | Threshold 100, window 10 minutes, cooldown 10 minutes; ceiling 14,400 a day; two addresses re-trip every cycle; four needed for a continuous block (option A) | 6 (values), 7 (simulation) | 7: multi-address re-trip tests at limiter level (two addresses blocked about 60% of the time, three about 90%, four continuous) with injected keys and clock |
| HR-R10 | One alert line per trip: count, threshold, window, cooldown, nothing else | 2 (line), 6 (emit) | 6, 23: the captured line has exactly those fields |
| HR-G1 | JSON lines on standard output from `log/slog`; nothing else writes to standard output or error while serving, including the `net/http` error log | 2, 12, 21 | 23: every captured line is JSON |
| HR-G2 | Request line: time, level, fixed message, matched route pattern (`unmatched` when none), method, status, duration in ms, tag only for an authenticated request | 12 | 12, 23: a 404 on an ID-like path logs `unmatched`, including when 404 and 405 carry a JSON body |
| HR-G3 | Never in a log line: ID, bearer, code, body, query string, IP, header value, `err.Error()` text; a 401 line has no tag; failed-recovery and alert lines carry no ID, tag, IP or code | 2, 12 | 23: scripted session with forbidden-value search |
| HR-G4 | Tag: SHA-256 of `stepwise-log-tag-v1`, one zero byte, the 16 decoded ID bytes; first 12 lowercase hex characters; vectors `2ece5d2ec678` and `8370c5e904ef` | 1 | 1, 23: both known-answer vectors |
| HR-G5 | The tag function accepts a validated 32-hex player ID only; anything else (a recovery code, a short or non-hex value) is rejected, never hashed | 1 | 1: rejection table |
| HR-G6 | Outermost recovery middleware logs one fixed line without an IP and answers `500 internal_error`; `Server.ErrorLog` is `slog`-backed | 2 (logger), 12 (middleware) | 12, 23: forced panic through a test-only route; no IP; only JSON |
| HR-G7 | No keyed tag, no secret | 1 | 1: the tag function takes no key; review at 25 |
| HR-E1 | Error body `{"error":{"code":…}}`, `details` for `invalid_program`, `limit` for `rate_limited`; codes not prose; bodies never echoed | 9 | 9 |
| HR-E2 | Statuses and codes as the ADR 0003 §3.9 table; no 503 error code; only `rate_limited` carries `limit`, only `invalid_program` carries `details` | 9 | 9, 22 |
| HR-E3 | The router's own 404 and 405 use the same JSON body (405 with `Allow`); a redirect, if issued, carries `no-store` and `nosniff` | 11 | 11 |
| HR-E4 | `Cache-Control: no-store` and `X-Content-Type-Options: nosniff` on every response; `Content-Type: application/json` on JSON bodies; no CORS headers; no cookies | 9, 11 | 22: header assertions on every endpoint and on router-generated answers |
| HR-E5 | Strict decoding: unknown members, trailing data, non-object top level, wrong types, duplicate members, missing required members, `null`, array are `400 invalid_request`; empty body or `{}` for `POST /players` means language `id`; a body with a wrong `Content-Type` is `415` | 10 | 10 |
| HR-E6 | `http.Server` sets `ReadHeaderTimeout` (5 s), `ReadTimeout` (10 s), `WriteTimeout` (20 s, above the 5 s busy timeout), `IdleTimeout` (60 s), `MaxHeaderBytes` (8 KiB); values recorded | 21 | 21, 22: read from the constructed server |
| HR-E7 | A 500 body carries no detail; a response never carries a player ID other than in the create and recover bodies | 9 | 9, 22 |

**Count:** HR-D 6, HR-S 7, HR-A 5, HR-P 7, HR-L 9, HR-U 3, HR-R 10, HR-G 7, HR-E 7 = **61**, all mapped.

### 5.2 Invariants (task §6)

| ID | Impl / preserve | Proof |
| --- | --- | --- |
| INV-1 | 19 (the handler passes `Result.BlockCount` and `Result.Star` through; no request member for an outcome) | 19; 25: review recorded |
| INV-2 | 2, 12 (log shape), 15 (IP in memory only), 16 and 17 (profile object) | 22, 23 |
| INV-3 | 18 (client form only), 19 | 18, 19: type-level and byte-level checks; 25 |
| INV-4 | 13 (header only), 1 (tag from the 128-bit ID) | 13, 23 |
| INV-5 | every chunk (preserve) | 25: `go.mod` and `go.sum` hashes; `go mod verify` |
| INV-6 | every chunk (preserve; `ci.yml` untouched) | 25: `ci.yml` hash |
| INV-7 | 20 (no import call; directory read only through `CheckDrift`), 18 and 19 (database reads) | 20, 22, 25 |
| INV-8 | every chunk (preserve) | every chunk's SPW; 25 |
| INV-9 | 19 | 19: repeated runs give identical bytes; golden bytes |
| INV-10 | every chunk (SRE) | 25: the completion report lists every Level 1 choice and no Level 2 decision |

### 5.3 Verification items (task §9). Mandatory: V-1 to V-11, V-12 where cgo is available

| V | Built in | Final rerun | Evidence expected |
| --- | --- | --- | --- |
| V-1 | 8 (direction, source search), 1 to 7 (preserve) | 25 | Each synthetic negative fails; the real tree passes; the six existing import tests unchanged and passing; no `rules.Program{` or `rules.Level{` outside tests; no file outside §4 changed |
| V-2 | 20, 21, 22 | 25 | Refusals exit non-zero without listening; drain and exit 0; `/healthz` 200 and 503; an import while serving is visible |
| V-3 | 13, 17, 18, 19 (A5), 22 | 25 | One 401 shape; no database call on a malformed bearer; a deleted player gives 401 at a later store call |
| V-4 | 16, 17, 22 | 25 | As task V-4 |
| V-5 | 18, 19, 22 | 25 | Response bytes equal the computed encoding and the golden bytes where a golden case is reproduced; precedence order |
| V-6 | 3, 4, 5, 6, 7, 15, 16 | 25 | As task V-6; no sleeping test |
| V-7 | 1, 2, 12, 23 | 25 | No forbidden value in any captured byte; vectors match |
| V-8 | 9, 10, 11, 21, 22 | 25 | As task V-8 |
| V-9 | 24 | 25 (the gated run is made once, in Chunk 24 or 25) | p95 at most 100 ms locally or the shortfall reported; no 429 for the 30 clients; skips reported as skipped |
| V-10 | every chunk (SFV) | 25 | All exit 0; 989 baseline tests still pass; only §4 files changed; `ci.yml` unchanged |
| V-11 | built progressively in every chunk's report | 25 | Table: HR ID → V row → test name → result for all 61 rules |
| V-12 | race passes at 3, 6, 7, 15 and the packages that hold concurrent code | 25 (`go test -race ./...` once) | Pass, or "race not run" with the reason |

### 5.4 Task Appendix A (21 rows: R1-01 to R1-12, N-01 to N-08, and the Level 1 list row)

| Item | Disposition (task) | Impl | Proof |
| --- | --- | --- | --- |
| R1-01 (DR-1) | `GET /players/me`; recovery response unchanged | 16, 17 | 16, 17 (V-4) |
| R1-02 (DR-2) | Derived tag, never the ID | 1, 12 | 1, 23 (V-7) |
| R1-03 (DR-3) | Alert and block for a cooldown | 6, 7, 16 | 6, 7 (V-6) |
| R1-04 (Q4) | Open, non-blocking; defaults in HR-L6, HR-U1, HR-U3 | 18, 19 | 18, 19, 22 (V-5) |
| R1-05 (Q5) | Peer address only | 15 | 15 (V-6); owner item before Phase 07 |
| R1-06 (Q6) | No limit beyond the body cap; accepted | — (nothing built) | 25: report states it |
| R1-07 (Q7) | PRD figures sustained, burst on top; recovery scenario in V-9 | 5, 24 | 5, 24 (V-6, V-9) |
| R1-08 | Recovery middleware and `slog`-backed `ErrorLog`; forced-panic test | 2, 12 | 12, 23 (V-7) |
| R1-09 | Server `main`, configuration, startup, shutdown, wire form, zero-rows check | 20, 21, 17 | 20, 21, 17 (V-2, V-4) |
| R1-10 | Plan 03's false "None blocking" and logging contradiction superseded | — (documentation) | §11 K-12 |
| R1-11 | Programs only from `ParseProgram`, levels only from store reads | 8, 19 | 8, 19 (V-1) |
| R1-12 | Allowlist tests are in `internal/rules/imports_test.go` | — (preserve) | 8 (V-1) |
| N-01 | Tag derivation fixed; never for a recovery code; vectors | 1 | 1, 23 (V-7) |
| N-02 | Route pattern logged, not the raw path | 12 | 12, 23 (V-7) |
| N-03 | Cap rules: fixed cooldown, threshold above the per-IP limit, blocked requests consume nothing, one alert with counts only | 6, 7 | 6, 7, 16 (V-6) |
| N-04 | IPv6 /64 keying; entry caps, eviction, sweep | 3, 4 | 3, 4 (V-6) |
| N-05 | Unlock rule ("solved implies unlocked") | 18 | 18, 22 (V-5) |
| N-06 | Injectable clock and configurable numbers; isolate cap-tripping tests | 3, 6, 21 | 6, 7, 15 (V-6) |
| N-07 | A proxy collapses per-IP limits; Q5 before Phase 07 | 15 | 15; owner item |
| N-08 | Load test paced under the per-IP ceiling | 24 | 24 (V-9) |
| Level 1 list row | Each Level 1 item placed in a rule or verification row | see §6 | §6, 25 (task §11 item 4) |

### 5.5 Task Appendix B (13 decision-fidelity rows)

| Decision | Task rules | Impl | Proof |
| --- | --- | --- | --- |
| D-02 levels from the database | HR-S4, HR-S6, HR-L8 | 18, 19, 20 | 22 (V-2, V-5) |
| D-04 a new version never takes a solve, unlock or star | HR-U1, HR-U2, HR-L5 | 18, 19 | 18, 19, 22 (V-5) |
| D-05 new code on demand; old stops; plain code not stored or logged | HR-P3 | 17 | 17, 23 (V-4, V-7) |
| D-06 per-IP limit plus server-wide cap; single use; same response for every failure | HR-P2, HR-R7, HR-R8 | 6, 7, 16 | 6, 7, 16 (V-4, V-6) |
| D-08 the solution never goes to a client | HR-L2, INV-3 | 18 | 18 (V-5) |
| D-10 a class of 30 on one IP is never blocked | HR-R2, V-9 | 5, 24 | 24 (V-9) |
| D-11 language per profile; PATCH changes it only | HR-P1, HR-P5 | 16, 17 | 16, 17 (V-4) |
| D-17, D-18 directory read at startup only to compare; refuse on drift; no auto-import | HR-S3, HR-S4 | 20 | 20, 21 (V-2) |
| D-19 keys on the wire for nickname and avatar | HR-P1, HR-P4, HR-P7 | 16, 17 | 16, 17 (V-4) |
| D-20 `GET /players/me`; recovery returns the ID only | HR-P2, HR-P4 | 16, 17 | 16, 17 (V-4) |
| D-21 derived tag; no ID in logs; no tag on a 401; never for a recovery code | HR-G2 to HR-G5 | 1, 12 | 1, 12, 23 (V-7) |
| D-22 alert and block; no extension; no code consumed; no ID, tag, IP or code in the alert | HR-R7 to HR-R10 | 6, 7 | 6, 7, 23 (V-6, V-7) |
| SP-04 logs hold the derived tag; no IP in any log | HR-G3, INV-2 | 2, 12 | 23 (V-7) |

### 5.6 Task §8 PRD traceability (every row)

| PRD item | Disposition | Impl | Proof |
| --- | --- | --- | --- |
| API `POST /players` | CURRENT | 16 | V-4 (16, 22) |
| API `POST /players/recover` | CURRENT | 16 | V-4 (16) |
| API `POST /players/me/recovery-code` | CURRENT | 17 | V-4 (17) |
| API `GET /players/me` (D-20) | CURRENT | 17 | V-4 (17) |
| API `PATCH /players/me` | CURRENT | 17 | V-4 (17) |
| API `DELETE /players/me` | CURRENT | 17 | V-4 (17, 22) |
| API `GET /pathways/{pathway}/levels` | CURRENT | 18 | V-5 (18) |
| API `GET /levels/{id}` | CURRENT | 18 | V-5 (18) |
| API `POST /runs` | CURRENT | 19 | V-5 (19) |
| API sentence: ID is a 128-bit bearer; the only credential; logs never carry it | CURRENT | 13, 1, 12 | V-3, V-7 |
| FR-01 | store accepted; endpoint CURRENT; UI deferred (04) | 16 | V-4 |
| FR-02 | OUTSIDE (04) | — | — |
| FR-03 | store accepted; endpoints CURRENT; UI deferred (04) | 16, 17 | V-4 |
| FR-05 | CURRENT (HR-U); content deferred (06) | 18 | V-5 |
| FR-08 | rules accepted; HR-L3, HR-L4 CURRENT | 19 | V-5 |
| FR-09 | rules accepted; returned unchanged | 19 | V-5, V-9 |
| FR-10 | CURRENT | 19 | V-5 |
| FR-11 | rules accepted; returned and saved | 19 | V-5 |
| FR-13 | store accepted; through `SaveResult` | 19 | V-5 |
| FR-15 | store accepted; create, read, patch CURRENT | 16, 17 | V-4 |
| SP-01 | CURRENT (HR-P7, INV-2) | 16, 17 | V-4, V-8 |
| SP-02 | CURRENT (INV-2, HR-P4 member set) | 17 | V-4, V-7 |
| SP-04 | CURRENT (HR-G) | 1, 2, 12 | V-7 |
| SP-06 | CURRENT (HR-P6); UI deferred (04) | 17 | V-4 |
| NFR-01 | CURRENT over HTTP | 19 | V-5 |
| NFR-02 | CURRENT, measured locally | 24 | V-9 |
| NFR-05 | CURRENT (HR-R) | 3 to 7, 10, 15 | V-6, V-9 |
| NFR-06 | OUTSIDE (07); no CORS, no cookies CURRENT | 9, 11 | V-8 |
| NFR-08 | CURRENT (HR-G, HR-S7) | 2, 12, 14 | V-2, V-7 |
| D-02, D-03 (wiring of `CheckDrift`), D-04, D-05, D-06, D-08, D-10, D-11, D-17, D-18, D-19, D-20, D-21, D-22 | as §5.5 | as §5.5 | as §5.5 |
| Accepted risks (ID unchanged on recovery; shared device; directory vs commit; denial of recovery after a cap trip; pseudonymous tag) | ALREADY_ACCEPTED, stated not closed | — | 25: the report restates them |
| DoD item 3 (contract suite passes against the running server for every endpoint) | CURRENT | 22 | V-4, V-5, V-8 |
| DoD item 5 (progress survives; recovery on a second device) | server side CURRENT | 16, 19 | V-4 |
| DoD item 6 (deleting a profile removes all its rows) | CURRENT | 17 | V-4 |

### 5.7 Scheduled preflight findings (non-blocking, contract-level)

| Finding | Scenario | Chunk | Rule / V row |
| --- | --- | --- | --- |
| **P3-PF-04** | A concurrent second `DELETE /players/me` (`DeletePlayer` returns `ErrPlayerNotFound`) gives 401, with a test | 17 | HR-A5; V-3 |
| **P3-PF-05 (a)** | The logging middleware does not replace the `*http.Request` before the mux runs (the mux sets `r.Pattern` on the pointer it is given, `net/http/server.go:2925`); the line logs the matched pattern | 11, 12 | HR-G2; V-7 |
| **P3-PF-05 (b)** | A catch-all `/` route would log `/`, not `unmatched`: JSON 404 and 405 are produced without a catch-all, and the 404 and 405 with a JSON body still log `unmatched` | 11, 12 | HR-E3, HR-G2; V-7, V-8 |
| **P3-PF-05 (c)** | Strict decoding: duplicate members, the `Content-Type` parameter rule (for example `application/json; charset=utf-8`) | 10 | HR-E5; V-8 |
| **P3-PF-05 (d)** | No `context` in the store, pool of four, 5 s busy timeout against a 20 s write timeout; pool queueing under 30 clients is unmeasured | 21 (timeouts), 24 (measurement) | HR-E6; V-9 |
| **P3-PF-05 (e)** | The HR-A5 and V-3 seam is a narrow interface or wrapper inside `internal/api`, not a store change | 13 | HR-A5; V-3 |
| Log-tag known-answer vectors | `00112233445566778899aabbccddeeff` gives `2ece5d2ec678`; `000102030405060708090a0b0c0d0e0f` gives `8370c5e904ef`; a recovery code or any non-ID input is rejected | 1 (function), 23 (live lines) | HR-G4, HR-G5; V-7 |
| HR-R7 constants assertion | Threshold above capacity plus refill over the window | 5, 6 | HR-R7; V-6 |
| HR-L9 precedence | A program invalid only under `ValidateProgram` sent to a locked level gives 403; a `ParseProgram` error gives 422 first | 19, 22 | HR-L9; V-5 |
| Profile member allowlist | Exactly `nickname`, `avatar`, `language` | 17 | HR-P4; V-4 |
| Golden comparison | Run body equals `EncodeResult` bytes and the golden file bytes after stripping one trailing `\n` | 19 | HR-L4; V-5 |

**Unmapped items:** none. 61 HR rules, 10 invariants, V-1 to V-12, the 21 Appendix A rows, the 13 Appendix B rows and every §8 row are mapped.

## 6. Decisions and Assumptions

Every item below is Level 1 unless marked otherwise. The executor confirms or changes it and **records the choice and its reason** in the chunk report and the completion report (task §11 item 4). Names in this plan are `PROPOSED` names. A choice below that a chunk's tests cannot be written without is stated as a `PROPOSED (Level 1)` default with its rationale, so a fresh executor does not have to invent it.

| Item | Category | Source / authorization | Proposed choice | Consequence / validation |
| --- | --- | --- | --- | --- |
| DA-1 Package and command names | Level 1 | ADR 0003 §3.2; task §4 | `internal/api`, `internal/limit`, `internal/applog`, `cmd/stepwiseserver` | Confirm in Chunk 0 |
| DA-2 Test location of the direction and source-search tests | Level 1 | HR-D3, HR-D6; task §4 item 5 | Test files in `internal/limit` (a leaf package with no module imports), for example `direction_test.go` and `source_test.go`. They re-implement small helpers (the existing helpers are unexported in `internal/rules`). No edit to `internal/rules` (HR-D2) | A relocation inside the new packages is recorded |
| DA-3 `internal/applog` surface | Level 1 | HR-G | `Tag(id string) (string, error)`; `New(w io.Writer) *slog.Logger` (JSON handler); `ErrorLog(*slog.Logger) *log.Logger` (via `slog.NewLogLogger`); line helpers for the request line, the alert line, the recovery-failure and panic lines with fixed messages and fixed field names. The access-log middleware itself (which needs the response writer and the matched pattern) lives in `internal/api` | The tag function takes no key and no secret (HR-G7) |
| DA-4 `internal/limit` surface | Level 1 | HR-R | A `Clock` (`func() time.Time` or a one-method interface); a generic keyed token-bucket limiter (capacity, refill per second, entry cap, idle sweep, eviction of the entry idle longest); an address-key function; a `Config` struct holding the numbers with a `DefaultConfig()`; a `Cap` for failed recovery; a `Recovery` type composing the blocked check, the per-IP bucket and the cap. The alert is delivered through an injected callback, so `internal/limit` imports no module package | The numbers are constants with an injection point for tests (HR-S2, HR-R6) |
| DA-5 Limiter numbers | Level 1 within PRD and Q7 bounds | HR-R2, ADR 0003 §3.7 | Profile creation: capacity 60, refill 1 per minute. Runs per player: capacity 20, refill 1 per second. Runs per IP: capacity 300, refill 25 per second. Recovery per IP: capacity 30, refill 3 per minute. Entry cap 100,000 per map; sweep every minute; eviction of the entry idle longest | First-window maxima 120, 80, 1,800, 60 asserted in Chunk 5. A strict window maximum is a Q7 outcome, **not** Level 1 |
| DA-6 Cap numbers | Level 1 within HR-R7 to HR-R9 bounds | ADR 0003 §3.8; Q8 default | Threshold 100, window 10 minutes, cooldown 10 minutes (option A). Option B (70 / 10 / 30) is the stricter alternative the owner may choose at Q8; the plan builds A and keeps the numbers in `Config` | HR-R7: threshold at least 61; asserted in Chunk 6 |
| DA-7 Store seam for HR-A5 and V-3 | Level 1 | HR-A5; P3-PF-05 (e) | An unexported or small exported interface in `internal/api` listing exactly the store methods the handlers call (`FindPlayer`, `CreatePlayer`, `RecoverPlayer`, `ReplaceRecoveryCode`, `SetLanguage`, `DeletePlayer`, `SaveResult`, `ListProgress`, `PathwayLevels`, `LevelByID`, `LevelByIDVersion`), satisfied by `*store.Store`. Tests wrap it to delete a player after authentication, to count or forbid calls, and to inject a failing save | No store change (Level 2) |
| DA-8 How the clock and numbers reach the API | Level 1 | HR-S1, HR-R6, N-06 | An options struct passed to the API constructor (`Store`, `Logger`, `Clock`, `limit.Config`, an optional route hook for the test-only panic route); the listener-taking function in `cmd/stepwiseserver` takes the same inputs. Defaults: system clock, `DefaultConfig()` | Tests build the handler directly and need no network for unit-level cases |
| DA-9 Middleware order | Level 1 | HR-G6, P3-PF-05 (a) | Outermost to innermost: recovery (panic), access log, headers (`no-store`, `nosniff`), mux. The log middleware passes the **same** `*http.Request` to the mux and reads `r.Pattern` after the mux returns. Authentication and body limits are applied per route inside the mux | Tests: forced panic, pattern logged |
| DA-10 JSON 404 and 405 | Level 1 | HR-E3, P3-PF-05 (b) | No catch-all route. A response-writer interceptor replaces the mux's plain-text 404 and 405 with the JSON body, keeping `Allow` on a 405, and sets `r.Pattern` empty so the log line says `unmatched`. The redirect for an unclean path is either turned into a JSON 404 or issued with `no-store` and `nosniff` (record which) | HR-E3, HR-G2 tests |
| DA-11 `Content-Type` rule | Level 1 | HR-E5, P3-PF-05 (c) | A request with a body (length above zero) must carry `application/json`, parsed with `mime.ParseMediaType`; parameters such as `charset=utf-8` are accepted; a missing or different media type is `415`. A request with no body does not need the header | Table test in Chunk 10 |
| DA-12 Duplicate-member detection | Level 1 | HR-E5 | The envelope decoder walks the top-level object with `json.Decoder.Token`, rejects a repeated member name, then decodes into a struct with `DisallowUnknownFields`; the `program` member is kept as `json.RawMessage` and passed to `ParseProgram` (its own duplicate rule gives `invalid_program` at the program path) | Chunk 10 and 19 |
| DA-13 Wire member names | Level 1 inside the PRD contract | HR-P1, HR-L1, ADR 0003 §3.9 | As the task and ADR give them (`player_id`, `nickname`, `avatar`, `recovery_code`, `language`, `level_id`, `level_version`, `program`, `pathway`, `levels[].{id,version,position,state,star,best_blocks}`, `status`, `error.{code,details,limit}`) | The profile object is exactly three members |
| DA-14 Health probe | Level 1 | HR-S7, ADR 0003 §3.12 | `FindPlayer` with the all-zero 32-hex ID; healthy on `ErrPlayerNotFound`; anything else is unhealthy. A store `Ping` is Level 2 | Chunk 14 |
| DA-15 Server values | Level 1 (record) | HR-E6, HR-S5 | `ReadHeaderTimeout` 5 s, `ReadTimeout` 10 s, `WriteTimeout` 20 s, `IdleTimeout` 60 s, `MaxHeaderBytes` 8 KiB; drain 15 s; default address `:8080`; flags and environment variable names such as `-addr`/`STEPWISE_ADDR`, `-db`/`STEPWISE_DB`, `-levels`/`STEPWISE_LEVELS` | Recorded in the completion report |
| DA-16 Gating variable | Level 1 | task V-9 | `STEPWISE_PERF_TESTS=1`. Gated tests call `t.Skip` with that reason otherwise | Default `go test ./...` reports skips from Chunk 24 on (§8.3) |
| DA-17 Level cache | Optional Level 1 | HR-L7 | Default: **none**. Added only if the measured p95 (Chunk 24) exceeds 100 ms, and only for immutable parsed `(id, version)` levels, never for position lists | Recorded with its measurement |
| DA-18 Redirect and unclean paths | Level 1 | HR-E3 | See DA-10 | Chunk 11 records the choice |
| DA-19 Fixture level trees | Level 0/1 | task §4 item 5, §9 seams | The server tests write their own level trees into `t.TempDir()` (a small helper builds level JSON and `order.txt`) and seed them through `Store.Import`; the on-disk `internal/levelset/testdata/trees/valid` may be read by relative path. `fixtureTreeMap` and `writeTreeFiles` are unexported in package `store` and are not importable | Chunk 18 first needs a tree; the helper is built there and reused |
| DA-19b Golden matching | Level 0/1 | HR-L4, V-5 | Use the level `explorer-straight-run` (the `valid` fixture with `star_target` 4) and the four-move program for `reached_goal.golden.json`; compare after stripping the golden file's single trailing `\n`. The executor confirms by reading the golden file that the fixture and program reproduce the case; any other golden case is added only when a fixture reproduces it | `UNVERIFIED` until Chunk 19 |
| DA-20 Test-only panic route | Level 1 | HR-G6, V-7 | A route registered only through the options hook from a test file; never present in a non-test build | Chunk 12 |
| DA-21 Load generator | Level 1 | V-9, N-08 | Standard library only, in test code; 30 clients from one address, each paced at no more than 40 requests per minute (30 × 40 = 1,200 against the per-IP ceiling), create profiles and submit runs, plus a recovery scenario that stays inside the per-IP limit | Chunk 24 |
| DA-22 README note | Optional Level 1 | task §4 item 6 | One short note in "Development" naming `go run ./cmd/stepwiseserver …` and `STEPWISE_PERF_TESTS=1`; no other README change | Chunk 25 |

**Assumptions** (to be confirmed by the executor; not product rules):
- `net/http` `ServeMux` in go1.27.5 supports method-and-path patterns and sets `Request.Pattern` on the request pointer it is given (`OBSERVED` by grep at `server.go:2925`); a duplicate-member-aware decoder is the author's code, not the standard library's.
- A Go-level listener on `127.0.0.1` works in this environment (`UNVERIFIED`: a socket-level check passed in the preflight; Chunk 0 makes the Go-level check).
- The existing helper-process pattern (re-executing the test binary) is portable to the new packages with a unix build constraint by file name.

**This plan introduces no new product rule.** It changes none of D-14 to D-22 or the accepted risks. The defaults Q4 to Q8 are recorded as approved with the documents (finding P3-PF-03); an explicit owner confirmation is open (§11 K-3).

## 7. Effort and Dependency Summary

Basis: one experienced engineer; 1 engineer-day ≈ 6 focused hours; estimates built bottom-up from the chunks of §9. Waits for owner actions and capability checks are excluded. The roadmap's 3.5 to 5.5 engineer-days is stale and is **not** reused (handoff 060 §6; finding P3-PF-06): it omits the server `main`, configuration, startup and shutdown, the limiter engine and the cap, the unlock rule, the log tag and capture tests, and the process-level tests.

| Chunk | Goal | Depends on | Estimate (hours) | State |
| --- | --- | --- | --- | --- |
| 0 | Discovery and baseline | — | 1–2 | Not started |
| 1 | `applog`: the player-ID log tag | 0 | 1–1.5 | Not started |
| 2 | `applog`: JSON logger, `ErrorLog` and fixed line helpers | 1 | 2–3 | Not started |
| 3 | `limit`: clock and keyed token-bucket engine | 0 | 3–5 | Not started |
| 4 | `limit`: client-address keying | 3 | 1.5–2.5 | Not started |
| 5 | `limit`: the four limiters and their first-window maxima | 3, 4 | 1.5–2.5 | Not started |
| 6 | `limit`: failed-recovery cap | 5 | 3–5 | Not started |
| 7 | `limit`: recovery guard and multi-address re-trip tests | 6 | 3–5 | Not started |
| 8 | Import-direction and source-search tests | 1, 2, 7 | 2–3 | Not started |
| 9 | `api`: error envelope, wire helpers and headers | 8 | 2–3 | Not started |
| 10 | `api`: body cap and strict request decoding | 9 | 3–5 | Not started |
| 11 | `api`: router, JSON 404 and 405, constructor | 9, 10 | 3–5 | Not started |
| 12 | `api`: recovery and access-log middleware | 2, 11 | 3–5 | Not started |
| 13 | `api`: authentication and the store seam | 11, 12 | 3–4 | Not started |
| 14 | `api`: `/healthz` | 13 | 1–2 | Not started |
| 15 | `api`: HTTP-layer limits | 7, 13 | 3–4 | Not started |
| 16 | `api`: create and recover | 10, 13, 15 | 4–6 | Not started |
| 17 | `api`: profile endpoints (replace code, read, patch, delete) | 16 | 3–5 | Not started |
| 18 | `api`: unlock rule, pathway list and level read | 13 | 4–6 | Not started |
| 19 | `api`: run flow | 10, 15, 18 | 5–8 | Not started |
| 20 | `stepwiseserver`: configuration, `run`, startup refusal | 14, 19 | 3–5 | Not started |
| 21 | `stepwiseserver`: listener, server values, shutdown, process tests | 20 | 4–6 | Not started |
| 22 | Cross-cutting contract suite over a real server | 17, 19, 21 | 3–5 | Not started |
| 23 | Log-capture session and forbidden-value search | 12, 22 | 3–5 | Not started |
| 24 | Gated p95 and 30-client load tests | 5, 21, 22 | 4–6 | Not started |
| 25 | Final verification, documentation and cleanup | 0–24 | 2–4 | Not started |

**Total:** 71–113.5 focused hours ≈ **11.8–18.9 engineer-days**. The sum covers each of the 26 chunks (0 to 25) exactly once.
- Lower bound: 1+1+2+3+1.5+1.5+3+3+2+2+3+3+3+3+1+3+4+3+4+5+3+4+3+3+4+2 = 71.
- Upper bound: 2+1.5+3+5+2.5+2.5+5+5+3+3+5+5+5+4+2+4+6+5+6+8+5+6+5+5+6+4 = 113.5.
- Conversion: 71 / 6 ≈ 11.8; 113.5 / 6 ≈ 18.9.

This is a ladder of the same order as Phase 02 (21 chunks, 60 to 91 hours): it has five more chunks because it adds three new packages, a process-level server command, a cap with its own concurrency and multi-address tests, a log-capture suite and two gated performance tests. The order is the recommended order; chunks whose dependencies are satisfied (for example 3 to 7 against 1 and 2, or 18 against 15 to 17) may be reordered by the coordinator, recorded in the handoff. The estimate is engineering effort. It is neither calendar time nor agent runtime.

## 8. Execution Contract

### 8.1 Resolved execution policy

| Field | Resolved value | Provenance |
| --- | --- | --- |
| Executor | `chunked-implementation` (installed), delivery-contract mode | S13 |
| Execution mode | `UNSELECTED`. The owner chooses `single-chunk` or `continuous-loop` in the execution instruction | Gate G60-X not given |
| Validation failed-attempt budget | **2** failed validation attempts per current-chunk issue, then stop `BLOCKED`. Finite; never reset by starting a new session | Executor default; no override given |
| Verification commands | ADR 0001 §3.2 plus the new packages, from the repository root (§8.3) | S4, S2 §9 |
| Python environment | **Not needed.** No chunk runs Python | Executor default |
| Handoff, single-chunk | `confirm_before_creating`. Always stop after the selected chunk | Executor default |
| Handoff, continuous-loop | Required after every non-final chunk; fresh session per chunk | Executor invariant |
| **Handoff and evidence location** | **Outside this repository**, at a location the owner names in the execution instruction. **Not** the executor default `docs/handoffs/`: task §11 item 6 allows only task §4 files. Handoff text is never copied into tracked files | Task §11 item 6 overrides the executor default (location only; no core-safety conflict) |
| Environment access | Local repository and local Go only. **No network.** No push, merge, tag, deploy or credentials | Global instructions; executor default; gate G60-N |
| Go command environment | `GOTOOLCHAIN=local` and `GOPROXY=off` on every go command (recommended, `PROPOSED`) so a toolchain or module download can never occur silently | This plan (§4) |
| Shell convention | The owner's sessions route commands through an output-filtering prefix. Hashes, file inventories, `git status`, test counts and test-discovery evidence must be taken with **plain, unfiltered** commands | Owner practice (handoffs 004, 032, 060) |
| Diff base for scope audits | The HEAD recorded at Chunk 0 (not `436c516` if this plan has been committed since): the plan itself is outside task §4 | Plan 01 preflight finding PF-01 |

**Core safety:** fixed by the executor; no setting can change it.
- Source fidelity, compile safety, the required tests and evidence, and diff review.
- Mode boundaries and the stop and escalation rules.
- No changes to authoritative documents.
- No future-phase scaffolding (no frontend, no Docker, no `levels/` content, no static file serving).
- Phase and chunk labels never appear in code symbols, file names or configuration.

### 8.2 Capability Readiness

| ID | Capability | Chunk(s) | Status | Evidence | Authorization source / smallest grant needed |
| --- | --- | --- | --- | --- | --- |
| C-SRC | Source access | all | ESTABLISHED | All §2 sources read at planning | Repository access |
| C-DEP | Dependency acquisition | none | **NOT NEEDED** | The contract fixes `go.mod` and `go.sum` byte-identical (HR-D1); the standard library covers the stack. The approved module set is already in the local cache (`go list -m all` offline printed 26 modules) | **None, and none must be granted.** A need for any module is a **Level 2 request**, never a capability grant. No acquisition step exists in this ladder |
| C-TOOL | Build and runtime: Go toolchain | 0 to 25 | ESTABLISHED | `go version go1.27.5 linux/amd64` (`OBSERVED`); `go.mod` says `go 1.27`, so no download is expected | Local environment. Recommended: `GOTOOLCHAIN=local` on every go command (`PROPOSED`) |
| C-VER | Local verification (`go build`, `go vet`, `gofmt`, `go test`, `go list`, `go mod verify`), real driver, temporary databases under `t.TempDir()` | 0 to 25 | ESTABLISHED | The existing store tests run against the real driver and pass (handoff 060 §4, `OBSERVED` there: 989 PASS) | Local environment |
| C-PROC | Process-level tests (helper process that re-executes the test binary; signals; exit codes) | 21, 23 | ESTABLISHED | The pattern exists and is unix-only (`helper_unix_test.go`, `live_test.go`, `import_unix_test.go`); Linux here | Local environment; unix build constraint by file name |
| C-NET | Loopback listening: a real `http.Server` on a free port on `127.0.0.1` (and `::1`) | 21, 22, 23, 24 | **CONDITIONAL** | A socket-level listen and connect on `127.0.0.1`, and a bind on `::1`, passed in the contract preflight session (`OBSERVED` there). A Go-level listener has **not** been checked (`UNVERIFIED`) | Chunk 0 makes the Go-level check early, in a scratch module outside the repository (listener on port 0, one request). If it fails, chunks 21 to 24 stop `BLOCKED` before any code for them, and the coordinator reports the smallest environment change (permit local loopback sockets) |
| C-RACE | Race detector (V-12) | 3, 6, 7, 15, 25 | ESTABLISHED | `CGO_ENABLED=1`, gcc 15.2.0; `go test -race -count=1 ./...` passed in the preflight (`internal/store` 33.6 s, `OBSERVED` there) | Local environment. **Cost note:** run `-race` at the packages that hold concurrent code (`internal/limit`, `internal/api`) in their chunks and `go test -race ./...` once in Chunk 25, not in every chunk. If cgo becomes unavailable, V-12 is reported "race not run" |
| C-PERF | Gated tests (V-9): p95 of `POST /runs` and the 30-client load test | 24 (build), 25 (the single gated run) | **CONDITIONAL** | Not run; the gating variable does not exist yet | Local environment plus the variable `STEPWISE_PERF_TESTS=1` (DA-16). Run **once** locally and report with a machine description (CPU, cores, memory, Go version, whether other load was present). A skipped V-9 is `INCOMPLETE`, **never** passed |
| C-FS | Filesystem writes | 1 to 25 | CONDITIONAL | — | Only task §4 files: `cmd/stepwiseserver/...`, `internal/api/...`, `internal/limit/...`, `internal/applog/...` (code, tests, fixtures), and an optional README note. Databases and trees only under `t.TempDir()` or a scratch directory outside the repository. **No** change to `go.mod`, `go.sum`, `ci.yml`, `.gitignore`, `.gitattributes`, or any store, rules, levelset or `cmd/level*` file. Authorized by task §4 **plus** a separate execution instruction |
| C-EXT | External services | none | NOT NEEDED | `no-network` (gate G60-N) | None. No module proxy, checksum database, advisory service or API is used |
| C-SEC | Security verification | 25 | CONDITIONAL | — | `go mod verify` locally (it needs no network when the modules are cached); the log-capture and no-secret tests (V-7). A vulnerability scanner would be a new tool: **Level 2, not planned** |
| C-GH | A green GitHub Actions run | after 25 | Owner step | — | Needs an owner-authorized push. **Not executor work**; reported as not run. CI does not run `-race` and does not set the gating variable |
| C-SESS | Session capability | all | UNKNOWN (mode `UNSELECTED`) | — | `single-chunk`: one fresh session per chunk, started by the owner. `continuous-loop`: needs real fresh-session orchestration; if absent, prepare manual next-session prompts and **do not** claim isolation. The independent review after Chunk 25 runs in a separate session |

**Effect on order:** C-NET gates chunks 21 to 24 only; chunks 0 to 20 need no socket. C-DEP is not a gate. No capability grant is needed for chunks 0 to 20.

### 8.3 Per-chunk rules (embedded executor contract)

- Execute only after an explicit execution instruction naming this plan and the mode.
- **Before every chunk:**
  - re-read this plan, task 03, ADR 0003 and the latest handoff;
  - check HEAD and the working tree with plain commands;
  - check the §2 hashes of the PRD, ADRs 0001 to 0003, tasks 01 to 03 **and this plan** (the execution instruction names the expected hash of this plan as committed).

  Material drift in any of them means stop and revalidate (§11 K-1).
- **Single-chunk mode:** stop after the selected chunk. Ask before creating an unrequested handoff.
- **Continuous-loop mode:** one fresh session per chunk. The worker does its post-work and writes a handoff; the main agent checks the exit condition before dispatching the next chunk. Never fake fresh sessions or silently use one long session.
- **Standard focused validation (SFV),** from the repository root, plain commands, with `GOTOOLCHAIN=local GOPROXY=off`:
  1. `test -z "$(gofmt -l .)"` (fix with `gofmt -w <changed .go files>`).
  2. `go vet ./...` exits 0.
  3. `go build ./...` exits 0.
  4. `go test -count=1 ./...` exits 0.
  5. `go mod verify` prints "all modules verified".
  6. `go run ./cmd/levelcheck internal/rules/testdata/levels/valid` exits 0 with the output recorded in Chunk 0 (`files=4 failed=0 warnings=2`; byte-identical).
  7. The chunk's focused `go test -count=1 -v -run '<pattern>' <packages>` (pattern Level 1). **Inspect the `-v` output:** the expected tests ran, none was skipped unexpectedly, and no expected package reports `[no test files]`.
  8. `go test -race -count=1 <package>` for a chunk whose package holds concurrent code (stated in the chunk), where cgo is available.
- **Test-count rule.** The baseline at `436c516` is **989 PASS, 324 top-level, 0 FAIL, 0 SKIP** (`OBSERVED` in handoffs 059 and 060; Chunk 0 re-establishes it with a plain count of `--- PASS`, `--- FAIL` and `--- SKIP` lines from `go test -count=1 -v ./...`, and records the counting command). Every later chunk's total PASS count must be at least the previous chunk's, with 0 FAIL, and the new tests the chunk lists must appear in the `-v` output. Through Chunk 23 the default run reports 0 SKIP. **From Chunk 24 on** the two gated tests (the p95 test and the 30-client load test; names Level 1) are skipped by default and the default `go test ./...` reports exactly those skips. The Chunk 24 report names them. They are **never reported as passed** unless they ran with the gating variable set; the Chunk 25 gated run reports their actual result.
- **Standard post-work (SPW):**
  - plain `git status --short --untracked-files=all`;
  - `git diff` plus a full read of every new untracked file;
  - confirm every changed file is in the chunk's file list and inside task §4; no store, rules, levelset, `cmd/level*`, `go.mod`, `go.sum`, workflow or ignore file changed;
  - confirm every new call site has an existing symbol; no temporary stub returns a success that would be wrong (§9 states each stub's safe behaviour);
  - no database, tree, binary or other artifact left in the repository tree (`git status --ignored` shows nothing new);
  - rerun SFV after any repair;
  - add the chunk's rows to the running V-11 table (HR ID → V row → test name → result);
  - risk assessment: functional, integration, validation gap, rollback note;
  - record actual commands and results (pass, fail, skip, not run), the Level 1 choices made and their reasons.
- **Standard repair and escalation (SRE):**
  - Smallest in-scope repair, within the budget of 2 failed validation attempts.
  - Never weaken a test or an assertion, never edit a golden file, never implement a later chunk to turn the report green.
  - **Stop and escalate on:** any Level 2 matter (§3); a conflict between the PRD and task 03 or ADR 0003; a need to touch a file outside task §4 (in particular a store, rules or levelset change, such as a `Ping`, a `context` or a position accessor); unavailable access (C-NET at Chunk 21); any weakened invariant; the budget exhausted.
- **Ladder changes:** if the actual repository requires a different chunk boundary, record the change and its reason in the handoff and propose it to the owner. Editing this plan needs owner authorization (it is not a task §4 file). A ladder change must preserve requirements, scope, coverage and completed evidence.
- **Rollback boundary:** each chunk's changes are self-contained new or edited files. Undo by discarding that chunk's working-tree changes only; never `reset --hard` or `clean` work the chunk did not create.
- **Statuses:** non-final chunks: `CONTINUABLE`, `BLOCKED`, `INCOMPLETE`; Chunk 25: `READY_FOR_REVIEW`, `BLOCKED`, `INCOMPLETE`.

## 9. Implementation Ladder: Phase 03 HTTP API

Every new path and symbol below is `PROPOSED` until the executor confirms it. Every chunk applies SFV, SPW and SRE (§8.3) and the mode-dependent handoff rule (§8.1: single-chunk asks first; continuous-loop writes the handoff outside the repository). Each chunk names only its own additions and triggers. Package paths are relative to the repository root. In every chunk the files of `internal/rules`, `internal/levelset`, `internal/store`, `cmd/levelcheck`, `cmd/levelimport`, `go.mod`, `go.sum` and `ci.yml` are **protected** (not repeated below). A chunk's temporary stub, where one is named, returns a safe failure (an error or a `500`), never a success.

### Chunk 0: Discovery and Baseline

- **Goal:** confirm the sources, the repository state, this ladder, the toolchain and the capabilities before any code.
- **Requirements:** all (mapping only; nothing implemented).
- **Dependencies and entry conditions:** an explicit execution instruction; the execution mode chosen; the handoff location named (outside the repository); the expected hash of this plan as committed.
- **Files to inspect:** `docs/prd.md`, task 03, ADR 0003, ADRs 0001 and 0002, this plan; `go doc -all ./internal/store` and `go doc ./internal/rules` (plus the symbols of task 03 §2); `internal/store/{store,players,recover,recovery,progress,levels,migrate,guard,import}.go` (signatures, errors, settings); `cmd/levelimport/{main,import}.go`; `.github/workflows/ci.yml`, `go.mod`, `.gitignore`, `.gitattributes`; `internal/rules/imports_test.go`; the seam files of §4.
- **Files to change:** none.
- **Tasks:**
  - [ ] Plain `git rev-parse HEAD 'HEAD^{tree}'`, `git status --short --untracked-files=all --ignored`, `git stash list`, `git ls-files | wc -l`. Record them as the **diff base** and record any pre-existing changes (not to be touched).
  - [ ] Plain `sha256sum -c` of the §2 block, plus this plan's own hash against the value in the execution instruction. Classify any difference per §11 K-1.
  - [ ] `go version`; `go env GOTOOLCHAIN GOPROXY GOSUMDB CGO_ENABLED GOMODCACHE`; `command -v gcc`. Record the toolchain (expected go1.27.5).
  - [ ] Baseline with `GOTOOLCHAIN=local GOPROXY=off`: `go build ./...`, `test -z "$(gofmt -l .)"`, `go vet ./...`, `go mod verify`, `go test -count=1 ./...`, then `go test -count=1 -v ./...` and a plain count of `--- PASS`, `--- FAIL` and `--- SKIP` lines and of top-level tests (record the counting command). Compare with 989 PASS, 324 top-level, 0 FAIL, 0 SKIP. Save the exact stdout and exit code of `go run ./cmd/levelcheck internal/rules/testdata/levels/valid` outside the repository as the SFV step 6 reference.
  - [ ] **Go-level loopback check (C-NET):** in a scratch module **outside the repository** (no dependencies, `GOTOOLCHAIN=local GOPROXY=off`), start an `http.Server` on `127.0.0.1:0`, make one request, read the response, shut down. Record the result. Optionally repeat on `[::1]:0`.
  - [ ] Confirm `internal/api`, `internal/limit`, `internal/applog` and `cmd/stepwiseserver` do not exist (or record what exists).
  - [ ] Confirm the observed seams of §4 against the code (store signatures, `ErrPlayerNotFound` at the later store calls, `PathwayLevels` and `LevelByID` semantics, the helper-process files). Read `$(go env GOROOT)/src/net/http/server.go` around `http: panic serving` and `r.Pattern`, and `request.go` for `MaxBytesError`, read-only.
  - [ ] Read `reached_goal.golden.json` and confirm whether the `explorer-straight-run` fixture with four `move`s reproduces it (DA-19b).
  - [ ] Confirm DA-1 to DA-22 or record Level 1 adjustments (in the handoff, not in tracked files).
  - [ ] Confirm the installed executor content still matches §8 (K-9).
- **Validation and evidence:** the outputs above; the baseline counts; the loopback result.
- **Compile-safe state:** no source changes.
- **Post-work:** `git status` unchanged from the start of the chunk; no file created in the repository; the scratch module is outside it.
- **Repair/escalation:** a failing baseline is recorded as pre-existing and reported before Chunk 1; material drift stops the run (K-1); a failed loopback check blocks chunks 21 to 24 and is reported with the smallest environment change.
- **Stop condition:** state, sources, baseline and ladder are confirmed, or a concrete blocker is reported. Do not start Chunk 1.

### Chunk 1: `applog` — the player-ID log tag

- **Goal:** the tag function and its known-answer tests, in a package that imports nothing of the module.
- **Requirements:** HR-G4, HR-G5, HR-G7; INV-4; R1-02, N-01; V-7 (function part).
- **Dependencies:** Chunk 0.
- **Files to inspect:** ADR 0003 §3.5; task HR-G4, HR-G5.
- **Files to change (`PROPOSED`):** new `internal/applog/tag.go`, `internal/applog/tag_test.go`, and a package comment (in `tag.go` or `doc.go`).
- **Symbols:** `Tag(id string) (string, error)`: accepts exactly 32 lowercase hex characters, decodes them to 16 bytes, hashes SHA-256 over `stepwise-log-tag-v1`, one zero byte, then the 16 bytes, and returns the first 12 lowercase hex characters of the digest; any other input returns a fixed error and hashes nothing. A named constant for the tag length (12; bounds 8 to 16).
- **Tasks:**
  - [ ] Implement the derivation (standard library `crypto/sha256`, `encoding/hex` only); no key, no secret, no clock, no randomness.
  - [ ] Known-answer tests: `00112233445566778899aabbccddeeff` gives digest `2ece5d2ec678adf729fc91a6bceedaf6ad1554fd30ad14695d582915449d5b66` and tag `2ece5d2ec678`; `000102030405060708090a0b0c0d0e0f` gives digest `8370c5e904ef1fdfb7ebb55e5dbc5e82b943043e94067d14a1bbd27fbba0385b` and tag `8370c5e904ef`.
  - [ ] Rejection table: an empty string, 31 and 33 characters, upper-case hex, non-hex, a 6-character recovery code (`ABC234`), a code in lower case, a string with a space; each returns the error and none is hashed (assert by a test that the error value is returned and the result is empty).
- **Excluded:** the logger (Chunk 2); any import of another package of the module (HR-D3).
- **Compile-safe state:** a new leaf package with passing tests; nothing calls it yet.
- **Validation:** SFV. Focused: `go test -count=1 -v ./internal/applog/ -run 'Tag'`.
- **Repair/escalation triggers:** a vector that does not reproduce → recompute with `sha256sum` and `xxd` and report; any need for a key → stop (Level 2).
- **Risk/rollback:** hashing the hex text instead of the 16 bytes would still pass a self-made test, so the two vectors are the guard. Rollback: delete the new package.
- **Stop condition:** SFV green; both vectors and every rejection case evidenced.

### Chunk 2: `applog` — JSON logger, `ErrorLog` and fixed line helpers

- **Goal:** one place that builds the JSON `slog` logger, the `slog`-backed standard logger for `http.Server.ErrorLog`, and the fixed line shapes the other packages emit.
- **Requirements:** HR-G1, HR-G3 (shape), HR-G6 (logger), HR-R10 (alert line); R1-08; V-7 (shape).
- **Dependencies:** Chunk 1.
- **Files to inspect:** ADR 0003 §3.5; `log/slog` in the standard library (`NewJSONHandler`, `NewLogLogger`).
- **Files to change (`PROPOSED`):** new `internal/applog/log.go`, `internal/applog/log_test.go`.
- **Symbols:** `New(w io.Writer) *slog.Logger` (JSON handler, level and time fields kept); `ErrorLog(l *slog.Logger) *log.Logger`; line helpers with **fixed** messages and field names: a request line (route pattern or the fixed text `unmatched`, method, status, duration in milliseconds, optional tag), an alert line (count, threshold, window seconds, cooldown seconds, nothing else), a recovery-failure line and a panic line (fixed text, no other field). A helper never takes an `error`, an address, an ID, a header, a body or a code as input.
- **Tasks:**
  - [ ] Implement the logger and the helpers; the helper signatures make a forbidden value impossible to pass (no `error`, no `net.Addr`, no `*http.Request`).
  - [ ] Tests write to a buffer: every line is valid JSON; the alert line has exactly the fields count, threshold, window, cooldown plus the standard time, level and message; the request line carries no field for an ID, an IP or a query; a request line without a tag has no `tag` member; the `ErrorLog` logger writes JSON (a message printed through it appears as a JSON line, not plain text).
- **Excluded:** the middleware (Chunk 12); the cap (Chunk 6); any import of another package of the module.
- **Compile-safe state:** additive code in a leaf package; nothing calls it yet.
- **Validation:** SFV. Focused: `go test -count=1 -v ./internal/applog/`.
- **Repair/escalation triggers:** a helper needing a value the rules forbid → redesign the helper, never relax HR-G3.
- **Risk/rollback:** field names become the log contract for Phase 07 operators; rollback: revert `log.go` and its test.
- **Stop condition:** SFV green; the shape tests evidenced.

### Chunk 3: `limit` — clock and keyed token-bucket engine

- **Goal:** the injectable clock and a generic keyed token-bucket limiter with entry cap, eviction and idle sweep.
- **Requirements:** HR-R5, HR-R6; N-04, N-06; V-6 (engine, no sleeping), V-12.
- **Dependencies:** Chunk 0.
- **Files to inspect:** ADR 0003 §3.7; task HR-R5, HR-R6.
- **Files to change (`PROPOSED`):** new `internal/limit/clock.go`, `internal/limit/bucket.go`, `internal/limit/bucket_test.go`. Three paths; justified because the clock is a few lines and the tests belong with the engine.
- **Symbols:** a `Clock` (a function or one-method interface returning `time.Time`); a limiter type created with capacity, refill rate, entry cap and the clock; `Allow(key string) (ok bool, retryAfter time.Duration)`; `Sweep()` removing entries that have refilled to capacity; eviction of the entry idle longest at the cap; a method to report the number of entries for tests. Safe for concurrent use (one mutex).
- **Tasks:**
  - [ ] Token bucket with fractional refill computed from the injected clock; the first `Allow` of a new key starts full.
  - [ ] Entry cap: at the cap a new key evicts the entry idle longest; an idle sweep drops entries whose bucket is full again.
  - [ ] `retryAfter` in whole seconds, rounded up, at least one when the call is refused.
  - [ ] Tests with a fake clock and no `time.Sleep`: burst then refusal, refill after advancing, partial refill, the first-window maximum from a full bucket (capacity plus refill over the window), cap and eviction (the evicted key restarts full: the accepted consequence of ADR 0003 §3.7), sweep, `retryAfter` values, concurrent `Allow` calls under `-race`.
- **Excluded:** address keying (Chunk 4); the four concrete limiters (Chunk 5); the cap (Chunk 6); any import of another package of the module.
- **Compile-safe state:** additive code; nothing calls it yet.
- **Validation:** SFV plus `go test -race -count=1 ./internal/limit/`. Focused: `go test -count=1 -v ./internal/limit/ -run 'Bucket|Limiter|Sweep|Evict'`. A source search shows no `time.Sleep` in the package's tests.
- **Repair/escalation triggers:** a flaky timing assertion → the clock is fake, so the cause is logic; fix the logic, never add a sleep.
- **Risk/rollback:** off-by-one in refill and rounding; rollback: delete the three files.
- **Stop condition:** SFV and the race pass green; every listed case evidenced.

### Chunk 4: `limit` — client-address keying

- **Goal:** the per-IP key function.
- **Requirements:** HR-R4, HR-R3 (key from a peer address); N-04; V-6.
- **Dependencies:** Chunk 3.
- **Files to inspect:** ADR 0003 §3.7 (IPv6 and IPv4 paragraph); `net/netip` (`ParseAddrPort`, `Unmap`, `Is4In6`, `Prefix`).
- **Files to change (`PROPOSED`):** new `internal/limit/addr.go`, `internal/limit/addr_test.go`.
- **Symbols:** `ClientKey(remoteAddr string) (string, bool)`: parse `host:port` (as `Request.RemoteAddr` gives), unmap an IPv4-mapped IPv6 form to IPv4, key an IPv4 address whole, key an IPv6 address by its /64 prefix; an unparsable address reports `false` (the caller treats it as the fixed key of an unparsable peer, Level 1, recorded).
- **Tasks:**
  - [ ] Implement with `net/netip` only.
  - [ ] Table tests: two IPv6 addresses in one /64 give one key; addresses in different /64 prefixes differ; two distinct IPv4 addresses never share a key; `::ffff:192.0.2.1` and `192.0.2.1` give one key; a zone-bearing IPv6 address is handled; a bracketed IPv6 with a port parses; an unparsable string is reported.
- **Excluded:** any use of a forwarded header (HR-R3; Level 2).
- **Compile-safe state:** additive pure function.
- **Validation:** SFV. Focused: `go test -count=1 -v ./internal/limit/ -run 'ClientKey|Addr'`.
- **Repair/escalation triggers:** none expected.
- **Risk/rollback:** a wrong prefix length shares or splits buckets; rollback: delete the two files.
- **Stop condition:** SFV green; every table row evidenced.

### Chunk 5: `limit` — the four limiters and their first-window maxima

- **Goal:** the numbers of ADR 0003 §3.7 as one `Config` and four limiters, with the first-window maxima asserted.
- **Requirements:** HR-R2 (engine side), HR-R7 (constants), D-10; R1-07 (Q7); V-6.
- **Dependencies:** Chunks 3 and 4.
- **Files to inspect:** ADR 0003 §3.7; task HR-R2, HR-R7.
- **Files to change (`PROPOSED`):** new `internal/limit/limiters.go`, `internal/limit/limiters_test.go`.
- **Symbols:** `Config` with, for each limiter, capacity, refill rate and entry cap, plus the sweep period; `DefaultConfig()` with the DA-5 numbers (profile creation 60 and 1 per minute; runs per player 20 and 1 per second; runs per IP 300 and 25 per second; recovery 30 and 3 per minute; entry cap 100,000; sweep every minute); a `Limiters` value holding the four limiters, with named keys for the `limit` member (`profile_create_ip`, `run_player`, `run_ip`, `recovery_ip`).
- **Tasks:**
  - [ ] Construct the four limiters from `Config`; tests can inject other numbers and the clock.
  - [ ] Maxima tests with the fake clock: from a full bucket the most one key can do in the first window is 120 profile creations in the first hour, 80 runs per player in the first minute, 1,800 runs per IP in the first minute and 60 recovery attempts in the first 10 minutes; the next call is refused with the right `retryAfter`.
  - [ ] An assertion on the recovery constants: capacity plus refill over the cap window is 60 (the figure HR-R7 uses for the threshold bound).
- **Excluded:** the cap and its threshold (Chunk 6); HTTP wiring (Chunk 15); a strict window maximum (a Q7 outcome, not Level 1).
- **Compile-safe state:** additive; nothing calls it yet.
- **Validation:** SFV. Focused: `go test -count=1 -v ./internal/limit/ -run 'Config|Maxima|Limiters'`.
- **Repair/escalation triggers:** a number that cannot meet a PRD sustained rate without changing the burst bound → stop and report (Q7 is an owner matter).
- **Risk/rollback:** the burst on top of the sustained rate is the owner-approved reading; rollback: delete the two files.
- **Stop condition:** SFV green; the four maxima and the constant assertion evidenced.

### Chunk 6: `limit` — failed-recovery cap

- **Goal:** the server-wide cap with one lock, a tumbling window, a fixed cooldown and exactly one alert per trip.
- **Requirements:** HR-R7 (assertion), HR-R8, HR-R9 (values), HR-R10, HR-R6; D-06, D-22; R1-03, N-03; V-6, V-12.
- **Dependencies:** Chunk 5.
- **Files to inspect:** ADR 0003 §3.8 (all eight rules and the tables); task HR-R7 to HR-R10.
- **Files to change (`PROPOSED`):** new `internal/limit/cap.go`, `internal/limit/cap_test.go`.
- **Symbols:** a `Cap` created with threshold, window, cooldown, the clock and an alert callback receiving count, threshold, window and cooldown; `Blocked() (retryAfter time.Duration, blocked bool)`; `RecordFailure()` (counts a failed attempt: increments, compares, sets the blocked-until time and calls the alert, all under one mutex; a failure that arrives while a block is active is not counted); the DA-6 values 100, 10 minutes, 10 minutes as defaults.
- **Tasks:**
  - [ ] State is O(1): window start, failure count, blocked-until time. The window is tumbling: it starts at the first failure after the previous window or block ended; the count resets when a window ends without a trip and when a block ends. The cooldown has a fixed end; requests during the block never extend it.
  - [ ] Constants assertion (HR-R7): threshold at least 61 and strictly above capacity plus refill over the window of the recovery limiter (60); the test fails if either number is changed to break the bound.
  - [ ] Tests with the fake clock: the trip at exactly the threshold, one alert with the exact fields, the block ends at the fixed time, `Blocked` reports the seconds left, a failure during a block is not counted and does not extend it, the window resets at its end and at the end of a block, a window that ends without a trip resets the count.
  - [ ] **200 concurrent failures give exactly one alert and one block** (threshold 100): run under `-race`; assert one alert call and one blocked state; assert the count never exceeds what one lock allows.
- **Excluded:** the composition with the per-IP bucket (Chunk 7); HTTP; logging (the callback is injected; the line is emitted by the caller via `internal/applog`).
- **Compile-safe state:** additive; nothing calls it yet.
- **Validation:** SFV plus `go test -race -count=1 ./internal/limit/`. Focused: `go test -count=1 -v ./internal/limit/ -run 'Cap'`. Repeat the concurrent test several times (record the count) to check for flakiness.
- **Repair/escalation triggers:** a second alert or an extended cooldown → fix the lock scope; a threshold below 61 → stop (HR-R7).
- **Risk/rollback:** the single-lock rule is the core of D-22; rollback: delete the two files.
- **Stop condition:** SFV and the race pass green; the 200-failure case and every window case evidenced.

### Chunk 7: `limit` — recovery guard and multi-address re-trip tests

- **Goal:** one type that composes the three recovery checks in the contract's order, and the multi-address simulations that justify D-22's recorded numbers.
- **Requirements:** HR-R8 (order, overshoot), HR-R9 (re-trip behaviour), HR-R6; D-06; V-6, V-12.
- **Dependencies:** Chunk 6.
- **Files to inspect:** ADR 0003 §3.8 (rule 3, rule 8, the two tables); task HR-L9 (recover line).
- **Files to change (`PROPOSED`):** new `internal/limit/recovery.go`, `internal/limit/recovery_test.go`.
- **Symbols:** a `Recovery` guard with: `Admit(key string)` returning one of `blocked (retryAfter)`, `rate limited (retryAfter)` or `admitted`, in that order (blocked first, **before** the per-IP bucket is touched, so a blocked request neither checks nor consumes a code and counts nowhere); `Fail()` (a failed attempt: `Cap.RecordFailure`); an optional re-check of the block just before the store call (Level 1, recorded).
- **Tasks:**
  - [ ] Blocked requests do not touch the per-IP bucket (assert the bucket is unchanged), do not count as failures, and get the same retry-after for every key.
  - [ ] **One address hammering recovery for a whole window** gets `rate limited` and never trips the cap (threshold 100 is above the 60 one address can make).
  - [ ] Multi-address simulations, injected keys and clock, option A: two addresses trip and re-trip every cycle and recovery is blocked about 60% of the time (assert the 55% to 65% band over several cycles); three addresses about 90% (85% to 95%); four addresses give a continuous block. Record the measured fractions.
  - [ ] A failure that completes during a block is not counted (the in-flight overshoot case).
  - [ ] Concurrency: parallel `Admit` and `Fail` calls under `-race`.
- **Excluded:** HTTP and the store call (Chunk 16).
- **Compile-safe state:** additive.
- **Validation:** SFV plus `go test -race -count=1 ./internal/limit/`. Focused: `go test -count=1 -v ./internal/limit/ -run 'Recovery|Reretrip|Overshoot'`. A source search shows no `time.Sleep`.
- **Repair/escalation triggers:** a simulated fraction far outside the documented values → compare with ADR 0003 §3.8 rules 1 to 8 before changing code; if the documents disagree with the rules, report (do not change the numbers: Q8 is an owner matter).
- **Risk/rollback:** the fractions are `INFERRED` in the ADR; the simulation is the first measurement. Rollback: delete the two files.
- **Stop condition:** SFV and race green; the single-address, re-trip and overshoot cases evidenced.

### Chunk 8: Import-direction and source-search tests

- **Goal:** the architectural guards exist before `internal/api` imports anything.
- **Requirements:** HR-D3, HR-D6, HR-D2 and HR-D4 (named rerun), INV-7, INV-8; R1-11, R1-12; V-1.
- **Dependencies:** Chunks 1, 2, 7 (the new leaf packages exist and are listed).
- **Files to inspect:** `internal/rules/imports_test.go` (the helper pattern; unexported, so re-implemented); ADR 0003 §3.2; task HR-D3, HR-D6.
- **Files to change (`PROPOSED`, DA-2):** new `internal/limit/direction_test.go` and `internal/limit/source_test.go`. No edit to `internal/rules` (HR-D2).
- **Symbols:** pure helpers over `go list -f '{{.ImportPath}} {{join .Imports " "}}' ./...` rows run from the module root: a violation list for the direction rules (`internal/limit` and `internal/applog` import no module package; `internal/api` imports only store, rules, limit and applog among module packages; `cmd/stepwiseserver` only api, limit, applog and store; no module package imports `internal/api` or `cmd/stepwiseserver`); a source search that flags `rules.Program{` and `rules.Level{` in non-test files of `internal/api` and `cmd/stepwiseserver`.
- **Tasks:**
  - [ ] Real-tree test: the listed packages include `internal/limit` and `internal/applog` (a guard against a vacuous pass); packages not yet created (`internal/api`, `cmd/stepwiseserver`) are allowed to be absent now and are checked as soon as they exist.
  - [ ] **Synthetic negative cases:** a row where `internal/limit` imports `internal/store`; where `internal/applog` imports `internal/rules`; where a package imports `internal/api`; where `internal/api` imports `cmd/stepwiseserver`; where `cmd/stepwiseserver` imports `internal/rules`. Each yields exactly the expected violation.
  - [ ] Source-search tests: a synthetic file containing `rules.Program{` and one containing `rules.Level{` are flagged; test files are ignored; the real tree passes.
  - [ ] Run `go test -count=1 -v ./internal/rules/` and record that `TestModuleRequiresOnlyApprovedModules`, `TestModulePackagesComeFromApprovedModules`, `TestOnlyStoreImportsTheDriver`, `TestRulesPackagesImportNoOtherModulePackages`, `TestRulesPackageHasNoForbiddenDirectImports` and `TestRulesPackageHasNoForbiddenTransitiveDependencies` ran and passed, unchanged.
- **Excluded:** any edit to `internal/rules/imports_test.go`.
- **Compile-safe state:** test-only chunk.
- **Validation:** SFV. Focused: `go test -count=1 -v ./internal/limit/ -run 'Direction|Source'` and the rules command above.
- **Repair/escalation triggers:** the tests cannot be written without editing `internal/rules` → stop and report (HR-D2).
- **Risk/rollback:** a prefix match that treats `internal/apix` as `internal/api`; match whole path segments. Rollback: delete the two files.
- **Stop condition:** SFV green; the real tree passes and every synthetic negative fails as expected; the six rules tests unchanged and passing.

### Chunk 9: `api` — error envelope, wire helpers and headers

- **Goal:** the response vocabulary of ADR 0003 §3.9 as code, before any handler.
- **Requirements:** HR-E1, HR-E2, HR-E4, HR-E7; FR-15; V-8.
- **Dependencies:** Chunk 8.
- **Files to inspect:** ADR 0003 §3.9 (error table, headers); task HR-E1 to HR-E4, HR-E7.
- **Files to change (`PROPOSED`):** new `internal/api/errors.go`, `internal/api/respond.go`, `internal/api/respond_test.go`. Three paths; justified because the envelope and the writer are one cohesive unit and the test belongs with them.
- **Symbols:** the error code constants (`invalid_request`, `unauthorized`, `level_locked`, `not_found`, `unknown_pathway`, `unknown_level`, `recovery_failed`, `method_not_allowed`, `level_version_outdated`, `request_too_large`, `unsupported_media_type`, `invalid_language`, `invalid_program`, `rate_limited`, `recovery_blocked`, `internal_error`) with their statuses; `writeError(w, code, opts…)` producing `{"error":{"code":…}}` with optional `details` (`[{"code","path"}]`, never `Message`) and `limit`; `writeJSON(w, status, body)` for fixed-shape bodies; a function that sets `Cache-Control: no-store`, `X-Content-Type-Options: nosniff` and `Content-Type: application/json`, and never sets a CORS header or a cookie.
- **Tasks:**
  - [ ] Implement the vocabulary and writers; a 500 body is `{"error":{"code":"internal_error"}}` with no detail.
  - [ ] Tests: every code gives its status and a body with only the documented members (only `rate_limited` has `limit`, only `invalid_program` has `details`); `details` carry `code` and `path` and never a `message`; headers on every writer path, including errors; no `Access-Control-*` or `Set-Cookie`; a bearer or request body is never echoed.
- **Excluded:** routing and middleware (Chunks 11 and 12); the `/healthz` body (Chunk 14; not the envelope).
- **Compile-safe state:** additive; unreferenced helpers are fine.
- **Validation:** SFV. Focused: `go test -count=1 -v ./internal/api/ -run 'Error|Respond|Header'`. Re-run the Chunk 8 direction test and record that `internal/api` imports only allowed packages.
- **Repair/escalation triggers:** a code that does not fit the table → stop (the vocabulary is contract).
- **Risk/rollback:** members beyond the documented set leak into a response; the exact-members tests are the guard. Rollback: delete the three files.
- **Stop condition:** SFV green; the code table and header rules evidenced.

### Chunk 10: `api` — body cap and strict request decoding

- **Goal:** every request body is capped, content-typed and strictly decoded in one place.
- **Requirements:** HR-R1, HR-E5, HR-L3 (envelope rule), HR-P5 (members); P3-PF-05 (c); V-6 (413 boundary), V-8.
- **Dependencies:** Chunk 9.
- **Files to inspect:** ADR 0003 §3.9 (headers and hardening); task HR-E5; `encoding/json` (`Decoder`, `Token`, `DisallowUnknownFields`); `net/http` `MaxBytesReader` and `MaxBytesError`.
- **Files to change (`PROPOSED`):** new `internal/api/decode.go`, `internal/api/decode_test.go`.
- **Symbols:** a decoder that, for a request with a body: checks the media type (DA-11), reads through `http.MaxBytesReader` at 16,384 bytes, requires a JSON object at the top level, walks the top-level members to reject a **duplicate member**, rejects `null`, an array, a non-object, an unknown member, trailing data, a missing required member and a wrong type, and keeps a named member as `json.RawMessage`; it reports `request_too_large` (a `*http.MaxBytesError`), `unsupported_media_type` or `invalid_request` as typed results the handlers map to the envelope. For `POST /players` the caller allows an empty body or `{}`.
- **Tasks:**
  - [ ] Implement per DA-11 and DA-12.
  - [ ] Tests: a body of exactly 16,384 bytes passes the cap and 16,385 gives 413 (build valid JSON padded to the size); `Content-Type` table (`application/json`, `application/json; charset=utf-8`, `text/plain`, `application/x-www-form-urlencoded`, missing, a malformed value); strict-decoding negatives: unknown member, trailing data (`{"a":1} {}`), `null`, `[]`, a string, a number, a missing required member, a wrong type, and a **duplicate member** (`{"language":"id","language":"en"}`); an empty body and `{}` accepted only where the caller allows; the 413 is decided before the media-type check, and the 415 before the envelope check (precedence of HR-L9 steps 4 to 6); the request body text never appears in the error output.
- **Excluded:** the handlers; the precedence of checks that come before the body (bearer, limits).
- **Compile-safe state:** additive.
- **Validation:** SFV. Focused: `go test -count=1 -v ./internal/api/ -run 'Decode|Cap|ContentType|Strict'`.
- **Repair/escalation triggers:** the standard decoder keeps the last duplicate silently → the explicit token walk is the fix (DA-12), not a loosened rule.
- **Risk/rollback:** the token walk must handle nested values without recursing deeply on hostile input (the 16 KB cap bounds it); rollback: delete the two files.
- **Stop condition:** SFV green; the boundary, media-type and strictness tables evidenced.

### Chunk 11: `api` — router, JSON 404 and 405, constructor

- **Goal:** the constructor, the route table of ADR 0003 §3.9 with stub handlers, and JSON answers for the router's own 404 and 405.
- **Requirements:** HR-E3, HR-E4; HR-A3 (route table shape); P3-PF-05 (a) and (b); V-8.
- **Dependencies:** Chunks 9 and 10.
- **Files to inspect:** ADR 0003 §3.9 (route table, router answers); `net/http` `ServeMux` and `Request.Pattern`.
- **Files to change (`PROPOSED`):** new `internal/api/server.go`, `internal/api/server_test.go`.
- **Symbols:** the options struct (DA-8) and a constructor returning an `http.Handler`; the ten routes registered with method-and-path patterns (`POST /api/v1/players`, `POST /api/v1/players/recover`, `POST /api/v1/players/me/recovery-code`, `GET /api/v1/players/me`, `PATCH /api/v1/players/me`, `DELETE /api/v1/players/me`, `GET /api/v1/pathways/{pathway}/levels`, `GET /api/v1/levels/{id}`, `POST /api/v1/runs`, `GET /healthz`); each route's handler is a **stub answering `500 internal_error`** until its chunk lands (never a success); the interceptor of DA-10 turning the mux's plain-text 404 and 405 into the JSON envelope (405 keeps `Allow`).
- **Tasks:**
  - [ ] Register the routes without a catch-all `/` pattern; wrap the mux so a 404 and a 405 use the envelope and every response carries the headers.
  - [ ] Decide and record the unclean-path behaviour (DA-10): either a JSON 404 or a redirect carrying `no-store` and `nosniff`.
  - [ ] Tests: unknown route gives JSON `404 not_found`; a known path with the wrong method gives JSON `405 method_not_allowed` with `Allow`; headers on both; the redirect case (if issued) carries both headers; the pattern the mux matched is visible on the request after `ServeHTTP` (the test passes the same request pointer in, as a middleware will), and is empty for a 404 and a 405; the stub handlers answer `500`, so no route can look successful.
- **Excluded:** real handlers; logging and recovery middleware (Chunk 12); authentication (Chunk 13).
- **Compile-safe state:** the server builds and answers every route with a safe failure.
- **Validation:** SFV. Focused: `go test -count=1 -v ./internal/api/ -run 'Router|NotFound|MethodNotAllowed|Redirect|Pattern'`.
- **Repair/escalation triggers:** a need for a catch-all route → stop (it would log `/`; P3-PF-05 b).
- **Risk/rollback:** the interceptor must not hide a handler's own status; rollback: delete the two files.
- **Stop condition:** SFV green; the 404, 405, redirect and pattern cases evidenced.

### Chunk 12: `api` — recovery and access-log middleware

- **Goal:** the outermost panic recovery and the access line, in the order that keeps the route pattern readable.
- **Requirements:** HR-G1, HR-G2, HR-G3, HR-G6; R1-08, N-02; P3-PF-05 (a); V-7 (middleware part).
- **Dependencies:** Chunks 2 and 11.
- **Files to inspect:** ADR 0003 §3.5 (panics, request fields); `net/http/server.go` around `http: panic serving`.
- **Files to change (`PROPOSED`):** new `internal/api/middleware.go`, `internal/api/middleware_test.go`; `internal/api/server.go` (wire the chain and the test-only route hook).
- **Symbols:** a recovery middleware (outermost): catches a panic, logs the fixed panic line without an address or stack text, answers `500 internal_error` with the headers; an access-log middleware: passes the **same** `*http.Request` to the next handler, then logs the matched `r.Pattern` (or `unmatched`), method, status, duration and the tag only when authentication set one on the request context; a status-capturing response writer; the options hook that lets a test register an extra route (DA-20).
- **Tasks:**
  - [ ] Order per DA-9: recovery, access log, headers, mux. Set `Server.ErrorLog` use in Chunk 21 (the constructor exposes the logger).
  - [ ] Tests with a buffer logger: every line is JSON; the line carries the pattern, never the raw path (a 404 on `/api/v1/levels/…` with an ID-like path segment logs `unmatched`, and so does a 405, including with the JSON body); no query string, no header value, no IP in any line; a request without a tag has no `tag`; the **forced panic** through a test-only route gives `500` JSON, one fixed log line, and no remote address in the output.
- **Excluded:** the tag (set by Chunk 13, where authentication exists); the `ErrorLog` wiring into `http.Server` (Chunk 21).
- **Compile-safe state:** the chain wraps the existing router; stubs still answer `500`.
- **Validation:** SFV plus `go test -race -count=1 ./internal/api/`. Focused: `go test -count=1 -v ./internal/api/ -run 'Middleware|Panic|AccessLog|Unmatched'`.
- **Repair/escalation triggers:** the pattern reads empty for a matched route → the request pointer was replaced; fix the middleware, not the test.
- **Risk/rollback:** a wrapped request breaks `r.Pattern`; the pattern tests are the guard. Rollback: revert `middleware.go` and the `server.go` edit.
- **Stop condition:** SFV and race green; the pattern, unmatched, no-IP and forced-panic cases evidenced.

### Chunk 13: `api` — authentication and the store seam

- **Goal:** the bearer check, the one 401 shape, the narrow store interface and the player-not-found mapping that the later handlers use.
- **Requirements:** HR-A1, HR-A2, HR-A3, HR-A4, HR-A5 (seam); INV-4; P3-PF-05 (e); V-3.
- **Dependencies:** Chunks 11 and 12.
- **Files to inspect:** ADR 0003 §3.6; `go doc ./internal/store` (`FindPlayer`, `Player`); task HR-A1 to HR-A5.
- **Files to change (`PROPOSED`):** new `internal/api/auth.go`, `internal/api/store.go` (the interface), `internal/api/auth_test.go`; `internal/api/server.go` (options field for the store).
- **Symbols:** the interface of DA-7 listing exactly the store methods the handlers call; an authentication wrapper for a handler that requires the bearer: reads `Authorization`, requires the scheme `Bearer` and an ID of exactly 32 lowercase hex characters **before any store call**, calls `FindPlayer`, maps `ErrPlayerNotFound` and every malformed case to the **same** 401 (status, body, headers), puts the player ID (an unexported context key) and its tag (`applog.Tag`) on the request context for the handler and the access line; a helper that maps `ErrPlayerNotFound` from any later store call to the same 401; any other store error maps to `500 internal_error`.
- **Tasks:**
  - [ ] Implement the wrapper and the interface; `*store.Store` must satisfy the interface (a compile-time assertion in a non-test file is allowed).
  - [ ] Tests with a counting wrapper over a real store: no header, wrong scheme (`Basic`, `bearer`), a 31-character, a 33-character, an upper-case, a non-hex, an unknown and a deleted ID all give identical status, body and headers; a malformed bearer makes **no store call** (the wrapper fails the test on any call); a valid bearer in a query string is ignored (401); a valid bearer reaches the handler with the ID in the context; the three unauthenticated routes are the only routes that do not need a bearer (route table check, using the stub handlers).
  - [ ] The HR-A5 seam: a test wrapper that deletes the player **after** authentication and before the next store call makes the helper return the same 401 (the real handlers' tests in Chunks 17 to 19 use it).
- **Excluded:** the handlers themselves; `/healthz` (Chunk 14); limits (Chunk 15).
- **Compile-safe state:** authenticated routes still answer through their stubs; the wrapper is applied to them and returns 401 or 500, never a success.
- **Validation:** SFV plus `go test -race -count=1 ./internal/api/`. Focused: `go test -count=1 -v ./internal/api/ -run 'Auth|Bearer|Unauthorized|Seam'`.
- **Repair/escalation triggers:** needing a store method that does not exist (a `Ping`, a `context`) → stop (Level 2).
- **Risk/rollback:** distinguishable 401s are an oracle; the byte-equality test is the guard. Rollback: revert the three new files and the `server.go` edit.
- **Stop condition:** SFV and race green; the eight 401 cases, the no-store-call case and the seam evidenced.

### Chunk 14: `api` — `/healthz`

- **Goal:** the unauthenticated health route.
- **Requirements:** HR-S7; D-17 (wiring side); V-2 (health part), V-8.
- **Dependencies:** Chunk 13.
- **Files to inspect:** ADR 0003 §3.12; task HR-S7.
- **Files to change (`PROPOSED`):** new `internal/api/health.go`, `internal/api/health_test.go`; `internal/api/server.go` (route wiring).
- **Symbols:** the handler: `FindPlayer` with the all-zero 32-hex ID through the store interface; `ErrPlayerNotFound` gives `200 {"status":"ok"}`; any other result gives `503 {"status":"unavailable"}`. The body is **not** the error envelope. No counts, paths, versions or error text.
- **Tasks:**
  - [ ] Implement per DA-14.
  - [ ] Tests: a healthy store gives the exact `200` body; a closed store gives the exact `503` body; both carry `no-store` and `nosniff`; no bearer is needed; the body and the log line carry no error text (a closed-store error text is not in either).
- **Excluded:** a store `Ping` (Level 2); the container health check (Phase 07).
- **Compile-safe state:** one more working route.
- **Validation:** SFV. Focused: `go test -count=1 -v ./internal/api/ -run 'Health'`.
- **Repair/escalation triggers:** the all-zero ID is ever a real player → report (it cannot be, as IDs are random; note only).
- **Risk/rollback:** a health read counts against the pool of four; negligible. Rollback: revert the new files and the route wiring.
- **Stop condition:** SFV green; both bodies evidenced.

### Chunk 15: `api` — HTTP-layer limits

- **Goal:** the client key, the per-IP and per-player checks and the `429` answers, as reusable steps for the handlers.
- **Requirements:** HR-R2 (HTTP side), HR-R3, HR-R5 (order), N-07; V-6, V-12.
- **Dependencies:** Chunks 7 and 13.
- **Files to inspect:** ADR 0003 §3.7 and §3.9 (precedence); `internal/limit` (`ClientKey`, `Limiters`, `Config`).
- **Files to change (`PROPOSED`):** new `internal/api/limits.go`, `internal/api/limits_test.go`; `internal/api/server.go` (options carry `limit.Config`, the clock and the limiters).
- **Symbols:** a function deriving the key from `r.RemoteAddr` **only**; steps for the handlers: profile-creation IP check; run IP check then run per-player check (the per-player check happens only after authentication, so unknown IDs never reach that map); recovery admission (`limit.Recovery.Admit`); a writer for `429 rate_limited` with the `limit` member and `Retry-After` in whole seconds, and for `429 recovery_blocked` (no `limit`).
- **Tasks:**
  - [ ] Implement; the limiters and clock come from the options (DA-8).
  - [ ] Tests (fake clock, no sleep): each key trips at its limit and names itself in `limit`; `Retry-After` is set; **`X-Forwarded-For` and `Forwarded` headers are ignored** and do not change the key (HR-R3); an IPv6 peer in one /64 shares a bucket; the per-player map is untouched by an unauthenticated request; the blocked recovery answer is decided before the body is read (a body reader that fails the test if read).
  - [ ] A comment-level note, recorded for the owner (not a code change): behind a proxy every client is one peer address (N-07; Q5 before Phase 07).
- **Excluded:** the handlers' use of the steps (Chunks 16 and 19); trusting any forwarded header (Level 2).
- **Compile-safe state:** additive helpers; route handlers are still stubs.
- **Validation:** SFV plus `go test -race -count=1 ./internal/api/ ./internal/limit/`. Focused: `go test -count=1 -v ./internal/api/ -run 'Limit|Forwarded|RetryAfter|Blocked'`.
- **Repair/escalation triggers:** any temptation to read a forwarded header → stop (Level 2).
- **Risk/rollback:** a wrong key shares or splits buckets; the key tests are the guard. Rollback: revert the two new files and the `server.go` edit.
- **Stop condition:** SFV and race green; each limit name, the forwarded-header case and the order cases evidenced.

### Chunk 16: `api` — create and recover

- **Goal:** the two unauthenticated player endpoints, with their precedence and the cap wiring.
- **Requirements:** HR-P1, HR-P2, HR-P7, HR-R8 (HTTP side), HR-L9 (recover and create lines), HR-E5; D-05, D-06, D-11, D-19, D-20; R1-01, R1-03, N-03; V-4, V-6.
- **Dependencies:** Chunks 10, 13 and 15.
- **Files to inspect:** ADR 0003 §3.9 (routes, uniform failure, precedence); `go doc ./internal/store` (`CreatePlayer`, `RecoverPlayer`, errors); task HR-P1, HR-P2.
- **Files to change (`PROPOSED`):** new `internal/api/players.go`, `internal/api/players_test.go`; `internal/api/server.go` (route wiring).
- **Symbols:** `POST /api/v1/players`: order route, per-IP profile-creation limit, body checks (413, 415, 400), language value (`422 invalid_language`), `CreatePlayer`; an empty body or `{}` means `id`; `201` with `player_id`, `nickname`, `avatar`, `recovery_code` and `no-store`. `POST /api/v1/players/recover`: order route, **blocked by the cap (`429 recovery_blocked`) before the body is read**, per-IP recovery limit, body checks (413, 415, 400: they consume the per-IP allowance and are not failed attempts), `RecoverPlayer`; success `200 {"player_id"}` only; every failure (`ErrRecoveryFailed`) one `404 recovery_failed`, identical bytes and headers, counted as a failed attempt through the guard.
- **Tasks:**
  - [ ] Implement both handlers with the guard of Chunk 7.
  - [ ] Tests (real store, temporary database, injected random source and clock where needed): create with `""`, `id`, `en`, `fr`, an extra member, a body with a nickname or avatar member (rejected: HR-P7), an empty body, `{}`; nothing is written for `fr`; the response member set; `Cache-Control: no-store`; recover on a "second device" (a new client with the same code) returns the same player ID; a used, a replaced, an unknown and a malformed code give **identical bytes and headers**; two concurrent recoveries with one code succeed exactly once; the recovery response has only `player_id`; a bad body (not JSON, wrong `Content-Type`, too large) is not a failed attempt but consumes per-IP allowance; with the cap blocking, every request gets `429 recovery_blocked`, the body is not read, a **correct code during the block is not consumed** and still works after the block ends; precedence order cases for both routes.
- **Excluded:** the authenticated profile endpoints (Chunk 17).
- **Compile-safe state:** two routes work; the others still answer through stubs.
- **Validation:** SFV plus `go test -race -count=1 ./internal/api/`. Focused: `go test -count=1 -v ./internal/api/ -run 'Create|Recover|Blocked|SecondDevice'`.
- **Repair/escalation triggers:** a failure path that is distinguishable → fix the handler; the store already returns one error value.
- **Risk/rollback:** tests that trip the cap must be isolated (a handler per test with its own limiters and clock). Rollback: revert `players.go`, its test and the route wiring.
- **Stop condition:** SFV and race green; the identical-failure, concurrency, blocked and precedence cases evidenced.

### Chunk 17: `api` — profile endpoints (replace code, read, patch, delete)

- **Goal:** the four authenticated player endpoints.
- **Requirements:** HR-P3, HR-P4, HR-P5, HR-P6, HR-P7, HR-A5 (language, replace, delete), HR-E5; D-05, D-11, D-19, D-20; SP-06; P3-PF-04; V-3, V-4.
- **Dependencies:** Chunk 16.
- **Files to inspect:** ADR 0003 §3.9 (profile object); `go doc ./internal/store` (`SetLanguage`, `DeletePlayer`, `ReplaceRecoveryCode`, `FindPlayer`).
- **Files to change (`PROPOSED`):** `internal/api/players.go`, `internal/api/players_test.go` (extended); `internal/api/server.go` (route wiring).
- **Symbols:** `POST /api/v1/players/me/recovery-code` (`200 {"recovery_code"}`, `no-store`); `GET /api/v1/players/me` (`200` profile object `{"nickname","avatar","language"}`, `no-store`); `PATCH /api/v1/players/me` (body `{"language":…}`, any other member `400`, an invalid value `422 invalid_language`, `200` with the profile object); `DELETE /api/v1/players/me` (`204`, no body). Every `ErrPlayerNotFound` from a later store call (`ReplaceRecoveryCode`, `SetLanguage`, `DeletePlayer`, and a read after authentication) maps to the one 401 through the Chunk 13 helper.
- **Tasks:**
  - [ ] Implement the four handlers with the profile object shared by `GET` and `PATCH`.
  - [ ] Tests: replace the code, then recovery with the **old** code fails and with the new code works; the **profile member-allowlist test** (exactly `nickname`, `avatar`, `language`: no player ID, no `created_at`, no code, no hash; it fails if a member is added); `PATCH` changes only the language, rejects any other member, and its response equals the next `GET`; `DELETE` returns `204` with no body, then **zero rows for that player in every table** by direct SQL on the temporary database (`players`, `progress`), the next call with that bearer is `401`, and another player is untouched; HR-A5 via the Chunk 13 wrapper for language, replace and delete; **P3-PF-04: a second `DELETE` that finds the player gone between authentication and `DeletePlayer` (a wrapper deletes it first) gives `401`**; the SQL read after a rejected `PATCH` with a nickname member shows the keys unchanged (HR-P7).
- **Excluded:** progress and level endpoints; the UI.
- **Compile-safe state:** all six player routes work; level and run routes still answer through stubs.
- **Validation:** SFV plus `go test -race -count=1 ./internal/api/`. Focused: `go test -count=1 -v ./internal/api/ -run 'Profile|Patch|Delete|RecoveryCode|Allowlist|ConcurrentDelete'`.
- **Repair/escalation triggers:** a response member beyond the allowlist → remove it, never extend the allowlist.
- **Risk/rollback:** a leaked ID or `created_at` in the profile object is the main risk; the allowlist test is the guard. Rollback: revert the edits to `players.go`, its test and `server.go`.
- **Stop condition:** SFV and race green; the allowlist, zero-rows, old-code and P3-PF-04 cases evidenced.

### Chunk 18: `api` — unlock rule, pathway list and level read

- **Goal:** the pure unlock function and the two read endpoints, over fixture level trees seeded through `Store.Import`.
- **Requirements:** HR-L1, HR-L2, HR-L7, HR-U1, HR-U2, HR-U3, HR-A5 (`ListProgress`), HR-S6 (reads), HR-L9 (other authenticated endpoints); INV-3; D-02, D-04, D-08; R1-04 (Q4), N-05; V-5.
- **Dependencies:** Chunk 13.
- **Files to inspect:** ADR 0003 §3.10 and §3.11; `go doc ./internal/store` (`PathwayLevels`, `LevelByID`, `ListProgress`, `Progress`, `Import`); `go doc ./internal/rules` (`ToClient`, `EncodeClientLevel`); `internal/levelset/testdata/trees/valid`; the helper-process-free fixture approach of DA-19.
- **Files to change (`PROPOSED`):** new `internal/api/unlock.go`, `internal/api/levels.go`, `internal/api/unlock_test.go`, `internal/api/levels_test.go`, and a small test helper `internal/api/fixture_test.go` that writes a level tree (level JSON plus `order.txt`) into `t.TempDir()` and seeds it through `Store.Import`. Six paths; justified: the unlock function is pure and small, the endpoints are one cohesive read path, and the fixture helper is reused by Chunks 19 to 24.
- **Symbols:** a pure `unlockStates(levels []rules.Level, solved map[string]store.Progress)` (the map is keyed by level ID; any version counts) giving `locked`, `current` or `solved` per level by the HR-U1 rule (position is the index in the `PathwayLevels` result, from 1); `GET /api/v1/pathways/{pathway}/levels` (`explorer` or `builder`, else `404 unknown_pathway`; body `{"pathway","levels":[{"id","version","position","state","star","best_blocks"}]}`; `best_blocks` is the stored count or `null`); `GET /api/v1/levels/{id}` (body exactly `EncodeClientLevel(ToClient(level))`; unknown or retired `404 unknown_level`; a locked level is readable).
- **Tasks:**
  - [ ] Implement the pure function and test it as a table without a database: position 1 unlocked; n unlocked when n−1 solved, when itself solved, or when a later level is solved; a solved level is never locked; the **B solved, C open, X inserted between** case gives X current and C locked (the recorded behaviour of HR-U1); a reorder keeps earlier levels and solved levels unlocked.
  - [ ] Implement the endpoints; solved means a progress row exists for the level ID in **any** version (HR-U2).
  - [ ] Tests over a real store and fixture tree: list order by position; retired IDs absent; a new version replaces the listed version and removes no solve, unlock or star; unknown pathway; the level read bytes equal the computed `EncodeClientLevel(ToClient(level))`; **no `solution` member** in any response (byte-level) and the handler's response type is `ClientLevel` (type-level: the handler takes the value from `ToClient`, reviewed and asserted by a compile-time use); a retired or unknown ID gives `404 unknown_level`; a locked level can be read; a store wrapper deleting the player after authentication gives `401` at `ListProgress` (HR-A5); a failing `PathwayLevels` gives `500`, never a partial list.
- **Excluded:** the run flow (Chunk 19); a cache of position lists (never, K-16); any store change.
- **Compile-safe state:** the two read routes work.
- **Validation:** SFV. Focused: `go test -count=1 -v ./internal/api/ -run 'Unlock|Pathway|LevelRead|Solution'`.
- **Repair/escalation triggers:** the executor needs the position or retirement flag on `rules.Level` → derive it from `PathwayLevels` (HR-L6); a store accessor is Level 2.
- **Risk/rollback:** the re-lock behaviour of an open level is the owner-approved default Q4 (finding P3-PF-03); implement it as written and report it. Rollback: delete the new files and revert the route wiring.
- **Stop condition:** SFV green; the unlock table, list, read, no-solution and 401 cases evidenced.

### Chunk 19: `api` — run flow

- **Goal:** `POST /api/v1/runs` with the full precedence, the judging, the save and the byte-exact body.
- **Requirements:** HR-L3, HR-L4, HR-L5, HR-L6, HR-L7, HR-L9 (runs), HR-D6, HR-A5 (`SaveResult`), HR-U3; INV-1, INV-9; FR-08, FR-10, FR-11, FR-13, NFR-01; V-5.
- **Dependencies:** Chunks 10, 15 and 18.
- **Files to inspect:** ADR 0003 §3.10 and the run precedence in §3.9; `go doc ./internal/rules` (`ParseProgram`, `ValidateProgram`, `ComputeResult`, `EncodeResult`, `ValidationErrors`); `go doc ./internal/store` (`SaveResult`, `LevelByIDVersion`); the golden file read in Chunk 0.
- **Files to change (`PROPOSED`):** new `internal/api/runs.go`, `internal/api/runs_test.go`; `internal/api/server.go` (route wiring).
- **Symbols:** the handler's order (HR-L9): bearer; per-IP run ceiling then per-player limit (`429`); body above 16 KB (`413`); `Content-Type` (`415`); envelope (`400`: members `level_id`, `level_version`, `program` only; an outcome, star or count member is unknown); `ParseProgram` on the raw `program` bytes (`422 invalid_program` with `details` of `{code, path}` and **never `Message`**); read `LevelByID` then `LevelByIDVersion` only when the version differs (`404 unknown_level` for an unknown `(id, version)` or a retired ID); a version that is not the latest `409 level_version_outdated`; a level locked for the caller `403 level_locked` (from `PathwayLevels` and `ListProgress`); `ValidateProgram` (`422 invalid_program`; a plain error from a level that failed the level rules is `500`); `ComputeResult` once; the success body is the **`EncodeResult` bytes unchanged**; only `reached_goal` calls `SaveResult(player, level, version, Result.BlockCount, Result.Star)`; `ErrPlayerNotFound` at the save gives `401` with no result; any other save failure gives `500` with no result.
- **Tasks:**
  - [ ] Implement the flow; the handler obtains a `rules.Program` only from `ParseProgram` and a `rules.Level` only from store reads (no composite literal of either type in non-test code; Chunk 8's search test must stay green).
  - [ ] Tests over a real store and fixture tree: solving level 1 unlocks level 2 and saves the result; a worse later solve never lowers the best; a request with an outcome, star or count member is `400`; the body equals `EncodeResult` of `ComputeResult` computed in the test from the level read back from the store, **and** equals the committed golden file bytes (`reached_goal.golden.json`, after stripping its single trailing `\n`) for the fixture and program that reproduce that case (DA-19b; record `UNVERIFIED` until the file was read); repeated runs give identical bytes (INV-9); the non-`reached_goal` outcomes save nothing; unknown, retired, stale-version and locked cases return 404, 404, 409 and 403 and save nothing; **a program invalid only under `ValidateProgram` (a disallowed block type, or more than `max_blocks`) sent to a locked level gives `403`, whereas a count or depth error that `ParseProgram` finds gives `422` first**; an unauthenticated invalid body gives `401`; a store wrapper deleting the player after authentication gives `401` with no result; a failing save gives `500` with no result; a counting wrapper shows the read sequence of HR-L7; `invalid_program` details contain only `code` and `path`.
- **Excluded:** gated performance (Chunk 24); a level cache (DA-17, only if Chunk 24 measures a shortfall).
- **Compile-safe state:** all nine endpoints and `/healthz` work through the handler (tested with `httptest` and a real store).
- **Validation:** SFV plus `go test -race -count=1 ./internal/api/`. Focused: `go test -count=1 -v ./internal/api/ -run 'Run|Golden|Precedence|Locked|Stale|InvalidProgram'`.
- **Repair/escalation triggers:** a fixture that cannot reproduce a golden case → report and use the computed-encoding comparison only for that case; a need to compute an outcome, star or count in the server → stop (INV-1).
- **Risk/rollback:** this chunk is the largest; it stays one cohesive flow because the precedence cannot be tested piecemeal. Per-request parsing cost is unmeasured (K-5). Rollback: revert `runs.go`, its test and the route wiring.
- **Stop condition:** SFV and race green; the precedence, golden, unlock, 401-at-save and no-save cases evidenced.

### Chunk 20: `stepwiseserver` — configuration, `run` and startup refusal

- **Goal:** the command entry point and the startup order, with every refusal proven before any listener exists.
- **Requirements:** HR-S1 (`run`), HR-S2, HR-S3, HR-S4, HR-D3 (the command's imports); D-03, D-17, D-18; R1-09; V-2.
- **Dependencies:** Chunks 14 and 19.
- **Files to inspect:** `cmd/levelimport/{main,import}.go` (the pattern); ADR 0003 §3.3 and §3.4; task HR-S1 to HR-S4; `go doc ./internal/store` (`Open`, `Migrate`, `CheckDrift`, `DriftError`).
- **Files to change (`PROPOSED`):** new `cmd/stepwiseserver/main.go`, `cmd/stepwiseserver/config.go`, `cmd/stepwiseserver/run.go`, `cmd/stepwiseserver/run_test.go`. Four paths; justified: the `main`, the configuration and the startup order are three small files and the test is one.
- **Symbols:** `main` as `os.Exit(run(os.Args[1:], os.Stdout, os.Stderr))`; `run(args []string, stdout, stderr io.Writer) int`; configuration with flags, then environment variables, then defaults (DA-15); the listen address defaults to `:8080`; the database path and the level directory are **required**; a configuration error prints no secret-like value and exits non-zero **before the database is opened**; the startup order `Open`, `Migrate`, `CheckDrift(os.DirFS(levelDir))`, then hand off to the listener function of Chunk 21 (in this chunk a stub that returns a clear "serving not wired" error, never a success).
- **Tasks:**
  - [ ] Implement configuration and the startup order; the command reads only the three inputs; no `.env`, no credential file, no secret.
  - [ ] In-process tests of `run`: precedence table (flag over environment over default; the environment is set with `t.Setenv`); a missing database path, a missing level directory, an unparsable address each exit non-zero and **create no database file**; a drifted tree, an **empty tree** (the `DriftError` of a tree with no level file), a database whose schema is newer than the program (set `user_version` above the maximum through a direct connection), an unopenable database path each exit non-zero; the first run on an empty database before `Store.Import` refuses, and passes the guard after `Store.Import` (the test imports with the store, not with the command); the exit output carries no value of the configuration beyond fixed text.
  - [ ] Source search (non-test): no call of `Import(` and no read of the level directory other than `CheckDrift` (HR-S4).
- **Excluded:** the listener, shutdown and `http.Server` values (Chunk 21); an auto-import (Level 2).
- **Compile-safe state:** the command builds and refuses correctly; a valid configuration ends in the stub's error, not in a running server.
- **Validation:** SFV. Focused: `go test -count=1 -v ./cmd/stepwiseserver/ -run 'Run|Config|Refuse|Startup'`. Re-run the Chunk 8 direction test and record that the command imports only api, limit, applog and store among module packages.
- **Repair/escalation triggers:** the command needs `internal/rules` or `internal/levelset` → reconsider (HR-D3 forbids); a startup need that requires a store change → stop (Level 2).
- **Risk/rollback:** `Migrate` before `CheckDrift` changes a database the guard would then refuse; this is the contract's order and the store's migration is idempotent. Rollback: delete `cmd/stepwiseserver`.
- **Stop condition:** SFV green; every refusal case and the passing case evidenced.

### Chunk 21: `stepwiseserver` — listener, server values, shutdown and process tests

- **Goal:** the listener-taking function, the `http.Server` values, graceful shutdown, and the process-level proof of refusal before listening.
- **Requirements:** HR-S1 (listener function), HR-S3 (not listening), HR-S5, HR-S7 (live), HR-E6, HR-G1 (`ErrorLog`), P3-PF-05 (d); V-2, V-8 (server values).
- **Dependencies:** Chunk 20; C-NET established by Chunk 0.
- **Files to inspect:** ADR 0003 §3.4 and §3.9 (server values); `cmd/levelimport/import_unix_test.go`, `internal/store/helper_unix_test.go` and `live_test.go` (helper-process pattern).
- **Files to change (`PROPOSED`):** `cmd/stepwiseserver/run.go`, new `cmd/stepwiseserver/serve.go`, new `cmd/stepwiseserver/serve_test.go` and `cmd/stepwiseserver/process_unix_test.go` (unix build constraint by file name).
- **Symbols:** `serve(ctx, listener, store, logger, clock, limit.Config) error` (the function that takes an already-bound `net.Listener`, a context and the injectable clock): builds the `http.Server` with `ReadHeaderTimeout` 5 s, `ReadTimeout` 10 s, `WriteTimeout` 20 s (above the 5 s busy timeout), `IdleTimeout` 60 s, `MaxHeaderBytes` 8 KiB and `ErrorLog` from `applog.ErrorLog`; on context cancellation stops accepting, drains up to 15 s, then calls `Store.Close`; `run` binds the listener and installs `SIGINT` and `SIGTERM` handling through `os/signal`; replace the Chunk 20 stub.
- **Tasks:**
  - [ ] Implement `serve` and the signal handling; the exit code is 0 after a clean drain; a second signal or the deadline ends the drain.
  - [ ] In-process tests with a free port on `127.0.0.1:0`: the constructed server has the five values (read from the struct); `/healthz` is `200` over the listener and `503` after the store is closed; a drain lets an in-flight request finish (a handler held by a channel) and returns 0; the store is closed after the drain.
  - [ ] **Helper-process tests** (the pattern of the existing files): the server process started with a drifted tree, an empty tree, a newer database and a bad configuration exits non-zero and **a connection attempt to the chosen address is refused** (the port is reserved by the parent, closed, then used); a valid start serves `/healthz`, receives `SIGTERM`, drains an in-flight request and exits 0; the helper's standard error and output carry no value of the configuration.
  - [ ] Record the Level 1 values and flag and variable names (DA-15).
- **Excluded:** log-capture of a scripted session (Chunk 23); TLS, static files, Docker.
- **Compile-safe state:** the command serves the full API.
- **Validation:** SFV plus `go test -race -count=1 ./cmd/stepwiseserver/`. Focused: `go test -count=1 -v ./cmd/stepwiseserver/ -run 'Serve|Shutdown|Drain|Refuse|Process|Health'`. Run the process tests several times (record the count) to check for flakiness.
- **Repair/escalation triggers:** timing-dependent flakiness → widen margins, never remove an assertion; persistent flakiness → stop and report (K-7).
- **Risk/rollback:** signals are process-wide; they are only sent to the helper process. Rollback: revert `serve.go`, the test files and the `run.go` edit.
- **Stop condition:** SFV and race green; refusal-without-listening, drain, exit-0 and server-value cases evidenced.

### Chunk 22: Cross-cutting contract suite over a real server

- **Goal:** the behaviours that span endpoints, proven against a real `http.Server` on loopback with a real store and a fixture tree.
- **Requirements:** HR-A3, HR-A2, HR-E2, HR-E4, HR-E6, HR-E7, HR-L8, HR-L9, HR-P6, HR-P7, HR-S4, HR-S6, HR-U2; DoD items 3, 5, 6; V-2, V-3, V-4, V-5, V-8.
- **Dependencies:** Chunks 17, 19 and 21.
- **Files to inspect:** the test helpers from Chunks 16 to 21; task V-3, V-4, V-5, V-8.
- **Files to change (`PROPOSED`):** new `internal/api/contract_test.go` (tests only; if the real-server helper lives in `cmd/stepwiseserver` tests instead, record the placement).
- **Tasks:**
  - [ ] A table over **every route**: with and without a bearer; the three unauthenticated routes are exactly those of HR-A3; every other route gives the one 401 shape.
  - [ ] **Headers on every response** of every endpoint, errors included, and on router-generated 404 and 405: `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, `Content-Type: application/json` on JSON bodies, no `Access-Control-*`, no `Set-Cookie`.
  - [ ] Error bodies carry only the documented members; a `rate_limited` body has exactly `code` and `limit`; the `/healthz` `503` body is exactly `{"status":"unavailable"}`; a `500` body has no detail; no response carries a player ID except the create and recover bodies (HR-E7).
  - [ ] Precedence table: routes and statuses in the order of HR-L9, including an unauthenticated invalid body (401), 413 before 415 before 400, and the 403 versus 422 pair.
  - [ ] **Import while serving (HR-L8, HR-S6):** with the server running, `Store.Import` in a second connection adds a level and a new version of an existing level; the next `GET` list and `POST` run see them without a restart; a solved level and every earlier level stay unlocked after the new version and after a reorder (HR-U2); no request path reads the level directory (HR-S4).
  - [ ] Full loop of §1 through one client: create, read profile, list, read level, run (solved), progress saved, next level unlocked, delete (`204`), next call `401`; zero rows in the database; a second device recovers the profile with the code (DoD items 3, 5, 6).
  - [ ] Real-server server values and drain behaviour already proven in Chunk 21 are not repeated; only the contract behaviour is.
- **Excluded:** log capture (Chunk 23); performance (Chunk 24).
- **Compile-safe state:** test-only chunk.
- **Validation:** SFV plus `go test -race -count=1 ./internal/api/`. Focused: `go test -count=1 -v ./internal/api/ -run 'Contract'`.
- **Repair/escalation triggers:** a defect found here goes to an explicit, bounded repair in the owning chunk's files within the budget; never loosen a contract assertion.
- **Risk/rollback:** test-only; rollback: delete the file.
- **Stop condition:** SFV and race green; every listed case evidenced.

### Chunk 23: Log-capture session and forbidden-value search

- **Goal:** prove no log byte carries a forbidden value, over a scripted session against a real server process.
- **Requirements:** HR-G1, HR-G2, HR-G3, HR-G4, HR-G5, HR-G6, HR-A4, HR-R10, HR-S7 (no health text); INV-2, INV-4; D-21, D-22, SP-04; V-7.
- **Dependencies:** Chunks 12 and 22.
- **Files to inspect:** `internal/store/secrecy_test.go` (the capture pattern: parent re-executes the test binary and reads `cmd.Stdout` and `cmd.Stderr`; the coverage-trailer strip); ADR 0003 §3.5.
- **Files to change (`PROPOSED`):** new `cmd/stepwiseserver/logcapture_unix_test.go` (helper-process, unix build constraint by file name).
- **Tasks:**
  - [ ] The parent starts the server in a helper process on a free port with standard output and error captured; a scripted client session runs: create, recover (success and failure), read profile, list, read level, run, replace code, patch, delete, 401s of every kind, a 404 on a path with an ID-like segment, a 405, an oversized body, a rate-limited call, a cap trip (through a start-up option that injects small numbers, recorded), a forced panic through the test-only route (registered by the helper build), and a health check.
  - [ ] Assert: **every captured line is JSON**; the standard output holds nothing else; **no raw player ID, IP address, bearer, recovery code, request or response body, query string, header value or `err.Error()` text** appears in any captured byte (search for each value the session used); the tag appears on authenticated request lines and equals the **known-answer value** for a known ID (a store `WithRandomSource` fixed ID, or the two vectors through the helper); the route pattern is logged, not the raw path (`unmatched` for the ID-like 404); the 401, recovery-failure and alert lines carry no ID and no tag; the **alert line** has exactly the fields count, threshold, window, cooldown plus standard ones; a forced panic prints no IP and only JSON through the `slog`-backed `ErrorLog`; the tag function rejects a recovery code and any non-ID input (reconfirm at the process level through a negative unit call).
- **Excluded:** any production code change (a defect goes to the owning chunk's files).
- **Compile-safe state:** test-only chunk.
- **Validation:** SFV. Focused: `go test -count=1 -v ./cmd/stepwiseserver/ -run 'LogCapture|Secrecy|Tag'`. Run it several times (record the count).
- **Repair/escalation triggers:** a forbidden value found in a captured byte → bounded repair in the owning chunk; flakiness → widen margins.
- **Risk/rollback:** test-only; the captured-output strip of a coverage trailer follows the existing helper. Rollback: delete the file.
- **Stop condition:** SFV green; the forbidden-value search, both vectors, the unmatched route and the forced panic evidenced.

### Chunk 24: Gated p95 and 30-client load tests

- **Goal:** the measurement tests of NFR-02 and D-10, built and gated.
- **Requirements:** HR-R2, HR-E6 (pool and timeout behaviour under load), P3-PF-05 (d); D-10, NFR-02, NFR-05; R1-07 (Q7), N-08; V-9.
- **Dependencies:** Chunks 5, 21 and 22.
- **Files to inspect:** task V-9; ADR 0003 §3.13; the slowest allowed program: a level and program that reach the step limit (200 steps).
- **Files to change (`PROPOSED`):** new `internal/api/perf_test.go` (or `cmd/stepwiseserver/perf_test.go`; record the placement).
- **Symbols:** two tests gated by `STEPWISE_PERF_TESTS=1` (DA-16), each calling `t.Skip` with that reason otherwise; a standard-library load generator in test code.
- **Tasks:**
  - [ ] **p95 test:** against a real server and database, submit `POST /runs` many times with a program at the step limit on a fixture level; compute p95 from the recorded durations; assert at most 100 ms; log the machine description inputs (CPU count, Go version).
  - [ ] **30-client classroom test:** 30 parallel clients from one address, each **paced at no more than 40 requests per minute** (30 × 40 = 1,200 against the per-IP ceiling of 1,500; the unpaced 30 × 60 = 1,800 would exceed it), each creating a profile and submitting runs; assert **no 429** and no 5xx.
  - [ ] **Recovery scenario:** clients recover inside the per-IP limit and do not trip the cap.
  - [ ] Confirm the default run (`go test -count=1 -v ./...`) reports exactly these tests as skipped, with the reason; record their names for §8.3 and for the Chunk 25 report.
  - [ ] If the p95 exceeds 100 ms, **report the shortfall** and raise a store-side cost question (Level 2); the allowed Level 1 response is the immutable parsed-level cache of DA-17 (never for position lists), with the measurement before and after.
- **Excluded:** CI changes (the variable is never set in CI); a store change.
- **Compile-safe state:** the default test run reports two skips and no failure.
- **Validation:** SFV with the expected skips counted (record the skip names). Focused: `STEPWISE_PERF_TESTS=1 go test -count=1 -v ./internal/api/ -run 'Perf|Classroom'` **may be run here for development**; the single reportable gated run is made in Chunk 25 (C-PERF).
- **Repair/escalation triggers:** timing noise from other load on the machine → repeat and record; a persistent shortfall → report, do not weaken the 100 ms assertion.
- **Risk/rollback:** a gated test that never runs is invisible; Chunk 25 requires the run. Rollback: delete the file.
- **Stop condition:** SFV green with the two skips named; the gated tests exist and were exercised at least once by the executor (reported as a development run, not the final one).

### Chunk 25: Final Verification, Documentation and Cleanup

- **Goal:** verify the whole scope and report. **No new features.**
- **Requirements:** all mandatory items (V-1 to V-11, V-12 where cgo is available), V-9's single gated run, INV-1 to INV-10, task §11.
- **Dependencies and entry conditions:** Chunks 0 to 24 meet their exit conditions.
- **Files to change:** the optional README note (DA-22) only; no other file unless a bounded repair is routed to its owning chunk.
- **Tasks:**
  - [ ] Plain identity checks: HEAD, `git status --short --untracked-files=all --ignored`, and `sha256sum -c` of the PRD, ADRs, tasks, plans `01` and `02`, this plan (as committed), the roadmap plans, `go.mod`, `go.sum`, `ci.yml`, `.gitignore`, `.gitattributes` and the protected store, rules, levelset and `cmd/level*` files (README only if the optional note was added; then read its diff).
  - [ ] V-10 from a clean state with `GOTOOLCHAIN=local GOPROXY=off`: `go build ./...`, `test -z "$(gofmt -l .)"`, `go vet ./...`, `go mod verify`, `go test -count=1 ./...`, `go run ./cmd/levelcheck internal/rules/testdata/levels/valid` (output unchanged from Chunk 0). Run `go test -count=1 -v ./...` once: every expected test ran; the only skips are the two gated tests; the PASS count is at least 989 plus the new tests; record the count against Chunk 0.
  - [ ] **V-9: run the gated tests once** with `STEPWISE_PERF_TESTS=1 go test -count=1 -v` on the packages that hold them; report the p95 and the 30-client result with the **machine description** (CPU model and cores, memory, Go version, other load). A skipped or unrun V-9 makes the report `INCOMPLETE`.
  - [ ] **V-12:** `go test -race -count=1 ./internal/limit/... ./internal/api/... ./cmd/stepwiseserver/...` and `go test -race -count=1 ./...` once; pass, or report "race not run" with the reason.
  - [ ] V-1 rerun: the six existing import tests, the direction test with its negatives, the source-search test, `git diff --stat` from the Chunk 0 base listing only task §4 files, `go.mod` and `go.sum` byte-identical.
  - [ ] V-11: the complete HR → V → test → result table for all 61 rules.
  - [ ] `ci.yml` review (diff empty against the base): permissions, triggers, runner and the two pinned actions unchanged.
  - [ ] Confirm no stub remains that returns a false success, no auto-import, no store logging, no CORS header, no cookie, no forwarded-header read; the Level 1 choices of §6 are all recorded.
  - [ ] Full diff from the Chunk 0 base: every created or changed file is inside task §4. Remove only accidental artifacts the task created (databases, binaries, `*.out`, profiles).
  - [ ] Optionally exercise the server by hand against a locally started instance with a temporary database and a fixture tree, if safely possible (a manual check, reported as such).
  - [ ] Completion report per task §11 item 5: base revision; changed files; exact working-tree state; Go version locally (and on GitHub if a run exists); the p95 and load results with the machine; skipped or unverified checks (the GitHub run, V-12 if not run); every Level 1 choice with its reason, **including the limiter and cap numbers**; deviations and limitations; and every question that needs the owner (a store-side cost question; Q4 to Q8 confirmation; Q5 before Phase 07).
- **Validation:** as above, with actual results only.
- **Repair/escalation:** a defect found here goes to an explicit, bounded repair in the owning chunk's scope, then this gate is repeated. Do not hide feature work in cleanup.
- **Handoff:** none automatic. Return to the owner.
- **Stop condition:** exactly one of `READY_FOR_REVIEW`, `BLOCKED` or `INCOMPLETE` (task §11).

## 10. Final Acceptance and Evidence Obligations

Do not check these during planning.

- [ ] V-1 to V-11, and V-12 where cgo is available, exist and pass locally, with the actual commands and output (task §11 item 1). V-9 was run once with its variable set; a skipped V-9 is `INCOMPLETE`.
- [ ] Every HR rule is implemented and mapped to at least one passing V row in the V-11 table, or the deviation is reported (item 2; §5.1).
- [ ] The task Appendix A dispositions are implemented as written, or each deviation is reported (item 3; §5.4).
- [ ] Every Level 1 choice made is listed with its reason, including the recorded limiter and cap numbers (item 4; §6).
- [ ] The report includes: base revision; changed files; exact working-tree state; the Go version used locally and, if a run exists, the one GitHub Actions used; the p95 result with the machine used; skipped or unverified checks (V-12, the GitHub run); deviations and limitations; and any question that needs the owner (item 5).
- [ ] Only task §4 files were created or changed (item 6). No handoff, evidence, database or tree file is in the repository.
- [ ] The PRD, ADRs, tasks, plans `01` and `02`, the roadmap plans, `go.mod`, `go.sum`, `ci.yml`, `.gitignore`, `.gitattributes` and every store, rules, levelset and `cmd/level*` file are byte-identical to §2 (this plan as committed).
- [ ] The baseline 989 tests still pass (V-10), with the expected skips named.
- [ ] **"Phase 03 done", outside the executor's authority** (task §11): the owner pushes and the workflow passes on GitHub; Q4 to Q8 answered or accepted; an independent review in a separate session accepts the implementation.

## 11. Risks, Open Questions and Escalation

| ID | Risk or unknown | Evidence | Impact | Mitigation / decision needed | Blocking? |
| --- | --- | --- | --- | --- | --- |
| K-1 | Source drift after this plan | §2 hashes | Approval, preflight and mapping may no longer cover changed text | Check before every chunk. A change to the PRD, ADRs 0001 to 0003, tasks 01 to 03, plan `00` or `03`, `internal/rules`, `internal/store`, `internal/levelset`, `cmd/*`, `ci.yml`, `go.mod`, `go.sum`, `.gitignore`, `.gitattributes` or this plan → stop and revalidate. A `README.md`-only change is nonmaterial after reading it | Conditional |
| K-2 | The contract-level preflight did not check this plan; rev 3 of the contract was never independently reviewed as a draft | Handoff 060 (kept outside this repository) §6 and Appendix A (P3-PF-02) | Plan defects or contract defects may surface late | Independent plan review in a fresh session; owner approval and commit; a plan-level preflight recorded as a section of this file (Phase 02 precedent); the owner decides | No (process) |
| K-3 | Q4 to Q8 are defaults approved with the documents, not separately confirmed (P3-PF-03). Two are product-visible: an open unsolved level can re-lock after an insert or reorder (Q4), and recovery can be repeatedly denied (about 60% blocked with two addresses, option A; Q8) | Task 03 §12; ADR 0003 §3.8, §7 | The owner may revise them ("for now") | One explicit owner line confirming Q4 to Q8 as written, or revised values. The plan builds the defaults as written and changes none | No |
| K-4 | Q5: peer-address-only limiting collapses every per-IP limit behind a reverse proxy (N-07) | ADR 0003 §3.7 | Profile creation about 60 per hour for everybody once a proxy fronts the server | Owner answer **before Phase 07**; trusting a forwarded header is Level 2 | No (Phase 07) |
| K-5 | Per-request level parsing cost and SQLite writer contention under 30 clients are unmeasured against NFR-02; the store has no `context`, a pool of four and a 5 s busy timeout against a 20 s write timeout | ADR 0003 §3.13, §5; P3-PF-05 (d) | p95 above 100 ms, or 429-free load test failing | Chunk 24 measures; the allowed Level 1 response is an immutable parsed-level cache (DA-17); a store-side fix is **Level 2** | No |
| K-6 | The loopback listener has not been proven at Go level | §8.2 C-NET | Chunks 21 to 24 | Chunk 0 checks it; otherwise report the smallest environment change | Conditional (chunks 21 to 24) |
| K-7 | Timing-dependent tests (drain, process tests, load test) | V-2, V-9 | Flaky results | Fake clocks wherever possible; short margins elsewhere; repeat runs and record the count; never remove an assertion | No |
| K-8 | The gated V-9 tests skip by default, so "0 SKIP" no longer holds after Chunk 24 and a skip can masquerade as a pass | ADR 0003 §3.13; task V-9 | A false "all green" | The skip names are recorded in Chunk 24; Chunk 25 runs them once; a skipped V-9 is `INCOMPLETE` | No |
| K-9 | Executor compatibility recorded by content only | §1 | A future executor change | Re-read the installed executor at Chunk 0 | No |
| K-10 | A golden case may not be reproducible from a fixture | Task V-5 (`UNVERIFIED`) | Weaker byte-level proof | DA-19b: the `explorer-straight-run` fixture is expected to reproduce `reached_goal`; otherwise the computed-encoding comparison stands and the report says so | No |
| K-11 | The three owner items carried from earlier phases: OQ-02-2 (post-launch reorder and retire policy), OQ-02-3 (the stronger "repeat from level N"), G-05 (the 200-step limit) | Task §5; PRD open questions | None for Phase 03 behaviour | Owner inputs; not decided here | No |
| K-12 | Carried documentation discrepancies, reported and **not** fixed here: **P3-PF-01** stale "uncommitted", "draft" and "not committed" wording inside the approved ADR 0003 (lines 7, 53, §10) and task 03 (lines 6, 8, 12, 45, 305), superseded by the Status lines and `436c516`; **P3-PF-07** typos ("The body is the body is read" in ADR §3.9; "nine routes" in ADR §4 versus ten in §3.9); **P3-DSR-11** PRD D-06 keeps "Decided 2026-12-10" while carrying words from 2026-12-20, and SP-04 has both "the reverse proxy" and "the server itself keeps IP addresses in memory" (owner's call); `README.md` lines 7 and 57; plan `00` lines 10 and 72; plan `03` (roadmap) line 7 "None blocking", "eight" endpoints, lines 32, 60, 62, 135, 141, 150, step 1 and its estimate; plan `04` has no profile-read step; plan `07` line 64 needs the first-run import; "PD-001–006" and PRD line 173; the 057 instruction's wrong file for the allowlist test | Handoffs 058 §5, 059 §5, 060 §5 and Appendix A | None for Phase 03 behaviour | Reported, **not** fixed here (task §5; the documents are protected). A plan that would need an approved document edited would be reported as `PLAN_BLOCKED`; none does | No |
| K-13 | Handoffs, evidence, databases, trees or profiles written into the repository break task §11 item 6 | §8.1 | Scope violation; a database holds player IDs | Location outside the repository; databases and trees only under `t.TempDir()` or scratch; `.gitignore` already covers SQLite files | No |
| K-14 | The README note is optional and the README has stale lines | §2 | None | Add one short note only (DA-22); do not repair stale lines | No |
| K-15 | The estimate is well above the roadmap's | §7 | Planning expectations | The roadmap is unvalidated; the owner may re-baseline | No |
| K-16 | A running server sees an import at once (D-02); the restart of D-17 is an operating step so that the guard runs again | ADR 0002 §5; ADR 0003 §3.4 | Phase 07 operating text | Proven in Chunk 22 (HR-L8); runbook is Phase 07 | No |

**Open Level 2 items:** none blocking this ladder. Owner inputs, none blocking implementation: explicit confirmation of Q4 to Q8 (K-3); Q5 before Phase 07 (K-4); P3-DSR-11 (K-12); OQ-02-2, OQ-02-3 and G-05 (K-11); the stale-text note P3-PF-01 (K-12). A store-side change (`Ping`, `context`, position accessor), a module, a keyed tag, a forwarded-header trust, an auto-import, a CI change and any PRD change are **Level 2** and are not planned.

**Escalate** (stop the chunk and report): any Level 2 matter (§3); a conflict between the PRD and task 03 or ADR 0003; a needed change outside task §4; unavailable access (C-NET at Chunk 21); any weakened invariant; the failed-validation budget exhausted.

## 12. Suggested Execution Prompt

The planner does not run this prompt. Prerequisites:
1. An independent review of this plan in a fresh session: **not run**; the owner approved the plan without it (§1).
2. Owner review and approval of this plan, and its commit: **done** on 2026-12-20 (§1).
3. A **plan-level implementation preflight** in a fresh session independent of the plan author, recorded as a section of this file (recommended, because the contract-level preflight did not check a plan): **done** on 2026-12-20, `PREFLIGHT_PASS` (§13).
4. A separate execution authorization naming the mode, the handoff location and the expected hash of this plan as committed. No capability grant is needed (§8.2).

Conservative Chunk 0-only prompt (mode `single-chunk`). Continuous-loop mode must be requested explicitly, and only where real fresh-session orchestration exists.

```text
Use the chunked-implementation skill (with pre-read-discipline and rtk-command-prefix; take hashes,
inventories, git status and test-discovery evidence with plain, unfiltered commands).

Controlling plan: docs/plans/03-http-api.md (the only ladder for Phase 03), expected SHA-256 <value from the owner>.
Approved sources: docs/tasks/03-http-api.md, docs/adr/0003-http-server-api-conventions-and-operations.md,
docs/adr/0002-persistence-level-store-and-sqlite-driver.md, docs/adr/0001-backend-layout-toolchain-and-ci.md, docs/prd.md.
Mode: single-chunk. Execute Chunk 0 only, then stop.
Resolved policy: plan §8.1 (failed-validation budget 2; no Python; GOTOOLCHAIN=local and GOPROXY=off;
handoffs and evidence outside the repository at <location supplied by the owner>; ask before
creating a handoff). No network. No dependency acquisition (go.mod and go.sum stay byte-identical).
Do not push, commit, or create any file outside task §4. Do not change any store, rules, levelset,
cmd/levelcheck, cmd/levelimport, go.mod, go.sum, workflow or ignore file.
```

## 13. Implementation Preflight Record

Recorded at the owner's request on 2026-12-20. This is a record of the verdict. It is not an execution authorization.

- **Mode and pass:** `specification-readiness-authority`, Implementation preflight at plan level, `INITIAL` pass, round 1. It ran in a fresh session, separate from the sessions that wrote, approved-recorded and committed this plan; no subagent was used; read-only; no network.
- **Base:** `phase-03` at `09db84dddc1b1522212407ba7ee1ae15147cfb91`, tree `101b591bfc6476910bda602f0c8c6e0c5b371a9c`. Clean working tree, no stash, 115 tracked files. The local `origin/phase-03` equals HEAD; the remote and CI were not queried (`UNVERIFIED`). `OBSERVED`.
- **Toolchain:** go1.27.5 linux/amd64; `CGO_ENABLED=1`; `GOTOOLCHAIN=auto`; gcc 15.2.0. The offline module list printed 26 modules. `OBSERVED`.
- **Reviewed content:** this plan at SHA-256 `46901dcc46fc1738663286c7272ceb82b52c5c887dedd5412c8a26d4b6c73332` (1,134 lines) plus the §2 hash block and the owner's global agent instructions. Plain `sha256sum -c` gave 39 of 39 OK, before and after the review. No drift.
- **Later change to this file:** this §13, the §1 Approval bullet's last sentence and §12 item 3 were edited to record the result. They change no rule, chunk, scope, coverage or policy. A later drift check should read that diff and classify it as record-only. The plan's hash after this edit differs from the value above.

### 13.1 Gates (skill §2C)

| Gate | Status | Evidence |
| --- | --- | --- |
| Task approved (distinct from Git state) | PASS | Task 03, ADR 0003, PRD D-20 to D-22, §1 and handoff provenance agree. The owner's words are `REPORTED`; the plan's approval is the owner's alone (no independent plan review) |
| Task committed | PASS | Task 03, ADR 0003 and this plan tracked, `git diff HEAD --` empty |
| Reviewed contract and source freshness | PASS | 39 of 39 hashes OK; HEAD unchanged; historical plan hash explained |
| Base identified | PASS | `09db84d`, clean tree |
| Complete document, including the ending | PASS | Task 03 (through Appendix C), this plan (through §12), ADRs 0001 to 0003, the PRD and task 02 read in full |
| Objectives and outcomes | PASS | Task §1 outcomes 1 to 7 |
| Scope and exclusions | PASS | Task §4, §5; plan §3 |
| Acceptance and verification | PASS | Task V-1 to V-12 mapped in §5.3 and §10 |
| Architecture and security | PASS | ADR 0003 §3.1 to §3.13, INV-1 to INV-10, PRD accepted risks |
| Prior implementation dependencies | PASS | Phases 01 and 02 present by observation (`go doc`, files) |
| No blocking contradiction or missing Level 2 decision | PASS | No new product rule; no Level 2 item |

### 13.2 Plan-against-contract checks

- **Coverage:** recomputed by script: 61 HR rules, INV-1 to INV-10, V-1 to V-12, 21 Appendix A rows and 13 Appendix B rows, all mapped; task §8 rows all map. Chunk bodies checked for the named scenarios (P3-PF-04, P3-PF-05 a to e, both tag vectors, HR-R7 assertion, 200 concurrent failures, HR-L9 403 against 422, profile allowlist, golden strip).
- **Fidelity:** no new product rule. DA-5 arithmetic confirmed (120, 80, 1,800, 60; ceilings 14,400 and 9,936). Chunk 7 bands match the closed forms (60%, 90%, continuous). The `explorer-straight-run` fixture equals the golden test's level document apart from the `id`, so the golden match is expected (still `UNVERIFIED` until Chunk 19).
- **Scope, order, compile-safety:** no finding. The §7 dependency column equals the chunk bodies; stubs never return a false success.
- **Executor compatibility:** compatible. Chunks 0 to 25 consecutive, final verification chunk, budget 2, mode `UNSELECTED`.
- **Capability Readiness:** none blocking. C-DEP not needed; C-NET and C-PERF operational; C-SEC scanner is Level 2, not planned.
- **Estimates:** 26 rows sum to 71 and 113.5 hours.
- **Standard library (go1.27.5):** the mux redirects with `307`, not the `301` of ADR 0003 §3.9 (wording only; DA-10 names no status). A `*` request target is answered outside the plan's chain (P3-PL-02).

### 13.3 Non-blocking findings

Each is closed in the execution instruction. None needs another document change.

| ID | Finding | Closure |
| --- | --- | --- |
| P3-PL-01 | The tag set by the inner authentication wrapper on a derived request context is invisible to the outer access-log middleware (Chunks 12, 13); the first proof is Chunk 23 | The access-log middleware places a mutable holder on the context; authentication fills it; add an access-line tag assertion in Chunk 13 |
| P3-PL-02 | `OPTIONS *` is answered by `net/http` before the chain (no `no-store`, `nosniff` or log line) and other `*` targets get a bare 400 from the mux (HR-E4, HR-E1) | Set `Server.DisableGeneralOptionsHandler` in Chunk 21; answer `*` in the outermost handler with the JSON `400 invalid_request`, the headers and an `unmatched` line; raw-socket test (Level 1) |
| P3-PL-03 | Chunk 23 "a start-up option that injects small numbers" is ambiguous against HR-S2 | The helper-process test code calls the unexported `serve` with an injected `limit.Config`; no production flag or environment variable |
| P3-PL-04 | Chunk 8's guard allows `internal/api` and `cmd/stepwiseserver` to be absent; Chunks 9 and 20 only re-run and record, and the test file is not in their lists | Allow Chunks 9 and 20 to edit `internal/limit/direction_test.go` only to require presence of the package just created, recorded |
| P3-PL-05 | (a) DA-11 "length above zero" lets a chunked body skip the 415 rule. (b) A duplicate member inside `program` is read as 422 (`ParseProgram`'s rule) | (a) Decide "has a body" by reading; add a chunked-body test. (b) Record the reading; test a top-level duplicate (400) and a duplicate inside `program` (422 at the second occurrence's path) |
| P3-PL-06 | The wiring of the cap's alert callback to `applog` is unstated; first proof is Chunk 23 | Wire it where the limiters are built (Chunk 15 or 16); assert exactly one alert line through a buffer logger in Chunk 16 |
| P3-PL-07 | Notes: §5.6 refers D-03 to §5.5, which has no D-03 row (covered by HR-S3, Chunks 20 and 21); `Open` creates the database file and directory before a drift refusal | No plan change; the executor records the side effect; a stat-before-open refusal is optional Level 1 |

### 13.4 Inputs the owner gives in the execution instruction

1. The execution mode: `single-chunk` (recommended) or `continuous-loop`.
2. The handoff and evidence location, outside this repository.
3. The expected SHA-256 of this plan as committed with this §13.
4. The P3-PL-01 to P3-PL-07 closures above, `GOTOOLCHAIN=local GOPROXY=off`, no dependency acquisition.

No dependency or toolchain grant is needed. Open owner inputs, not blocking implementation: explicit confirmation of Q4 to Q8, Q5 before Phase 07, P3-DSR-11, OQ-02-2, OQ-02-3, G-05, and the ADR 0003 §3.9 `301` wording. Level 2 items blocking: none.

**Not verified:** the owner's approval messages themselves, the remote and CI, Go-level loopback listening, and every build, test and format command (none was run).

**Meaning of the verdict:** a separately authorized `chunked-implementation` run may proceed without routine permission-seeking. The verdict does not authorize edits, a push, a merge or a deployment.

**Verdict:** `PREFLIGHT_PASS`
