# Phase 01 — Rules Core — Implementation Plan

## 1. Plan Identity and Objective

- **Plan status (planner self-assessment):** `PLAN_READY`. This is **not** independent plan acceptance, not `PREFLIGHT_PASS`, and not permission to implement.
- **Approval:** approved by the product owner on 2026-12-10, after the owner's own check of this plan. No independent plan review was run. Approval alone authorizes no implementation: a commit comes first; then implementation preflight and a separately authorized implementation.
- **Task boundary:** exactly the approved Task 01 contract, `docs/tasks/01-rules-core.md` (§4 in scope, §5 excluded). Nothing from Phases 02–07.
- **Objective:** a pure Go rules library and a level-checker command, with CI, that own every Phase 01 game rule (task §1).
- **Project mode:** **new project**. `OBSERVED` at planning: `git ls-files` lists 14 files, all documentation plus `.gitignore` and `LICENSE`. There is no `go.mod`, no `.github/`, no Go source and no test.
- **Planning date:** 2026-12-10.
- **Repository base:**
  - branch `main`;
  - HEAD `a6cdd912fca4fbb40f3cab6c3bfe99eda9e825f5` ("docs: approve Phase 01 ADR and task contract, add PRD D-16");
  - tree `a63b84e9840567bbab680ad504a9bbc7ac0292a5`;
  - clean working tree, no stash.

  `OBSERVED`. The only change at planning time is this plan file, which is new and untracked.
- **Source-access limits:**
  - None for the repository sources.
  - The PRD's embedded architecture diagram is not readable as text. It is not needed: the text "System architecture" section governs.
  - The remote was not fetched, so the remote state is `UNVERIFIED`.
- **Execution authorization:** **not granted** by this plan. A separate, explicit instruction is required (§12).
- **Requested execution mode:** `UNSELECTED`. The owner did not choose one, and recording a mode would not authorize it anyway.
- **Executor compatibility:** checked against the installed `chunked-implementation` skill (entry point plus its delivery-execution contract and execution policy) on 2026-12-10. The installed skill carries no version identifier, so compatibility is recorded by content, not by version.
- **Controlling ladder:** **this document is the only controlling chunk ladder for Phase 01.**
  - The roadmap file `docs/implementation-plan/01-rules-core.md` (Steps 1–4) is **proposal input only**. It is not a ladder and must not be executed.
  - No ADS exists.
- **Approval and preflight evidence:**
  - Task 01 and ADR 0001 Status lines read "Approved by the product owner on 2026-12-10, after the independent draft-specification review (round 2: `DRAFT_SPEC_READY`) and the owner's own check". `DOCUMENTED`.
  - Both were committed in `a6cdd91`. `OBSERVED`.
  - **Implementation preflight:** `PREFLIGHT_PASS` on 2026-12-10, at base `3f130e3`, in a separate session (§13).

Smallest meaningful outcome within this scope:

```text
level JSON + program JSON -> parse, validate, interpret -> one outcome + star + block count + trace -> byte-identical canonical JSON
```

## 2. Source Materials and Authority

Hashes were verified at planning with plain `sha256sum -c` from the repository root (14 of 14 OK). `OBSERVED`.

| Source ID | Document or area | Revision / SHA-256 | Role and authority | Access |
| --- | --- | --- | --- | --- |
| S1 | `docs/prd.md` (PRD v0.2, D-01..D-16) | full hash below; at `a6cdd91` | **Product truth.** Governs behaviour | Read in full |
| S2 | `docs/tasks/01-rules-core.md` (rev 3, approved) | full hash below | **Approved delivery boundary** (rules R-*, §4–§11, Appendices A–C) | Read in full (432 lines) |
| S3 | `docs/adr/0001-backend-layout-toolchain-and-ci.md` (rev 2, approved) | full hash below | **Approved implementation constraint** (layout, toolchain, dependencies, CI, tests) | Read in full (206 lines) |
| S4 | `docs/implementation-plan/01-rules-core.md` | full hash below | **Proposal** (roadmap Steps 1–4) | Read in full |
| S5 | `docs/implementation-plan/00-implementation-overview.md` | full hash below | Proposal (roadmap principles) | Read in full |
| S6 | Plans `02`, `03`, `05`, `06`, `07` | full hashes below | Proposals; consumers of Phase 01 output only | Headers and the steps that use Phase 01 output |
| S7 | `.gitignore` | full hash below | Current state (line 15 `*.out`, line 26 `go.work`) | Read in full |
| S8 | `README.md` | full hash below | Current state; an optional "Development" section is allowed (task §4 item 6) | Read in full |
| S9 | The owner's global agent instructions (`AGENTS.md`, kept outside this repository) | SHA-256 `e5a3858f…744a` | Repository-independent working rules | Read in full |
| S10 | The 002 and 004 handoffs (working documents kept outside this repository) | — | Context: F-items, proposed verification, capabilities, discrepancies | Relevant sections read |
| S11 | Installed `chunked-implementation` executor skill | no version field | Executor contract (§8) | Read |

Full SHA-256 values of the repository sources:

```text
4ad0179281897b0052187394a32d4cad684535ba45a5f2fe0e2d300cd24abfa0  docs/prd.md
529d3c15866e3dea5766cfffd4daca2ce01e3e47c8a601fb32821160ec7ed9aa  docs/adr/0001-backend-layout-toolchain-and-ci.md
0003b63938a246b64409aad2b79c959947b2f561647fadfc8c88bc519d3ba2f8  docs/tasks/01-rules-core.md
ba125fe7852edebd5177f3838c1673a9012d0cbe2e0e7f0815179ee2f3095c7b  README.md
bd84dd03bcc0a47fe390ddfb979bfbe8680298f48d229c0115aa398ecc6f156c  .gitignore
c71d239df91726fc519c6eb72d318ec65820627232b2f796219e87dcf35d0ab4  LICENSE
f621fad781c893f26c8318d087caffa6c49114c8d6dee7ee5e4b2bf06b397212  docs/implementation-plan/00-implementation-overview.md
6a7e0b919036df8f4d59d63ef16757770ad413d933376cdb32e1abb1c75cb3f8  docs/implementation-plan/01-rules-core.md
b6275f3f7e5b66319f8d198aee88ef84caa11ab407c43161d0eb68c9ec89278e  docs/implementation-plan/02-persistence-and-level-store.md
61406913a0b13aa21d54a071fd12eb74303e02214e83a4b1028253fde0f6bcd6  docs/implementation-plan/03-http-api.md
bec15416dece9d04442c01f5388aa754b04e3a7092fb7c703f4df03b03badeb4  docs/implementation-plan/04-web-app-shell.md
04603a1c3e1cd1092950b22a4226d455fe0b24379c4b13a171489db5cf4c11c6  docs/implementation-plan/05-play-experience.md
173fcaa886d070b21df3c1140ab2fff8778235fcaeebefbf2c6288fc49c93e28  docs/implementation-plan/06-level-content.md
1c8251015e358f30f13adffa9858b79c8d064697e13e27b655f740259b563bea  docs/implementation-plan/07-packaging-and-launch-readiness.md
```

**Historical hashes inside the approved documents are not drift.** ADR §10 and task §12 list the hashes of their drafting basis, commit `091917f` (for example `prd.md` `ba37a469…`). Since then, the PRD changed only by adding D-16, and the task contract cites D-16 (task INV-6). Use the block above as the current identity.

**Precedence:**
1. The PRD governs product behaviour.
2. ADR 0001 constrains implementation.
3. Task 01 bounds the delivery and fixes the engineering rules (R-*).
4. The roadmap plans are proposals.

The owner's global `AGENTS.md` adds these working rules:
- read the PRD first;
- work only on the approved task;
- no speculative scaffolding;
- escalate on requirement conflicts, needed architecture changes, scope expansion or weakened safety;
- never claim an unrun check;
- implementation and review happen in separate sessions;
- no push, merge, deploy or credential changes without an explicit instruction.

**D-16 consistency check (004 handoff §6):** PRD D-16 ("5×5 or 6×6 for Explorer, 6×6, 7×7 or 8×8 for Builder"; `prd.md` line 199) agrees with task R-L2e and Appendix C ("width = height", Explorer 5–6, Builder 6–8). `OBSERVED`, no inconsistency.

## 3. Scope and Guardrails

**Included** (task §4, cited, not copied):
1. `go.mod`: module `github.com/merizrizal/stepwise`, `go 1.27` (or the lower directive ADR §3.2 allows), no `require`.
2. `internal/rules/...`: task §3.1–§3.8 and the exported functions Phases 02/03 need:
   - parse and validate a level;
   - convert a level to the client form;
   - parse and validate a program against a level;
   - count blocks;
   - run;
   - encode a result;
   - check solvability for one level;
   - check a set for duplicates.
3. `cmd/levelcheck`: task §3.9.
4. Test data:
   - level fixtures in `internal/rules/testdata/levels/valid/` and `.../invalid/`;
   - golden files in `internal/rules/testdata/golden/`, or in `testdata/golden/` of the owning `internal/rules/...` sub-package.
5. `.github/workflows/ci.yml` per ADR §3.4: the Step 1 jobs plus the checker step.
6. Optional (Level 1): a `.gitattributes` line for golden files; a README "Development" section listing the ADR commands, with no other README change.

**Excluded** (task §5):
- SQLite, migrations, the import command, the drift guard (Phase 02).
- Pathway position and the per-position unlock rules (Phase 02/06).
- HTTP, the 16 KB cap, rate limits, logs, `/healthz` (Phase 03).
- Any UI, editor counter, animation, hints or translations (Phases 04–06).
- Real level content and the shipped-levels directory (Phase 06).
- Frontend CI, Docker build, branch protection.
- Changing `MaxSteps`. G-10.
- Any third-party module or tool; any action other than `actions/checkout`/`actions/setup-go`; any CI secret or write permission.
- Editing `docs/prd.md`, plan files, `.gitignore`, `LICENSE`.
- Push, merge, tag, release.

**Protected:** `docs/prd.md`, ADR 0001, Task 01, roadmap plans `00`–`07`, `.gitignore`, `LICENSE`, and every README line other than an optional new "Development" section. Also this plan's coverage and exclusions.

**Invariants** (task §6; acceptance conditions, restated briefly):

