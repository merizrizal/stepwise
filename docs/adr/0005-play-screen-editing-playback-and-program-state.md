# ADR 0005 — Play Screen: Editing, Playback, Program State and Use of the Run API

**Status:** **Approved by the product owner on 2026-12-27** ("I approve ADR 0005 and the Phase 05 task contract with the corrections P5-S2-01 to P5-S2-05 as worded in the report, I accept P5-V1 to P5-V25"), together with `docs/tasks/05-play-experience.md`, after two independent reviews. The approval covers every item marked `PROPOSED` below and the decisions P5-DR-1 and P5-Q1 to P5-Q7. Labels such as `REPORTED`, "draft" and "proposed", and statements that something is not reviewed or accepted yet, describe the time of writing. Review history: rev 1 had an independent draft review (2026-12-27: `CHANGES_REQUESTED`, 2 blocking and 10 non-blocking findings, P5-S1-01 to P5-S1-12). A second independent review of rev 2 on the same day found them resolved (`DRAFT_SPEC_READY`, 5 new non-blocking findings, P5-S2-01 to P5-S2-05). The five corrections stand in the task contract. Rev 3 of this ADR changes only the status and revision lines. Approval alone authorizes no implementation: a commit of the approved text, a single implementation plan, preflight and a separately authorized implementation come next.
**Date drafted:** 2026-12-27
**Revision:** rev 3 (2026-12-27): the owner's approval; no decision changes (report `151-phase-05-draft-spec-re-review-report.md`, kept outside this repository). Rev 2 (2026-12-27): answers to the draft review of rev 1 (report `149-phase-05-draft-spec-review-report.md`, kept outside this repository), in §2, §3.2, §3.4, §3.5, §3.6, §3.10, §3.11, §6 and §9. Appendix D of the task contract lists them by finding. Rev 1 (2026-12-27): first draft.
**Scope:** Engineering decisions that Phase 05 (play experience) must fix and that Phases 06 and 07 inherit: no new package, the way of editing, the form of a program in the browser, playback, where an unfinished program is kept, the two new API calls, and the way these are tested. Nothing else.
**Sources (basis: commit `8dbad2ca2dc17af4ab9829a9b051b28e3b004614`, tree `cb6ed4cfe63fd08c0015988b624805f0d93493cb`):**
- `docs/prd.md` v0.2 — Users and pathways, core loop, FR-04, FR-05, FR-07 to FR-15, SP-01 to SP-05, NFR-01, NFR-03 to NFR-05, D-01, D-04, D-07, D-08, D-14 to D-16.
- `docs/adr/0001-…` §3.4, `docs/adr/0002-…` §3.5, `docs/adr/0003-…` §3.7, §3.9 to §3.11, `docs/adr/0004-…` in full (all approved).
- `docs/tasks/01-rules-core.md` §3, `docs/tasks/03-http-api.md` §3, `docs/tasks/04-web-app-shell.md` rev 6 (all approved and accepted), and the code of `internal/rules`, `internal/api` and `web/`.
- `docs/implementation-plan/05-play-experience.md`, `06` and `07` (**PROPOSED** roadmap documents, not authority).
- The Phase 05 scope-readiness review, rounds 1 and 2 (2026-12-27, `SCOPE_READY`; working document kept outside this repository), and the owner's answers after round 1.

**Related task:** `docs/tasks/05-play-experience.md` (draft task contract, written in the same authoring unit).

Labels: `DOCUMENTED` (read from a source file at the basis commit), `OBSERVED` (seen in the repository on 2026-12-27), `REPORTED` (an owner decision relayed from a session message and not yet approved in a repository file), `INFERRED`, `PROPOSED`, `UNVERIFIED`. Nothing was installed, built, tested or looked up on a network to write this draft.

---

## 1. Context

