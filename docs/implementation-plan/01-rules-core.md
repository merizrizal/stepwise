# 01. Rules Core

**Phase boundary:** PROPOSED.
**Authority:** This file is a roadmap phase, not an approved implementation task contract.
**Source requirements:** PRD v0.2 (`docs/prd.md`) — Goals (solvable, deterministic), FR-04, FR-06 (validation and solvability logic), FR-07, FR-08 (interpreter), FR-09, FR-11 (star computation), NFR-01, NFR-07 (interpreter tests); PRD suggested chunks 1–3.
**Decisions applied:** D-07 block counting and nesting depth (G-03); D-08 reference-solution proof (G-04); D-03 level definitions as JSON in the repository; D-13 GitHub Actions CI from this phase (G-08); D-14 goal check on landing; D-15 walls as blocked cells.
**Decision gaps:** G-05 step limit (non-blocking).

## 01.1 Goal

A pure Go library, with no HTTP or database, that owns every game rule.

Target outcome:

```text
level JSON -> validate -> program AST -> interpret -> trace + one outcome + star
                       -> solvability check proves a solution exists
```

## 01.2 Estimate

```text
4–7 engineer-days
24–42 focused hours
```

## 01.3 Scope

Included:

* Go module and project layout for the backend, with lint and test commands.
* Level model, schema version field and validation with clear, specific errors.
* Program model (block AST), program validation against a level, interpreter, trace, outcomes, star rule.
* Solvability checker (reference-solution replay plus an advisory search) and a command-line entry point that checks a set of level definitions.
* Table-driven tests for every outcome and golden tests for determinism.
* Minimal GitHub Actions workflow: Go vet, tests and the level checker on every push (D-13).

Excluded:

* Storage of levels or progress, and the import command (Phase 02), HTTP (Phase 03), any UI.
* Real level content beyond test fixtures (Phase 06).
* Frontend CI jobs (Phase 04) and the Docker build in CI (Phase 07).

## 01.4 Assumptions

- [ ] Grid coordinates, directions and step semantics can be fixed in the spec without owner input (e.g. origin top-left, `move` attempts one cell forward).
- [ ] A step is one executed primitive block (`move`, `turn_left`, `turn_right`); `repeat` itself is not a step. To be confirmed in the spec.
- [ ] Walls are blocked cells (D-15): a `move` into a wall cell ends the run with `hit_wall`, and the start and goal cannot be wall cells.
- [ ] The goal check happens after each `move`, so a run ends `reached_goal` as soon as the character lands on the goal and the remaining blocks do not run (D-14).
- [ ] Block counting is fixed by D-07: every block counts once, `repeat` counts as one block in addition to its body, so `repeat 3 { move, turn_left }` is 3 blocks; nesting depth at most 2.

## 01.5 Ordered Tasks

### Step 1 - Backend scaffold

Estimate:

```text
0.5–1 engineer-day
3–6 hours
```

Tasks:

- [ ] Create the Go module and a package layout that keeps rules free of I/O.
- [ ] Add one documented command each for build, test, vet/lint and format check.
- [ ] Add a GitHub Actions workflow that runs vet, tests and (once Step 4 exists) the level checker on every push (D-13).

Done when:

- [ ] A fresh clone builds and runs an empty test suite with the documented commands, and the workflow passes on GitHub.

### Step 2 - Level model and validation

Estimate:

```text
1–1.5 engineer-days
6–9 hours
```

Tasks:

- [ ] Define the level type: id, version, pathway, grid size, walls, start position and direction, goal, allowed blocks, nesting allowed, max program length, optional star target, reference solution (D-08).
- [ ] Provide a client-facing form of the level that leaves out the reference solution.
- [ ] Parse level JSON strictly (unknown fields rejected) and record the schema version.
- [ ] Validate: grid within pathway bounds (Explorer 5×5–6×6, Builder 6×6–8×8), start and goal inside the grid and not on walls, start ≠ goal, allowed blocks valid for the pathway, max length within pathway cap (12 / 20), star target ≤ max length.
- [ ] Return all validation errors with field paths, not just the first.