| ID | Invariant |
| --- | --- |
| INV-1 | Server is the only judge; the trace carries the block path (R-I7) |
| INV-2 | No network, database, filesystem, clock, randomness or logging imports under `internal/rules/...` |
| INV-3 | Determinism: byte-identical encoded result for the same level version and program |
| INV-4 | The reference solution can never reach the client form (type plus allowlist test) |
| INV-5 | No personal data in fixtures; the schema has no free-text field |
| INV-6 | D-07, D-08, D-14 and D-15 as worded at basis `091917f`; D-16 as worded since rev 3 (unchanged at `a6cdd91`) |
| INV-7 | Standard library only; no `require` |
| INV-8 | CI least privilege: `permissions: contents: read`, full-SHA pinned actions, no secrets |
| INV-9 | A Level 2 matter is reported, never decided by the implementer |

**Authority split** (task §10; applies in every chunk):
- **LEVEL_0, autonomous:** compile, debug, write tests and fixtures, create golden files through `-update` with the diff reviewed, in-scope repairs.
- **LEVEL_1, choose and record the reason in the completion report:**
  - package split, type and function names;
  - error-type design and codes;
  - validation-error order;
  - duplicate-key handling;
  - search order and budget;
  - checker output text and traversal;
  - a lower `go` directive, the runner label;
  - the optional `.gitattributes` and README section.
- **LEVEL_2, stop and ask the owner:**
  - any third-party module, linter or action;
  - any secret, write permission or trigger beyond `push`/`pull_request`;
  - any product-visible rule not settled by the PRD or Task 01;
  - any change to a PRD requirement or decision, ADR 0001, or the task §4–§5 boundary;
  - any weakened invariant.

**Documentation and demo obligations:**
- The ADR §3.2 commands must work from a fresh clone (V-19).
- An optional README "Development" section may list them.
- There is no UI demo in this phase.

## 4. Current State and Baseline Strategy

Every path and symbol below is **`PROPOSED`** (from ADR §3.1 and task §4). It does not exist yet, and Chunk 0 and each chunk must confirm it before relying on it.

| Check or inspection | Working directory | Command or procedure | State at planning | Evidence |
| --- | --- | --- | --- | --- |
| Repository identity | repository root | `git rev-parse HEAD`, `git status --short --untracked-files=all`, `git stash list`, `git ls-files` (plain, unfiltered) | ACTUALLY_RUN | `a6cdd91`, clean, no stash, 14 tracked files |
| Source hashes | repository root | `sha256sum -c` of the §2 block (plain) | ACTUALLY_RUN | 14/14 OK |
| Toolchain | — | `go version` | ACTUALLY_RUN | `go version go1.27.4 linux/amd64` |
| Go environment (V-20 prerequisite) | a scratch directory outside the repository | `go env CGO_ENABLED GOTOOLCHAIN`; C compiler lookup | ACTUALLY_RUN | `CGO_ENABLED=1`, `GOTOOLCHAIN=auto`, `gcc` on `PATH` |
| Baseline build/test | repository root | `go build ./...`, `go test ./...` | NOT_RUN: no module exists. The first runnable baseline is created in Chunk 1 | — |
| CI | — | — | No workflow exists; created in Chunk 2 | — |

**Known pre-existing failures:** none. There is no code.

**Prerequisites for every later chunk:**
- Go ≥ 1.27 on `PATH`.
- Keep `GOTOOLCHAIN=auto` from triggering a toolchain download: never set a `go`/`toolchain` directive newer than the local Go. A download would be network access, which is not granted.

## 5. Requirement-to-Chunk Coverage

All rule IDs below are Task 01's own (task §3, §6, §9). They are not PRD identifiers. "Impl" is the chunk that implements the item, and "Proof" is the chunk whose tests prove it.

### 5.1 Rules (task §3)

| ID | Required behaviour (short; see task) | Impl | Proof and expected evidence |
| --- | --- | --- | --- |
| R-L1 | Strict level parse: no unknown field, no trailing data, no wrong type; every field required except `star_target`; missing field reported at its path, never zero-filled; `star_target` `null` rejected; duplicate keys deterministic and documented | 5 | 5: V-1 parse cases (unknown, trailing, `null` star target, missing `nesting_allowed`/`walls`/`goal`/`start.x`, duplicate-key test) |
| R-L2a | `schema_version` = 1 | 6 | 6: V-1 invalid row |
| R-L2b | `id` pattern, 1–64 chars | 6 | 6: V-1 invalid rows (pattern, length) |
| R-L2c | `version` ≥ 1 | 6 | 6: V-1 |
| R-L2d | `pathway` ∈ explorer/builder | 6 | 6: V-1 |
| R-L2e | Explorer 5–6, Builder 6–8, **width = height** (D-16) | 6 | 6: V-1 rows (out of range per pathway; non-square, e.g. 5×6 and 6×8, rejected; 5×5, 6×6, 7×7, 8×8 accepted per pathway) |
| R-L2f | Walls, start and goal inside the grid | 6 | 6: V-1, V-2 (wall outside the grid) |
| R-L2g | Walls unique; not on start/goal; empty list valid | 6 | 6: V-2 |
| R-L2h | start ≠ goal | 6 | 6: V-1 |
| R-L2i | Direction ∈ N/E/S/W | 6 | 6: V-1 |
| R-L2j | `allowed_blocks` non-empty, unique, known | 6 | 6: V-1 |
| R-L2k | Explorer `nesting_allowed` false | 6 | 6: V-1 |
| R-L2l | `nesting_allowed: true` needs `repeat` | 6 | 6: V-1 |
| R-L2m | `max_blocks` 1..12 / 1..20 | 6 | 6: V-1 |
| R-L2n | `star_target` 1..`max_blocks` when present | 6 | 6: V-1 (and a valid level without `star_target`) |
| R-L2o | `solution` parses as a program; validity and solving are checked by the solvability check | 5 (parse), 11 (check) | 5: V-1 (malformed solution → parse error at a `solution…` path); 11: V-12 (invalid-for-level solution reported by replay) |
| R-P1 | Strict program parse; `blocks` required; `type` required; `count`/`body` only and required on `repeat` | 3 | 3: V-3 parse cases (`{}` → missing at `blocks`; `count`/`body` on a non-repeat; missing `body`) |
| R-P2 | Depth-3 `repeat` rejected while parsing; its body not decoded; no error from inside it | 3 | 3: V-3 depth-3 case (error at e.g. `blocks[0].body[0].body[0]`; no error path inside that body, which holds a depth-4 `repeat` and an unknown `type`) |
| R-P3 | `count` 2..9 | 3 | 3: V-3 (`count` 1 and 10) |
| R-P4 | Against a level: allowed blocks, nesting, block count ≤ `max_blocks` | 7 | 7: V-3 against-level cases; V-4 (20 valid / 21 rejected on Builder) |
| R-P5 | D-07 count, one function | 4 | 4: V-4 (the five examples) |
| R-P6 | All program errors with paths in a deterministic order; invalid program → errors, never an outcome | 3, 7, 8 | 3/7: multi-error ordering tests; 8: run of an unvalidated program returns an error value |
| R-P7 | Empty program and empty `repeat` body valid | 3, 7, 8 | 3/7: V-3 (valid); 8: empty program → `ended_short`, `steps: []` |
| R-G1 | Origin top-left; x east, y south | 8 | 8: V-5/V-7 position assertions |
| R-G2 | Move vectors | 8 | 8: V-7 (all four edges) |
| R-G3 | Turn cycles | 8 | 8: V-5 turn cases |
| R-I1 | Step = executed primitive; `repeat` not a step | 8 | 8: V-5 nested case (no entry for `repeat`) |
| R-I2 | `MaxSteps = 200`; the 201st is not executed and has no entry | 8 | 8: V-8 (200 → `ended_short`/200 entries; 201 → `step_limit`/200 entries; goal on step 200 → `reached_goal`) |
| R-I3 | `move` check order: outside → wall → move/goal | 8 | 8: V-5, V-6, V-7 |
| R-I4 | Turns change direction only | 8 | 8: V-5 |
| R-I5 | Blocks run out → `ended_short` (D-14) | 8 | 8: V-6 |
| R-I6 | Exactly one outcome; unvalidated program → error value | 8 | 8: V-5; caller-error test |
| R-I7 | Entry: `step`, `block` path, `event`, `position`, `direction` | 8 | 8: V-5 (block paths, e.g. `[2, 0]`); 10: V-11 golden |
| R-I8 | No clock, randomness, map iteration or floats in output | 8 (and 1 via the import check) | 1/8: V-16; 10: V-11 |
| R-S1 | Star = reached and target present and count ≤ target | 9 | 9: V-9 |
| R-S2 | Count the whole program as written | 9 | 9: V-9 (goal with blocks left over) |
| R-S3 | No target → never a star | 9 | 9: V-9 |
| R-E1 | Result: `outcome`, `star`, `block_count`, `steps` | 9 | 9: V-10 |
| R-E2 | Canonical compact encoding, fixed member order, `steps: []` | 9 | 9: V-10 exact bytes, including the task §3.6 example |
| R-E3 | Golden files = encoding + one `\n`, `*.golden.json`, byte comparison, `-update` never in CI | 10 | 10: V-11 |
| R-V1 | Replay failure reasons | 11 | 11: V-12 (pass, fail, fail, fail with reasons) |
| R-V2 | Advisory search: only with a star target and after R-V1 passes; finds a strictly shorter valid winning program; warning with canonical program JSON and count; never fails | 12 | 12: V-15; 14: V-13 (`valid/` beatable fixture → WARN, exit 0) |
| R-V3 | Deterministic, fixed-order, fixed-budget search; one named constant; no clock | 12 | 12: V-15 (same warning twice); 1: V-16 |
| R-V4 | Duplicate (`id`, `version`) in a set fails both | 11 | 11: unit test; 14: V-13 duplicate case |
| R-C1 | Distinct client type with exactly the allowlisted members; no field that can hold a program | 13 | 13: V-14 |
| R-C2 | Deterministic: walls sorted by y then x; blocks in fixed order | 13 | 13: V-14 ordering assertion |
| R-C3 | Allowlist test (member set equality; no `solution`) | 13 | 13: V-14 over every `valid/` fixture |
| R-K1 | Files or directories; non-recursive `*.json`; sorted order | 14 | 14: V-13 |
| R-K2 | Per file: parse+validate → replay → search; then the set check | 14 | 14: V-13 |
| R-K3 | `FAIL`/`WARN` lines, groups, summary; deterministic | 14 | 14: V-13 output assertions |
| R-K4 | Exit 0 / 1 / 2 (no args, unreadable path, no level file) | 14 | 14: V-13 (each code) |
| R-K5 | Only the command does I/O; logic callable from tests | 14 | 14: V-13 seam; 1: V-16 (rules side) |