- **Phases 01 to 04 are accepted and merged.** The server judges runs and stores progress. The web app reaches the level map, and a tap on an open level leads to a placeholder screen (task 04 WR-M6). `OBSERVED`.
- **What is missing** is the play screen: board, editor, playback, hints and success. ADR 0004 §6 leaves all of it to Phase 05.
- **Why a decision is needed.** Plan 05 builds on drag and drop with a package. Task 04 WR-A3 says that no action needs a drag, and ADR 0004 §3.1 makes every package an owner request. The owner has settled this. The other choices below bind later phases or touch an approved rule, so they are recorded here and not only in code.
- **An ADR was not strictly required.** The scope review found that the contract alone would do, because no package and no approved rule changes. The owner asked for the ADR as well.

## 2. Approved decisions this ADR must respect

| Decision | Exact rule (including negative rules) | Source | Where honoured here |
| --- | --- | --- | --- |
| FR-10, INV-1 | The client animates the trace; it never decides the outcome itself. The server alone decides outcomes, stars, states and unlocks | `prd.md` FR-10; task 04 INV-1 | §3.4, §3.6, §3.9 |
| FR-07, D-07 | Four blocks; count 2 to 9; nesting only where the level allows it, at most 2 deep; every block counts once and `repeat` counts as one; the editor and the server use the same counting rule | `prd.md` | §3.3 |
| D-08 | The reference solution is never sent to the client | `prd.md` D-08; task 04 WR-A9 | §3.6 |
| D-14, D-15 | A run ends as soon as a `move` lands on the goal; a wall is a blocked cell | `prd.md` | §3.4 |
| D-16 | Square grids from 5 by 5 to 8 by 8 | `prd.md` | §3.4 |
| R-P7 | An empty program and an empty `repeat` are valid. Refusing either is a new product rule | Task 01 §3.2 | §3.3 |
| WR-A3 | Targets of at least 48 by 48; touch, mouse and keyboard; no action needs hovering, a double tap, a long press or a drag | Task 04 | §3.2 |
| WR-A7, SP-01 | No text field, text area or editable element | Task 04; `prd.md` | §3.2 |
| WR-K1 | Only the IDs with mark and pathway, and the device language, are stored in the browser | Task 04 | §3.5 |
| WR-C2, WR-C4, WR-C8 | The ID only in the header; no automatic repetition of a change; a late answer moves nobody, except a `401` whose own player is open (WR-P5) | Task 04 | §3.6 |
| ADR 0004 §3.1 | The npm set is closed; anything outside it is an owner request | ADR 0004 | §3.1 |
| ADR 0004 §3.3, §3.9 | One address, no history entry; same origin; a policy without inline script or style | ADR 0004 | §3.4, §3.7 |
| **P5-DR-1** (option A) | Editing by tap and keyboard only. **No drag in the MVP and no new package** | Owner, 2026-12-27, `REPORTED` | §3.1, §3.2 |
| **P5-Q1** | `hit_wall` and `left_grid` mark the block; `ended_short` marks the end of the program; `step_limit` marks no block as wrong | Owner, `REPORTED` | §3.4 |
| **P5-Q3** | One fixed speed, pause, back to start, skip to the end | Owner, `REPORTED` | §3.4 |
| **P5-Q4** | An unfinished program stays in memory while that player and page stay open. A reload loses it | Owner, `REPORTED` | §3.5 |
| **P5-Q5** | The code preview has the same code words in both languages | Owner, `REPORTED` | §3.8 |
| **P5-Q6** | A star only when the server gives one; an empty star only if the level has a star target; after the last level a way back to the map | Owner, `REPORTED` | §3.9 |

P5-Q2 (draft hints) and P5-Q7 (device check) concern the delivery and stand in the task contract only.

The owner's words on 2026-12-27: "I choose option A for P5-DR-1, accept the defaults P5-Q1 to P5-Q7". The owner gave no further reasons. The consequences below are the author's reasoning.

**PRD line 179** ("Block editor. Drag and drop, …") stands in the list of suggested chunks, which line 170 calls "input for the roadmap and planning Skills, not an approved plan". No requirement of the PRD asks for dragging, so P5-DR-1 changes no requirement and needs no PRD amendment.

## 3. Decision (PROPOSED unless marked otherwise)

### 3.1 Packages

- **No package is added.** The set and the versions of ADR 0004 §3.2 stay as they are. `package.json` and the lockfile do not change.
- The app has **no drag handling of its own** either: no drag events and no pointer tracking that moves a block.

