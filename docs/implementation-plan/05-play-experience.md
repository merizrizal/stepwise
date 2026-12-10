# 05. Play Experience

**Phase boundary:** PROPOSED.
**Authority:** This file is a roadmap phase, not an approved implementation task contract.
**Source requirements:** PRD v0.2 (`docs/prd.md`) — Users and pathways table (labels, program length, code preview, feedback, reading load), core loop, FR-07 (editor), FR-10, FR-11 (display), FR-12 (display), NFR-03, NFR-04; PRD suggested chunks 7–8.
**Decisions applied:** D-07 (block counting and nesting depth; the editor's counter must match the server).
**Decision gaps:** None blocking.

## 05.1 Goal

The play screen: a child builds a program from blocks, presses Run, and watches the server's trace play out with the right feedback for their age group.

Target outcome:

```text
level opens -> drag blocks (repeat, nested where allowed) -> Run
  -> server trace animated step by step -> success + star, or failure + hint -> retry
```

## 05.2 Estimate

```text
5–8 engineer-days
30–48 focused hours
```

## 05.3 Scope

Included:

* Grid board rendering for 5×5 to 8×8 with walls, start, goal and character.
* Trace playback with play, pause/stop and reset.
* Block editor: palette limited to allowed blocks, drag and drop with touch and mouse, `repeat` with a count 2–9, nested repeat where allowed, block counter against the max length.
* Builder's read-only code preview.
* Failure feedback per pathway: Explorer picture hint; Builder failing step plus one-line hint. Success screen with star and next level.

Excluded:

* Hint and level text content (Phase 06). Sound and music (out of scope). Read-aloud audio (later).

## 05.4 Assumptions

- [ ] A drag-and-drop library with touch support is acceptable (proposed: dnd-kit); a tap-to-add fallback may also be needed for small hands.
- [ ] The animation speed is fixed for the MVP.
- [ ] The editor never decides validity on its own; it mirrors limits for guidance, and the server's validation error is final.

## 05.5 Ordered Tasks

### Step 1 - Board and trace playback

Estimate:

```text
1.5–2.5 engineer-days
9–15 hours
```

Tasks:

- [ ] Render the grid, walls, start, goal and character from the level definition.
- [ ] Play a server trace step by step, including the terminal event for each outcome.
- [ ] Show each outcome with a shape or icon as well as colour (NFR-04).

Done when:

- [ ] Recorded traces for all five outcomes play correctly in a component test.

### Step 2 - Block editor

Estimate:

```text
2–3.5 engineer-days
12–21 hours
```

Tasks:

- [ ] Palette shows only the level's allowed blocks, with Explorer icon-only and Builder icon-plus-word labels.
- [ ] Drag, drop, reorder and remove blocks with touch and mouse; set a repeat count 2–9.
- [ ] Allow nesting only when the level allows it, up to depth 2 (D-07).
- [ ] Show a block counter using the D-07 rule (every block counts once, `repeat` counts as one) and stop adding at the max length.
- [ ] Builder only: read-only code preview, e.g. `repeat 3 { move() }`.

Done when:

- [ ] Editor tests cover nesting rules, the length cap and the code preview text.

### Step 3 - Run, feedback and success

Estimate:

```text
1.5–2 engineer-days
9–12 hours
```

Tasks:

- [ ] Send the program to `POST /runs`, then animate the returned trace.
- [ ] On failure, show the hint for the outcome and pathway; Builder also highlights the failing step.
- [ ] On success, show the star result and a button to the next level; the level map reflects the new state.
- [ ] Show a friendly, non-technical message on network or validation errors.

Done when:

- [ ] A child can solve level 1, fail a level and see the correct hint, and continue to the next level in both pathways.

## 05.6 Phase Definition of Done

This phase is done when:

- [ ] The client never computes an outcome or star; it only displays the server's (FR-10).
- [ ] The full play loop works on a 10-inch tablet with touch and on a laptop with a mouse (NFR-03).
- [ ] Explorer play needs no reading; Builder hints are short sentences.

## 05.7 Risks

| Risk | Mitigation |
| ---- | ---------- |
| Drag and drop of nested blocks is hard for 6-year-olds on tablets | Large targets, tap-to-add fallback, early informal testing |
| Counter in the editor disagrees with the server's block count | One documented counting rule (D-07), shared test cases |
| Animation timing bugs hide the real outcome | Drive playback only from trace entries; test with recorded traces |

## 05.8 Proposed Requirement Coverage and Handoff

| Requirement / AC source | Proposed phase responsibility | Existing accepted behavior / justified deferral | Risk or unapproved decision |
| --- | --- | --- | --- |
| Pathway table | Labels, length caps, preview, feedback styles | — | — |
| FR-07 | Editor for the block set | Rules in 01 | D-07 |
| FR-10 | Trace playback only | — | — |
| FR-11, FR-12 | Star and hint display | Text in 06 | — |
| NFR-03, NFR-04 | Touch, mouse, non-colour cues | Final check in 07 | — |

A scope-ready verdict and a separately approved task contract are still required before implementation.