### 5.2 Invariants (task §6)

| ID | Impl / preserve | Proof |
| --- | --- | --- |
| INV-1 | 8 (block path in the trace) | 8: V-5; 10: V-11; 16: review |
| INV-2 | 1 (check created), preserved in every chunk | 1: V-16 test; 2/15: CI runs it; rerun in every chunk's `go test ./...` |
| INV-3 | 4, 8, 9, 10, 12 | 9: V-10; 10: V-11; 12: V-15 |
| INV-4 | 13 | 13: V-14 |
| INV-5 | 5 (schema has no free text; strict parse), 11 (fixtures) | 11 and 16: V-18 recorded review |
| INV-6 | 6 (D-15, D-16), 7 (D-07), 8 (D-14, D-15), 9 (D-07 star), 11–13 (D-08) | V-1, V-2, V-4, V-6, V-7, V-9, V-12–V-15 (rows in §5.4) |
| INV-7 | 1 (`go.mod` with no `require`) | 1: V-16 (`go list -m all` prints only the main module); 16: rerun |
| INV-8 | 2, 15 | 2/15: V-17 |
| INV-9 | Every chunk (escalation rules, §8) | 16: completion report lists Level 1 choices; no Level 2 decision taken |

### 5.3 Verification items (task §9). Mandatory: V-1..V-19. Optional: V-20

| V | Mandatory? | Built in | Final rerun | Evidence expected |
| --- | --- | --- | --- | --- |
| V-1 | yes | 5 (parse), 6 (rules) | 16 | Named sub-tests pass; expected code at expected path; multi-error order stable |
| V-2 | yes | 6 | 16 | Four rejections with paths; no walls accepted |
| V-3 | yes | 3 (parse), 7 (against level) | 16 | As in the task V-3 row |
| V-4 | yes | 4 (examples), 7 (20/21) | 16 | Exact counts; 20 valid, 21 rejected |
| V-5 | yes | 8 | 16 | One case per outcome plus nested repeat; full trace assertions |
| V-6 | yes | 8 (unit), 10 (golden) | 16 | `reached_goal` trace ends at the landing entry; `ended_short` beside the goal |
| V-7 | yes | 8 | 16 | `hit_wall`; `left_grid` at all four edges; position unchanged |
| V-8 | yes | 8 | 16 | 200 / 201 / goal-on-200, tied to `MaxSteps` |
| V-9 | yes | 9 | 16 | As task §7 star rows |
| V-10 | yes | 9 | 16 | Exact bytes |
| V-11 | yes | 10 | 16 | Committed `*.golden.json` per outcome, plus nested repeat and D-14; byte-identical |
| V-12 | yes | 11 | 16 | pass, fail, fail, fail with reasons |
| V-13 | yes | 14 | 16 | Exit 0 on `valid/` with the warning; 1 on failures; 2 on usage errors |
| V-14 | yes | 13 | 16 | Member set equals the allowlist for every `valid/` fixture |
| V-15 | yes | 12 | 16 | Same warning twice; no search without a star target |
| V-16 | yes | 1 | every chunk; 16 | No forbidden direct import; no `net*`/`database/*`; only module packages non-standard; `go list -m all` = main module only |
| V-17 | yes | 2 (Step 1 jobs), 15 (checker step) | 16 | Recorded YAML review against the task V-17 checklist |
| V-18 | yes | 11 | 16 | Recorded manual review: no names, places or free text |
| V-19 | yes | per chunk (subset) | 16 | All five ADR §3.2 commands exit 0, output recorded |
| V-20 | **optional** | — | 16 | `go test -race ./internal/rules/...` pass, or reported as not run |

### 5.4 Decision-specific rows (explicit)

| Decision | Rule IDs | Impl | Proof |
| --- | --- | --- | --- |
| **D-16** square grids "for now" | R-L2e | 6 | 6: V-1 (non-square rejected for both pathways; each allowed square size accepted) |
| **D-14** goal on landing; `ended_short` = never landed | R-I3, R-I5, R-S2 | 8, 9 | 8: V-6 unit; 9: V-9 left-over blocks; 10: V-11 golden |
| **D-15** walls are cells; not on start/goal; `hit_wall` | R-L2f, R-L2g, R-I3 | 6, 8 | 6: V-2; 8: V-7 |
| D-07 counting, depth 2 | R-P2, R-P5, R-S2 | 3, 4, 9 | V-3, V-4, V-9 |
| D-08 replay, warn-only search, solution never sent | R-V1–R-V3, R-C1–R-C3 | 11–13 | V-12–V-15 |
| D-13 GitHub Actions from the first delivery | — | 2, 15 | V-17 (the green run is an owner step) |
| G-05 (open) | R-I2: one constant `MaxSteps = 200` | 8 | V-8 tied to the constant |

**Unmapped items:** none. 52 rule IDs, 9 invariants, 20 verification items (V-1..V-19 mandatory, V-20 optional) and the 002 F-items (via task Appendix A) are all covered.

## 6. Decisions and Assumptions

| Item | Category | Source / authorization | Choice | Consequence / validation |
| --- | --- | --- | --- | --- |
| DA-1 Package layout | Level 1 (task §10) | ADR §3.1 | **Proposed:** one package `internal/rules` with files by concern. The executor may split it into sub-packages and records why | Every sub-package stays under the INV-2 check (`./internal/rules/...`). Confirm in Chunk 0 |
| DA-2 Names of types and functions | Level 1 | task §10 | Names in this plan (`ParseLevel`, `ParseProgram`, `ValidateProgram`, `CountBlocks`, `Run`, `EncodeResult`, `ToClient`, `CheckSolvable`, `CheckDuplicates`, `MaxSteps`) are **`PROPOSED`** placeholders, except `MaxSteps`, which task R-I2 names | Recorded in the completion report |
| DA-3 Error type and codes; validation-error order | Level 1 | task §10, R-L2, R-P6 | One error type with a code and a field path; a fixed check order per field; walls and blocks in index order. Never iterate a map to produce errors | V-1, V-3 multi-error ordering tests |
| DA-4 Strict-parse technique | Level 1 (stdlib only) | R-L1, R-P1, R-P2, INV-7 | Must distinguish **absent vs `null` vs wrong type** (pointer fields alone cannot: `null` and absent both decode to nil). Use, for example, `json.RawMessage` presence checks or `json.Decoder` token reading; `DisallowUnknownFields` or explicit key checks; reject trailing data | V-1, V-3. If unknown keys come from a map, sort them before reporting |
| DA-5 Duplicate JSON keys | Level 1 | R-L1 | The executor chooses (for example, reject, or `encoding/json` last-wins) and documents it in a test | Test named for the behaviour |
| DA-6 Depth bound while parsing | Level 1 mechanism, approved rule | R-P2 | Decode `body` lazily (raw) and decode it only while depth ≤ 2. A depth-3 `repeat` reports the depth error and its raw body is never decoded | V-3 depth-3 case. See K-6 for JSON syntax errors |
| DA-7 Unvalidated program passed to `Run` | Level 1 mechanism, approved rule | R-I6, R-P6 | For example, a validated-program type that only `ValidateProgram` can construct, or re-validation inside `Run`. Either way the result is an error value, never an outcome | Chunk 8 caller-error test |
| DA-8 Search order and budget | Level 1 | R-V3 | One named constant; fixed enumeration order; the executor records both | V-15 |
| DA-9 Checker output text, traversal | Level 1 | R-K1, R-K3 | Non-recursive, sorted; text recorded | V-13 |
| DA-10 Duplicate-pair fixture location | Level 1 | V-13, task §4 item 4 | Either under the §4 fixture paths, or generated into a temporary directory by the test. It must never be inside `valid/` (which must pass) | V-13 |
| DA-11 Import-check form | Level 1, must run in CI | ADR §3.3 | A Go test (for example, one running `go list` through `os/exec`, allowed in `_test.go` files) **or** a CI shell step. The matching logic must also be tested against a synthetic forbidden import, so the check cannot pass vacuously | V-16. If it is a test, `go test ./...` needs `go` on `PATH` (true locally and in CI) |
| DA-12 `go` directive | Level 1 | ADR §3.2 | `go 1.27`. Lowered **only** if Chunk 2 evidence shows the runners lack it, with the evidence recorded | Chunk 2 |
| DA-13 Runner label | Level 1 | ADR §3.4 | `ubuntu-24.04`; another pinned Ubuntu label if unavailable, recorded | Chunk 2 |
| DA-14 `MaxSteps = 200` | Approved constraint (G-05 open) | R-I2 | One constant; **do not change** | V-8 |
| DA-15 D-16 "for now" | Approved product decision | PRD D-16 | Square only. Relaxing it is Level 2 | V-1 |
| DA-16 Wall-clock cap in `cmd/levelcheck` | Optional Level 1 | R-V3 note | Default: **not added**. If added, hitting it must never fail the check | — |
| DA-17 Concurrency safety | Inferred requirement | task §6 last paragraph | No package-level mutable state in `internal/rules` | V-20 (optional); code review in Chunk 16 |

**Assumptions:**
- `encoding/json` in go1.27 rejects non-integer numbers when decoding into Go integer types. `INFERRED`; tests must prove it.
- `go list -deps` of `encoding/json`/`fmt` pulls in `os`/`time` transitively. This was observed during the 003 review (`DOCUMENTED` in ADR §3.3).

**This plan introduces no new product rule.**

## 7. Effort and Dependency Summary

Basis: one experienced engineer; 1 engineer-day ≈ 6 focused hours. Waits for capability grants and owner actions are excluded.