### 3.2 Editing by taps

- **One insertion place.** The program always has exactly one place at which the next block goes, and it is visible. A tap on a palette block inserts there. The place can be before, between and after blocks and inside a `repeat`, also an empty one.
- **One selected block at most.** A tap on a placed block selects it. The controls for it then move it earlier or later, take it into or out of a `repeat`, change the count of a `repeat`, or remove it.
- **Every step is one tap or one key press on a control of its own.** Targets for the insertion places need not all be there at the same time. How a place is chosen is Level 1.
- **The editor is pure logic in a `.ts` file:** a function from the state and an action to the next state, without a DOM, a clock or a call. Screens only show the state and send actions.
- **It can build only programs that fit the level.** An action that would break the allowed blocks, the nesting or `max_blocks` changes nothing and says so. A control that has nothing to do, such as "move earlier" at the first place or a count at 2 or 9, visibly rests instead. This is guidance: the server checks again, and its answer is final.
- **It judges nothing else.** It gives no sign whether a program will reach the goal.

### 3.3 The program in the browser

- **Form.** The same tree as the wire form of task 01 §3.2: `move`, `turn_left`, `turn_right`, and `repeat` with `count` and `body`. The request is built from named members only, so nothing else can be sent.
- **Count.** One TypeScript function implements D-07: each block counts 1, a `repeat` counts 1 plus its body.
- **Agreement with the server** is shown in two ways, without a change to accepted Go code: a unit test with the examples of task 01 R-P5, and browser tests on a real server in which the number on the screen equals `block_count` of the answer.
- **Empty programs and empty repeats can be sent** (R-P7).

### 3.4 Playback

- **Only from the answer.** Playback turns the level's start and the trace entries into a list of pictures of the board. It knows no movement rule: position and direction come from each entry, and the result comes from `outcome`.
- **Two outcomes have no last event.** `ended_short` and `step_limit` end with an ordinary step, and an empty program has no step at all (`OBSERVED` in the golden files). The result therefore never depends on the last event.
- **`hit_wall` and `left_grid` keep the position.** The entry's direction says which way the character tried to go. The character shows the attempt and stays in its cell.
- **The block that runs** is found by the `block` path of the entry. The trace does not say which round of a `repeat` runs. No round number is shown, because the client would have to interpret the program to know it.
- **Time.** A clock that is given from outside (the `Clock` of `web/src/storage/locks.ts`, `OBSERVED`) moves playback from step to step. The end of a CSS transition never decides anything: a transition is decoration that may be missing. This makes playback testable with the fake clock in unit tests and with Playwright's clock in Chrome.
- **One fixed speed** (Level 1: a value from 250 to 600 ms a step). 200 steps then take 50 to 120 s, which is why skipping to the end is needed.
- **After the result** the same answer can be played again from the start, without a request. The result is hidden and the program rests until the end of that playback (task contract GR-A10).
- **What has to be in view.** The board and the controls when playback begins; the hint and the marked place after a failure. The app does not follow the running block in the program (task contract GR-A9, GR-F6).
- **Moving the character under the policy.** Style classes and keyframes from the bundled style files work under `style-src 'self'` (`OBSERVED`: `Frame.module.css` in the browser suite). They are the default. Another way, such as setting a style from a script, may be used only after a browser test under the policy has shown that it is not blocked (`UNVERIFIED`).
- **Reduced motion.** With `prefers-reduced-motion: reduce` the board changes from step to step without a transition, as `Frame.module.css` does for the hourglass.

### 3.5 Where an unfinished program is kept

- **In memory only,** in one module of the app state, for the open player, by level ID. It is not in the storage, the address, the history or a request other than a run.
- **It ends with the player.** When another profile is opened or none is open any more, everything in it is dropped. A program is never shown to another player. The start screen closes the open profile (`OBSERVED`, `navigation.ts`), so going there drops it too.
- **It is not part of the open place.** `openPlace` in `web/src/app/state.ts` forgets the level when its screen is left (`OBSERVED`). The programs therefore need a module of their own.
- **A changed level.** When a level is read, a kept program is used only if it still fits what was read. Otherwise the level opens with an empty program.
- **After a success** the level opens with an empty program the next time, unless the child has changed the program since. A changed one is unfinished again and is kept (P5-Q4). The success counts from the answer of the server, also when the child leaves before the playback ends.
- **Return from the page cache.** The app then begins a new visit of the same screen (`OBSERVED`). The level is read again and the program is still there.

