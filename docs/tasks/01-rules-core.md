# Task 01 — Rules Core (Level Format, Program, Interpreter, Solvability Check, Minimal CI)

**Status:** Approved by the product owner on 2026-12-10, after the independent draft-specification review (round 2: `DRAFT_SPEC_READY`) and the owner's own check. Every item marked `PROPOSED` below is approved with it. Approval alone authorizes no implementation: a commit comes first; then implementation preflight and a separately authorized implementation.
**Delivery:** Phase 01 of the proposed roadmap (`docs/implementation-plan/01-rules-core.md`). This bounded capability only.
**Product source:** Stepwise — MVP PRD **v0.2 — Approved** (`docs/prd.md`), at commit `091917ff5b256d5685ae30df3d202962188a1b12` (hashes in §12).
**Scope verdict in force:** Phase 01 **`SCOPE_READY`** (scope-readiness review, round 2, 2026-12-10), bound to the same commit (002 handoff §3.2).
**Architecture:** `docs/adr/0001-backend-layout-toolchain-and-ci.md` (**approved** together with this contract, 2026-12-10). No other ADR exists.
**Revision:** rev 2 (2026-12-10): DSR-01..04 fixes from independent review round 1 and the DR-01 owner decision (here: R-L1 and V-1 missing required fields, R-P1/R-P7/§7/V-3 required `blocks`, DSR-03; R-P2 and V-3 depth-3 outcome, DSR-04; §4 item 4 and R-E3 golden-file location, DSR-02; DR-01 recorded as decided, option (a), in R-L2e, §8, §10, §12, Appendix A and Appendix C).
**Revision:** rev 3 (2026-12-10): owner-authorized follow-ups to review round 2 — DSR-05 (§12: the D-14/D-15 wording review is done) and references to the new PRD decision D-16 (R-L2e, §3.1, INV-6, §8, §12, Appendix A, B and C).
**Required previous work:** none. New project: no code, no `go.mod`, no `.github/` at the basis commit (`OBSERVED`).