| Chunk | Goal | Depends on | Estimate (hours) | State |
| --- | --- | --- | --- | --- |
| 0 | Discovery and baseline | — | 1–2 | Not started |
| 1 | Module, rules package, import check | 0 | 2–3 | Not started |
| 2 | CI workflow, Step 1 jobs | 1 (+ capability C-EXT) | 1–2 | Not started |
| 3 | Error type, program model, strict program parse | 1 | 4–6 | Not started |
| 4 | D-07 counting, canonical program encoding | 3 | 1.5–2.5 | Not started |
| 5 | Level model, strict level parse | 3 | 3–5 | Not started |
| 6 | Level validation (R-L2) | 5 | 4–6 | Not started |
| 7 | Program validation against a level | 4, 6 | 2–4 | Not started |
| 8 | Interpreter and trace | 7 | 4–6 | Not started |
| 9 | Star, result, canonical encoding | 8 | 2–3 | Not started |
| 10 | Golden files | 9 | 2–3 | Not started |
| 11 | Replay, set check, level fixtures | 9 | 3–5 | Not started |
| 12 | Advisory search | 11 | 3–5 | Not started |
| 13 | Client-facing form | 11 | 1.5–2.5 | Not started |
| 14 | `cmd/levelcheck` | 12, 13 | 3–5 | Not started |
| 15 | CI checker step (+ optional README section) | 2, 14 | 1–1.5 | Not started |
| 16 | Final verification, documentation, cleanup | 0–15 | 2–3 | Not started |

**Total:** 40–64.5 focused hours ≈ **6.7–10.75 engineer-days**. The sum covers each of the 17 chunks exactly once.
- Lower bound: 1+2+1+4+1.5+3+4+2+4+2+2+3+3+1.5+3+1+2 = 40.
- Upper bound: 2+3+2+6+2.5+5+6+4+6+3+3+5+5+2.5+5+1.5+3 = 64.5.

This is above the roadmap's unvalidated 4–7 days (004 handoff §5 item 6). The approved contract adds work the roadmap did not size:
- missing-field detection;
- the depth-bounded parser;
- committed golden files;
- the allowlist test;
- the import check in CI;
- the deterministic search;
- 20 verification items.

The estimate is engineering effort. It is neither calendar time nor agent runtime.

## 8. Execution Contract

### 8.1 Resolved execution policy

| Field | Resolved value | Provenance |
| --- | --- | --- |
| Executor | `chunked-implementation` (installed), delivery-contract mode | S11 |
| Execution mode | `UNSELECTED`. The owner must choose `single-chunk` or `continuous-loop` in the execution instruction | Owner (not given) |
| Validation failed-attempt budget | **2** failed validation attempts per current-chunk issue, then stop `BLOCKED`. Finite; never reset by starting a new session | Executor default; no override given |
| Verification commands | ADR §3.2, from the repository root (§8.3) | S3 |
| Python environment | **Not needed.** No chunk runs Python. If one ever must, the executor's venv rule applies | Executor default |
| Handoff, single-chunk | `confirm_before_creating`. Always stop after the selected chunk | Executor default |
| Handoff, continuous-loop | Required after every non-final chunk; fresh session per chunk | Executor invariant |
| **Handoff and evidence location** | **Outside this repository**, at a location the owner names in the execution instruction (as for handoffs 001–004). **Not** the executor default `docs/handoffs/`: task §11 item 5 allows only the §4 files to be created. Handoff text must not be copied into tracked files | Task §11 item 5 overrides the executor default (no core-safety conflict: only the location changes) |
| Environment access | Local repository and local Go only. No network, except the scoped grant C-EXT (§8.2) when the owner gives it. No push, merge, tag, deploy or credentials | `AGENTS.md`; executor default |
| Shell convention | The owner's sessions route commands through an output-filtering prefix (`rtk`). Hashes, file inventories, `git status` and test-discovery evidence must be taken with **plain, unfiltered** commands, because filtered output hid files and produced wrong hashes in earlier sessions (004 handoff §1.3) | Handoffs 001–004 |

**Core safety:** fixed by the executor; no setting can change it.
- Source fidelity, compile safety, the required tests and evidence, and diff review.
- Mode boundaries and the stop/escalation rules.
- No changes to authoritative documents.
- No future-phase scaffolding.
- Phase and chunk labels never appear in code symbols or config.

### 8.2 Capability Readiness

| ID | Capability | Chunk(s) | Status | Evidence | Authorization source / smallest grant needed |
| --- | --- | --- | --- | --- | --- |
| C-SRC | Source access | all | ESTABLISHED | All §2 sources read at planning | Repository access |
| C-BUILD | Build/runtime: Go toolchain | 1–16 | ESTABLISHED | `go version go1.27.4 linux/amd64` (`OBSERVED`) | Local environment. Keep the directive ≤ the local Go so `GOTOOLCHAIN=auto` never downloads |
| C-DEP | Dependency acquisition | — | ESTABLISHED (none needed) | Standard library only (INV-7) | None required. **Any module is Level 2**, not a capability question |
| C-VER | Local verification (`go test`, `go vet`, `gofmt`, `go list`) | 1–16 | ESTABLISHED | Toolchain present; no services needed | Local environment |
| C-FS | Filesystem writes | 1–15 | CONDITIONAL | — | Only the task §4 paths: `go.mod`, `internal/rules/...` (code, tests, `testdata/levels/{valid,invalid}`, `testdata/golden`), `cmd/levelcheck/...`, `.github/workflows/ci.yml`, optional `.gitattributes`, optional README "Development" section. Go's build cache outside the repository is normal. Authorized by task §4 **plus** a separate execution instruction |
| C-EXT | External services: resolve full commit SHAs and release tags of `actions/checkout` and `actions/setup-go` | **2** (entry condition) | **UNAVAILABLE** (not granted) | No network at planning | Smallest grant: **"read-only lookup of the release tags and commit SHAs of `actions/checkout` and `actions/setup-go` on github.com"**, for example `git ls-remote --tags https://github.com/actions/checkout` and the same for `actions/setup-go`, using the peeled `^{}` commit for annotated tags. No other network use. **Never** use tag or branch pinning as a workaround |
| C-SEC | Security verification: SHA provenance | 2 | UNAVAILABLE (same grant) | — | Covered by the C-EXT grant: confirm each SHA is the commit that the chosen release tag points to in the official `actions/` repository, and record tag, SHA and the lookup command |
| C-RUN | Go 1.27.x on GitHub-hosted runners; the `ubuntu-24.04` label | 2 | UNKNOWN | ADR §3.2 and §3.4 `UNVERIFIED` | Resolvable by the C-EXT lookup extended to the `actions/go-versions` release manifest (**a separate read-only grant**), or only by a real CI run (owner push). Fallback (ADR §3.2): lower the `go` directive (Level 1), with the evidence recorded. If unknown at Chunk 2, keep `go 1.27` and record it as `UNVERIFIED`, to be confirmed by the owner's first CI run |
| C-GH | A green GitHub Actions run (plan 01 line 71) | after 16 | Owner step | — | Needs an owner-authorized push. **Not executor work**; reported as not run |
| C-RACE | `go test -race` (V-20, optional) | 16 | CONDITIONAL | `CGO_ENABLED=1` and `gcc` on `PATH` (`OBSERVED`); not run | Local environment. If it fails for environmental reasons, report V-20 as not run (optional item) |
| C-SESS | Session capability | all | UNKNOWN (mode `UNSELECTED`) | — | `single-chunk`: one fresh session per chunk, started by the owner. `continuous-loop`: needs real fresh-session orchestration; if absent, prepare manual next-session prompts and **do not** claim isolation. Independent review after Chunk 16 runs in a separate session |

**Effect on order:** only Chunk 2 (and Chunk 15, through Chunk 2) depends on C-EXT. If the grant is pending, Chunk 2 stops `BLOCKED` before any network operation, with files unchanged and the budget untouched.
- The owner may then authorize running Chunks 3–14 first. No later chunk except 15 depends on Chunk 2.
- The coordinator records this reordering in the handoff. Chunk 15 and the final Chunk 16 still require Chunk 2.

### 8.3 Per-chunk rules (embedded executor contract)

- Execute only after an explicit execution instruction naming this plan and the mode.
- **Before every chunk:**
  - re-read this plan, the task, the ADR and the latest handoff;
  - check HEAD and the working tree with plain commands;
  - check the §2 hashes of the PRD, ADR and task.

  Material drift in any of the three means stop and revalidate (§11 K-1).
- **Single-chunk mode:** stop after the selected chunk. Ask before creating an unrequested handoff.
- **Continuous-loop mode:** one fresh session per chunk. The worker does its post-work and writes a handoff; the main agent checks the exit condition before dispatching the next chunk. Never fake fresh sessions.
- **Standard focused validation (SFV),** from the repository root, plain commands:
  1. `gofmt -l .` prints nothing (fix with `gofmt -w <changed .go files>`).
  2. `go vet ./...` exits 0.
  3. `go build ./...` exits 0.
  4. `go test -count=1 ./...` exits 0.
  5. The chunk's focused `go test -count=1 -v -run '<pattern>' ./internal/rules/...` (pattern Level 1). **Inspect the `-v` output:** the expected test names ran, none were skipped, and no expected package reports `[no test files]`.
- **Standard post-work (SPW):**
  - `git status --short --untracked-files=all`;
  - `git diff` plus a full read of every new untracked file;
  - confirm that every changed file is in the chunk's file list and inside task §4;
  - confirm that every new call site has an existing symbol;
  - no temporary stub may return a success that would be wrong;
  - rerun SFV after any repair;
  - give the risk assessment: functional, integration, validation gap, rollback note;
  - record the actual commands and results (pass, fail, skip, not run).
- **Standard repair and escalation (SRE):**
  - Make the smallest in-scope repair, within the budget of 2 failed validation attempts.
  - Never weaken a test, edit a golden file by hand, or implement a later chunk to turn the report green.
  - **Stop and escalate on:**
    - any Level 2 matter (§3);
    - a conflict between the PRD and Task 01 or the ADR;
    - a need to touch a file outside task §4;
    - unavailable access;
    - any weakened invariant.
- **Ladder changes:** if the actual repository requires a different chunk boundary, record the change and its reason in the handoff and propose it to the owner. Editing this plan needs owner authorization, because it is not a task §4 file. A ladder change must preserve requirements, scope, coverage and completed evidence.
- **Rollback boundary:** each chunk's changes are self-contained new or edited files. Undo by discarding that chunk's working-tree changes only, never unrelated work and never with `reset --hard`/`clean` on work the chunk did not create.
- **Statuses:**
  - non-final chunks: `CONTINUABLE`, `BLOCKED`, `INCOMPLETE`;
  - Chunk 16: `READY_FOR_REVIEW`, `BLOCKED`, `INCOMPLETE`.

