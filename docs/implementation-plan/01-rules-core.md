# 01. Rules Core

**Phase boundary:** PROPOSED.
**Authority:** This file is a roadmap phase, not an approved implementation task contract.
**Source requirements:** PRD rev 20 — Goals (solvable, deterministic), FR-04, FR-06 (validation and solvability logic), FR-07, FR-08 (interpreter), FR-09, FR-11 (star computation), NFR-01, NFR-07 (interpreter tests); PRD suggested chunks 1–3.
**Decision gaps:** G-03 block counting and nesting depth; G-04 solvability method; G-05 step limit (non-blocking). G-08 affects only where the solvability check runs later, not this phase.

## 01.1 Goal

A pure Go library, with no HTTP or database, that owns every game rule.

Target outcome:

```text
level JSON -> validate -> program AST -> interpret -> trace + one outcome + star
                       -> solvability check proves a solution exists
```

## 01.2 Estimate

```text
4.5–8 engineer-days
27–48 focused hours
```

## 01.3 Scope

Included:

* Go module and project layout for the backend, with lint and test commands.
* Level model, schema version field and validation with clear, specific errors.
* Program model (block AST), program validation against a level, interpreter, trace, outcomes, star rule.
* Solvability checker and a command-line entry point that checks a set of level definitions.
* Table-driven tests for every outcome and golden tests for determinism.

Excluded:

* Storage of levels or progress (Phase 02), HTTP (Phase 03), any UI.
* Real level content beyond test fixtures (Phase 06).
* CI provider wiring (Phase 07).

## 01.4 Assumptions

- [ ] Grid coordinates, directions and step semantics can be fixed in the spec without owner input (e.g. origin top-left, `move` attempts one cell forward).
- [ ] A step is one executed primitive block (`move`, `turn_left`, `turn_right`); `repeat` itself is not a step. To be confirmed in the spec.
- [ ] Walls block movement between or into cells as the spec defines; the PRD only says "walls".
- [ ] The goal check happens after each `move`, so a run ends `reached_goal` as soon as the character reaches the goal. To be confirmed.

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

Done when:

- [ ] A fresh clone builds and runs an empty test suite with the documented commands.

### Step 2 - Level model and validation

Estimate:

```text
1–1.5 engineer-days
6–9 hours
```

Tasks:

- [ ] Define the level type: id, version, pathway, grid size, walls, start position and direction, goal, allowed blocks, nesting allowed, max program length, optional star target.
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
- [ ] Validate a program against a level: only allowed blocks, nesting only if allowed, maximum depth (G-03), block count within max length using the agreed counting rule (G-03).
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
1.5–3 engineer-days
9–18 hours
```

Tasks:

- [ ] Implement the agreed method (G-04): bounded search over programs within the level's max length and allowed blocks, and/or verification of a reference solution stored with the level.
- [ ] Report, per level, solvable or not, a witness program when found, and whether the star target is reachable.
- [ ] Add a command-line entry point that checks a set of level definitions and exits non-zero on any failure.
- [ ] Bound the checker's run time per level and report a timeout as a failure, not as solvable.

Done when:

- [ ] Fixtures include a solvable level, an unsolvable level, and a level whose star target is unreachable; each is reported correctly.
- [ ] The checker's witness programs replay through the interpreter to `reached_goal`.

## 01.6 Phase Definition of Done

This phase is done when:

- [ ] The rules library has no imports of network, database or clock packages.
- [ ] Every FR-09 outcome, nested repeat and the step limit are covered by passing tests (PRD DoD item 2).
- [ ] Determinism golden tests pass (NFR-01).
- [ ] The solvability command passes on valid fixtures and fails on invalid or unsolvable ones.
- [ ] G-03 and G-04 are written down in the approved spec for this phase.

## 01.7 Risks

| Risk | Mitigation |
| ---- | ---------- |
| Exhaustive search over programs with nested repeat grows fast at 20 blocks | Search over a bounded depth, prune by state, or require a reference solution per level (G-04) |
| Ambiguous block counting gives different star results in client and server | Fix the rule in the spec; the server is the only judge, the client shows server counts |
| Hidden non-determinism (map order, float maths) | Ordered data structures, integer coordinates, golden tests |
| Rule details decided ad hoc by the implementing agent | List them in the spec and stop on any unlisted rule |

## 01.8 Proposed Requirement Coverage and Handoff

| Requirement / AC source | Proposed phase responsibility | Existing accepted behavior / justified deferral | Risk or unapproved decision |
| --- | --- | --- | --- |
| FR-04 | Level type, parsing, versioning, validation | — | Wall model not defined in PRD |
| FR-06 | Validation and solvability logic | Enforcement at import moves to 02 | G-01, G-04 |
| FR-07 | AST and program validation | Editor UI in 05 | G-03 |
| FR-08 | Interpreter and trace | HTTP in 03 | — |
| FR-09 | All five outcomes | — | G-05 |
| FR-11 | Star computation | Saving in 02/03 | G-03 |
| NFR-01 | Canonical trace encoding, golden tests | — | — |
| NFR-07 | Interpreter tests; solvability command | CI wiring in 07 | G-08 |

A scope-ready verdict and a separately approved task contract are still required before implementation.
