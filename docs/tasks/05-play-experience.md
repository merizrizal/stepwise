# Task 05 — Play Experience (Board, Block Editor, Run, Playback, Hints, Success)

**Status:** **Approved by the product owner on 2026-12-27** ("I approve ADR 0005 and the Phase 05 task contract with the corrections P5-S2-01 to P5-S2-05 as worded in the report, I accept P5-V1 to P5-V25"), together with `docs/adr/0005-play-screen-editing-playback-and-program-state.md`, after two independent reviews. The approval covers every item marked `PROPOSED` or `PROPOSED (Level 1)`, the decisions P5-DR-1 and P5-Q1 to P5-Q7, and P5-V1 to P5-V25 as written in §12. Labels such as `REPORTED`, "draft" and "proposed", and statements that something is not reviewed or accepted yet, describe the time of writing. Review history: rev 1 had an independent draft review (2026-12-27: `CHANGES_REQUESTED`, 2 blocking and 10 non-blocking findings, P5-S1-01 to P5-S1-12). A second independent review of rev 2 on the same day found them resolved (`DRAFT_SPEC_READY`, 5 new non-blocking findings, P5-S2-01 to P5-S2-05). Rev 3 makes only those corrections, in the reviewer's wording, and has not been reviewed separately. Approval alone authorizes no implementation. Next gates, none of them automatic: a commit of the approved text, a single implementation plan, preflight, and a separately authorized implementation.
**Revision:** rev 3 (2026-12-27): the owner's approval, and the corrections of the second draft review (report `151-phase-05-draft-spec-re-review-report.md`, kept outside this repository): P5-S2-01 (GR-R5, V-7), P5-S2-02 (GR-S5, V-6, V-10), P5-S2-03 (GR-R4), P5-S2-04 (P5-V5, P5-V6, P5-V15, P5-V23) and P5-S2-05 (GR-K4, GR-R4, P5-V25, status line). Rev 2 (2026-12-27): answers to the draft review of rev 1 (report `149-phase-05-draft-spec-review-report.md`, kept outside this repository; findings P5-S1-01 to P5-S1-12), listed in Appendix D. New rules GR-R6, GR-A10, GR-F6, GR-S7 and GR-C5; new entries P5-V9 to P5-V25 in §12. Rev 1 (2026-12-27): first draft.
**Delivery:** Phase 05 of the proposed roadmap (`docs/implementation-plan/05-play-experience.md`). This bounded capability only.
**Product source:** Stepwise — MVP PRD v0.2 (`docs/prd.md`), D-01 to D-24.
**Scope verdict in force:** Phase 05 `SCOPE_READY` (scope-readiness review, round 2, 2026-12-27), bound to commit `8dbad2ca2dc17af4ab9829a9b051b28e3b004614`. Round 2 ran in the same session as round 1, and this draft was written there too, so neither is **independent**. The verdict allows only the writing of this contract. It is not an approval.
**Architecture:** ADR 0001 to 0004 (approved) and ADR 0005 (draft, to be approved together with this contract).
**Required previous work:** Phases 01 to 04 (accepted and merged at the basis commit).

