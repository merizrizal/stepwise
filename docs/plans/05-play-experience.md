# Phase 05 — Play Experience — Implementation Plan

## 1. Plan Identity and Objective

- **Plan status (planner self-assessment):** `PLAN_READY`. This is **not** plan approval, not `PREFLIGHT_PASS` and not permission to implement. The implementation preflight ran later, on 2026-12-27, on the contract and this plan: `PREFLIGHT_PASS`, recorded in §13. **Its closures in §13.3 are binding for the executor.**
- **Approval:** approved by the product owner on 2026-12-27 (the owner's message "I have reviewed. I approve and accepted the document", `REPORTED`), recorded by the committing session at commit time. The approved text is the version with SHA-256 `58f281dc0deb3b62a707ad32401c8fa0e2846f008f8030557a5a9e0bae4004bb`; only this line was changed when the approval was recorded; the later edits for the preflight record are listed in §13. No independent plan review was run. Approval alone authorizes no implementation. The preflight has passed (§13); next is a separate execution instruction.
- **Task boundary:** exactly the approved task contract `docs/tasks/05-play-experience.md` rev 3 (§4 in scope, §5 excluded), governed by the PRD and ADR 0001 to 0005. Nothing from Phases 06 and 07.
- **Objective:** a child opens a level, builds a program from blocks by tapping, runs it, watches the server's trace, sees success or a hint, and goes on (task §1).
- **Project mode:** **partially implemented.** Server, store, rules, level import and web app shell are accepted and merged (Phases 01 to 04). The play screen is a placeholder. `OBSERVED`.
- **Planning date:** 2026-12-27.
- **Repository base** (`OBSERVED`):
  - branch `phase-05`, HEAD `9c6f13cf4778261615e6888f84692d75238689f1`, tree `ad9cd9a384a55d976d20cfc3ff67277e58cc7c9e`;
  - parent `3991a2b3b19ef80d2534b98dac2bcad09f1b201e`, then `8dbad2ca2dc17af4ab9829a9b051b28e3b004614` (= `main`);
  - clean working tree, nothing staged, no stash, 388 tracked files. The only change at the end of planning is this file, new and untracked;
  - the local view of `origin/phase-05` equals HEAD. The remote was not fetched, so the state of CI on this commit is `UNVERIFIED`.
- **Approval and review history of the contract:**
  - The product owner approved ADR 0005 and task 05 on 2026-12-27, with P5-DR-1, P5-Q1 to P5-Q7, the corrections P5-S2-01 to P5-S2-05 and P5-V1 to P5-V25 (status lines, `DOCUMENTED`). Committed in `9c6f13c`.
  - Two independent draft reviews: rev 1 `CHANGES_REQUESTED`, rev 2 `DRAFT_SPEC_READY`. **Rev 3 holds only the five approved corrections and was not reviewed separately.**
- **Source-access limits:** none for the repository. The review reports are kept outside it and are evidence, not rules. What was read only in part is marked in §2.
- **Execution authorization:** **not granted** by this plan (§12).
- **Requested execution mode:** `UNSELECTED`. Recording a mode would not authorize it.
- **Executor compatibility:** checked by content against the installed `chunked-implementation` skill on 2026-12-27. It carries no version; SHA-256 of its files: `SKILL.md` `650a08ea0bd5bf39687ed1d408a2e093144335b820ce2faa8854fb6eded1a66a`, `core-safety-contract.md` `4d5ed44e7b5823d7a005933bbf198cd391224e98cff57fb2c932cae1e83dd614`, `delivery-execution-contract.md` `f1dbc726a84774a52c1420eb75a707a63ffc8190624088665e2adcf14c3f0c38`, `execution-policy.md` `1f367383c371aac18dd2fbdea1a930015b718a190ad711d070d2d8c2fb9a2f31`.
- **Controlling ladder:** **this document is the only controlling chunk ladder for Phase 05.** `docs/implementation-plan/05-play-experience.md` is a roadmap proposal. Where it differs (drag and drop, a drag package, "component test", a "terminal event" for each outcome, its estimate) the approved documents win. No technical design specification exists.

Smallest meaningful outcome within this scope:

```text
level map -> tap level 1 -> GET level -> tap blocks -> Run -> POST run once
  -> the character walks the trace -> success -> next level; or a hint -> change -> Run again
```

## 2. Source Materials and Authority

Hashes were verified at planning with plain `sha256sum -c` from the repository root: 84 of 84 OK (the 81 repository files below, the owner's global agent instructions and two working documents, the last three kept outside this repository). `OBSERVED`.

| ID | Source | Role and authority | Read at planning |
| --- | --- | --- | --- |
| S1 | `docs/prd.md` (v0.2, D-01 to D-24) | **Product truth.** Governs behaviour | In full |
| S2 | `docs/tasks/05-play-experience.md` (rev 3, approved) | **Delivery boundary:** GR rules, INV, V rows, authority, completion | In full |
| S3 | `docs/adr/0005-…` (rev 3, approved) | **Implementation constraint:** no package, editing by taps, playback from the trace, programs in memory, two calls | In full |
| S4 | `docs/adr/0004-…` (approved) | Constraint: package set, toolchain, storage, ID handling, policy | In full |
| S5 | `docs/tasks/04-web-app-shell.md` (rev 6, accepted) | Accepted behaviour to preserve; extended only by task 05 §3.12 | In full |
| S6 | `docs/tasks/01-rules-core.md`, `docs/tasks/03-http-api.md` (accepted) | Blocks, counting, runs, trace; level read, runs, errors | Task 01 §3.1 to §3.6; task 03 §3.5 to §3.7, §3.9 |
| S7 | `docs/adr/0001-…`, `0002-…`, `0003-…` (approved) | Go checks; import rules; limits and errors | ADR 0001 §3.2; ADR 0002 §3.5; ADR 0003 §3.7, §3.9 to §3.11 |
| S8 | `docs/implementation-plan/00`, `05`, `06`, `07` | **Proposals** and consumers | `05` in full, the others in part |
| S9 | `docs/plans/04-web-app-shell.md` | **Format precedent** only; its §13.3 shows planning faults to avoid | In part |
| S10 | Code and tests listed in §4 | Current-state evidence | Targeted; the client, the app state and the helpers mostly in full |
| S11 | The owner's global agent instructions; the handoff for this unit; the scope digest and the second draft review (all outside this repository) | Working rules; context, risks, evidence | In full |
| S12 | Installed `chunked-implementation` and planner skills | Executor contract (§8); form of this plan | Entry points and the references for a single plan and its execution |

```text
529d3c15866e3dea5766cfffd4daca2ce01e3e47c8a601fb32821160ec7ed9aa  docs/adr/0001-backend-layout-toolchain-and-ci.md
2ba244e8b01ace44e021020cd570f43de4f5b20290b7f54ad75bb269f3f67691  docs/adr/0002-persistence-level-store-and-sqlite-driver.md
58d5a36d7c0b228e4f64581e656cf14ffe3f8dbd5bb0e86b88a64cee56ea38ba  docs/adr/0003-http-server-api-conventions-and-operations.md
01c0760316869d6a76d0a310b2c91cde9808a27fe1180f434e20564280979317  docs/adr/0004-web-app-shell-toolchain-and-browser-conventions.md
af5eb5c277326078821a0515790eda2af231b6ebffbcab6c9c89fd83986b7556  docs/adr/0005-play-screen-editing-playback-and-program-state.md
f621fad781c893f26c8318d087caffa6c49114c8d6dee7ee5e4b2bf06b397212  docs/implementation-plan/00-implementation-overview.md
6a7e0b919036df8f4d59d63ef16757770ad413d933376cdb32e1abb1c75cb3f8  docs/implementation-plan/01-rules-core.md
b6275f3f7e5b66319f8d198aee88ef84caa11ab407c43161d0eb68c9ec89278e  docs/implementation-plan/02-persistence-and-level-store.md
61406913a0b13aa21d54a071fd12eb74303e02214e83a4b1028253fde0f6bcd6  docs/implementation-plan/03-http-api.md
bec15416dece9d04442c01f5388aa754b04e3a7092fb7c703f4df03b03badeb4  docs/implementation-plan/04-web-app-shell.md
04603a1c3e1cd1092950b22a4226d455fe0b24379c4b13a171489db5cf4c11c6  docs/implementation-plan/05-play-experience.md
173fcaa886d070b21df3c1140ab2fff8778235fcaeebefbf2c6288fc49c93e28  docs/implementation-plan/06-level-content.md
186a6bb17cf48f1d2bbcb90de7e1213ac69a5371391b1f4a9beb2eba80342fa4  docs/implementation-plan/07-packaging-and-launch-readiness.md
81daf3c24ecc5d4c7e97aa5eb5ad1f4ab7112c3a27d4f93dee5629400461fb6b  docs/plans/04-web-app-shell.md
73311939f40eaaf90102dfa9011b80d9349c2575e1515d325e2cb190f1504b81  docs/prd.md
0003b63938a246b64409aad2b79c959947b2f561647fadfc8c88bc519d3ba2f8  docs/tasks/01-rules-core.md
47cfdacb8d001def409b71db3fa169070a143852c696c42a6f6b2a44e09770b4  docs/tasks/02-persistence-and-level-store.md
feeb691478fbbff0acd01ccacaeff54ed6e3ddebfd02047ae1cf55435b0ce7f1  docs/tasks/03-http-api.md
dc06820bd65d9f56cd00e85935666b8a3eb2287dbc10cf1bd9db9472bd211d70  docs/tasks/04-web-app-shell.md
b59b6e65881702de947f7b4546ad9f0eae61341a06231fb68c86c843f8309a82  docs/tasks/05-play-experience.md
85cc4c392c65b02e53ab7e7905490df818e435183e6bb8787fc061497604cd09  .github/workflows/ci.yml
8cb2503c443f3598c1c0d03683e8e0b53a94fd350b45251344a92cbaf73c01de  go.mod
24bf32b0b94b1fd084238b2df1c77a788bc0f503e647e2f6b534ac549d26af8a  go.sum
e0505a79857d54d4576c81e1bd0e00cbffcd49cb8e7a97b000ca3678bc12e03f  internal/api/errors.go
84085d48ffed2bb6878908ac7925c6785db136fca441502d0e55448c0d080df7  internal/api/levels.go
008b80b62ed918b4d672ca407781f656f54671a75c30d9a31fbf6f3915975543  internal/api/limits.go
6973795fc466a220ceffe76bd27e985e611b22514b8f600209d536c29f2551fb  internal/api/runs.go
f07aaa2aac46742cd29a7874a89b9705990096bf47ed602bba9177dc67b644ce  internal/api/server.go
96da30f680c70a2cd40a6336f0846fbaaea72d4592f4a3cf46592e52a1cbda18  internal/api/unlock.go
405197623d26f74df803ec4460a084c1eca92a5f56128ba8fcfe55655810e9dc  internal/limit/limiters.go
46411b7f7b2a07b8856055b9a6b193678a00506389b1ab4ea08cbe06a5b52b32  internal/rules/client.go
515faecbe7ee06359295738369c745e20d4f9bcf2a4158b5a40c5bec6dd33258  internal/rules/count.go
8db5b894eb38b62c0ca9eb7e922c219d9483a64b2be2ff90ecf4b8af7ad2fb29  internal/rules/golden_test.go
51ace0d3ddd900e18e92be06e8be0b36a838a9499d8171895aa0e31612f2d7dd  internal/rules/level.go
55ca777bbe77e6d478f09310f89e83e152f5e5586744029baf53751e4fc9c513  internal/rules/level_validate.go
b079fdfdfa598c439b441772dc569408facc2d57e0f8cd7f1a505b4e762316f0  internal/rules/program.go
ac277c49a01115d56230a04f94f8a9dc8695e39df867ac33351c1db8b9e3eff4  internal/rules/program_validate.go
4290b2f2ab561d8cabd1ef86eb998647eecc3cb27f3b2ce9067ba8defe791df2  internal/rules/result.go
f89ed0ebf4cd2da02bd629c9371a1ed001b0d586ce0b8de9f2ef5825612bf820  internal/rules/run.go
08a70a5c175004d00f21a533312f5c615670c2d59159fedc20bd7b783502d875  README.md
5fce7701e5fd9849e462eff4b0054bf14c282d3ed4c4be74502526de1251f155  web/package.json
ef341f9fd81884811a57767117796a62e3f61e2a49255ff86feed82c617b8fe4  web/package-lock.json
3cdeee0c707cbbec47f8c4129f066dd162e4521b386a302f52aaabda3726f61c  web/playwright.config.ts
4724ad1146d4f6e20dafd18ab724928b281b5bc19db30ac23dc577de82a89e9e  web/src/api/client.test.ts
0b736696f4c603e1f8afb5ea2c140e0b951ed19e250000761575b6130b437290  web/src/api/client.ts
7ef3b40f88e4904983964c891e4a0b059e9bc7aac2ef271fdad99ac5c8ad085d  web/src/api/error-texts.test.ts
e3132dc8c99eea9449fa21856697238884de21addf90e2a545a4bd1de0405a1f  web/src/api/error-texts.ts
c4a82221ace463418ad0b7696ba78ee65be4d5a718c6d8fbdba839238f70db3e  web/src/api/outcome.ts
06a6a2790694342aee90fd790998c3f9959247e0f74c555099c77ce0ce4945d8  web/src/app/adding.ts
d9ea6a04b53e14b35ff754ae56f5f720bcf86a0a3985da562458e1334dd801e8  web/src/app/App.tsx
28869a54136fe42a31cb992a8ed665c474046edd6f48573f5aeae7704afe111a  web/src/app/cards.ts
c7d82f626ba6b9b792c41c04e24e25c438d6db42a9e84bcbe10e0623c0304e8d  web/src/app/controls.tsx
17eccd35372bac5aab8e1691d54aa9bc935915691be6c56fa81eac0c6a407e6d  web/src/app/fakes.ts
5652e9c93eb41dcf050e407d7e70ae1ef02722c63785bdfa414891f41aa82b9d  web/src/app/Frame.tsx
014a2d66419748c903c479f3831410007087217c71b0f54bdb0e51e64d5cd4da  web/src/app/map-reading.ts
ce0a85f425f1f6a8958898d256a1722a51aa130465aceef9f327ea43a7067f15  web/src/app/navigation.ts
4eb9284527ea94c7162339cd2e78280470962a3935f55b4bc765fe67a1db89da  web/src/app/ownership.ts
231aac75d9f9af4ee1c4892f8dd9108a988d1500373cb295f19f8d2ea3342a45  web/src/app/retry-wait.ts
b83e5afb7f56ba7b473806c747e2d1712b65e5e1efb01eb7fd71ecdf9ae42d26  web/src/app/state.ts
bcfab5235f493e355388608164586a04b3ed56c4a192ba266ea914b867d0c502  web/src/art/index.ts
3e366136043945c1cf20046da60dba1bac5c8cbf1798c94c685855db5745c6e3  web/src/screens/level-map.ts
5bda26db40507b4665c23dde8d71d33c469d9adfff2c4a52399cd21d5f873d3b  web/src/screens/LevelPlaceholderScreen.tsx
47a26fb5adbfd28aa72323e87d8e195316bc995d9e9eeabb884b1e30626e0a6b  web/src/screens/MapScreen.tsx
fc854258bf1f823f959c835ee0949f1ada8ee173368c3fa2e72c3df6be4b490e  web/src/storage/fakes.ts
1c2c4bc814ab37e1fbc19cacbfb3d118216e469b6f667be597ccaae094005ede  web/src/storage/format.ts
9d1f5c9b3b73eb48dbf6f61cbc4a97a18d12bd10286bf94cebcc718cdf12b476  web/src/storage/locks.ts
b87591e3f53dc6b5df83bf933514825a550f0666a2dae278d8a2f6a0ad35882c  web/src/translations.ts
f7937cd81430f7d9ea36b188ed5f13046eb2030228f4b2675863de4f0552a9c5  web/tests/checks/id-handling.test.ts
8fa5b5be3da0dd9921a98f4cec17c5a1063f4481d57e0ebdd78e2eff8b75230a  web/tests/checks/keys.test.ts
c3109719531a1f8670df8509dbaaf07d2f7f992191d917ed2701f5a74b749a93  web/tests/checks/placeholders.ts
7c13f26ca8e7540aa3a7727abea17395b9561013608ff11ad68679c181cd3c3d  web/tests/child-safety.spec.ts
1cb4395e0f90eeb9616e48d993d165d614779dcc32d5cc96df5c1aabb315abdd  web/tests/every-screen.spec.ts
fd9181a99d1b327009ce6588eb359b1f75d6b7b9f1a0497e0f7c964eae3a8a40  web/tests/map.spec.ts
41cc9a2bc856eb31f79331a7e5ae487a042aaca9b811ef1a5ef9cd84bb052739  web/tests/support/capture.ts
37d18d76610e9e843bd37df35d0cca9faaeb889a3e1f9327c12d9580b2bed0b7  web/tests/support/held.ts
4c29734bfb427fadedb2f238bbb23c15125c92caa17ed4084f652879479724d9  web/tests/support/levels.ts
5ca2c0f177f84d63bbe544ae28aaccd1c0fd68555947460cf4bc830e5167d9c7  web/tests/support/preview.ts
ad18af5ce9426be72deb0e442987714fe5e6a053b4bcbc0c1ff0eaf3529e4aa2  web/tests/support/review.ts
1286c64f4e22e23eccc17ee60510e6f74ad0f755466eae0766cc9a5d5474918e  web/tests/support/server.ts
a1f8de05a057bd5fd0951be72224aa99a42fe6bf515d97e04a4665eb8205edb7  web/tests/support/visit-screens.ts
c7decc2e5741284ac01dd96dc3afcd886c6a037d5f0c8e133041565543bba6ca  web/vite.config.ts
```

The tree hash of §1 pins every other tracked file. This plan is not in the block: once it is committed, the execution instruction names its hash and Chunk 0 checks it. Files of `web/src` and `web/tests`, and perhaps one line of `.github/workflows/ci.yml`, change **by plan**; from then on their expected content is the hash above plus the reviewed diffs of the chunks. Every other file of the block stays as it is.

**Precedence:** the PRD governs behaviour; ADRs 0001 to 0005 constrain implementation; task 05 is the delivery boundary; tasks 01 to 04 and the code are accepted behaviour to preserve, except where task 05 §3.12 extends task 04; roadmap plans are proposals. Words such as "draft", "proposed", `REPORTED`, "The owner has accepted none of them yet" and "No review has checked them yet" inside ADR 0005 and task 05 describe the time of writing. That is not drift.

**V numbers.** Task 04 and task 05 both have V-1 to V-20 with other meanings. In this plan a V number without a task means **task 05**.

**Privacy rule (mandatory for every tracked file and all executor output that lands in the repository):** no absolute local path, user or host name, e-mail address, machine detail or handoff location. Outside documents are named by role.

## 3. Scope and Guardrails

**Included** (task §4, cited, not copied): the play screen in `web/src/` with its logic, texts and drawings; the client, the app state and the error texts as far as task §3 needs it; removal of the placeholder screen; tests, checks, helpers, the review command and the two forms in `web/tests/`; `timeout-minutes` of the `web` job only after a measurement; `README.md` only if a command for developers changes (none is expected).

**Excluded** (task §5): final hint words and drawings, the 30 levels, level titles, `levels/`, the question of the 200 steps (Phase 06); serving the build, Docker, HTTPS, final device and privacy checks, play tests (Phase 07); dragging in any form; undo, clearing everything, a choice of speed, stepping by hand; an introduction for beginners; showing the star target or a best count; sound, read-aloud, offline play; storing programs or results; push, merge, deploy.

**Protected:** every Go file, `go.mod`, `go.sum`, `web/package.json`, `web/package-lock.json`, the storage format, the `go` job, triggers and permissions of `ci.yml`, the PRD, all ADRs, tasks and plans. **No chunk needs a change to a Go file or to the package set.** If one seems to, stop (Level 2).

**Invariants** (task §6): INV-1 to INV-10, mapped in §5.2. In short: the server alone judges; no second interpreter in the client; no reference solution; no personal data and no free text; one origin, one address, no history entry; the player ID stays in its places; no program is shown to another player; storage and packages unchanged; accepted code unchanged; Level 2 matters are reported.

**Authority** (task §10):
- **LEVEL_0, autonomous:** compiling, debugging, tests, fixtures, temporary servers and databases, in-scope repairs; installing the committed lockfile once the grant of §8.2 exists.
- **LEVEL_1, choose and record the reason:** names of files and components, layout and look, how the insertion place is chosen and shown, the speed within GR-A4, how a transition looks, wording and drawings (the owner approves them, GR-T2), line breaks of the preview, state handling, test structure, the time limit of the `web` job after a measurement.
- **LEVEL_2, stop and ask the owner:** a package, version or browser download; dragging; any change to Go code, the API, its limits or the schema; anything stored in the browser beyond WR-K1; a change to the PRD, D-01 to D-24, P5-DR-1, P5-Q1 to P5-Q7 or P5-V1 to P5-V25; refusing an empty program; a weaker invariant or rule of task 04; a rule visible to a child that the approved documents do not settle; a needed edit of an approved document.

## 4. Current State and Baseline Strategy

Every new file name in this plan is **`PROPOSED`**; names are Level 1. Chunk 0 and each chunk confirm the observed seams before relying on them.

### 4.1 Checks at planning

| Check | State at planning | Result |
| --- | --- | --- |
| Repository identity, hashes, absence of this file | ACTUALLY_RUN | As §1 and §2 |
| Tool versions | ACTUALLY_RUN | go1.27.5; gcc 15.2.0; Node 26.15.1; npm 11.21.3; Google Chrome 159.0.8154.112; no Playwright browser cache; no `gh` |
| Go module graph without network (`go list -deps ./...` with `GOPROXY=off`) | ACTUALLY_RUN | exit 0. It lists only; build and tests are Chunk 0 |
| npm packages of the committed lockfile for this machine | ACTUALLY_RUN (read-only comparison of checksums with the npm cache) | 5 of 28 present, 23 missing; `web/node_modules` does not exist |
| Go baseline | NOT_RUN | `REPORTED` for the same code: 2089 pass, 0 fail, 2 skipped (`TestPerfRunP95AtTheStepLimit`, `TestClassroomThirtyClients`) |
| Web baseline | NOT_RUN | `REPORTED`: 681 unit tests, 15 build checks, 515 browser tests; 477 s for 514 browser tests with one worker |
| CI for the base commit | NOT_RUN | `UNVERIFIED` |

**Known pre-existing risk of a failure by chance:** `web/tests/storage.spec.ts` line 1158, about once in 600 runs (`REPORTED`, cause not traced). It is reported when it happens, never retried silently.

### 4.2 Observed seams

- **Entry:** `tapLevel` in `web/src/screens/level-map.ts` calls `place.openLevel({ id, version, position, pathway })`; the screen `level` shows `LevelPlaceholderScreen`; its way back is the map.
- **Client:** `apiClient` in `web/src/api/client.ts` has eight calls, 15 s for reads and 25 s for changes, and a body type that knows only `language` or `code`. `readAnswer` with an `ExpectedAnswer` gives `success`, `not-known`, `refused` or `lost`; a wrong form is `lost`; `rate_limited` carries `waitSeconds`.
- **App state:** `web/src/app/state.ts` ties modules for each concern: `screenNavigation` with a number for each visit, `runningActions` (one action for each player, across visits), `retryWait` (one wait for the page, with a margin), `mapReading` (one reading for each visit), `cards.markUnknown` for a `401`, `messages.show(visit, …)`. `openPlace` forgets the level when its screen is left. `comeBack` opens a new visit of the same screen after a return from the page cache.
- **Controls:** `Control` in `web/src/app/controls.tsx` has `isBusy`, `isOff` and `isChosen`.
- **Tests of logic:** `node --test` for `.ts` only. `FakeClock`, `FakeStorage`, `FakeLocks` in `web/src/storage/fakes.ts`; `FakeClient` in `web/src/app/fakes.ts`, whose answers come when the test says so and whose type needs every call of the client.
- **Golden files:** seven in `internal/rules/testdata/golden/`, results only; level and program of each stand in `internal/rules/golden_test.go`. `const MaxSteps = 200` in `internal/rules/run.go`.
- **Browser tests:** `support/server.ts` (a fresh server and database for each test, an import beside it), `support/levels.ts` (straight ways only: Explorer 5 by 5, Builder 6 by 6, at most 12 blocks; every version of a level has the same content), `support/held.ts` (held answers, waiting until an answer was read), `support/preview.ts` (the policy), `page.clock`, `hasTouch` in six specs. `moving.spec.ts` starts Chrome with its page cache.
- **Measuring:** `every-screen.spec.ts` has 800 by 1280, 1280 by 800 and 1366 by 768, both languages, and demands a way, a state and an action for each screen.
- **A real `429` for a run** is reached in `web/tests/levels-helper.spec.ts`; `Retry-After` is about 1 s.
- **Import rules:** `repeat` from position 9 (Explorer) or 4 (Builder), nesting from 9 (Builder), at most 15 levels in a pathway.

**These do not exist:** a component test runner; automation for Safari or Firefox; levels with walls on the way, turns, repeats or nesting; any test of an animation; a test that reads `MaxSteps`.

### 4.3 What is tied to the present state

Chunk 0 searches again; this list may be incomplete.

| Tie | Where | Changes in |
| --- | --- | --- |
| Eight calls; the request body; the type of the fake client | `client.ts`, `client.test.ts`, `app/fakes.ts` | Chunk 3 |
| `/levels/` and `/runs` are forbidden in all of `web/src`, comments included; planted lines and the test of a moved or emptied module | `web/tests/checks/id-handling.test.ts` | Chunk 3 |
| Exactly four different error texts; the uses of error texts by pictures | `error-texts.test.ts`, `web/tests/checks/art.test.ts` | Chunk 4 |
| The list of drawings and word groups, all approved today | `placeholders.ts`, `keys.test.ts`, `art.test.ts` | every drawing chunk, Chunk 4, Chunk 5 |
| The mark of the screen `level` (its picture and number) | `web/tests/support/visit-screens.ts` and its recipe | Chunk 15 |
| States, actions and the picture "not there yet" of the screen | `every-screen.spec.ts`, `art.test.ts`, `moving.spec.ts` | Chunk 15 |
| Neutral picture, one button, and exact request lists after opening a level | `map.spec.ts` | Chunk 15 |
| The session that visits every screen; allowed calls | `child-safety.spec.ts`, `support/capture.ts` | Chunk 15 (level read), Chunk 31 (run) |
| The number that stays visible with hidden words, found by the structure of the placeholder | `support/review.ts` | Chunk 15, Chunk 33 |
| Opening a level in the app state | `web/src/app/state.test.ts` | Chunk 15 |
| Lines of the two forms that describe the placeholder | `web/tests/review/devices.md`, `without-reading.md` | Chunk 15, Chunk 33 |
| `main ol[translate="no"] > li` means characters of a recovery code | `support/capture.ts` | avoided by DA-16 |

## 5. Requirement-to-Chunk Coverage

All IDs are those of task 05. "Built" is the chunk that implements the item, "Proof" the chunk whose checks prove it. Chunk 34 runs every mandatory proof again. In the evidence column a number with a colon names the chunk. The counts were recomputed from the committed contract at planning. IDs with "T-", "N-", "E-", "A-" and "C-" followed by a number in §5.4 to §5.6 are local to this plan.

### 5.1 Rules (task §3): 69 rules

| ID | Required behaviour (short; the task governs) | Built | Proof | Evidence |
| --- | --- | --- | --- | --- |
| GR-O1 | One level read for each visit; a waiting sign and no older level meanwhile | 10, 15 | 10, 15 | 10: asked many times in one visit, the fake client has one call, and a new visit gives a second; 15: the request log has one level read for each visit, and with a held answer the page shows the sign and not the level before |
| GR-O2 | The answer is the level; a run names its version | 2, 10, 22 | 2, 22 | 2: every member is taken from the answer; 22: an import adds a version between the map and the opening, and the run body names the version that was read |
| GR-O3 | Number, board, editor and Run; no title | 15, 17, 22 | 15, 22 | 15: number and board; 22: all four are there, and the screen has no other text than the listed ones |
| GR-O4 | A failed reading offers another try; `404` offers the map and no other try | 10, 14, 15 | 10, 15 | 10: the two states differ; 15: lost, `500` and wrong form (replaced) and a real `404` after an import: the controls are counted in both cases |
| GR-B1 | Every cell, wall, start, goal and the character at its place, 5 by 5 to 8 by 8 | 14, 15 | 15, 30 | 15: the place of each cell of a level with walls equals the level read; 30: 5 by 5 and 8 by 8 at three sizes |
| GR-B2 | Shapes differ, not only colours; four directions can be told apart in grey | 14, 15 | 14, 30 | 14: no two drawings are equal apart from colour; 30: grey pictures of wall, goal, start and the four directions differ |
| GR-B3 | The board cannot be tapped | 15 | 15 | 15: no button inside the board; a tap on cells changes neither the page nor the request log |
| GR-B4 | The board has a name from the translation file | 14, 15 | 15, 30 | 15: accessible name in both languages; 30: in every state |
| GR-E1 | Palette is exactly `allowed_blocks`; icons for Explorer, icon and short word for Builder; names in both | 16, 17 | 17 | 17: a level with a small palette and one with all blocks, in both pathways: names in order, words only for Builder |
| GR-E2 | One tap puts the block at the visible insertion place | 6, 17 | 6, 17 | 6: start, middle, end, inside a `repeat`; 17: exactly one visible place, and the new block stands where it was |
| GR-E3 | Every place and every change by single taps and by keyboard | 6, 17, 18 | 6, 18 | 6: from every small program every other one can be reached; 18: one nested program built and changed by mouse, by touch and by keyboard alone |
| GR-E4 | No drag | 17, 18 | 18 | 18: a mouse drag and a touch drag over blocks leave the program as it was; a source check finds no drag or pointer-move handler in `web/src` |
| GR-E5 | Count 2 to 9 by buttons; a new `repeat` has 2 | 6, 18 | 6, 18 | 6: 2 and 9 are the ends; 18: buttons only, no field, slider or list on the page |
| GR-E6 | No `repeat` in a `repeat` where nesting is off; at most two deep where it is on | 6, 18 | 6, 18 | 6: adding and moving, also a `repeat` that holds one; 18: both kinds of level on the screen |
| GR-E7 | Counter with `max_blocks`; a `repeat` counts 1 plus its content | 1, 17 | 1, 17, 22 | 1: the examples of task 01 R-P5; 17: numerals after each change; 22: the number equals `block_count` of the real server for flat, repeated, nested and empty programs |
| GR-E8 | At the longest program only adding is refused | 6, 17, 18 | 6, 17, 18 | 6: at `max_blocks` each other action works; 17: a further block is refused; 18: move and count still work |
| GR-E9 | Each refusal is answered with a picture, for Builder also words; a control with nothing to do rests | 6, 16, 17, 18 | 17, 18 | 17: the answer at the longest program; 18: the answer to nesting; first and last place, 2 and 9 rest and give no answer |
| GR-E10 | Removing a `repeat` leaves its content | 6, 17 | 6, 17 | 6: order kept at every depth; 17: one tap lowers the counter by one |
| GR-E11 | Empty programs and empty repeats can run | 1, 22 | 22 | 22: Run is on for both, and a real server answers |
| GR-E12 | The editor never says whether a program will work | 17, 22 | 22 | 22: before Run a right program, a wrong one and one with too many blocks for the star differ only in blocks, counter and preview; the rest of the page is compared as text and as names |
| GR-E13 | No change from the tap on Run until the result, and during a repeated playback | 11, 22 | 11, 22 | 11: every editor action in each of these states changes nothing; 22: the controls rest on the screen; an old run does not hold the program (29) |
| GR-V1 | A read-only preview for Builder only | 5, 19 | 19 | 19: it follows each change, is no editable element, and Explorer has none |
| GR-V2 | The exact text | 5 | 5, 19 | 5: each block, nested and empty `repeat`, empty program; 19: the same text on the page with white space read as one space |
| GR-V3 | Four code words, the same twice in the translation file | 5 | 5, 19 | 5: a test over the four keys; 19: the text is equal after the language is changed |
| GR-R1 | One tap, one run; Run shows that it waits | 9, 22 | 9, 22 | 9: five calls give one client call; 22: five quick taps, one request whose body is the program that was meant |
| GR-R2 | No run by itself | 9, 11, 22 | 22, 28 | 22: none after opening, change, leaving and time passing; 28: none after a return from the page cache |
| GR-R3 | No outcome, star or hint before the last step or a skip | 7, 11, 22 | 7, 23 | 7: the result is asked for at every step; 23: page and announcements hold no result word or picture before the end |
| GR-R4 | Refused or lost: the program stays; another try only where it helps; Run rests after `403`, `404`, `409` | 4, 11, 22, 26 | 11, 26 | 11: the state after each code; 26: Run rests after `403` and `404` for the whole visit; after `409` it works again once the level is read again, with the new version in the body; the general text for `422` and its row (P5-V25) |
| GR-R5 | One wait on this page after `429`, for every level and player | 9, 22, 27 | 9, 27 | 9: fake clock, both `limit` values, also when the `429` comes after leaving; 27: a real `429`; Run shows the waiting sign on another level, for another player and in a new visit, and works after the time |
| GR-R6 | In a new visit the program can be changed; Run waits for the old run; another player can run at once | 9, 11, 22 | 9, 29 | 9: one run for each player across visits; 29: held answer, a change, a tap on Run that sends nothing, then one tap and one request; the other player's run is sent at once |
| GR-A1 | The board shows the start and then each entry of the trace, none left out | 7, 22 | 7, 23 | 7: the seven golden traces step by step; 23: real answers for all five outcomes |
| GR-A2 | Moving, turning, goal visible; at a wall or edge the character tries and stays | 7, 14, 22 | 7, 23 | 7: a wall and an edge in each direction; 23: cell and direction after each step |
| GR-A3 | The running block is marked, for both pathways; no round number | 7, 22 | 7, 23 | 7: paths of nested repeats; 23: exactly one marked block, by more than colour |
| GR-A4 | One fixed speed from 250 to 600 ms | 7 | 7 | 7: the value lies in the range and is one constant; no other module holds a step time |
| GR-A5 | Pause and go on, back to start, skip | 7, 20, 22 | 7, 23 | 7: each at the first, a middle and the last step; 23: the same on the screen with the page clock, and the request log does not grow |
| GR-A6 | The result follows the last step, or at once without steps | 7, 22 | 7, 22 | 7: no steps, one step, 200 steps; 22: an empty program on a real server |
| GR-A7 | Reduced motion: no transition, everything else the same | 22 | 23 | 23: with the setting on, the computed style has no transition or animation, and the steps and their times are the same |
| GR-A8 | The result is announced each time it is shown, single steps never | 22 | 23 | 23: a record of every change in live regions during many steps: nothing, then one announcement; after back to start and a second playback one more |
| GR-A9 | Board and controls are in view when playback begins | 22 | 22, 30 | 22: at one size; 30: three sizes, 20 blocks, after the child has scrolled to the end of the program |
| GR-A10 | One effect of each control in each state | 7, 11, 22 | 7, 11, 23 | 7: the part of the table about a running, held and ended playback; 11: the whole table with Run and the editor; 23: every control and Run in each state on the screen |
| GR-F1 | A hint for each failure and pathway | 21, 22, 24 | 21, 24 | 21: eight different hints; 24: four outcomes in two pathways, picture alone for Explorer, one sentence more for Builder |
| GR-F2 | What Builder marks | 11, 24 | 11, 24 | 11: the mark for each outcome; 24: the last block, the end, the end of an empty program, no block for `step_limit`; Explorer has no mark |
| GR-F3 | The program stays; the first change takes hint and mark away; Run works without a change | 11, 24 | 11, 24 | 11: each editor action as the first change; 24: on the screen, character at the start again, and a second Run unchanged sends the same body |
| GR-F4 | Draft hints carry a `waitsFor` | 21 | 21, 34 | 21: the list names every new drawing and word group; 34: the list is in the report |
| GR-F5 | All eight hints exist | 21, 24 | 21, 24 | 21: a type that needs all eight; 24: the Explorer hint for `step_limit` with a replaced answer |
| GR-F6 | Hint and marked place in view together without scrolling by the child | 24 | 24 | 24: 20 nested blocks with the failure at the last one, and at the end behind them, at three sizes: both boxes are inside the window and do not cover each other |
| GR-S1 | Success for `reached_goal` only | 11, 20, 22 | 11, 25 | 11: each outcome; 25: a replaced `reached_goal` after a step beside the goal is success, and `ended_short` on the goal cell is none |
| GR-S2 | Star from the answer; empty star only with a target | 11, 20, 25 | 25 | 25: true, false with a target, false without one, and a replaced `star` that does not fit the count |
| GR-S3 | The screen speaks of this run only | 20, 25 | 25 | 25: a star earned before, then more blocks: empty star here, star on the map, no word about a loss |
| GR-S4 | One list read; the next entry opens if it is not locked | 12, 25 | 12, 25 | 12: order, state and missing entries; 25: one list read, and the new screen has the ID and position that the list names |
| GR-S5 | Otherwise only the map; waiting sign meanwhile; `401` follows WR-P5 | 12, 25 | 12, 25 | 12: lost, refused, last, not in the list; 25: with a held list a waiting sign stands in the place of the control and the way to the map works; a `401` on that list leads to the start screen with the card marked |
| GR-S6 | The map and playing again are always there | 25 | 25 | 25: in every success state both controls are found and work |
| GR-S7 | The first change or playing again takes the success away; the program stays | 11, 25 | 11, 25 | 11: state after both; 25: control for the next level gone, character at the start, program unchanged, no request |
| GR-K1 | An unfinished program is there again, for each level opened | 8, 17 | 8, 28 | 8: two levels, one player; 28: leave and open again, with two levels |
| GR-K2 | It ends with reload, start screen and another player | 8 | 8, 28 | 8: each change of player and the closed player; 28: each on the screen; another player on the same level sees an empty program |
| GR-K3 | Nothing in storage, address or history | 8 | 28, 31 | 28: exact storage content, address and history length after each step; 31: over the whole session |
| GR-K4 | After a success an unchanged program is dropped at the next opening, a changed one is kept | 8, 9, 11 | 8, 28 | 8: unchanged, changed, changed back; counted from the answer and for one version; 28: also when the child leaves before the playback ends |
| GR-K5 | A kept program that no longer fits is dropped, and the app says so | 8, 10, 17 | 10, 28 | 10: blocks, nesting and length each; 28: an import changes the level: told when dropped, not told when it still fits (P5-V15) |
| GR-K6 | Leaving asks nothing | 11, 17 | 28 | 28: one tap on the way back leads to the map from building, waiting, playing and each result |
| GR-C1 | Ten calls and no other | 3 | 3 | 3: the list of calls is compared with the client; only `api/client.ts` holds the two new addresses, and a planted line elsewhere is found |
| GR-C2 | Wrong forms count as lost; nothing is judged | 2 | 2 | 2: each wrong form of task 05 V-1 is lost; a trace that does not follow from the program is accepted |
| GR-C3 | A late answer shows nothing and moves nobody, except a `401` of the player still open | 9, 12 | 9, 29 | 9: each end after leaving; 29: on the map, the settings, another player, another level and the same level again |
| GR-C4 | Own texts for three codes | 4 | 4, 26 | 4: each code is on one list, and the texts differ; 26: real `404`, `409` and `403` show their own text |
| GR-C5 | The step limit stands once and equals `MaxSteps` | 2 | 2 | 2: read from `internal/rules/run.go`; a changed copy of that text makes the same test function fail |
| GR-T1 | Every word in both languages, every drawing bundled and listed | 4, 5, 14, 16, 20, 21 | 14, 16, 20, 21, 34 | each drawing chunk: type check, lint, `art.test.ts`, `keys.test.ts` and the placeholder test pass with the new entries; 34: the whole list |
| GR-T2 | Simple own drawings and draft words; the owner approves | 4, 14, 16, 20 | 14, 16, 20, 34 | each new or changed subject has a `waitsFor`; 34: the list of what waits is in the report. The approval is an owner step |
| GR-T3 | A numeral for the count; content visibly inside a `repeat` | 16, 17, 18 | 17, 30 | 17: numeral and enclosing shape; 30: the box of each inner block lies inside its `repeat`, two levels deep, also in grey |
| GR-T4 | 48 by 48, no sideways scrolling, 8 by 8 with 20 blocks | 15, 17, 18, 22 | 30 | 30: measured in every state, both languages, three sizes |
| GR-T5 | Focus is never lost | 15, 17, 18, 22, 24, 25 | 17, 30 | 17: after removing first, middle, last and only block; 30: after every change of state, by keyboard through the whole loop |

### 5.2 Invariants (task §6): 10

| ID | Short form | Built or preserved | Proof | Evidence |
| --- | --- | --- | --- | --- |
| INV-1 | The server alone judges | 9, 11, 12 | 23, 25 | named in no V row. 23: a replaced outcome that does not fit the last event is shown as it came; 25: the same for a `star` that does not fit the count, and the next level follows a replaced list |
| INV-2 | No second interpreter | 7 | 7, 23 | 7: the module gets no program and no walls; 23: a replaced trace with a turn whose entry lies two cells further is shown as it came |
| INV-3 | No reference solution asked for, shown or named | 3 | 3, 31 | 3: the source rule on that word is unchanged and still finds its planted line; 31: no answer, page or storage holds it |
| INV-4 | No personal data, no free text | 17, 22 | 31 | 31: bodies hold only `language`, `code` or the members of a run; no text field in any state |
| INV-5 | Same origin, the policy, one address, no history entry | 15, 22 | 22, 31 | 22: the moving character raises no policy violation; 31: one origin, one address, history length unchanged |
| INV-6 | The player ID stays where task 04 INV-2 allows it | 3 | 3, 31 | 3: header only; 31: no ID in page, storage beyond the list, address, console or bodies |
| INV-7 | One player's program is never shown to another | 8 | 28, 29 | named in no V row. 28: another player on the same level, also after a failure; 29: another player while the first one's run waits and when its answer comes |
| INV-8 | Storage format and package set do not change | every chunk | 31, 34 | 31: exact storage content; 34: `package.json` and lockfile byte-identical |
| INV-9 | Accepted Go code and contracts do not change | every chunk | 34 | 34: hashes of §2 and `git diff --stat` |
| INV-10 | A Level 2 matter is reported, never decided | every chunk | 34 | named in no V row. 34: the report lists every Level 1 choice and every open question, with the statement whether a Level 2 matter came up |

### 5.3 Verification rows (task §9): 20

V-1 to V-18 are for the executor; V-19 and V-20 need a person.

| V | Chunks | Evidence expected |
| --- | --- | --- |
| V-1 | 2, 3 | Ten calls; each wrong form is lost; both limits equal; the changed copy is found |
| V-2 | 1, 22 | Equal counts in the unit examples and in the real answers |
| V-3 | 6 | Every result is valid for the level; a refused action returns the same state; random actions from a fixed seed |
| V-4 | 17, 18, 22 | Three ways of input; answers and resting controls; the body equals the program that was meant; the comparison before Run |
| V-5 | 5, 19 | The exact text of GR-V2, on the page too |
| V-6 | 10, 15, 22, 28 | Each opening case; the run names the version read; a kept program that no longer fits |
| V-7 | 22, 26, 27 | Each row of the first table of task 05 §7; the real `429` in the four places |
| V-8 | 7, 11, 22, 23 | Position and direction at each step; the table of GR-A10; replaced trace and outcome; announcements |
| V-9 | 24 | Hint and mark for each case, both in the window at three sizes |
| V-10 | 12, 25 | Star, next level and going on, for each case |
| V-11 | 8, 28 | Kept and dropped as stated; exact storage and address after each |
| V-12 | 9, 29 | The open screen does not change, with the one exception |
| V-13 | 4, 5, 14, 16, 20, 21, 34 | No finding in texts and drawings; the list of what waits |
| V-14 | 15, 30 | Measured sizes, names, focus, places and grey pictures in every state |
| V-15 | 15, 31 | No finding; each planted fault is found. The rule for the level read comes in 15, the rule for a run in 31 |
| V-16 | 32 | The whole loop in both pathways, a reload and a recovery code |
| V-17 | 34 | All commands, the diff, the hashes and the suite time |
| V-18 | 34 | The rule table: GR ID, V row, test name, result |
| V-19 | 33 | **By a person.** 33 prepares the form and the review command; not done until the owner has done it |
| V-20 | 33 | **By a person.** 33 prepares the form and the hidden words; not done until a person has done it |

### 5.4 Domain outcomes and edge cases (task §7): 8 answers and 22 other cases

| ID | Answer to a run | Chunks | Evidence |
| --- | --- | --- | --- |
| A-1 | `200`, form as in GR-C2 | 22, 23 | Real server, all five outcomes |
| A-2 | `401 unauthorized` | 26, 29 | Player deleted beside the page; start screen, card marked |
| A-3 | `429 rate_limited` | 27 | A real one; the program stays and can be changed |
| A-4 | `409 level_version_outdated` | 26 | Import of a new version beside the open level; the control reads again, then GR-K5 |
| A-5 | `404 unknown_level` | 26 | Import that retires the level; the way to the map, Run rests |
| A-6 | `403 level_locked` | 26 | Import that puts an unsolved level in front; the way to the map, Run rests |
| A-7 | `422 invalid_program`, `400`, `413`, `415` or another code | 26 | Replaced answers for each code of the row and an unknown one; no detail on the page |
| A-8 | `500`, no answer, not JSON, or a wrong form | 26 | Replaced `500`, no answer, no JSON, wrong form; the text claims neither solved nor unsolved |

| ID | Case | Chunks | Evidence |
| --- | --- | --- | --- |
| C-1 | Run is tapped five times quickly | 9, 22 | One request in the log |
| C-2 | Run with an empty program | 22 | One request, `ended_short`, result at once |
| C-3 | A program with 200 steps | 7, 23 | A nested Builder level on a real server; each step in the unit test, skip on the screen |
| C-4 | The goal is reached while blocks remain | 7, 23 | Golden file `goal_with_blocks_left` and a real run |
| C-5 | A level without a star target is solved | 25 | A test level without a target: no star of any kind |
| C-6 | A level whose star was earned before is solved with more blocks | 25 | Empty star here, star on the map |
| C-7 | Back to start during a playback, then go on | 7, 23 | The same steps, no request |
| C-8 | Back to start after the result, then go on | 7, 23, 25 | After a failure and after a success; the result is hidden, then shown again |
| C-9 | The child goes back while a run waits | 29 | The map without a message; solved at the next reading; `401`: start screen |
| C-10 | The child opens the same or another level while a run still waits | 29 | Editing works, Run waits |
| C-11 | The child goes back during the playback of a success | 28 | Solved on the map; the next opening is empty |
| C-12 | The child changes the program after a success, goes back and opens the level again | 28 | The changed program is there |
| C-13 | The last level is solved | 25 | No control for a next level |
| C-14 | An import puts a level behind the solved one | 25 | The list names a level that the map did not have |
| C-15 | An import locks the open level again | 26 | As the `403` row |
| C-16 | The same player plays in two tabs | 32 | Two pages of one browser context; the better result stays |
| C-17 | The player is deleted in another tab | 26 | The next run gives `401` |
| C-18 | Another player opens the same level | 28 | Empty program |
| C-19 | The browser's Back button | 28 | With and without the page cache: leaves the app; on return a new level read, the program, no run |
| C-20 | Reload | 28 | Start screen; opening again is empty |
| C-21 | A repeat with content is moved into a repeat on a level without nesting | 6, 18 | Refused with an answer, program unchanged |
| C-22 | Eleven blocks of twelve, then a `repeat` is added | 6, 17 | Twelve, then refused |

### 5.5 Extensions of task 04 (task §3.12): 5

| ID | Task 04 | Chunks | Evidence |
| --- | --- | --- | --- |
| E-1 | WR-C1: the calls of the client | 3 | The list of ten; the test that counted eight now counts ten |
| E-2 | WR-C3: general text for three codes | 4 | `error-texts.test.ts` expects seven different texts, and `invalid_program` keeps the general one |
| E-3 | WR-M6: the placeholder screen | 15 | The placeholder and its style file are gone; `map.spec.ts` still shows that the map sends neither a level read nor a run |
| E-4 | V-5, V-14, V-15, V-16 of task 04 with their tests and helpers | 3, 4, 15, 17, 18, 22, 24, 25, 26, 31 | Each named file changes in the chunk that makes it untrue, see §4.3; the rule on the word for a reference solution stays |
| E-5 | V-19 of task 04 and the review command | 15, 33 | The number of the level stays visible from 15 on; count and counter from 33 on, checked by a test |

### 5.6 Traceability (task §8): 33 rows and 4 inputs

The dispositions of task §8 hold. A row that is deferred or already accepted names the chunk that preserves or supports it.

| ID | PRD item and requirement | Chunks | Evidence or note |
| --- | --- | --- | --- |
| T-1 | Goal: Playing within one minute, no sign-up | 32 | V-16; the time by a person is Phase 07 |
| T-2 | Goal: 15 levels in each pathway; every level proven solvable | 13 | Not built; the test levels are checked by the accepted import |
| T-3 | Users and pathways: Labels, longest program, preview, feedback, reading load | 17, 19, 24 | Labels, longest program, preview, feedback |
| T-4 | Users and pathways: Grid sizes, blocks unlocked by level | 15, 17 | Grid and palette as read |
| T-5 | Core loop: Pick, build, run, watch, succeed or hint, try again | 32 | The loop in both pathways |
| T-6 | FR-04: What a level holds; the solution stays on the server | 3, 31 | The level read is used; no solution |
| T-7 | FR-05: Unlocked in order | 12, 25 | The next level from the list |
| T-8 | FR-07: Block set, counts, nesting, one counting rule | 6, 18, 22 | Block set, counts, nesting, count |
| T-9 | FR-08, FR-09: Trace; five outcomes | 23, 24 | Trace and five outcomes |
| T-10 | FR-10: The client only animates | 23, 25 | Replaced trace, outcome and star shown as they came |
| T-11 | FR-11: Star | 25 | Star as answered |
| T-12 | FR-12: A hint for each failure and age group | 21, 24 | Eight drafts, marked as waiting |
| T-13 | FR-13, FR-14: Progress, versions, map | 25, 32 | Progress and map after playing |
| T-14 | FR-15: Both languages from one file | 14, 16, 20, 21, 34 | One file, both languages |
| T-15 | SP-01, SP-02: No free text, no personal data | 31 | No text field; bodies |
| T-16 | SP-03 to SP-05: Nothing social, no tracking, no links | 31 | One origin, no link |
| T-17 | NFR-01, NFR-02: Same trace; 100 ms | 34 | Go baseline unchanged |
| T-18 | NFR-03: Tablet, laptop, three browsers, touch and mouse | 18, 30 | Chrome with mouse, emulated touch and keyboard |
| T-19 | NFR-04: 48 px; not colour alone | 30 | Measured; grey pictures |
| T-20 | NFR-05, D-10: Limits | 27 | The real wait |
| T-21 | NFR-07, D-13: Tests, CI | 34 | The present `web` job runs the new tests |
| T-22 | D-01, D-11: React; language of the profile | 34 | Unchanged; regression only |
| T-23 | D-04: A new version takes nothing away | 22, 26, 28 | Version of the run; changed level |
| T-24 | D-07: Counting | 1, 22 | Counts equal |
| T-25 | D-08: No solution to the client | 3, 31 | As INV-3 |
| T-26 | D-14, D-15, D-16: Goal ends the run; wall is a cell; square grids | 15, 23 | Goal ends the run; wall cells; square grids |
| T-27 | Open question: Step limit of 200 | 2, 23 | The limit tied to the Go file; 200 steps play |
| T-28 | "Done" item 2: Interpreter tests | 34 | Go baseline unchanged |
| T-29 | "Done" item 4: From opening to solving level 1 | 32 | From opening to a solved first level, with test levels |
| T-30 | "Done" item 5: Progress survives; a code restores it | 32 | Reload and recovery code in a second context |
| T-31 | "Done" item 7: Both languages, no missing key | 34 | No missing key; the list of what waits |
| T-32 | "Done" item 8: Review against SP-01 to SP-06 | 31 | Evidence for the later review |
| T-33 | "Done" item 9: Play tests | 33 | Not built; the forms and the review command help it |

| ID | Input of an earlier document | Chunks | Where |
| --- | --- | --- | --- |
| N-1 | Task 04 WR-M6: the hook and the placeholder | 15 | GR-O, the placeholder is gone |
| N-2 | Task 01 R-I7: the `block` path for the failing step | 23, 24 | Block paths used for the running and the failing block |
| N-3 | Task 01 R-S3: no "missing star" without a target | 25 | No star of any kind without a target |
| N-4 | ADR 0004 §6: board, editor, playback, dragging, preview | 15, 18, 19, 23 | Board, editor, playback, no dragging, preview |

### 5.7 Accepted choices (task §12): 25

| ID | State | Shown in | Rule or evidence |
| --- | --- | --- | --- |
| P5-V1 | Answered: accepted by the owner | 6, 17 | GR-E10 |
| P5-V2 | Answered: accepted by the owner | 6, 18 | GR-E5 |
| P5-V3 | Answered: accepted by the owner | 11, 22 | GR-E13 |
| P5-V4 | Answered: accepted by the owner | 7, 23 | GR-A5 |
| P5-V5 | Answered: accepted by the owner | 23 | GR-A3 |
| P5-V6 | Answered: accepted by the owner | 8, 28 | GR-K4 |
| P5-V7 | Answered: accepted by the owner | 28 | GR-K6 |
| P5-V8 | Answered: accepted by the owner | 25 | No text or number of a target on the page |
| P5-V9 | Answered: accepted by the owner | 28 | GR-K2 |
| P5-V10 | Answered: accepted by the owner | 17 | GR-E2 |
| P5-V11 | Answered: accepted by the owner | 18 | No such control in the list of controls |
| P5-V12 | Answered: accepted by the owner | 24 | GR-F3 |
| P5-V13 | Answered: accepted by the owner | 7 | GR-A4 |
| P5-V14 | Answered: accepted by the owner | 15 | GR-O3 |
| P5-V15 | Answered: accepted by the owner | 28 | GR-K5 |
| P5-V16 | Answered: accepted by the owner | 29 | GR-C3 |
| P5-V17 | Answered: accepted by the owner | 15 | GR-B4 |
| P5-V18 | Answered: accepted by the owner | 34 | Reported as not done, and not as a condition of "done" |
| P5-V19 | Answered: accepted by the owner | 23 | GR-A10, GR-E13 |
| P5-V20 | Answered: accepted by the owner | 25 | GR-S7 |
| P5-V21 | Answered: accepted by the owner | 29 | GR-R6 |
| P5-V22 | Answered: accepted by the owner | 27 | GR-R5 |
| P5-V23 | Answered: accepted by the owner | 24, 30 | GR-F6, GR-A9 |
| P5-V24 | Answered: accepted by the owner | 18 | GR-E9 |
| P5-V25 | Answered: accepted by the owner | 26 | GR-R4 |

### 5.8 Scenarios that are easy to lose

Each one has a named test. The chunk report names it.

| Scenario | Chunks | V row |
| --- | --- | --- |
| After `403` or `404` Run rests for the whole visit; after `409` it works again once the level was read | 11, 26 | V-7 |
| After a success a waiting sign stands where the next level will appear; a `401` on that list leads to the start screen | 12, 25 | V-10 |
| Answers that expose a second interpreter: a trace that does not follow from the program, an outcome that does not fit the last event, a `star` that does not fit the count | 7, 23, 25 | V-8, V-10 |
| The wait after a real `429` on another level, for another player, and when the child had already left | 9, 27 | V-7 |
| An old run blocks Run in a new visit, but not the editor and not another player | 9, 29 | V-12 |
| Before Run a right, a wrong and a too long program look alike except for blocks, counter and preview | 22 | V-4 |
| After a success an unchanged program is gone and a changed one is kept, also when the child left before the playback ended | 8, 28 | V-11 |
| Return from the page cache: level read again, program there, no run sent | 28 | V-11 |
| Hint and marked place in the window together, with 20 nested blocks at three sizes, also behind the last block | 24 | V-9 |
| Board and controls in the window when playback begins, after the child has scrolled down | 30 | V-14 |
| The step limit equals `MaxSteps`; a changed copy of the Go text is found | 2 | V-1 |
| The result is announced each time it is shown, a step never | 23 | V-8 |
| Planted faults: the two addresses in another file | 3 | V-1 |
| Planted faults: one for each new rule of the search | 15, 31 | V-15 |
| Another player on the same level sees an empty program, also while the first one's run waits | 8, 28, 29 | V-11, V-12 |
| The number on the screen equals `block_count` for flat, repeated, nested and empty programs | 22 | V-2 |
| A replaced `step_limit` for Explorer; the real one on a nested Builder level | 24 | V-9 |
| The map itself sends neither a level read nor a run | 15 | V-15 |

**Unmapped items:** none.

## 6. Decisions and Assumptions

### 6.1 Settled by the owner

**P5-DR-1** (option A: tap and keyboard only, no drag, no package) and **P5-Q1 to P5-Q7** are answered (task Appendix A). **P5-V1 to P5-V25** are accepted (task status line; §5.7 maps each). They are not reopened here. P5-Q7 and P5-V18: neither the look on a tablet nor the check without reading holds back "Phase 05 done".

### 6.2 Proposed Level 1 defaults

The executor confirms or changes each one and records the choice with its reason (task §11 item 4).

| Item | Proposed choice | Reason |
| --- | --- | --- |
| DA-1 Places | Pure logic in `web/src/play/*.ts` with unit tests beside it; components in `web/src/screens/`; readers of answers in `web/src/api/` | `node --test` cannot run `.tsx`; the present folders keep their meaning |
| DA-2 Insertion place | It stands behind the block that was added or chosen last, for a new `repeat` inside it. Two controls move it back and on through every place, also into and out of a `repeat` | One tap for each step; no tiny targets between blocks; every place can be reached, also in an empty program |
| DA-3 Controls of a block | Shown only while a block is chosen. Earlier and later move it among its neighbours. "Into" puts it at the end of the `repeat` before it, else at the beginning of the one behind it. "Out" puts it behind its `repeat` | Few controls at a time; each has one effect |
| DA-4 Speed | 400 ms a step, one constant | Inside GR-A4. 200 steps take 80 s, and skipping is always there |
| DA-5 Movement | Style classes for row, column and direction, keyframes for the attempt at a wall | ADR 0005 §3.4: known to work under the policy |
| DA-6 Layout | On the two wide sizes board and controls stand beside the program and stay in the window while the program scrolls. On the tall size they stand above it. The size of a cell follows from the window | GR-A9, GR-F6 and GR-T4 meet on 1366 by 768, the hardest size |
| DA-7 Hint in view | The hint stands at the edge of the window beside the program and never over it; the app scrolls the marked place into the rest | GR-F6 with a program that is higher than the window |
| DA-8 One run for each player | An action of its own in `runningActions`, asked with the player | Accepted pattern; it already holds across visits |
| DA-9 Wait of the page | One `retryWait` of its own for runs, beside the two of creation and recovery | GR-R5 names this pattern |
| DA-10 Kept programs | One module of the app state with one player and a map by level ID; it empties itself when the open player changes | GR-K2 holds by structure |
| DA-11 The visit | Reading and session belong to the visit number, as the map does | WR-C8 and the return from the page cache need no code of their own |
| DA-12 Announcements | One live region of the play screen for the result, empty while no result is shown | GR-A8; nothing else in it can be announced |
| DA-13 Step limit | A constant in `web/src/api/play-answers.ts` | It belongs to the check of the answer (GR-C5) |
| DA-14 Where answers stand | Refusals of a run in the message area of the frame; refusals of the editor beside the counter | The first belong to the visit, the second to the last tap |
| DA-15 Leaving the page | A run goes on when the page is left, as other changing calls do. On return a new visit begins without a playback | WR-W6, GR-R6 |
| DA-16 Numerals and preview | Marked as not to be translated, on elements that are no `ol`; the list of blocks is an `ol` without that mark | The search for recovery codes stays exact, and the present rule "a text has a picture" accepts them |
| DA-17 Word groups | New words stand in groups of their own | An approved group would wait again as a whole |
| DA-18 Test levels | The plan of a tree gives content for each version; the straight level stays the default | GR-K5 needs a version with other content; present callers do not change |
| DA-19 Specs | One browser spec for each flow, named by what it shows | Focused runs stay short |
| DA-20 Suite time | Recorded in every chunk with browser tests. If it passes 12 minutes locally, the coordinator is told before the next chunk | The job limit is 15 minutes, and its speed on GitHub is unknown |

### 6.3 Notes for the executor (wording, no change)

- P5-V6 "This also holds when the child left before the success was shown" means the empty opening of an unchanged program. GR-K4 is the rule.
- Let the 20 blocks of V-9 be nested, so that GR-F6 meets its hard case.
- Task 05 §3.12 says itself that its list of files is not complete. §4.3 adds `art.test.ts`, `moving.spec.ts`, `app/fakes.ts`, the request lists of `map.spec.ts` and lines of the two forms.
- A program of a success is noted when the answer comes, so a playback that is still running already belongs to a solved level.

### 6.4 Assumptions to confirm

- The reported baselines still hold with a clean install (Chunk 0).
- Style classes for the moving character raise no policy violation (Chunk 22). ADR 0005 §3.4 names the proof that another way would need.
- Layout DA-6 holds an 8 by 8 board, the controls of GR-A5 and the frame in a window 768 high (Chunk 15 measures it early, Chunk 30 proves it).
- Real servers give all outcomes with the test levels of Chunk 13.

**This plan introduces no new product rule** and changes no decision. **Level 2 questions known at planning:** none.

## 7. Effort and Dependency Summary

Basis: one experienced engineer, 1 engineer-day = 6 focused hours, bottom-up from the chunks, tests and post-work included. Waits for the owner, for a grant and for a person are not included. The roadmap's numbers predate the contract and are not reused.

| Chunk | Goal | Depends on | Estimate (hours) | State |
| --- | --- | --- | --- | --- |
| 0 | Discovery and baseline | — | 1.5–2.5 | Not started |
| 1 | Program form, count and fit | 0 | 2–3 | Not started |
| 2 | Answers of a level and a run, and the step limit | 1 | 3–4.5 | Not started |
| 3 | The two client calls | 2 | 2.5–4 | Not started |
| 4 | Own texts for three refusals | 0 | 2–3.5 | Not started |
| 5 | Preview text | 1 | 1.5–2.5 | Not started |
| 6 | Editor actions | 1 | 4–6.5 | Not started |
| 7 | Playback of a trace | 2 | 4–6.5 | Not started |
| 8 | Kept programs | 1 | 2–3.5 | Not started |
| 9 | Runs of a player and the wait of the page | 3, 8 | 4–6 | Not started |
| 10 | Reading the level of a visit | 3, 8 | 2.5–4 | Not started |
| 11 | One visit of the play screen | 6, 7, 9, 10 | 4–6.5 | Not started |
| 12 | Reading the next level | 9 | 2–3.5 | Not started |
| 13 | Test levels | 0 | 3–5 | Not started |
| 14 | Drawings and words: board and opening | 4 | 3–5 | Not started |
| 15 | The board screen replaces the placeholder | 11, 13, 14 | 6–9 | Not started |
| 16 | Drawings and words: blocks and editor | 14 | 4–6 | Not started |
| 17 | Editor: add, choose, remove, count | 15, 16 | 5–8 | Not started |
| 18 | Editor: move, repeat and nest, with three ways of input | 17 | 4–6.5 | Not started |
| 19 | Code preview on the screen, and levels to try | 5, 18 | 2–3.5 | Not started |
| 20 | Drawings and words: run, playback, success | 16 | 3–5 | Not started |
| 21 | Eight draft hints | 20 | 4–7 | Not started |
| 22 | Run, playback and result on the screen | 11, 19, 21 | 5–8 | Not started |
| 23 | Playback in every state | 22 | 3.5–5.5 | Not started |
| 24 | Failure: marks, view and trying again | 22 | 4–6 | Not started |
| 25 | Success: star, next level and going on | 12, 22 | 4–6 | Not started |
| 26 | Refused and lost runs | 22 | 3–5 | Not started |
| 27 | The limit and its wait | 26 | 2.5–4 | Not started |
| 28 | Unfinished programs in the browser | 24, 25 | 3–5 | Not started |
| 29 | Late answers | 25, 26, 27 | 4–6.5 | Not started |
| 30 | Sizes, names, focus and grey pictures in every state | 23, 24, 25, 26, 27 | 5–8 | Not started |
| 31 | Child-safety search | 28, 29 | 3–5 | Not started |
| 32 | The whole loop | 28, 29, 30 | 3–4.5 | Not started |
| 33 | Review command, forms and the time of CI | 30 | 2.5–4 | Not started |
| 34 | Final verification and report | 0–33 | 3–5 | Not started |

**Total: 114.5–184 focused hours, about 19.1–30.7 engineer-days**, each of the 35 chunks counted once. The estimate is engineering effort, not calendar time and not agent runtime.

**Why this order.**
1. Logic (Chunk 1 to Chunk 12) comes before the screen. Runs across visits, the wait of the page, late answers and kept programs would otherwise mean rewriting the screen.
2. The client changes together with the source check that forbids its addresses, so no state is red.
3. Test levels come before the first browser test that needs them.
4. The placeholder goes in one chunk (Chunk 15) with every test tied to it.
5. **Every state in between can be reached by a child,** because the map already opens the screen. So the board comes first, then the editor, and Run appears only together with playback, results, hints and refusals. No chunk shows a control that does nothing or claims something untrue.
6. Drawings and words come just before the screen that shows them. All eight hints are drawn before Run, because each failure needs its hint on the first day.
7. The flows follow: playback in every state, failure, success, refusals, limit. They depend on Run and hardly on each other.
8. What crosses all flows comes last: kept programs, late answers, sizes, search, whole loop, forms.

Chunks whose dependencies are met may be reordered by the coordinator, recorded in the handoff: for example Chunk 13 and Chunk 4 early, Chunk 14 beside the logic, or Chunk 24 against Chunk 25.

**The moment for the owner's look on a tablet (P5-Q7):** after Chunk 19, when the editor is complete and the review command offers levels to try. It is advice and no gate.

## 8. Execution Contract

### 8.1 Resolved execution policy

| Field | Resolved value | Source |
| --- | --- | --- |
| Executor | `chunked-implementation`, delivery-contract mode | S12 |
| Execution mode | `UNSELECTED`; the owner names `single-chunk` or `continuous-loop` in the execution instruction | Planning gate not answered |
| Failed-validation budget | **2** failed validation attempts for each current-chunk issue, then stop `BLOCKED`. A new session does not reset it | Executor default |
| Verification commands | §8.3 | ADR 0001 §3.2, ADR 0004 §3.5, §3.6 |
| Python environment | Not needed | Executor default |
| Handoff, single-chunk | Ask before creating one; always stop after the chunk | Executor default |
| Handoff, continuous-loop | Required after every non-final chunk; one fresh session for each chunk | Executor invariant |
| **Handoffs and evidence** | **A location outside this repository that the owner names.** Only the files of task §4 may change here | Task §11 item 6 |
| Network | None, except the npm grant C-NPM of §8.2 | Global instructions |
| Go commands | With `GOTOOLCHAIN=local` and `GOPROXY=off` in the environment in which GO and WEB run (the browser tests build Go commands), so nothing is downloaded silently. No helper or test file sets them | Precedent of plan 04 |
| Git | No push, merge, tag or history change. Commits only when the owner asks | Global instructions |
| Evidence | Hashes, `git status`, inventories, test names and counts come from plain, unfiltered commands | Owner practice |
| Diff base | The HEAD recorded in Chunk 0 | This plan is outside task §4 |

**Core safety, not configurable:** source fidelity, compile-safe states, required tests and evidence, diff review, the stop rules, no change to authoritative documents, no future-phase scaffolding. **Phase and chunk labels never appear in code, file names or configuration.**

### 8.2 Capability Readiness

This table records; it grants nothing.

| ID | Capability | Chunks | Status | Evidence | Smallest grant or step |
| --- | --- | --- | --- | --- | --- |
| C-SRC | Governing sources | all | ESTABLISHED | §2 | — |
| C-GO | Go 1.27.5, gcc 15.2.0, modules without network | all | ESTABLISHED for tools and listing; build and tests are Chunk 0 | `OBSERVED` | — |
| C-NODE | Node 26.15.1, npm 11.21.3 | all | ESTABLISHED | `OBSERVED` | — |
| **C-NPM** | The packages of the committed lockfile | **0** (first need), then every clean install | **CONDITIONAL** | `web/node_modules` is absent; 23 of 28 packages for this machine are not in the npm cache | "npm may contact only `registry.npmjs.org`, to read metadata for and download exactly the packages and versions of the committed `web/package-lock.json`, install scripts off, integrity checks on, writing only below `web/node_modules`, the npm cache and temporary clean copies; `NPM_CONFIG_UPDATE_NOTIFIER=false`" |
| C-NEW | A new package or version | none | NOT ALLOWED; Level 2 | ADR 0005 §3.1 | — |
| C-CHROME | Google Chrome driven through `channel: 'chrome'` | **0**, then every chunk with WEB | CONDITIONAL until the baseline run | 159.0.8154.112 is installed; driven in Phase 04 (`REPORTED`) | None expected. If it fails: report it. A browser download is **Level 2** |
| C-DL | Browser downloads | none | NOT NEEDED, and not allowed | No browser cache exists | — |
| C-NET | Loopback ports, helper processes, temporary databases | **0**, then every chunk with WEB | CONDITIONAL until the baseline run | Used by the accepted browser tests (`REPORTED`) | None expected |
| C-FS | Writes to the files of task §4, temporary directories, the npm cache | 1 to 34 | CONDITIONAL | — | The execution instruction |
| C-PERSON | A tablet and a person for V-19 and V-20; approval of drawings and words | after Chunk 19 (advice), after Chunk 34 | Owner step | — | — |
| C-GH | A GitHub Actions run and its running time | after Chunk 34, or earlier when the owner pushes | Owner step | Only the owner pushes; `gh` is not installed | — |
| C-SESS | Fresh sessions for each chunk, and a separate reviewer | all | UNKNOWN | Depends on the mode | `continuous-loop` needs real fresh sessions; without them prepare manual prompts and do not claim isolation |

Only C-NPM needs a grant, and **already for Chunk 0**. It should be part of the execution instruction.

### 8.3 Rules for every chunk

- Execute only after an explicit instruction that names this plan and the mode.
- **Before the chunk:** read this plan, task 05, ADR 0005 and the latest handoff; check HEAD, the working tree and the hashes of §2 and of this plan. Material drift means stop (K-1).
- **Single-chunk mode:** stop after the chunk. **Continuous-loop mode:** the main agent sends exactly one chunk to one fresh session, checks its exit condition and handoff, and then sends the next. Never present one long session as several.

**Go checks (GO),** from the repository root:

1. `go build ./...`, `go vet ./...` and `go mod verify` succeed.
2. The format check prints nothing: `gofmt -l $(git ls-files -co --exclude-standard -- '*.go')`, because `web/node_modules` exists from Chunk 0 on.
3. `go test -count=1 ./...` succeeds. The pass, fail and skip counts of `go test -count=1 -v ./...` equal Chunk 0.
4. `go run ./cmd/levelcheck internal/rules/testdata/levels/valid` gives the output recorded in Chunk 0.

**Web checks (WEB),** from `web/`:

1. `npm ci --ignore-scripts`; 2. `npm run lint`; 3. `npm run typecheck`; 4. `npm test`; 5. `npm run build` (it also runs the build checks); 6. `npm run test:browser`.

Focused commands in the chunks also run from `web/`. The browser tests read `web/dist`, so a focused browser run needs `npm run build` first; otherwise it tests an old build.

**Green rule.** A chunk ends only when GO and WEB pass. Tests that ran are shown **by name and count**; `node --test` exits 0 when its pattern matches nothing. A test may disappear only when it checked the removed placeholder or is replaced by a named stronger one, and the report says so. No test is skipped silently and none is retried. The time of the browser suite is recorded. All commands in this plan are `PLANNED_NOT_RUN`, except the checks marked in §4.1.

**Rules for tests** (faults that an earlier preflight found in plan 04): no test of the build inside `npm test`; no wait in real time for a playback, a limit or a time-out, but the clock of the page or the fake clock; no test longer than the 30 s of the runner; no expectation weaker than the contract; every shared file that a chunk changes is in its list or is named in its report with the reason.

**Post-work (PW):** plain `git status --short --untracked-files=all`; the whole diff and every new file read; every changed file inside task §4; formatter and type check clean; every new symbol is used by the app or by a test; nothing generated, no database and no report left in the tree; no phase or chunk label and no local path in a tracked file; new or changed words and drawings have a `waitsFor`; the rule table (GR, V row, test name, result) extended; the Level 1 choices recorded with reasons; risks stated as functional, integration, validation gap and rollback.

**Repair and escalation (RE):** the smallest in-scope repair, within the budget of 2. Never weaken, skip or retry a test, never build a later chunk to turn this one green. Stop at any Level 2 matter of §3, a conflict between approved documents, a needed file outside task §4, a missing capability, or a used-up budget.

**Rollback (RB):** each chunk's changes can be undone by reverting only its own files. Never `reset --hard` or `clean` work that the chunk did not create.

**Statuses:** `CONTINUABLE`, `BLOCKED` or `INCOMPLETE` for Chunks 0 to 33; `READY_FOR_REVIEW`, `BLOCKED` or `INCOMPLETE` for Chunk 34.

## 9. Implementation Ladder: Phase 05 Play Experience

GO, WEB, PW, RE and RB are defined in §8.3 and apply to **every** chunk; a chunk names only what it adds. Files are relative to the repository root, and every "new" one is `PROPOSED`. The handoff rule of §8.1 applies after every chunk. INV-8, INV-9 and INV-10 are preserved in every chunk and are not repeated.

### Chunk 0: Discovery and baseline

- **Goal:** confirm the sources, the repository, this ladder and the starting results of all commands. No file changes.
- **Requirements:** Mapping only; the baseline for INV-8, INV-9 and V-17.
- **Dependencies and entry conditions:** none before it. Needs an execution instruction that names the mode, the handoff location, the expected hash of this plan and the grant **C-NPM**. Without C-NPM there is no web baseline, and the chunk ends `BLOCKED`.
- **Inspect:** S1 to S3 and this plan in full; the seams of §4.2; every tie of §4.3.
- **Files:** none.
- **Tasks:**
  - [ ] Record HEAD, tree, branch, status, stash and the number of tracked files as the diff base. Check the hashes of §2 and of this plan.
  - [ ] Record the versions of Go, gcc, Node, npm and Chrome, and `npm config get registry`. Set `NPM_CONFIG_UPDATE_NOTIFIER=false`.
  - [ ] Run GO and count the pass, fail and skip lines of `go test -count=1 -v ./...` with a counting command that is recorded. Compare with the reported 2089, 0 and 2 and name the skipped tests. Record the output of the level check.
  - [ ] Run WEB from a clean install. Record the names and counts of unit tests, build checks and browser tests, compare with the reported 681, 15 and 515, and record the time of the browser suite.
  - [ ] Run GO once more now that `web/node_modules` exists, with the format command for that case.
  - [ ] Search `web/` again for everything tied to the placeholder screen, the count of eight calls and the four error texts. Add what §4.3 does not name to the handoff.
  - [ ] Confirm that the installed executor still matches §8. Confirm or change DA-1 to DA-20 in the handoff.
- **Excluded:** any change of a tracked file; any package or version that the lockfile does not name.
- **Safe state:** unchanged repository; `web/node_modules`, `web/dist` and test output are ignored by git.
- **Validation and evidence** (`PLANNED_NOT_RUN`): the outputs above. Counts that differ from the reported ones are explained before Chunk 1 begins; only then do they become the baseline.
- **Post-work:** PW; `git status` prints nothing.
- **Repair and escalation:** RE.
- **Risk and rollback:** `web/tests/storage.spec.ts` line 1158 can fail by chance (K-9). One such failure is reported with its output; a second full run is a new measurement and is named as one. RB.
- **Exit condition:** identity, both baselines, the suite time and the ladder are confirmed, or one concrete blocker is reported.

### Chunk 1: Program form, count and fit

- **Goal:** the tree of blocks in the browser, its count and the check whether it fits a level.
- **Requirements:** Builds GR-E7, GR-E11; proves GR-E7; rows V-2; cases and choices T-24.
- **Dependencies and entry conditions:** Chunk 0. No further capability than the green rule needs.
- **Inspect:** task 01 §3.2 (R-P1 to R-P7); `internal/rules/program.go`, `count.go`, `program_validate.go`; ADR 0005 §3.3.
- **Files:** new `web/src/play/program.ts`, `web/src/play/program.test.ts`.
- **Tasks:**
  - [ ] Types for the four blocks in the wire form, and the limits of a level (allowed blocks, nesting, longest program) as a small type of their own.
  - [ ] One function for the count of D-07, one that finds a block by its path, one that compares two programs, and one that says whether a program fits given limits.
  - [ ] One function that builds the wire form from named members only, so that nothing else can be sent.
  - [ ] Tests: the examples of task 01 R-P5; empty program and empty `repeat`; two levels of nesting; paths that exist and paths that do not; each reason for not fitting.
- **Excluded:** any function that says where a program leads; editing; calls.
- **Safe state:** a module that only tests use.
- **Validation and evidence** (`PLANNED_NOT_RUN`): `node --test src/play/program.test.ts`, then WEB. The report names each example of R-P5 with its count.
- **Post-work:** PW.
- **Repair and escalation:** RE.
- **Risk and rollback:** a second counting rule somewhere else. A search in `web/src` shows one only. RB.
- **Exit condition:** all examples of R-P5 pass and the module has no import from `app`, `screens` or the DOM.

### Chunk 2: Answers of a level and a run, and the step limit

- **Goal:** strict readers for the two new answers. Everything else is a lost answer.
- **Requirements:** Builds GR-O2, GR-C2, GR-C5; proves GR-O2, GR-C2, GR-C5; rows V-1; cases and choices T-27.
- **Dependencies and entry conditions:** Chunk 1. No further capability than the green rule needs.
- **Inspect:** `readAnswer`, `ExpectedAnswer`, `levelListAnswer` in `web/src/api/outcome.ts`; `internal/rules/client.go`, `result.go`, `run.go`; `internal/rules/golden_test.go` and the golden files; how `error-texts.test.ts` reads a Go file.
- **Files:** new `web/src/api/play-answers.ts`, `web/src/api/play-answers.test.ts`.
- **Tasks:**
  - [ ] Reader of a level for the ID that was asked for: `schema_version` 1, types and ranges, square grid, walls, start and goal inside the grid, known blocks, `star_target` missing or a whole number.
  - [ ] Reader of a run for the level and the program that were sent: known outcome, boolean `star`, whole `block_count`, known events and directions, steps numbered from 1, at most the step limit, positions inside the grid, block paths that the program has.
  - [ ] The step limit as one exported constant.
  - [ ] Tests: right answers for all outcomes, with the seven golden files read as text and their levels and programs written beside them; each wrong form of task 05 V-1, one at a time; a trace that does not follow from the program and an outcome that does not fit the last event are **accepted**.
  - [ ] Test that `MaxSteps` in `internal/rules/run.go` equals the constant. The same test function gets a changed copy of the text and has to report it; a text without the constant is an error, not a pass.
- **Excluded:** sending; texts; a check whether an outcome, a star or a count is right (ADR 0005 §3.6).
- **Safe state:** readers that only tests use.
- **Validation and evidence** (`PLANNED_NOT_RUN`): `node --test src/api/play-answers.test.ts`, then WEB. The report lists the wrong forms by name.
- **Post-work:** PW.
- **Repair and escalation:** RE.
- **Risk and rollback:** a reader that is too strict turns a saved run into a lost one. The golden files and, from Chunk 22 on, real answers guard that. RB.
- **Exit condition:** every wrong form of V-1 is lost, every golden file is read, and the changed copy is found.

### Chunk 3: The two client calls

- **Goal:** the client has ten calls, and nothing else in `web/src` can name the two new addresses.
- **Requirements:** Builds GR-C1, INV-3, INV-6; proves GR-C1, INV-3, INV-6; rows V-1; cases and choices E-1, E-4, T-6, T-25.
- **Dependencies and entry conditions:** Chunk 2. No further capability than the green rule needs.
- **Inspect:** `web/src/api/client.ts` and its test in full; `web/src/app/fakes.ts`; `web/tests/checks/id-handling.test.ts` in full.
- **Files:** `web/src/api/client.ts`, `web/src/api/client.test.ts`, `web/src/app/fakes.ts`, `web/tests/checks/id-handling.test.ts`. Four files, because the source check, the type of the fake client and the count of calls fail as soon as the client changes.
- **Tasks:**
  - [ ] Add the level read (15 s, can be ended by the caller) and the run (25 s) through the present sending function. Widen the type of the request body by the members of a run and by nothing else.
  - [ ] Give both calls to the fake client.
  - [ ] Extend the table of calls in the client test: method, address, body member by member, bearer, time limit, one request, no repetition. Rename the test that counts eight; it now counts ten.
  - [ ] In the source check allow the two addresses in `api/client.ts` only. Keep the rule on the word for a reference solution as it is. Keep or replace each planted line, so that both addresses in another file, and in a comment there, are still found.
- **Excluded:** any use of the calls; a change to the eight others.
- **Safe state:** the app sends the same requests as before; the browser tests with their exact request lists prove it.
- **Validation and evidence** (`PLANNED_NOT_RUN`): `node --test src/api/client.test.ts tests/checks/id-handling.test.ts`, then WEB.
- **Post-work:** PW.
- **Repair and escalation:** RE.
- **Risk and rollback:** a source check that is loosened too far. The planted lines are the proof that it is not. RB.
- **Exit condition:** ten calls and no other; both addresses are found when planted anywhere else.

### Chunk 4: Own texts for three refusals

- **Goal:** `unknown_level`, `level_locked` and `level_version_outdated` say what happened, with a picture each.
- **Requirements:** Builds GR-R4, GR-C4, GR-T1, GR-T2; proves GR-C4; rows V-13; cases and choices E-2, E-4.
- **Dependencies and entry conditions:** Chunk 0. No further capability than the green rule needs.
- **Inspect:** `web/src/api/error-texts.ts` and its test; `ErrorText` and the errors group in `web/src/translations.ts`; `failures` and the name rules in `web/tests/checks/art.test.ts`; `placeholders.ts`.
- **Files:** `web/src/api/error-texts.ts`, `web/src/api/error-texts.test.ts`, `web/src/translations.ts`, `web/src/art/index.ts`, up to three new files in `web/src/art/pictures/`, `web/tests/checks/art.test.ts`, `web/tests/checks/placeholders.ts`. One unit: the types tie text, picture and lists together.
- **Tasks:**
  - [ ] Write the three texts in both languages: short, no technical word, no promise that another try helps.
  - [ ] Move the three codes from the general list to the own texts. `invalid_program` stays in the general list.
  - [ ] Draw or reuse a picture for each and name it in the index, in the translation file and in the uses of `art.test.ts`.
  - [ ] The test now expects exactly seven different texts, and each code on exactly one list. Give every new or changed subject a `waitsFor`.
- **Excluded:** showing the texts on the play screen (Chunk 22, Chunk 26).
- **Safe state:** no screen of today can receive these codes from a correct server, so nothing visible changes.
- **Validation and evidence** (`PLANNED_NOT_RUN`): `node --test src/api/error-texts.test.ts tests/checks/art.test.ts tests/checks/keys.test.ts`, then WEB. The placeholder list in the output names the new entries.
- **Post-work:** PW.
- **Repair and escalation:** RE.
- **Risk and rollback:** a group of texts is flagged as a whole in `placeholders.ts`: adding a text to an approved group makes that group wait again. A group of its own avoids that (DA-17). RB.
- **Exit condition:** seven texts, each code listed once, new subjects marked as waiting.

### Chunk 5: Preview text

- **Goal:** one pure function from a program to the text of GR-V2.
- **Requirements:** Builds GR-V1, GR-V2, GR-V3, GR-T1; proves GR-V2, GR-V3; rows V-5, V-13.
- **Dependencies and entry conditions:** Chunk 1. No further capability than the green rule needs.
- **Inspect:** how language names have the same text twice in `web/src/translations.ts`; `keys.test.ts`, `text-guards.test.ts`.
- **Files:** new `web/src/play/preview.ts`, `web/src/play/preview.test.ts`; `web/src/translations.ts`, `web/tests/checks/keys.test.ts`, `web/tests/checks/placeholders.ts`.
- **Tasks:**
  - [ ] Add the four code words as a group of the translation file, each with the same text in both languages.
  - [ ] Write the function. Lines and indentation are free (Level 1); numbers and brackets come from the function.
  - [ ] Tests: every row of the table of GR-V2 with white space read as one space; nested and empty `repeat`; an empty program gives no statement; both languages give the same text; a test that fails when one of the four words differs between the languages.
- **Excluded:** the element on the screen (Chunk 19).
- **Safe state:** a module that only tests use.
- **Validation and evidence** (`PLANNED_NOT_RUN`): `node --test src/play/preview.test.ts tests/checks/keys.test.ts`, then WEB.
- **Post-work:** PW.
- **Repair and escalation:** RE.
- **Risk and rollback:** low. The lint rule against texts in components does not see a `.ts` file, so the words are read in review. RB.
- **Exit condition:** the exact text for every case.

### Chunk 6: Editor actions

- **Goal:** a function from an editor state and an action to the next state, without DOM, clock or call.
- **Requirements:** Builds GR-E2, GR-E3, GR-E5, GR-E6, GR-E8, GR-E9, GR-E10; proves GR-E2, GR-E3, GR-E5, GR-E6, GR-E8, GR-E10; rows V-3; cases and choices C-21, C-22, T-8, P5-V1, P5-V2.
- **Dependencies and entry conditions:** Chunk 1. No further capability than the green rule needs.
- **Inspect:** ADR 0005 §3.2; GR-E1 to GR-E13; the present `isOff` of `Control`.
- **Files:** new `web/src/play/editor.ts`, `web/src/play/editor.test.ts`.
- **Tasks:**
  - [ ] State: program, one insertion place, at most one selected block. The insertion place always exists.
  - [ ] Actions: add, select, move the insertion place, move earlier and later, into and out of a `repeat`, fewer and more, remove (a `repeat` leaves its content).
  - [ ] Each action gives one of three answers: changed, refused with a reason (nesting, longest program), or nothing to do. The screen asks the same module which controls rest.
  - [ ] Table tests: each action at the beginning, in the middle, at the end, in an empty and a filled `repeat`, at depth 1 and 2; count at 2 and 9; adding and moving at `max_blocks`; nesting on and off, also moving a `repeat` with content.
  - [ ] A test that every place of a small program can be reached, and that from an empty program every program up to a small size can be built.
  - [ ] Many random actions from a fixed seed: every result fits the level, and a refused action returns the same program and the same place. A failure prints the seed and the actions.
- **Excluded:** any sign whether a program works; undo; clearing everything (P5-V11).
- **Safe state:** a module that only tests use.
- **Validation and evidence** (`PLANNED_NOT_RUN`): `node --test src/play/editor.test.ts`, then WEB. The report names the number of random actions and the seed.
- **Post-work:** PW.
- **Repair and escalation:** RE.
- **Risk and rollback:** the reducer is the base of all screen work. A rule missed here costs most later, so the reachability test is not optional. RB.
- **Exit condition:** each rule of task 05 V-3 has a named test.

### Chunk 7: Playback of a trace

- **Goal:** a player that turns the start of a level and the entries of an answer into pictures of the board, driven by a clock from outside.
- **Requirements:** Builds GR-R3, GR-A1, GR-A2, GR-A3, GR-A4, GR-A5, GR-A6, GR-A10, INV-2; proves GR-R3, GR-A1, GR-A2, GR-A3, GR-A4, GR-A5, GR-A6, GR-A10, INV-2; rows V-8; cases and choices C-3, C-4, C-7, C-8, P5-V4, P5-V13.
- **Dependencies and entry conditions:** Chunk 2. No further capability than the green rule needs.
- **Inspect:** ADR 0005 §3.4; `Clock` in `web/src/storage/locks.ts`; `FakeClock` in `web/src/storage/fakes.ts`; the golden files.
- **Files:** new `web/src/play/playback.ts`, `web/src/play/playback.test.ts`.
- **Tasks:**
  - [ ] Input: start, entries, outcome, clock. **No program and no walls**, so the module cannot judge anything.
  - [ ] State: the step that is shown, running or held, result shown or not; from it position, direction, kind of movement and the path of the running block.
  - [ ] Controls: pause and go on, back to start, skip, end (when the child leaves or runs again). The table of GR-A10 is one table in the test as well.
  - [ ] Tests with the fake clock: the seven golden files step by step; a wall and an edge in each of four directions; each control at the first, a middle and the last step; back to start after the result; no steps; 200 steps; paths of nested repeats; two controls quickly after each other leave one timer only.
  - [ ] Tests with a trace that does not follow from any program and with an outcome that does not fit the last event: shown as they came.
  - [ ] Test that the step time lies from 250 to 600 ms and stands once in `web/src`.
- **Excluded:** React, styles, transitions; the end of a transition decides nothing.
- **Safe state:** a module that only tests use.
- **Validation and evidence** (`PLANNED_NOT_RUN`): `node --test src/play/playback.test.ts`, then WEB.
- **Post-work:** PW.
- **Repair and escalation:** RE.
- **Risk and rollback:** a timer that survives the end of a playback. The test looks at the timers that still run. RB.
- **Exit condition:** every cell of the table of GR-A10 that concerns playback has a named test.

### Chunk 8: Kept programs

- **Goal:** unfinished programs in memory, for the open player only.
- **Requirements:** Builds GR-K1, GR-K2, GR-K3, GR-K4, GR-K5, INV-7; proves GR-K1, GR-K2, GR-K4; rows V-11; cases and choices P5-V6.
- **Dependencies and entry conditions:** Chunk 1. No further capability than the green rule needs.
- **Inspect:** ADR 0005 §3.5; `openPlace` and `comeBack` in `web/src/app/state.ts`; `web/src/app/navigation.ts`; `listenerSet`.
- **Files:** new `web/src/play/kept-programs.ts`, `web/src/play/kept-programs.test.ts`.
- **Tasks:**
  - [ ] Keep the last program by level ID for the open player. Drop everything when another player is open or none.
  - [ ] Remember for each level the program of the last success and its version. The next opening asks: unchanged since then on this version, so empty; otherwise the kept one.
  - [ ] Give a program back only if it fits the level that was read. Say when one was dropped for that reason.
  - [ ] Tests: two levels; another player and back; start screen and back; the same player opened again; success, then unchanged, changed, and changed back (P5-V6); a success that is noted after the child has left; a success on an older version; a level that no longer fits by blocks, nesting or length; a new visit of the same screen by the page cache keeps everything.
  - [ ] A source check in the test: the module names no storage, address or history.
- **Excluded:** wiring into the app state.
- **Safe state:** a module that only tests use.
- **Validation and evidence** (`PLANNED_NOT_RUN`): `node --test src/play/kept-programs.test.ts`, then WEB.
- **Post-work:** PW.
- **Repair and escalation:** RE.
- **Risk and rollback:** INV-7. The module is asked with the player each time and has no way to give a program without one. RB.
- **Exit condition:** every line of GR-K1, GR-K2, GR-K4 and GR-K5 has a named test.

### Chunk 9: Runs of a player and the wait of the page

- **Goal:** one run at a time for each player across visits, one wait after a `429` for the page, and late answers that move nobody.
- **Requirements:** Builds GR-R1, GR-R2, GR-R5, GR-R6, GR-K4, GR-C3, INV-1; proves GR-R1, GR-R5, GR-R6, GR-C3; rows V-12; cases and choices C-1.
- **Dependencies and entry conditions:** Chunks 3, 8. No further capability than the green rule needs.
- **Inspect:** `web/src/app/ownership.ts`, `retry-wait.ts`, `adding.ts`, `removing.ts`; `markUnknown` in `web/src/app/cards.ts`; task 04 WR-C4, WR-C7, WR-C8, WR-P5.
- **Files:** new `web/src/play/runs.ts`, `web/src/play/runs.test.ts`.
- **Tasks:**
  - [ ] Send a run for a player, a level with its version and a program. A second call for the same player gives nothing while the first runs, in any visit. Another player can run at once.
  - [ ] On `reached_goal` tell the kept programs at once, also when the child has left. On `401` mark the card of its own player.
  - [ ] On `rate_limited`, with either limit, begin the wait of the page with `retryWait`, also when the child has left. While it holds nobody sends.
  - [ ] Tell the visit that asked how it ended: answer, refusal or lost. Tell any other visit nothing except that Run is free again.
  - [ ] Tests with the fake client and the fake clock: five calls at once; leaving and coming back while it runs; another player; each kind of end after leaving; the wait on another level, for another player and when it began late; no call without a new tap after the old run or the wait has ended; a run is not ended by leaving.
- **Excluded:** messages and pictures; wiring into the app state.
- **Safe state:** a module that only tests use; no run can be sent from the app.
- **Validation and evidence** (`PLANNED_NOT_RUN`): `node --test src/play/runs.test.ts`, then WEB.
- **Post-work:** PW.
- **Repair and escalation:** RE.
- **Risk and rollback:** two owners of the same truth, here and in the visit of Chunk 11. This module alone knows whether a player has a run. RB.
- **Exit condition:** GR-R1, GR-R5, GR-R6 and GR-C3 have named unit tests, each with the late case.

### Chunk 10: Reading the level of a visit

- **Goal:** one level read for each visit of the play screen, and what follows from its answer.
- **Requirements:** Builds GR-O1, GR-O2, GR-O4, GR-K5; proves GR-O1, GR-O4, GR-K5; rows V-6.
- **Dependencies and entry conditions:** Chunks 3, 8. No further capability than the green rule needs.
- **Inspect:** `web/src/app/map-reading.ts` and its test as the pattern; `place.level()` in `web/src/app/state.ts`.
- **Files:** new `web/src/play/level-reading.ts`, `web/src/play/level-reading.test.ts`.
- **Tasks:**
  - [ ] States: reading, level, not readable (another try), gone (no other try). A new visit begins with reading and never with the level before.
  - [ ] Hand the read level to the kept programs and pass on the program and whether one was dropped.
  - [ ] A second read in the same visit, for another try and for `409`.
  - [ ] `401` marks the card. An answer for an older visit or an older read changes nothing.
  - [ ] Tests: asked many times, one call; a held answer and a new visit; each kind of failure; `404 unknown_level`; the version of the answer differs from the one of the map; the same level ID in two visits.
- **Excluded:** wiring into the app state: it would send the read behind the placeholder.
- **Safe state:** a module that only tests use.
- **Validation and evidence** (`PLANNED_NOT_RUN`): `node --test src/play/level-reading.test.ts`, then WEB.
- **Post-work:** PW.
- **Repair and escalation:** RE.
- **Risk and rollback:** low; the pattern is accepted code. RB.
- **Exit condition:** GR-O1, GR-O2, GR-O4 and GR-K5 have named unit tests.

### Chunk 11: One visit of the play screen

- **Goal:** the states of the screen as one module: reading, building, waiting, playing, result, refused.
- **Requirements:** Builds GR-E13, GR-R2, GR-R3, GR-R4, GR-R6, GR-A10, GR-F2, GR-F3, GR-S1, GR-S2, GR-S7, GR-K4, GR-K6, INV-1; proves GR-E13, GR-R4, GR-A10, GR-F2, GR-F3, GR-S1, GR-S7; rows V-8; cases and choices P5-V3.
- **Dependencies and entry conditions:** Chunks 6, 7, 9, 10. No further capability than the green rule needs.
- **Inspect:** GR-A10, GR-E13, GR-F2, GR-F3, GR-R4, GR-S1, GR-S2, GR-S7 and task 05 §7.
- **Files:** new `web/src/play/play-session.ts`, `web/src/play/play-session.test.ts`.
- **Tasks:**
  - [ ] Tie editor, runs, playback and reading together for one visit. The module gives the screen one value to show and takes its taps.
  - [ ] Which controls rest in which state: editor, Run, pause and go on, back to start, skip. One table in the code, the same table in the test.
  - [ ] Result: kind of outcome, star (yes, empty, none) from `star` and `star_target`, mark in the program by outcome (last block, end, none). It holds nothing that says "next level" yet.
  - [ ] First change after a failure or a success, a new run, and playing again: what goes, what stays, where the character stands.
  - [ ] After `403` and `404` Run rests in this visit; after `409` until the level has been read again; after `422` and its row, and after a lost answer, it can be tapped. The program stays in every case.
  - [ ] A run of an earlier visit makes Run wait here and holds neither editor nor playback.
  - [ ] Hand every change of the program to the kept programs, so that leaving needs no action of its own (GR-K6).
  - [ ] Tests: every cell of the state table; each row of the first table of task 05 §7; a replaced outcome and a replaced `star`; leaving in each state leaves no timer.
- **Excluded:** React; the next level (Chunk 12); texts.
- **Safe state:** a module that only tests use.
- **Validation and evidence** (`PLANNED_NOT_RUN`): `node --test src/play/play-session.test.ts`, then WEB.
- **Post-work:** PW.
- **Repair and escalation:** RE.
- **Risk and rollback:** the largest piece of logic. If it passes the upper estimate, split off the state table as a file of its own, inside this chunk. RB.
- **Exit condition:** every cell of the table and every answer of §7 has a named test.

### Chunk 12: Reading the next level

- **Goal:** after a success the list is read once, and the entry behind the solved level is offered if it is not locked.
- **Requirements:** Builds GR-S4, GR-S5, GR-C3, INV-1; proves GR-S4, GR-S5; rows V-10; cases and choices T-7.
- **Dependencies and entry conditions:** Chunk 9. No further capability than the green rule needs.
- **Inspect:** the level list call and `LevelList` in `web/src/api/`; `web/src/app/map-reading.ts`; GR-S4, GR-S5.
- **Files:** new `web/src/play/next-level.ts`, `web/src/play/next-level.test.ts`.
- **Tasks:**
  - [ ] States: reading, found (ID, version, position, pathway), none. It begins with the result of a success and only once for each success.
  - [ ] `401` marks the card. Any other failure is "none", without an error.
  - [ ] Tests: next open, next solved, next locked, last level, level not in the list, a list in another order than the map had, lost, refused, `401`; an answer after the success was taken away or the child has left changes nothing; a repeated playback reads nothing.
- **Excluded:** a computed unlock; reading before the result is shown; wiring.
- **Safe state:** a module that only tests use.
- **Validation and evidence** (`PLANNED_NOT_RUN`): `node --test src/play/next-level.test.ts`, then WEB.
- **Post-work:** PW.
- **Repair and escalation:** RE.
- **Risk and rollback:** low. RB.
- **Exit condition:** each case above has a named test.

### Chunk 13: Test levels

- **Goal:** level trees with walls and turns, a small palette, `repeat`, nesting, 8 by 8, and without a star target.
- **Requirements:** Cases and choices T-2; supports V-2, V-4 and V-6 to V-16 with levels.
- **Dependencies and entry conditions:** Chunk 0. C-NET, C-CHROME as confirmed in Chunk 0.
- **Inspect:** `web/tests/support/levels.ts` and `web/tests/levels-helper.spec.ts` in full; ADR 0002 §3.5; `internal/rules/level_validate.go`.
- **Files:** `web/tests/support/levels.ts`, `web/tests/levels-helper.spec.ts`. Test data only.
- **Tasks:**
  - [ ] Let a level of a plan carry its own content, also a different one for each version (for GR-K5), with the present straight level as the default.
  - [ ] Write the levels by hand: walls and turns 5 by 5; small palette; `repeat` in Explorer from position 9 and in Builder from 4; nesting in Builder from 9; 8 by 8 with a long nested program of 20 blocks; no star target; one that `step_limit` can reach by nesting.
  - [ ] Let the solving helper send the way of each level, and one with too many blocks for the star. A helper brings a new player to a given position with at most 8 runs.
  - [ ] Tests on the real server: each tree is accepted by the import and by the level check; each level is solved by its way; `repeat` one place too early is refused; an import retires, inserts and renews levels beside the running server.
- **Excluded:** anything in `levels/`; content for Phase 06; a change to a Go file.
- **Safe state:** no file of `web/src` changes; the present callers get the same trees as before.
- **Validation and evidence** (`PLANNED_NOT_RUN`): `npm run test:browser -- levels-helper.spec.ts`, then WEB. The report lists the levels with their properties.
- **Post-work:** PW.
- **Repair and escalation:** RE.
- **Risk and rollback:** the bucket of 20 runs for each player: a test that solves 8 levels has 12 left. RB.
- **Exit condition:** each property of the goal has a level that the real import accepts and a run that solves it.

### Chunk 14: Drawings and words: board and opening

- **Goal:** cell, wall, start, goal, the character in four directions, the name of the board and the states of opening.
- **Requirements:** Builds GR-O4, GR-B1, GR-B2, GR-B4, GR-A2, GR-T1, GR-T2; proves GR-B2, GR-T1, GR-T2; rows V-13; cases and choices T-14.
- **Dependencies and entry conditions:** Chunk 4. No further capability than the green rule needs.
- **Inspect:** `web/tests/checks/art.test.ts` in full; `web/src/art/index.ts`; the look of the accepted pictures.
- **Files:** new files in `web/src/art/board/`, `web/src/art/index.ts`, `web/src/translations.ts`, `web/tests/checks/art.test.ts`, `web/tests/checks/placeholders.ts`.
- **Tasks:**
  - [ ] Draw simple original SVG files that follow the shape rules of the check. Direction is a feature of the shape, not a colour.
  - [ ] Add the folder to the list of folders that the check knows. Do not loosen a rule for the files.
  - [ ] Words in both languages: name of the board, level gone, level changed. Short, no technical word.
  - [ ] Give every new subject a `waitsFor`.
- **Excluded:** using them on a screen; blocks, controls and hints.
- **Safe state:** files that no screen shows.
- **Validation and evidence** (`PLANNED_NOT_RUN`): `node --test tests/checks/art.test.ts tests/checks/keys.test.ts`, then WEB. No two drawings are equal apart from colour.
- **Post-work:** PW.
- **Repair and escalation:** RE.
- **Risk and rollback:** the owner may ask for other drawings later. They are files of their own, so a change touches no logic. RB.
- **Exit condition:** all drawings of the board pass the check and are on the waiting list.

### Chunk 15: The board screen replaces the placeholder

- **Goal:** opening a level shows its number and its board, or says what went wrong. Every test tied to the placeholder changes with it.
- **Requirements:** Builds GR-O1, GR-O3, GR-O4, GR-B1, GR-B2, GR-B3, GR-B4, GR-T4, GR-T5, INV-5; proves GR-O1, GR-O3, GR-O4, GR-B1, GR-B3, GR-B4; rows V-6, V-14, V-15; cases and choices E-3, E-4, E-5, T-4, T-26, N-1, N-4, P5-V14, P5-V17.
- **Dependencies and entry conditions:** Chunks 11, 13, 14. C-CHROME, C-NET.
- **Inspect:** every tie of §4.3 and those that Chunk 0 added; `web/src/screens/MapScreen.tsx` with `level-map.ts` as the pattern of a screen; `web/src/app/controls.tsx`, `Frame.tsx`.
- **Files:** new `web/src/screens/PlayScreen.tsx`, `Board.tsx`, `play-view.ts`, `play-view.test.ts` with style files; new `web/tests/play-opening.spec.ts`. Removed: `web/src/screens/LevelPlaceholderScreen.tsx` and its style. Changed: `web/src/app/App.tsx`, `state.ts`, `state.test.ts`; `web/tests/map.spec.ts`, `moving.spec.ts`, `every-screen.spec.ts`, `child-safety.spec.ts`; `web/tests/support/visit-screens.ts`, `capture.ts`, `review.ts`; `web/tests/checks/art.test.ts`; the lines of the two forms in `web/tests/review/` that describe the placeholder. Many files, but one step: each of them speaks of the removed screen.
- **Tasks:**
  - [ ] Wire the level reading into the app state, read once for each visit as the map is. A return from the page cache is a new visit.
  - [ ] Board: cells in rows, walls, start, goal, character, one accessible name, no button. The place comes from style classes, not from a style attribute. It fits 5 by 5 to 8 by 8.
  - [ ] States: waiting sign; number and board; not readable with another try; gone with the way to the map only.
  - [ ] The number of the level is a numeral that the search for recovery codes does not take for a code (DA-16) and that stays visible with `--no-words`.
  - [ ] Tie by tie: change the mark of the screen in `visit-screens.ts`, the states and actions of `every-screen.spec.ts`, the table of screens in `art.test.ts` and the lines in the other specs. A test that checked only the placeholder is replaced by a named stronger one.
  - [ ] The exact request lists in `map.spec.ts` keep their meaning: the map sends no level read and no run; opening a level sends one level read.
  - [ ] `capture.ts` learns the level read as an allowed call, with a planted fault: a level answer with a forbidden member is found.
  - [ ] Browser tests: each opening case of task 05 V-6 that needs no program; the place of each cell; a tap on the board changes nothing; the name in both languages; `404` by a real import.
- **Excluded:** editor, Run, playback controls. The screen shows no control for them.
- **Safe state:** a child sees the board of the level and the way back. Nothing promises a game that is not there yet.
- **Validation and evidence** (`PLANNED_NOT_RUN`): `npm run test:browser -- play-opening.spec.ts map.spec.ts moving.spec.ts every-screen.spec.ts child-safety.spec.ts`, then WEB. The report names each test that disappeared, with its replacement, and the suite time.
- **Post-work:** PW.
- **Repair and escalation:** RE.
- **Risk and rollback:** the widest chunk. If the ties cannot all be changed within the budget of attempts, the chunk ends `INCOMPLETE` and is not split with a red suite in between. Reverting it brings the placeholder back. RB.
- **Exit condition:** WEB is green, no file names the placeholder any more, and every opening case has a named test.

### Chunk 16: Drawings and words: blocks and editor

- **Goal:** four blocks, the insertion place, the controls of the editor and its two refusals.
- **Requirements:** Builds GR-E1, GR-E9, GR-T1, GR-T2, GR-T3; proves GR-T1, GR-T2; rows V-13; cases and choices T-14.
- **Dependencies and entry conditions:** Chunk 14. No further capability than the green rule needs.
- **Inspect:** as Chunk 14; GR-E1, GR-E9, GR-T3.
- **Files:** new files in `web/src/art/blocks/` and `web/src/art/pictures/`; `web/src/art/index.ts`, `web/src/translations.ts`, `web/tests/checks/art.test.ts`, `web/tests/checks/placeholders.ts`.
- **Tasks:**
  - [ ] Blocks: move, turn left, turn right, repeat. A mirrored turn has to differ in more than its mirror image where a small child could mix them up; the choice is recorded.
  - [ ] Controls: move the insertion place back and on, move a block earlier and later, into and out of a `repeat`, fewer, more, remove. Refusals: longest program, no `repeat` in a `repeat`.
  - [ ] Words: an accessible name for each; a short word for each block for Builder; one sentence for each refusal for Builder.
  - [ ] Give every new subject a `waitsFor`.
- **Excluded:** screens; playback controls.
- **Safe state:** files that no screen shows.
- **Validation and evidence** (`PLANNED_NOT_RUN`): as Chunk 14.
- **Post-work:** PW.
- **Repair and escalation:** RE.
- **Risk and rollback:** names of controls have to be short and different from each other; the check enforces it. RB.
- **Exit condition:** all subjects pass the check and wait for approval.

### Chunk 17: Editor: add, choose, remove, count

- **Goal:** a child can build a program by taps, see where the next block goes, and see how many blocks are used.
- **Requirements:** Builds GR-O3, GR-E1, GR-E2, GR-E3, GR-E4, GR-E7, GR-E8, GR-E9, GR-E10, GR-E12, GR-K1, GR-K5, GR-K6, GR-T3, GR-T4, GR-T5, INV-4; proves GR-E1, GR-E2, GR-E7, GR-E8, GR-E9, GR-E10, GR-T3, GR-T5; rows V-4; cases and choices C-22, E-4, T-3, T-4, P5-V1, P5-V10.
- **Dependencies and entry conditions:** Chunks 15, 16. C-CHROME, C-NET.
- **Inspect:** `Control` in `web/src/app/controls.tsx`; how focus moves on other screens; DA-2, DA-6.
- **Files:** new `web/src/screens/ProgramEditor.tsx` with its style; `web/src/screens/PlayScreen.tsx`, `play-view.ts`, `play-view.test.ts`; `web/src/app/state.ts`, `state.test.ts`; new `web/tests/editor.spec.ts`; `web/tests/every-screen.spec.ts`, `web/tests/checks/art.test.ts`.
- **Tasks:**
  - [ ] Wire the session with editor and kept programs into the app state. Run is not wired and not shown.
  - [ ] Palette from `allowed_blocks`; program as a list with a visible inside for `repeat`; one visible insertion place, moved by its own controls and by choosing a block; remove.
  - [ ] Counter and longest program as numerals. The answer at the longest program: picture, for Builder also the sentence, announced politely.
  - [ ] Focus after removing: the next block, else the one before, else the palette.
  - [ ] When a kept program was dropped because the level changed, say so.
  - [ ] Browser tests: small and full palette in both pathways; add at each kind of place; remove in the middle and a filled `repeat`; twelve blocks and the refusal, also with a `repeat` as the twelfth; focus.
  - [ ] New states and actions of `every-screen.spec.ts` for both pathways.
- **Excluded:** moving, counts and nesting controls (Chunk 18); a control for them that rests all the time.
- **Safe state:** a child can build and take away. The counter is true. No control promises to play the program.
- **Validation and evidence** (`PLANNED_NOT_RUN`): `npm run test:browser -- editor.spec.ts every-screen.spec.ts`, then WEB, with the suite time.
- **Post-work:** PW.
- **Repair and escalation:** RE.
- **Risk and rollback:** whether a child understands the insertion place is known only after the check by a person (K-2). RB.
- **Exit condition:** GR-E1, GR-E2, GR-E8, GR-E10 and the counter are proven on the screen.

### Chunk 18: Editor: move, repeat and nest, with three ways of input

- **Goal:** every place and every change can be reached by single taps, by mouse, by touch and by keyboard.
- **Requirements:** Builds GR-E3, GR-E4, GR-E5, GR-E6, GR-E8, GR-E9, GR-T3, GR-T4, GR-T5; proves GR-E3, GR-E4, GR-E5, GR-E6, GR-E8, GR-E9; rows V-4; cases and choices C-21, E-4, T-8, T-18, N-4, P5-V2, P5-V11, P5-V24.
- **Dependencies and entry conditions:** Chunk 17. C-CHROME, C-NET.
- **Inspect:** the ways of input in `web/tests/every-screen.spec.ts` (`tapBy`, `hasTouch`).
- **Files:** `web/src/screens/ProgramEditor.tsx` with its style, `play-view.ts`, `play-view.test.ts`; `web/tests/editor.spec.ts`, `web/tests/every-screen.spec.ts`, `web/tests/checks/art.test.ts`.
- **Tasks:**
  - [ ] Controls of the chosen block: earlier, later, into, out of, fewer, more. They rest where there is nothing to do.
  - [ ] The answer to nesting that the level does not allow, for adding and for moving a filled `repeat`.
  - [ ] Browser test: the same nested program built and changed three times, by mouse, by emulated touch and by keyboard alone, with the same result on the page.
  - [ ] Browser test: a drag by mouse and by touch over blocks and palette changes nothing. Source check: no drag event and no pointer-move handler in `web/src`.
  - [ ] Browser test: at `max_blocks` moving, removing and counting still work; the resting controls at the first and last place, at 2 and at 9 give no answer.
- **Excluded:** long press, double tap, hover, drag; undo; clearing everything.
- **Safe state:** the editor is complete. Still nothing can be run.
- **Validation and evidence** (`PLANNED_NOT_RUN`): `npm run test:browser -- editor.spec.ts every-screen.spec.ts`, then WEB.
- **Post-work:** PW.
- **Repair and escalation:** RE.
- **Risk and rollback:** too many controls for a small screen. The controls belong to the chosen block and are not shown without one (DA-3). RB.
- **Exit condition:** task 05 V-4 passes except for its lines about Run, which Chunk 22 proves.

### Chunk 19: Code preview on the screen, and levels to try

- **Goal:** Builder sees the program as text; the review command offers levels with walls, repeats and nesting.
- **Requirements:** Builds GR-V1; proves GR-V1, GR-V2, GR-V3; rows V-5; cases and choices T-3, N-4.
- **Dependencies and entry conditions:** Chunks 5, 18. C-CHROME, C-NET.
- **Inspect:** `web/tests/support/review.ts`; DA-16.
- **Files:** new `web/src/screens/CodePreview.tsx` with its style; `web/src/screens/PlayScreen.tsx`; `web/tests/editor.spec.ts`, `web/tests/every-screen.spec.ts`, `web/tests/support/review.ts`.
- **Tasks:**
  - [ ] Show the text for Builder only, not translated, not editable, wrapping inside its box.
  - [ ] Tests: it follows add, move, count and remove; the same after a change of language; absent in Explorer; no editable element.
  - [ ] Let the review command use the test levels, with players who already stand at a level with `repeat` and at one with nesting.
- **Excluded:** syntax colours, copying, editing.
- **Safe state:** reading aid only.
- **Validation and evidence** (`PLANNED_NOT_RUN`): `npm run test:browser -- editor.spec.ts every-screen.spec.ts`; `npm run review` starts and stops cleanly; then WEB.
- **Post-work:** PW.
- **Repair and escalation:** RE.
- **Risk and rollback:** low. RB.
- **Exit condition:** task 05 V-5 passes on the page. **From here on the owner can try the editor on a tablet (P5-Q7).** The report says so. It is advice and holds nothing back; if the owner prefers to see it with Run, the moment after Chunk 23 is as good.

### Chunk 20: Drawings and words: run, playback, success

- **Goal:** Run, pause, go on, back to start, skip, success, star, empty star, next level, play again.
- **Requirements:** Builds GR-A5, GR-S1, GR-S2, GR-S3, GR-T1, GR-T2; proves GR-T1, GR-T2; rows V-13; cases and choices T-14.
- **Dependencies and entry conditions:** Chunk 16. No further capability than the green rule needs.
- **Inspect:** as Chunk 14; the present star, play and hourglass pictures.
- **Files:** new files in `web/src/art/pictures/`; `web/src/art/index.ts`, `web/src/translations.ts`, `web/tests/checks/art.test.ts`, `web/tests/checks/placeholders.ts`.
- **Tasks:**
  - [ ] Draw the controls so that Run, go on and next level cannot be taken for each other.
  - [ ] Empty star: the same outline without filling, different in grey.
  - [ ] Words: a name for each control; the success for Builder in one sentence that speaks of this run; the announcement for each result.
  - [ ] Give every new subject a `waitsFor`.
- **Excluded:** hints (Chunk 21).
- **Safe state:** files that no screen shows.
- **Validation and evidence** (`PLANNED_NOT_RUN`): as Chunk 14.
- **Post-work:** PW.
- **Repair and escalation:** RE.
- **Risk and rollback:** Run and the present Play sign of the start screen look alike to a child. A shape of its own is preferred. RB.
- **Exit condition:** all subjects pass the check and wait for approval.

### Chunk 21: Eight draft hints

- **Goal:** a hint for each of four failures in each pathway: a picture that explains itself for Explorer, a picture and one sentence for Builder.
- **Requirements:** Builds GR-F1, GR-F4, GR-F5, GR-T1; proves GR-F1, GR-F4, GR-F5, GR-T1; rows V-13; cases and choices T-12, T-14.
- **Dependencies and entry conditions:** Chunk 20. No further capability than the green rule needs.
- **Inspect:** GR-F1 to GR-F5; task 05 Appendix A, P5-Q1 and P5-Q2.
- **Files:** new files in `web/src/art/hints/`; `web/src/art/index.ts`, `web/src/translations.ts`, `web/tests/checks/art.test.ts`, `web/tests/checks/placeholders.ts`.
- **Tasks:**
  - [ ] Draw the hints with the shapes of the board, so that a child recognises wall, edge, goal and character.
  - [ ] Sentences for Builder in both languages. `ended_short` speaks of the way that is still missing, `step_limit` of the whole program. None calls a block wrong.
  - [ ] A type that needs all eight, also the Explorer hint for `step_limit`.
  - [ ] Mark all of them as drafts that Phase 06 finalizes, in the `waitsFor`.
- **Excluded:** calling them final; hints for single levels.
- **Safe state:** files that no screen shows.
- **Validation and evidence** (`PLANNED_NOT_RUN`): as Chunk 14; the test finds eight hints that differ from each other.
- **Post-work:** PW.
- **Repair and escalation:** RE.
- **Risk and rollback:** a picture without words is hard to get right. V-20 shows it, and Phase 06 replaces the drafts. RB.
- **Exit condition:** eight hints exist and wait.

### Chunk 22: Run, playback and result on the screen

- **Goal:** a tap on Run sends the program, the character walks the trace, and the result follows.
- **Requirements:** Builds GR-O2, GR-O3, GR-E11, GR-E12, GR-E13, GR-R1, GR-R2, GR-R3, GR-R4, GR-R5, GR-R6, GR-A1, GR-A2, GR-A3, GR-A5, GR-A6, GR-A7, GR-A8, GR-A9, GR-A10, GR-F1, GR-S1, GR-T4, GR-T5, INV-4, INV-5; proves GR-O2, GR-O3, GR-E7, GR-E11, GR-E12, GR-E13, GR-R1, GR-R2, GR-A6, GR-A9, INV-5; rows V-2, V-4, V-6, V-7, V-8; cases and choices A-1, C-1, C-2, E-4, T-8, T-23, T-24, P5-V3.
- **Dependencies and entry conditions:** Chunks 11, 19, 21. C-CHROME, C-NET.
- **Inspect:** `waitingScreens` and `AppAction` in `web/src/app/state.ts`; the hourglass style in `Frame.module.css`; the policy in `web/tests/support/preview.ts`.
- **Files:** new `web/src/screens/RunControls.tsx`, `Result.tsx` with style files; `web/src/screens/PlayScreen.tsx`, `Board.tsx`, `ProgramEditor.tsx` with their styles, `play-view.ts`, `play-view.test.ts`; `web/src/app/state.ts`, `state.test.ts`; new `web/tests/run.spec.ts`; `web/tests/every-screen.spec.ts`, `web/tests/checks/art.test.ts`. One step, because Run without a result or without an answer to a refusal would claim something untrue.
- **Tasks:**
  - [ ] Wire the runs into the app state, with their waiting sign. Decide with the present page events what happens to a playback when the page is left (a new visit has none).
  - [ ] Run and the three controls of GR-A5. Run shows that it waits: for its own answer, for an old run, for the wait of the page.
  - [ ] The character moves by style classes and keyframes; the running block is marked by more than colour; with reduced motion there is no transition.
  - [ ] When Run is tapped, bring board and controls into view. Do not follow the running block.
  - [ ] Result: success, or the hint of the pathway. It is announced once each time it is shown, from a live region that exists before.
  - [ ] Every refusal and a lost answer show their text in the message area, and the program stays.
  - [ ] Browser tests on a real server: all five outcomes; five quick taps; an empty program and one with an empty `repeat`; the number on the screen equals `block_count` for flat, repeated, nested and empty programs in each pathway that allows them; the version in the body after an import between map and opening; the body equals the program that was meant; no request after opening, changing, leaving and time passing; the editor rests until the result.
  - [ ] Browser test before Run: three programs (right, wrong, too long for the star) leave the page equal except for blocks, counter and preview.
- **Excluded:** marks in the program and scrolling to the hint (Chunk 24); star, next level and playing again as a control (Chunk 25); the full proof of the first change after a result, which the module of Chunk 11 already handles (Chunk 24, Chunk 25); the control that reads a level again after `409` (Chunk 26).
- **Safe state:** a run ends in a true result or a true message, and the program can be changed afterwards, which takes the result away. After `409` the way on is the map until Chunk 26 adds the control. The success does not speak of a star yet.
- **Validation and evidence** (`PLANNED_NOT_RUN`): `npm run test:browser -- run.spec.ts every-screen.spec.ts`, then WEB, with the suite time. No test waits for a playback in real time.
- **Post-work:** PW.
- **Repair and escalation:** RE.
- **Risk and rollback:** a policy violation by a style that is set from a script. Classes are the default; every browser test fails on a violation. RB.
- **Exit condition:** the core loop works in both pathways on a real server.

### Chunk 23: Playback in every state

- **Goal:** the full proof of task 05 V-8 on the screen.
- **Requirements:** Proves GR-R3, GR-A1, GR-A2, GR-A3, GR-A5, GR-A7, GR-A8, GR-A10, INV-1, INV-2; rows V-8; cases and choices A-1, C-3, C-4, C-7, C-8, T-9, T-10, T-26, T-27, N-2, N-4, P5-V4, P5-V5, P5-V19.
- **Dependencies and entry conditions:** Chunk 22. C-CHROME, C-NET.
- **Inspect:** `page.clock` in `web/tests/recovery.spec.ts` and `start.spec.ts`; the present waiting tests.
- **Files:** new `web/tests/playback.spec.ts`; repairs in the files of Chunk 22 where a test finds a fault.
- **Tasks:**
  - [ ] Each control of GR-A5 and Run in each state of GR-A10, as one table in the test.
  - [ ] Pause, go on, back to start and skip at the first, a middle and the last step; back to start after a success and after a failure; the request log does not grow.
  - [ ] Position, direction and marked block after each step of a program with nested repeats; 200 steps with skipping and with the clock.
  - [ ] Replaced answers: a turn whose entry lies two cells further; `reached_goal` after a step beside the goal. Both are shown as they came.
  - [ ] A record of everything that is announced: nothing during many steps, one announcement for each time the result is shown.
  - [ ] Reduced motion: no transition, the same steps at the same times. No result word or picture on the page before the end, also in a repeated playback.
- **Excluded:** new behaviour.
- **Safe state:** tests and repairs only.
- **Validation and evidence** (`PLANNED_NOT_RUN`): `npm run test:browser -- playback.spec.ts`, then WEB. The report names which answers were replaced.
- **Post-work:** PW.
- **Repair and escalation:** RE.
- **Risk and rollback:** tests that look too early. They stop the clock of the page and never sleep. RB.
- **Exit condition:** every scenario of task 05 V-8 has a named test.

### Chunk 24: Failure: marks, view and trying again

- **Goal:** after a failure the child sees the hint and the place together and can go on.
- **Requirements:** Builds GR-F1, GR-F2, GR-F3, GR-F5, GR-F6, GR-T5; proves GR-F1, GR-F2, GR-F3, GR-F5, GR-F6; rows V-9; cases and choices E-4, T-3, T-9, T-12, N-2, P5-V12, P5-V23.
- **Dependencies and entry conditions:** Chunk 22. C-CHROME, C-NET.
- **Inspect:** GR-F1 to GR-F6; DA-6, DA-7.
- **Files:** `web/src/screens/Result.tsx`, `ProgramEditor.tsx`, `PlayScreen.tsx` with their styles, `play-view.ts`, `play-view.test.ts`; new `web/tests/failure.spec.ts`; `web/tests/every-screen.spec.ts`, `web/tests/checks/art.test.ts`.
- **Tasks:**
  - [ ] Mark for Builder: last block, end of the program (also an empty one), nothing for `step_limit`. No mark for Explorer.
  - [ ] Bring hint and marked place into view together, by scrolling the page if needed. The hint does not cover the place.
  - [ ] The first change takes hint and mark away and puts the character back. Run works again without a change.
  - [ ] Browser tests: four outcomes in two pathways on a real server, `step_limit` with nesting, and a replaced answer for the Explorer case; 20 **nested** blocks with the failure at the last one and at the end behind them, at three sizes; an empty program; change after a failure; Run again.
  - [ ] Focus goes to the result; from there the next Tab reaches a control of the screen.
- **Excluded:** final hints; following the running block.
- **Safe state:** complete failure path.
- **Validation and evidence** (`PLANNED_NOT_RUN`): `npm run test:browser -- failure.spec.ts every-screen.spec.ts`, then WEB. The test reads boxes and window and scrolls nothing itself.
- **Post-work:** PW.
- **Repair and escalation:** RE.
- **Risk and rollback:** the low window of 1366 by 768. The layout of DA-6 is checked there first. RB.
- **Exit condition:** task 05 V-9 has a named test for each case and size.

### Chunk 25: Success: star, next level and going on

- **Goal:** after a success the child sees the star of this run and has a way forward.
- **Requirements:** Builds GR-S2, GR-S3, GR-S4, GR-S5, GR-S6, GR-S7, GR-T5; proves GR-S1, GR-S2, GR-S3, GR-S4, GR-S5, GR-S6, GR-S7, INV-1; rows V-10; cases and choices C-5, C-6, C-8, C-13, C-14, E-4, T-7, T-10, T-11, T-13, N-3, P5-V8, P5-V20.
- **Dependencies and entry conditions:** Chunks 12, 22. C-CHROME, C-NET.
- **Inspect:** `openLevel` in `web/src/app/state.ts` when it is called from the screen `level`; GR-S1 to GR-S7.
- **Files:** `web/src/screens/Result.tsx`, `PlayScreen.tsx` with their styles, `play-view.ts`, `play-view.test.ts`; `web/src/app/state.ts`, `state.test.ts`; new `web/tests/success.spec.ts`; `web/tests/every-screen.spec.ts`, `web/tests/checks/art.test.ts`.
- **Tasks:**
  - [ ] Star, empty star or nothing. No number of blocks for a star anywhere (P5-V8).
  - [ ] Wire the reading of the next level. While it runs a waiting sign stands where the control will appear, and the place does not jump. The way to the map works all the time.
  - [ ] The next level opens with ID, version and position of the list, as a new visit. After the last level the map is the main way.
  - [ ] Play again and the first change take the success away and keep the program.
  - [ ] Browser tests on a real server: with a star, without, without a target, a star earned before; last level; a pathway with one level; a level put behind by an import. Replaced or held: list lost, list delayed, a `star` that does not fit the count. A real `401` on the list by a deleted player: start screen, card marked.
  - [ ] Browser tests: back to start after a success; one list read for each success and none for a repeated playback.
- **Excluded:** celebration beyond a picture; best counts; sharing.
- **Safe state:** complete success path.
- **Validation and evidence** (`PLANNED_NOT_RUN`): `npm run test:browser -- success.spec.ts every-screen.spec.ts`, then WEB.
- **Post-work:** PW.
- **Repair and escalation:** RE.
- **Risk and rollback:** opening the same screen again with another level: old state must not be left over. The new visit number is the guard. RB.
- **Exit condition:** task 05 V-10 has a named test for each case.

### Chunk 26: Refused and lost runs

- **Goal:** every row of the first table of task 05 §7 is shown as stated, and Run rests or works as stated.
- **Requirements:** Builds GR-R4; proves GR-R4, GR-C4; rows V-7; cases and choices A-2, A-4, A-5, A-6, A-7, A-8, C-15, C-17, E-4, T-23, P5-V25.
- **Dependencies and entry conditions:** Chunk 22. C-CHROME, C-NET.
- **Inspect:** task 05 §7 and GR-R4; the import helper of Chunk 13.
- **Files:** `web/src/screens/PlayScreen.tsx`, `play-view.ts`, `play-view.test.ts`; new `web/tests/run-refusals.spec.ts`; `web/tests/every-screen.spec.ts`, `web/tests/checks/art.test.ts`.
- **Tasks:**
  - [ ] After `409` a control reads the level again when the child taps it. A program that still fits stays; otherwise the app says that the level has changed.
  - [ ] Real server: `409` by a new version, `404` by a retired level, `403` by an unsolved level put in front, `401` by a deleted player.
  - [ ] After `403` and `404` Run rests for the whole visit, also after a change of the program. After `409` it works again once the level was read, and the body has the new version.
  - [ ] Replaced: `422`, `400`, `413`, `415`, an unknown code, `500`, no answer, no JSON, a wrong form. The program is the same after each, and no detail of the answer is on the page.
  - [ ] One request for each tap that counts and none by itself, for every row.
- **Excluded:** the `429` (Chunk 27); late answers (Chunk 29).
- **Safe state:** complete refusal paths.
- **Validation and evidence** (`PLANNED_NOT_RUN`): `npm run test:browser -- run-refusals.spec.ts every-screen.spec.ts`, then WEB. The report names which answers were replaced.
- **Post-work:** PW.
- **Repair and escalation:** RE.
- **Risk and rollback:** an import beside a running server changes the tree for one test only, because each test has its own server. RB.
- **Exit condition:** each row has a named test with text, controls, program and request count.

### Chunk 27: The limit and its wait

- **Goal:** after a real `429` Run waits on this page for everybody.
- **Requirements:** Builds GR-R5; proves GR-R5; rows V-7; cases and choices A-3, T-20, P5-V22.
- **Dependencies and entry conditions:** Chunk 26. C-CHROME, C-NET.
- **Inspect:** the real `429` in `web/tests/levels-helper.spec.ts`; the wait of recovery in `web/tests/recovery.spec.ts`; the table of waits in `every-screen.spec.ts`.
- **Files:** new `web/tests/run-limit.spec.ts`; `web/tests/every-screen.spec.ts`; repairs in the files of Chunk 22.
- **Tasks:**
  - [ ] Empty the bucket of one player with runs from the test, stop the clock of the page, then tap Run.
  - [ ] Message with a picture; the editor works; Run shows the waiting sign and sends nothing.
  - [ ] The same on another level, for another player, in a new visit, and when the `429` comes after the child has left (held answer): there without the message.
  - [ ] After the time of `Retry-After` and the margin Run works, and only a new tap sends. A second test with a replaced long `Retry-After` and `run_ip`.
- **Excluded:** a shown countdown; a change to a limit.
- **Safe state:** tests and repairs only.
- **Validation and evidence** (`PLANNED_NOT_RUN`): `npm run test:browser -- run-limit.spec.ts`, then WEB.
- **Post-work:** PW.
- **Repair and escalation:** RE.
- **Risk and rollback:** the real wait is about two seconds. Without a stopped clock the test would pass or fail by chance. RB.
- **Exit condition:** the four places of GR-R5 and the time after them have named tests, at least one with a real `429`.

### Chunk 28: Unfinished programs in the browser

- **Goal:** the full proof of task 05 V-11.
- **Requirements:** Proves GR-R2, GR-K1, GR-K2, GR-K3, GR-K4, GR-K5, GR-K6, INV-7; rows V-6, V-11; cases and choices C-11, C-12, C-18, C-19, C-20, T-23, P5-V6, P5-V7, P5-V9, P5-V15.
- **Dependencies and entry conditions:** Chunks 24, 25. C-CHROME, C-NET.
- **Inspect:** the Back tests in `web/tests/moving.spec.ts`, which start Chrome with its page cache; `web/tests/support/storage.ts` and `profiles.ts`.
- **Files:** new `web/tests/unfinished.spec.ts`; repairs in `web/src/play/` and `web/src/app/state.ts` with their tests.
- **Tasks:**
  - [ ] Leave and open again; two levels; another player on the same level, also after a failure; start screen and back; reload.
  - [ ] After a success: unchanged, changed, changed and changed back; leaving before the playback ends, unchanged and changed.
  - [ ] An import that makes the kept program unfit, and one that keeps it fit.
  - [ ] The Back button of the browser with and without the page cache: the level is read again, the program is there, no run was sent, no playback runs.
  - [ ] One tap on the way back leads to the map from building, waiting, playing and each result, without a question.
  - [ ] After each step: exact storage content, address and history length.
- **Excluded:** any storing.
- **Safe state:** tests and repairs only.
- **Validation and evidence** (`PLANNED_NOT_RUN`): `npm run test:browser -- unfinished.spec.ts`, then WEB.
- **Post-work:** PW.
- **Repair and escalation:** RE.
- **Risk and rollback:** Playwright starts Chrome without its page cache unless told otherwise. The test shows that the page really came from it, or it does not count. RB.
- **Exit condition:** each scenario of task 05 V-11 has a named test.

### Chunk 29: Late answers

- **Goal:** the full proof of task 05 V-12.
- **Requirements:** Proves GR-R6, GR-C3, INV-7; rows V-12; cases and choices A-2, C-9, C-10, P5-V16, P5-V21.
- **Dependencies and entry conditions:** Chunks 25, 26, 27. C-CHROME, C-NET.
- **Inspect:** `web/tests/late-answers.spec.ts` and `web/tests/support/held.ts` in full.
- **Files:** new `web/tests/late-runs.spec.ts`; `web/tests/support/held.ts` if the run needs it; repairs in `web/src/play/` with their tests.
- **Tasks:**
  - [ ] Success, failure, `401` and a lost answer, each held until the map, the settings, another player, another level or the same level in a new visit is shown. The test waits until the app has read the answer before it looks.
  - [ ] The `401` with its own player open (start screen, card marked) and with another one open (only the card).
  - [ ] In a new visit while the old run waits: a change of the program works, a tap on Run sends nothing; after the end the sign goes and one tap sends one request.
  - [ ] Another player runs at once while the first one's run waits.
  - [ ] A late success is on the map at the next reading. A late level read and a late list change nothing.
- **Excluded:** new behaviour.
- **Safe state:** tests and repairs only.
- **Validation and evidence** (`PLANNED_NOT_RUN`): `npm run test:browser -- late-runs.spec.ts late-answers.spec.ts`, then WEB.
- **Post-work:** PW.
- **Repair and escalation:** RE.
- **Risk and rollback:** the product of cases. Every case is needed; the cases share one table and one server for each test. RB.
- **Exit condition:** each combination of task 05 V-12 has a named test.

### Chunk 30: Sizes, names, focus and grey pictures in every state

- **Goal:** the full proof of task 05 V-14.
- **Requirements:** Proves GR-B1, GR-B2, GR-B4, GR-A9, GR-T3, GR-T4, GR-T5; rows V-14; cases and choices T-18, T-19, P5-V23.
- **Dependencies and entry conditions:** Chunks 23, 24, 25, 26, 27. C-CHROME, C-NET.
- **Inspect:** `faultsOfSize`, `faultsOfKeyboard`, `differ` and the grey test in `web/tests/every-screen.spec.ts`.
- **Files:** new `web/tests/play-sizes.spec.ts`; `web/tests/every-screen.spec.ts`; repairs in the styles and components of the play screen.
- **Tasks:**
  - [ ] A list of all states of the play screen, compared with the states of the session, so that a new state without a measurement is found.
  - [ ] Each state in both languages at three sizes: 48 by 48, no sideways scrolling, names, pictures, visible focus.
  - [ ] 5 by 5 and 8 by 8: every cell, wall, start and goal at its place. 8 by 8 with 20 blocks and two levels of nesting: each block inside its `repeat`.
  - [ ] Scroll to the end of a program with 20 blocks and tap Run: at the first step the whole board and the three controls are inside the window, at three sizes.
  - [ ] The whole loop by keyboard alone; the focus after each change of state.
  - [ ] Grey pictures: wall, goal, start, four directions, running block, marked block, chosen block, star and empty star, resting controls.
- **Excluded:** other browsers and real devices (V-19, Phase 07).
- **Safe state:** tests and repairs of the look.
- **Validation and evidence** (`PLANNED_NOT_RUN`): `npm run test:browser -- play-sizes.spec.ts every-screen.spec.ts`, then WEB, with the suite time.
- **Post-work:** PW.
- **Repair and escalation:** RE.
- **Risk and rollback:** many states times two languages times three sizes. If the suite time needs it, sizes are measured in one page for each state, as today. RB.
- **Exit condition:** every state is measured, and the list of states is complete by a test.

### Chunk 31: Child-safety search

- **Goal:** the session of task 04 V-16 extended by both calls and every new state, with a planted fault for each new rule.
- **Requirements:** Proves GR-K3, INV-3, INV-4, INV-5, INV-6, INV-8; rows V-15; cases and choices E-4, T-6, T-15, T-16, T-25, T-32.
- **Dependencies and entry conditions:** Chunks 28, 29. C-CHROME, C-NET.
- **Inspect:** `web/tests/support/capture.ts` and `web/tests/child-safety.spec.ts` in full.
- **Files:** `web/tests/support/capture.ts`, `web/tests/child-safety.spec.ts`.
- **Tasks:**
  - [ ] Allow the body of a run by its exact members, block by block, and nothing beside them.
  - [ ] Extend the session: build, run, fail, hint, change, success, next level, refusal, a second player, for both pathways.
  - [ ] Rules for the new states: no word or member for a reference solution, no program or result in storage, address or history, no text field, no link.
  - [ ] One planted fault for each new or changed rule, for example an extra member in a run body, a program in the storage, a reference solution in a level answer, an editable preview. Each one is found.
  - [ ] Show that numerals and preview are not taken for a recovery code, and that a real code on the play screen would be found.
- **Excluded:** loosening a present rule.
- **Safe state:** tests only.
- **Validation and evidence** (`PLANNED_NOT_RUN`): `npm run test:browser -- child-safety.spec.ts`, then WEB. The report lists each rule with its planted fault.
- **Post-work:** PW.
- **Repair and escalation:** RE.
- **Risk and rollback:** a search that finds nothing because it looks at nothing. The planted faults are the guard. RB.
- **Exit condition:** no finding in the session and every planted fault is found.

### Chunk 32: The whole loop

- **Goal:** the way of a child from the first visit to the next level, in both pathways, on a real server.
- **Requirements:** Rows V-16; cases and choices C-16, T-1, T-5, T-13, T-29, T-30.
- **Dependencies and entry conditions:** Chunks 28, 29, 30. C-CHROME, C-NET.
- **Inspect:** `web/tests/support/codes.ts`, `two-pages.ts`; task 05 V-16.
- **Files:** new `web/tests/whole-loop.spec.ts`.
- **Tasks:**
  - [ ] For each pathway: first visit, Play, choice, map, level 1, a failure, the hint, a second try, success, next level, map. No step uses anything but taps.
  - [ ] Reload: the map shows the progress. A recovery code in a second browser context shows the same.
  - [ ] The same player in two pages: both work, and the better result stays.
  - [ ] Annotate the number of taps from opening to the first solved level, as information for Phase 07.
- **Excluded:** time by a person; new behaviour.
- **Safe state:** tests only.
- **Validation and evidence** (`PLANNED_NOT_RUN`): `npm run test:browser -- whole-loop.spec.ts`, then WEB.
- **Post-work:** PW.
- **Repair and escalation:** RE.
- **Risk and rollback:** a real recovery code in the test output. Codes are typed by the present helper, which never prints them. RB.
- **Exit condition:** both pathways pass from an empty browser.

### Chunk 33: Review command, forms and the time of CI

- **Goal:** a person can do V-19 and V-20, and the `web` job has enough time.
- **Requirements:** Rows V-19, V-20; cases and choices E-5, T-33.
- **Dependencies and entry conditions:** Chunk 30. C-NET. For a changed time limit: measured suite times from the chunks before.
- **Inspect:** `web/tests/support/review.ts`, `web/tests/review/devices.md`, `web/tests/review/without-reading.md`, the `web` job in `.github/workflows/ci.yml`.
- **Files:** `web/tests/support/review.ts`, `web/tests/review/devices.md`, `web/tests/review/without-reading.md`; `web/tests/every-screen.spec.ts` or a small spec for the hidden words; `.github/workflows/ci.yml` only if the measurement needs it.
- **Tasks:**
  - [ ] With `--no-words` the number of the level, the count of a `repeat` and the counter stay visible, and every word, the preview included, is hidden. A browser test reads both from the page.
  - [ ] Players and levels of the review command cover: build, fail in each way, hint, success, next level, `repeat`, nesting, last level.
  - [ ] Extend both forms by the play screen: the full loop on a tablet both ways round; for Explorer build, run, fail, understand the hint, change, succeed, go on without words. Update the table of words and the steps that spoke of the placeholder. The forms stay empty.
  - [ ] Compare the measured time of the `web` job's commands with its 15 minutes. Change `timeout-minutes` only if the measured time, with a margin for a slower machine, does not fit. Record measurement, margin and value.
  - [ ] `README.md` stays as it is unless a command for developers has changed.
- **Excluded:** doing the checks; reporting them as done; any other line of the workflow.
- **Safe state:** tools and forms only.
- **Validation and evidence** (`PLANNED_NOT_RUN`): `npm run review` and `npm run review -- --no-words` start and stop cleanly; WEB. `git diff` of the workflow shows at most one line.
- **Post-work:** PW.
- **Repair and escalation:** RE.
- **Risk and rollback:** the running time on GitHub is unknown until the owner pushes (K-6). RB.
- **Exit condition:** both forms cover the play screen, and the decision on the time limit is recorded with its numbers.

### Chunk 34: Final verification and report

- **Goal:** prove the whole delivery. No new feature and no new test idea.
- **Requirements:** Proves GR-F4, GR-T1, GR-T2, INV-8, INV-9, INV-10; rows V-13, V-17, V-18; cases and choices T-14, T-17, T-21, T-22, T-28, T-31, P5-V18; runs every other proof of §5 again.
- **Dependencies and entry conditions:** Chunks 0 to 33. Each of them ended `CONTINUABLE`.
- **Inspect:** the whole diff against the base of Chunk 0, every new file, task 05 §9 and §11.
- **Files:** none, except repairs inside task 05 §4.
- **Tasks:**
  - [ ] Run GO and WEB from a clean copy with a clean install, and record names, counts and the suite time.
  - [ ] Run every mandatory proof of §5 again as part of WEB, and complete the rule table: GR ID, V row, test name, result. A rule without passing evidence is a deviation and is reported.
  - [ ] `git diff --stat` against the base: only files of task 05 §4. `package.json`, lockfile, Go files, `go.mod`, `go.sum`, ADRs, tasks, PRD and the storage format are byte-identical to §2.
  - [ ] Search for leftovers: the placeholder, unused modules and exports of `web/src/play/`, phase and chunk labels, local paths, disabled tests.
  - [ ] Count the unit tests, build checks and browser tests against Chunk 0 and name every test that disappeared, with its replacement.
  - [ ] Write the report of §10, with every Level 1 choice, everything that waits for approval, everything that no person has done, and whether a Level 2 matter came up.
- **Excluded:** commit, push, a review of its own work presented as independent.
- **Safe state:** a delivery that is ready for an independent review, or an honest account of what is missing.
- **Validation and evidence** (`PLANNED_NOT_RUN`): the outputs above. V-17 and V-18 of task 05.
- **Post-work:** PW over the whole delivery.
- **Repair and escalation:** RE.
- **Risk and rollback:** a fault found here goes back into a bounded repair with its own test, and this chunk starts again. RB.
- **Exit condition:** `READY_FOR_REVIEW`, `BLOCKED` or `INCOMPLETE` by task 05 §11.

## 10. Final Acceptance and Evidence Obligations

**`READY_FOR_REVIEW` (executor, task §11):**

- [ ] V-1 to V-18 exist and pass locally, with commands and results in the report. A skipped test is reported as skipped.
- [ ] Each of the 69 GR rules has passing evidence in the rule table, or its deviation is reported.
- [ ] Both forms cover the play screen, and V-19 and V-20 are listed as **not done** as long as no person has done them.
- [ ] Every Level 1 choice is listed with its reason; every drawing and text that waits for approval is listed.
- [ ] The report has the base revision, the changed files, the state of the working tree, the versions of Go, Node, npm and Chrome, which answers were replaced, unverified checks, deviations and questions, and says whether a Level 2 matter came up (INV-10).
- [ ] Only files of task §4 changed; packages, lockfile, Go files, storage format and approved documents are byte-identical.
- [ ] GO equals the baseline; the counts of WEB are explained against the baseline; the time of the browser suite is recorded.

**"Phase 05 done" (outside the executor's authority):**

- [ ] The owner has approved the drawings and words of GR-T2.
- [ ] The owner has pushed, and the workflow on GitHub is green.
- [ ] An independent review has accepted the implementation.

**Not needed for either:** the final hints (Phase 06), V-19 (P5-Q7) and V-20 (P5-V18). Both checks, and V-18 and V-19 of task 04, are due before launch, in Phase 07 at the latest. Doing V-20 before Phase 06 draws the final hints is advised.

## 11. Risks, Open Questions, and Escalation

| ID | Risk or unknown | Evidence or assumption | Impact | Mitigation or decision needed | Blocking? |
| --- | --- | --- | --- | --- | --- |
| K-1 | Sources or HEAD change before or during execution | Hashes of §2 | Coverage may be wrong | Chunk 0 and each chunk check; material drift stops the work | No |
| K-2 | A young child may not understand the insertion place and the controls | Known only after V-20 and play tests | The core loop fails for Explorer | DA-2, DA-3; the owner's look after Chunk 19; choices are Level 1 and can change | No |
| K-3 | Nobody has tried the app on a tablet, in Safari or in Firefox | Task 04 V-18 is postponed | A fault may be found late | P5-Q7 accepts it; only features that the build target and today's code already use | No |
| K-4 | Board, controls, program and hint compete for a window 768 high | Arithmetic; not measured | GR-A9 or GR-F6 fails | DA-6, DA-7; Chunk 15 measures early; if no layout can meet a rule, that is Level 2 | No |
| K-5 | Chunk 15 changes many tests at once | §4.3 | A long red phase inside the chunk | One tie after the other; Chunk 0 completes the list | No |
| K-6 | The longer browser suite does not fit 15 minutes on GitHub | 477 s before this phase; speed there unknown | A red job after the push | DA-20; Chunk 33 decides after the measurement; an early push by the owner would show it | No |
| K-7 | A second interpreter slips in, for example to draw a movement | FR-10 | INV-2 broken | The playback module gets neither program nor walls; replaced traces | No |
| K-8 | A reader that is too strict takes a saved run as lost | Task §5 names it for the step limit | A child sees "did not work" after a success | Golden files, real answers, the test on `MaxSteps` | No |
| K-9 | `storage.spec.ts` line 1158 fails by chance | About once in 600 (`REPORTED`) | A false alarm | Report it with its output; never retry silently | No |
| K-10 | Drawings and words are not approved | GR-T2, GR-F4 | "Done" waits | Files and groups of their own; the list is in the report | No |
| K-11 | A run is lost although the server saved it | ADR 0005 §3.6 | The child sees no success for it | Accepted: the text claims neither, and running again is safe | No |
| K-12 | The npm grant is missing | §8.2 | Chunk 0 has no web baseline | The owner gives C-NPM with the execution instruction | **For Chunk 0** |

**Open questions for the owner before execution:** the mode, the location for handoffs and evidence, and C-NPM. None is a product question.

**Known source discrepancies (reported, not edited):** ADR 0005 §8.

Stop for a conflict between approved documents, a missing product decision, a change of scope or architecture, missing access, an unsafe action outside, or weaker safety. Do not stop for a default that §6.2 already covers.

## 12. Suggested Execution Prompt

Not run by this plan. The preflight has passed (§13); the execution instruction also names the closures of §13.3 as binding and gives the inputs of §13.4, C-FS included. The prompt covers Chunk 0 only; `continuous-loop` has to be requested explicitly. Values in square brackets are the owner's.

```text
Use the chunked-implementation skill in delivery-contract mode.
Controlling plan: docs/plans/05-play-experience.md, expected SHA-256 [hash of the committed plan].
Contract: docs/tasks/05-play-experience.md rev 3. Architecture: ADR 0001 to 0005. Product: docs/prd.md.

Execute Chunk 0 only, in single-chunk mode. Change no tracked file. Do not start Chunk 1.

Grant C-NPM: npm may contact only registry.npmjs.org, to read metadata for and download exactly the
packages and versions of the committed web/package-lock.json, install scripts off, integrity checks on,
writing only below web/node_modules, the npm cache and temporary clean copies;
NPM_CONFIG_UPDATE_NOTIFIER=false. No other network use. [granted: yes or no]

Handoffs and evidence go to [a location outside this repository].
Budget: 2 failed validation attempts for each issue. No push, merge or commit.
Report both baselines by name and count, the time of the browser suite, every tie to the placeholder
that the plan does not name, and the confirmed or changed defaults DA-1 to DA-20.
```

## 13. Implementation Preflight Record

Recorded at the owner's request on 2026-12-27. This is a short record of the verdict and of the closures. It is not an execution authorization. The full report is kept outside this repository.

- **Mode and pass:** `specification-readiness-authority`, Implementation preflight on the task contract and on this plan, `INITIAL` pass, round 1. It ran in a fresh session that wrote none of the documents; read-only; no network. **Limit on independence:** the author of this plan also wrote the instruction for the review.
- **Base:** `phase-05` at `8352a82032b7ce9d032660774150de413395855b`, tree `c3629be925c75891adc692956f336c411cd8e2b0`. Clean working tree, no stash, 389 tracked files. The remote and CI were not queried (`UNVERIFIED`).
- **Reviewed content:** this plan at SHA-256 `e6cd55757b28bc8a55d48b9cebe61a170acc235778314704f07679a1f72bc513` (1,469 lines). 119 of 119 source hashes were OK before and after. No drift.
- **Acceptance of the closures:** by the product owner on 2026-12-27 ("I approved and accepted closures P5-PF-01 to P5-PF-08 as binding", `REPORTED`).
- **Later change to this file:** this §13, the plan-status and approval lines of §1 and the first paragraph of §12. No chunk, coverage row, scope, estimate or policy was edited; the closures add to them. The hash of this plan now differs from the value above.

### 13.1 Gates (skill §2C)

All gates **PASS**: approved, distinct from Git; committed; source freshness; base identified; documents complete, endings included; objective and outcomes; scope and exclusions; acceptance and verification; PRD, architecture, security and repository constraints; prior accepted behaviour present; no blocking contradiction and no missing Level 2 decision. The owner's messages are `REPORTED`. Neither rev 3 of the task nor this plan had a separate review before.

### 13.2 Plan-against-contract checks

- **Coverage:** recounted separately: 69 GR rules, 10 invariants, 20 V rows, 8 answers and 22 cases, 5 extensions, 33 + 4 traceability rows, 25 P5-V. The maps of §5.1 and §5.2 equal the chunk bodies.
- **Fidelity:** no approved rule dropped, weakened or added. DA-1 to DA-20 are Level 1. A paper model of DA-2 and DA-3 reached every valid program of up to 5 blocks, two levels of `repeat` included.
- **Order and safety:** no forward dependency; no chunk needs a Go file, a package or a storage change.
- **Executor:** compatible; its four hashes equal §1. **Estimates:** 35 rows sum to 114.5 and 184 hours. Chunks 15 and 22 need the closest review.

### 13.3 Non-blocking findings and their closures

There was no blocking finding. **The closures are binding for the executor.** Where a closure and a chunk differ, the closure governs. None changes a rule of the task or an ADR.

| ID | Finding | Closure |
| --- | --- | --- |
| P5-PF-01 (Level 0) | After Chunk 17 a `repeat` can be refused inside a `repeat`, but only Chunk 18 builds the answer (GR-E9) | Chunk 17 also shows the answer when a block is **added**, with a browser test on a level without nesting. Chunk 18 keeps the answer for **moving** |
| P5-PF-02 (Level 1) | "No `repeat` in a `repeat`" (Chunk 16) is untrue where nesting is allowed and a third level is refused (GR-E6) | Picture and words are true in both cases, or there are two answers. Chunk 18 tests the refusal of a third level, for adding and for moving |
| P5-PF-03 (Level 0) | Three scenarios of the contract are in no browser task | Named tests: (a) Chunk 25: Run after a success takes the success away and sends one request; (b) Chunk 7 or 11, and Chunk 23: back to start rests after a result without steps; (c) Chunk 23: the table of states has a column for the editor, which also rests during a repeated playback |
| P5-PF-04 (Level 0) | §4.3 misses a tie: `web/src/screens/level-map.test.ts` expects no further call after a level is opened | Chunk 15 may change this file. It then expects exactly one level read after a tap on an open level, and none after a tap on a locked one or on the settings |
| P5-PF-05 (Level 1) | §5.1 says that Chunk 22 proves GR-A9 at one size, but no task does; the full proof is Chunk 30 | Chunk 22 has a browser test at 1366 by 768 with the 8 by 8 level and 20 blocks: scroll to the end, tap Run, then the whole board and the three controls are inside the window |
| P5-PF-06 (Level 0) | "No test longer than the 30 s" (§8.3) does not fit present tests, and one test measures all states of a screen | The rule holds for new tests. A test with a longer limit keeps it, and the child-safety session may raise its own, with the measured time in the report. The states of the play screen are split over several tests. No limit is raised to hide a wait. The reports of Chunks 15 to 31 name every test with a limit of its own |
| P5-PF-07 (Level 1) | Only Chunk 33 may change the time limit of the `web` job, and it could run before the last tests exist | Chunk 0 records the time of the `web` job on GitHub for Phase 04, if the owner gives it. A chunk that measures more than 12 minutes may change the one line `timeout-minutes`, with measurement, margin and value in its report. Chunk 33 runs after Chunks 31 and 32 |
| P5-PF-08 (owner's grant) | C-FS (§8.2) has no wording and leaves out Chunk 0, which writes ignored files and starts servers and Chrome | The execution instruction contains the wording of §13.4 |

### 13.4 Inputs the owner gives in the execution instruction

1. The execution mode: `single-chunk` for Chunk 0 is recommended, because its baselines decide what "green" means; also for Chunks 15 and 22. `continuous-loop` needs a named range and real fresh sessions.
2. The handoff and evidence location, outside this repository, and whether handoffs may be written without asking.
3. The expected SHA-256 of this plan as committed with this §13.
4. The grants. Proposed wording; **it grants nothing until the owner gives it:**

```text
C-NPM (from Chunk 0, for every clean install): npm may contact only registry.npmjs.org, to read metadata
for and download exactly the packages and versions of the committed web/package-lock.json, install scripts
off, integrity checks on, writing only below web/node_modules, the npm cache and temporary clean copies;
NPM_CONFIG_UPDATE_NOTIFIER=false. No other network use and no browser download.

C-FS (from Chunk 0): write the ignored folders web/node_modules, web/dist and web/test-results, the Go and
npm caches, temporary directories and databases, and the named handoff and evidence location. From Chunk 1
also the files of task 05 §4. Run loopback servers and the installed Google Chrome for tests. Stop only
processes you started. No player ID or recovery code in handoffs or saved evidence.
```

**Not verified:** the owner's messages themselves; the remote and CI; the reported baselines; the real layout; that style classes for the moving character pass the policy; every build, test, lint and install (none was run). Tasks 01 to 03, ADR 0001 to 0003 and some code were read in part.

**The verdict needs a new check** when the PRD, an ADR, task 05, a rule or chunk of this plan, the package set, the API, its limits or codes, `ci.yml`, the executor skill or the base code changes. The changes that this plan itself schedules do not count.

**Meaning of the verdict:** a separately authorized `chunked-implementation` run may start. The verdict authorizes no edit, chunk, commit, push, merge or deployment.

**Verdict:** `PREFLIGHT_PASS`