## 9. Implementation Ladder: Phase 01 Rules Core

Every path and symbol below is `PROPOSED` until the executor confirms it. Every chunk applies SFV, SPW and SRE (§8.3), and the mode-dependent handoff rule (§8.1). Each chunk below names only its own additions.

### Chunk 0: Discovery and Baseline

- **Goal:** confirm the sources, the repository state, this ladder and the toolchain before any code.
- **Requirements:** all (mapping only; nothing implemented).
- **Dependencies and entry conditions:** an explicit execution instruction; the execution mode chosen; the handoff location named (outside the repository).
- **Files to inspect:**
  - `docs/prd.md`, `docs/tasks/01-rules-core.md`, `docs/adr/0001-…`, this plan;
  - `.gitignore` (lines 15, 26), `README.md`.
- **Files to change:** none.
- **Tasks:**
  - [ ] Plain `git rev-parse HEAD`, `git status --short --untracked-files=all`, `git stash list`, `git ls-files`. Record them, and record any pre-existing changes, which are not to be touched.
  - [ ] Plain `sha256sum -c` of the §2 block. Classify any difference per §11 K-1.
  - [ ] `go version`; `go env CGO_ENABLED GOTOOLCHAIN`.
  - [ ] Confirm that `go.mod`, `internal/`, `cmd/` and `.github/` do not exist yet (or record what exists).
  - [ ] Confirm DA-1 (package layout) and the proposed names. Record any Level 1 adjustment in the handoff, not in tracked files.
  - [ ] Record the status of capability C-EXT (has the owner granted it?).
  - [ ] Record that no runnable baseline exists (new project).
- **Validation and evidence:** the command outputs above.
- **Compile-safe state:** no source changes.
- **Post-work:** `git status` unchanged from the start of the chunk.
- **Stop condition:** state, sources and ladder are confirmed, or a concrete blocker is reported. Do not start Chunk 1.

### Chunk 1: Module, Rules Package and Import Check

- **Goal:** create the first runnable baseline and the INV-2/INV-7 guard, so that no later chunk can add a forbidden import unnoticed.
- **Requirements:** INV-2, INV-7, V-16, R-I8 (guard), R-K5 (rules side), R-V3 (no clock).
- **Dependencies:** Chunk 0.
- **Files to inspect:** ADR §3.1–§3.3.
- **Files to change (`PROPOSED`):**
  - `go.mod`;
  - `internal/rules/doc.go` (package comment only);
  - `internal/rules/imports_test.go` (or a CI-step script inside `ci.yml` in Chunk 2: DA-11).
- **Symbols:** none exported. A test helper that evaluates `go list` output against the ADR §3.3 lists.
- **Tasks:**
  - [ ] `go.mod`: `module github.com/merizrizal/stepwise`, `go 1.27`, no `require`, no `toolchain`. Write it by hand or with `go mod init` (local, no network).
  - [ ] `doc.go` with a package comment describing the I/O ban.
  - [ ] Direct-import check: no non-test file under `./internal/rules/...` imports any ADR §3.3 forbidden package (`os`, `os/*`, `io/fs`, `io/ioutil`, `path/filepath`, `syscall`, `net`, `net/*`, `database/*`, `time`, `math/rand`, `math/rand/v2`, `crypto/rand`, `log`, `log/*`, `unsafe`, `runtime/cgo`, `plugin`).
  - [ ] Transitive check: there is no `net`, `net/*` or `database/*` in `go list -deps ./internal/rules/...`, and the only non-standard packages are this module's.
  - [ ] `go list -m all` prints only `github.com/merizrizal/stepwise`.
  - [ ] Test the matching logic against a synthetic forbidden import, so the check can fail (DA-11).
- **Excluded:** any rules logic; `cmd/`; CI.
- **Compile-safe state:** an empty package plus a passing test; `go build ./...` builds nothing harmful.
- **Validation:** SFV. Focused: the import-check test runs (visible in `-v`) and passes; the synthetic negative case fails as expected inside its own sub-test.
- **Risk/rollback:** `go list` from a test depends on `go` being on `PATH`. Rollback: delete the three files.
- **Stop condition:** SFV green; V-16 is evidenced; the diff contains only the three files.

### Chunk 2: CI Workflow — Step 1 Jobs

- **Goal:** add `.github/workflows/ci.yml` with the ADR §3.4 Step 1 jobs.
- **Requirements:** INV-8, D-13, V-17 (partial: everything except the checker step), V-16 runs in CI.
- **Dependencies and entry conditions:**
  - Chunk 1.
  - **Capability C-EXT/C-SEC granted:** "read-only lookup of the release tags and commit SHAs of `actions/checkout` and `actions/setup-go` on github.com".
  - Without the grant, stop `BLOCKED` before any network use (§8.2).
- **Files to inspect:** ADR §3.2, §3.4; task V-17.
- **Files to change (`PROPOSED`):** `.github/workflows/ci.yml`; `go.mod` **only** if the directive must be lowered (DA-12).
- **Tasks:**
  - [ ] Resolve the current release tag and the peeled full commit SHA of each action under the grant. Record the tag, the SHA and the exact command.
  - [ ] Write the workflow:
    - triggers `push` (all branches) and `pull_request` only;
    - top-level `permissions: contents: read`, with no job raising it;
    - runner `ubuntu-24.04`;
    - `timeout-minutes: 10`;
    - `actions/checkout@<sha> # <tag>`;
    - `actions/setup-go@<sha> # <tag>` with `go-version-file: go.mod` and `cache: false`;
    - steps: `go build ./...` → `test -z "$(gofmt -l .)"` → `go vet ./...` → `go test ./...` → the import check (if it is not inside `go test`).
  - [ ] Decide DA-12/DA-13 from the evidence available. If C-RUN stays UNKNOWN, keep `go 1.27` and record `UNVERIFIED` (§8.2).
  - [ ] Recorded V-17 review: triggers, permissions, the two actions only, full SHAs, the Step 1 steps. Mark the checker step as pending (Chunk 15).
- **Excluded:** the checker step; caching; secrets; any other action, trigger or job.
- **Compile-safe state:** Go code is unchanged; SFV still green.
- **Validation:** SFV. Run every workflow command locally, from the repository root, exactly as written in the YAML. Manual YAML review. No YAML tool is required (none is approved).
- **Risk/rollback:** the YAML cannot be executed locally. The first real run is an owner step (C-GH). Rollback: delete the file (and revert a lowered directive).
- **Stop condition:** workflow written with verified full SHAs; review recorded; SFV green.

### Chunk 3: Validation-Error Type, Program Model and Strict Program Parse

- **Goal:** strict program JSON parsing with the depth bound applied while parsing, and the shared path-carrying error type.
- **Requirements:** R-P1, R-P2, R-P3, R-P6 (parse-side paths and order), R-P7 (parse side), V-3 (parse cases).
- **Dependencies:** Chunk 1.
- **Files to inspect:** task §3.2, §7; DA-3, DA-4, DA-6.
- **Files to change (`PROPOSED`):**
  - `internal/rules/errors.go` (error type: code + path);
  - `internal/rules/program.go` (block types, `ParseProgram`);
  - `internal/rules/program_test.go`.

  Three files are justified: the error type is tiny and every later chunk needs it, and splitting it into its own chunk would leave it untested.
- **Tasks:**
  - [ ] Error type with a stable code and a field path (format like `blocks[1].body[0].type`); a list type with a deterministic order.
  - [ ] Program and block types: `move`, `turn_left`, `turn_right`, `repeat` (count, body).
  - [ ] `ParseProgram(data []byte)`:
    - reject malformed JSON, trailing data and unknown fields;
    - `blocks` required (`{}` → missing at `blocks`); `type` required;
    - `count`/`body` only on `repeat` and required there; `count` 2–9 (R-P3); `body` may be empty;
    - a depth-3 `repeat` → depth error at its path, and its body is **not decoded** (DA-6).
  - [ ] Table tests for the parse rows of V-3, including the depth-3 case. The depth-3 body holds a depth-4 `repeat` and an unknown `type`; assert that **no** error path lies inside that body.
  - [ ] A multi-error program test proving a stable error order.
- **Excluded:** validation against a level (Chunk 7); counting (Chunk 4); any level code.
- **Compile-safe state:** new exported parse function with tests; nothing calls it yet.
- **Validation:** SFV, with the focused pattern for the program-parse tests.
- **Risk/rollback:** the depth bound must not rely on full struct recursion. K-6 (a syntax error inside a depth-3 body). Rollback: delete the three files.
- **Stop condition:** all V-3 parse rows pass; SFV green.

### Chunk 4: D-07 Counting and Canonical Program Encoding

- **Goal:** the one block-count function, and a deterministic program encoder (needed for R-V2 warnings).
- **Requirements:** R-P5, D-07, V-4 (the five examples), INV-3 (program encoding).
- **Dependencies:** Chunk 3.
- **Files to change (`PROPOSED`):** `internal/rules/count.go` (`CountBlocks`, plus the canonical program encoding), `internal/rules/count_test.go`.
- **Tasks:**
  - [ ] `CountBlocks`: a primitive is 1; a `repeat` is 1 + the sum of its body; a program is the sum over its top level.
  - [ ] Tests:
    - `move, move, turn_right, move` = 4;
    - `repeat 3 { move, turn_left }` = 3;
    - `repeat 2 { repeat 3 { move } }` = 3;
    - `repeat 8 { repeat 5 { turn_left ×5 } }` = 7;
    - empty = 0;
    - `repeat 4 { }` = 1.
  - [ ] Canonical program JSON: compact, members in the order `type`, then `count`, `body` for a repeat; empty arrays never `null`. A round-trip test against `ParseProgram`.
- **Excluded:** the max-blocks check (Chunk 7).
- **Validation:** SFV, focused on the count tests.
- **Stop condition:** exact counts; round-trip test green.

### Chunk 5: Level Model and Strict Level Parse

