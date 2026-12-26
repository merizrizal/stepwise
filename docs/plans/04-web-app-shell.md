# Phase 04 — Web App Shell — Implementation Plan

## 1. Plan Identity and Objective

- **Plan status (planner self-assessment):** `PLAN_READY`. This is **not** plan approval, not `PREFLIGHT_PASS` and not permission to implement. The implementation preflight ran later, on 2026-12-24, on the contract and this plan: `PREFLIGHT_PASS`, recorded in §13. **Its closures in §13.3 are binding for the executor.**
- **Approval:** approved by the product owner on 2026-12-24 (the owner's message "I have reviewed it, I accept and approve the plan", `REPORTED`), recorded by the committing session at commit time. The approved text is the version with SHA-256 `f56852444690f695b2259a04a3b4cdf5a0e9793fe31b217393c8964dfc874f26`; only this line and the wording that depends on it (the working-tree line below, §12) were changed when the approval was recorded; the later edits for the preflight record are listed in §13. No independent plan review was run. Approval alone authorizes no implementation. The preflight has passed (§13); next is a separate execution instruction.
- **Task boundary:** exactly the approved task contract `docs/tasks/04-web-app-shell.md` (§4 in scope, §5 excluded), governed by ADR 0004 and the PRD with D-23 and D-24. Nothing from Phases 05 to 07.
- **Objective:** a React web app that takes a child from opening the page to a level map, without sign-up, in Bahasa Indonesia or English (task §1).
- **Project mode:** **partially implemented.** The Go server, the store, the rules and the level import are accepted and merged (Phases 01 to 03). There is no `web/` directory and no `package.json`. `OBSERVED`.
- **Planning date:** 2026-12-24.
- **Repository base** (`OBSERVED`):
  - branch `phase-04`, HEAD `ee53bb91c2a7c966b7ac1b998b2b44b9241b7418`, tree `822ebdbb57a75a0ca28627890e6e212b9f598e27`;
  - parents `ded19894ca8f51cc655d0d85eba721b71a36fc74`, then `ecec320a908e8f89239c65e2cd3f4c6504055eb0` (= `main`);
  - clean working tree, nothing staged, no stash, 170 tracked files. The only change at the end of planning was this file, new and untracked;
  - `phase-04` has no upstream. The remote was not fetched, so its state and the state of CI on this commit are `UNVERIFIED`.
- **Approval and review history:**
  - The product owner approved the PRD amendment, ADR 0004 (rev 3) and task 04 (rev 4) on 2026-12-24, with the defaults of P4-Q1 to P4-Q7 (status lines, `DOCUMENTED`; the owner's words are `REPORTED`). Committed in `ded1989`; the names for P4-Q5 and P4-Q6 in `ee53bb9`.
  - Three independent draft reviews, each `DRAFT_SPEC_READY`; the last covered rev 3 of both documents. **Rev 4 of the task (the wording of WR-W5, V-13 and one row of §7) and the approval text were not reviewed separately.**
- **Source-access limits:** none for the repository. The three review reports are not files; their findings are in task 04 Appendices C and D. The PRD's embedded diagram is not readable as text; the PRD text governs.
- **Execution authorization:** **not granted** by this plan (§12).
- **Requested execution mode:** `UNSELECTED`. Recording a mode would not authorize it.
- **Executor compatibility:** checked by content against the installed `chunked-implementation` skill (entry point, core safety contract, execution policy, delivery contract) on 2026-12-24. The skill carries no version.
- **Controlling ladder:** **this document is the only controlling chunk ladder for Phase 04.** `docs/implementation-plan/04-web-app-shell.md` is a roadmap proposal; where it differs (automatic creation on the first visit, one translation file per language, device language, estimate) the approved documents win. No technical design specification exists.

Smallest meaningful outcome within this scope:

```text
open the page -> start screen, nothing created -> Play -> POST /players once, ID stored
  -> pathway choice -> GET levels -> level map; reload -> the same profile card -> the same map
```

## 2. Source Materials and Authority

Hashes were verified at planning with plain `sha256sum -c` from the repository root: 47 of 47 OK (the 46 repository files below and the owner's global agent instructions, which are kept outside this repository). `OBSERVED`.

| ID | Source | Role and authority | Read at planning |
| --- | --- | --- | --- |
| S1 | `docs/prd.md` (v0.2, D-01 to D-24) | **Product truth.** Governs behaviour | In full |
| S2 | `docs/tasks/04-web-app-shell.md` (rev 4, approved) | **Delivery boundary:** WR rules, INV, V rows, authority, completion | In full |
| S3 | `docs/adr/0004-web-app-shell-toolchain-and-browser-conventions.md` (rev 3, approved) | **Implementation constraint:** package set, toolchain, storage, ID handling, build guarantees | In full |
| S4 | `docs/adr/0001-…` (approved; amended by ADR 0002 §3.2 and ADR 0004 §3.11) | Constraint: layout, Go commands, CI | In full |
| S5 | `docs/adr/0003-…` (approved) | Constraint: API conventions, limits, errors | In full |
| S6 | `docs/adr/0002-…` (approved) | Level tree format, keys, SQLite settings | §3.5, §3.8, §3.9, §5, §6 |
| S7 | `docs/tasks/03-http-api.md` (accepted) | Accepted behaviour to preserve | In full |
| S8 | `docs/tasks/02-persistence-and-level-store.md` (accepted) | Player keys, recovery code | §3.3, §3.4, §5 |
| S9 | `docs/implementation-plan/00` to `07` | **Proposals** and consumers | `00`, `04` to `07` in full |
| S10 | `docs/plans/03-http-api.md` | **Format precedent** only | §1 to §4 and §6 to §8; samples of §5; chunks 0, 1, 11 to 13, 21 and 25; §10 to §13.2 |
| S11 | Code and tests listed in §4 | Current-state evidence | Targeted |
| S12 | The owner's global agent instructions; the handoff that prepared this unit (both kept outside this repository) | Working rules; context and risks | In full |
| S13 | Installed `chunked-implementation` and planner skills | Executor contract (§8); form of this plan | Entry points and the references that apply to a single plan and its execution |

```text
73311939f40eaaf90102dfa9011b80d9349c2575e1515d325e2cb190f1504b81  docs/prd.md
529d3c15866e3dea5766cfffd4daca2ce01e3e47c8a601fb32821160ec7ed9aa  docs/adr/0001-backend-layout-toolchain-and-ci.md
2ba244e8b01ace44e021020cd570f43de4f5b20290b7f54ad75bb269f3f67691  docs/adr/0002-persistence-level-store-and-sqlite-driver.md
58d5a36d7c0b228e4f64581e656cf14ffe3f8dbd5bb0e86b88a64cee56ea38ba  docs/adr/0003-http-server-api-conventions-and-operations.md
f2b05a6d06281b2ab1ddee14bab924480865e2ccb0dd69c3340b7f6e4a52c32d  docs/adr/0004-web-app-shell-toolchain-and-browser-conventions.md
0003b63938a246b64409aad2b79c959947b2f561647fadfc8c88bc519d3ba2f8  docs/tasks/01-rules-core.md
47cfdacb8d001def409b71db3fa169070a143852c696c42a6f6b2a44e09770b4  docs/tasks/02-persistence-and-level-store.md
feeb691478fbbff0acd01ccacaeff54ed6e3ddebfd02047ae1cf55435b0ce7f1  docs/tasks/03-http-api.md
5a9639d5d7725ae090c26a09cc2a0a69236509339372e0a61fd8d3e1cd923b8d  docs/tasks/04-web-app-shell.md
9553e161670ed14e395c856adc922f20900db37c7d6592e5986ad5eb2bf89e37  docs/plans/01-rules-core.md
833721f6e49c1114458fba315feebc4df36840143f11d2f8e7bedec63df09a2c  docs/plans/02-persistence-and-level-store.md
7b89618659e434454902efb58effa77c07e7df77c22d36e70298858af418af66  docs/plans/03-http-api.md
f621fad781c893f26c8318d087caffa6c49114c8d6dee7ee5e4b2bf06b397212  docs/implementation-plan/00-implementation-overview.md
6a7e0b919036df8f4d59d63ef16757770ad413d933376cdb32e1abb1c75cb3f8  docs/implementation-plan/01-rules-core.md
b6275f3f7e5b66319f8d198aee88ef84caa11ab407c43161d0eb68c9ec89278e  docs/implementation-plan/02-persistence-and-level-store.md
61406913a0b13aa21d54a071fd12eb74303e02214e83a4b1028253fde0f6bcd6  docs/implementation-plan/03-http-api.md
bec15416dece9d04442c01f5388aa754b04e3a7092fb7c703f4df03b03badeb4  docs/implementation-plan/04-web-app-shell.md
04603a1c3e1cd1092950b22a4226d455fe0b24379c4b13a171489db5cf4c11c6  docs/implementation-plan/05-play-experience.md
173fcaa886d070b21df3c1140ab2fff8778235fcaeebefbf2c6288fc49c93e28  docs/implementation-plan/06-level-content.md
186a6bb17cf48f1d2bbcb90de7e1213ac69a5371391b1f4a9beb2eba80342fa4  docs/implementation-plan/07-packaging-and-launch-readiness.md
892577cfbbb7b35adf6ce2bc3439000b3436b5bd3855f619d850e04cd749c08f  README.md
825438e1b831983d8ce72f34260e9e6de9101b4b048cf16c2537fb132a1edef4  .github/workflows/ci.yml
f30dcda4362cadcadfa8594088a194f09ff2383aa0197d763ebd8b92f2432ae3  .gitignore
af28b57833adde030f3dcb61bbe9e5bc347a59a85eb77b2cb415e07ad442bb05  .gitattributes
8cb2503c443f3598c1c0d03683e8e0b53a94fd350b45251344a92cbaf73c01de  go.mod
24bf32b0b94b1fd084238b2df1c77a788bc0f503e647e2f6b534ac549d26af8a  go.sum
f07aaa2aac46742cd29a7874a89b9705990096bf47ed602bba9177dc67b644ce  internal/api/server.go
76570ef529ccc9cb527317962f0e5ff5ab69023b05b26b83f7afc858befc012b  internal/api/players.go
84085d48ffed2bb6878908ac7925c6785db136fca441502d0e55448c0d080df7  internal/api/levels.go
e0505a79857d54d4576c81e1bd0e00cbffcd49cb8e7a97b000ca3678bc12e03f  internal/api/errors.go
504b3d89bd8dfd3179b1a627731d96e2f1427a4c2bde775f37797fbffde42f43  internal/api/respond.go
96da30f680c70a2cd40a6336f0846fbaaea72d4592f4a3cf46592e52a1cbda18  internal/api/unlock.go
93eff0301426ad7963bd7308c46a4930ad28a7540555e0001229347f649944c8  internal/api/auth.go
008b80b62ed918b4d672ca407781f656f54671a75c30d9a31fbf6f3915975543  internal/api/limits.go
07ab3bbd551c28327554d3eb284228625d7f054dd0e432d34bd93d773aed98b6  internal/api/decode.go
4fd1a57b6bbae907f51267d6ed3313bc05ad2f2f185f0532fc3e828cc55e7da8  internal/api/contract_test.go
fcc337ab57cbaa93d8e44d4f172ab10cc57ea1219e7d4817536a4cb708196418  internal/api/fixture_test.go
405197623d26f74df803ec4460a084c1eca92a5f56128ba8fcfe55655810e9dc  internal/limit/limiters.go
40ffb8d48132649a8a100aa37ef1535334604bda00aa1ca7e702058648864595  internal/limit/direction_test.go
51a7a0842fc21202df6717a82d6aded641dc0a3c83233006a59beec583a81b44  internal/limit/source_test.go
8051777548000aa9e2cc63ca9de18b87c184e82ad9737889ed682df5cb625de8  internal/store/keys.go
cec882b298c8c2d36e93c4510fa5b00174d48a2dd171eddd3acdc8bc64bfd3f0  cmd/stepwiseserver/config.go
87bad7f85283b35f5457c71b76e60062a67dcf83bcd3d1b5c97f10822309d61f  cmd/stepwiseserver/run.go
d0b80cd6bd2b7d63befc503fadca0a573f2628f333be965ad14dd95b7257b401  cmd/stepwiseserver/serve.go
bb6de68b0fc537651ee72ffc091fdfa055717c8a0a07bf4393140b2314869b76  cmd/stepwiseserver/process_unix_test.go
8966fe390e9829bdd137127a364c99d75a4e00218a765f5bc9dd8647f1254818  cmd/levelimport/import.go
```

The tree hash of §1 pins every other tracked file. This plan is not in the block: once it is committed, the execution instruction names its hash and Chunk 0 checks it. Three of these files change **by plan**: `.gitignore` (Chunk 1), `.github/workflows/ci.yml` (Chunk 22) and, optionally, `README.md` (Chunk 37). From then on their expected content is the hash above plus the reviewed diff of that chunk.

**Precedence:** the PRD governs behaviour; ADRs 0001 to 0004 constrain implementation; task 04 is the delivery boundary; tasks 01 to 03 and the code are accepted behaviour to preserve; roadmap plans are proposals. Words such as "draft", "uncommitted" and `REPORTED` inside ADR 0004 and task 04 describe the time of writing. That is not drift.

**Privacy rule (mandatory for every tracked file and all executor output that lands in the repository):** no absolute local path, user or host name, e-mail address, machine detail or handoff location. Outside documents are named by role.

## 3. Scope and Guardrails

**Included** (task §4, cited, not copied): `web/` as ADR 0004 §3.5 describes it; the new `web` job in `.github/workflows/ci.yml`; the ignore entries of ADR 0004 §3.5 in `.gitignore`; an optional short addition to the "Development" section of `README.md`; test helpers that build and start `cmd/levelimport` and `cmd/stepwiseserver` and write only to temporary directories.

**Excluded** (task §5): board, editor, trace playback, hints, `GET /levels/{id}` and `POST /runs` in the client (Phase 05); level titles, hint texts, the 30 levels, `levels/` (Phase 06); production serving, Docker, TLS, proxy, headers, final privacy and device review, play tests (Phase 07); read-aloud, sound, offline play; "remove from this device" for an existing profile, replacing the oldest profile, automatic creation, automatic deletion after a recovery; push, merge, deploy.

**Protected:** every Go file, `go.mod`, `go.sum`, the `go` job, the triggers and the permissions of `ci.yml`, `.gitattributes`, `LICENSE`, the PRD, all ADRs, tasks and plans, and every README line outside the optional addition. **No chunk needs a change to a Go file.** If one seems to, stop (Level 2).

**Invariants** (task §6): INV-1 to INV-10, mapped in §5.2. In short: the server alone decides; the ID lives only in storage, memory and the `Authorization` header; no ID is lost and no code used without the child's own action; no personal data; one origin; one translation file; accepted code unchanged; CI least privilege; closed package set; Level 2 matters are reported.

**Authority** (task §10):
- **LEVEL_0, autonomous:** installing the approved set with scripts off (once the network grant of §8.2 exists), compiling, debugging, tests, fixtures, temporary servers and databases, in-scope repairs.
- **LEVEL_1, choose and record the reason:** names, layout and look of screens, the form of the cue, wording in both languages, state handling, styling, timeouts above the bound of WR-C5, lock waits, the time of the check after storing, test structure, the lint exceptions list, whether the last pathway is stored, the placeholder screen, the README note.
- **LEVEL_2, stop and ask the owner:** a package, version, licence or browser download outside ADR 0004 §3.2; another action, secret, write permission or artifact; any change to Go code, the API, its limits, the schema or the key lists; a PRD change; a change to D-01 to D-24, the accepted risks or DR-1 to DR-3; a text field for a child; a call to another origin; a weaker invariant; a visible rule that the approved documents do not settle; a needed edit of an approved document.

## 4. Current State and Baseline Strategy

Everything below `web/` in this plan is **`PROPOSED`**; names are Level 1. Chunk 0 and each chunk confirm the observed seams before relying on them.

**Observed seams** (at the base commit, by reading):
- `cmd/levelimport <levels-dir> <database-file>`: no flags, no environment variables; exit 0, 1 (check or import failure) or 2 (usage, or a tree with no level file). It creates and migrates the database.
- `cmd/stepwiseserver` with `-db`, `-levels`, `-addr` or `STEPWISE_DB`, `STEPWISE_LEVELS`, `STEPWISE_ADDR`; default `:8080`; it refuses to start when database and tree differ, stops on `SIGTERM` within a 15 s drain, and does **not** report a port it chose itself.
- `internal/levelset/testdata/trees/valid`: one level for each pathway, `<pathway>/order.txt` and `<pathway>/<id>.v<version>.json`. An empty `order.txt` is a valid empty manifest (`internal/levelset/manifest.go`), so a pathway without levels can be imported as long as the other one has a level (`INFERRED` from the manifest reader and `fixtureWriteTree`).
- Patterns to copy, not to call, because they are unexported Go test code: `processFreeAddr`, `processWaitHealthy`, `processServing` (`cmd/stepwiseserver/process_unix_test.go`); `fixtureDocument`, `fixtureWriteTree` (`internal/api/fixture_test.go`); `contractCheckNoPlayerRows` and the answer shapes (`internal/api/contract_test.go`).
- `internal/store/keys.go` (32 nickname, 16 avatar keys), `internal/api/errors.go` (16 codes), `internal/limit/limiters.go`: plain lists that a frontend test can read as text.
- Limits: 60 creations, then 1 a minute; 30 recoveries, then 3 a minute, for each address. A run submission: 20 at once, then 1 a second for each player.
- Answers: creation has no language; recovery has only `player_id`; `best_blocks` can be `null`; `levels` is `[]` for an empty pathway; every handler answer has `no-store` and `nosniff`; both 429 codes carry `Retry-After` in whole seconds.
- Go tests that walk directories: `internal/limit/direction_test.go` walks the module root and skips a directory with its own `go.mod`; `internal/limit/source_test.go` walks only `internal/api` and `cmd/stepwiseserver`; `internal/store/source_test.go` walks only its own package; the others walk test data. **None reaches `web/` once `web/go.mod` exists.**
- `.github/workflows/ci.yml`: one job `go`, `ubuntu-24.04`, `contents: read`, two actions pinned to full SHAs.

| Check | State at planning | Result |
| --- | --- | --- |
| Repository identity, hashes, absence of `web/` and of this file | ACTUALLY_RUN | As §1 and §2 |
| Tool versions | ACTUALLY_RUN | go1.27.5; gcc 15.2.0; Node 26.15.1; npm 11.21.3; Google Chrome 159.0.8154.112; Firefox 162.0.1; no Playwright browser cache; no `gh` |
| Node: loopback listener and `fetch`; `node:sqlite`; a `.test.ts` file with a type import, run by `node --test` | ACTUALLY_RUN in a scratch directory | All work. **`node --test` with a pattern that matches no file exits 0**, so an exit code alone proves nothing (§8.3) |
| Go baseline | NOT_RUN | "2089 pass, 0 fail, 2 skipped; race clean" is `REPORTED` from Phase 03. Chunk 0 measures it and records the counting command |
| npm, Vite, Biome, TypeScript, Playwright, any browser | NOT_RUN | That the package set works together is `UNVERIFIED` until Chunks 2 to 4 |

**Known pre-existing failures:** none recorded.

## 5. Requirement-to-Chunk Coverage

All IDs are those of task 04. "Built" is the chunk that implements the item, "Proof" the chunk whose checks prove it. Chunk 38 runs every mandatory proof again. The counts were recomputed from the committed contract at planning.

### 5.1 Rules (task §3): 86 rules

| ID | Required behaviour (short; the task governs) | Built | Proof | Evidence |
| --- | --- | --- | --- | --- |
| WR-D1 | Only the packages of ADR 0004 §3.2, at exactly those versions | 2 | 2 | 2: a unit test compares every name, version, licence and install-script flag of the lockfile with the table (9 direct, 24 required, 84 platform); a made-up extra package, a changed version and a range each make it fail |
| WR-D2 | `npm ci --ignore-scripts` works; nothing relies on a `pre` or `post` script | 2, 3 | 2, 22 | 2: clean install exits 0 and a test finds no script that npm would run before or after another; 22: all job commands after a clean install |
| WR-D3 | Go gives the same result with `web/node_modules` present | 1 | 1, 2 | 1: a planted broken `.go` file below `web/node_modules` changes no Go check; 2: the full Go checks with the real `node_modules` equal the baseline |
| WR-D4 | A separate `web` job; the `go` job, triggers and permissions unchanged | 22 | 22 | 22: `git diff` of `ci.yml` has added lines only, all inside the new job; the `go` job is byte-identical; SHAs and permissions read |
| WR-D5 | Same origin, no inline script or style, no `data:` asset, hashed names, no source map, usable under the policy | 3, 4 | 3, 4 | 3: a test reads `web/dist`; a copy with an inline script makes the same test fail; 4: the page runs under the policy header, an inline script added on purpose is blocked |
| WR-S1 | Opening or reloading with nothing stored shows the start screen and creates nothing | 15, 23 | 23 | 23: the request log after load and two reloads holds no `POST`; the database has no player row |
| WR-S2 | One tap on Play creates the profile, with no further question, and leads to the pathway choice | 15, 23 | 23 | 23: one tap, one row, the pathway choice is shown |
| WR-S3 | While a creation runs, further taps do nothing; no creation from rendering, reload or a timer | 15, 23 | 15, 23 | 15: five calls of the action give one client call; 23: five quick taps with a delayed answer give one request and one row |
| WR-S4 | The body carries the language shown at that moment | 15, 23 | 15, 23 | 15: the language given to the client is the one shown at the tap, also after a switch; 23: `{"language":"id"}` first, `{"language":"en"}` after a switch, read from the request log |
| WR-S5 | The creation code is dropped at once | 13, 15 | 13, 23 | 13: the result type has no code member and a test looks for it; 23: the code of the real answer is in no storage value and not in the page |
| WR-S6 | A failed creation says so, offers Play again, and never repeats by itself | 15, 23 | 15, 23 | 15: timeout, network failure, 5xx, HTML; 23: a lost answer gives one request until the child taps again, then a second one and one stored profile |
| WR-S7 | `429 profile_create_ip`: try later; the button returns after `Retry-After`; stored profiles stay usable | 12, 15, 23 | 15, 23, 24 | 15: controlled clock; 23: the real limit after 60 creations; 24: at the limit a stored profile still opens |
| WR-S8 | "New player" with 1 to 3 stored profiles | 24 | 24 | 24: with 1, 2 and 3 stored it is offered and creates one more profile |
| WR-P1 | One card for each stored profile, in stored order, avatar and nickname from `GET /players/me`, one call each | 16, 24 | 16, 24 | 16: one read for each handle, answers in any order; 24: 1 to 4 cards equal the server's profiles in stored order; the log has one read for each card |
| WR-P2 | A second cue by `mark`, unique on this browser, not avatar, reading or colour alone; shown on the other screens too | 7, 18, 24 | 7, 24, 35 | 7: marks stay unique and stable in the format tests; 24: two profiles with equal avatar and nickname differ by the cue, also after another one is removed; 35: the cue is next to the avatar on every screen of a profile, compared in grey |
| WR-P3 | One tap opens the profile, switches the language and leads to the pathway choice | 16, 24 | 24 | 24: each card opens its own profile; the page language is that of the profile |
| WR-P4 | No answer, 5xx or another non-401 answer: the card stays with a neutral picture and its cue and offers another try | 16, 24 | 16, 24 | 16: the entry is kept after each kind of failure; 24: offline and 500; the stored ID is unchanged; the second try fills the card |
| WR-P5 | 401: the card stays, is marked, and is removed only after a confirmation; on a later screen of the open profile the app returns to the picker; for a profile that is not open it only marks its card | 16, 17, 24 | 16, 24, 27, 33 | 16: a 401 marks only its own card; 24: one 401 among good ones, removal only after the confirmation; 27: a 401 on the map; 33: a late 401 for another profile |
| WR-P6 | An unknown nickname or avatar key shows a neutral word or picture | 5, 18, 24 | 5, 24 | 5: the lookup with an unknown key; 24: replaced answer with unknown keys, the card still opens |
| WR-P7 | Any stored profile can be opened by anyone; no lock is suggested | 24 | 24 | 24: a card opens without any question; the texts are read for a hint of a lock |
| WR-F1 | With 4 or more stored, "new player" and code entry are refused before any call, from the start screen and from settings; storage is read at the tap | 15, 25, 30 | 15, 25, 30 | 15: an empty call record with 4 and 5 stored, and when the list fills while waiting for the lock; 25: the request log is empty for "new player"; 30: the same for code entry from both places; a fourth profile added by another tab just before the tap counts |
| WR-F2 | A picture explains that the browser is full and leads back to the picker; nothing is deleted or replaced by the app | 25 | 25 | 25: the explanation, its way back, the stored list unchanged byte for byte |
| WR-F3 | A code of a stored profile is refused too on a full browser and stays valid | 15, 30 | 30, 31 | 30: no request, and the same code works in another browser context; 31: after one delete it works here |
| WR-F4 | A returned ID is stored even if the list then holds more than 4 | 10, 15 | 10, 32 | 10: adding a fifth ID keeps five; 32: two tabs without locks end with five cards, and adding is refused |
| WR-F5 | A marked card counts as stored until it is removed | 10, 25 | 25 | 25: with one marked card of four, "new player" sends nothing; after its removal it works |
| WR-R1 | Code entry from the start screen, on a first visit too, and from settings | 23, 28, 30 | 30 | 30: both ways in, the first with an empty storage |
| WR-R2 | Fixed keypad: 32 characters, delete, send, six places; O on the 0 key, I and L on the 1 key, also in the names; no text field | 30 | 30 | 30: the 32 keys equal the alphabet; the two keys show and name their look-alikes and enter 0 and 1; no input element |
| WR-R3 | Send works only with six characters and only by a tap | 30 | 30 | 30: no request with 0 to 5 characters nor at the sixth |
| WR-R4 | Space first, then storage, both before the call | 15 | 15, 30 | 15: order and early end; 30: four profiles, and blocked storage: no request, and the code still works elsewhere |
| WR-R5 | One tap is one request | 15, 30 | 15, 30 | 15: a second call of the action during the first gives one client call; 30: a quick double tap sends once |
| WR-R6 | The ID is stored first, then the profile is read and opened; a failed read shows the card as WR-P4 | 15 | 15, 30 | 15: the order of the calls; 30: the read fails after a success and the card is there |
| WR-R7 | An ID already stored opens that profile with no second entry | 10, 15 | 15, 30 | 15: the ID is found again and no entry is added; 30: the code of a stored profile, one card, the code is used up |
| WR-R8 | `recovery_failed` gives no reason and keeps the characters; both 429 codes say try later, keep the characters and wait; "not checked" is not called wrong | 12, 15, 30 | 15, 30 | 15: three different results for wrong, limited and blocked; 30: wrong and used codes for real; `rate_limited` for real; `recovery_blocked` replaced; characters stay; the text differs from "did not work" |
| WR-R9 | A lost answer: not known whether the code was used; the same code may be sent again | 15, 30 | 15, 30 | 15: timeout, network failure, 5xx and HTML give "not known", one call; 30: no answer, a 500 and HTML each give the message; the second send is one more request, started by the child |
| WR-L1 | One file holds all texts, nickname words and picture names, both languages, none empty | 5 | 5, 6 | 5: every key has two non-empty texts; 6: a missing language fails the type check |
| WR-L2 | No text outside the file; the lint step fails for text in JSX and attributes | 3, 6 | 6, 38 | 6: a hard-coded text in an element and one in an attribute each fail; 38: page title, `.ts` texts and the exceptions list read by a reviewer |
| WR-L3 | The start screen uses the last language, Indonesian when there is none; the system language is not consulted | 7, 23 | 7, 23 | 7: missing and unknown stored values; 23: first visit in Indonesian in a browser set to English; reload keeps English after a switch |
| WR-L4 | Opening a profile switches to its language, which becomes the device default; unknown counts as `id` | 16, 24 | 16, 24 | 16: unknown value; 24: two profiles with different languages, the stored device language after each |
| WR-L5 | On the start screen the switch changes the device default only; in settings it changes the text, sends `PATCH` and sets the default | 16, 23, 28 | 23, 28 | 23: no request after a switch; 28: one `PATCH`, seen by the next `GET` |
| WR-L6 | A failed save keeps the language, says so and offers another try; two quick switches end with the last one, sent one after the other | 16, 28 | 16, 28 | 16: en, id, en during one slow save sends the first and then only the last; 28: the first save delayed, and failing: the second is sent after the first has ended, and the next `GET` gives the last choice |
| WR-L7 | The `lang` attribute equals the language shown | 19 | 19, 23, 28 | 19, 23, 28: read after the first load, each switch and each opening |
| WR-L8 | Each language is marked by its own name; the current one is marked without relying on colour | 23 | 23, 35 | 23: names and state; 35: grey picture |
| WR-W1 | Explorer and Builder, each with a picture; ages as numerals at most | 26 | 26 | 26: both choices with picture and name |
| WR-W2 | Back to the choice in one tap from the map; progress separate; nothing changes on the server | 26, 27 | 27 | 27: progress in one pathway does not show in the other; no writing request on a switch |
| WR-W3 | The last pathway may be stored and marked; it never skips the screen | 10, 26 | 26 | 26: marked after a reload, and the screen is still shown |
| WR-W4 | Two taps from the start screen to the map | 23, 26, 27 | 27 | 27: Play and a pathway, counted |
| WR-W5 | Pathway choice, map and settings lead to the start screen in one tap; every other screen has a way back; going back starts no changing call | 14, 19 | 14, 19, 33 | 14: a table test over every screen; 19: the way back of the frame, tapped once; 33: every screen named in the rule, with the request log |
| WR-W6 | The browser's Back button leaves the app; coming back shows no code and sends no changing call | 14, 19 | 33 | 33: address and history length constant; Back from each screen and during a running recovery, with and without the browser's page cache |
| WR-M1 | The map shows the server's list, order, position, state and star; an unknown state counts as locked | 27 | 27 | 27: the map equals the list in every case; a replaced answer with an unknown state |
| WR-M2 | Three states by picture or shape as well as colour, with text alternatives | 18, 27 | 27, 35 | 27: names of the three states; 35: grey picture |
| WR-M3 | A star only when `star` is true; no empty star | 27 | 27 | 27: solved with a star, solved without one, unsolved |
| WR-M4 | 0, 1 and 15 levels, several `current`, none, and an open level locked again | 27 | 27 | 27: one case each, produced by real imports where the server can |
| WR-M5 | The list is read each time the map is shown; no old list shown as current | 27 | 27 | 27: progress made between two visits is there on return; a delayed second read shows waiting, not the old list |
| WR-M6 | A solved or current level calls one function with `id`, `version`, `position` and pathway, which opens a placeholder with a way back; a locked one gives a visible answer | 27 | 27 | 27: the values passed, the placeholder, the locked answer; no request to `/levels/{id}` or `/runs` |
| WR-M7 | A solved level stays solved with its star after a new version; no version is mentioned | 27 | 27 | 27: a real import of version 2 of a solved level |
| WR-T1 | Settings hold language, show code, enter code, delete; "show code" is easy to find | 28 | 28 | 28: the four actions; "show code" is visible without scrolling at the tablet size |
| WR-T2 | The warning comes before any call; the call only after a second tap; picture for Explorer, words too for Builder | 29 | 29 | 29: the log is empty after the first tap; both pathways |
| WR-T3 | Six large characters without look-alikes until the screen is left; not stored or copied | 29 | 29 | 29: the code is gone after leaving and is in no storage value; no copy control |
| WR-T4 | A lost answer: no code can be shown, an earlier one may no longer work, a new one can be made; never repeated by itself | 17, 29 | 17, 29 | 17: one call after each kind of lost answer, and the notice of DA-10; 29: no answer and a 500 for the call; one request |
| WR-T5 | Delete asks first with picture, avatar, nickname and cue; the confirming button is elsewhere; leaving deletes nothing | 31 | 31 | 31: no request before the confirmation; the two button areas do not overlap; leaving keeps the row |
| WR-T6 | 204 or 401 removes the ID from the list and every copy; anything else keeps it; a failed write leaves a marked card and offers another try | 10, 17, 31 | 17, 31, 32 | 17: storage content after 204, 401, 500, no answer and a failed write; 31: 204, 401, 500, no answer; 32: a list or a copy that cannot be written |
| WR-T7 | The last delete leads to the first-visit start screen; the device language stays | 17, 31 | 31 | 31: after the last delete |
| WR-K1 | Only IDs, marks, last pathway and device language are stored, in the format of the ADR, plus copies and the short test value | 7 | 7, 32 | 7: exact text of the value; 32: the whole storage content after every flow |
| WR-K2 | Read again before every decision and write; all list writes under the write lock, an adding also under the add lock; works without locks; check after storing | 9, 10, 11 | 9, 10, 11, 32 | 9: work under a lock runs once or not at all; 10, 11: replaced storage and locks; 32: two tabs, repeated, with and without locks; a held write lock stops every kind of write |
| WR-K3 | Storage does not work: Play, "new player" and code entry make no call, and a picture explains | 11, 15, 25 | 11, 25, 30 | 11: each failing step of the test gives "no call"; 25, 30: blocked storage, empty request log |
| WR-K4 | A write that fails after the call: the ID stays in memory, the profile is usable, "not saved" and another try | 10, 15, 25 | 15, 25, 33 | 15: a store that fails keeps the profile in memory; 25: the write fails once, then the second try stores it; 33: the write lock does not come |
| WR-K5 | Damaged data: usable entries used, raw text copied first, copies never overwritten; newer data: nothing written before the child goes on | 7, 8, 11, 25 | 8, 11, 25, 32 | 8: numbering, no overwriting; 11: a newer list stays unchanged until the child goes on; 25: unreadable data is announced; 32: damaged, partly damaged, damaged twice, newer version; no request before the child goes on |
| WR-K6 | Only a confirmed delete and a confirmed removal take an ID out; both blank it in every copy; other IDs there stay | 8, 10, 17 | 8, 10, 31, 32 | 8: 32 zeros for that ID only; 10: no other function shortens the list; 31: the storage after a delete; 32: both actions with two copies |
| WR-C1 | One typed client with only the calls of task §2 | 13 | 13, 20 | 13: its members equal the list; a source test finds no other `fetch`; 20: every call against the real server |
| WR-C2 | The ID only in the `Authorization` header, same origin; never in a URL, page, message, error or console | 10, 13 | 13, 36 | 13: no bearer on the three open calls; errors and handles print nothing; 36: capture over every screen |
| WR-C3 | Every error code has a message or shares the general one on purpose; no code, status or technical word is shown | 12 | 12 | 12: the codes read from `errors.go` equal the mapped ones plus the general list; an unknown code, HTML and an empty body give the general message |
| WR-C4 | No automatic repetition of `POST`, `PATCH`, `DELETE`; a `GET` only when asked or reopened | 13, 15, 17 | 13, 23, 29 | 13: one `fetch` for each call after every kind of failure; 23, 29: the request log after waiting past the timeout |
| WR-C5 | Every call ends after a fixed time: 25 s for changing calls, 15 s for reads | 13 | 13 | 13: controlled clock; the value for changing calls is above 20 s |
| WR-C6 | A running call shows it; its button does nothing more, except the language switch | 14, 19 | 28, 35 | 35: every action with a delayed answer; 28: the exception |
| WR-C7 | Never sent before `Retry-After` has passed, never by itself; 60 s when missing or unreadable; not stored | 12, 15 | 12, 15, 23, 30 | 12: present, missing, unreadable; 15: a controlled clock, no call when the time passes; 23, 30: nothing is sent when the time passes; nothing stored |
| WR-C8 | A late answer belongs to its profile and screen; waits for locks end | 9, 14, 15, 16, 17 | 9, 15, 16, 17, 33 | 9: a wait ends by time or by leaving, and the work then never runs; 33: all six kinds of call delayed until another profile is open, both lock waits; 15 to 17: the same at logic level |
| WR-A1 | The named screens and every Explorer screen work without reading | 18, 19 | 35, 37 | 35: every control and message on those screens holds a picture; 37: checklist for V-19 (a person) |
| WR-A2 | Builder may use short words and sentences | 28, 29 | 37 | 37: the Builder texts listed for the word check; none is needed to go on |
| WR-A3 | Every target at least 48 by 48, touch, mouse and keyboard; no hover, double tap, long press or drag | 19 | 35 | 35: measured on every screen |
| WR-A4 | Nothing by colour alone | 18, 19, 27 | 35 | 35: grey pictures of states and choices |
| WR-A5 | Accessible name from the file, visible focus, focus in a new screen | 19 | 19, 35 | 19: focus after a change of screen; 35: every control in both languages |
| WR-A6 | 10-inch tablet both ways and a laptop, no sideways scrolling | 19 | 35 | 35: three sizes, every screen |
| WR-A7 | No text field, text area, editable element, file, camera or voice input | 30 | 30, 36 | 30: no input element on the keypad screen, and pasted or typed text enters nothing; 36: a page search on every screen |
| WR-A8 | Nothing social, no tracking, no external link, no other origin | 3, 19 | 36 | 36: every request and link of the session |
| WR-A9 | Never asks for or shows a solution | 13 | 27, 36 | 27: no such request; 36: the word `solution` in no answer, page or bundle |
| WR-A10 | Placeholders are marked; final art and words before acceptance | 5, 18, 34 | 5, 34 | 5: the placeholder list is printed by a test; 34: the list holds only "waiting for the owner's approval" |

**Count:** D 5, S 8, P 7, F 5, R 9, L 8, W 6, M 7, T 7, K 6, C 8, A 10 = **86**, all mapped.

### 5.2 Invariants (task §6): 10

| ID | Short form | Built or preserved | Proof | Evidence |
| --- | --- | --- | --- | --- |
| INV-1 | The server alone decides outcomes, stars, states, unlocks | 27 | 27 | 27: the map equals the server's list; no computation of a state in the source |
| INV-2 | The player ID is the only credential; storage, memory and the header only | 10, 13 | 13, 36 | 13: only two modules can reach an ID, and printed handles, results and errors hold none; 36: capture, with a leaking page as the negative case |
| INV-3 | No screen loses an ID or uses up a code without the child's own action | 10, 15, 17 | 32 | 32: no ID lost over the repeated runs; the window that tests cannot exclude is named in the report |
| INV-4 | No personal data asked for, stored or sent | 7, 30 | 32, 36 | 32: exact storage content; 36: request bodies hold only `language` or `code` |
| INV-5 | Same origin: no CORS, no cookies, no third party | 3, 13 | 36 | 36: one origin in the log; no cookie in the browser context |
| INV-6 | One translation file feeds every text | 5 | 6 | 6: the lint and type negatives |
| INV-7 | Phase 01 to 03 code and contracts do not change | every chunk | 38 | 38: `git diff --stat` and the hashes of §2; the Go baseline |
| INV-8 | CI: `contents: read`, no secrets, approved actions at a full SHA | 22 | 22 | 22: the job read line by line |
| INV-9 | The approved package set is closed | 2 | 2 | 2: the lockfile test, in every later unit run |
| INV-10 | A Level 2 matter is reported, never decided | every chunk | 38 | 38: the report lists every Level 1 choice and no Level 2 decision |

### 5.3 Verification rows (task §9): 20

V-1 to V-17 and V-20 are for the executor; V-18 and V-19 need a person.

| V | Built in | Evidence expected |
| --- | --- | --- |
| V-1 | 2 | Exact match, brought-in packages included; the negative case fails |
| V-2 | 1, 2, 3, 22 | All commands exit 0; the Go job is byte-identical; no Go file changed |
| V-3 | 3, 4 | Nothing inline, no `data:` asset, no source map; no violation over the whole browser suite; the added inline script is blocked |
| V-4 | 5, 6, 12, 18, 34 | Each deliberate failure is caught by a named check; the placeholder list is in the report |
| V-5 | 12, 13, 20 | As the task says; the request count is exact |
| V-6 | 23, 24, 27 | As the task says; one real `profile_create_ip` |
| V-7 | 24, 27, 33 | No ID lost without confirmation |
| V-8 | 25, 30, 31 | The log shows no request for a refused action, and the refused code still works later |
| V-9 | 7, 8, 9, 10, 11, 25, 32 | No ID lost, with and without Web Locks; nothing stored beyond WR-K1; the remaining window is named |
| V-10 | 15, 30 | As the task says; the 32 keys equal the alphabet |
| V-11 | 16, 23, 24, 28 | As the task says |
| V-12 | 17, 29, 31 | As the task says; no row left in the database |
| V-13 | 14, 26, 27, 33 | As the task says, all six kinds of late answer and both lock waits |
| V-14 | 21, 27 | The map equals the list in every case |
| V-15 | 19, 35 | At least 48 by 48; states told apart; no control without a name or visible focus; one request for each action, with the language exception |
| V-16 | 36 | No finding; the negative case is caught |
| V-17 | every chunk | A table: WR ID, V row, test name, result, for all 86 rules |
| V-18 | 37 | **By a person** (the product owner). The executor prepares the checklist and never reports it as passed |
| V-19 | 37 | **By a person** who did not build the app. The executor prepares the checklist and the style that hides text |
| V-20 | every chunk | Baseline result; only files of task §4 changed |

### 5.4 Edge cases (task §7): 30

| Case | Chunks | V row |
| --- | --- | --- |
| The page is opened or reloaded with nothing stored | 23 | V-6 |
| Play is tapped five times quickly | 15, 23 | V-6 |
| Creation answer lost, then Play again | 15, 23 | V-6 |
| "New player" or code entry with 4 profiles stored | 25, 30 | V-8 |
| A code of a stored profile, 4 stored | 30, 31 | V-8 |
| A code of a stored profile, fewer than 4 stored | 15, 30 | V-10 |
| Two tabs with 3 profiles each add one | 32 | V-9 |
| Tab A deletes a profile, tab B still shows it | 24, 32 | V-9 |
| Server unreachable at start | 24 | V-7 |
| One stored ID gives 401, others work | 24 | V-7 |
| All stored IDs give 401 | 24 | V-7 |
| Recovery is blocked by the server-wide cap | 30 | V-10 |
| Storage is blocked | 25, 30 | V-9 |
| Storage fills up between the test and the write | 15, 25 | V-9 |
| Stored data is damaged | 8, 32 | V-9 |
| Stored data is damaged a second time | 8, 32 | V-9 |
| A profile whose ID is also in a backup copy is deleted | 8, 32 | V-9 |
| Another child wants to play | 26, 27, 28, 33 | V-13 |
| The browser's Back button | 33 | V-13 |
| A child opens code entry by mistake | 30 | V-10, V-13 |
| An answer for profile A arrives after child B has opened profile B | 15, 16, 17, 33 | V-13 |
| Another tab removes a card while a delete or a removal is being confirmed | 10, 32 | V-9 |
| Delete gives `204`, but the browser cannot write | 17, 32 | V-9 |
| An older app tab meets a list of a newer version | 11, 32 | V-9 |
| Language switch without a connection | 28 | V-11 |
| Delete, answer lost | 31 | V-12 |
| Last profile deleted | 31 | V-12 |
| A pathway without levels | 27 | V-14 |
| An open level is locked again after an import | 27 | V-14 |
| `500`, or an HTML page in place of JSON | 12, 13, 23 | V-5, V-6 |

### 5.5 PRD traceability (task §8): 41 rows and 6 inputs

| PRD item | Disposition (task) | Built | Proof |
| --- | --- | --- | --- |
| Goal: playing within one minute, no sign-up | CURRENT to the map; 05 | 23, 27 | 27; person 37 |
| Users and pathways | CURRENT for the shell; 05, 06 | 26, 27, 28, 29 | 27, 35; person 37 |
| FR-01 | CURRENT | 15, 23, 24 | 23, 24 |
| FR-02 | CURRENT | 7, 10, 11, 24, 25 | 24, 25, 32 |
| FR-03 | CURRENT | 15, 17, 29, 30 | 29, 30 |
| FR-05 | CURRENT (display); 06 | 27 | 27 |
| FR-10 | CURRENT for the map; 05 | 27 | 27 |
| FR-13 | CURRENT (display) | 27 | 27 |
| FR-14 | CURRENT | 27 | 27 |
| FR-15 | CURRENT; 06 | 5, 7, 16, 23, 28 | 6, 23, 28 |
| SP-01 | CURRENT; 07 | 30 | 30, 36 |
| SP-02 | CURRENT | 7 | 32, 36 |
| SP-03 | CURRENT | 19 | 36 |
| SP-04 | CURRENT (client) | 3, 13 | 36 |
| SP-05 | CURRENT | 19 | 36 |
| SP-06 | CURRENT (screen) | 17, 31 | 31 |
| NFR-03 | CURRENT; 07 | 19 | 35; person 37 |
| NFR-04 | CURRENT | 18, 19, 27 | 35 |
| NFR-05 | CURRENT: behaviour at a limit | 12, 15 | 15, 23, 30 |
| NFR-06 | CURRENT: a build fit for it; 07 | 3, 4 | 3, 4 |
| NFR-07 | CURRENT: frontend job | 22 | 22 |
| D-01 | CURRENT | 2, 3 | 2 |
| D-05 | CURRENT | 17, 29 | 29 |
| D-06 | CURRENT: keypad and wording | 15, 30 | 30 |
| D-09 | CURRENT | 10, 24, 25 | 24, 25, 33 |
| D-10 | ALREADY_ACCEPTED | — (preserve) | 38: Go baseline |
| D-11 | CURRENT | 7, 16, 23, 28 | 23, 24, 28 |
| D-13 | CURRENT | 22 | 22 |
| D-19 | CURRENT | 5, 18, 34 | 5, 24, 34 |
| D-20 | CURRENT (use) | 13, 15, 16 | 24, 30 |
| D-21 | CURRENT: out of URLs and console | 10, 13 | 36 |
| D-22 | CURRENT: wording and waiting | 12, 15, 30 | 30 |
| D-23 | CURRENT | 15, 23, 30 | 23, 30 |
| D-24 | CURRENT | 15, 25, 30 | 25, 30 |
| Accepted risks | ALREADY_ACCEPTED (stated) | 24 (WR-P7) | §11, report |
| Open question: step limit | OUTSIDE (06) | — | — |
| DoD item 4 | CURRENT to the map; 05 | 23, 27 | 27 |
| DoD item 5 | CURRENT for the shell; 05 | 7, 10, 15 | 24, 30, 32 |
| DoD item 6 | CURRENT (screen) | 17, 31 | 31 |
| DoD item 7 | CURRENT for the shell; 05, 06 | 5, 6 | 5, 6 |
| DoD item 8 | CURRENT: evidence; 07 | 30, 36 | 36 |

| Input that earlier documents leave to Phase 04 | Built | Proof |
| --- | --- | --- |
| ADR 0001 §3.1, §6: directory, build tool, styling | 3 | 3 |
| ADR 0001 §3.4: CI job, translation check | 5, 22 | 5, 22 |
| ADR 0001 §5: Go files in the frontend tree | 1 | 1, 2 |
| ADR 0002 §3.8, §6; task 02 §5: words and pictures | 5, 18, 34 | 5, 34 |
| ADR 0003 §6; task 03 §5: client, picker, settings | 13, 24, 28 | 20, 24, 28 |
| ADR 0003 §3.9: codes, not texts | 12 | 12 |

### 5.6 Task Appendix A: 18 findings

| Finding | Short | Built | Proof |
| --- | --- | --- | --- |
| P4-R1-01 | First profile on Play | 15, 23 | 23 |
| P4-R1-02 | Full browser and its side effect | 15, 25, 30 | 25, 30, 31 |
| P4-R1-03 | Package rule, set and SHA | 2, 22 | 2, 22 |
| P4-R1-04 | Checks before a recovery; no repetition; ID stored first | 15 | 15, 30 |
| P4-R1-05 | Versioned format, damaged data, copies | 7, 8, 11 | 7, 8, 32 |
| P4-R1-06 | No ID dropped by an error or a 401 by itself | 16, 17 | 16, 24 |
| P4-R1-07 | Second cue | 7, 18, 24 | 24, 35 |
| P4-R1-08 | The PRD governs languages | 5, 7 | 5, 23 |
| P4-R1-09 | Placeholders, final art and words | 18, 34 | 34 |
| P4-R1-10 | A test reads the Go file | 5 | 5 |
| P4-R1-11 | Screens without reading | 18, 19 | 35; person 37 |
| P4-R1-12 | Fixed keypad | 30 | 30, 36 |
| P4-R1-13 | `web/go.mod`, ignore entries, format command | 1 | 1, 2 |
| P4-R1-14 | Build guarantees; no deep links | 3, 4 | 3, 4, 33 |
| P4-R1-15 | Earned stars, any list, hook for Phase 05 | 27 | 27 |
| P4-R1-16 | Test set-up, one server for each worker | 20, 21 | 20 |
| P4-R2-01 | Coordinated writes; check after storing; no ID thrown away | 9, 10, 11 | 10, 11, 32 |
| P4-R2-02 | Outside the set is Level 2 | 2 | 2, 38 |

### 5.7 Task Appendix B: 12 decision-fidelity rows

| Decision | Rules | Built | Proof |
| --- | --- | --- | --- |
| D-05 | WR-T2 to WR-T4, WR-S5 | 13, 17, 29 | 29 |
| D-06 | WR-R2, WR-R8 | 12, 30 | 30 |
| D-09 | WR-P1, WR-P3, WR-P7 | 16, 24 | 24 |
| D-11 | WR-L3 to WR-L6 | 7, 16, 23, 28 | 23, 24, 28 |
| D-19 | WR-L1, WR-P6, WR-A10 | 5, 18, 34 | 5, 24, 34 |
| D-20 | WR-P1, WR-R6 | 15, 16 | 24, 30 |
| D-21 | WR-C2 | 10, 13 | 13, 36 |
| D-22 | WR-R8, WR-C7 | 12, 15 | 15, 30 |
| D-23 | WR-S1 to WR-S3, WR-R1 | 15, 23, 30 | 23, 30 |
| D-24 | WR-F1 to WR-F3 | 15, 25, 30 | 25, 30, 31 |
| DR-3 | WR-D1, WR-D2, WR-D4 | 2, 22 | 2, 22, 36 |
| SP-01, SP-05 | WR-R2, WR-A7, WR-A8 | 19, 30 | 30, 36 |

### 5.8 Scenarios that are easy to lose

Each one has a named test. The chunk report names it.

| Scenario | Chunk | V row |
| --- | --- | --- |
| No creation request on load or reload; five quick taps give one request | 23 | V-6 |
| Refusal at 4 profiles proven by the request log; the refused code still works | 25, 30, 31 | V-8 |
| Both locks: a held write lock stops every kind of write; a delete finishes while a creation in another tab waits | 9, 32 | V-9 |
| Check after storing: another page writes an old list right after a new ID was stored; a profile deleted by this tab right after it was stored does not come back | 11, 32 | V-9 |
| Changed list order during a pending delete, removal or late answer | 10, 32 | V-9 |
| Backup copies: a second damaged value, a copy that cannot be written, blanking after both kinds of removal | 8, 32 | V-9 |
| A list of a newer version: nothing sent or written before the child goes on | 11, 32 | V-9 |
| A delete or a removal that cannot be saved, for the list and for a copy, and the second try | 17, 32 | V-9 |
| Late answers for all six kinds of call (a `401`, creation, recovery, new code, delete, language save) and both lock waits | 15, 16, 17, 33 | V-13 |
| A way back from every screen, and the browser's Back button, also during a running recovery | 14, 33 | V-13 |
| Deliberate failure: an extra package | 2 | V-1 |
| Deliberate failure: an inline script | 3, 4 | V-3 |
| Deliberate failures: a missing language, a missing nickname, a hard-coded text in an element and in an attribute | 6 | V-4 |
| Deliberate failure: a page that leaks an ID | 36 | V-16 |
| The language switch as the exception to "a second tap sends nothing" | 28, 35 | V-11, V-15 |
| Unreadable stored data is not shown as a first visit without saying so | 25, 32 | V-9 |

**Unmapped items:** none.

## 6. Decisions and Assumptions

### 6.1 Settled by the owner

P4-Q1 to P4-Q7 are **answered with the proposed defaults** (task §12, ADR 0004 §7): the package set with Vite 7; no browser downloads; the owner decides on every later version; a stored ID with 401 stays until a confirmed removal; the Safari and tablet check gates "Phase 04 done" and not `READY_FOR_REVIEW`; the implementer draws the pictures and drafts the words, and the owner approves them; without working storage no profile is created and no code is used. **The product owner does V-18 and the check of the Indonesian words.** V-19 needs a person who did not build the app.

### 6.2 Proposed Level 1 defaults

The executor confirms or changes each one and records the choice with its reason (task §11 item 4).

| Item | Proposed choice | Reason |
| --- | --- | --- |
| DA-1 Layout | `web/src/{storage,api,app,screens,art}`, `web/src/{keys,translations,text}.ts`; `web/tests/*.spec.ts` for browser tests, `web/tests/support/` for helpers, `web/tests/checks/*.test.ts` for tests that read files; unit tests beside their source as `*.test.ts` | Follows ADR 0004 §3.5; the two test runners cannot pick up each other's files |
| DA-2 npm scripts | `dev`, `lint`, `format`, `typecheck`, `test`, `build`, `test:browser` | No name is `pre` or `post` plus another script name, so scripts-off cannot skip anything (WR-D2) |
| DA-3 `engines` | `node` at `>=26.15.1 <27`. The "no range" test covers package dependencies only | ADR 0004 §3.4: patch and minor are Level 1, another major is refused |
| DA-4 Logic outside React | Storage, client, navigation and all actions are plain `.ts` that take clock, storage, locks and `fetch` as arguments; screens only show state and call actions | `node --test` cannot run `.tsx`; late answers and locks can be tested without a browser |
| DA-5 Handles | `storage/profiles.ts` gives each entry a frozen object without data; a private map leads from it to the ID. Only `api/client.ts` may import the two functions that read an ID or take in a new one; a source test checks that | ADR 0004 §3.8: one module for the list, one for the header; an ID cannot be printed by accident |
| DA-6 Ownership of answers | Each change of screen gives a new visit number. An action remembers handle and visit; it always settles storage, and touches the screen only when both still match | One mechanism for WR-C8, built before the screens |
| DA-7 Screens | One list of screen names with, for each, its way back and whether it belongs to a profile. A screen that is not built yet shows a neutral picture and its way back, and claims nothing | WR-W5 can be tested as a table; every intermediate state is safe |
| DA-8 Timeouts and waits | 25 s for changing calls, 15 s for reads, add lock 30 s, write lock 5 s, check after storing 5 s | The values that the approved documents name |
| DA-9 Order inside a removal | Under one write lock: first a backup copy if one is due, then blank the ID in every copy, the new one included, then write the list. If a step fails, the entry stays and its card is marked | A copy made after the blanking would keep the removed ID. A second try still finds the entry and can finish (WR-T6) |
| DA-10 Notice of a lost code | See below | Closes a gap in WR-C8 |
| DA-11 Cue | A shape with 1 to 4 dots, and more dots for a fifth entry, drawn by one component from `mark` | WR-P2 names it as an example; it works in grey |
| DA-12 Page cache of the browser | On `pagehide` the app drops a shown code and treats running calls as lost (WR-W6). It does not cut off a creation or a recovery itself: if the browser still delivers the answer, the ID is stored. On a return from the page cache it reads its data again | A page restored by Back would otherwise show the code again, and a call cut off by the app could cost an ID (INV-3) |
| DA-13 Errors inside React | `createRoot` gets handlers for caught, uncaught and recoverable errors that write nothing, and a general error screen | React writes such errors to the console, also in production (`INFERRED`); ADR 0004 §3.8 forbids that |
| DA-14 Page icon | `index.html` names a bundled SVG as its icon | Without it a browser asks for `/favicon.ico`, which is outside the fixed paths of ADR 0004 §3.9 |
| DA-15 Browser features | No API or CSS that is newer than the build target or that needs a secure context, without a check: for example no `crypto.randomUUID`, and a test for `navigator.locks` | Vite does not add missing browser functions; a school may use plain HTTP (ADR 0004 §3.7) |
| DA-16 Servers in tests | The Go commands are built once into a temporary directory. Each worker has its own ports and preview server; **each test gets a fresh Stepwise server process and database** on the worker's port | The suite makes far more than 60 creations. A new process has full limits, and row counts are exact |
| DA-17 Reading rows | `node:sqlite` opens the test database read-only | Built into Node, so no package. If it cannot, the accepted Go test covers the rows, as V-12 allows |
| DA-18 Browser runs | `channel: 'chrome'`, no retries, `forbidOnly`, no trace or video by default; every test fails on a policy violation, an uncaught error or a request to another origin | A retry hides a race; V-3 and V-16 then cover the whole suite |
| DA-19 Without locks | The tests hide `navigator.locks` before the page loads | Gives the plain-HTTP case on localhost |
| DA-20 Placeholders | One list, read by a test and not part of the bundle, names every picture and word that is still a placeholder or waits for approval | WR-A10, V-4 |
| DA-21 Review start command | A command in `web/tests/support/` starts a temporary database, the server and the built app, optionally on a network address and optionally with a style that hides text | V-18 needs a tablet that can reach the app, V-19 needs hidden words. Test tooling only; it is not in the build |

**DA-10, the gap.** WR-C8 says what settings show when a show-code answer is dropped after the child left. It does not say what they show when that answer was **lost** (timeout, network failure, 5xx or an unexpected answer) after the child left. Proposed, consistent with WR-T4 and WR-C8: when the settings of that profile are next shown while the page stays open, they say what WR-T4 says: no code can be shown, an earlier code may no longer work, and a new one can be made. The notice is held in memory for that profile's handle, is never shown for another profile, is not stored, and ends when the child starts a new "show code" or the profile leaves the list. The app repeats nothing by itself. A `401` marks the card instead (WR-P5).

### 6.3 Notes for the executor (wording, no change)

- ADR 0004 §3.7 "so that two tabs cannot both fill the last place" and task §7 "one succeeds, the other is refused" are slightly absolute; the remaining window of WR-K2 applies. Do not report the window as closed.
- WR-F4 calls the race during a call "the one case" above 4 profiles; adding a lost ID again (WR-K2) can cause it too. Both are kept, never dropped.

### 6.4 Assumptions to confirm

- The package set installs with exactly the named versions and works together (Chunks 2 to 4).
- Biome 2.6.12 has `noJsxLiterals` with `noStrings` and an exceptions option; its rule group is confirmed in Chunk 3.
- Playwright starts Chrome with its page cache for Back switched off (`INFERRED`); Chunk 33 checks this and runs its Back tests both ways.
- Google Chrome on the CI image works with `channel: 'chrome'`; this is unproven until the owner pushes.

**This plan introduces no new product rule** and changes no decision.

## 7. Effort and Dependency Summary

Basis: one experienced engineer, 1 engineer-day = 6 focused hours, bottom-up from the chunks, tests and post-work included. Waits for the owner, for a grant and for a person are not included. The roadmap's 3.5 to 6 days predate the contract and are not reused.

| Chunk | Goal | Depends on | Estimate (hours) | State |
| --- | --- | --- | --- | --- |
| 0 | Discovery and baseline | — | 1–2 | Not started |
| 1 | Go isolation and ignore entries | 0 | 1–1.5 | Not started |
| 2 | Approved packages and exact lockfile | 1 | 2–4 | Not started |
| 3 | Toolchain and smallest build | 2 | 3–5 | Not started |
| 4 | Preview server with the policy and first browser test | 3 | 3–5 | Not started |
| 5 | Keys, translation file and text lookup | 3 | 3–5 | Not started |
| 6 | Text guards with deliberate failures | 5 | 2–3 | Not started |
| 7 | Stored formats: profile list and device language | 3 | 2.5–4 | Not started |
| 8 | Backup copies | 7 | 2–3.5 | Not started |
| 9 | Write lock and add lock | 3 | 2–3.5 | Not started |
| 10 | Profile list and handles | 7, 8, 9 | 3–5 | Not started |
| 11 | List safeguards: availability, check after storing, newer data | 10 | 3–5 | Not started |
| 12 | Answers, error texts and `Retry-After` | 5 | 2.5–4 | Not started |
| 13 | Typed client | 10, 12 | 3–5 | Not started |
| 14 | Screens, visits and ways back (logic) | 3 | 2.5–4 | Not started |
| 15 | Adding a profile: creation and recovery (logic) | 11, 13, 14 | 4–6 | Not started |
| 16 | Open profile: reading, 401 and language saving (logic) | 11, 13, 14 | 4–6 | Not started |
| 17 | Show code, delete and card removal (logic) | 15, 16 | 3–5 | Not started |
| 18 | Icons, cues and picture index | 5 | 3–5 | Not started |
| 19 | Screen frame | 4, 14, 18 | 4–6 | Not started |
| 20 | A Stepwise server for each test worker | 4, 13 | 4–6 | Not started |
| 21 | Level-tree, solving and row helpers | 20 | 3–4.5 | Not started |
| 22 | Frontend CI job | 20, 21 | 1.5–3 | Not started |
| 23 | Start screen, creation and language switch | 15, 16, 19, 20 | 3–5 | Not started |
| 24 | Profile picker | 17, 21, 23 | 4–6 | Not started |
| 25 | Refusal and storage explanation screens | 24 | 2.5–4 | Not started |
| 26 | Pathway choice | 24 | 2–3 | Not started |
| 27 | Level map | 21, 26 | 4–6 | Not started |
| 28 | Settings and saved language | 16, 27 | 3.5–5.5 | Not started |
| 29 | Show code | 17, 28 | 2.5–4 | Not started |
| 30 | Code entry | 15, 25, 28 | 4–6.5 | Not started |
| 31 | Delete a profile | 17, 25, 28, 30 | 3–5 | Not started |
| 32 | Storage in two tabs | 31 | 4–7 | Not started |
| 33 | Late answers, lock waits and the Back button | 29, 30, 31 | 5–8 | Not started |
| 34 | Final drawings and words | 31 | 6–10 | Not started |
| 35 | Sizes, names, focus and waiting on every screen | 33, 34 | 4–7 | Not started |
| 36 | Child-safety and secrecy capture | 33, 34 | 3–5 | Not started |
| 37 | Checklists, review start command and README note | 34 | 2–4 | Not started |
| 38 | Final verification and cleanup | 0–37 | 3–5 | Not started |

**Total: 117.5–192 focused hours, about 19.6–32.0 engineer-days**, each of the 39 chunks counted once. The estimate is engineering effort, not calendar time and not agent runtime.

**Why this order.**
1. Go isolation comes before the first npm install; otherwise Go tools can walk into npm packages.
2. The package set is the largest unknown, so it is installed, built and driven in a browser in Chunks 2 to 4, before any feature.
3. The translation file, the key checks and the lint rule come before the first real screen.
4. Logic (5 to 17) comes before screens. The ownership of answers, the ways back, focus and the waiting sign exist before the individual screens, because adding them later means rewriting the screens.
5. The server harness comes before the first flow, and the CI job as soon as its commands exist, so that an owner push can test it early.
6. Flows follow the child's path: start, picker, refusals, pathway, map, settings, code, entry, delete. Code entry comes after the refusal screens and settings, because it needs both. Delete comes last, because it completes the case of the refused code that works again.
7. The cross-screen checks (32, 33, 35, 36) need all screens; the final drawings come before the size and grey-picture checks.

Chunks whose dependencies are met may be reordered by the coordinator, recorded in the handoff: for example 7 to 9 against 5 and 6, 18 against 12 to 17, or 22 after the first flows.

## 8. Execution Contract

### 8.1 Resolved execution policy

| Field | Resolved value | Source |
| --- | --- | --- |
| Executor | `chunked-implementation`, delivery-contract mode | S13 |
| Execution mode | `UNSELECTED`; the owner names `single-chunk` or `continuous-loop` in the execution instruction | Planning gate not answered |
| Failed-validation budget | **2** failed validation attempts for each current-chunk issue, then stop `BLOCKED`. A new session does not reset it | Executor default |
| Verification commands | §8.3 | ADR 0001 §3.2, ADR 0004 §3.5, §3.6 |
| Python environment | Not needed | Executor default |
| Handoff, single-chunk | Ask before creating one; always stop after the chunk | Executor default |
| Handoff, continuous-loop | Required after every non-final chunk; one fresh session for each chunk | Executor invariant |
| **Handoffs and evidence** | **A location outside this repository that the owner names.** Not `docs/handoffs/`: only the files of task §4 may change | Task §11 item 6 |
| Network | None, except the npm grant C-NPM of §8.2 | Global instructions |
| Go commands | With `GOTOOLCHAIN=local` and `GOPROXY=off`, so nothing is downloaded silently | Precedent of plan 03 |
| Git | No push, merge, tag or history change. Commits only when the owner asks | Global instructions |
| Evidence | Hashes, `git status`, inventories, test names and counts come from plain, unfiltered commands | Owner practice |
| Diff base | The HEAD recorded in Chunk 0 | This plan is outside task §4 |

**Core safety, not configurable:** source fidelity, compile-safe states, required tests and evidence, diff review, the stop rules, no change to authoritative documents, no future-phase scaffolding. **Phase and chunk labels never appear in code, file names or configuration.**

### 8.2 Capability Readiness

This table records; it grants nothing.

| ID | Capability | Chunks | Status | Evidence | Smallest grant or step |
| --- | --- | --- | --- | --- | --- |
| C-SRC | Governing sources | all | ESTABLISHED | §2 | — |
| C-GO | Go 1.27.5, gcc 15.2.0, modules in the local cache | 0 to 38 | ESTABLISHED (tools); the baseline run is Chunk 0 | `OBSERVED` versions | — |
| C-NODE | Node 26.15.1, npm 11.21.3 | 2 to 38 | ESTABLISHED | `OBSERVED` | — |
| **C-NPM** | npm registry | **2** (first need), then every clean install | **CONDITIONAL** | Not used at planning. The registry setting is `registry.npmjs.org` | "Download only the packages and versions of ADR 0004 §3.2 from `registry.npmjs.org`, install scripts off, writing only below `web/` and the npm cache." After Chunk 2 the cache may make `--offline` possible (`UNVERIFIED`) |
| C-CHROME | Google Chrome driven through `channel: 'chrome'` | **4** (first need), 19 to 38 | CONDITIONAL until the first browser test | 159.0.8154.112 is installed; never driven here | None expected. If it fails: report it. A browser download is **Level 2** |
| C-DL | Browser downloads | none | NOT NEEDED, and not allowed | P4-Q2 | — |
| C-NET | Loopback ports, helper processes, temporary databases | 4, 20 to 38 | ESTABLISHED for Go (accepted tests) and for a Node listener with `fetch` | `OBSERVED` in scratch | — |
| C-LAN | A second device reaching the app on the local network | 37 (built), V-18 | UNKNOWN | — | Owner step, with the review start command |
| C-FS | Writes to the files of task §4, temporary directories, the npm cache | 1 to 38 | CONDITIONAL | — | The execution instruction |
| C-PERSON | Safari, a 10-inch tablet, V-18; a person for V-19; approval of drawings and words | after 38 | Owner step | The product owner does V-18 and the words; V-19 needs somebody who did not build the app | — |
| C-GH | A GitHub Actions run | after 22 | Owner step | Only the owner pushes; `gh` is not installed | — |
| C-SESS | Fresh sessions for each chunk, and a separate reviewer | all | UNKNOWN | Depends on the mode | `continuous-loop` needs real fresh sessions; without them prepare manual prompts and do not claim isolation |

Only C-NPM needs a grant before work can pass Chunk 1. It should be part of the execution instruction, so that no worker stops for it.

### 8.3 Rules for every chunk

- Execute only after an explicit instruction that names this plan and the mode.
- **Before the chunk:** read this plan, task 04, ADR 0004 and the latest handoff; check HEAD, the working tree and the hashes of §2 and of this plan. Material drift means stop (K-1).
- **Single-chunk mode:** stop after the chunk. **Continuous-loop mode:** the main agent sends exactly one chunk to one fresh session, checks its exit condition and handoff, and then sends the next. Never present one long session as several.

**Go checks (GO),** from the repository root:

1. `go build ./...`, `go vet ./...` and `go mod verify` succeed.
2. The format check prints nothing: `gofmt -l .` until `web/node_modules` exists, then `gofmt -l $(git ls-files -co --exclude-standard -- '*.go')`.
3. `go test -count=1 ./...` succeeds. The pass, fail and skip counts of `go test -count=1 -v ./...` equal Chunk 0.
4. `go run ./cmd/levelcheck internal/rules/testdata/levels/valid` gives the output recorded in Chunk 0.

**Web checks (WEB),** from `web/`, each as soon as it exists (install and unit tests from Chunk 2; lint, type check and build from Chunk 3; browser tests from Chunk 4):

1. `npm ci --ignore-scripts`; 2. `npm run lint`; 3. `npm run typecheck`; 4. `npm test`; 5. `npm run build`; 6. `npm run test:browser`.

**Green rule.** A chunk ends only when GO and all existing WEB checks pass. Tests that ran are shown **by name and count**; `node --test` exits 0 when its pattern matches nothing. The unit and browser counts never fall, no test is skipped silently, and none is retried. All commands in this plan are `PLANNED_NOT_RUN`.

**Post-work (PW):** plain `git status --short --untracked-files=all`; the whole diff and every new file read; every changed file is in the chunk's list and inside task §4; nothing generated, no database and no report left in the tree; no phase or chunk label and no local path in a tracked file; new visible words and pictures added to the placeholder list (from Chunk 5); the rule table (WR, V row, test name, result) extended; the Level 1 choices recorded with reasons; risks stated as functional, integration, validation gap and rollback.

**Repair and escalation (RE):** the smallest in-scope repair, within the budget of 2. Never weaken, skip or retry a test, never build a later chunk to turn this one green. Stop at any Level 2 matter of §3, a conflict between approved documents, a needed file outside task §4, a missing capability, or a used-up budget.

**Rollback (RB):** each chunk's changes can be undone by reverting only its own files. Never `reset --hard` or `clean` work that the chunk did not create.

**Statuses:** `CONTINUABLE`, `BLOCKED` or `INCOMPLETE` for Chunks 0 to 37; `READY_FOR_REVIEW`, `BLOCKED` or `INCOMPLETE` for Chunk 38.

## 9. Implementation Ladder: Phase 04 Web App Shell

GO, WEB, PW, RE and RB are defined in §8.3 and apply to **every** chunk; a chunk names only what it adds. "Files" are `PROPOSED` and relative to the repository root. The handoff rule of §8.1 applies after every chunk. INV-7, INV-10, V-17 and V-20 are preserved or extended in every chunk and are not repeated.

### Chunk 0: Discovery and Baseline

- **Goal:** confirm sources, repository state, this ladder, tools and the Go baseline. No code.
- **Requirements:** Mapping only; the baseline for WR-D3, INV-7, V-2 and V-20.
- **Dependencies and entry conditions:** an execution instruction that names the mode, the handoff location, the expected hash of this plan and, if work is to go past Chunk 1, the grant C-NPM.
- **Inspect:** S1 to S5, this plan, and the seams of §4.
- **Files:** none.
- **Tasks:**
  - [ ] Record HEAD, tree, branch, status, stash and the number of tracked files as the diff base. Check the hashes of §2 and of this plan.
  - [ ] Record the versions of Go, gcc, Node, npm and Chrome, and `npm config get registry`.
  - [ ] Run GO. Count the `--- PASS`, `--- FAIL` and `--- SKIP` lines and record the counting command. Compare with the reported 2089, 0 and 2, and name the skipped tests. Run `go test -race ./...` once.
  - [ ] Confirm the seams of §4 by reading, and that `web/` does not exist.
  - [ ] Confirm that the installed executor still matches §8. Confirm or adjust DA-1 to DA-21 in the handoff.
- **Excluded:** any file in the repository, npm, a browser.
- **Safe state:** unchanged repository.
- **Validation and evidence:** the outputs above. A different Go count is reported before Chunk 1 and becomes the baseline only when it is explained.
- **Post-work:** PW; `git status` prints nothing.
- **Repair and escalation:** RE. A failing baseline is recorded as pre-existing and reported.
- **Risk and rollback:** none; nothing changes.
- **Exit condition:** state, baseline and ladder confirmed, or one concrete blocker.

### Chunk 1: Go isolation and ignore entries

- **Goal:** Go tools and git ignore everything npm will bring, before npm brings it.
- **Requirements:** Builds WR-D3; proves WR-D3; rows V-2.
- **Dependencies and entry conditions:** Chunk 0. No network.
- **Inspect:** ADR 0004 §3.5; `directionImportRows` in `internal/limit/direction_test.go`; `.gitignore`.
- **Files:** new `web/go.mod`; `.gitignore`.
- **Tasks:**
  - [ ] Write the two-line `web/go.mod` with the module path of ADR 0004 §3.5 and the `go` line of the root module.
  - [ ] Append exactly the five ignore entries of ADR 0004 §3.5. Keep every existing line.
  - [ ] Proof with a planted file: a `.go` file that does not compile and is not formatted, below `web/node_modules/`. Run GO with the new format command, then remove the file and the directory.
- **Excluded:** `package.json` and any npm command.
- **Safe state:** no Go package was added or lost; `go list ./...` prints the same list as in Chunk 0.
- **Validation and evidence:** GO with the planted file equals Chunk 0; `gofmt -l .` does name the planted file, which shows why the new command is needed; `git status` does not show it.
- **Post-work:** PW; the planted file is gone.
- **Repair and escalation:** RE. If a Go test reaches into `web/`, stop: a change to a Go file is Level 2.
- **Risk and rollback:** without this chunk the later Go results would depend on npm packages. RB.
- **Exit condition:** all Go checks at the baseline with the planted file present.

### Chunk 2: Approved packages and exact lockfile

- **Goal:** the first install, holding exactly the approved set, guarded by a test.
- **Requirements:** Builds WR-D1, WR-D2, INV-9; proves WR-D1, WR-D2, WR-D3, INV-9; rows V-1, V-2.
- **Dependencies and entry conditions:** Chunk 1; **C-NPM granted.**
- **Inspect:** ADR 0004 §3.1, §3.2, §3.4.
- **Files:** new `web/package.json`, `web/package-lock.json` (made by npm), `web/.npmrc`, `web/.node-version`; new `web/tests/checks/packages.test.ts` with its table `web/tests/checks/approved-packages.ts`. More than two files, because an install is not reproducible without all of them.
- **Tasks:**
  - [ ] Write `.npmrc` (the five settings) and `.node-version` **before** any npm command. Write `package.json` with the nine exact versions, `"type": "module"`, `"private": true`, `engines`, and the `test` script only.
  - [ ] Write the table by hand from ADR 0004 §3.2, **not** from the lockfile: 9 direct, 15 brought in, the four families of platform packages and `fsevents`.
  - [ ] With no `node_modules` present, run once `npm install --ignore-scripts --before=2026-12-24`.
  - [ ] Test: every lockfile entry has its name, exact version, allowed licence, integrity hash and a registry address; each platform package has the version that its parent requires; the counts are 9, 24 and 84; install scripts exist only where the ADR names them; no range in the dependency lists; no script name that npm would run around another one.
  - [ ] Negative cases on changed copies in memory: an extra package, another version, a range, a licence outside the rule.
  - [ ] Delete `node_modules`, run `npm ci --ignore-scripts`, then GO with the real `node_modules`.
- **Excluded:** configuration of the tools, source code, any substitute version.
- **Safe state:** installed tools that nothing uses yet.
- **Validation and evidence:** `npm test` lists the comparison and its negative cases; GO equals the baseline. Record the network use: command, source, number of packages.
- **Post-work:** PW; `git status` shows no `node_modules`.
- **Repair and escalation:** **any difference in a name, version or licence stops the work (Level 2).** Do not change the table to match npm. A missing grant is an operational stop and uses no budget.
- **Risk and rollback:** npm is known to leave out platform entries when `node_modules` already exists, so the first install starts without it. RB, and delete `web/node_modules`.
- **Exit condition:** exact match, failing negative cases, and a clean install with scripts off.

### Chunk 3: Toolchain and smallest build

- **Goal:** lint, type check, unit tests and build run over the smallest page. First proof that the set works together.
- **Requirements:** Builds WR-D2, WR-D5, WR-L2, WR-A8, INV-5; proves WR-D5; rows V-2, V-3.
- **Dependencies and entry conditions:** Chunk 2.
- **Inspect:** ADR 0004 §3.3, §3.8 to §3.10.
- **Files:** new `web/tsconfig.json`, `web/biome.json`, `web/vite.config.ts`, `web/index.html`, `web/src/main.tsx`, `web/tests/checks/build.test.ts`; `web/package.json` (scripts). One compile unit: none of these can be checked without the others.
- **Tasks:**
  - [ ] TypeScript: `strict`, `erasableSyntaxOnly`, `verbatimModuleSyntax`, no emit, imports with `.ts` endings, over source, tests and configuration.
  - [ ] Biome: `noJsxLiterals` with `noStrings` and an exceptions list with technical values and the product name; a console rule; CI mode without warnings let through.
  - [ ] Vite: `base` at the root, `assetsInlineLimit` 0, no source map, JSX by the built-in compiler, the development proxy for `/api/v1` and `/healthz`, no environment variables.
  - [ ] `index.html`: no text except "Stepwise", no inline script or style, `lang="id"`, a bundled icon (DA-14). `main.tsx` mounts an empty root with the error handlers of DA-13.
  - [ ] The build test reads `web/dist`: no inline script, style or `data:` asset, hashed names, no source map, only `/assets/` addresses. The same test must fail on a copy with an inline script.
- **Excluded:** screens, texts, storage.
- **Safe state:** an empty page that calls nothing.
- **Validation and evidence:** WEB 1 to 5. The build test runs after a build and fails, not skips, when `dist` is missing.
- **Post-work:** PW.
- **Repair and escalation:** RE. If the approved versions do not work together, stop with the exact error: any substitute is Level 2.
- **Risk and rollback:** a tool that needs its install script would fail here. RB.
- **Exit condition:** all five commands succeed, and the negative case fails.

### Chunk 4: Preview server with the policy and first browser test

- **Goal:** the production build runs in the installed Chrome under the policy of ADR 0004 §3.9.
- **Requirements:** Builds WR-D5; proves WR-D5; rows V-3.
- **Dependencies and entry conditions:** Chunk 3. **First use of C-CHROME.**
- **Inspect:** ADR 0004 §3.6, §3.9, §3.10.
- **Files:** new `web/playwright.config.ts`, `web/tests/support/preview.ts`, `web/tests/support/test.ts` (the shared test base), `web/tests/policy.spec.ts`; `web/package.json` (script).
- **Tasks:**
  - [ ] Configuration: `channel: 'chrome'`, no retries, `forbidOnly`, no trace or video, only `*.spec.ts`.
  - [ ] A preview server for each worker, on a free port of its own with a strict port, the policy header and the proxy; an unknown path is not answered with the page.
  - [ ] The shared base records every request, console line and page error, and fails a test on a policy violation, an uncaught error or another origin.
  - [ ] Tests: the page loads without a violation; an inline script added to a served copy is blocked and reported; the recorder itself fails a test page that calls another origin.
- **Excluded:** the Stepwise server (Chunk 20).
- **Safe state:** test tooling only.
- **Validation and evidence:** WEB 1 to 6, with the Chrome version in the report. No browser was downloaded: the Playwright cache still does not exist.
- **Post-work:** PW; no `test-results/` or report is tracked.
- **Repair and escalation:** RE. If Chrome cannot be driven, report the smallest environment change. A browser download is Level 2.
- **Risk and rollback:** Chrome here is newer than on the CI image. RB.
- **Exit condition:** the page runs under the policy, and both negative cases are caught.

### Chunk 5: Keys, translation file and text lookup

- **Goal:** the one file for all texts, and tests that tie it to the Go key lists.
- **Requirements:** Builds WR-P6, WR-L1, WR-A10, INV-6; proves WR-P6, WR-L1, WR-A10; rows V-4.
- **Dependencies and entry conditions:** Chunk 3.
- **Inspect:** `internal/store/keys.go`; ADR 0004 §3.3; WR-L1, WR-P6, WR-A10.
- **Files:** new `web/src/keys.ts`, `web/src/translations.ts`, `web/src/text.ts`, `web/tests/checks/keys.test.ts`, `web/tests/checks/placeholders.ts` (the list of DA-20).
- **Tasks:**
  - [ ] `keys.ts`: nickname, avatar, language and pathway lists as constants with their types.
  - [ ] `translations.ts`: one typed object; each key holds its `id` and `en` text. Start with the 32 nickname words, 16 avatar names, the pathway names and a neutral word for each kind. Drafts go on the placeholder list.
  - [ ] `text.ts`: look-up by key and language; an unknown nickname or avatar key gives the neutral form.
  - [ ] Tests: both languages non-empty for every key; both key lists equal `keys.go` read as text, in both directions; the reader fails when it finds no list, so that a changed Go file cannot make the test empty.
- **Excluded:** screen texts, which arrive with their screens; pictures (Chunk 18).
- **Safe state:** pure data and one function.
- **Validation and evidence:** `npm test` with the counts 32 and 16 in the output.
- **Post-work:** PW.
- **Repair and escalation:** RE. A wish to rename a key is Level 2.
- **Risk and rollback:** Indonesian words need the owner's check. RB.
- **Exit condition:** both lists equal, no empty text, the placeholder list printed.

### Chunk 6: Text guards with deliberate failures

- **Goal:** prove that a forgotten or hard-coded text cannot pass.
- **Requirements:** Builds WR-L2; proves WR-L1, WR-L2, INV-6; rows V-4.
- **Dependencies and entry conditions:** Chunk 5.
- **Inspect:** WR-L2; `web/biome.json`; ADR 0004 §3.3.
- **Files:** new `web/tests/checks/text-guards.test.ts`; `web/biome.json` only if the exceptions list needs it.
- **Tasks:**
  - [ ] In a temporary directory, run the real type check on copies with a missing language, a repeated key and a missing nickname. Each must fail and name the key.
  - [ ] Run the real lint step on a component with a hard-coded text in an element, one with a hard-coded attribute, and a correct one. The first two fail by the named rule, the third passes.
  - [ ] Test that the exceptions list holds only technical values and the product name.
  - [ ] Write down what no tool sees, texts built in `.ts` files and the page title, as a review item for Chunk 38.
- **Excluded:** new texts.
- **Safe state:** tests only.
- **Validation and evidence:** five named negative cases, each failing for its own reason and not for a broken set-up; the positive case proves the set-up.
- **Post-work:** PW; the temporary directories are gone.
- **Repair and escalation:** RE. A rule that cannot catch attributes with the approved Biome version is reported, not worked around with another package.
- **Risk and rollback:** a negative case that fails for the wrong reason proves nothing. RB.
- **Exit condition:** every negative case caught by the named check.

### Chunk 7: Stored formats: profile list and device language

- **Goal:** read and write the two stored values exactly as ADR 0004 §3.7 defines them, as pure functions.
- **Requirements:** Builds WR-P2, WR-L3, WR-K1, WR-K5, INV-4; proves WR-P2, WR-L3, WR-K1; rows V-9.
- **Dependencies and entry conditions:** Chunk 3.
- **Inspect:** ADR 0004 §3.7 (table, format rules, newer version); WR-K1, WR-K5, WR-P2.
- **Files:** new `web/src/storage/format.ts`, `web/src/storage/language.ts` and their tests.
- **Tasks:**
  - [ ] Reading gives usable entries and one of: nothing stored, fine, damaged, newer version. "Damaged" is never reported as "nothing stored".
  - [ ] Entries: the ID is 32 lowercase hexadecimal characters; a repeated ID counts once; a missing or repeated `mark` gets the lowest free number; an unknown pathway is dropped.
  - [ ] Writing gives version 1 with only `id`, `mark` and the optional `pathway`.
  - [ ] Language: `id` or `en`; missing, unknown or unreadable gives `id`. The system language is never read.
  - [ ] Table tests: no value, empty text, no JSON, wrong types, `version` 2, one bad entry among good ones, upper-case ID, repeated IDs, five entries, marks after a removal.
- **Excluded:** access to storage, copies, locks.
- **Safe state:** pure functions without callers.
- **Validation and evidence:** the table above by name; the written text compared character by character.
- **Post-work:** PW.
- **Repair and escalation:** RE. A need for another stored member is Level 2 (WR-K1).
- **Risk and rollback:** a reader that is too strict would hide an ID. RB.
- **Exit condition:** every table row passes.

### Chunk 8: Backup copies

- **Goal:** no write destroys an ID that this version cannot read.
- **Requirements:** Builds WR-K5, WR-K6; proves WR-K5, WR-K6; rows V-9.
- **Dependencies and entry conditions:** Chunk 7.
- **Inspect:** ADR 0004 §3.7 (backup copies); WR-K5, WR-K6.
- **Files:** new `web/src/storage/backup.ts` and its test.
- **Tasks:**
  - [ ] Decide whether a copy is due: unreadable, newer, or an entry unused because of its ID.
  - [ ] Copy the raw text unchanged to the lowest free number; never overwrite; do not copy a text that a copy already holds.
  - [ ] Report a copy that cannot be written, so that the caller does not write the list.
  - [ ] Blank an ID: replace every occurrence in every copy by 32 zeros and leave the rest.
  - [ ] Tests with a replaced storage: first and second damaged value, the same value again, a full storage, two IDs in one copy of which one is blanked, a gap in the numbers.
- **Excluded:** restoring from a copy; a screen for copies.
- **Safe state:** functions without callers.
- **Validation and evidence:** the first copy is compared byte for byte after the second one was made.
- **Post-work:** PW.
- **Repair and escalation:** RE.
- **Risk and rollback:** a part of a damaged ID can stay in a copy, which is an accepted risk. RB.
- **Exit condition:** all cases pass, the failing write included.

### Chunk 9: Write lock and add lock

- **Goal:** one place that runs work under the two locks, with an end to every wait, and without locks where they do not exist.
- **Requirements:** Builds WR-K2, WR-C8; proves WR-K2, WR-C8; rows V-9.
- **Dependencies and entry conditions:** Chunk 3.
- **Inspect:** ADR 0004 §3.7 (several tabs, limits of the locks); WR-K2, WR-C8.
- **Files:** new `web/src/storage/locks.ts` and its test.
- **Tasks:**
  - [ ] Two functions: under the write lock (wait 5 s) and under the add lock (wait 30 s, and an early end when the child leaves). The result says whether the work ran.
  - [ ] The time limit covers only the wait. Work that has begun is not cut off.
  - [ ] The order is always add, then write. The write lock is never held during a call to the server; its work is synchronous by type.
  - [ ] Without Web Locks the work runs at once.
  - [ ] Tests with a replaced lock manager and clock: free, held and released, held past the limit, left early, missing, an error inside the work releases the lock.
- **Excluded:** knowledge of the list.
- **Safe state:** functions without callers.
- **Validation and evidence:** in "held past the limit" the work never runs, also after the lock becomes free.
- **Post-work:** PW.
- **Repair and escalation:** RE.
- **Risk and rollback:** locks order the writes of this app only; do not claim more. RB.
- **Exit condition:** six lock situations proven.

### Chunk 10: Profile list and handles

- **Goal:** the one module that reads and writes the list, addressed by handles.
- **Requirements:** Builds WR-F4, WR-F5, WR-R7, WR-W3, WR-T6, WR-K2, WR-K4, WR-K6, WR-C2, INV-2, INV-3; proves WR-F4, WR-K2, WR-K6; rows V-9.
- **Dependencies and entry conditions:** Chunks 7, 8 and 9.
- **Inspect:** ADR 0004 §3.7, §3.8; WR-F4, WR-K2, WR-K4, WR-K6, WR-R7, WR-T6.
- **Files:** new `web/src/storage/profiles.ts` and its test.
- **Tasks:**
  - [ ] Reading gives handles (DA-5) with `mark` and pathway. The same ID keeps its handle while the page is open.
  - [ ] Adding: read again, keep an ID that is already there, otherwise add at the end, also as a fifth. A failed write keeps the entry in memory as "not saved" with another try.
  - [ ] Removing by handle, in the order of DA-9; a failed write leaves the entry and says so. Test: with damaged data the removal makes a copy, and the removed ID is in neither the list nor that copy.
  - [ ] Saving the last pathway and a repaired mark: read, change and write under the write lock.
  - [ ] Every access to `localStorage` itself may throw and is caught.
  - [ ] Tests with replaced storage: a list changed by somebody else between two reads; a handle whose entry has moved, and one whose entry is gone; a write that fails for the list and for a copy, then works; a handle printed, joined to a text and turned into JSON shows no ID.
- **Excluded:** the availability test, the check after storing, events (Chunk 11).
- **Safe state:** no screen uses it.
- **Validation and evidence:** in the moved-entry test the other entries are unchanged character by character.
- **Post-work:** PW.
- **Repair and escalation:** RE.
- **Risk and rollback:** the highest-value data of the app. RB.
- **Exit condition:** no test loses an ID except by a confirmed removal.

### Chunk 11: List safeguards: availability, check after storing, newer data

- **Goal:** the guards around the list that decide whether a call may start at all.
- **Requirements:** Builds WR-K2, WR-K3, WR-K5; proves WR-K2, WR-K3, WR-K5; rows V-9.
- **Dependencies and entry conditions:** Chunk 10.
- **Inspect:** ADR 0004 §3.7 (availability check, check after storing, newer version, persistence); WR-K3, WR-K5.
- **Files:** new `web/src/storage/guards.ts` and its test; `web/src/storage/profiles.ts`.
- **Tasks:**
  - [ ] Availability: make a due copy, then write, read back and remove a test value. Any failure means "no call".
  - [ ] Check after storing: for 5 s, on each `storage` event and once at the end, read the list; add a missing ID again with its mark if that is free, unless this tab removed it by a confirmed action.
  - [ ] Newer data: every writing action answers "ask for a reload" until the child chooses to go on; only then copy and write.
  - [ ] Tell listeners about `storage` events. Ask for persistent storage after the first profile and ignore the answer or its absence.
  - [ ] Tests with controlled clock, storage and events for each rule, among them: an old list written by another page right after storing; the profile deleted by this tab in the same 5 s; a newer list stays unchanged character by character until the child goes on.
- **Excluded:** screens for these cases (Chunk 25).
- **Safe state:** logic without callers.
- **Validation and evidence:** the test value is gone after success and after failure.
- **Post-work:** PW.
- **Repair and escalation:** RE.
- **Risk and rollback:** a wrong check could bring a deleted profile back; the test for it is named. RB.
- **Exit condition:** all guard cases pass.

### Chunk 12: Answers, error texts and `Retry-After`

- **Goal:** turn any answer into one of a few outcomes, and any error code into a text for a child.
- **Requirements:** Builds WR-S7, WR-R8, WR-C3, WR-C7; proves WR-C3, WR-C7; rows V-4, V-5.
- **Dependencies and entry conditions:** Chunk 5.
- **Inspect:** `internal/api/errors.go`, `respond.go`, `limits.go`; task §2 (table of calls); WR-C3, WR-C7.
- **Files:** new `web/src/api/outcome.ts`, `web/src/api/error-texts.ts` and their tests; `web/src/translations.ts`.
- **Tasks:**
  - [ ] Outcomes: success with checked data; not known to the server (401); refused with a code and a waiting time; lost (no answer, timeout, 5xx, unexpected status or body).
  - [ ] Check the shape of each success answer. A wrong shape is "lost", never a half-filled success. An unknown `state` becomes `locked`; an unknown language becomes `id`.
  - [ ] Text for each code: its own, or the general one through a written list. Unknown codes use the general one.
  - [ ] `Retry-After`: whole seconds; missing, negative, a date or other text gives 60.
  - [ ] Test: the codes read from `errors.go` equal the mapped codes plus the general list, in both directions.
- **Excluded:** sending; showing.
- **Safe state:** pure functions.
- **Validation and evidence:** 16 codes counted; HTML, an empty body and wrong JSON each give "lost"; no text holds a code, a number of a status or a technical word.
- **Post-work:** PW.
- **Repair and escalation:** RE. An answer that differs from the approved API is reported, not adapted on the server.
- **Risk and rollback:** a 5xx after a changing call must read as "not known", not as "failed". RB.
- **Exit condition:** every code and every broken answer has its outcome.

### Chunk 13: Typed client

- **Goal:** the only module that calls the server and the only one that puts the ID into a header.
- **Requirements:** Builds WR-S5, WR-C1, WR-C2, WR-C4, WR-C5, WR-A9, INV-2, INV-5; proves WR-S5, WR-C1, WR-C2, WR-C4, WR-C5, INV-2; rows V-5.
- **Dependencies and entry conditions:** Chunks 10 and 12.
- **Inspect:** ADR 0004 §3.8; task §2; WR-C1, WR-C2, WR-C4, WR-C5, WR-S5.
- **Files:** new `web/src/api/client.ts` and its test; new `web/tests/checks/id-handling.test.ts`.
- **Tasks:**
  - [ ] The eight calls of task §2 and nothing else. Calls for a profile take a handle; creation and recovery return a handle that is not stored yet.
  - [ ] Options: `credentials: 'omit'`, `cache: 'no-store'`, `redirect: 'error'`, `Content-Type` only with a body, fixed paths.
  - [ ] Time limits of DA-8 with a replaceable clock, covering the body as well. One `fetch` for each call, whatever happens. The caller can end a call.
  - [ ] The creation result has no member for the code.
  - [ ] Source test: only `client.ts` uses `fetch` and the ID functions of `profiles.ts`; no other file writes `Authorization`; no file writes to the console; `/levels/`, `/runs` and `solution` do not occur in the source.
  - [ ] Tests with a replaced `fetch`: address, method, headers, body and options of each call; no bearer on the three open calls; the time limit; exactly one call after each kind of failure; no ID in any error or result that is printed.
- **Excluded:** decisions about screens, waiting times or storage.
- **Safe state:** no caller.
- **Validation and evidence:** the source test fails on a planted second `fetch`.
- **Post-work:** PW.
- **Repair and escalation:** RE. A need for a ninth call is out of scope.
- **Risk and rollback:** a late body after the headers must also end by the limit. RB.
- **Exit condition:** eight calls, exact requests, one attempt each.

### Chunk 14: Screens, visits and ways back (logic)

- **Goal:** which screen is shown, for whom, and which answers may still touch it.
- **Requirements:** Builds WR-W5, WR-W6, WR-C6, WR-C8; proves WR-W5; rows V-13.
- **Dependencies and entry conditions:** Chunk 3.
- **Inspect:** WR-W5, WR-W6, WR-C6, WR-C8; ADR 0004 §3.3 (no router).
- **Files:** new `web/src/app/navigation.ts`, `web/src/app/ownership.ts` and their tests.
- **Tasks:**
  - [ ] One list of all screens of this phase (DA-7): start and picker, card removal question, full browser, no storage, newer data, damaged-data notice, not saved, pathway choice, map, placeholder level, settings, show-code warning, code shown, delete question, code entry, general error. For each: its way back and whether it belongs to a profile.
  - [ ] Changing the screen gives a new visit number, ends the waits that the screen owned, and keeps no history entry.
  - [ ] Ownership (DA-6): "still the same screen", "same profile, another screen", "another profile or none".
  - [ ] Running actions: an action that runs cannot be started again; the state for the waiting sign.
  - [ ] Tests: a table over all screens reaches the start screen from each one; no way back has an action attached that calls the server; every ownership case.
- **Excluded:** React; actions.
- **Safe state:** pure logic.
- **Validation and evidence:** a screen without a way back fails the table test; a new screen name without an entry is a type error.
- **Post-work:** PW.
- **Repair and escalation:** RE.
- **Risk and rollback:** everything after this relies on the visit number. RB.
- **Exit condition:** every screen listed with its way back, every ownership case tested.

### Chunk 15: Adding a profile: creation and recovery (logic)

- **Goal:** the two actions that can add an ID, complete with refusals, waits and late answers.
- **Requirements:** Builds WR-S1, WR-S2, WR-S3, WR-S4, WR-S5, WR-S6, WR-S7, WR-F1, WR-F3, WR-F4, WR-R4, WR-R5, WR-R6, WR-R7, WR-R8, WR-R9, WR-K3, WR-K4, WR-C4, WR-C7, WR-C8, INV-3; proves WR-S3, WR-S4, WR-S6, WR-S7, WR-F1, WR-R4, WR-R5, WR-R6, WR-R7, WR-R8, WR-R9, WR-K4, WR-C7, WR-C8; rows V-10.
- **Dependencies and entry conditions:** Chunks 11, 13 and 14.
- **Inspect:** WR-S, WR-F1, WR-F4, WR-R4 to WR-R9, WR-K3 to WR-K5, WR-C7, WR-C8; ADR 0004 §3.7 (add lock).
- **Files:** new `web/src/app/adding.ts`, `web/src/app/retry-wait.ts` and their tests.
- **Tasks:**
  - [ ] Order inside the add lock: read the list, space, availability with a due copy, call, store under the write lock, check after storing, then the screen.
  - [ ] Creation sends the shown language; its result opens the pathway choice only if the child is still there.
  - [ ] Recovery: store first, then read the profile and open it; an ID that is already stored opens its entry; a failed read shows the card.
  - [ ] Late answers: the ID is always stored and nothing on the screen moves. The child leaves before the lock comes: no call. The lock does not come: no call, and the wait ends.
  - [ ] Waiting times for each limit, in memory only; they allow a tap again and send nothing by themselves; they survive a change of screen.
  - [ ] Tests with replaced client, list, locks and clock: five calls at once; each kind of failure; full; no storage; newer data; the list filled while waiting for the lock; a failed store; both 429 codes; leaving at every step.
- **Excluded:** screens.
- **Safe state:** no screen starts it.
- **Validation and evidence:** the recorded order of steps for a success, and an empty call record for every refusal.
- **Post-work:** PW.
- **Repair and escalation:** RE. A new visible rule is Level 2.
- **Risk and rollback:** a code used up without a stored ID is the worst fault here; the order test guards it. RB.
- **Exit condition:** no path loses a returned ID, and no refused path makes a call.

### Chunk 16: Open profile: reading, 401 and language saving (logic)

- **Goal:** reading cards, opening a profile, handling an unknown profile, and saving the language in order.
- **Requirements:** Builds WR-P1, WR-P3, WR-P4, WR-P5, WR-L4, WR-L5, WR-L6, WR-C8; proves WR-P1, WR-P4, WR-P5, WR-L4, WR-L6, WR-C8; rows V-11.
- **Dependencies and entry conditions:** Chunks 11, 13 and 14.
- **Inspect:** WR-P1, WR-P3 to WR-P5, WR-L4 to WR-L6, WR-C8.
- **Files:** new `web/src/app/cards.ts`, `web/src/app/language-saving.ts` and their tests.
- **Tasks:**
  - [ ] Cards: one read for each handle; the states reading, known, not readable now, unknown to the server, and "deleted but not removed here". An error keeps the entry.
  - [ ] Opening sets the shown language and the device default from the profile. It uses a fresh read when the card has no data.
  - [ ] `401` at any time marks the card of its own profile, and leads to the picker only if that profile is open.
  - [ ] Language: one save at a time for each profile. A later choice is kept and sent when the save has ended, only the last one, also after a failure and also after the child has left. A failure says "not saved" and offers another try.
  - [ ] Tests: four reads that end in another order; a late 401 for A while B is open; choices en, id, en during one slow save; a failing first save; leaving during the save; a language answer that arrives late does not change B's language.
- **Excluded:** screens.
- **Safe state:** no screen starts it.
- **Validation and evidence:** the sent languages in order: the first, then only the last.
- **Post-work:** PW.
- **Repair and escalation:** RE.
- **Risk and rollback:** an endless queue; the test shows at most one waiting choice. RB.
- **Exit condition:** ownership and order proven for reads and saves.

### Chunk 17: Show code, delete and card removal (logic)

- **Goal:** the actions that make a new code or take an ID out of the browser.
- **Requirements:** Builds WR-P5, WR-T4, WR-T6, WR-T7, WR-K6, WR-C4, WR-C8, INV-3; proves WR-T4, WR-T6, WR-C8; rows V-12.
- **Dependencies and entry conditions:** Chunks 15 and 16.
- **Inspect:** WR-T2 to WR-T7, WR-P5, WR-K6, WR-C8; DA-9, DA-10.
- **Files:** new `web/src/app/recovery-code.ts`, `web/src/app/removing.ts` and their tests.
- **Tasks:**
  - [ ] Show code: one call after the confirmed warning. The code lives in memory with its screen and is dropped on leaving and on `pagehide` (DA-12).
  - [ ] Notices for the settings of that profile only: "made but not shown", and the lost-answer notice of DA-10.
  - [ ] Delete: `204` and `401` remove the ID from the list and every copy; everything else keeps it with the right message; a failed write leaves a marked card with another try. The start screen opens only if that profile is still open.
  - [ ] Removal of a marked card after a confirmation, without a call.
  - [ ] Newer data stops both before the call.
  - [ ] Tests: each outcome; leaving during the call for each; an entry that has moved or gone meanwhile; the last profile; the lost-code notice is not shown for another profile and ends with a new attempt.
- **Excluded:** screens.
- **Safe state:** no screen starts it.
- **Validation and evidence:** the call record for an unconfirmed delete is empty; the storage content after each outcome.
- **Post-work:** PW; DA-10 recorded as a Level 1 choice.
- **Repair and escalation:** RE.
- **Risk and rollback:** removing the wrong entry; the moved-entry test guards it. RB.
- **Exit condition:** an ID leaves the browser only on the two confirmed paths.

### Chunk 18: Icons, cues and picture index

- **Goal:** all pictures the screens need, as bundled SVG files, with placeholders where the final drawing comes later.
- **Requirements:** Builds WR-P2, WR-P6, WR-M2, WR-A1, WR-A4, WR-A10; rows V-4.
- **Dependencies and entry conditions:** Chunk 5.
- **Inspect:** ADR 0004 §3.3 (art); WR-P2, WR-M2, WR-A1, WR-A4, WR-A10.
- **Files:** new `web/src/art/` (SVG files and one index), new `web/tests/checks/art.test.ts`; `web/src/translations.ts` (picture names); the placeholder list. Many small files of one kind.
- **Tasks:**
  - [ ] Icons for every action and message of the screen list: play, new player, home, back, settings, languages, show code, enter code, delete, confirm, try again, waiting, later, full, no storage, not saved, reload, not found, general error.
  - [ ] The three level states by shape, the star, both pathways, the cue by `mark` (DA-11), a neutral picture, and one placeholder for each of the 16 avatars.
  - [ ] The index gives a picture for each avatar key; a missing one is a type error.
  - [ ] Tests: every key of `keys.go` has a file and there is none too many; no SVG holds a script, an outside address, a text element or an embedded picture; every picture has a name in both languages; placeholders are listed.
- **Excluded:** final avatar drawings (Chunk 34); emoji, icon fonts, web fonts.
- **Safe state:** files without use.
- **Validation and evidence:** the art test with counts; WEB 5 shows the files as hashed assets.
- **Post-work:** PW.
- **Repair and escalation:** RE. Art from another source needs a licence and is Level 2.
- **Risk and rollback:** pictures that cannot be told apart in grey; checked in Chunk 35. RB.
- **Exit condition:** each action and message of the screen list has a picture.

### Chunk 19: Screen frame

- **Goal:** the frame that every screen uses: ways back, focus, waiting sign, language of the page, messages, sizes.
- **Requirements:** Builds WR-L7, WR-W5, WR-W6, WR-C6, WR-A1, WR-A3, WR-A4, WR-A5, WR-A6, WR-A8; proves WR-L7, WR-W5, WR-A5; rows V-15.
- **Dependencies and entry conditions:** Chunks 4, 14 and 18.
- **Inspect:** WR-W5, WR-W6, WR-L7, WR-A3 to WR-A6, WR-C6; DA-7, DA-12, DA-13.
- **Files:** new `web/src/app/App.tsx`, `web/src/app/Frame.tsx`, `web/src/app/controls.tsx` with CSS modules and one file of custom properties; `web/src/main.tsx`; new `web/tests/frame.spec.ts`. One unit: the frame cannot be shown without the app and one control.
- **Tasks:**
  - [ ] App state from the logic of Chunks 14 to 17, put together in one place. Rendering and effects start no changing call; effects may run twice in development.
  - [ ] Frame: way back, one tap to the start screen for profile screens, avatar and cue of the open profile, a message area with picture and text, the waiting sign.
  - [ ] One button component: at least 48 by 48, picture, name from the file, visible focus, inactive while its action runs, never by colour alone.
  - [ ] A new screen receives the focus. The page's `lang` follows the shown language. `pagehide` and return as DA-12.
  - [ ] A general error screen for faults in rendering, without console output.
  - [ ] Browser tests with a screen that is not built yet: focus, `lang`, way back, size, address and history length unchanged, empty console.
- **Excluded:** real screens.
- **Safe state:** the app shows the neutral screen of DA-7, which claims nothing.
- **Validation and evidence:** WEB with the frame tests by name.
- **Post-work:** PW; the lint exceptions list read.
- **Repair and escalation:** RE.
- **Risk and rollback:** faults here repeat on every screen. RB.
- **Exit condition:** every frame rule tested once in the browser.

### Chunk 20: A Stepwise server for each test worker

- **Goal:** browser tests and client tests run against a real server with a real database.
- **Requirements:** Proves WR-C1; rows V-5.
- **Dependencies and entry conditions:** Chunks 4 and 13.
- **Inspect:** `cmd/levelimport/import.go`; `cmd/stepwiseserver/{config,run,serve}.go`; `cmd/stepwiseserver/process_unix_test.go`; ADR 0004 §3.10; DA-16.
- **Files:** new `web/tests/support/server.ts`, `web/tests/support/build-commands.ts`, `web/tests/server.spec.ts`; `web/tests/support/test.ts`.
- **Tasks:**
  - [ ] Build both commands once for each run into a temporary directory outside the repository, without network.
  - [ ] For each worker a free server port and the preview server of Chunk 4 that proxies to it. For each test a new database, an import of the existing valid tree, a server process and a wait for `/healthz`; at the end `SIGTERM`, a wait for the exit, and removal of the files. A server that ends early fails the test with its error output.
  - [ ] A request log that tests can read by method and path.
  - [ ] The client of Chunk 13 against this server: `/healthz`, creation, profile, language, new code, recovery, list and delete, then 401; a used code gives `recovery_failed`.
  - [ ] Two workers at the same time do not see each other's players or limits.
- **Excluded:** a change to a Go file; level trees of its own (Chunk 21).
- **Safe state:** test tooling only.
- **Validation and evidence:** the calls by name with their real outcomes; no process and no temporary file left after a passed and after a failed run.
- **Post-work:** PW; a check for left-over processes that this run started.
- **Repair and escalation:** RE. A port that is taken between choosing and starting is tried again with a new port, a fixed number of times; that is not a test retry.
- **Risk and rollback:** slow starts; measure one start and record it. RB.
- **Exit condition:** V-5's real calls pass, and two workers run side by side.

### Chunk 21: Level-tree, solving and row helpers

- **Goal:** tests can produce any map that the server can produce, and can count rows.
- **Requirements:** Rows V-14.
- **Dependencies and entry conditions:** Chunk 20.
- **Inspect:** ADR 0002 §3.5; `fixtureDocument` and `fixtureWriteTree`; `internal/rules/level.go` (`star_target`); `internal/api/runs.go` (request members); `contractCheckNoPlayerRows`.
- **Files:** new `web/tests/support/levels.ts`, `web/tests/support/rows.ts`, `web/tests/levels-helper.spec.ts`.
- **Tasks:**
  - [ ] Write a tree with 0 to 15 levels for each pathway, with or without a star target, with several versions, and with a changed order. Every stored version keeps its file.
  - [ ] Import into a running server's database.
  - [ ] Solve a level through `POST /api/v1/runs` **from test code**, with and without a star, within the run limits.
  - [ ] Count rows of `players` and `progress` read-only (DA-17), and search all tables for an ID.
  - [ ] Tests: trees with 0, 1 and 15 levels are accepted; an import during a run changes the next list; a solved level with and without a star; rows before and after a delete.
- **Excluded:** `levels/` in the repository; a run call in the app's client.
- **Safe state:** test tooling only.
- **Validation and evidence:** the server's own list after each step.
- **Post-work:** PW.
- **Repair and escalation:** RE. If the built-in SQLite cannot read the file, use the accepted Go test for the rows and say so.
- **Risk and rollback:** a helper that writes a tree the product would refuse; the real import refuses it. RB.
- **Exit condition:** each kind of map of WR-M4 can be made.

### Chunk 22: Frontend CI job

- **Goal:** the `web` job of ADR 0004 §3.6, proven locally as far as possible.
- **Requirements:** Builds WR-D4, INV-8; proves WR-D2, WR-D4, INV-8; rows V-2.
- **Dependencies and entry conditions:** Chunks 20 and 21; C-NPM for a clean install.
- **Inspect:** ADR 0004 §3.6; ADR 0001 §3.4; `.github/workflows/ci.yml`.
- **Files:** `.github/workflows/ci.yml`.
- **Tasks:**
  - [ ] Add the job `web`: `ubuntu-24.04`, a time limit of 15 minutes, no permissions block of its own, no secrets, artifacts or cache.
  - [ ] Steps: the approved checkout and Go actions at their present SHAs; `actions/setup-node` at the SHA of ADR 0004 §3.6 with `node-version-file: web/.node-version` and `package-manager-cache: false`; then WEB 1 to 6 in `web/`.
  - [ ] Run the same commands locally from a clean copy of the tracked and new files, in the job's order.
- **Excluded:** any change to the `go` job, triggers or permissions; a push.
- **Safe state:** the workflow file is valid and starts only on a push.
- **Validation and evidence:** `git diff` shows added lines only, inside the new job; the three SHAs compared with the ADR; the clean run. The run on GitHub is reported as **not run**.
- **Post-work:** PW.
- **Repair and escalation:** RE. A further action, a permission or a secret is Level 2.
- **Risk and rollback:** the Chrome of the runner image and its speed stay unproven until the owner pushes. RB.
- **Exit condition:** all job commands pass in a clean copy.

### Chunk 23: Start screen, creation and language switch

- **Goal:** the first visit and the first profile.
- **Requirements:** Builds WR-S1, WR-S2, WR-S3, WR-S4, WR-S6, WR-S7, WR-R1, WR-L3, WR-L5, WR-L8, WR-W4; proves WR-S1, WR-S2, WR-S3, WR-S4, WR-S5, WR-S6, WR-S7, WR-L3, WR-L5, WR-L7, WR-L8, WR-C4, WR-C7; rows V-6, V-11.
- **Dependencies and entry conditions:** Chunks 15, 16, 19 and 20.
- **Inspect:** WR-S, WR-L3, WR-L5, WR-L8; V-6; task §7 rows for creation.
- **Files:** new `web/src/screens/StartScreen.tsx`, `web/src/screens/LanguageSwitch.tsx` with their CSS modules; `web/src/translations.ts`; new `web/tests/start.spec.ts`.
- **Tasks:**
  - [ ] Play, code entry and the language switch, each with a picture. Code entry leads to its neutral screen until Chunk 30.
  - [ ] The switch: each language by its own name, the current one marked by shape as well.
  - [ ] Messages for failure and for the limit, with the waiting time.
  - [ ] Browser tests of V-6: load and two reloads; one tap; five quick taps with a delayed answer; body `id`, then `en`; the returned code in no storage value and not on the page; a lost answer, waiting past the time limit, then a second tap; HTML and 500; the real limit after 60 creations, with nothing sent when the time passes; a browser set to English starts in Indonesian; reload keeps the language; `lang`; a switch sends no request.
- **Excluded:** cards (Chunk 24).
- **Safe state:** a created profile is stored and leads to the neutral pathway screen.
- **Validation and evidence:** exact request counts and the player rows in the database.
- **Post-work:** PW.
- **Repair and escalation:** RE.
- **Risk and rollback:** a creation started by rendering; the reload test guards it. RB.
- **Exit condition:** every V-6 case except "new player" (24) and the two taps to the map (27).

### Chunk 24: Profile picker

- **Goal:** cards for 1 to 4 stored profiles, told apart without reading.
- **Requirements:** Builds WR-S8, WR-P1, WR-P2, WR-P3, WR-P4, WR-P5, WR-P6, WR-P7, WR-L4; proves WR-S7, WR-S8, WR-P1, WR-P2, WR-P3, WR-P4, WR-P5, WR-P6, WR-P7, WR-L4; rows V-6, V-7, V-11.
- **Dependencies and entry conditions:** Chunks 17, 21 and 23.
- **Inspect:** WR-P, WR-S8, WR-L4; V-7; task §7 rows for cards.
- **Files:** new `web/src/screens/ProfileCard.tsx`, `web/src/screens/RemoveCardScreen.tsx` with CSS modules; `web/src/screens/StartScreen.tsx`; `web/src/translations.ts`; new `web/tests/picker.spec.ts`.
- **Tasks:**
  - [ ] Cards in stored order with avatar, nickname and cue; "new player" with 1 to 3 cards; the picker follows changes from another tab.
  - [ ] Card states of Chunk 16, each with picture, message and its action: try again, or remove after a confirmation that says what it means.
  - [ ] Browser tests of V-7: 1 to 4 cards and a reload; each opens its profile in its language; equal avatars, and equal avatar and nickname, by replaced answers; the cue after another card is removed; server stopped at the start; 500; one 401 among good ones; all 401; removal only after the confirmation; a profile deleted in another tab; unknown keys; at the creation limit a stored profile still opens.
- **Excluded:** full-browser screens (Chunk 25).
- **Safe state:** no ID leaves the list without the confirmation.
- **Validation and evidence:** the stored text before and after each case.
- **Post-work:** PW.
- **Repair and escalation:** RE.
- **Risk and rollback:** a marked card must still count (Chunk 25). RB.
- **Exit condition:** all cases above pass; "401 on a later screen" follows in Chunk 27.

### Chunk 25: Refusal and storage explanation screens

- **Goal:** the screens that explain why nothing was sent or saved.
- **Requirements:** Builds WR-F1, WR-F2, WR-F5, WR-K3, WR-K4, WR-K5; proves WR-F1, WR-F2, WR-F5, WR-K3, WR-K4, WR-K5; rows V-8, V-9.
- **Dependencies and entry conditions:** Chunk 24.
- **Inspect:** WR-F, WR-K3 to WR-K5; task §7 rows for storage.
- **Files:** new `web/src/screens/ExplanationScreen.tsx` (one component for all of them); `web/src/screens/StartScreen.tsx`; `web/src/translations.ts`; new `web/tests/refusals.spec.ts`.
- **Tasks:**
  - [ ] Full browser, no storage, "not saved" with another try, newer data with "reload" and "go on", and the notice about unreadable data on the start screen.
  - [ ] Browser tests: 4 stored and "new player": no request, the list unchanged; the fourth profile added by another tab just before the tap; a marked card counts, and after its removal adding works; blocked storage, where even reading fails: no request; a write that fails after the call: the profile works, "not saved", and the second try stores it; unreadable data is announced and is not shown as a plain first visit.
- **Excluded:** the same refusals for code entry (Chunk 30) and the two-tab cases (Chunk 32).
- **Safe state:** explanations change nothing.
- **Validation and evidence:** the empty request log of each refusal.
- **Post-work:** PW.
- **Repair and escalation:** RE. A wish to delete or replace a profile from these screens is Level 2 (D-24).
- **Risk and rollback:** a refusal decided from memory; the other-tab test guards it. RB.
- **Exit condition:** every refusal of this chunk with an empty log.

### Chunk 26: Pathway choice

- **Goal:** Explorer or Builder, after opening or creating a profile.
- **Requirements:** Builds WR-W1, WR-W2, WR-W3, WR-W4; proves WR-W1, WR-W3; rows V-13.
- **Dependencies and entry conditions:** Chunk 24.
- **Inspect:** WR-W1 to WR-W5.
- **Files:** new `web/src/screens/PathwayScreen.tsx` with its CSS module; `web/src/translations.ts`; new `web/tests/pathway.spec.ts`.
- **Tasks:**
  - [ ] Two choices with pictures; ages at most as numerals; the last pathway marked by shape; avatar and cue of the open profile; one tap to the start screen.
  - [ ] The choice is saved as the last pathway; a failed save is silent and changes nothing else.
  - [ ] Browser tests: both choices; marked after a reload while the screen is still shown; newer data: the choice works and nothing is written; to the start screen, then another profile in its own language.
- **Excluded:** the map.
- **Safe state:** a choice leads to the neutral map screen.
- **Validation and evidence:** the stored text after the choice; no changing request.
- **Post-work:** PW.
- **Repair and escalation:** RE.
- **Risk and rollback:** low. RB.
- **Exit condition:** both choices, the mark and the way back tested.

### Chunk 27: Level map

- **Goal:** the server's list, as pictures.
- **Requirements:** Builds WR-W2, WR-W4, WR-M1, WR-M2, WR-M3, WR-M4, WR-M5, WR-M6, WR-M7, WR-A4, INV-1; proves WR-P5, WR-W2, WR-W4, WR-M1, WR-M2, WR-M3, WR-M4, WR-M5, WR-M6, WR-M7, WR-A9, INV-1; rows V-6, V-7, V-13, V-14.
- **Dependencies and entry conditions:** Chunks 21 and 26.
- **Inspect:** WR-M, WR-W2, WR-W4, WR-P5; V-14; `internal/api/levels.go`, `unlock.go`.
- **Files:** new `web/src/app/map-reading.ts` with its test, `web/src/screens/MapScreen.tsx`, `web/src/screens/LevelPlaceholderScreen.tsx` with CSS modules; `web/src/translations.ts`; new `web/tests/map.spec.ts`.
- **Tasks:**
  - [ ] Read the list each time the map is shown; show waiting, never an old list; a late list of another visit is dropped; errors with another try.
  - [ ] Three states by shape with names; a star only when `star` is true; `position` as the label; an empty pathway with a picture.
  - [ ] One function for a tap on an open level, with `id`, `version`, `position` and pathway; the placeholder screen; a visible answer for a locked level.
  - [ ] Browser tests of V-14 with real imports and real runs: 0, 1 and 15 levels; a star and no star; several `current`; none; an import that locks an open level again; version 2 of a solved level; an unknown state by a replaced answer; progress made between two visits; no request to `/levels/{id}` or `/runs` from the app.
  - [ ] Two profiles with two pathways each keep separate progress; two taps from the start screen to the map; a 401 on the map leads to the picker with the marked card.
- **Excluded:** the play screen; any computed state.
- **Safe state:** the placeholder claims nothing and leads back.
- **Validation and evidence:** the shown map compared with the server's answer in every case.
- **Post-work:** PW.
- **Repair and escalation:** RE. A map that the server cannot produce is replaced and the report says so.
- **Risk and rollback:** a state computed by the app breaks INV-1; review of the source. RB.
- **Exit condition:** V-14 complete.

### Chunk 28: Settings and saved language

- **Goal:** the settings screen and the language that follows the profile.
- **Requirements:** Builds WR-R1, WR-L5, WR-L6, WR-T1, WR-A2; proves WR-L5, WR-L6, WR-L7, WR-T1, WR-C6; rows V-11.
- **Dependencies and entry conditions:** Chunks 16 and 27.
- **Inspect:** WR-T1, WR-L4 to WR-L7, WR-A2; V-11.
- **Files:** new `web/src/screens/SettingsScreen.tsx` with its CSS module; `web/src/screens/LanguageSwitch.tsx`; `web/src/translations.ts`; new `web/tests/language.spec.ts`.
- **Tasks:**
  - [ ] Four actions, with "show code" prominent; ways back to the map and to the start screen; pictures for Explorer, short words as well for Builder. Actions of later chunks lead to their neutral screens.
  - [ ] "Not saved in the profile" with another try.
  - [ ] Browser tests of V-11: one `PATCH`, seen by the next `GET`; two quick switches while the first save is delayed, and while it fails; a switch without a connection; the profile opened again after a failed save; `lang` after each; the device default for the next start; a 401 on the switch.
- **Excluded:** show code, code entry, delete.
- **Safe state:** unfinished actions make no call.
- **Validation and evidence:** the order and number of `PATCH` requests and the final profile on the server.
- **Post-work:** PW.
- **Repair and escalation:** RE.
- **Risk and rollback:** the language switch is the one control that stays active during its call. RB.
- **Exit condition:** V-11 complete together with Chunks 23 and 24.

### Chunk 29: Show code

- **Goal:** a new recovery code, after a warning, shown until the screen is left.
- **Requirements:** Builds WR-T2, WR-T3, WR-T4, WR-A2; proves WR-T2, WR-T3, WR-T4, WR-C4; rows V-12.
- **Dependencies and entry conditions:** Chunks 17 and 28.
- **Inspect:** WR-T2 to WR-T4, WR-C8, DA-10; V-12.
- **Files:** new `web/src/screens/ShowCodeScreen.tsx` with its CSS module; `web/src/screens/SettingsScreen.tsx` (notices); `web/src/translations.ts`; new `web/tests/show-code.spec.ts`.
- **Tasks:**
  - [ ] Warning with a picture, and with words for Builder; the call only after the second tap; the code large, with "works once" and "write it down".
  - [ ] The lost-answer message, and both notices on the settings of that profile.
  - [ ] Browser tests: no request before the second tap, for both pathways; the shown code works in another browser context and the one before it does not; gone after leaving and in no storage value; no copy control; no answer, waited past the time limit, and a 500: one request; leaving during the call, then an answer, and leaving, then a lost answer: the settings of that profile say the right thing and those of another profile say nothing.
- **Excluded:** code entry in the app; the recovery in these tests is a call from test code.
- **Safe state:** a dropped code is never shown later.
- **Validation and evidence:** the request log and the whole storage content.
- **Post-work:** PW.
- **Repair and escalation:** RE.
- **Risk and rollback:** an old code stops working at the call, not when it is shown. RB.
- **Exit condition:** all cases of V-12 for show code.

### Chunk 30: Code entry

- **Goal:** the keypad, from the start screen and from settings, with every refusal and every answer.
- **Requirements:** Builds WR-F1, WR-F3, WR-R1, WR-R2, WR-R3, WR-R5, WR-R8, WR-R9, WR-A7, INV-4; proves WR-F1, WR-F3, WR-R1, WR-R2, WR-R3, WR-R4, WR-R5, WR-R6, WR-R7, WR-R8, WR-R9, WR-K3, WR-C7, WR-A7; rows V-8, V-10.
- **Dependencies and entry conditions:** Chunks 15, 25 and 28.
- **Inspect:** WR-R, WR-F1, WR-F3, WR-K3, WR-C7; V-8, V-10; task 02 §3.4.
- **Files:** new `web/src/app/code-input.ts` with its test, `web/src/screens/CodeEntryScreen.tsx` with its CSS module; `web/src/translations.ts`; new `web/tests/recovery.spec.ts`.
- **Tasks:**
  - [ ] 32 keys, delete and send, six places; O on the 0 key, I and L on the 1 key, in the names too; the keyboard reaches the keys as buttons, and typed or pasted characters enter nothing.
  - [ ] Send is active only with six characters; characters stay after a refusal and are dropped on leaving.
  - [ ] Messages for wrong, try later, not checked, and not known whether used.
  - [ ] Browser tests of V-10 with two browser contexts: both ways in; the same profile and map; no request with 0 to 5 characters nor at the sixth; a double tap; used and wrong codes; an already stored profile; both 429 codes, `rate_limited` for real; no answer, 500 and HTML, then a second send; the read fails after a success; leaving with one tap sends nothing.
  - [ ] Browser tests of V-8: 4 stored, from both places, with the code of a stored profile: no request, and the code works in the other context; blocked storage: no request, and the code works.
- **Excluded:** any text field; a change of the server's reading of codes.
- **Safe state:** leaving never uses a code.
- **Validation and evidence:** the 32 keys compared with the alphabet; the request log of each refusal.
- **Post-work:** PW.
- **Repair and escalation:** RE.
- **Risk and rollback:** a code used up by a call that should not have been made. RB.
- **Exit condition:** V-10 complete; V-8 complete except "after one delete" (Chunk 31).

### Chunk 31: Delete a profile

- **Goal:** delete with a clear question, on the server and in the browser.
- **Requirements:** Builds WR-T5, WR-T6, WR-T7; proves WR-F3, WR-T5, WR-T6, WR-T7, WR-K6; rows V-8, V-12.
- **Dependencies and entry conditions:** Chunks 17, 25, 28 and 30.
- **Inspect:** WR-T5 to WR-T7, WR-K6; V-8, V-12.
- **Files:** new `web/src/screens/DeleteScreen.tsx` with its CSS module; `web/src/screens/SettingsScreen.tsx`; `web/src/translations.ts`; new `web/tests/delete.spec.ts`.
- **Tasks:**
  - [ ] The question with picture, "all progress is lost", avatar, nickname and cue; the confirming button away from the opening one; leaving changes nothing.
  - [ ] Browser tests: nothing sent before the confirmation; the two button areas do not overlap at each test size; `204` with no row left in any table and a 401 for the same ID afterwards; 401; 500 and no answer: the card stays, and a second delete that gives 401 removes it; the last delete leads to the first visit with the language kept.
  - [ ] V-8 to its end: with 4 stored, delete one; then "new player" works, and in a second run the refused code works.
- **Excluded:** the two-tab and failing-storage cases (Chunk 32).
- **Safe state:** an unknown result keeps the ID.
- **Validation and evidence:** row counts and the storage content after each outcome.
- **Post-work:** PW.
- **Repair and escalation:** RE.
- **Risk and rollback:** the only action that destroys progress. RB.
- **Exit condition:** V-12 and V-8 complete.

### Chunk 32: Storage in two tabs

- **Goal:** prove the storage rules in a real browser, with and without Web Locks.
- **Requirements:** Proves WR-F4, WR-T6, WR-K1, WR-K2, WR-K5, WR-K6, INV-3, INV-4; rows V-9.
- **Dependencies and entry conditions:** Chunk 31.
- **Inspect:** V-9 word by word; ADR 0004 §3.7; WR-K.
- **Files:** new `web/tests/storage.spec.ts`, `web/tests/support/two-pages.ts`; storage or action files only for a repair.
- **Tasks:**
  - [ ] The exact whole storage content after each flow: nothing beyond WR-K1.
  - [ ] Two pages that add, delete and switch at the same time, repeated a recorded number of times, with and without locks; the number of IDs that the server returned equals the number stored or removed on purpose.
  - [ ] Three profiles in each page and one added by each: with locks one is refused; without them five cards, and adding is refused.
  - [ ] A held write lock: no reason for writing changes the list. A creation that waits for its answer: a delete in the other tab finishes.
  - [ ] An old list written right after storing: the ID comes back. A profile deleted by the same tab right after storing does not.
  - [ ] An earlier entry removed by the other page during a pending delete, removal and late answer: only the intended profile is affected.
  - [ ] Damaged, partly damaged and damaged a second time: two copies, the first unchanged. A copy that cannot be written stops the list write, and a creation or recovery before its call.
  - [ ] A confirmed delete and a confirmed removal blank that ID in every copy and leave another one. A list or a copy that cannot be written after `204`, after `401` and at a removal: marked card, message, and a second try that works.
  - [ ] A newer list: the profiles open, the text is unchanged; Play, code entry, delete and removal send nothing before the child goes on; afterwards a copy exists and all usable entries are in the list.
- **Excluded:** a claim that the remaining window is closed.
- **Safe state:** tests, plus bounded repairs in the module that owns the fault.
- **Validation and evidence:** the number of repetitions and the counts of IDs; the report names the window that tests cannot exclude (WR-K2).
- **Post-work:** PW.
- **Repair and escalation:** RE. A lost ID with locks is analysed and never explained away by the window without evidence.
- **Risk and rollback:** timing. Use events and held locks in place of fixed waits. RB.
- **Exit condition:** every scenario of V-9 has a named, passing test.

### Chunk 33: Late answers, lock waits and the Back button

- **Goal:** prove ownership and movement across all screens.
- **Requirements:** Proves WR-P5, WR-W5, WR-W6, WR-K4, WR-C8; rows V-7, V-13.
- **Dependencies and entry conditions:** Chunks 29, 30 and 31.
- **Inspect:** V-13 word by word; WR-C8, WR-W5, WR-W6; DA-6, DA-10, DA-12.
- **Files:** new `web/tests/late-answers.spec.ts`, `web/tests/moving.spec.ts`; app files only for a repair.
- **Tasks:**
  - [ ] Six kinds of answer, each delayed until another profile is open: `401`, creation, recovery, new code, delete, language save. The open screen and its language do not change, and each has the result of WR-C8.
  - [ ] The same `401` and delete while their own profile is open on another screen: the app goes to the start screen.
  - [ ] Add lock held by another page: the wait is shown, ends, and no call is made, also when the child leaves first. Write lock held past the limit after a creation: "not saved", and the second try works.
  - [ ] From every screen of the list of Chunk 14: its way back in one tap, also during a call, without a changing request. The test reads that list, so a screen cannot be forgotten.
  - [ ] Back leaves the app from each screen, and during a running recovery; coming back shows the stored profiles, no code, and sends no changing call; an ID that still arrives after the return is stored. Run it with the browser's page cache on and off, and say in the report whether the page really came from the cache.
  - [ ] The address and the history length are the same over a whole session.
- **Excluded:** history entries, a question before leaving the page.
- **Safe state:** tests, plus bounded repairs.
- **Validation and evidence:** a table: kind of answer, what was open, what was stored, what was shown.
- **Post-work:** PW.
- **Repair and escalation:** RE.
- **Risk and rollback:** if the page cache cannot be switched on in the test browser, the return is covered by sent `pagehide` and `pageshow` events, and the gap goes on the V-18 checklist. RB.
- **Exit condition:** V-13 complete.

### Chunk 34: Final drawings and words

- **Goal:** the 16 avatars, final icons and all words in both languages, ready for the owner's approval.
- **Requirements:** Builds WR-A10; proves WR-A10; rows V-4.
- **Dependencies and entry conditions:** Chunk 31, so that all texts exist.
- **Inspect:** WR-A1, WR-A2, WR-A10; P4-Q6; the placeholder list.
- **Files:** `web/src/art/`, `web/src/translations.ts`, `web/tests/checks/placeholders.ts`.
- **Tasks:**
  - [ ] Draw 16 simple original avatars, different in outline and not only in colour; finish the icons.
  - [ ] Go over every text in both languages: short, friendly, no technical word, no reason for a refused code, no promise the app cannot keep.
  - [ ] Change the placeholder list to "waiting for the owner's approval" and print it for the report: drawings, 32 words in two languages, Indonesian texts.
  - [ ] An overview of all pictures and words for the owner, outside the repository.
- **Excluded:** pictures from other sources; new keys.
- **Safe state:** only pictures and texts change.
- **Validation and evidence:** the key, art and text tests; the sum of picture sizes; no placeholder drawing left.
- **Post-work:** PW.
- **Repair and escalation:** RE. The executor never reports the drawings or words as approved.
- **Risk and rollback:** the owner may want changes; they need no code. RB.
- **Exit condition:** nothing is a placeholder; everything that waits for approval is listed.

### Chunk 35: Sizes, names, focus and waiting on every screen

- **Goal:** V-15 over **every** screen, driven by the list of screens.
- **Requirements:** Proves WR-P2, WR-L8, WR-M2, WR-C6, WR-A1, WR-A3, WR-A4, WR-A5, WR-A6; rows V-15.
- **Dependencies and entry conditions:** Chunks 33 and 34.
- **Inspect:** V-15 word by word; WR-A3 to WR-A6, WR-M2, WR-C6.
- **Files:** new `web/tests/every-screen.spec.ts`, `web/tests/support/visit-screens.ts`; styles only for a repair.
- **Tasks:**
  - [ ] A helper that brings the app to each screen of the list; a screen without a recipe fails the test.
  - [ ] On each one, at a tablet size in both orientations and a laptop size: every control at least 48 by 48; no sideways scrolling; every control with a non-empty name that comes from the file, in both languages; a picture on every control and message of the screens in WR-A1.
  - [ ] Keyboard: visible focus on each control, focus in the new screen after a change, every action possible. Touch and mouse: every action by one tap.
  - [ ] Each action that calls the server, with a delayed answer: the waiting sign, and one request after a second tap; the language switch sends its kept choice afterwards.
  - [ ] Grey pictures of the level states, choices, cues, language switch and marked cards, saved outside the repository and looked at one by one.
- **Excluded:** new features.
- **Safe state:** tests, plus bounded repairs of style.
- **Validation and evidence:** the number of screens, controls and sizes measured; the grey pictures with one line of judgement each.
- **Post-work:** PW.
- **Repair and escalation:** RE.
- **Risk and rollback:** a measured area smaller than the real one, or the reverse; measure what reacts to the tap. RB.
- **Exit condition:** V-15 complete on every screen.

### Chunk 36: Child-safety and secrecy capture

- **Goal:** V-16: one scripted session through every screen, searched for anything that must not be there.
- **Requirements:** Proves WR-C2, WR-A7, WR-A8, WR-A9, INV-2, INV-4, INV-5; rows V-16.
- **Dependencies and entry conditions:** Chunks 33 and 34. It may run before or after Chunk 35.
- **Inspect:** V-16; WR-A7 to WR-A9, WR-C2; ADR 0004 §3.8, §3.9.
- **Files:** new `web/tests/child-safety.spec.ts`, `web/tests/support/capture.ts`.
- **Tasks:**
  - [ ] Capture every request with headers and body, console line, address, title, history state and the page source on every screen, over a session with creation, recovery, new code, errors and delete.
  - [ ] Search for each player ID, whole and in part (its first 8 characters): it is only in the `Authorization` header and in the two answers that give it. For each recovery code: only in the two answers, the recovery request and its screen.
  - [ ] Every screen: no input, text area, select, editable element, file or camera input, and no link to the outside. No cookie. Request bodies hold only `language` or `code`.
  - [ ] Every request goes to one origin and to the paths of ADR 0004 §3.9. The word `solution` is in no answer, page or built file.
  - [ ] The app writes nothing to the console. Lines that the browser writes itself for a failed request are listed and hold no ID.
  - [ ] Negative case: a test page that puts an ID into its address, page and console is caught in all three.
- **Excluded:** the final privacy review (Phase 07).
- **Safe state:** tests only.
- **Validation and evidence:** the numbers of screens, requests and lines searched; the negative case.
- **Post-work:** PW; no capture is saved in the repository.
- **Repair and escalation:** RE. A finding is a defect, not a test problem.
- **Risk and rollback:** a search over an incomplete session proves little; the session uses the list of screens. RB.
- **Exit condition:** no finding, and the negative case caught.

### Chunk 37: Checklists, review start command and README note

- **Goal:** a person can do V-18 and V-19 without help from the executor.
- **Requirements:** Proves WR-A1, WR-A2; rows V-18, V-19.
- **Dependencies and entry conditions:** Chunk 34.
- **Inspect:** V-18, V-19; WR-A1, WR-A2; task §11 item 3; `README.md` "Development".
- **Files:** new `web/tests/support/review.ts` (DA-21), `web/tests/review/devices.md`, `web/tests/review/without-reading.md`; `web/package.json` (one script); optionally `README.md` (one short addition).
- **Tasks:**
  - [ ] The review start command: temporary database, prepared levels and progress, the built app; optionally on a network address and with a style that hides text, served as a file so that the policy still holds. It removes its files at the end.
  - [ ] Checklist V-18: laptop Chrome, Firefox and Safari, a 10-inch tablet with touch; versions, each flow, room for faults. It says which steps run without a secure connection and so without Web Locks, and includes Back and return in Safari and Firefox.
  - [ ] Checklist V-19: words hidden, every screen of WR-A1, the time from opening to the map, for somebody who did not build the app.
  - [ ] README: the frontend commands, the review start command and the local format command of ADR 0004 §3.5. No other line changes.
- **Excluded:** doing the checks; corrections of old README lines.
- **Safe state:** test tooling and texts; the build is unchanged.
- **Validation and evidence:** the command starts, serves the app with and without the hiding style, and ends cleanly; the style is not in `web/dist`.
- **Post-work:** PW; no address, name or path of a person or machine in the checklists.
- **Repair and escalation:** RE.
- **Risk and rollback:** a server on a network address is for the time of the check only; the command says so. RB.
- **Exit condition:** both checklists ready; V-18 and V-19 reported as **not done**.

### Chunk 38: Final Verification and Cleanup

- **Goal:** verify the whole scope and report. **No new features.**
- **Requirements:** Proves WR-L2, INV-7, INV-10; runs V-1 to V-17 and V-20 again for all 86 rules and INV-1 to INV-10.
- **Dependencies and entry conditions:** Chunks 0 to 37 meet their exit conditions; C-NPM for a clean install.
- **Inspect:** task §9 to §11; ADR 0004 §3.1 to §3.10; the whole diff.
- **Files:** none, except accidental files of this delivery to remove. A defect goes back to a bounded repair in the owning chunk's scope, and this gate starts again.
- **Tasks:**
  - [ ] Hashes of §2, with the reviewed diffs of the three planned changes; HEAD, status, stash.
  - [ ] From a clean copy with a clean install: WEB 1 to 6. Test names and counts, no skip and no retry.
  - [ ] Run the browser suite a second time, and once with one worker, to find tests that depend on order.
  - [ ] GO with `web/node_modules` present, against Chunk 0; `go test -race ./...` once (V-2, V-20).
  - [ ] `git diff --stat` from the diff base: only files of task §4; no Go file; the `go` job byte-identical.
  - [ ] V-17: the table with all 86 rules, V row, test name and result.
  - [ ] Review by reading: texts in `.ts` files, the page title, the lint exceptions list, no computed level state, no hint of a lock, no phase or chunk label, no local path.
  - [ ] No neutral screen of DA-7 is left except the level placeholder of WR-M6.
  - [ ] The report of task §11: base, changed files, state, versions, replaced answers, placeholders and approvals waiting, all Level 1 choices with reasons, the remaining window of WR-K2, checks not done (V-18, V-19, the run on GitHub), deviations, questions for the owner.
- **Excluded:** push, commit without a request, Phase 05.
- **Safe state:** the reviewed candidate.
- **Validation and evidence:** as above, actual results only.
- **Post-work:** PW over the whole delivery.
- **Repair and escalation:** RE. Missing evidence for a mandatory row means `INCOMPLETE`.
- **Risk and rollback:** the whole delivery is `web/` plus three small edits; RB.
- **Exit condition:** exactly one of `READY_FOR_REVIEW`, `BLOCKED` or `INCOMPLETE`.

## 10. Final Acceptance and Evidence Obligations

Not checked during planning.

**`READY_FOR_REVIEW` (the executor, task §11):**
- [ ] V-1 to V-17 and V-20 exist and pass locally, with commands and results; a skipped test is reported as skipped.
- [ ] Every WR rule has passing evidence in the V-17 table, or its deviation is reported.
- [ ] The checklists for V-18 and V-19 are ready, and both checks are reported as not done.
- [ ] Every Level 1 choice has its reason; every placeholder and every waiting approval is listed.
- [ ] The report holds the base revision, changed files, exact state of the working tree, versions of Go, Node, npm and browser, replaced answers, unverified checks, deviations and questions.
- [ ] Only files of task §4 were created or changed.

**"Phase 04 done" (outside the executor's authority):**
- [ ] V-18 by the product owner; V-19 by a person who did not build the app.
- [ ] Final drawings approved, and the Indonesian words checked, by the product owner.
- [ ] A push by the owner and a green workflow on GitHub.
- [ ] An independent review in a separate session that accepts the implementation.

## 11. Risks, Open Questions and Escalation

| ID | Risk or unknown | Impact | Mitigation or decision | Blocking? |
| --- | --- | --- | --- | --- |
| K-1 | A source or this plan changes after planning | Approval, preflight and mapping no longer cover it | Hash check before every chunk. A changed rule, package, version, API behaviour or approval stops the work | Conditional |
| K-2 | Rev 4 of the task was not reviewed separately; this plan had no independent plan review, only the preflight of §13 | Defects appear late | The closures of §13.3; evidence for each chunk; the independent implementation review | No (process) |
| K-3 | The npm grant is missing | Work stops at Chunk 2 | Give C-NPM in the execution instruction | Conditional |
| K-4 | The approved set does not install exactly, or does not work together | No substitute without the owner | Chunks 2 to 4 come first; stop with the exact difference (Level 2) | Conditional |
| K-5 | Go tools reach npm packages | Wrong Go results | Chunk 1 before the first install; the format command of ADR 0004 §3.5 | No |
| K-6 | Late answers, handles, locks and the check after storing cross every screen | Rewriting screens | Built in Chunks 9 to 17, before any screen | No |
| K-7 | Two tabs that write in the same instant can lose one change, also with locks | A lost ID | Accepted and stated (WR-K2). Tests lower the risk and the report names the window | No |
| K-8 | The server's limits: 60 creations and 30 recoveries for each address, and the proxy makes every test one address | Failures that depend on the number of tests | A fresh server process for each test (DA-16) | No |
| K-9 | `stepwiseserver` does not report its port, so a port is chosen before the start | A port taken in between | A new port and a new start, a fixed number of times | No |
| K-10 | Local Chrome 159 against Chrome 158 on the CI image; the `web` job is unproven on GitHub | A red first run | Chunk 22 comes early; the owner decides when to push | No |
| K-11 | Some versions are days old (accepted in P4-Q1) | An unknown fault in a tool | Scripts off, exact lockfile; a change is the owner's | No |
| K-12 | Firefox and Safari have no automatic check | A fault is found late | V-18, with the page-cache and no-locks steps | No |
| K-13 | Playwright may start Chrome without its page cache | The return after Back is not really tested | Chunk 33 runs both ways, or says that it could not | No |
| K-14 | Browser tests that depend on time | Unreliable results | Events, held locks and a controlled clock; no retries; repeated runs in Chunk 38 | No |
| K-15 | Drawings and words need the owner's approval | "Phase 04 done" waits | Chunk 34 delivers one overview; it does not block `READY_FOR_REVIEW` | No |
| K-16 | The estimate is far above the roadmap's | Expectations | The roadmap predates the contract (two locks, backup copies, late answers, 20 verification rows). The owner may cut scope, which is Level 2 | No |
| K-17 | Evidence, databases or captures written into the repository | Break of task §11 item 6; IDs in files | Everything outside the repository or in ignored directories | No |
| K-18 | The proxy address question (ADR 0003 Q5) and the locked-database drain | None for this phase | Stay with Phase 07 | No |

**Discrepancies found, reported and not edited:** those of ADR 0004 §8 (roadmap plans `00`, `04`, `05` and README lines). In addition: a browser asks for `/favicon.ico` unless the page names an icon, which ADR 0004 §3.9 item 1 does not mention (DA-14); "writes nothing to the console" cannot cover lines that the browser itself writes for a failed request (Chunk 36); WR-C8 is silent on a lost show-code answer after leaving (DA-10).

**Open Level 2 questions:** none known. Every matter listed as LEVEL_2 in §3 stays with the owner if it comes up.

## 12. Suggested Execution Prompt

The planner does not run this prompt. Before it, each step separately authorized: the owner's approval and commit of this plan (approved on 2026-12-24, §1); an implementation preflight on the committed contract and plan passes in a fresh session (`PREFLIGHT_PASS` on 2026-12-24, §13); the owner gives an execution instruction, with the inputs of §13.4.

```text
Use the chunked-implementation skill (with pre-read-discipline; take hashes, git status, test names and
counts with plain, unfiltered commands).

Controlling plan: docs/plans/04-web-app-shell.md (the only ladder for Phase 04), expected SHA-256 <value from the owner>.
Approved sources: docs/tasks/04-web-app-shell.md, docs/adr/0004-web-app-shell-toolchain-and-browser-conventions.md,
docs/adr/0001 to 0003, docs/prd.md.
Preflight evidence: <reference from the owner>.
Mode: single-chunk. Execute Chunk 0 only, then stop.
Policy: plan §8 (failed-validation budget 2; no Python; GOTOOLCHAIN=local and GOPROXY=off; no network;
handoffs and evidence outside the repository at <location from the owner>; ask before creating a handoff).
Do not create or change any file in the repository. Do not commit or push.
```

Later instructions name their chunk or, for `continuous-loop`, the range. The one that includes Chunk 2 must carry the grant C-NPM of §8.2.

## 13. Implementation Preflight Record

Recorded at the owner's request on 2026-12-24. This is a record of the verdict and of the finding closures. It is not an execution authorization.

- **Mode and pass:** `specification-readiness-authority`, Implementation preflight on the task contract and on this plan, `INITIAL` pass, round 1. It ran in a fresh subagent session that wrote none of the documents; read-only; no network. **Limit on independence:** the session that wrote this plan also briefed the reviewer.
- **Base:** `phase-04` at `30eb46a9b3b69cc923f58b33d0d3615c974ca6dd`, tree `d063ec1d1fd1869aadeac890defe6ac4ac07403a`. Clean working tree, no stash, 171 tracked files, no `web/`. The local `origin/phase-04` equals HEAD; the remote and CI were not queried (`UNVERIFIED`). `OBSERVED`.
- **Tools:** go1.27.5, gcc 15.2.0, Node 26.15.1, npm 11.21.3, Google Chrome 159.0.8154.112; no Playwright browser cache. `OBSERVED`.
- **Reviewed content:** this plan at SHA-256 `ceca4bbf71b50c7743dc265fc6343e559ceaee9605cc684b68e8113a9b2dce9c` (1,498 lines) and the hash block of §2 (46 of 46 OK, before and after). No material drift.
- **Later change to this file:** this §13, the plan-status and approval lines of §1, risk K-2 and the first paragraph of §12 were edited to record the result. No chunk, coverage row, scope, estimate or policy was edited; the closures of §13.3 add to them. A later drift check should read that diff. The hash of this plan after the edit differs from the value above.

### 13.1 Gates (skill §2C)

| Gate | Status | Evidence |
| --- | --- | --- |
| Approved, distinct from Git state | PASS | Status lines of ADR 0004 and task 04, §1 of this plan; the owner's words are `REPORTED`. Rev 4 of the task had no separate review, this plan no independent plan review |
| Contract and plan committed | PASS | Tracked; `git diff HEAD` empty |
| Source freshness | PASS | Hashes above |
| Base identified | PASS | `30eb46a`, clean tree |
| Complete documents, including the endings | PASS | Task 04, ADR 0004, this plan and the PRD read to their ends |
| Objective and outcomes | PASS | Task §1 |
| Scope and exclusions | PASS | Task §4, §5; plan §3 |
| Acceptance and verification | PASS | Task §9, §11; plan §5, §10 |
| PRD, architecture, security, repository constraints | PASS | No conflict found with ADRs 0001 to 0004 or D-01 to D-24 |
| Prior accepted behaviour present | PASS | Read in the code: routes, 16 error codes, limits, 32 and 16 keys, `Retry-After`, 401 handling |
| No blocking contradiction or missing Level 2 decision | PASS | No Level 2 item |

### 13.2 Plan-against-contract checks

- **Coverage:** recounted with a separate script: 86 WR rules, 10 invariants, 20 V rows, 30 edge cases, 41 PRD rows and 6 inputs, 18 and 12 appendix rows. The WR, INV and V maps equal the IDs in the chunk bodies. The PRD, input and appendix rows were matched by count and reading. No scenario of task §9 is wholly unscheduled.
- **Fidelity:** no approved rule dropped, weakened or added. DA-1 to DA-21 are acceptable as Level 1. DA-10 is visible to a child and close to Level 2; it counts as settled because the owner approved this plan, which names it openly.
- **Order and safety:** no forward dependency and no false success; undeclared dependencies in P4-PF-03. No chunk needs a Go file or a file outside task §4.
- **Feasibility confirmed in the code:** the import test skips a directory with its own `go.mod`; an empty `order.txt` is valid; a running server reads imported levels from the database on each request; the drift guard runs only at server start.
- **Executor:** compatible. **Estimates:** 39 rows sum to 117.5 and 192 hours.

### 13.3 Non-blocking findings and their closures

**The closures are binding for the executor.** Where a closure and a chunk differ, the closure governs. None changes a rule of the task or an ADR.

| ID | Finding | Closure |
| --- | --- | --- |
| P4-PF-01 (Level 0) | The test of `web/dist` (Chunk 3) would run in `npm test`, before the build: it fails in a clean copy, or checks an old build | The test runs directly after the build inside the `build` script and is not part of `npm test`. WEB 1 to 6 pass in order in a copy without `dist`, and the test appears by name after the build |
| P4-PF-02 (Level 1) | If the helper of Chunk 20 builds the Go commands offline, the browser tests fail on GitHub, where the module cache is empty; a local run does not show it | Test helpers inherit the Go environment; no file below `web/` sets `GOPROXY` or `GOTOOLCHAIN`. The executor's shell sets `GOTOOLCHAIN=local` and `GOPROXY=off` locally. The `web` job downloads the Go modules before the browser tests (allowed by ADR 0004 §3.6). The run on GitHub stays reported as unproven |
| P4-PF-03 (Level 0) | Undeclared dependencies, while §7 allows reordering | Chunk 19 also needs 15, 16 and 17; Chunk 34 also needs 29. Chunk 15 receives "open this profile" as an argument, or Chunk 16 runs before Chunk 15 |
| P4-PF-04 (Level 0) | The file lists of the screen chunks leave out shared files | Chunks 19 and 23 to 31 may also change `web/src/app/App.tsx`, `web/src/translations.ts`, the picture index, `web/tests/checks/placeholders.ts` and the lint exceptions list, only as far as their own screen needs it, recorded in the report |
| P4-PF-05 (Level 1) | The copy made before a creation or recovery (Chunks 11, 15) and adding a lost ID again are not placed under the write lock, which ADR 0004 §3.7 requires. A removed ID could survive in a copy | Every write of a backup copy, and adding a lost ID again, runs under the write lock, never held during a call. If the lock does not come before the call, no call is made. Test with damaged data and a held lock: no new copy, no list change, no request |
| P4-PF-06 (Level 0) | Four checks are weaker than the contract (Chunks 24, 26, 30, 31, 33) | Named tests: (a) the cards with a real network failure as well as a 500; (b) recovering a profile in the other language switches the app and the device default; (c) the delete question shows the avatar, nickname and cue of the open profile; (d) from the map and from settings, one tap to the start screen, then the other profile opens in its own language |
| P4-PF-07 (Level 0) | Waits of 25 and 30 s reach the usual time limit of a browser test (`INFERRED`), and the growing suite may exceed the 15 minutes of the CI job | Explicit test time limits or a controlled clock. The running time of the browser suite is in each handoff from Chunk 23, and Chunk 38 compares it with the job limit |
| P4-PF-08 (Level 0) | The grant C-NPM of §8.2 is slightly too narrow: package metadata, repeated clean installs, temporary copies, npm's look-up of its own newest version (`INFERRED`) | Use the wording of §13.4 |

Wording only: Chunk 22 says the workflow starts only on a push; it also runs on pull requests.

### 13.4 Inputs the owner gives in the execution instruction

1. The execution mode: `single-chunk` (recommended at least through Chunk 4, where the package set is proven) or `continuous-loop` with a named range.
2. The handoff and evidence location, outside this repository, and whether handoffs are allowed in advance in single-chunk mode.
3. The expected SHA-256 of this plan as committed with this §13.
4. The grants, as far as the chunks named need them. Proposed wording; **it grants nothing until the owner gives it:**

```text
C-NPM (from Chunk 2): npm may contact only registry.npmjs.org, to read metadata for and download the packages
and exact versions of ADR 0004 §3.2, with install scripts off and integrity checks on, writing only below web/,
the npm cache and temporary clean copies. Set NPM_CONFIG_UPDATE_NOTIFIER=false. No other network use and no
browser download.

C-FS (from Chunk 1): write the files of task 04 §4, temporary directories, the npm cache and the handoff and
evidence location. Run loopback servers and the installed Google Chrome for tests. Stop only processes you
started. No player ID or recovery code in handoffs or saved evidence.
```

Chunk 0 needs only items 1 to 3; it changes no file and uses no network.

**Not verified:** the owner's messages themselves; the remote and CI; package versions, licences and the SHA of the action; the Go baseline; that Playwright can drive the installed Chrome; every build, test, lint and install (none was run). ADR 0002, tasks 02 and 03, plan 03, some roadmap plans and some code were read in part.

**The verdict needs a new check** when the PRD, ADR 0004, task 04, a rule or chunk of this plan, the package set, the API, its limits, codes or key lists, `ci.yml` or the executor skill changes. The changes that this plan itself schedules do not count.

**Meaning of the verdict:** a separately authorized `chunked-implementation` run may start. The verdict authorizes no edit, chunk, commit, push, merge or deployment.

**Verdict:** `PREFLIGHT_PASS`