Labels: `DOCUMENTED`, `OBSERVED`, `REPORTED` (an owner decision relayed from a session message, not yet approved in a repository file), `INFERRED`, `PROPOSED (Level 1)` (this contract's engineering choice, approved with it), `UNVERIFIED`. Rule IDs `GR-…` ("game rules" of the screen) are introduced by this contract so that the verification matrix is traceable; they are not PRD identifiers. Nothing was installed, built or tested to write this document.

---

## 1. Objective and observable outcomes

A child opens a level, builds a program from blocks by tapping, runs it, watches the server's trace, and then sees success or a hint and goes on.

```text
level map -> tap an open level -> GET level -> board and editor
  -> tap blocks together -> Run -> POST run -> the character walks the trace, step by step
  -> goal: success, star if earned -> next level, or the map
  -> no goal: hint -> change the program -> Run again
```

Observable results when done:

1. A new player gets from opening the app to a solved first level without sign-up, in both pathways (PRD "done" item 4; with test levels).
2. A program can be built and changed completely by single taps, by mouse and by keyboard. Nothing needs a drag (P5-DR-1, WR-A3).
3. The editor's counter equals the block count of the server (D-07).
4. What the board shows comes only from the level and the trace. The app decides no outcome and no star (FR-10).
5. Each of the four failures has its own hint for each pathway. Explorer needs no reading (FR-12).
6. Progress made by playing is on the map, survives a reload and comes back with a recovery code (PRD "done" item 5).
7. No new package, no Go change, nothing new in the browser's storage.

## 2. Prerequisites and accepted interfaces

- **Baseline:** commit `8dbad2ca2dc17af4ab9829a9b051b28e3b004614`, tree `cb6ed4cfe63fd08c0015988b624805f0d93493cb`, clean (`OBSERVED`). Earlier evidence on the same tree, not run again here (`REPORTED`): 681 unit tests, 15 build checks and 515 browser tests pass; 2089 Go pass lines, 0 fail, 2 skipped.
- **Hook of the shell** (`OBSERVED`): `tapLevel` in `web/src/screens/level-map.ts` calls `place.openLevel({ id, version, position, pathway })`. The screen `level` shows `LevelPlaceholderScreen`. Its way back is the map.
- **API used** (`internal/api`, `OBSERVED`):

  | Call | Bearer | Success | Refusals |
  | --- | --- | --- | --- |
  | `GET /api/v1/levels/{id}` | yes | `200` with `schema_version`, `id`, `version`, `pathway`, `grid` {`width`,`height`}, `walls` [{`x`,`y`}], `start` {`x`,`y`,`direction`}, `goal` {`x`,`y`}, `allowed_blocks`, `nesting_allowed`, `max_blocks`, and `star_target` only when there is one | `401`; `404 unknown_level` |
  | `POST /api/v1/runs`, body `{"level_id","level_version","program":{"blocks":[…]}}` | yes | `200` with `outcome`, `star`, `block_count`, `steps` [{`step`,`block`,`event`,`position`,`direction`}] | `401`; `429 rate_limited` with `limit` `run_ip` or `run_player`; `413`, `415`, `400`; `422 invalid_program`; `404 unknown_level`; `409 level_version_outdated`; `403 level_locked` |
  | `GET /api/v1/pathways/{pathway}/levels` | yes | as in task 04 §2 | as in task 04 §2 |

  Every call can also end in a `500`, no answer, or an answer that is not from the API.
- **What the API tells and does not tell** (`OBSERVED`):
  - The level read always gives the latest version, also for a locked level. It has no title and no solution.
  - `hit_wall` and `left_grid` leave the position unchanged. `ended_short` and `step_limit` have no event of their own. An empty program gives `ended_short` with no steps. `step_limit` has exactly 200 steps.
  - The trace does not say which round of a `repeat` runs.
  - Only `reached_goal` is saved, before the answer is written.
  - The run answer does not name the next level.
- **Limits:** 20 runs at once for a player, then one a second; 300 at once for an address, then 25 a second (`internal/limit/limiters.go`).
- **How long a run can be** (`INFERRED` by arithmetic): without nesting at most 99 steps for Explorer (12 blocks) and 171 for Builder (20 blocks). `step_limit` can therefore happen only on a Builder level with nesting.
- **Preserved without change:** every Go file, `go.mod`, `go.sum`, `web/package.json`, `web/package-lock.json`, the storage format, ADRs 0001 to 0004, tasks 01 to 04 and the `go` job of CI.
- **Consumers (not built here):** Phase 06 (levels, final hints), Phase 07 (serving, device and privacy checks, play tests).

## 3. Authoritative product rules and the rules this contract fixes

Approved product rules are quoted with their PRD IDs. Rules fixed here are `PROPOSED (Level 1)` unless a source is cited. The decisions P5-DR-1 and P5-Q1 to P5-Q7 are `REPORTED` until the owner approves this contract; Appendix A quotes them. Appendix B is the decision-fidelity table.

**The general rules of task 04 hold for the play screen in every state:** WR-A1 to WR-A9, WR-C1 to WR-C8, WR-L1, WR-L2, WR-L7, WR-W5, WR-W6, WR-K1 and WR-P5. They are not repeated, only extended where §3.12 says so.

"Picture" means bundled art with a meaning. "Refused by the editor" means that nothing changes and no request is sent. A control "rests" when there is nothing to do with it: a tap does nothing, and it shows this, not by colour alone (as `isOff` of `Control` in `web/src/app/controls.tsx` does, `OBSERVED`).

### 3.1 Opening a level (FR-04, FR-05, WR-M6)

- **GR-O1 One reading.** Each visit of the screen reads the level once. While it reads, a waiting sign is shown and no older level.
- **GR-O2 The answer is the level.** Grid, walls, start, goal, allowed blocks, nesting, longest program and star target come from this answer, and **a run names its `version`**, not the one from the map (P5-R1-07).
- **GR-O3 What is shown.** The level's number (`position` of the list), the board, the editor and Run. No title, because the level has none.
- **GR-O4 Reading fails.** After a lost or unexpected answer the app says that it did not work and offers another try. After `404 unknown_level` it says that this level is not there any more and offers the way to the map, not another try.

### 3.2 Board (D-15, D-16, NFR-04)

- **GR-B1 Content.** Every cell of the grid, the walls as blocked cells, the start, the goal and the character. (0, 0) is the top left cell, `x` grows to the right and `y` downwards (task 01 R-G1). Grids from 5 by 5 to 8 by 8 fit the sizes of WR-A6.
- **GR-B2 Shapes.** Wall, goal, start and character differ by shape, not by colour alone. The four directions of the character can be told apart in a grey picture.
- **GR-B3 No control.** The board cannot be tapped, so its cells may be smaller than 48.
- **GR-B4 Name.** The board has a text alternative from the translation file. It does not describe the way of the character. This is a stated limit (proposed, P5-V17).

### 3.3 Editor (FR-07, D-07, P5-DR-1)

- **GR-E1 Palette.** Exactly the level's `allowed_blocks`. Explorer: icons only. Builder: icon and a short word. Every block has an accessible name in both pathways.
- **GR-E2 Adding.** One tap on a palette block puts it at the insertion place, which is always visible.
- **GR-E3 Every place can be reached.** By single taps, and by keyboard, a child can insert before, between and after blocks and inside a `repeat`, also an empty one; select a block; move it earlier or later; take it into and out of a `repeat`; and remove it.
- **GR-E4 No drag.** A drag moves no block, and nothing asks for one (P5-DR-1).
- **GR-E5 Count of a repeat.** From 2 to 9, changed by buttons. There is no number field, slider or list (WR-A7). A new `repeat` starts with 2.
- **GR-E6 Nesting.** Where `nesting_allowed` is false, a `repeat` cannot be put into a `repeat`, neither by adding nor by moving. Where it is true, at most two are inside each other.
- **GR-E7 Counter.** It shows the number of blocks and the level's `max_blocks` as numerals. Each block counts once, and a `repeat` counts as one besides its content (D-07).
- **GR-E8 At the longest program** the editor refuses to add a block. Moving, removing and changing a count still work.
- **GR-E9 Every refusal of the editor is answered** with a picture, and for Builder also with words. It is not shown by colour alone. A refusal is a tap that would break a rule of the level (GR-E6, GR-E8). A control that has nothing to do is no refusal: it rests. Examples are "move earlier" where there is no earlier place, "move later" where there is no later one, "fewer" at 2 and "more" at 9.
- **GR-E10 Removing a repeat** leaves its content in its place, so one tap never takes away more than one block.
- **GR-E11 Empty is allowed.** An empty program and an empty `repeat` can be run (task 01 R-P7). Run is not switched off for them.
- **GR-E12 No judgement.** The editor never says whether a program will reach the goal or earn a star.
- **GR-E13 When it rests.** While a run waits for its answer and until the result of the playback is shown, the program can be seen but not changed. The same holds while the playback is repeated (GR-A10). A run of an earlier visit does not hold the program (GR-R6).

### 3.4 Code preview (Users and pathways, P5-Q5)

- **GR-V1 Builder only.** A read-only text that follows every change of the program. It is no editable element. Explorer has none.
- **GR-V2 Exact text.** With every run of white space read as one space, the text is the statements in order, separated by one space:

  | Block | Text |
  | --- | --- |
  | `move` | `move()` |
  | `turn_left` | `turn_left()` |
  | `turn_right` | `turn_right()` |
  | `repeat` | `repeat 3 { move() turn_left() }`, and `repeat 2 { }` when empty |

  An empty program gives no statement. Line breaks and indentation are Level 1.
- **GR-V3 Same words in both languages.** The four code words stand in the translation file, each with the same text twice (WR-L1). They are not translated.

### 3.5 Run (FR-08, FR-10, NFR-05)

- **GR-R1 One tap, one run.** A tap on Run sends the program as it is shown, once. Until the answer has come, Run does nothing more and shows that it waits.
- **GR-R2 Never by itself.** No run is sent by opening, reloading, returning, a timer or a change of the program (WR-C4).
- **GR-R3 The result comes last.** The app shows and announces no outcome, star or hint before the last step was shown or the child skipped to the end.
- **GR-R4 Refused or lost.** As in the table of §7. The program always stays. The app offers another try only where another try can help (P5-R1-08). One exception is proposed (P5-V25): the general text of `422` and the other codes of its row in §7 ends with "You can try again". It stays, because the editor builds only programs that fit the level, and a correct app causes none of them. After `403`, `404` and `409` Run rests in this visit, because the same run would be refused again. After `409` it works again when the level has been read again.
- **GR-R5 Limit.** After `429 rate_limited`, with either limit, the app shows with a picture that the child has to wait, and Run works again when `Retry-After` has passed (WR-C7). Editing goes on meanwhile. The wait belongs to Run on this page, as the waits of creation and recovery do (`web/src/app/adding.ts`, `OBSERVED`): it holds on every level and for every player who is opened on this page, because `run_ip` limits the address and WR-C7 forbids sending before the time has passed. It also begins when the `429` comes after the child has left. While it holds, Run shows the waiting sign wherever a play screen is open, also in a new visit and for another player. Only the message belongs to the visit in which the run was sent.
- **GR-R6 A new visit while an old run waits.** A child can leave and open the same level or another one before the answer has come. There the program can be changed at once, and the answer to the old run shows nothing; GR-C3 holds for it. A player has one run at a time: Run shows the waiting sign and sends nothing until the old run has ended, at the latest after its 25 s. After that it needs a new tap (GR-R2). Another player can run at once.

### 3.6 Playback (FR-10, P5-Q3; ADR 0005 §3.4)

- **GR-A1 Only the trace.** The board begins with the level's start. Each step then shows the `position` and `direction` of its entry, in order, and none is left out in normal play.
- **GR-A2 Events.** Moving, both turns and reaching the goal are visible. For `hit_wall` and `left_grid` the character tries to go in its direction and stays in its cell.
- **GR-A3 The running block** is marked in the program by the entry's `block` path, in both pathways, not by colour alone. No round number of a `repeat` is shown.
- **GR-A4 One fixed speed** (Level 1: a value from 250 to 600 ms a step), the same for every level and pathway.
- **GR-A5 Controls.** Pause and go on; back to start; skip to the end.
  - *Pause* holds the step that is shown until the child goes on.
  - *Back to start* shows the board as before the first step and holds there. Going on then plays the same answer again, **without a new request**.
  - *Skip to the end* shows the last step and then the result.
- **GR-A6 The result follows** the last step. When there are no steps, it follows at once with the character at the start.
- **GR-A7 Reduced motion.** With that setting the board changes from step to step without a transition. Steps, speed and controls are the same.
- **GR-A8 Screen reader.** The result is announced once each time it is shown. Single steps are not announced.
- **GR-A9 In view.** When playback begins, the whole board and the controls of GR-A5 are in view at the three sizes of WR-A6. The program need not be: the app does not follow the running block, which can be outside the screen in a long program.
- **GR-A10 Before, during and after the result.** Each control of GR-A5 has one effect in each state:

  | State | Pause and go on | Back to start | Skip to the end |
  | --- | --- | --- | --- |
  | Nothing to play: before a run, while it waits, after a refused or lost run, after a change of the program or the choice to play the level again (GR-S7) | Rests | Rests | Rests |
  | Playback, running or held | As in GR-A5 | As in GR-A5 | As in GR-A5 |
  | The result is shown | Rests | Hides the result and its mark, shows the board as before the first step and holds there. From then on the row above holds, until the last step or a skip shows the result again | Rests |

  When the answer has no steps, back to start rests after the result too. A repeated playback sends nothing, neither a run nor a reading of the list. Run rests from the answer until the result is shown, and again during a repeated playback. A new run takes the result before it away and puts the character back to the start. A new visit of the screen begins without a playback.

### 3.7 Failure (FR-12, Users and pathways, P5-Q1, P5-Q2)

- **GR-F1 A hint for each failure.** `hit_wall`, `left_grid`, `ended_short` and `step_limit` each have their own hint, for each pathway. Explorer: a picture that carries the meaning without words. Builder: a picture and one short sentence.
- **GR-F2 What Builder marks in the program:**

  | Outcome | Mark |
  | --- | --- |
  | `hit_wall`, `left_grid` | The block of the last entry |
  | `ended_short` | The end of the program, also when it is empty. No block |
  | `step_limit` | No block is marked as wrong. The hint speaks of the whole program |

  This is how "the step where it failed" (PRD, pathway table) is read when no single step failed (P5-Q1). Explorer gets no such mark.
- **GR-F3 Trying again.** The program stays as it was. The first change takes the hint and the mark away and puts the character back to the start. Run can also be tapped again without a change.
- **GR-F4 Draft hints.** The words, in both languages, and the drawings of the hints are drafts of this phase. They carry a `waitsFor` in `web/tests/checks/placeholders.ts`. Phase 06 finalizes them (P5-Q2).
- **GR-F5 All eight exist,** also the Explorer hint for `step_limit`, which no Explorer level can cause today (§2).
- **GR-F6 In view.** When the hint appears, the hint and the marked place of GR-F2 are in view together at the three sizes of WR-A6, without the child having to scroll, also when the last of 20 blocks or the end behind it is marked. The app scrolls there by itself if it has to. Where nothing is marked, this holds for the hint alone.

### 3.8 Success (FR-11, FR-05, P5-Q6)

- **GR-S1 Success** is shown for `reached_goal` only.
- **GR-S2 Star.** A star is shown only when `star` of the answer is true. **When it is false and the level has a `star_target`,** an empty star is shown. When the level has none, nothing stands in its place (task 01 R-S3). The app never compares counts itself.
- **GR-S3 This run only.** The screen speaks of this run and does not say that a star is lost. A star that was earned before stays on the map (P5-R2-02).
- **GR-S4 Next level.** After a success the app reads the list of the pathway once. If the entry that follows the solved level is not `locked`, a control opens it with that entry's ID, version and position. The app computes no unlock.
- **GR-S5 Otherwise,** after the last level, or when the list cannot be read or does not hold the level, there is no such control, and the way to the map is the main one. No error is shown for this, because the level is solved. A `401` is no such case: it follows WR-P5. While the list is being read, the success is already shown, a waiting sign stands in the place of the control, and the way to the map works.
- **GR-S6 Always there:** the way to the map, and playing the same level again.
- **GR-S7 Going on after a success.** The program can be changed. The first change, or the choice to play the same level again, takes the success away and puts the character back to the start. The program stays (GR-K4).

### 3.9 The unfinished program (P5-Q4, WR-K1; ADR 0005 §3.5)

- **GR-K1 In memory.** A program that has not reached the goal is there again when the same player opens the same level again while the page stays open and that player stays open. This holds for each level that was opened.
- **GR-K2 It ends** with a reload, with the start screen and with another player. **No player ever sees the program of another one.**
- **GR-K3 Not stored.** Nothing of a program, a run or a result is in the storage, the address or the history.
- **GR-K4 After a success** the program stays on the screen for as long as the child plays there. If the child has not changed it since, the next opening of the level begins empty. If the child has changed it, it is an unfinished program again, and GR-K1 holds. "Changed" means that it differs from the program of the last success on this version of the level. The success counts from the answer of the server, also when the child leaves before the playback ends.
- **GR-K5 A changed level.** If the level read no longer allows a kept program (its blocks, nesting or length), the level opens empty and the app says that the level has changed.
- **GR-K6 Leaving asks nothing.** The way back works at once in every state.

### 3.10 Calls (ADR 0005 §3.6)

- **GR-C1 Ten calls.** The client gets the level read and the run, and no other call.
- **GR-C2 Checked answers.** ADR 0005 §3.6 says what a level and a run must have. An answer without it counts as lost. The client does not check whether a result is right.
- **GR-C3 Late answers (WR-C8).** The answer to a run that comes after the child has left the screen shows nothing and, apart from a `401`, moves nobody. A `401` follows WR-P5 and WR-C8: it marks the card of its own player, and the app goes to the start screen only if that same player is still open. A late `429` shows no message, but its wait holds (GR-R5). The solve is on the server, and the next reading of the map shows it. A map that was read just before the save can still show the level as open until it is read again (proposed, P5-V16; P5-R1-10).
- **GR-C4 Own texts.** `unknown_level`, `level_locked` and `level_version_outdated` get texts of their own.
- **GR-C5 The step limit.** The largest number of steps that GR-C2 allows, 200 today, stands in one place in the client. A test reads `MaxSteps` from `internal/rules/run.go` and fails when the two differ, as `error-texts.test.ts` does for the error codes.

### 3.11 Texts, drawings and access

- **GR-T1** Every new word stands in the translation file in both languages, and every new drawing is a bundled SVG that is listed in `placeholders.ts`.
- **GR-T2 Who makes and approves them.** The implementer makes simple original drawings and drafts the words. The owner approves the drawings, and the Indonesian words are checked as in P4-Q6. This holds for the blocks, the board, the character, the controls, the messages and the success. The hints follow GR-F4.
- **GR-T3 Icons that explain themselves.** For Explorer, the count of a `repeat` is a numeral, and what is inside a `repeat` is visible as being inside.
- **GR-T4 Sizes.** With an 8 by 8 grid, 20 blocks and two levels of nesting, in both languages and at the three sizes of WR-A6, nothing scrolls sideways and every target is at least 48 by 48. Scrolling down is allowed.
- **GR-T5 Focus.** Changing the state of the screen or removing a block never loses the focus: it goes to a sensible control nearby, or to the result.

### 3.12 What this contract extends in task 04

Effective when this contract is approved. Everything else in task 04 stays.

| Task 04 | Now also |
| --- | --- |
| WR-C1 "holds only the calls of §2" | The two calls of GR-C1 |
| WR-C3, the general text for `level_locked`, `unknown_level`, `level_version_outdated` | Own texts (GR-C4). `invalid_program` keeps the general text |
| WR-M6, the placeholder screen | Replaced by the play screen. **The map itself still sends no level read and no run** |
| V-5, V-14, V-15, V-16 and their tests and helpers, among others `client.test.ts`, `error-texts.ts`, `error-texts.test.ts` (expects exactly four different error texts), `map.spec.ts`, `every-screen.spec.ts` and `visit-screens.ts` (tied to the placeholder), `child-safety.spec.ts`, `capture.ts`, `id-handling.test.ts` | Know the two calls, the body of a run, the own texts of GR-C4 and the new states. The forbidden word for a reference solution stays forbidden everywhere in `web/src` |
| V-19 and `web/tests/support/review.ts`, which with `--no-words` keeps certain numerals visible by the structure of today's screens | Also keeps the numerals of the play screen visible: the level's number, the count of a `repeat` and the counter of GR-E7 |

## 4. In-scope implementation boundary

Authorized for the future implementer once ADR 0005 and this contract are approved and committed, and a single plan is approved:

1. `web/src/`: the play screen, its logic, texts and drawings; the client, the app state and the error texts as far as §3 needs it. The placeholder screen is removed.
2. `web/tests/`: unit and browser tests, checks and helpers, the review command, and the two forms in `web/tests/review/` extended by the play screen.
3. `.github/workflows/ci.yml`: only `timeout-minutes` of the `web` job, and only if a measured run needs it.
4. `README.md`: only if a command for developers changes.

## 5. Explicit exclusions and deferrals

| Excluded | Goes to | Reason |
| --- | --- | --- |
| Final hint words and drawings; the 30 levels; level titles; `levels/` | Phase 06 | Plan 06, P5-Q2 |
| Whether 200 steps are right | Phase 06 | PRD open question, G-05. If `MaxSteps` in `internal/rules/run.go` changes, the number in the client has to change with it (GR-C5). Until then the client would take every longer answer as lost, although the run may be saved |
| Serving the build, Docker, HTTPS; the final device and privacy checks; play tests | Phase 07 | ADR 0004 §3.9, D-12, P5-Q7 |
| Dragging, in any form | Not in the MVP | P5-DR-1 |
| Undo, clearing the whole program, a choice of speed, stepping by hand | Not specified | No source asks for it |
| An introduction for a first-time child | Not specified | No source asks for it; the play tests show whether it is missed (P5-R1-13) |
| Showing the star target or the best count | Not specified | P5-Q6 fixes the star only |
| Sound, read-aloud, offline play | Out of the MVP or later | PRD |
| Storing programs or results in the browser; a new package; any change to Go code, the API or its limits | Level 2 | WR-K1, ADR 0004 §3.1, accepted work |
| Pushing, merging, deploying | Owner | Working rules |

## 6. Architecture and data constraints (invariants; acceptance conditions)

- **INV-1 The server alone judges.** Outcomes, stars, counts of record, states and unlocks come from its answers.
- **INV-2 The client has no second interpreter.** No code of the app computes where a program leads.
- **INV-3 No reference solution** is asked for, shown or named (D-08).
- **INV-4 No personal data and no free text** (SP-01, SP-02).
- **INV-5 Same origin, the policy of ADR 0004 §3.9, one address, no history entry.**
- **INV-6 The player ID** stays where task 04 INV-2 allows it.
- **INV-7 One player's program is never shown to another.**
- **INV-8 The storage format and the package set do not change.**
- **INV-9 Accepted Go code and contracts do not change.**
- **INV-10 A Level 2 matter is reported, never decided by the implementer.**

## 7. Domain outcomes and edge cases

**Answers to a run**

| Answer | Required result |
| --- | --- |
| `200`, form as in GR-C2 | Playback, then the result |
| `401 unauthorized` | Start screen, card marked (WR-P5) |
| `429 rate_limited` | GR-R5 |
| `409 level_version_outdated` | The app says that the level has changed. A control reads it again when the child taps it, then GR-K5 |
| `404 unknown_level` | The app says that the level is not there any more. The way to the map |
| `403 level_locked` | The app says that the level is locked. The way to the map |
| `422 invalid_program`, `400`, `413`, `415` or another code | General message (GR-R4). The program stays and can be changed. No detail of the answer is shown |
| `500`, no answer, not JSON, or a wrong form | The app says that it did not work and that Run can be tapped again. It claims neither that the level is solved nor that it is not |

**Other cases**

| Case | Required result |
| --- | --- |
| Run is tapped five times quickly | One request |
| Run with an empty program | One request; `ended_short`; the result follows at once |
| A program with 200 steps | Every step can be played, and skipping leads to the end at once |
| The goal is reached while blocks remain | Playback ends at the goal; success |
| A level without a star target is solved | Success, no star and no empty star |
| A level whose star was earned before is solved with more blocks | Success with an empty star; the map keeps the star |
| Back to start during a playback, then go on | The same steps again, no request |
| Back to start after the result, then go on | The result is hidden, the same steps again, then the result again; no request (GR-A10) |
| The child goes back while a run waits | The map; no message there from the run; the solve is there at the next reading. After a `401`: the start screen (WR-P5) |
| The child opens the same or another level while a run still waits | The program can be changed; Run waits until the old run has ended (GR-R6) |
| The child goes back during the playback of a success | The map shows the level as solved. The next opening begins empty (GR-K4) |
| The child changes the program after a success, goes back and opens the level again | The changed program is there (GR-K1, GR-K4) |
| The last level is solved | Success and the way to the map, no "next" |
| An import puts a level behind the solved one | "Next" opens the entry that the list names |
| An import locks the open level again | The run gives `403`; the way to the map |
| The same player plays in two tabs | Both work; the server keeps the better result |
| The player is deleted in another tab | The next call gives `401` |
| Another player opens the same level | An empty program |
| The browser's Back button | Leaves the app (WR-W6). If the page comes back from the page cache, the level is read again, an unfinished program is still there, and no run is sent |
| Reload | Start screen; the program is gone |
| A repeat with content is moved into a repeat on a level without nesting | Refused by the editor, with an answer |
| Eleven blocks of twelve, then a `repeat` is added | Twelve; a further block is refused |

## 8. Requirement and acceptance traceability

Dispositions: **CURRENT** (this task), **ALREADY_ACCEPTED** (Phases 01 to 04, preserved), **DEFERRED** (named phase).

| PRD item | Requirement (short) | Disposition | Rules | Evidence (§9) |
| --- | --- | --- | --- | --- |
| Goal | Playing within one minute, no sign-up | CURRENT with test levels; the time by a person DEFERRED (07) | §1 | V-16 |
| Goal | 15 levels in each pathway; every level proven solvable | DEFERRED (06); the check is ALREADY_ACCEPTED | — | — |
| Users and pathways | Labels, longest program, preview, feedback, reading load | CURRENT; final hints DEFERRED (06) | GR-E1, GR-E7, GR-V, GR-F | V-4, V-5, V-9 |
| Users and pathways | Grid sizes, blocks unlocked by level | ALREADY_ACCEPTED (rules, import); CURRENT (display) | GR-B1, GR-E1 | V-6, V-14 |
| Core loop | Pick, build, run, watch, succeed or hint, try again | CURRENT | all | V-16 |
| FR-04 | What a level holds; the solution stays on the server | ALREADY_ACCEPTED; CURRENT (use) | GR-O2, INV-3 | V-1, V-15 |
| FR-05 | Unlocked in order | ALREADY_ACCEPTED; CURRENT (next level) | GR-S4 | V-10 |
| FR-07 | Block set, counts, nesting, one counting rule | CURRENT (editor); ALREADY_ACCEPTED (server) | GR-E | V-2, V-3, V-4 |
| FR-08, FR-09 | Trace; five outcomes | ALREADY_ACCEPTED; CURRENT (display) | GR-A, GR-F1, GR-S1 | V-8, V-9 |
| FR-10 | The client only animates | CURRENT | INV-1, INV-2, GR-A1, GR-C2 | V-8, V-10 |
| FR-11 | Star | ALREADY_ACCEPTED (rule); CURRENT (display) | GR-S2, GR-S3 | V-10 |
| FR-12 | A hint for each failure and age group | CURRENT (display, drafts); DEFERRED (06): final hints | GR-F1, GR-F4 | V-9, V-13 |
| FR-13, FR-14 | Progress, versions, map | ALREADY_ACCEPTED | GR-C3 | V-10, V-16 |
| FR-15 | Both languages from one file | CURRENT | GR-T1, GR-V3 | V-13 |
| SP-01, SP-02 | No free text, no personal data | CURRENT; review DEFERRED (07) | GR-E5, INV-4 | V-15 |
| SP-03 to SP-05 | Nothing social, no tracking, no links | CURRENT; review DEFERRED (07) | INV-5 | V-15 |
| NFR-01, NFR-02 | Same trace; 100 ms | ALREADY_ACCEPTED | — | — |
| NFR-03 | Tablet, laptop, three browsers, touch and mouse | CURRENT in Chrome; DEFERRED (07) on devices | GR-E3, GR-T4 | V-4, V-14, V-19 |
| NFR-04 | 48 px; not colour alone | CURRENT | GR-B2, GR-A3, GR-T4 | V-14 |
| NFR-05, D-10 | Limits | ALREADY_ACCEPTED; CURRENT (behaviour at a limit) | GR-R5 | V-7 |
| NFR-07, D-13 | Tests, CI | CURRENT: the present `web` job runs the new tests | §4 | V-17 |
| D-01, D-11 | React; language of the profile | ALREADY_ACCEPTED | — | — |
| D-04 | A new version takes nothing away | ALREADY_ACCEPTED; CURRENT (version of a run) | GR-O2, GR-K5 | V-6, V-7 |
| D-07 | Counting | CURRENT (editor) | GR-E7 | V-2 |
| D-08 | No solution to the client | ALREADY_ACCEPTED; CURRENT | INV-3 | V-15 |
| D-14, D-15, D-16 | Goal ends the run; wall is a cell; square grids | ALREADY_ACCEPTED; CURRENT (display) | GR-A2, GR-B1 | V-8 |
| Open question | Step limit of 200 | DEFERRED (06) | GR-A5, GR-C5 | V-1, V-8 |
| "Done" item 2 | Interpreter tests | ALREADY_ACCEPTED | — | — |
| "Done" item 4 | From opening to solving level 1 | CURRENT with test levels; real level DEFERRED (06) | §1 | V-16 |
| "Done" item 5 | Progress survives; a code restores it | CURRENT for progress made by playing | GR-C3 | V-16 |
| "Done" item 7 | Both languages, no missing key | CURRENT for this phase; DEFERRED (06) for final hints | GR-T1 | V-13 |
| "Done" item 8 | Review against SP-01 to SP-06 | CURRENT: evidence; DEFERRED (07): the review | INV-4, INV-5 | V-15 |
| "Done" item 9 | Play tests | DEFERRED (07) | — | — |

**Inputs that earlier documents leave to Phase 05:**

| Input | Disposition | Where |
| --- | --- | --- |
| Task 04 WR-M6: the hook and the placeholder | CURRENT | GR-O, §3.12 |
| Task 01 R-I7: the `block` path for the failing step | CURRENT | GR-A3, GR-F2 |
| Task 01 R-S3: no "missing star" without a target | CURRENT | GR-S2 |
| ADR 0004 §6: board, editor, playback, dragging, preview | CURRENT | ADR 0005 |

**GAP:** none found.

## 9. Verification contract (for the future implementation; nothing here has been run)

Every row is a **future** obligation. Mandatory for the executor: V-1 to V-18. V-19 and V-20 need a person (§11).

**Seams that exist (`OBSERVED`; confirm by reading before use):** `node --test` for `.ts` files; `FakeClock` in `web/src/storage/fakes.ts` and `FakeClient` in `web/src/app/fakes.ts`; the seven golden files, one or more for each outcome (they hold results only; the level and the program of each stand in `internal/rules/golden_test.go`); `web/tests/support/levels.ts` (level trees, import, real runs), `server.ts`, `preview.ts` (the policy of ADR 0004 §3.9), `held.ts`, `visit-screens.ts`, `capture.ts`; Playwright's `page.clock`, used in several specs; emulated touch in Chrome (`hasTouch` and `tap()`), used in several specs, for example `map.spec.ts` and `every-screen.spec.ts`; `every-screen.spec.ts` with three sizes and both languages; `placeholders.ts` with `keys.test.ts`; `npm run review`.

**Seams that this task creates:**

- **Test levels** in `web/tests/support/levels.ts`: with walls and turns, with a small palette, with `repeat`, with nesting, 8 by 8, without a star target. The import refuses `repeat` before position 9 (Explorer) and 4 (Builder), and nesting before 9 (Builder), so simple levels stand in front, and a test solves them first. That uses up to 8 of the 20 runs that a player has at once.
- **The search of `capture.ts`** takes `main ol[translate="no"] > li` for the characters of a recovery code. The play screen does not use that structure, or the search is made more exact.

**Real server or replaced answer.** Success, all five outcomes, `401`, `409`, `404`, `403` and one real `429` run against a real server. These may be replaced, because the real server does not give them to a correct app: lost answers, `500`, wrong forms, `422`, `400`, `413`, `415` and another code; `step_limit` on an Explorer level (§2); a `200` whose `star` does not fit the count; and a `200` whose trace does not follow from the program or whose outcome does not fit the last event. The report says which was used. No test waits for a playback in real time.

| ID | Required behaviour | Positive and negative scenarios | Seam | Required observed outcome |
| --- | --- | --- | --- | --- |
| V-1 | Client and answers (GR-C1, GR-C2, GR-C5, GR-O2) | Both calls: method, address, body member by member, bearer, timeouts of 15 s and 25 s, one request; right answers for all outcomes; wrong forms: unknown outcome, event or direction, a missing member, a `star` that is no boolean, a `block_count` that is no whole number, one step more than the limit (201 today), a step number out of order, a position outside the grid, a block path that the program does not have, another level ID, `schema_version` 2; the step limit of the client against `MaxSteps`, and a changed copy of the Go text that must be found | Unit tests with a replaced `fetch`; routes and `MaxSteps` read from the Go files | Ten calls and no other; each wrong form is "lost"; the two limits are equal |
| V-2 | Counting and form of a program (D-07, GR-E7) | The examples of task 01 R-P5; empty program; on a real server the number on the screen equals `block_count` for at least a flat, a repeated, a nested and an empty program, in each pathway where the level allows it | Unit tests; browser; real server | Equal in every case |
| V-3 | Editor logic (GR-E2, GR-E3, GR-E5, GR-E6, GR-E8, GR-E10) | Each action at the beginning, in the middle, at the end, in an empty and in a filled `repeat`, at depth 1 and 2; count at 2 and 9; adding and moving at the longest program; nesting allowed and not; many random actions in a row from a fixed seed | Unit tests | Every program that comes out is valid for the level by the rules of task 01 §3.2; a refused action changes nothing |
| V-4 | Editor on the screen (GR-E1 to GR-E13) | One program with nesting built and changed by mouse, by emulated touch and by keyboard alone; palette of a level with few blocks; icons only and icon with word; an answer for each refusal; the controls that rest at the first and the last place and at a count of 2 and 9; before Run, a program that leads to the goal, one that does not and one with too many blocks for the star; a drag over the program changes nothing; no change during a run and a playback; Run with an empty program | Browser | The request body equals the program that was meant; before Run the three programs differ on the screen only in their blocks, the counter and the preview |
| V-5 | Preview (GR-V1 to GR-V3) | Each block; nested and empty `repeat`; empty program; follows a change; same in both languages; none in Explorer; not editable | Unit tests; browser | The exact text of GR-V2 |
| V-6 | Opening (GR-O1 to GR-O4, GR-K5) | Each test level; the version in the map older than the one read; delayed, lost and wrong answers; a `401`; a level retired by an import; a kept program that no longer fits | Browser; real server; import beside it | As stated; the run names the version that was read |
| V-7 | Run and refusals (GR-R1 to GR-R5, §7) | Five quick taps; every row of the first table of §7; a real `429` with its wait, which also holds on another level and for another player, and when the `429` comes after the child has left; the program after each | Browser; request log | One request for each tap that counts; no request by itself; the text fits the cause. While the wait holds, Run shows the waiting sign in each of these places |
| V-8 | Playback (GR-A1 to GR-A10, INV-2) | The golden traces and real answers for all five outcomes; a wall and an edge in each direction; pause, go on, back to start and skip at the first, a middle and the last step; back to start after a success and after a failure; every control of GR-A5, and Run, in each state of GR-A10; 200 steps; no steps; reduced motion; the marked block of nested repeats; **a replaced trace that does not follow from the program,** for example a turn whose entry lies two cells further, and **an outcome that does not fit the last event,** for example `reached_goal` after a step that ends beside the goal; a record of everything that is announced during a playback of many steps | Unit tests with `FakeClock`; browser with `page.clock` | Position and direction equal the trace at every step; no result before the end, also when the playback is repeated; no further request; the replaced trace and outcome are shown as they came; the result is announced once each time it is shown, and no step is |
| V-9 | Failure (GR-F1 to GR-F6) | Four outcomes in two pathways; marks of GR-F2, also for an empty program; a failure at the last of 20 blocks and one at the end behind them, at three sizes; change after a failure; Run again without a change | Browser; real server, with `step_limit` on a nested Builder level; a replaced answer for `step_limit` on an Explorer level | The right hint and mark; hint and marked place are inside the window together without scrolling by the test; the program is unchanged |
| V-10 | Success and next level (GR-S1 to GR-S7) | With a star, without one, without a star target, after an earlier star; the last level; one level only; a level put behind by an import; the list lost; a `401` and a delayed list; a first change, a new run and playing again after a success; a replaced answer in which `star` does not fit the count is shown as it came | Browser; real server | As stated; the app follows the answer |
| V-11 | Unfinished program (GR-K1 to GR-K6) | Leave and open again; two levels; another player on the same level; start screen and back; reload; page cache; after a success with the program unchanged, with the program changed, and when the child leaves before the playback ends; storage and address after each | Browser; storage read | Kept and dropped as stated: after a success an unchanged program is gone and a changed one is there; the storage holds only what WR-K1 allows |
| V-12 | Late answers (GR-C3, GR-R6) | Success, failure, `401` and a lost answer that come when the map, the settings, another player, another level or the same level in a new visit is shown; the `401` both with its own player still open and with another one open; while the old run waits, a change of the program and a tap on Run in a new visit, and a tap on Run by another player | Browser; held answers; request log | The open screen does not change, with one exception: a `401` of the player who is still open leads to the start screen with the card marked. With another player open, only the card is marked. In a new visit the program can be changed at once, and Run waits and sends nothing until the old run has ended; then its waiting sign goes and one tap sends one request. The run of the other player is sent at once |
| V-13 | Texts and drawings (GR-T1, GR-T2, GR-V3, GR-F4, GR-C4) | Every key in both languages; every drawing listed; the eight hints different from each other and marked as waiting; the four code words the same twice; each error code on one list | Unit tests; type check; lint | No finding; the list of what waits is in the report |
| V-14 | Sizes, targets, names, focus (GR-A9, GR-B1 to GR-B4, GR-T3 to GR-T5) | Every state of the screen in both languages and three sizes; every cell, wall, start and goal of a 5 by 5 and an 8 by 8 level at its place, and the name of the board; a tap on the board changes nothing; 8 by 8 with 20 nested blocks; keyboard through the whole loop; focus after each change of state; the first step of a playback after the child has scrolled to the end of a program with 20 blocks; grey pictures of the board, marks and stars | Browser measurement; review of pictures | At least 48 by 48; no sideways scrolling; visible focus; the whole board and the controls of GR-A5 are inside the window when playback begins; shapes can be told apart |
| V-15 | Child safety and secrecy (INV-3 to INV-6, INV-8) | The session of task 04 V-16 extended by both calls and every new state; a planted fault for each new rule of the search | Browser; capture | No finding; each planted fault is found |
| V-16 | The whole loop | A first visit up to a solved first level; a failure, a hint and a second try; the next level; both pathways; reload; a recovery code in a second browser context shows the progress | Browser; real server | As stated |
| V-17 | Regression and scope (INV-8, INV-9) | All commands of the project; `git diff --stat`; packages, lockfile and Go files unchanged; the full Go checks of ADR 0001 §3.2 | Shell | Baseline results; only files of §4 changed; the time of the browser suite is in the report |
| V-18 | Rule coverage | A table: GR ID, V row, test name, result | Completion report | Every rule has passing evidence, or its deviation is reported |
| V-19 | Play screen on a tablet — **by a person** | A short look by the owner when the editor works, and the full loop in the form for devices | Real tablet; `web/tests/review/devices.md` | The result is written down. It does not gate `READY_FOR_REVIEW` (P5-Q7) |
| V-20 | Play screen without reading — **by a person** | Explorer: build, run, fail, understand the hint, change, succeed, go on, with the words hidden. Numerals stay visible: the level's number, the count of a `repeat` and the counter | `npm run review -- --no-words`; `web/tests/review/without-reading.md` | Each action found without help, or the fault is recorded |

## 10. Implementation authority

- **LEVEL_0** (autonomous): compiling, debugging, tests, fixtures, temporary servers and databases, in-scope repairs.
- **LEVEL_1** (choose and record the reasoning): names of files and components; layout and look; how an insertion place is chosen and shown; the speed within GR-A4; how a transition looks; wording and drawings, with the approval of GR-T2; line breaks of the preview; state handling; test structure; the time limit of the `web` job after a measurement.
- **LEVEL_2** (stop and ask the owner): any package, version or browser download; dragging; any change to Go code, the API, its limits or the schema; anything stored in the browser beyond WR-K1; a change to the PRD, D-01 to D-24, P5-DR-1 or P5-Q1 to P5-Q7; refusing an empty program; weakening an invariant of §6 or a rule of task 04; a rule visible to a child that the PRD, ADR 0005 and this contract do not settle.

## 11. Completion criteria and evidence (for the future executor)

The executor may finish with **`READY_FOR_REVIEW`** only when all of these hold:

1. V-1 to V-18 exist and pass locally, with the commands and results in the report. A skipped test is reported as skipped.
2. Every GR rule is mapped to passing evidence, or the deviation is reported.
3. The two forms for V-19 and V-20 cover the play screen, and what no person has done is listed as **not done**. The executor never reports a check by a person as passed without that person's result.
4. Every Level 1 choice is listed with its reason, and every drawing and text that waits for approval is listed.
5. The report has the base revision, the changed files, the state of the working tree, the versions of Go, Node, npm and Chrome, which answers were replaced, unverified checks, deviations and questions.
6. Only the files of §4 were changed.

Otherwise it finishes **`BLOCKED`** (a Level 2 question, missing access or tooling) or **`INCOMPLETE`** (evidence missing).

**Phase 05 done** additionally needs, outside the executor's authority: the owner's approval of the drawings and words of GR-T2; a push by the owner and a green workflow on GitHub; an independent review that accepts the implementation. **Not needed for it:** the final hints (Phase 06) and V-19 (P5-Q7). That V-20 does not hold it back either is only **proposed here, for the owner to confirm** (P5-V18): P5-Q7 speaks of the tablet check alone. V-19 and V-20 are due before launch, in Phase 07 at the latest, together with V-18 and V-19 of task 04.

## 12. Sources and unresolved matters

**Basis:** branch `phase-05`, commit `8dbad2ca2dc17af4ab9829a9b051b28e3b004614`; clean tree before drafting; the source hashes that matter most are in ADR 0005 §10, and the tree hash pins the rest. Read for this draft: the PRD, ADR 0004, task 04 and plans `00` and `05` to `07` in full; the relevant sections of ADR 0001 to 0003 and tasks 01 to 03; the rules, the level and run handlers and the web app; the Phase 05 scope-readiness review (kept outside this repository). For rev 2 also: the report of the draft review and the files that it cites.

**Proposed here by the author, for the owner to see.** All but P5-V18 are visible to a child. They follow from no source, or only in part. The owner has accepted none of them yet: they are approved only with this contract, and the owner may change each one:

| ID | Choice | Rule |
| --- | --- | --- |
| P5-V1 | Removing a `repeat` leaves its content | GR-E10 |
| P5-V2 | A new `repeat` starts with 2 | GR-E5 |
| P5-V3 | The program cannot be changed until the result is shown. Skipping gets there at once | GR-E13 |
| P5-V4 | "Back to start" plays the same answer again; it does not end the run | GR-A5 |
| P5-V5 | The running block is marked for Explorer too. The app does not show which round of a repeat runs | GR-A3 |
| P5-V6 | After a success the level opens empty the next time, if the child has not changed the program since. A changed one is kept, as P5-Q4 says. This also holds when the child left before the success was shown. A change that is taken back counts as no change | GR-K4 |
| P5-V7 | Leaving with an unfinished program asks nothing, because the program is kept | GR-K6 |
| P5-V8 | The number of blocks needed for a star is not shown | §5 |
| P5-V9 | Going to the start screen drops all unfinished programs, also when the same child comes back | GR-K2 |
| P5-V10 | There is one visible place where the next block goes | GR-E2 |
| P5-V11 | There is no "undo" and no "clear everything" | §5 |
| P5-V12 | The first change after a failure takes the hint away and puts the character back | GR-F3 |
| P5-V13 | A step takes between a quarter and just over half a second | GR-A4 |
| P5-V14 | A level shows its number and no title | GR-O3 |
| P5-V15 | If a level has changed but the kept program still fits, the child is not told. If the program no longer fits, it is dropped, and the app says that the level has changed | GR-K5 |
| P5-V16 | A child who leaves during a run may see the level as unsolved until the map is opened again | GR-C3 |
| P5-V17 | A child who cannot see the board gets no description of the character's way | GR-B4 |
| P5-V18 | The check without reading (V-20) does not hold back "Phase 05 done". To be confirmed by the owner | §11 |
| P5-V19 | After the result, "back to start" plays the same run again. The hint or the success is hidden until the end, and the program cannot be changed meanwhile. Run rests during every playback | GR-A10, GR-E13 |
| P5-V20 | The first change after a success takes the success away, with the control for the next level. The way to the map stays | GR-S7 |
| P5-V21 | A child who leaves while a run waits can build again at once, but the next run waits until the old one has ended, at the latest after 25 s | GR-R6 |
| P5-V22 | After too many runs, Run waits on every level and for every player who is opened on this page, also for one who has not run anything | GR-R5 |
| P5-V23 | After a failure the app moves the hint and the marked place into view by itself. During a playback it does not follow the running block. When Run is tapped, the page can move by itself so that the board is in view | GR-F6, GR-A9 |
| P5-V24 | A control that has nothing to do, such as "fewer" at 2, looks switched off and gives no answer to a tap | GR-E9 |
| P5-V25 | If the server ever refuses a run with `422` or another code of its row in §7, the general text "You can try again" is shown, although the same program would be refused again. A correct app causes none of them | GR-R4 |

**Level 2 questions:** none blocks this draft.

**Risks stated, not closed:**

- Nobody has tried the app on a real tablet, in Safari or in Firefox, and the play screen is the hardest one for small hands.
- Whether a young child understands the insertion place and the controls without reading is known only after V-20 and the play tests.
- No introduction for a first-time child is planned in any phase, although "done" item 9 needs children to manage alone.
- A reload loses an unfinished program (accepted, P5-Q4).
- A child who cannot see the board cannot follow the way of the character (GR-B4). The PRD asks for no such support.
- The time of the longer browser suite in CI is unknown.

**Known source discrepancies (reported, not edited):** ADR 0005 §8.

---

## Appendix A — The owner's decisions (`REPORTED`, 2026-12-27)

"I choose option A for P5-DR-1, accept the defaults P5-Q1 to P5-Q7". The table gives the texts that were accepted.

| ID | Question | Decision |
| --- | --- | --- |
| P5-DR-1 | How does a child edit a program? | Option A: tap and keyboard only. No drag, no new package |
| P5-Q1 | What does Builder mark when no single step failed? | Hitting a wall or leaving the grid marks the block. Ending short marks the end of the program. Too many steps marks no block as wrong |
| P5-Q2 | Who makes the hints? | Phase 05 builds the display with draft words and drawings, marked as waiting for approval. Phase 06 finalizes them |
| P5-Q3 | Which playback controls? | One fixed speed, pause, back to start, and skip to the end |
| P5-Q4 | Is an unfinished program kept? | In memory while that player and page stay open. A reload loses it |
| P5-Q5 | Is the code preview translated? | No. Same code words in both languages, like `repeat 3 { move() }` |
| P5-Q6 | What appears on success? | A star only when the server gives one. An empty star only if the level has a target. After the last level, a way back to the map |
| P5-Q7 | Does a real tablet check gate Phase 05? | It does not gate the review. The formal check stays in Phase 07; a short look by the owner after the editor is advised |

## Appendix B — Decision fidelity

| Decision | Affirmative rules | Negative rules | ADR 0005 | This contract | Evidence |
| --- | --- | --- | --- | --- | --- |
| FR-10 | Animate the trace | Decide no outcome; no second interpreter | §3.4, §3.6 | GR-A1, GR-C2, INV-1, INV-2 | V-8, V-10 |
| D-07 | Each block once, `repeat` as one, depth 2 | The count is not multiplied | §3.3 | GR-E6, GR-E7 | V-2, V-3 |
| D-08 | — | No solution asked for, shown or named | §3.11 | INV-3 | V-15 |
| D-14 | The run ends at the goal | Later blocks are not shown as run | §3.4 | GR-A6, §7 | V-8 |
| D-15 | A wall is a cell | The character does not enter it | §3.4 | GR-B1, GR-A2 | V-8 |
| FR-11, R-S3 | Star from the answer | No count compared; no missing star without a target | §3.9 | GR-S2, GR-S3 | V-10 |
| R-P7 | Empty programs and repeats can run | Run is not switched off | §3.3 | GR-E11 | V-4, V-9 |
| WR-A3, P5-DR-1 | Taps, mouse and keyboard | No drag, no package | §3.1, §3.2 | GR-E3, GR-E4 | V-4, V-17 |
| WR-K1, P5-Q4 | Program in memory | Not stored; never shown to another player; one that was changed after a success is not dropped | §3.5 | GR-K1 to GR-K4 | V-11 |
| WR-C4, WR-C8 | One tap, one run | No repetition; a late answer moves nobody, except a `401` whose own player is open (WR-P5) | §3.6 | GR-R1, GR-R2, GR-R6, GR-C3 | V-7, V-12 |
| WR-M1, FR-05 | Next level from the list | No unlock computed | §3.9 | GR-S4, GR-S5 | V-10 |
| P5-Q1 | Marks for two outcomes and the end | No block called wrong for `step_limit` | §2, §3.4 | GR-F2 | V-9 |
| P5-Q2 | Draft hints now | Not called final | — | GR-F4 | V-13 |
| P5-Q3 | Fixed speed, pause, back, skip | No choice of speed | §3.4 | GR-A4, GR-A5, GR-A10 | V-8 |
| P5-Q5 | Same code words | Not translated | §3.8 | GR-V3 | V-5, V-13 |
| P5-Q6 | Star, empty star, way to the map | No empty star without a target | §3.9 | GR-S2, GR-S5 | V-10 |
| P5-Q7 | Check on devices in Phase 07 | Does not gate the review; not reported as done | — | V-19, §11 | V-19 |

## Appendix C — Disposition of the scope-readiness findings

| ID | Disposition | Where |
| --- | --- | --- |
| P5-R1-01, P5-R1-02 | Decided: P5-DR-1, option A | GR-E4; ADR 0005 §3.1, §3.2 |
| P5-R1-03 | Decided: P5-Q1; the result does not depend on a last event | GR-F2, GR-A6 |
| P5-R1-04 | Decided: P5-Q2 | GR-F4 |
| P5-R1-05 | Decided: P5-Q3 | GR-A4, GR-A5 |
| P5-R1-06 | Stated; the test uses a nested Builder level | §2, GR-F5, V-9 |
| P5-R1-07 | Rule: the run names the version that was read | GR-O2, V-6 |
| P5-R1-08 | Rule: own texts | GR-R4, GR-C4, §7, V-7 |
| P5-R1-09 | Rule: Run can be tapped again after a lost answer | §7, V-7 |
| P5-R1-10 | Proposed and stated, for the owner to see | GR-C3, P5-V16 |
| P5-R1-11 | Rule: no round number | GR-A3 |
| P5-R1-12 | Unit tests and browser tests instead | ADR 0005 §3.10, V-8 |
| P5-R1-13 | Not specified; stated as a risk | §5, §12 |
| P5-R1-14 | Test levels are created | §9 |
| P5-R1-15 | Listed | §3.12 |
| P5-R1-16, P5-R1-17 | Reported, not edited | ADR 0005 §8 |
| P5-R2-01 | Rule: a module of its own, one player, a changed level | GR-K1, GR-K2, GR-K5, V-11 |
| P5-R2-02 | Rule: the screen speaks of this run only | GR-S3, V-10 |
| P5-R2-03 | Rule: the owner's approval of this phase's own drawings and words belongs to "Phase 05 done" | GR-T2, §11 |

## Appendix D — Answers to the draft review of rev 1

The review (2026-12-27, round 1) gave `CHANGES_REQUESTED`. These are the author's answers. No review has checked them yet.

| ID | Answer | Where |
| --- | --- | --- |
| P5-S1-01 | Corrected: a late `401` of the player who is still open leads to the start screen, as task 04 says | GR-C3, §7, V-12, Appendix B; ADR 0005 §2, §3.6 |
| P5-S1-02 | Corrected as P5-Q4 says: a program that was changed after a success is kept | GR-K4, §7, V-11, P5-V6; ADR 0005 §3.5 |
| P5-S1-03 | New rules for the state after the result | GR-A10, GR-S7, GR-E13, GR-A8, §7, V-8, V-10, P5-V19, P5-V20; ADR 0005 §3.4 |
| P5-S1-04 | New rule for a run that still waits; the wait after a `429` belongs to the page | GR-R5, GR-R6, §7, V-7, V-12, P5-V21, P5-V22; ADR 0005 §3.6 |
| P5-S1-05 | The list of answers that may be replaced is extended | §9, V-9; ADR 0005 §3.10 |
| P5-S1-06 | Scenarios that fail when the rule is broken | V-4 (GR-E12), V-8 (INV-2, GR-A1, GR-A8), V-14 (GR-A9) |
| P5-S1-07 | The list of proposals is extended, and "accepted" is replaced | GR-B4, GR-C3, §11, §12, Appendix C |
| P5-S1-08 | More files are named, and the list says that it is not complete | §3.12, V-20; ADR 0005 §3.11 |
| P5-S1-09 | Emulated touch stands with the seams that exist | §9 |
| P5-S1-10 | One reading for edges, for the form of a run answer and for `422` | §3, GR-E9, GR-R4, V-1, V-4, P5-V24, P5-V25; ADR 0005 §3.2, §3.6 |
| P5-S1-11 | The step limit stands once in the client and is tied to the Go file | GR-C5, §5, §8, V-1; ADR 0005 §3.6, §6 |
| P5-S1-12 | New rule: after a failure the hint and the marked place are in view | GR-F6, GR-A9, V-9, P5-V23; ADR 0005 §3.4 |