- **Goal:** parse level JSON strictly, with missing-field detection, without zero-filling.
- **Requirements:** R-L1, R-L2o (solution parses as a program), INV-5 (schema has no free text), V-1 (parse cases).
- **Dependencies:** Chunk 3.
- **Files to inspect:** task §3.1 (schema example, R-L1); DA-4, DA-5.
- **Files to change (`PROPOSED`):** `internal/rules/level.go` (level types, `ParseLevel`), `internal/rules/level_parse_test.go`.
- **Tasks:**
  - [ ] Level types matching task §3.1 schema version 1. **No free-text field.**
  - [ ] Parsing:
    - reject malformed JSON, trailing data, unknown fields at any depth, and wrong types;
    - every field required except `star_target`, at every depth (for example `start.x`, `grid.width`);
    - each missing field reported at its path;
    - `star_target` is absent (none) or an integer; `null` rejected.
  - [ ] `solution` parsed with `ParseProgram`; its errors are reported under the `solution` path prefix.
  - [ ] Duplicate-key behaviour chosen and covered by a named test (DA-5).
  - [ ] Tests:
    - unknown field (top-level and nested), trailing data, `null` star target;
    - missing `nesting_allowed`, `walls`, `goal`, `start.x`, each rejected and never read as `false`, `[]` or (0, 0);
    - a valid level with and without `star_target`.
- **Excluded:** R-L2 semantic rules (Chunk 6).
- **Compile-safe state:** parse only. Document that a parsed level is **not yet validated**: `ParseLevel` must not be exposed as "parse and validate" until Chunk 6 wires validation in. If the executor exposes one combined entry point, Chunk 6 completes it before anyone can call it as validated.
- **Validation:** SFV, focused on the level-parse tests.
- **Stop condition:** V-1 parse rows green.

### Chunk 6: Level Validation (R-L2)

- **Goal:** every R-L2 rule, all errors returned with paths in a deterministic order.
- **Requirements:** R-L2a–R-L2n, R-L2o (parse part already done), D-15, **D-16**, V-1 (rule rows, multi-error), V-2.
- **Dependencies:** Chunk 5.
- **Files to change (`PROPOSED`):** `internal/rules/level_validate.go`, `internal/rules/level_validate_test.go`.
- **Tasks:**
  - [ ] Implement R-L2a–R-L2n in a fixed check order. Walls are checked in index order (`walls[2]`). Use a map only for lookups.
  - [ ] Expose one parse-and-validate entry point (`PROPOSED`: `ParseLevel` returns a validated level or all errors).
  - [ ] One invalid case per R-L2 row (V-1), plus:
    - non-square grids for both pathways (D-16);
    - each pathway's allowed square sizes accepted;
    - V-2 (wall on start, wall on goal, duplicate wall, wall outside the grid → rejected; no walls → accepted);
    - a level with several errors → all reported, stable order.
- **Excluded:** solution validity against the level and replay (Chunk 11); per-position unlock rules (task §5).
- **Validation:** SFV, focused on the validation tests.
- **Risk/rollback:** error ordering is part of the observable contract. Keep it data-driven, never map-iterated.
- **Stop condition:** V-1 and V-2 green.

### Chunk 7: Program Validation Against a Level

- **Goal:** the R-P4 checks, producing the validated program that the interpreter accepts.
- **Requirements:** R-P4, R-P6, R-P7, D-07, V-3 (against-level rows), V-4 (20/21).
- **Dependencies:** Chunks 4 and 6.
- **Files to change (`PROPOSED`):** `internal/rules/program_validate.go` (`ValidateProgram`), `internal/rules/program_validate_test.go`.
- **Tasks:**
  - [ ] Every block type must be in `allowed_blocks`; no `repeat` inside a `repeat` when `nesting_allowed` is false; `CountBlocks` ≤ `max_blocks`. All errors with paths, in a stable order.
  - [ ] Produce the validated-program value or mechanism (DA-7).
  - [ ] Tests:
    - disallowed block; nesting on a no-nesting level; over `max_blocks` by one;
    - a flat 20-block program valid and a 21-block program rejected on a Builder level;
    - an empty program and an empty `repeat` body valid.
- **Excluded:** running programs.
- **Validation:** SFV, focused on the validation tests.
- **Stop condition:** V-3 and V-4 green.

### Chunk 8: Interpreter and Trace

- **Goal:** run a validated program on a level and produce exactly one outcome and a trace.
- **Requirements:** R-G1–R-G3, R-I1–R-I8, R-P6/R-P7 (run side), D-14, D-15, INV-1, G-05, V-5, V-6 (unit), V-7, V-8.
- **Dependencies:** Chunk 7.
- **Files to change (`PROPOSED`):** `internal/rules/run.go` (`Run`, trace entry types, `MaxSteps = 200`, direction tables), `internal/rules/run_test.go`.
- **Tasks:**
  - [ ] Directions and move vectors (R-G1–R-G3), with integer coordinates only.
  - [ ] Run loop:
    - `repeat` runs its body `count` times and produces no entry (R-I1);
    - check the step limit **before** each primitive: 200 steps done means `step_limit` without executing (R-I2);
    - `move` check order: outside → wall → move, then goal (R-I3);
    - turns (R-I4); `ended_short` (R-I5).
  - [ ] Trace entry: `step` (1-based), `block` path (zero-based indices), `event`, `position` after the step, `direction` after the step (R-I7).
  - [ ] Return an error value, never an outcome, for an unvalidated program (R-I6, DA-7).
  - [ ] Tests:
    - one case per outcome, plus nested repeat reaching the goal, with full trace assertions including `[i, j]` block paths (V-5);
    - goal mid-program with blocks left; passing beside the goal (V-6);
    - a wall and all four edges (V-7);
    - V-8, tied to `MaxSteps`, on a valid Builder level with nesting: `repeat 8 { repeat 5 { turn_left ×5 } }` = 200 steps → `ended_short`, 200 entries; plus one `turn_left` → `step_limit`, 200 entries; goal landed on step 200 → `reached_goal`. Planning arithmetic, `INFERRED`: a 199-turn-then-move program fits in about 11 blocks, depth 2, so the case is constructible.
  - [ ] An empty program → `ended_short` with no entries.
- **Excluded:** star, the result encoding (Chunk 9); golden files (Chunk 10).
- **Compile-safe state:** `Run` is complete; no stub.
- **Validation:** SFV, focused on the run tests.
- **Risk/rollback:** off-by-one at the step limit (V-8 guards it).
- **Stop condition:** V-5, V-6 (unit), V-7 and V-8 green.

### Chunk 9: Star Rule, Run Result and Canonical Encoding

- **Goal:** compute the star and block count, and encode the result byte-exactly.
- **Requirements:** R-S1–R-S3, R-E1, R-E2, D-07, D-14, INV-3, V-9, V-10.
- **Dependencies:** Chunk 8.
- **Files to change (`PROPOSED`):** `internal/rules/result.go` (result type, star computation, `EncodeResult`), `internal/rules/result_test.go`.
- **Tasks:**
  - [ ] Result: `outcome`, `star`, `block_count` (the whole program as written), `steps`.
  - [ ] Star: `reached_goal` **and** a target exists **and** count ≤ target.
  - [ ] Encoding:
    - compact; members in the fixed order (`outcome`, `star`, `block_count`, `steps`; within a step: `step`, `block`, `event`, `position{x,y}`, `direction`);
    - `steps: []`, never `null`;
    - integers only; no maps in the encoded types.
  - [ ] Tests:
    - V-9: count equal to, below and above the target; no target; goal not reached; goal reached with blocks left over;
    - V-10: an empty trace encodes as `"steps":[]`; the task §3.6 one-step example matches **byte for byte**; no whitespace.
- **Validation:** SFV, focused on the result tests.
- **Stop condition:** V-9 and V-10 green.

### Chunk 10: Golden Files (Determinism)

- **Goal:** commit golden files that freeze the encoding (NFR-01).
- **Requirements:** R-E3, NFR-01, INV-3, V-11, V-6 (golden).
- **Dependencies:** Chunk 9. **Golden files are created only now**, after the canonical encoding exists.
- **Files to change (`PROPOSED`):**
  - `internal/rules/golden_test.go`;
  - `internal/rules/testdata/golden/<case>.golden.json`, at least one per outcome plus nested repeat and D-14;
  - optional `.gitattributes` (`*.golden.json -text`, Level 1).
- **Tasks:**
  - [ ] Golden test:
    - for each case, parse a level and a program, validate, run, encode, append exactly one `\n`, and compare byte for byte with the committed file;
    - a **missing golden file fails** the test; it is never auto-created.
  - [ ] An `-update` test flag rewrites the golden files. Use it only via `go test ./internal/rules -run Golden -update`, never in CI, and review the generated diff in full.
  - [ ] Confirm that no golden file is named `*.out` (`.gitignore` line 15).
- **Excluded:** hand-edited golden content.
- **Validation:** SFV (without `-update`). Rerun twice with `-count=1` to show a stable result.
- **Risk/rollback:** a generated golden file can freeze a wrong result. Review each against the Chunk 8/9 unit expectations.
- **Stop condition:** V-11 green from committed files; CI-equivalent run has no `-update`.

### Chunk 11: Replay, Set Check and Level Fixtures

- **Goal:** the solvability replay and the duplicate check as pure functions; the level fixtures for the checker.
- **Requirements:** R-V1, R-V4, R-L2o (check side), D-08, INV-5, V-12, V-18 (recorded).
- **Dependencies:** Chunk 9.
- **Files to change (`PROPOSED`):**
  - `internal/rules/solvable.go` (`CheckSolvable`: replay only for now; `CheckDuplicates`);
  - `internal/rules/solvable_test.go`;
  - fixtures under `internal/rules/testdata/levels/valid/` and `.../invalid/`.

  Fixtures are data files. The chunk is larger in file count but cohesive: the replay tests need them.
- **Tasks:**
  - [ ] Replay. It fails, with its own reason each, when:
    - the solution is invalid for the level (the R-P4 errors are listed);
    - the count is over `max_blocks`;
    - the outcome is not `reached_goal` (the actual outcome is reported);
    - the count is over the star target.
  - [ ] A duplicate (`id`, `version`) within a set fails **both** levels.
  - [ ] `valid/`:
    - one Explorer and one Builder level with correct solutions;
    - a level without a star target;
    - the "**star target can be beaten**" fixture: it passes replay, and its warning comes in Chunk 12 (ADR §3.5).
  - [ ] `invalid/`: a level whose solution fails (for example ends `hit_wall`); a solution over the star target; at least one schema or validation failure.
  - [ ] Duplicate-pair fixture placement per DA-10.
  - [ ] Unit tests: pass, fail, fail, fail, with reasons (V-12); a duplicate-check test.
  - [ ] **V-18:** review every fixture and record it: no names, places or free text.