Labels: `DOCUMENTED` (read from a source at the basis commit), `OBSERVED`, `INFERRED`, `PROPOSED` (this contract's engineering choice, awaiting approval), `UNVERIFIED`. Rule IDs `R-…` are introduced by this contract to make the verification matrix traceable. They are not PRD identifiers.

---

## 1. Objective and observable outcomes

Build a pure Go rules library and a level-checker command, with CI, that own every game rule:

```text
level JSON ──parse + validate──▶ Level ──▶ client-facing level form (no solution)
program JSON ──parse + validate against Level──▶ Program ──interpret──▶ Result: one outcome + star + block count + trace
Level.solution ──replay──▶ solvable or not  ──(+ advisory search)──▶ warnings
levelcheck <paths> ──▶ exit 0 (pass, warnings allowed) / non-zero (any failure)
```

Observable results when done:

1. A level JSON file is accepted or rejected, with **every** validation error and its field path.
2. A program is accepted or rejected for a level; a valid program produces **exactly one** of the five FR-09 outcomes, a star flag and a trace.
3. The same level version and program always produce a **byte-identical** encoded result (NFR-01), proven by committed golden files.
4. The level checker passes the valid fixtures and fails the invalid ones; it runs in GitHub Actions together with build, format check, vet, tests and the import check (D-13).
5. A client-facing form of a level exists that cannot contain the reference solution (FR-04, D-08).

## 2. Prerequisites and accepted interfaces

- **Baseline:** commit `091917f`, branch `main`. There is no code to preserve. `OBSERVED`.
- **Toolchain observed locally:** go1.27.4, git 2.56.1. `OBSERVED`.
- **Engineering conventions:** ADR 0001 (approved): root Go module `github.com/merizrizal/stepwise`, `internal/rules/...` (no I/O), `cmd/levelcheck`, `.github/workflows/ci.yml`, standard library only, golden-file and fixture layout. If ADR 0001 is changed at approval, the matching paths and commands in §9 change with it.
- **Consumers that depend on this contract (not built here):**
  - Phase 02 import command reuses the level parse, validation, solvability check and duplicate check (`02-…` lines 33, 82).
  - Phase 03 `POST /runs` takes the program JSON of §3.2 and returns outcome, star and trace; `GET /levels/{id}` returns the client-facing form of §3.8 (`03-…` lines 102–103, 108).
  - Phase 05 animates the trace, mirrors the D-07 counter and highlights Builder's failing step from the trace's block pointer (`05-…` lines 61, 82, 101).
  - Phase 06 authors level JSON in the §3.1 format with reference solutions and star targets (`06-…` lines 77–80).

## 3. Authoritative product rules and the rules this contract fixes

Approved product rules are quoted from `docs/prd.md` with their IDs. Engineering rules that this contract fixes are marked `PROPOSED (Level 1)`. Appendix B is the decision-fidelity table.

### 3.1 Level format and validation (FR-04, D-03, D-04, D-15, D-16; pathway table)

**Approved (`DOCUMENTED`):**
- FR-04: "Levels are defined as versioned JSON: grid size, walls (each wall is a blocked cell, D-15), start position and direction, goal, allowed blocks, max program length, an optional star target (fewest blocks) and a reference solution. … The reference solution is never sent to the client."
- D-03: definitions are versioned JSON files in the repository; CI validates them and checks they are solvable.
- D-15: "a wall is a blocked cell, not a line between cells; the start and goal cannot be wall cells".
- Pathway table (`prd.md` lines 36–44): Explorer grid 5×5 to 6×6, max 12 blocks, no nested repeat; Builder grid 6×6 to 8×8, max 20 blocks, nested repeat from level 9.

**Level JSON, schema version 1** (`PROPOSED (Level 1)`: field names and shape; the content is what FR-04 requires):

```json
{
  "schema_version": 1,
  "id": "explorer-01",
  "version": 1,
  "pathway": "explorer",
  "grid": { "width": 5, "height": 5 },
  "walls": [ { "x": 2, "y": 1 } ],
  "start": { "x": 0, "y": 0, "direction": "east" },
  "goal": { "x": 4, "y": 0 },
  "allowed_blocks": ["move", "turn_left", "turn_right"],
  "nesting_allowed": false,
  "max_blocks": 12,
  "star_target": 4,
  "solution": { "blocks": [ { "type": "move" }, { "type": "move" }, { "type": "move" }, { "type": "move" } ] }
}
```

**Parsing (R-L1):** strict. Malformed JSON, trailing data after the object, unknown fields at any level and wrong JSON types are rejected. Every field is required except `star_target`, at every level of nesting (for example `start.x`, `grid.width`). Each required field, when absent, is reported as an error at its path; a missing field is never filled with a zero value (`false`, `[]`, `0`). `star_target` is either absent (no star target) or an integer; `null` is rejected. How duplicate JSON keys are treated is Level 1, but it must be deterministic and documented in a test.

**Validation (R-L2): all errors are returned, each with a field path** (for example `walls[2]`, `start.direction`, `solution.blocks[1].count`), in a deterministic order (`01-rules-core.md` line 88). Rules:

| ID | Rule | Source |
| --- | --- | --- |
| R-L2a | `schema_version` = 1 (the JSON format version; distinct from `version`) | `PROPOSED`; F-07 |
| R-L2b | `id`: 1–64 characters, lowercase ASCII letters and digits in hyphen-separated groups (`^[a-z0-9]+(-[a-z0-9]+)*$`), so it is safe in `/api/v1/levels/{id}` | `PROPOSED (Level 1)`; PRD API table line 107 |
| R-L2c | `version`: integer ≥ 1 (level content version) | D-04; F-07 |
| R-L2d | `pathway`: `explorer` or `builder` | Pathway table |
| R-L2e | Grid: Explorer width and height each in 5–6; Builder each in 6–8; **width = height** (square) | Pathway table; **D-16** (`prd.md` Decisions; DR-01 decided by the owner, 2026-12-10, option (a), "for now"; Appendix C) |
| R-L2f | Every wall, the start and the goal lie inside the grid | FR-04, D-15 |
| R-L2g | Walls are unique; no wall on the start or the goal cell; an empty wall list is valid | D-15; F-item D-14/D-15 consequences |
| R-L2h | start ≠ goal | `01-rules-core.md` line 87 |
| R-L2i | `start.direction` ∈ `north`, `east`, `south`, `west` | `PROPOSED (Level 1)` |
| R-L2j | `allowed_blocks`: non-empty, no duplicates, each one of `move`, `turn_left`, `turn_right`, `repeat` | FR-07 block set |
| R-L2k | `nesting_allowed` is `false` for every Explorer level | Pathway table (nested repeat is Builder-only); F-11 |
| R-L2l | `nesting_allowed: true` requires `repeat` in `allowed_blocks` | `PROPOSED (Level 1)`: internal consistency |
| R-L2m | `max_blocks`: integer, 1 ≤ `max_blocks` ≤ 12 (Explorer) or 20 (Builder) | Pathway table |
| R-L2n | `star_target`, when present: integer, 1 ≤ `star_target` ≤ `max_blocks` | `01-rules-core.md` line 87; FR-04 |
| R-L2o | `solution` parses as a program (§3.2). Whether it is valid for this level and solves it is checked by the solvability check (§3.7), so that a level's structural errors and its solution failures are reported separately | D-08; `PROPOSED` split |

**Not validated in Phase 01 (deferred, with reason):** the per-level unlock points "repeat from level 9" (Explorer), "repeat from level 4" and "nested repeat from level 9" (Builder) depend on a level's position in its pathway, which is not part of this schema (F-06, §5). Phase 02/06 enforces them where position is defined.

**No free-text fields (SP-01–SP-05).** The schema has no title, description or hint field. Level titles and hints are translation-file content (Phase 04/06). `INFERRED` from FR-12 and FR-15; it keeps personal data out of level files by construction.

### 3.2 Program format and validation (FR-07, D-07)

**Approved (`DOCUMENTED`):** FR-07: "The block set is `move`, `turn_left`, `turn_right` and `repeat(n){…}` with n from 2 to 9; nested repeat only where the level allows it, to a maximum depth of 2 (a repeat inside a repeat). Program length and star targets count every block once, and a `repeat` counts as one block in addition to the blocks inside it: `repeat 3 { move, turn_left }` is 3 blocks (D-07). The editor and the server use the same counting rule." D-07: "every block counts once and `repeat` counts as one block; nesting depth at most 2."

**Program JSON** (`PROPOSED (Level 1)`; F-05). Used for the reference solution, the `POST /runs` program (03) and the editor output (05):

```json
{ "blocks": [
  { "type": "move" },
  { "type": "repeat", "count": 3, "body": [ { "type": "move" }, { "type": "turn_left" } ] }
] }
```

- **R-P1 Strict parse.** Unknown fields, trailing data and wrong types are rejected. The top-level `blocks` member is **required** (`PROPOSED (Level 1)`, consistent with R-L1): an empty program is written `{"blocks":[]}`, and an object without `blocks` is rejected with an error at path `blocks`. `type` is required on every block. `type` ∈ {`move`, `turn_left`, `turn_right`, `repeat`}. `count` and `body` appear **only** on `repeat` and are **required** there. `body` is an array and may be empty.
- **R-P2 Nesting bounded while parsing.** A `repeat` at depth 3 (a repeat inside a repeat inside a repeat) is rejected with a depth error at that block's path, whatever the level allows. Its `body` is not decoded or validated: no error is reported from inside that body (for example a deeper `repeat` or an unknown `type` there). The parser never recurses deeper than depth 3 (protects Phase 03's request handling together with NFR-05's 16 KB cap; F-05).
- **R-P3 Structure.** `count` is an integer from 2 to 9.
- **R-P4 Against a level.** Every block's type is in `allowed_blocks` (a `repeat` needs `repeat`). If `nesting_allowed` is false, no `repeat` contains a `repeat`. The block count is ≤ `max_blocks`.
- **R-P5 D-07 counting.** count(`move` | `turn_left` | `turn_right`) = 1; count(`repeat`) = 1 + the sum of the counts of its body; a program's count = the sum over its top-level blocks. One function implements it for validation, star computation and solvability. Examples that become test cases:
  - `move, move, turn_right, move` = 4
  - `repeat 3 { move, turn_left }` = 3 (FR-07's own example)
  - `repeat 2 { repeat 3 { move } }` = 3
  - `repeat 8 { repeat 5 { turn_left ×5 } }` = 7
  - empty program = 0; `repeat 4 { }` = 1
- **R-P6 Errors.** All program validation errors are returned with paths (`blocks[1].body[0].type`) in a deterministic order. An invalid program yields **validation errors, never an outcome** (`03-…` line 108).
- **R-P7 Empty program and empty `repeat` body are valid** (F-11). The PRD's validation rules (block set, n range, nesting, depth, length) do not forbid them, and this contract adds no product rule. An empty program (`{"blocks":[]}`, R-P1) runs and ends `ended_short` with an empty trace; an empty `repeat` executes no step. Rejecting either would be a new product-visible rule and therefore a Level 2 owner decision. It is not proposed.

### 3.3 Grid, directions and movement (Level 1, fixed here so golden files are stable)

- **R-G1** Origin (0, 0) is the **top-left** cell. `x` grows east (right), `y` grows south (down). A cell is inside the grid when 0 ≤ x < width and 0 ≤ y < height. Coordinates are integers. `PROPOSED (Level 1)`; `01-rules-core.md` line 46.
- **R-G2** `move` attempts one cell forward: north (0, −1), east (+1, 0), south (0, +1), west (−1, 0).
- **R-G3** `turn_left`: north → west → south → east → north. `turn_right`: north → east → south → west → north.

### 3.4 Interpreter semantics (FR-08, FR-09, D-14, D-15)

**Approved (`DOCUMENTED`):**
- FR-08: "the Go interpreter runs it and returns an execution trace: one entry per step with position, direction and event."
- FR-09: "Every run ends in exactly one outcome: `reached_goal`, `hit_wall`, `left_grid`, `ended_short` (program finished away from the goal) or `step_limit` (more than 200 steps). A run ends `reached_goal` as soon as a `move` lands on the goal; any remaining blocks do not run (D-14). A `move` into a wall cell ends the run with `hit_wall` (D-15)."
- D-14: "`ended_short` means the program finished without ever landing on the goal."

**Rules:**

- **R-I1 Steps.** A step is one executed `move`, `turn_left` or `turn_right`. `repeat` is not a step and produces no trace entry; it runs its body `count` times in order. (`01-rules-core.md` line 47; F-03.)
- **R-I2 Step limit.** One named constant, `MaxSteps = 200` (G-05 stays open; do not change the value). Before a primitive block executes, if 200 steps have already executed, the run ends `step_limit`. The 201st primitive is **not** executed and gets **no** trace entry, so a `step_limit` trace has exactly 200 entries. This is "more than 200 steps" in FR-09: the program needed a 201st step. (F-03.)
- **R-I3 `move`, in this order of checks:** compute the target cell from R-G2.
  1. Target outside the grid → entry with event `left_grid`, position unchanged (the last cell inside the grid), outcome `left_grid`, stop.
  2. Target is a wall cell → entry with event `hit_wall`, position unchanged (the last cell), outcome `hit_wall`, stop (D-15).
  3. Otherwise the character moves. If the new cell is the goal → entry with event `reached_goal`, outcome `reached_goal`, stop; no later block runs (D-14). Otherwise → entry with event `moved`.
- **R-I4 Turns** change only the direction → entry with event `turned_left` or `turned_right`. A turn can never reach the goal.
- **R-I5 End of program.** When the blocks run out without a terminal event, the outcome is `ended_short`. Because R-I3 stops at the first landing on the goal, this means the program never landed on the goal (D-14). Start ≠ goal (R-L2h), so a run never begins on the goal.
- **R-I6 Exactly one outcome per run.** Every run of a valid program ends in exactly one of the five outcomes and in nothing else. Running a program that has not passed R-P4 against the level is a caller error returned as an error value, never as an outcome.
- **R-I7 Trace entry content** (F-04): `step` (1-based step number), `block` (the path of the executing primitive block in the program as zero-based indices: `[2]` is top-level block 2, `[2, 0]` is the first body block of top-level block 2), `event`, `position` {`x`, `y`} **after** the step, and `direction` after the step. The `block` path lets the client highlight Builder's failing step without re-interpreting the program (FR-10; `prd.md` line 43). It adds to FR-08's "position, direction and event" and contradicts nothing.
- **R-I8 Purity.** The interpreter uses no clock, randomness, map iteration order or floating point for anything it outputs. Maps may be used for lookups (for example the wall set) but are never iterated to produce output or error order.

### 3.5 Star rule (FR-11, D-07, D-14)

- **Approved:** FR-11: "A run that reaches the goal with no more blocks than the star target earns a star."
- **R-S1** `star` = (outcome is `reached_goal`) **and** (the level has a star target) **and** (the program's D-07 block count ≤ `star_target`).
- **R-S2** The count is of the **whole program as written**, including blocks that did not run after the goal was reached (D-14 consequence; FR-11 counts program blocks).
- **R-S3** A level without a star target never awards a star (FR-11 read literally; F-12). The client should show such levels without a "missing star" look. That is advice for Phases 04/06, not a Phase 01 rule.

### 3.6 Run result and canonical encoding (NFR-01)

- **Approved:** NFR-01: "Same level version and program always produce a byte-identical trace."
- **R-E1 Result content** (`PROPOSED (Level 1)`): `outcome`, `star`, `block_count`, `steps` (the trace entries of R-I7). Which of these Phase 03 returns over HTTP is decided there. The canonical encoding covers the whole result, so the trace is covered.
- **R-E2 Canonical encoding:** compact UTF-8 JSON with no insignificant whitespace; object members in this fixed order: `outcome`, `star`, `block_count`, `steps`; each step in the order `step`, `block`, `event`, `position` (`x`, `y`), `direction`; `steps` is always an array (`[]` when empty, never `null`); all numbers are integers; no maps in the encoded types. Example (one step):

  ```text
  {"outcome":"hit_wall","star":false,"block_count":2,"steps":[{"step":1,"block":[0],"event":"hit_wall","position":{"x":0,"y":0},"direction":"east"}]}
  ```

- **R-E3 Golden files** are this encoding followed by exactly one `\n`, stored as `internal/rules/testdata/golden/<case>.golden.json`, or under `testdata/golden/` of the `internal/rules/...` sub-package that owns the test, and compared byte for byte (ADR 0001 §3.5; F-09).

### 3.7 Solvability check and advisory search (FR-06, D-08, NFR-07)

**Approved (`DOCUMENTED`):** FR-06: "A level is proven solvable when its reference solution reaches the goal within the max program length and, if the level has a star target, within the star target (D-08). CI rejects any level definition that fails schema validation or this check." D-08: "each level carries a reference solution that CI replays through the interpreter; … a search for shorter programs only warns". NFR-07: "A time-limited search for programs shorter than the star target only warns (D-08)"

- **R-V1 Replay.** A level **fails** when any of these holds, each reported with its own reason: the solution is invalid for the level (R-P4 errors listed); the solution's block count exceeds `max_blocks`; the run outcome is not `reached_goal` (the actual outcome is reported); the level has a star target and the solution's block count exceeds it.
- **R-V2 Advisory search.** Runs only for a level that passes R-V1 **and** has a star target (F-08). It looks for any program that is valid for the level (R-P3, R-P4), has a block count **strictly below** `star_target`, and ends `reached_goal`. If it finds one, it reports a **warning** that includes the program found (canonical program JSON) and its block count. It never causes a failure.
- **R-V3 Deterministic budget.** The search enumerates candidates in a fixed order and stops after a fixed number of candidate runs, given by one named constant chosen and recorded by the implementer. No clock in the rules package (ADR 0001 §3.3). Same level ⇒ same warnings, on any machine. The candidate enumeration order is Level 1.
  - **Interpretation of "time-limited" (NFR-07), recorded for review:** the budget bounds the search's running time while keeping CI output deterministic. A wall-clock cap in `cmd/levelcheck` is optional (Level 1). If added, hitting it must never fail the check. `INFERRED`, consistent with `01-rules-core.md` line 140 ("no … clock packages") and 002 handoff F-08.
- **R-V4 Set check.** Within one checked set, two levels with the same (`id`, `version`) are a failure for both files (F-07).

### 3.8 Client-facing level form (FR-04, D-08)

- **Approved:** FR-04 "The reference solution is never sent to the client"; D-08 "the solution is never sent to the client"; PRD API table: `GET /api/v1/levels/{id}` returns "Level JSON with version, without the reference solution".
- **R-C1** A distinct type, built from a validated level by one conversion function, with exactly these JSON members: `schema_version`, `id`, `version`, `pathway`, `grid`, `walls`, `start`, `goal`, `allowed_blocks`, `nesting_allowed`, `max_blocks`, and `star_target` (omitted when the level has none). The type has **no field that can hold a program**, so a solution cannot be attached by mistake.
- **R-C2** Its encoding is deterministic: walls sorted by `y`, then `x`; `allowed_blocks` in the order `move`, `turn_left`, `turn_right`, `repeat` (Level 1 order).
- **R-C3** A test proves the encoded form's member set equals the R-C1 allowlist exactly and contains no `solution` member (an allowlist test, not only a "no solution key" test).

### 3.9 Level checker command (`cmd/levelcheck`; plan 01 Step 4)

- **R-K1** Arguments are one or more file or directory paths. For a directory, it checks the `*.json` files directly inside it (not recursive; Level 1, document it). Files are processed in sorted path order.
- **R-K2** For each file: parse and validate (§3.1), then replay (R-V1), then the advisory search (R-V2). Then the set check (R-V4).
- **R-K3** Output: each failure as a line labelled `FAIL <path>: <reason>` (all validation errors listed), each warning as `WARN <path>: <message>`, failures and warnings in separate groups, then one summary line with the counts. The exact text is Level 1. The output is deterministic.
- **R-K4** Exit codes: `0` when there is no failure (warnings allowed); `1` when any level fails; `2` on a usage error: no arguments, an unreadable path, or **no level file found** (an empty set must not pass vacuously).
- **R-K5** The command is the only Phase 01 code that reads files or writes to stdout/stderr. Its logic is callable from Go tests (ADR 0001 §3.5).

## 4. In-scope implementation boundary

Authorized for the future implementer, once this contract and ADR 0001 are approved and committed:

1. `go.mod` (`module github.com/merizrizal/stepwise`, `go 1.27` or the lower version that ADR 0001 §3.2 allows), with no `require`.
2. `internal/rules/...`: §3.1–§3.8 and the exported functions Phase 02/03 need: parse and validate a level, convert it to the client form, parse and validate a program against a level, count blocks, run, encode a result, check solvability for one level, and check a set for duplicates.
3. `cmd/levelcheck`: §3.9.
4. Test data (§9): level fixtures in `internal/rules/testdata/levels/valid/` and `internal/rules/testdata/levels/invalid/`; golden files in `internal/rules/testdata/golden/`, or in `testdata/golden/` of the `internal/rules/...` sub-package that owns the test (R-E3, ADR 0001 §3.5). Fixtures are test data, not shipped content.
5. `.github/workflows/ci.yml` as in ADR 0001 §3.4 (Step 1 jobs, plus the checker step from Step 4).
6. Optional Level 1 additions: a `.gitattributes` line for golden files; a "Development" section in `README.md` listing the ADR 0001 commands (no other README change).

## 5. Explicit exclusions and deferrals

| Excluded | Goes to | Reason |
| --- | --- | --- |
| SQLite, migrations, `levels`/`players`/`progress` tables, the import command, "rejects the whole import", the drift guard | Phase 02 | FR-06/D-03 storage side; `01-rules-core.md` line 40 |
| Pathway order (`levels.position`) in level files or a manifest; per-position unlock rules (repeat from level 9/4, nested from 9) | Phase 02/06 | F-06. Not needed to validate, run or prove a level. Adding a field later is a `schema_version` change, which R-L2a supports |
| HTTP endpoints, 16 KB cap, rate limits, logs, `/healthz`, contract tests | Phase 03 | `01-rules-core.md` line 40 |
| Any UI, editor counter, trace animation, hints, translations | Phases 04–06 | FR-10, FR-12, FR-15 |
| Real level content beyond fixtures, the shipped-levels directory | Phase 06 | `01-rules-core.md` line 41 |
| Frontend CI jobs; Docker build; branch protection | Phases 04, 07; owner | `01-rules-core.md` line 42 |
| Changing `MaxSteps` from 200 | — | G-05 is open; Phase 06 data decides |
| G-10 | Phase 02 | — |
| Any third-party Go module or tool; any action other than `actions/checkout`/`actions/setup-go`; any CI secret or write permission | — | Level 2 (ADR 0001 §3.3–§3.4) |
| Editing `docs/prd.md`, plan files, `.gitignore`, `LICENSE` | — | Source documents. Known discrepancies are reported (§12), not fixed |
| Push, merge, tag, release | Owner | `AGENTS.md` |

## 6. Architecture and data constraints (invariants; acceptance conditions)

- **INV-1 Server is the only judge.** Outcomes and stars are computed only by `internal/rules` (FR-10). The trace carries enough (R-I7) for the client to display Builder's failing step without re-interpreting the program.
- **INV-2 No I/O in the rules.** No package under `internal/rules/...` imports network, database, filesystem, clock, randomness or logging packages (ADR 0001 §3.3 list). File reading belongs to `cmd/levelcheck`.
- **INV-3 Determinism.** Same level version and same program ⇒ byte-identical encoded result (NFR-01): no map iteration for output or error order, no randomness, no time, integer coordinates (R-I8, R-E2).
- **INV-4 The solution never reaches the client form.** Enforced by the type (R-C1) and proven by a test (R-C3) (FR-04, D-08).
- **INV-5 No personal data** in fixtures or level files (SP-01–SP-05); the schema has no free-text field.
- **INV-6 Decision fidelity.** D-07, D-08, D-14 and D-15 are applied exactly as worded in `docs/prd.md` at the basis commit, and D-16 as worded in `docs/prd.md` since rev 3 (Appendix B).
- **INV-7 Standard library only;** `go.mod` has no `require` (ADR 0001 §3.3).
- **INV-8 Least privilege in CI:** `permissions: contents: read`, actions pinned to full SHAs, no secrets (ADR 0001 §3.4).
- **INV-9 A Level 2 matter is reported, never decided by the implementer.**

Authorization, persistence, transactions, audit and concurrency are `not applicable` in Phase 01: there is no actor, no stored state and no shared mutable state. The rules functions must be safe to call concurrently (no package-level mutable state), because Phase 03 will call them from concurrent requests. `INFERRED`.

## 7. Domain outcomes and edge cases

| Case | Required result |
| --- | --- |
| Move off the grid edge | `left_grid`; last entry event `left_grid`; position stays on the last inside cell |
| Move into a wall cell | `hit_wall`; last entry event `hit_wall`; position stays on the last cell (D-15) |
| Move lands on the goal while blocks remain | `reached_goal`; the trace ends at that entry; later blocks do not run (D-14) |
| Path passes next to the goal but never lands on it, program ends | `ended_short` (D-14) |
| Goal reached on exactly step 200 | `reached_goal` (R-I2 counts before executing) |
| 200 steps executed, program ends without the goal | `ended_short`, 200 entries |
| Program needs a 201st step | `step_limit`, 200 entries |
| Empty program (`{"blocks":[]}`) | `ended_short`, `steps: []`, `block_count: 0` (R-P7) |
| `repeat n { }` | Counts 1 block; no step; valid (R-P7) |
| `reached_goal`, no star target | `star: false` (R-S3) |
| `reached_goal`, count = star target / below / above | `star: true` / `true` / `false` |
| Program with a disallowed block, depth 3, `count` 1 or 10, nesting on a no-nesting level, over `max_blocks` | Validation errors with paths; no outcome |
| Malformed JSON, unknown field, trailing data | Parse error; no outcome |
| Level with several problems | All errors, with paths, in a deterministic order |
| Two level files with the same (`id`, `version`) | Both fail in the set check |
| `levelcheck` on an empty directory | Exit 2 |

## 8. Requirement and acceptance traceability

Dispositions: **CURRENT** (this task), **DEFERRED** (named phase), **OUTSIDE** (not this task), **GAP**.

| PRD item | Requirement (short) | Disposition | Acceptance evidence (§9) |
| --- | --- | --- | --- |
| Goal: every level proven solvable | Automated check before shipping | CURRENT: mechanism and CI; applied to content in 06, full CI in 07 | V-12, V-13, V-17 |
| Goal: determinism | Same program, same result | CURRENT | V-10, V-11 |
| Goal: play in 1 minute; 15 levels per pathway | — | OUTSIDE (04) / DEFERRED (06) | — |
| FR-01–FR-03 | Profiles, recovery | OUTSIDE (02–04) | — |
| FR-04 | Versioned level JSON with walls, start, goal, blocks, max, star target, solution; solution never sent | CURRENT: format, validation, client form. HTTP delivery DEFERRED (03) | V-1, V-2, V-14 |
| FR-05 | 15 levels unlocked in order | DEFERRED (03 unlock, 06 content); ordering field DEFERRED (02/06, F-06) | — |
| FR-06 | Solvable proof; CI rejects; import rejects whole batch; drift guard | CURRENT: validation, replay, CI. DEFERRED (02): import and drift guard | V-12, V-13, V-17 |
| FR-07 | Block set, n 2–9, nesting, depth 2, D-07 counting | CURRENT: rules and counting. DEFERRED (05): editor | V-3, V-4 |
| FR-08 | Interpreter returns per-step trace | CURRENT. DEFERRED (03): over HTTP | V-5, V-10 |
| FR-09 | Exactly one of five outcomes; D-14; D-15; > 200 steps | CURRENT | V-5–V-8 |
| FR-10 | Client never decides | CURRENT as INV-1 (trace sufficiency). DEFERRED (05): display | V-5 (block paths) |
| FR-11 | Star rule | CURRENT: computation. DEFERRED (02/03): saved and returned | V-9 |
| FR-12 | Hint per failure outcome | DEFERRED (05/06). CURRENT supplies the stable outcome names | — |
| FR-13 | Progress per version (D-04) | DEFERRED (02/03). CURRENT carries `version` | V-1 |
| FR-14, FR-15 | Level map, languages | OUTSIDE (04) | — |
| SP-01–SP-05 | No personal data | CURRENT for fixtures and schema (INV-5); rest OUTSIDE | V-18 |
| SP-06, SP-07 | Delete; future review | OUTSIDE | — |
| NFR-01 | Byte-identical trace | CURRENT | V-10, V-11 |
| NFR-02 | p95 ≤ 100 ms | DEFERRED (03). The 200-step bound keeps runs small | — |
| NFR-03, NFR-04 | Devices, accessibility | OUTSIDE | — |
| NFR-05 | 16 KB body cap | DEFERRED (03). CURRENT: R-P2 bounds nesting during parsing | V-3 |
| NFR-06 | One Docker image | OUTSIDE (07). ADR 0001 keeps the layout compatible | — |
| NFR-07 | Table-driven tests for every outcome; levels solved in CI; GitHub Actions from first delivery; search only warns | CURRENT (frontend CI DEFERRED 04; Docker 07) | V-5–V-8, V-13, V-17 |
| NFR-08 | Logs, `/healthz` | OUTSIDE (03) | — |
| DoD 1 | 30 levels pass validation and solvability in CI | CURRENT: mechanism; DEFERRED (06): the 30 levels | V-13, V-17 |
| DoD 2 | Interpreter tests cover every FR-09 outcome, nested repeat, step limit | CURRENT | V-5–V-8 |
| DoD 3–9 | API, UI, privacy, play tests | OUTSIDE (03–07) | — |
| Data model `levels.position` | Ordering | DEFERRED (02/06), F-06 | — |
| API `GET /levels/{id}` | Without the solution | CURRENT: type; DEFERRED (03): endpoint | V-14 |
| API `POST /runs` | Program in, trace out | CURRENT: program format and result; DEFERRED (03): endpoint | V-3, V-10 |
| D-01, D-02, D-05, D-06, D-09–D-12 | — | OUTSIDE | — |
| D-03 | JSON in repo; CI validates and replays | CURRENT (format, CI); DEFERRED (02): import, drift guard | V-13, V-17 |
| D-04 | Versions | CURRENT: `version` field only; DEFERRED (02/03): progress rules | V-1 |
| D-07 | Counting, depth | CURRENT | V-4 |
| D-08 | Replay, star target, warn-only search, solution never sent | CURRENT | V-12, V-13, V-14 |
| D-13 | GitHub Actions from first delivery | CURRENT | V-17, V-19 |
| D-14 | Goal on landing; `ended_short` = never landed | CURRENT | V-6 |
| D-15 | Walls are cells; not on start/goal; `hit_wall` | CURRENT | V-2, V-7 |
| D-16 | Square grids within the pathway range | CURRENT (R-L2e) | V-1 |
| G-05 | 200 steps right? | Open, non-blocking; one constant | V-8 |
| G-10 | Level updates in deployment | OUTSIDE (02) | — |

**GAP:** none found. DR-01 (Appendix C), the grid-shape ambiguity, is decided by the owner: square grids only (option (a)).

## 9. Verification contract (for the future implementation; nothing here has been run)

Commands are those of ADR 0001 §3.2, run from the repository root. "Mandatory" items gate `READY_FOR_REVIEW`.

| ID | Required behaviour | Positive and negative scenarios | Seam | Required observed outcome |
| --- | --- | --- | --- | --- |
| V-1 | Level parse and validation (R-L1, R-L2) | One valid level per pathway; one invalid fixture per R-L2 row; unknown field; trailing data; `null` star target; missing required field, at least: `nesting_allowed`, `walls`, `goal`, `start.x`; a valid level without `star_target`; a level with several errors | Table-driven unit tests | Valid accepted (including the one without `star_target`); each invalid case reports the expected error code at the expected path; each missing field is rejected with a missing-field error at its path (`nesting_allowed`, `walls`, `goal`, `start.x`), never accepted as `false`, `[]` or (0, 0); the multi-error level reports all errors in a stable order |
| V-2 | D-15 validation | Wall on start; wall on goal; duplicate wall; wall outside grid; no walls | Unit | The first four rejected with paths; no walls accepted |
| V-3 | Program parse and validation (R-P1–R-P4, R-P6, R-P7) | Disallowed block; depth 3 whose `body` holds further invalid content (a depth-4 `repeat` and a block with an unknown `type`); nesting on a no-nesting level; `count` 1 and 10; `count`/`body` on a non-repeat; missing `body`; missing top-level `blocks` (`{}`); over `max_blocks` by one; empty program `{"blocks":[]}`; empty repeat body | Unit | Errors with paths; empty program and empty repeat valid; `{}` rejected with a missing-field error at path `blocks`; the depth-3 case reports the depth error at the depth-3 block's path (for example `blocks[0].body[0].body[0]`) and no error whose path lies inside that block's `body` |
| V-4 | D-07 counting (R-P5) | The five R-P5 examples; a flat program at exactly 20 and 21 blocks on a Builder level | Unit | Exact counts; 20 valid, 21 rejected |
| V-5 | Every outcome (R-I1–R-I7) | One case per outcome, plus nested repeat reaching the goal | Table-driven unit | Exactly one outcome; trace entries with correct step, block path, event, position and direction |
| V-6 | D-14 | Landing on the goal mid-program with blocks left; passing beside the goal and ending | Unit + golden | `reached_goal` with the trace ending at the landing entry; `ended_short` for the other |
| V-7 | D-15 at runtime | Move into a wall cell; move off each of the four edges | Unit | `hit_wall` / `left_grid`; position unchanged in the last entry |
| V-8 | Step limit (R-I2) | `repeat 8 { repeat 5 { turn_left ×5 } }` (7 blocks, 200 steps) on a Builder fixture with nesting; the same plus one `turn_left` (201 steps); goal reached on step 200 | Unit, tied to `MaxSteps` | 200 → `ended_short` with 200 entries; 201 → `step_limit` with 200 entries; goal on 200 → `reached_goal` |
| V-9 | Star rule (R-S1–R-S3) | Count equal to, below and above the target; no target; goal not reached; goal reached with blocks left over | Unit | As §7 |
| V-10 | Canonical encoding (R-E1, R-E2) | Empty trace encodes `"steps":[]`; member order; no whitespace | Unit | Exact bytes as specified |
| V-11 | Determinism (NFR-01, R-E3) | At least one golden file per outcome, including nested repeat and D-14 | Golden tests with committed `*.golden.json` | Byte-identical to the committed file; CI never regenerates them |
| V-12 | Replay (R-V1) | Correct solution; solution ends `hit_wall`; solution over the star target; solution invalid for the level | Unit | pass, fail, fail, fail, each with its reason |
| V-13 | Checker command (R-K1–R-K4) and plan 01 Step 4 fixtures | `valid/` (includes the "star target can be beaten" fixture); `invalid/` (failing solution, over star target); duplicate (`id`, `version`); empty directory; no args | Go test calling the command's logic | pass / fail / fail / warn as plan 01 line 134 requires; exit 0 for `valid/` (with the warning), 1 for any failing file, 2 for usage errors |
| V-14 | Client form (R-C1–R-C3) | Convert every valid fixture | Unit | Encoded member set equals the allowlist exactly; no `solution` member |
| V-15 | Advisory search determinism (R-V2, R-V3) | Run the search twice on the beatable fixture; a level without a star target | Unit | Same warning both times; no search without a star target |
| V-16 | No I/O in rules (INV-2, INV-7) | Direct-import and transitive checks of ADR 0001 §3.3; `go list -m all` | `go list` in a test or a CI step | No forbidden direct import; no `net*`/`database/*`; only this module's packages are non-standard; `go list -m all` prints only the main module |
| V-17 | CI workflow (ADR 0001 §3.4) | Workflow file review | Read the YAML | Triggers `push` and `pull_request`; `permissions: contents: read`; only the two actions, pinned to full SHAs; build, format check, vet, test, import check, checker on `valid/` |
| V-18 | No personal data (INV-5) | Review every fixture | Manual check, recorded | No names, places or free text |
| V-19 | Repository commands | `go build ./...`, `test -z "$(gofmt -l .)"`, `go vet ./...`, `go test ./...`, `go run ./cmd/levelcheck internal/rules/testdata/levels/valid` | Local shell | All exit 0; output recorded |
| V-20 | Concurrency safety | `go test -race ./internal/rules/...` (optional; needs cgo locally) | Local shell | Pass, or reported as not run |

Mandatory: V-1 to V-19. Optional: V-20. A green GitHub Actions run (plan 01 line 71) is **owner-triggered** after an authorized push; see §11.

## 10. Implementation authority

- **LEVEL_0** (autonomous): compiling, debugging, writing tests and fixtures, golden-file creation through the `-update` flow with the diff reviewed, in-scope repairs.
- **LEVEL_1** (choose and record the reasoning in the completion report): package split under `internal/rules/`; Go type and function names; error-type design and error codes; the order of validation errors; duplicate-JSON-key handling; the search enumeration order and budget value; the checker's output text and directory traversal; a lower `go` directive if the runner requires it; the pinned runner label; the optional `.gitattributes` and README "Development" section.
- **LEVEL_2** (stop and ask the owner): any third-party module, linter or action; any CI secret, write permission or trigger beyond `push`/`pull_request`; any product-visible rule not settled by the PRD or this contract (for example rejecting empty programs, relaxing to non-square grids, DR-01 option (b), which needs a new owner decision; per-level hints, a different step limit); any change to a PRD requirement, decision or the phase boundary in §4–§5; any weaker version of an invariant in §6.

## 11. Completion criteria and evidence (for the future executor)

The executor may finish with **`READY_FOR_REVIEW`** only when all of these hold:

1. V-1 to V-19 exist and pass locally, with the actual commands and output in the report.
2. The F-item dispositions (Appendix A) are implemented as written, or each deviation is reported.
3. Every Level 1 choice in §10 that was made is listed with its reason.
4. The report includes: the base revision; the changed files; the exact working-tree state; the pinned action SHAs and how they were resolved; the Go version used and the `go` directive; skipped or unverified checks (for example V-20 and the GitHub run); deviations and limitations.
5. Only the files in §4 were created or changed.

Otherwise it finishes **`BLOCKED`** (a Level 2 question, missing access or tooling) or **`INCOMPLETE`** (evidence missing).

**Phase 01 done** (plan 01 §01.6) additionally needs, outside the executor's authority: the owner pushes; the workflow passes on GitHub (plan 01 line 71); an independent review accepts the implementation.

These verdicts are for the future implementation, not for the session that drafted this contract.

## 12. Sources and unresolved matters

**Basis:** commit `091917ff5b256d5685ae30df3d202962188a1b12`, verified with plain `sha256sum -c` (10 of 10 OK) on 2026-12-10:

```text
ffa66697b1b82dbd75ad2fd82142cd4a02974c780a161d86b2c3e5c330b0c5a2  README.md
ba37a469af03a455c1fac2b691142f64f4064dafbfd1d0d715ca3ff5919afb18  docs/prd.md
2828c69c04f61f28430bc7dbd2bb9422fb5ebd84b34fc523425a7898e85adce9  docs/implementation-plan/00-implementation-overview.md
6a7e0b919036df8f4d59d63ef16757770ad413d933376cdb32e1abb1c75cb3f8  docs/implementation-plan/01-rules-core.md
b6275f3f7e5b66319f8d198aee88ef84caa11ab407c43161d0eb68c9ec89278e  docs/implementation-plan/02-persistence-and-level-store.md
61406913a0b13aa21d54a071fd12eb74303e02214e83a4b1028253fde0f6bcd6  docs/implementation-plan/03-http-api.md
bec15416dece9d04442c01f5388aa754b04e3a7092fb7c703f4df03b03badeb4  docs/implementation-plan/04-web-app-shell.md
04603a1c3e1cd1092950b22a4226d455fe0b24379c4b13a171489db5cf4c11c6  docs/implementation-plan/05-play-experience.md
173fcaa886d070b21df3c1140ab2fff8778235fcaeebefbf2c6288fc49c93e28  docs/implementation-plan/06-level-content.md
1c8251015e358f30f13adffa9858b79c8d064697e13e27b655f740259b563bea  docs/implementation-plan/07-packaging-and-launch-readiness.md
```

Also used: `.gitignore` (line 15 `*.out`); the 002 scope-readiness handoff (§3.2, §5, §6; a working document kept outside this repository); the owner's global agent instructions, `AGENTS.md`, also kept outside this repository (SHA-256 `e5a3858f…744a`).

**Unresolved:**
- **DR-01** is no longer open: **decided** by the owner on 2026-12-10, option (a) square grids only, "for now" (Appendix C), and recorded in `docs/prd.md` as **D-16**. Relaxing to (b) would be a separate owner decision.
- **G-05** (open, non-blocking): the 200-step limit. Kept as one constant.
- **Independent review** of the D-14/D-15 PRD wording (002 handoff §6.3) is done: the independent draft-specification review (round 1, 2026-12-10) found it coherent with FR-09 and the pathway table, given start ≠ goal (R-L2h).

**Known source discrepancies (reported, not edited):** plan 00 line 10 (stale toolchain; omits `.gitignore`/`LICENSE`); `prd.md` line 11 "PD-001–006" is defined nowhere; `prd.md` line 173 "Search for a valid solution" is superseded by D-08; plan 02 line 62 `order` vs PRD line 116 `position`.

---

## Appendix A — Disposition of the 002 handoff §6.1 items

| Item | Disposition | Where |
| --- | --- | --- |
| F-03 step definition; 201st step in the trace; one constant | **Fixed:** a step is an executed primitive; `repeat` is not a step; the 201st primitive is not executed and has no entry (200 entries on `step_limit`); `MaxSteps = 200` | R-I1, R-I2, V-8 |
| F-04 block pointer in each trace entry | **Fixed:** `block` path of zero-based indices; frozen by the golden files | R-I7, R-E2, V-5, V-11 |
| F-05 program JSON form; strict; nesting bounded while parsing | **Fixed** | §3.2, R-P1, R-P2, V-3 |
| F-06 `levels.position` | **Deferred** to Phase 02/06 with reason; not in schema v1; adding it later is a `schema_version` change | §3.1, §5 |
| F-07 `version` vs schema version; duplicate (id, version) | **Fixed:** `schema_version` = 1 (format), `version` ≥ 1 (content); duplicate fails both files | R-L2a, R-L2c, R-V4, V-13 |
| F-08 no clock; deterministic budget; skip without star target | **Fixed:** deterministic budget constant; optional wall-clock cap in the CLI only, never failing; no search without a star target | R-V2, R-V3, V-15 |
| F-09 committed golden files, not `*.out` | **Fixed:** `*.golden.json`, byte comparison | R-E3, ADR 0001 §3.5, V-11 |
| F-10 CI split; `contents: read`; pinned actions; GitHub run needs owner push | **Fixed** in ADR 0001 §3.4; green run is an owner step | §11, V-17 |
| F-11 empty repeat body; empty program; Explorer nesting; non-square grids | **Fixed:** empty program and empty body valid (PRD-literal, no added rule); Explorer `nesting_allowed` must be false. **Non-square: DR-01 decided** (owner, 2026-12-10): square only, option (a); PRD D-16 | R-P7, R-L2k, R-L2e |
| F-12 no star target, no star | **Fixed:** literal FR-11; display advice to 04/06 | R-S3 |
| D-14/D-15 consequences | **Fixed:** the trace ends at the landing entry; the star counts the whole program as written; position unchanged on `hit_wall`; walls unique, inside the grid, not on start/goal | R-I3, R-S2, R-L2f, R-L2g |

## Appendix B — Decision fidelity

| Decision | Affirmative rules | Negative rules | ADR 0001 | This contract | Evidence |
| --- | --- | --- | --- | --- | --- |
| D-03 | Levels are versioned JSON files in the repository; CI validates them and checks solvability | Import and drift guard are not built here | §2, §3.4 | §3.1, §3.9, §5 | V-1, V-13, V-17 |
| D-04 | Levels carry a content `version` | Progress rules (never take away a solve/star; compare within one version) are not built here | — | R-L2c, §5 | V-1 |
| D-07 | Every block counts once; `repeat` counts as one in addition to its body; depth at most 2; one rule for editor and server | No other counting rule; no depth 3 | §2 (reference) | R-P2, R-P5, R-S2 | V-3, V-4 |
| D-08 | Each level has a reference solution; CI replays it; it must reach the goal within max length and meet the star target when there is one | The search **only warns**; the solution is **never** sent to the client | §2, §3.4 | §3.7, §3.8 | V-12–V-15 |
| D-13 | GitHub Actions on the project repository from the first delivery | No secrets or write permissions (Level 2) | §3.4 | §4 item 5 | V-17, V-19 |
| D-14 | `reached_goal` as soon as a `move` lands on the goal; later blocks do not run | `ended_short` only if the program **never** landed on the goal | — | R-I3, R-I5, R-S2 | V-6 |
| D-15 | A wall is a blocked cell; a `move` into it ends `hit_wall` | **Not** a line between cells; start and goal **cannot** be walls | — | R-L2f, R-L2g, R-I3 | V-2, V-7 |
| D-16 | Every grid is square (`width = height`) within the pathway range | **No** non-square grid; relaxing it needs a new owner decision | — | R-L2e | V-1 |

## Appendix C — Decision request DR-01 (Level 2) — DECIDED

- **Category:** product-visible content rule not settled by the PRD.
- **Question:** may a level's grid be non-square (for example 5×6 for Explorer, 6×8 for Builder), or must every grid be square?
- **Evidence:** the pathway table gives "5×5 to 6×6" and "6×6 to 8×8" (`prd.md` line 39). It can be read as square sizes only, or as each side within the range. Plan 01 line 87 repeats the ranges without settling it. 002 handoff F-11 raised it.
- **Options:**
  - (a) Square only: `width = height`, within the pathway range.
  - (b) Each side independently within the pathway range.
- **Recommendation:** (a) for now. A level valid under (a) is valid under both readings, so nothing built now can violate the PRD. The schema already has `width` and `height`, so moving to (b) later is a one-rule relaxation with no format change.
- **If deferred (history, superseded by the decision below):** the square rule R-L2e was to apply in the meantime.
- **Decision:** option (a), square grids only: `width = height`, within the pathway range (Explorer 5–6, Builder 6–8). Provenance: owner, main session, 2026-12-10. The owner said "for now": relaxing to (b) later is possible only as a separate owner decision (Level 2, §10). The owner then had it recorded in `docs/prd.md` as **D-16** (same day). R-L2e is unchanged.
- **Independent work still possible:** all of it.