Done when:

- [ ] Table-driven tests cover one valid level per pathway and each invalid case above.

### Step 3 - Program model and interpreter

Estimate:

```text
1.5–2.5 engineer-days
9–15 hours
```

Tasks:

- [ ] Define the program AST: `move`, `turn_left`, `turn_right`, `repeat(n){…}` with n 2–9.
- [ ] Validate a program against a level: only allowed blocks, nesting only if allowed, maximum depth 2, block count within max length using the D-07 counting rule.
- [ ] Interpret with a step counter; produce a trace entry per step with position, direction and event.
- [ ] Ensure exactly one outcome: `reached_goal`, `hit_wall`, `left_grid`, `ended_short`, `step_limit` (> 200 steps).
- [ ] Compute the star: reached goal and block count ≤ star target.
- [ ] Define the trace's canonical JSON encoding so output is byte-stable.

Done when:

- [ ] Table-driven tests cover every outcome, nested repeat, the step-limit boundary (200 vs 201), invalid programs, and the star rule at, above and without a target.
- [ ] A golden test shows the same level version and program produce byte-identical trace JSON across repeated runs.

### Step 4 - Solvability checker

Estimate:

```text
1–2 engineer-days
6–12 hours
```

Tasks:

- [ ] Replay each level's reference solution through the interpreter (D-08). Fail the level if the solution is invalid for the level, does not reach `reached_goal`, exceeds the max program length, or exceeds the star target when the level has one.
- [ ] Add a time-limited advisory search for programs shorter than the star target; report any found as a warning, never as a failure.
- [ ] Add a command-line entry point that checks a set of level definitions, exits non-zero on any failure, and prints warnings separately.

Done when:

- [ ] Fixtures include a level with a correct solution, a level whose solution fails, a level whose solution exceeds the star target, and a level whose star target can be beaten; each is reported correctly (pass, fail, fail, warn).

## 01.6 Phase Definition of Done

This phase is done when:

- [ ] The rules library has no imports of network, database or clock packages.
- [ ] Every FR-09 outcome, nested repeat and the step limit are covered by passing tests (PRD DoD item 2).
- [ ] Determinism golden tests pass (NFR-01).
- [ ] The solvability command passes on valid fixtures and fails on invalid or unsolvable ones.
- [ ] The GitHub Actions workflow runs vet, tests and the level checker on every push.
- [ ] D-07 and D-08 are written into the approved spec for this phase.

## 01.7 Risks

| Risk | Mitigation |
| ---- | ---------- |
| A reference solution is wrong or the star target is too easy | Replay in CI fails wrong solutions; the advisory search warns about easy stars |
| Block counting differs between client and server | One rule (D-07) with shared test cases; the server is the only judge |
| Hidden non-determinism (map order, float maths) | Ordered data structures, integer coordinates, golden tests |
| Rule details decided ad hoc by the implementing agent | List them in the spec and stop on any unlisted rule |

## 01.8 Proposed Requirement Coverage and Handoff

| Requirement / AC source | Proposed phase responsibility | Existing accepted behavior / justified deferral | Risk or unapproved decision |
| --- | --- | --- | --- |
| FR-04 | Level type with reference solution, parsing, versioning, validation | — | D-15 wall model |
| FR-06 | Validation and solvability logic; CI check | Import and drift guard in 02 | D-03, D-08 |
| FR-07 | AST and program validation | Editor UI in 05 | D-07 |
| FR-08 | Interpreter and trace | HTTP in 03 | — |
| FR-09 | All five outcomes | — | G-05 |
| FR-11 | Star computation | Saving in 02/03 | D-07 |
| NFR-01 | Canonical trace encoding, golden tests | — | — |
| NFR-07 | Interpreter tests; solvability command; minimal CI | Frontend CI in 04, Docker build in 07 | D-13 |

A scope-ready verdict and a separately approved task contract are still required before implementation.