- **Excluded:** the advisory search (Chunk 12); file reading in non-test code.
- **Validation:** SFV, focused on the solvability tests. Test files may read `testdata/` with `os`.
- **Stop condition:** V-12 green; V-18 review recorded.

### Chunk 12: Advisory Search (Deterministic Budget)

- **Goal:** a warn-only search for strictly shorter winning programs, deterministic and without a clock.
- **Requirements:** R-V2, R-V3, D-08, NFR-07 ("time-limited", as task R-V3 interprets it), INV-2, INV-3, V-15.
- **Dependencies:** Chunk 11.
- **Files to change (`PROPOSED`):** `internal/rules/search.go` (search, budget constant), `internal/rules/search_test.go`. `CheckSolvable` is extended to run the search only after replay passes **and** a star target exists.
- **Tasks:**
  - [ ] Enumerate candidate programs that are valid for the level (R-P3, R-P4) in a **fixed order**, stopping after a named constant number of candidate runs (DA-8). Use no clock, randomness or map iteration.
  - [ ] Warn when a found program has a count **strictly below** `star_target` and reaches the goal. The warning includes the canonical program JSON (Chunk 4) and its count. It **never** fails the level.
  - [ ] Tests (V-15):
    - run twice on the beatable fixture → the identical warning;
    - a level without a star target → no search (assert that it was not invoked);
    - a passing level whose target cannot be beaten within the budget → no warning.
  - [ ] Keep the search runtime in `go test` reasonable. Record the budget value and the measured test time as evidence, not as a rule.
- **Excluded:** a wall-clock cap (DA-16, not added by default).
- **Validation:** SFV, focused on the search tests; V-16 still green (no `time` import).
- **Stop condition:** V-15 green.

### Chunk 13: Client-Facing Level Form

- **Goal:** a solution-free client type, with its allowlist test in the same chunk.
- **Requirements:** R-C1–R-C3, FR-04, D-08, INV-4, V-14.
- **Dependencies:** Chunk 11 (the `valid/` fixtures exist).
- **Files to change (`PROPOSED`):** `internal/rules/client.go` (client type, `ToClient`), `internal/rules/client_test.go`.
- **Tasks:**
  - [ ] A distinct type with exactly these members: `schema_version`, `id`, `version`, `pathway`, `grid`, `walls`, `start`, `goal`, `allowed_blocks`, `nesting_allowed`, `max_blocks`, and `star_target` (omitted when absent). **No field can hold a program.**
  - [ ] Deterministic encoding: walls sorted by `y`, then `x`; `allowed_blocks` in the order `move`, `turn_left`, `turn_right`, `repeat`.
  - [ ] **Allowlist test** over **every** `valid/` fixture: the encoded top-level member set **equals** the allowlist exactly, and there is no `solution` member. Also an ordering assertion.
- **Validation:** SFV, focused on the client tests.
- **Stop condition:** V-14 green.

### Chunk 14: Level Checker Command

- **Goal:** `cmd/levelcheck`, the only file reader, with its logic callable from tests.
- **Requirements:** R-K1–R-K5, R-V4 (set level), D-03, V-13.
- **Dependencies:** Chunks 12 and 13.
- **Files to change (`PROPOSED`):**
  - `cmd/levelcheck/main.go` (thin `main`);
  - `cmd/levelcheck/check.go` (a function taking arguments and stdout/stderr writers and returning an exit code);
  - `cmd/levelcheck/check_test.go`.

  Three files are justified by the ADR §3.5 testable-seam requirement.
- **Tasks:**
  - [ ] Arguments are files or directories. For a directory, take the `*.json` files directly inside it (non-recursive); process in sorted path order.
  - [ ] Per file: parse and validate → replay → search. Then the set check.
  - [ ] Output: `FAIL <path>: <reason>` lines (all errors), then `WARN <path>: <message>` lines, in separate groups, then one summary line. Deterministic.
  - [ ] Exit `0` when there is no failure (warnings allowed); `1` when any level fails; `2` for no arguments, an unreadable path, or no level file found.
  - [ ] Tests (V-13):
    - `valid/` → exit 0, with the beatable-fixture WARN;
    - each `invalid/` file → exit 1 with its reason;
    - a duplicate pair → both FAIL;
    - an empty directory (temporary) → 2;
    - no arguments → 2;
    - an unreadable path → 2.
  - [ ] Local run: `go run ./cmd/levelcheck internal/rules/testdata/levels/valid` → exit 0. Record the output.
- **Excluded:** the CI step (Chunk 15); a wall-clock cap.
- **Validation:** SFV, focused on the checker tests, plus the local `go run`.
- **Stop condition:** V-13 green; the `go run` evidence is recorded.

### Chunk 15: CI Checker Step and Optional README Section

- **Goal:** complete the Phase 01 workflow (ADR §3.4 Step 4 row).
- **Requirements:** D-13, INV-8, V-17 (complete), V-19 (documentation, optional).
- **Dependencies:** Chunks 2 and 14.
- **Files to change (`PROPOSED`):** `.github/workflows/ci.yml`; optionally `README.md` (a new "Development" section only, listing the ADR §3.2 commands; no other README line changes).
- **Tasks:**
  - [ ] Add the step `go run ./cmd/levelcheck internal/rules/testdata/levels/valid`, over `valid/` only, in the existing job (or a separate `levels` job with the same permissions, actions and SHAs).
  - [ ] Complete the V-17 review: triggers; `contents: read`; the two pinned actions only; build, format check, vet, test, import check, checker on `valid/`.
  - [ ] Optional README section, Level 1. If added, `git diff README.md` shows only added lines in one new section.
- **Excluded:** any other job, action, trigger, cache or secret.
- **Validation:** SFV; the local run of every workflow command; the recorded YAML review.
- **Stop condition:** V-17 fully evidenced.

### Chunk 16: Final Verification, Documentation and Cleanup