### 3.6 Use of the API

- **Two more calls** in the one client of `web/src/api/client.ts`: `GET /api/v1/levels/{id}` and `POST /api/v1/runs`. It then has ten. They follow the rules of ADR 0004 §3.8 and task 04 WR-C1 to WR-C8.
- **The version of the run is that of the level read.** The level read always gives the latest version, and the version from the map can be older.
- **A run is a call that changes something:** 25 s, never repeated by itself, and not ended when the child leaves, because its answer can still mark a card. Such a late `401` also leads to the start screen if its own player is still open (WR-P5, WR-C8).
- **One run at a time for each player,** on whichever visit of the screen it was started, as `web/src/app/ownership.ts` does for the other actions (`OBSERVED`). In a new visit the program can be changed while the old run still waits. After a `429`, one wait holds for Run on the whole page, for every player, as `web/src/app/adding.ts` does for creation and recovery (`OBSERVED`).
- **Answers are checked for their form.** A level needs `schema_version` 1, the ID that was asked for and members of the right types and ranges. A run needs a known outcome, a boolean `star` and a whole `block_count`, known events and directions, steps numbered from 1, at most 200 of them, positions inside the grid, and block paths that exist in the program that was sent. Anything else counts as a lost answer, as in `web/src/api/outcome.ts`.
- **The limit of 200 steps is the server's** (`MaxSteps` in `internal/rules/run.go`). The client holds the number in one place, and a unit test reads the Go file and fails when the two differ, as the test of the error codes does (`OBSERVED`: `web/src/api/error-texts.test.ts`).
- **The check stops there.** The client does not check whether an outcome, a star or a count is right, because that would be judging a run.
- **A lost run may have been saved.** Running the same program again is safe: the store never makes a result worse (task 02 SR-G3 to SR-G6).
- **No change to the server.** Everything Phase 05 needs is in the present API (`OBSERVED`).

### 3.7 One screen with states

The play screen keeps the screen name `level` and its way back to the map. Reading, building, running, playing and the result are states of this one screen, not entries of the screen list. The address and the history stay as they are (task 04 WR-W6).

### 3.8 Code preview

The preview is plain text made by one pure function. Its words come from the translation file, where each has the same text in both languages, as the names of the languages do. The exact text is fixed in the task contract.

### 3.9 Success and the next level

- **The star comes from `star` of the answer.** An empty star is shown only when that is false and the level read has a `star_target`. The app never compares `block_count` with the target, because that would be computing the star (FR-11, P5-Q6).
- After a successful run the app reads the list of the pathway once. The next level is the entry that follows the solved level in that list, if its state is not `locked`.
- The client computes no unlock: order and state are the server's. If the list cannot be read, or has no such entry, only the way to the map is offered.

### 3.10 Tests

- **No new test tool.** Plan 05's "component test" is replaced by unit tests of the pure logic with `node --test` and by browser tests of the built app.
- **Real traces.** Unit tests read the golden files in `internal/rules/testdata/golden/` as text, as other tests already read Go files. Browser tests use real answers of a real server. Replaced answers are used for what the real server does not give to a correct app; the task contract lists them (§9).
- **Test levels are test data,** made by `web/tests/support/levels.ts` and not content of Phase 06. The import refuses `repeat` before position 9 in Explorer and before 4 in Builder, and nesting before 9 in Builder (ADR 0002 §3.5). A tree with such a level therefore needs simple levels in front of it.
- **Touch** is emulated in Chrome. That does not replace a real tablet.

### 3.11 What this ADR and the contract extend

No approved ADR changes. ADR 0004 is not edited. These rules of task 04 describe Phase 04 and are extended by the Phase 05 contract when it is approved:

| Rule of task 04 | Extension |
| --- | --- |
| WR-C1 "holds only the calls of §2" | Plus the two calls of §3.6 |
| WR-C3, the general text for `level_locked`, `unknown_level` and `level_version_outdated` | Texts of their own, because the play screen can meet them and another try does not help. WR-C3 allows this |
| WR-M6 "In this phase it opens a placeholder screen … It does not call `GET /levels/{id}` or `POST /runs`" | The play screen takes the place of the placeholder, as WR-M6 foresees. **The map itself still sends neither call** |
| V-5, V-14, V-15, V-16 | Their tests and helpers know the two calls, the body of a run, the new texts and the new states. The task contract names files in its §3.12, not all of them |
| V-19 | The review command keeps the numerals of the play screen visible when it hides the words |

WR-M3 (no empty star) speaks of the map and stays. The word that names a reference solution stays forbidden in `web/src`.

## 4. Alternatives considered

| Alternative | Status | Reason not proposed |
| --- | --- | --- |
| Tapping plus a drag written by hand | Not chosen by the owner (P5-DR-1, B) | More work, and dragging by touch cannot be tested automatically in Safari and Firefox. Tapping is needed anyway. It can be added after the play tests |
| Tapping plus a drag package such as dnd-kit | Not chosen by the owner (P5-DR-1, C) | A new package, with unknown effects on the policy and on texts outside the translation file (`UNVERIFIED`) |
| Dragging as the only way | Not possible without changing WR-A3 | Not proposed |
| Keeping programs in `localStorage` | Not chosen by the owner (P5-Q4) | Changes WR-K1 and the storage format |
| Playback driven by `transitionend` or `animationend` | Rejected (Level 1) | Does not come with reduced motion or in a hidden page, and is hard to test |
| The client replays the program itself | Rejected | It would be a second interpreter (FR-10) |
| Screens of their own for playing, hint and success | Rejected (Level 1) | More ways back and focus changes, and the program would have to move between them |
| A shared file of counting cases for Go and TypeScript | Not proposed | Would change accepted Go tests. §3.3 gives the same assurance |
| A component test runner with a simulated page | Rejected | New packages (ADR 0004 §4) |

## 5. Consequences, risks and compatibility

- **Positive:** nothing new reaches the browser; one way of editing works for touch, mouse and keyboard; the client cannot disagree with the server about a result; the server does not change.
- **Editing by taps needs more taps** than dragging when a block has to go far. The insertion place and the move controls must be understood without reading. No automatic test can show that. The check without reading and the play tests can (task 04 V-19, plan 07).
- **Nobody has tried the shell on a real tablet, in Safari or in Firefox** (task 04 V-18, postponed). The play screen is the hardest screen for small hands, so a fault there may be found late. The owner accepted that this check does not gate the review (P5-Q7).
- **A reload loses the program.** Accepted by the owner (P5-Q4).
- **No phase plans an introduction to the editor for a first-time child.** The PRD does not ask for one, so none is specified. The play tests show whether it is missed.
- **More browser tests** need more time in CI. Whether the 15 minutes of the `web` job are enough is `UNVERIFIED`. The value is Level 1 (ADR 0004 §3.6).
- **Compatibility:** no migration, no change to stored data, Go code, API or packages. Taking the phase back means showing the placeholder again.

## 6. What this ADR deliberately does not decide

- The final hint texts and drawings, level titles and the 30 levels: Phase 06.
- The step limit of 200: open until Phase 06 (G-05). If it changes in `internal/rules/run.go`, the number in the client has to change with it (§3.6). Otherwise the client takes every longer answer as lost, although the run may be saved.
- Serving the build and the final device, privacy and play checks: Phase 07.
- The look of the board, the blocks, the character and the controls: Level 1 with the owner's approval of the drawings (task contract).
- Dragging after the MVP, sound, read-aloud, an introduction for beginners: not part of this phase.
- Who may reorder or retire levels after launch (OQ-02-2): the owner.

## 7. Open questions / required approvals

**Approvals requested (owner):** this ADR as a whole and the task contract. With them, the decisions P5-DR-1 and P5-Q1 to P5-Q7 are approved in a repository file.