- **Goal:** verify the whole scope and report. **No new features.**
- **Requirements:** all mandatory items (V-1..V-19), V-20 (optional), INV-1..9, task §11.
- **Dependencies and entry conditions:** Chunks 0–15 meet their exit conditions (including Chunk 2's capability, or a documented owner-approved blocker).
- **Tasks:**
  - [ ] Plain identity checks: HEAD, `git status --short --untracked-files=all`, and `sha256sum -c` of the PRD, ADR, task, roadmap plans, `.gitignore` and `LICENSE` (they must be unchanged).
  - [ ] V-19 from a clean state: `go build ./...`, `test -z "$(gofmt -l .)"`, `go vet ./...`, `go test -count=1 ./...`, `go run ./cmd/levelcheck internal/rules/testdata/levels/valid`. All exit 0, with the output recorded. Run `go test -count=1 -v ./...` once and confirm that every expected test ran and none was skipped.
  - [ ] V-16 rerun, including `go list -m all`.
  - [ ] V-20 (optional): `go test -race ./internal/rules/...`. Pass, or report not run with the reason.
  - [ ] V-18 final fixture review.
  - [ ] Confirm that there are no stubs, no placeholder comment that hides required behaviour, and no package-level mutable state in `internal/rules` (DA-17).
  - [ ] Full diff from base `a6cdd91`: every created or changed file is inside task §4 (§11 item 5). Remove only accidental artifacts the task created (for example built binaries or `*.out`).
  - [ ] Confirm the exclusions hold (no Phase 02+ code; no third-party module; no other action).
  - [ ] Completion report per task §11:
    - base revision and changed files;
    - the exact working-tree state;
    - every Level 1 choice with its reason (§6);
    - **the pinned action SHAs, their tags and how they were resolved**;
    - **the Go version used and the `go` directive**;
    - skipped or unverified checks: **V-20** if not run, **the GitHub run (owner step)**, C-RUN if still unknown;
    - deviations and limitations.
- **Validation:** as above, with actual results only.
- **Repair/escalation:** a defect found here goes to an explicit, bounded repair in the owning chunk's scope, then this gate is repeated. Do not hide feature work in cleanup.
- **Handoff:** none automatic. Return to the owner.
- **Stop condition:** exactly one of `READY_FOR_REVIEW`, `BLOCKED` or `INCOMPLETE` (task §11).

## 10. Final Acceptance and Evidence Obligations

Do not check these during planning.

- [ ] V-1 to V-19 exist and pass locally, with the actual commands and output (task §11 item 1).
- [ ] The F-item dispositions of task Appendix A are implemented as written, or each deviation is reported (item 2).
- [ ] Every Level 1 choice made is listed with its reason (item 3).
- [ ] The report includes: base revision; changed files; the exact working-tree state; **pinned action SHAs and how they were resolved**; the **Go version and `go` directive**; skipped or unverified checks (**V-20**, **the GitHub run**); deviations and limitations (item 4).
- [ ] Only task §4 files were created or changed (item 5). No handoff or evidence file is in the repository.
- [ ] The PRD, ADR, task, roadmap plans, `.gitignore` and `LICENSE` are byte-identical to §2.
- [ ] **Outside the executor's authority** (task §11, plan 01 §01.6): the owner pushes; the workflow passes on GitHub; an independent review in a separate session accepts the implementation.

## 11. Risks, Open Questions and Escalation

| ID | Risk or unknown | Evidence | Impact | Mitigation / decision needed | Blocking? |
| --- | --- | --- | --- | --- | --- |
| K-1 | Source drift after this plan | §2 hashes | The approval and this mapping may no longer cover changed text | Check before every chunk. A change to the PRD, ADR, Task 01 or roadmap plan 01 → stop and revalidate. A `README.md`-only change is nonmaterial after reading it | Conditional |
| K-2 | Action SHAs need network (C-EXT) | §8.2 | Chunk 2, and through it Chunks 15–16 | Owner grants the scoped read-only lookup; or authorizes running Chunks 3–14 first | Chunk 2 only |
| K-3 | Go 1.27 or `ubuntu-24.04` not available on GitHub | ADR §3.2, §3.4 `UNVERIFIED` | The first CI run fails | ADR fallback: lower the directive (Level 1), with evidence; the owner's first push confirms | No |
| K-4 | The green GitHub run needs an owner push | ADR §3.4 | Phase "done" waits for the owner | Reported as not run; owner step | No (owner step) |
| K-5 | Handoffs or evidence written into the repository would break task §11 item 5 | §8.1 | A scope violation | Location outside the repository, named in the execution instruction | No |
| K-6 | A JSON **syntax** error inside a depth-3 `repeat` body | R-P1, R-P2; DA-6 (`INFERRED`) | It surfaces as a document-level parse error, not as an error "from inside that body" | Consistent with R-P1 (malformed JSON is rejected). The executor records this interpretation; no new rule | No |
| K-7 | Golden files frozen with a wrong result | Chunk 10 | Wrong behaviour locked in | Generate only after Chunks 8–9 pass; review each file; never `-update` in CI | No |
| K-8 | The search budget is too slow or too weak | R-V3 | Long tests, or missed warnings (warnings are advisory only) | Record the budget and the measured time; Level 1 tuning | No |
| K-9 | Estimate above the roadmap | §7 | Planning expectations | The roadmap is unvalidated; the owner may re-baseline | No |
| K-10 | Carried discrepancies (004 handoff §5): plan 00 line 10 stale toolchain; `prd.md` line 11 "PD-001–006" undefined; `prd.md` line 173 superseded by D-08; plan 02 line 62 `order` vs PRD `position`; Explorer picture hint vs one translation file (Phase 05/06); unvalidated roadmap estimates; per-position unlock rules have no automated check yet in plans 02/06 | 004 handoff §5 | None for Phase 01 | Reported, **not** fixed here (task §5) | No |
| K-11 | Executor compatibility recorded by content only | §1 | A future executor change | Re-read the installed executor at Chunk 0 | No |

**Open Level 2 items:** none blocking. G-05 is open but non-blocking (`MaxSteps = 200`). D-16 is in force "for now", and relaxing it would be a new owner decision. G-10 belongs to Phase 02.

**Escalate** (stop the chunk and report):
- any Level 2 matter (§3);
- a conflict between the PRD and Task 01 or the ADR;
- a needed change outside task §4;
- unavailable access (C-EXT) at Chunk 2;
- any weakened invariant;
- the failed-validation budget exhausted.

## 12. Suggested Execution Prompt

The planner does not run this prompt. Prerequisites:
1. Owner approval: **given** on 2026-12-10 (§1). No independent plan review was run.
2. The owner commits this plan.
3. An implementation preflight with `specification-readiness-authority` in Implementation preflight mode, on the committed Task 01, ADR 0001 and this plan: **done**, `PREFLIGHT_PASS` on 2026-12-10 (§13).
4. A separate execution authorization.

Conservative Chunk 0-only prompt (mode `single-chunk`). Continuous-loop mode must be requested explicitly, and only where real fresh-session orchestration exists.

```text
Use the chunked-implementation skill (with pre-read-discipline and rtk-command-prefix; take hashes,
inventories and test-discovery evidence with plain, unfiltered commands).

Controlling plan: docs/plans/01-rules-core.md (the only ladder for Phase 01).
Approved sources: docs/tasks/01-rules-core.md, docs/adr/0001-backend-layout-toolchain-and-ci.md,
docs/prd.md.
Mode: single-chunk. Execute Chunk 0 only, then stop.
Resolved policy: plan §8.1 (failed-validation budget 2; no Python; handoffs and evidence outside the
repository at <location supplied by the owner>; ask before creating a handoff).
Capability C-EXT (action SHA lookup): <granted with the exact plan §8.2 wording | not granted>.
Do not push, commit, or create any file outside task §4.
```

## 13. Implementation Preflight Record

Recorded at the owner's request on 2026-12-10. This is a record of the verdict. It is not an execution authorization.

- **Mode and pass:** `specification-readiness-authority`, Implementation preflight, `INITIAL` pass, round 1. It ran in a fresh session, separate from the session that wrote this plan; no subagent was used.
- **Base:** `main` at `3f130e324237fee62a662710ef4627f1bd9897a6`, tree `c3abfec77ce7dbed0190bfbebcf78bfc3d11c3dd`. The working tree was clean, with no staged, unstaged, untracked or ignored files and no stash. 15 tracked files. `OBSERVED`.
- **Toolchain:** `go version go1.27.4 linux/amd64`, `git version 2.56.1`. `OBSERVED`.
- **Reviewed content:** the §2 hash block plus this plan at SHA-256 `818c1f8a80cac5b38ecb88a2ddf5ec80989ad53f031fe41ba05930e88f872f8d` (894 lines). Plain `sha256sum -c` gave 15 of 15 OK, both before and after the review. No drift.
  - The historical hashes in ADR §10 and task §12 belong to the drafting basis `091917f`. The diff from `091917f` to `3f130e3` changes the PRD only by adding D-16. D-07, D-08, D-14 and D-15 are unchanged, so INV-6 holds.
- **Later change to this file:** this §13, the §1 preflight bullet and §12 item 3 were added after the preflight, to record its result. They change no rule, chunk, scope, coverage or policy. A later drift check should read that diff and classify it as record-only.

### 13.1 Gates (skill §2C)

| Gate | Status | Evidence |
| --- | --- | --- |
| Task approved (distinct from Git state) | PASS | Task 01 line 3, ADR 0001 line 3 and this plan §1 record owner approval on 2026-12-10, consistent with each other |
| Task committed | PASS | `git ls-files --error-unmatch` succeeds and `git diff HEAD --` is empty for the task, the ADR and this plan (`a6cdd91`, `3f130e3`) |
| Reviewed contract and source freshness | PASS | 15 of 15 hashes OK; no drift |
| Base identified | PASS | `3f130e3`, clean tree |
| Complete document, including the ending | PASS | Task 01 (432 lines, through Appendix C) and this plan (894 lines, through §12) read in full; ADR and PRD read in full; no `TODO`/`TBD` |
| Objectives and outcomes | PASS | Task §1, outcomes 1–5 |
| Scope and exclusions | PASS | Task §4, §5; this plan §3 |
| Acceptance and verification | PASS | Task §9 (V-1..V-19 mandatory, V-20 optional) and §11 |
| Architecture and security | PASS | ADR §3.1–§3.5; INV-1..INV-9 (import ban, standard library only, `contents: read`, full-SHA pinning, no secrets, no personal data) |
| Prior implementation dependencies | PASS | New project: no `go.mod`, `go.sum`, `internal/`, `cmd/`, `.github/` or `.gitattributes`, on disk or tracked. `OBSERVED` |
| No blocking contradiction or missing Level 2 decision | PASS | G-05 (non-blocking, `MaxSteps = 200`), D-16 ("for now") and G-10 (Phase 02) are recorded. K-10 discrepancies do not affect Phase 01 |

### 13.2 Plan-against-contract checks

- **Coverage:** no finding. Every task §3 rule ID, INV-1..9 and V-1..V-20 has an implementing chunk and a proving chunk. Checked against the chunk bodies for R-L1 (Chunk 5), R-P2 (3), R-I2 (8), R-E3 (10), R-V3 (12), R-C3 (13) and R-K4 (14).
- **Fidelity:** no finding. DA-1..DA-17 are Level 1 choices or inferences already inside Task 01.
  - **K-6 judgement:** consistent. R-P1 and task §7 require malformed JSON to be rejected as a parse error, so a syntax error anywhere in the document is a document-level parse error. R-P2's "no error from inside that body" concerns decoding and validating the body. Either way the program is rejected and yields no outcome. The V-3 depth-3 test input is well-formed JSON.
- **Scope:** no finding. The optional `.gitattributes` line and README section fall under task §4 item 6. DA-10 keeps the duplicate-pair fixture inside the §4 paths or a temporary test directory, never `valid/`.
  - **Handoff location:** sound. Task §11 item 5 allows only the §4 files in the repository. The executor policy makes the handoff location configurable and keeps the handoff requirement itself fixed.
- **Order and compile-safety:** no blocking finding. The import check comes first (Chunk 1), golden files follow the encoding (10 after 9), the client form ships with its allowlist test (13), the search budget is deterministic (12), and the CI checker step comes after the command exists (15 after 14).
- **Executor compatibility:** no blocking finding. Ladder heading, Chunk 0, consecutive Chunks 0–16, per-chunk fields with §8.1 and §8.3 for post-work and handoff, a final verification chunk, a retry budget of 2, mode `UNSELECTED`.
- **Capability Readiness:** not blocking.
  - C-EXT is operational: ADR §3.4 has the implementer resolve the SHAs at implementation time, and the executor's dependency-acquisition rules stop Chunk 2 before any network use.
  - C-RUN has the ADR §3.2 fallback. C-GH is an owner step (task §11). C-RACE affects only the optional V-20. C-SESS depends on the mode.
- **Privacy:** no finding. `git grep` for local paths and machine details finds nothing at HEAD.

### 13.3 Non-blocking findings

Each is closed in the execution instruction. None needs another document change.

| ID | Finding | Closure |
| --- | --- | --- |
| PF-01 | Chunk 16 checks the full diff from base `a6cdd91`. From that base, the diff would include this plan, which is outside task §4 | Use the HEAD recorded at Chunk 0 as the diff base for the §11 item 5 scope audit |
| PF-02 | The §8.3 per-chunk drift check covers the PRD, ADR and task hashes only | Also check this plan's hash, as stated in the execution instruction |
| PF-03 | DA-11 allows a CI-only import check. While C-EXT is pending, Chunks 3–14 would then have no local import guard | Prefer the Go-test form of the import check (Level 1) |
| PF-04 | DA-5 covers duplicate JSON keys for level JSON (R-L1), not program JSON | The executor chooses and documents duplicate-key behaviour for programs as well (Level 1, task §10) |

### 13.4 Inputs the owner gives in the execution instruction

1. The execution mode: `single-chunk` (recommended) or `continuous-loop`.
2. The handoff and evidence location, outside this repository.
3. The C-EXT decision: grant the §8.2 lookup before Chunk 2, or authorize Chunks 3–14 first.
4. The PF-01..PF-04 closures above.

**Meaning of the verdict:** a separately authorized `chunked-implementation` run may proceed without routine permission-seeking. The verdict does not authorize edits, a push, a merge or a deployment.

**Verdict:** `PREFLIGHT_PASS`