**Level 2 matters, none open:** a package or browser download; any change to Go code, the API or its limits; storing a program or a result in the browser; dragging; a change to a rule of task 04 other than §3.11; a rule visible to a child that the PRD, this ADR and the contract do not settle.

## 8. Known source discrepancies (reported, not edited)

- Plan `05` line 7 ("Decision gaps: None blocking"), and lines 16, 33, 43, 80 and 121 (drag and drop, dnd-kit, tapping as a fallback): superseded by P5-DR-1.
- Plan `05` line 61 ("the terminal event for each outcome"): two of the five outcomes have none.
- Plan `05` line 66 ("component test"): the project has no such tool (ADR 0004 §3.2).
- Plan `05` lines 39 and 107: the hint text is excluded and also needed for "done". P5-Q2 settles it.
- Plan `05` §05.8 leaves out FR-05, FR-09, FR-13, FR-15, D-14 to D-16, NFR-05 and SP-01 to SP-05.
- `README.md` line 7 and plan `00` still describe an early project.

## 9. Traceability and related documents

| Source | Used for |
| --- | --- |
| `prd.md` FR-07, D-07; task 01 §3.2 | §3.2, §3.3 |
| `prd.md` FR-08 to FR-10, D-14, D-15; task 01 §3.4, §3.6 | §3.4, §3.6 |
| `prd.md` FR-05, FR-11, FR-13; task 03 §3.5, §3.6 | §3.6, §3.9 |
| `prd.md` FR-15 and the pathway table | §3.8 |
| `prd.md` NFR-03, NFR-04; task 04 WR-A | §3.2, §3.4 |
| ADR 0004 §3.1, §3.3, §3.8, §3.9 | §3.1, §3.4, §3.6, §3.7 |
| Scope-readiness findings P5-R1-01 to P5-R1-15, P5-R2-01, P5-R2-02 | §3.1 to §3.11 |
| Draft review findings P5-S1-01 to P5-S1-05, P5-S1-08, P5-S1-10 to P5-S1-12 | §2, §3.2, §3.4 to §3.6, §3.10, §3.11, §6 |
| `docs/tasks/05-play-experience.md` | the contract that uses these decisions |

## 10. Source identity

Drafted on branch `phase-05` at commit `8dbad2ca2dc17af4ab9829a9b051b28e3b004614`, tree `cb6ed4cfe63fd08c0015988b624805f0d93493cb`, which pins every tracked file. The working tree was clean before drafting. Checked with plain `sha256sum -c` on 2026-12-27.

```text
73311939f40eaaf90102dfa9011b80d9349c2575e1515d325e2cb190f1504b81  docs/prd.md
01c0760316869d6a76d0a310b2c91cde9808a27fe1180f434e20564280979317  docs/adr/0004-web-app-shell-toolchain-and-browser-conventions.md
0003b63938a246b64409aad2b79c959947b2f561647fadfc8c88bc519d3ba2f8  docs/tasks/01-rules-core.md
feeb691478fbbff0acd01ccacaeff54ed6e3ddebfd02047ae1cf55435b0ce7f1  docs/tasks/03-http-api.md
dc06820bd65d9f56cd00e85935666b8a3eb2287dbc10cf1bd9db9472bd211d70  docs/tasks/04-web-app-shell.md
04603a1c3e1cd1092950b22a4226d455fe0b24379c4b13a171489db5cf4c11c6  docs/implementation-plan/05-play-experience.md
6973795fc466a220ceffe76bd27e985e611b22514b8f600209d536c29f2551fb  internal/api/runs.go
84085d48ffed2bb6878908ac7925c6785db136fca441502d0e55448c0d080df7  internal/api/levels.go
0b736696f4c603e1f8afb5ea2c140e0b951ed19e250000761575b6130b437290  web/src/api/client.ts
b83e5afb7f56ba7b473806c747e2d1712b65e5e1efb01eb7fd71ecdf9ae42d26  web/src/app/state.ts
```

**Not confirmed (`UNVERIFIED`):** how setting styles from a script behaves under the policy; behaviour on a real tablet, in Safari and in Firefox; the time of the longer browser suite in CI.
