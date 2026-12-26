# ADR 0004 — Web App Shell: Toolchain, Package Rule, Browser Storage and Build Conventions

**Status:** **Approved by the product owner on 2026-12-24** ("I approved and accepted the documents"), together with the PRD amendment D-23 and D-24 and `docs/tasks/04-web-app-shell.md`, at rev 3 and after three independent reviews. The approval covers every item marked `PROPOSED` below, **the package set of §3.2 with its versions**, and the defaults P4-Q1 to P4-Q3 as written in §7. Approval alone authorizes no implementation: the single implementation plan, preflight and a separately authorized implementation come next. Labels such as `REPORTED`, "draft" and "uncommitted" below describe the time of writing. Review history: rev 1 had an independent draft review (2026-12-24: `DRAFT_SPEC_READY`, 11 non-blocking findings, P4-DR-01 to P4-DR-11); a second independent review of rev 2 on the same day found them resolved (`DRAFT_SPEC_READY`, 6 new non-blocking findings, P4-DR-12 to P4-DR-17). A third independent review of rev 3 found those resolved (`DRAFT_SPEC_READY`, one wording finding in the task contract, P4-DR-18).
**Date drafted:** 2026-12-24
**Revision:** rev 4 (2026-12-26): what the implementation review and its re-review measured with two tabs, in §3.7; the decision and the rules are unchanged. The owner agreed on 2026-12-26 ("I agree with the recommendation"); not independently reviewed as a document. Rev 3 (2026-12-24): answers to the second draft review, in §3.1, §3.7, §5 and Appendix A, and one correction by the author in §3.8 (entries are not addressed by position). Rev 2 (2026-12-24): answers to the first draft review, in §3.1, §3.2, §3.3, §3.5, §3.7, §3.11, §5, §7, §8 and Appendix A. Rev 1 (2026-12-24): first draft.
**Scope:** Engineering decisions that Phase 04 (web app shell) must fix and that Phases 05 and 07 inherit: the npm package rule and the exact package set, the toolchain, the Node version, the frontend directory, the frontend CI job, browser storage, handling of the player ID in the browser, development and test serving, and what the build guarantees to Phase 07. Nothing else.
**Sources (basis: commit `ecec320a908e8f89239c65e2cd3f4c6504055eb0`, branch `main`; PRD v0.2 with the **uncommitted** working-tree amendment D-23 and D-24):**
- `docs/prd.md` (SHA-256 in §10) — FR-01 to FR-03, FR-14, FR-15, SP-01 to SP-06, NFR-03 to NFR-07, Decisions D-01, D-05, D-06, D-08 to D-11, D-13, D-19 to D-24, "Accepted risks".
- `docs/adr/0001-backend-layout-toolchain-and-ci.md` §3.1 to §3.4, §5, §6; `docs/adr/0002-persistence-level-store-and-sqlite-driver.md` §3.2, §3.8, §5, §6; `docs/adr/0003-http-server-api-conventions-and-operations.md` §3.5 to §3.9, §6 (all approved).
- `docs/tasks/03-http-api.md` (approved, accepted and merged) and the code of `internal/api`.
- `docs/implementation-plan/00` and `04` to `07` (**PROPOSED** roadmap documents, not authority).
- The Phase 04 scope-readiness review, rounds 1 and 2 (working documents kept outside this repository), and the owner decisions given after round 1.
- Public package metadata and documentation, read on 2026-12-24 (Appendix A).
**Related task:** `docs/tasks/04-web-app-shell.md` (draft task contract, written in the same authoring unit).

Labels: `DOCUMENTED` (read from a source file at the basis commit, or from the public documentation listed in Appendix A), `OBSERVED` (seen in the repository, in registry metadata or by a read-only command on 2026-12-24), `REPORTED` (an owner decision relayed from a session message and not yet approved in a repository file), `INFERRED`, `PROPOSED`, `UNVERIFIED`. No package was installed or run, and no build, test or format command was executed, to write this draft.

---

## 1. Context

- **Phases 01 to 03 are accepted and merged.** The Go server offers the nine v1 endpoints and `/healthz`. There is no frontend, no `package.json`, no `levels/` directory and no Dockerfile. `OBSERVED` (`git ls-files`, 168 files).
- **Why a decision is needed now.** ADR 0001 §6 leaves the React build tool, styling and the frontend directory to Phase 04, and names the frontend CI job without specifying it. It has a rule for Go modules and for actions, and none for npm packages. Phase 05 builds the play screen on the same toolchain, and Phase 07 serves the build.
- **The player ID is the only credential** (PRD, API contract). Any script that runs on the page can read it from browser storage. The npm packages that reach the page are therefore the main exposure, and they are the reason for a strict package rule.
- **Owner decisions this ADR records** (`REPORTED`, 2026-12-24: "I accept the recommendations for DR-1, DR-2 and DR-3, including network look-ups for the ADR."). DR-1 and DR-2 are drafted in `docs/prd.md` as D-23 and D-24. DR-3 is recorded here, in §3.1.
- **Phase 04 scope-readiness.** Round 2 returned `SCOPE_READY` on `ecec320`, in the same session as round 1, so it is **not independent**. It means only "ready to write this ADR and the contract".

## 2. Approved decisions this ADR must respect

| Decision | Exact rule (including negative rules) | Source | Where honoured here |
| --- | --- | --- | --- |
| D-01 | The frontend framework is React | `prd.md` D-01 | §3.2, §3.3 |
| D-08 | The reference solution is never sent to the client | `prd.md` D-08 | §3.9 (the client neither asks for nor shows one) |
| D-09, D-24 | Up to 4 profiles per browser; at 4, "new player" and code entry are refused before the server is called; a profile must be deleted first | `prd.md` D-09, D-24 (draft) | §3.7 |
| D-11, FR-15 | One translation file; Bahasa Indonesia is the default; the browser remembers the last language used | `prd.md` D-11, FR-15 | §3.3, §3.7 |
| D-13 | CI is GitHub Actions | `prd.md` D-13 | §3.6 |
| D-19 | Nickname and avatar are keys; words come from the translation file and pictures from bundled art | `prd.md` D-19 | §3.3 |
| D-21, API contract | The player ID is the only credential; logs never carry it | `prd.md` D-21 | §3.8 |
| D-23 | The first visit shows the start screen; the first profile is created when the child taps Play; the start screen also offers recovery-code entry | `prd.md` D-23 (draft) | §3.7; the flow is in the task contract |
| SP-01 to SP-05 | No free text, no personal data, no third-party script or analytics, no external link | `prd.md` | §3.1, §3.9, §3.10 |
| NFR-03 | A 10-inch tablet and a laptop; current Chrome, Safari and Firefox; touch and mouse | `prd.md` NFR-03 | §3.3, §3.6 |
| NFR-06 | One image serves the API and the built frontend, so the origin is the same | `prd.md` NFR-06 | §3.9, §3.10 |
| ADR 0001 | One Go module at the root; `permissions: contents: read`; no secrets; actions pinned to a full SHA; any action beyond the approved ones is a Level 2 request | ADR 0001 §3.1, §3.4 | §3.5, §3.6 |
| ADR 0003 | Bearer only in the header; no CORS headers; no cookies; error codes, not prose | ADR 0003 §3.6, §3.9 | §3.8, §3.9 |

D-23 and D-24 are `REPORTED` until the owner approves the PRD amendment. No product rationale was recorded for DR-1 to DR-3 beyond the decisions themselves; the consequences listed here are the author's reasoning.

## 3. Decision (PROPOSED unless marked otherwise)

### 3.1 Package rule (DR-3)

**Decided by the owner (`REPORTED`):**

1. The npm packages are a **named set, approved in this ADR**.
2. Every version is exact. A lockfile is committed.
3. Install scripts are off.
4. Licences are permissive.
5. No package makes a network call at runtime.
6. `actions/setup-node`, pinned to a full commit SHA, is accepted.
7. **Anything outside the approved set, runtime or development, browser downloads included, is a new owner request (Level 2).**

**How the rule is applied (`PROPOSED`):**

- `package.json` has exact versions, with no `^`, `~`, range or tag. The approved set is §3.2: the nine direct packages **and** the names of everything they bring in.
- "Permissive" means MIT, ISC, BSD-2-Clause, BSD-3-Clause, Apache-2.0 or a choice that includes one of them. Any other licence, weak copyleft (MPL-2.0) and CC-BY included, is a Level 2 request.
- `web/.npmrc` holds `ignore-scripts=true`, `save-exact=true`, `engine-strict=true`, `audit=false` and `fund=false`. The install command is `npm ci --ignore-scripts`; the flag repeats the setting on purpose. With scripts off, `npm run <name>` still works, but `pre` and `post` scripts do not run (`DOCUMENTED`), so no command may depend on one.
- **First lockfile.** The implementer creates it once with scripts off and compares every name, version and licence in it with §3.2. It must hold **exactly** the versions of §3.2, brought-in packages included; each platform package has the exact version that its parent package requires. Because some packages accept a range, npm is told to ignore anything published after the look-up: `npm install --ignore-scripts --before=2026-12-24` (`DOCUMENTED`; every version of §3.2 was published before 2026-12-23, `OBSERVED`). Any difference in a name, a version or a licence stops the work (Level 2).
- **Later version changes** come back to the owner, security fixes included (§7, P4-Q3).
- `npx` of a package that is not in the lockfile is not allowed, because it downloads and runs code.

### 3.2 The package set (approved by the owner on 2026-12-24)

Facts are `OBSERVED` in the public registry on 2026-12-24 (Appendix A). "Brings in" counts required packages that are new to the set.

| Package | Exact version | Kind | Purpose | Licence | Brings in | Released |
| --- | --- | --- | --- | --- | --- | --- |
| `react` | 19.3.1 | runtime | UI library (D-01) | MIT | 0 | 2026-10-14 |
| `react-dom` | 19.3.1 | runtime | React in the browser | MIT | 1 | 2026-10-14 |
| `typescript` | 7.1.2 | development | Type check | Apache-2.0 | 0 | 2026-12-17 |
| `vite` | 7.3.8 | development | Development server, bundling, CSS modules, hashed assets, proxy | MIT | 10 | 2026-11-09 |
| `@biomejs/biome` | 2.6.12 | development | Lint and format in one tool | MIT OR Apache-2.0 | 0 | 2026-12-22 |
| `@playwright/test` | 1.66.1 | development | Browser tests | Apache-2.0 | 2 | 2026-12-17 |
| `@types/react` | 19.3.4 | development | Types | MIT | 1 | 2026-12-14 |
| `@types/react-dom` | 19.3.0 | development | Types | MIT | 0 | 2026-09-09 |
| `@types/node` | 26.6.12 | development | Types for test and configuration files | MIT | 1 | 2026-12-10 |

**Everything they bring in (15 required packages):** `scheduler` 0.28.0 (MIT; the only one that reaches the browser); `esbuild` 0.28.2, `rollup` 4.71.1, `@types/estree` 1.0.11, `postcss` 8.5.35, `nanoid` 3.3.20, `picomatch` 4.0.7, `tinyglobby` 0.2.17, `fdir` 6.5.0 (all MIT); `picocolors` 1.1.1 (ISC); `source-map-js` 1.3.0 (BSD-3-Clause); `playwright` 1.66.1, `playwright-core` 1.66.1 (Apache-2.0); `csstype` 3.2.4, `undici-types` 8.9.0 (MIT).

**Platform packages.** `typescript`, `rollup`, `esbuild` and `@biomejs/biome` ship their native program as optional packages, one for each platform: `@typescript/typescript-*`, `@rollup/rollup-*`, `@esbuild/*` and `@biomejs/cli-*`. With `fsevents` 2.3.3 (macOS only) they are 84 entries in the lockfile, of which four install on 64-bit Linux with glibc. All are MIT or Apache-2.0, alone or as a choice.

| Property of the set | Result |
| --- | --- |
| Total | 9 direct, 24 required, 84 optional platform packages |
| Reaches the browser | `react`, `react-dom`, `scheduler` only |
| Licences | MIT, Apache-2.0, ISC, BSD-3-Clause; none outside §3.1 |
| Install scripts | `esbuild` (`postinstall`) and `fsevents` (`install`, macOS). Neither is needed: with scripts off esbuild still gets its program from its platform package (`DOCUMENTED`) |
| Known vulnerabilities | The registry's advisory service returned none for the 108 names and versions |
| Age of the versions | On 2026-12-24 Biome was two days old; TypeScript, Playwright and Node 26.15.1 seven days; `rollup` nine. §5 states the risk |
| Maintenance | Every direct package had a release in the last four months. Vite 7 is the previous major: it receives "important fixes and security patches" for its latest minor, which is 7.3 (`DOCUMENTED`) |
| Runtime network use | None is known for the three browser packages. **`UNVERIFIED`** until the browser test that records every request has run (task contract V-16) |
| The set works together | **`UNVERIFIED`**: engine and peer ranges fit on paper; nothing was installed |

**Why so few:** three common packages are replaced by what is already there.

- **No React plugin for Vite.** esbuild, which Vite 7 contains, compiles JSX. The cost is that the page reloads fully after an edit in development.
- **No separate unit-test runner.** Node 26 runs TypeScript files directly (type stripping, stability 2, `DOCUMENTED`) and has `node:test`. It does not run `.tsx`, so logic sits in `.ts` files and screens are tested in a real browser.
- **No router, state library, translation library or component library.**

### 3.3 Toolchain

| Concern | Choice | Reason |
| --- | --- | --- |
| Language | TypeScript, `strict`, with `erasableSyntaxOnly` and `verbatimModuleSyntax` | Plan 04 proposes it; the two options keep files runnable by Node without a compiler |
| Build | Vite 7.3.8 | Plan 04 proposes Vite. Version 8 depends on `lightningcss` (MPL-2.0), which DR-3 excludes (§4) |
| Styling | CSS modules and one file of custom properties, both built into Vite | No package; no inline style element, which §3.9 needs |
| Routing | None. The current screen is React state, the URL stays `/`, and the app adds no history entry | An ID can never reach a URL; Phase 07 needs no fallback route. The cost: the browser's Back button leaves the app (task contract WR-W6) |
| State | React state and context | The shell has little shared state |
| Translations | **One** file, `web/src/translations.ts`: each key holds its `id` and `en` text side by side | FR-15 says one file. As a typed object, a missing language and a repeated key are type errors, which plain JSON would not give |
| Lint and format | Biome, with `noJsxLiterals` on and its `noStrings` option on | One package instead of 136 (§4); the rule reports hard-coded interface text in JSX, in strings and attributes too. It does not see text built in `.ts` files or a page title; review covers those |
| Type check | `tsc --noEmit` | Vite does not check types (`DOCUMENTED`) |
| Unit tests | `node --test` on `.test.ts` files | §3.2 |
| Browser tests | Playwright with the **installed Google Chrome** (`channel: 'chrome'`) | No browser download (§3.6) |
| Build target | Vite's default, `baseline-widely-available`: Chrome 107, Firefox 104, Safari 16 and later | Covers "current" browsers (NFR-03) with a margin |

**Art** is SVG files in the repository, bundled by Vite and shown as images. No icon font, web font or emoji stands in for bundled art (D-19).

### 3.4 Node version

- Node **26.15.1** (LTS "Lithium", supported until 2029-04-30) with its npm 11.21.3. `OBSERVED` in the Node release index; it is also the local version and is available to `actions/setup-node`.
- It is pinned in `web/.node-version`, which `setup-node` reads. `package.json` states the same in `engines`, and `engine-strict` refuses another major version.
- Raising the patch or minor version within Node 26 is Level 1. Another major version is reported to the owner.

### 3.5 Repository layout

```text
web/                    the frontend; everything for npm lives below it
  go.mod                marks the directory as another Go module; no Go file belongs here
  package.json  package-lock.json  .npmrc  .node-version
  index.html  vite.config.ts  tsconfig.json  biome.json  playwright.config.ts
  src/                  application, translations.ts, art
  tests/                browser tests and their helpers
  dist/                 build output, ignored by git
```

- **`web/go.mod`** is a two-line file (`module github.com/merizrizal/stepwise/web` and the `go` line). With it, `go list ./...` at the root skips `web/`, `node_modules` included (`OBSERVED` in a scratch module during the scope review); `go build`, `go vet` and `go test` use the same package patterns (`INFERRED`). `directionImportRows` in `internal/limit/direction_test.go` skips such a directory too (`OBSERVED`).
- **`gofmt -l .` is not covered by that.** It still walks `web/node_modules` (`OBSERVED` in the same scratch module). In CI nothing changes, because the Go job never installs npm packages. Locally, once `node_modules` exists, the format check is:

  ```text
  gofmt -l $(git ls-files -co --exclude-standard -- '*.go')
  ```

  It prints nothing when all Go files, tracked or new, are formatted.
- **`.gitignore`** gains `/web/node_modules/`, `/web/dist/`, `/web/test-results/`, `/web/playwright-report/` and `.env.*`. The existing `.env` line stays. The app reads no environment variable, because Vite writes every `VITE_` variable into the public bundle.
- **Consequence for Phase 07.** A Go `//go:embed` pattern cannot match files in another module (`DOCUMENTED`), so the server cannot embed `web/dist` directly. Phase 07 either serves a directory, or copies the build to a place inside the root module first.

### 3.6 Frontend CI job

A second job, `web`, in the existing `.github/workflows/ci.yml`. **The `go` job, the triggers and the top-level permissions stay as they are.**

- **Runner and permissions:** `ubuntu-24.04`, `contents: read`, no secrets, no artifacts, no cache, a time limit (Level 1: 15 minutes).
- **Actions:** the two approved ones at their present SHAs, and

  ```text
  actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0
  ```

  (released 2026-12-02; tag and SHA `OBSERVED` through the public GitHub API) with `node-version-file: web/.node-version` and `package-manager-cache: false`. The action's own default token is the read-only job token.
- **Steps, in `web/`:** `npm ci --ignore-scripts`; Biome in its CI mode; type check; unit tests, which include the translation and key checks; build; browser tests.
- **Browser tests in CI** run against the production build and a real Stepwise server, so the job also sets up Go. They use the Google Chrome that the runner image already has (158 in image 20261129, `OBSERVED`). **Nothing is downloaded except the npm packages, the Node version and the Go modules.**
- **Firefox and Safari are not automated.** Playwright cannot drive the installed Firefox or Safari; it needs its own patched builds, which are browser downloads (`DOCUMENTED`). A person checks both browsers (task contract V-18). §7, P4-Q2 offers the alternative.
- A green run on GitHub needs a push, which only the owner authorizes.

### 3.7 Browser storage

**Mechanism:** `localStorage`, with two keys. It is synchronous, so a read, change and write can happen without a pause between them. **That alone does not protect against another tab:** the HTML standard tells authors to assume that there is no locking (`DOCUMENTED`).

| Key | Value |
| --- | --- |
| `stepwise.profiles` | `{"version":1,"profiles":[{"id":"<32 hex>","mark":1,"pathway":"explorer"}]}`, in the order of adding; `mark` is the lowest number from 1 that no other entry has when the profile is added, and selects the picker's second cue; `pathway` is optional and is the last one opened |
| `stepwise.language` | `id` or `en`, the device default (D-11) |

- **Nothing else is stored,** except the backup copies described below and, for a moment, the test value of the availability check. No nickname, avatar, progress or recovery code. Two keys mean that a language change can never overwrite the profile list.
- **Format rules.** An entry whose ID is not 32 lowercase hexadecimal characters is not used, and a repeated ID counts once. A missing or repeated `mark` is given a free number.
- **Backup copies.** They exist so that a write never destroys an ID that this version of the app could not read.
  - *When.* The value cannot be read, has a newer version (see "Newer version" below), or holds an entry that is not used because of its ID. Before the list is next written, the raw text is copied, unchanged, to `stepwise.profiles.backup.<n>`, where `n` is the lowest free number from 1. An existing copy is never overwritten, so a second damaged value gets its own copy. A text that is already in a copy is not copied again.
  - *If the copy cannot be written,* the list is not written either. For a creation or a recovery the copy is made **before** the call, as part of the availability check, so no profile is created and no code is used up.
  - *Use.* The app never restores from a copy by itself and has no screen for it. It is there for a person who helps, or for a later version of the app. It is never sent anywhere.
  - *Removal.* When an ID leaves the list by a confirmed action (task contract WR-K6), every occurrence of that ID in every copy is replaced by 32 zeros; the rest of the copy stays, because it can hold another profile's ID. An ID that was itself damaged cannot be recognised and stays in the copy.
- **Newer version.** An older app, for example in a tab that was opened before an update, can meet a list with a higher `version`. Entries with a valid ID are used, so the profiles can be seen and opened. The app then writes nothing on its own: the last pathway and a repaired `mark` are not saved. Before a creation, a recovery, a delete or the removal of a card it makes no call and asks for a reload, which normally brings the newer app. If the child chooses to go on instead, the raw text is copied first and the list is written in the app's own version with the usable entries. Phase 04 defines version 1 only, so this case can first occur after a later change.
- **Availability check.** Before a profile is created or recovered, the app makes a backup copy if one is due, then writes, reads back and removes a test value. If that fails, no call is made (task contract WR-K3).
- **Several tabs.** The list is read from storage again before every decision and every write; a copy in memory is never written back. The picker follows the `storage` event. Where the Web Locks API exists, there are two locks:
  - the **write lock**: every read, change and write of the list or of a backup copy runs under it, whatever the reason (adding, deleting, removing a card, last pathway, repair of a `mark`). It is never held during a call to the server;
  - the **add lock**: one creation or recovery holds it from the check for space to the write, so that two tabs cannot both fill the last place. The write inside it takes the write lock as well, always in this order. Deleting and opening a profile do not wait for the add lock.
- **Limits of the locks.** They put the writes of this app in order. No standard found promises that a tab sees another tab's last write as soon as it gets the lock, and Chromium keeps a copy of the storage in each process (`OBSERVED` in its source by the second draft review). **A window can therefore remain with locks too, and a lost change was seen.** The implementation review of 2026-12-26 ran the rounds of `web/tests/storage.spec.ts` with locks 8 times in Chrome; in them two tabs are made to add, delete and switch the pathway at the same moment. When each round had ended, 5 of 96 pathway choices were not stored, 0 of 96 returned IDs were lost and 0 of 96 removals were undone (`OBSERVED`). 100 earlier repetitions of the same rounds with locks lost no ID either, but 2 removals were undone and 18 pathway choices were not stored (`REPORTED` by the implementation). An undone removal brings the card back, marked by its 401. The rounds force the same moment, so they do not show how often this happens in normal use, and they show neither the cause nor that an ID cannot be lost. The owner confirmed on 2026-12-26, with all these figures, that the remaining risk stays accepted.
- **Check after storing a new ID.** With or without locks, for a short time after it has stored a new ID (Level 1: 5 s) the tab reads the list again on each `storage` event and once at the end. If the ID is missing, it adds the ID again, with the same `mark` if that is still free, unless this tab itself removed it by a confirmed action. If another tab deleted that profile in just this time, the card comes back and is marked by its 401 (task contract WR-P5); nothing else is affected.
- **Web Locks and `navigator.storage.persist()` exist only in a secure context** (`DOCUMENTED`): HTTPS or localhost. On `http://` with a network address, which a school might use, the app must work without them. Two tabs can then still both add a profile; an ID that the server returned is kept even if the list then holds more than 4, until profiles are deleted. **Without locks the window** in which two tabs write in the same instant and one change is lost, which can be a new ID, **is larger**: in 8 runs of the same rounds without locks, 38 of 96 removals were undone, 16 of 96 pathway choices were not stored and 0 of 96 returned IDs were lost (`OBSERVED`, implementation review). In normal use it is expected to be small, which was not measured. §5 lists it.
- **Persistence.** After the first profile is stored, the app asks for persistent storage where the browser offers it, and ignores the answer.
- **Remaining risk.** Safari deletes script-written storage of a site that had no interaction for seven days of browser use, when its cross-site tracking prevention is on (`DOCUMENTED`). A child who returns after a holiday can find an empty start screen. Only a recovery code written down earlier restores the profile. The app cannot prevent this; §5 lists it.

### 3.8 Handling of the player ID

- The ID travels only in the `Authorization` header of a same-origin request. It is never in a URL, a route, a history entry, a page title, an element or attribute, a message, an error object or console output.
- One module reads and writes the stored list, and one module adds the header. No other code handles the ID; screens use a handle that this module gives to each entry. The handle is valid only while the page is open and never points to another profile after the list has changed, as a position in the list could.
- The production build writes nothing to the console. No source map is published.
- Requests use `credentials: 'omit'`, `cache: 'no-store'` and `redirect: 'error'`.
- A recovery code is held in memory only while its screen is open.

### 3.9 Build guarantees and what Phase 07 must serve

**The build guarantees:**

1. All requests go to the same origin, with fixed paths: `/api/v1/…`, `/healthz` and `/assets/…`. The app is served at the root (`base: '/'`).
2. `index.html` holds no inline script and no inline style. No asset is inlined as a `data:` address (`assetsInlineLimit: 0`).
3. The app therefore works under this policy, and the browser tests run with it:

   ```text
   default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self';
   connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'
   ```

4. There are no deep links. The only page is `/`, and an unknown path may keep its JSON 404.
5. Files below `/assets/` have a content hash in their name.

**Phase 07 must provide (named here, not specified):**

- serving `/` and `/assets/` from the same origin as the API, with the policy above;
- `index.html` revalidated on every load, and hashed assets cached for a long time;
- a correct content type for each file. **Today the API handler sets `application/json` and `no-store` on every response, and answers unknown paths with a JSON 404** (`internal/api/server.go`, `respond.go`, `OBSERVED`), so static files need a place outside that handler or a change to it. That is accepted code, so the choice belongs to the Phase 07 specification;
- the licence notices of the three packages that reach the browser;
- HTTPS where the app is not opened on localhost (§3.7).

### 3.10 Development and test serving

- **Development:** the Vite server on localhost, with a proxy for `/api/v1` and `/healthz` to a locally started `stepwiseserver`. The browser sees one origin, so the server still needs no CORS headers.
- **All proxied traffic shares one address** and therefore one set of limits: 60 profile creations and then one a minute, and 30 recoveries and then three a minute, until the server restarts (`internal/limit/limiters.go`, `OBSERVED`).
- **Browser tests:** Vite's preview server serves the production build with the same proxy and with the policy of §3.9 as a response header. Each test worker starts its own preview server and its own Stepwise server, on ports of their own and with a temporary database, so the limits of one worker do not affect another.
- Neither server is used in production.

### 3.11 Amendments to ADR 0001 (effective when this ADR is approved)

| ADR 0001 text | Amendment |
| --- | --- |
| §3.1 later phases live in "the same repository and the same Go module" | `web/` stays in the same repository but is marked as another Go module, without Go code, by `web/go.mod` (§3.5). ADR 0001 §5 leaves this to Phase 04. One Docker build can still produce one image (NFR-06) |
| §3.4 "Actions: only `actions/checkout` and `actions/setup-go`" | `actions/setup-node` is added, at the SHA of §3.6. Every other action stays a Level 2 request |
| §3.4 job table, "Phase 04 (later)" row | Specified by §3.6 |
| §3.3 "Any third-party Go module, in any phase, is a Level 2 request" | Unchanged. npm packages get their own rule, §3.1 |
| §3.2 format check `gofmt -l .` | Unchanged in CI. Locally, use the command of §3.5 once `web/node_modules` exists |
| §5 "Frontend inside the Go module tree" | Settled by `web/go.mod` (§3.5) |

ADR 0001 itself is not edited, as ADR 0002 §3.2 did it.

## 4. Alternatives considered

| Alternative | Status | Reason not proposed |
| --- | --- | --- |
| Vite 8.4.5, the current major | Unapproved (Level 2) | Requires `lightningcss` 1.33.0, licence MPL-2.0 (`OBSERVED`). It is a build tool and does not reach the browser, so the owner could accept it, but DR-3 says permissive |
| ESLint with `typescript-eslint` and the React hooks plugin | Not proposed | 136 packages besides TypeScript, one of them CC-BY-4.0; `typescript-eslint` 8.77.0 accepts TypeScript below 6.1 only (`OBSERVED`) |
| Vitest, jsdom, Testing Library | Not proposed | Vitest adds 19 required packages to Vite's 11, and jsdom and Testing Library more, for a simulated page. Real browser tests are needed anyway |
| `@vitejs/plugin-react` | Not proposed | The current version needs Vite 8; its gain is in development only |
| Playwright's own Chromium, Firefox and WebKit | Owner option, P4-Q2 | A browser download, outside DR-3 unless approved |
| A router with a URL for each screen | Rejected (Level 1) | Needs a fallback route in Phase 07 and gives a place where an ID could leak |
| i18next or another translation library | Rejected (Level 1) | Two languages and short fixed texts; a typed object is enough |
| Tailwind or a component library | Rejected (Level 1) | More packages for few screens; Tailwind's own tooling was not looked up |
| JSON translation file, or one file for each language | Rejected (Level 1) | FR-15 says one file; JSON hides a repeated key |
| IndexedDB or a cookie for the IDs | Rejected | IndexedDB is asynchronous for no gain and is deleted by the same Safari rule; ADR 0003 allows no cookies |
| Frontend outside the Go module tree, or an underscore directory | Rejected (Level 1) | ADR 0001 §3.1 expects a top-level directory in the same repository; `_web` hides it from Go but is an odd name |

## 5. Consequences, risks and compatibility

- **Positive:** three packages reach the browser; no install script runs; no browser is downloaded; the ID has one reader and no route to a URL; the build is ready for a strict policy.
- **Loss of a profile stays the largest risk.** The stored ID is the only credential. Storage can be cleared by a person, a private window or the browser (§3.7). The app makes "show code" easy to find and never drops an ID by itself; it cannot do more without accounts.
- **Two tabs at the same instant.** Two tabs that write in the same instant can lose one change, which can be a new ID (§3.7). Without HTTPS there are no locks and this is more likely; HTTPS in Phase 07 makes it much less likely but does not exclude it. The check after storing a new ID repairs most such cases, not one in which the page is closed at once.
- **Leftover data in a backup copy.** A copy made from damaged data can keep part of an ID that nobody can recognise any more (§3.7). It never leaves the browser.
- **Some versions are very new** (§3.2). A fault or a manipulated release is often found in the first days or weeks, and the advisory service can only report what is known. ADR 0002 told the owner about the same kind of risk for the SQLite driver. Install scripts are off and the lockfile fixes the content, but the tools still run on developer machines and in CI. Older versions are possible and need a new look-up.
- **Vite 7 will leave support.** After the next major version it receives security patches only, and later none. Moving to version 8 needs the MPL-2.0 decision.
- **Chrome is the only automated browser.** A fault that only Firefox or Safari shows is found by a person, later.
- **Pinned versions do not update themselves.** The owner updates on purpose. No update bot is proposed, because it would need write permission (ADR 0001 §5).
- **Native programs without scripts.** `typescript`, `rollup`, `esbuild` and Biome run compiled programs from the registry on developer machines and in CI. The lockfile's integrity hashes fix what is installed; they do not prove what it does.
- **CI has more to do:** a second job of some minutes, which needs both Node and Go.
- **Compatibility:** nothing is migrated. The accepted Go code, `go.mod` and `go.sum` do not change.

## 6. What this ADR deliberately does not decide

- The board, editor, trace playback, drag and drop and code preview: Phase 05. A drag-and-drop package is a new Level 2 request; plan 05's dnd-kit is not approved by this ADR.
- Level titles and hint texts: Phase 06.
- Static file serving, Dockerfile, TLS, reverse proxy, hosting, and whether the build is embedded or served from a directory: Phase 07.
- The flows and rules of the shell: `docs/tasks/04-web-app-shell.md`.
- Any change to the API, its limits or any accepted Go code.

## 7. Open questions / required approvals

**Approvals requested (owner):** this ADR as a whole, **the package set of §3.2 with its versions**, the PRD amendment (D-23, D-24 and the wording hunks), and the task contract.

**Confirmations with a proposed default (none blocks the drafts):**

| ID | Question | Proposed default | Effect of the other choice |
| --- | --- | --- | --- |
| P4-Q1 | Is the set of §3.2 approved, with Vite 7 instead of 8, although some versions are only days old (§5)? | Yes | Vite 8 needs an exception for MPL-2.0. Older versions need a new look-up and a changed §3.2 |
| P4-Q2 | May CI and developers also download Playwright's Firefox and WebKit builds? | No; a person checks Firefox and Safari | Yes gives automatic checks close to Firefox and Safari, for several hundred megabytes from Playwright's download server and system libraries on the runner. It would not replace a check on a real Safari |
| P4-Q3 | Who decides on a new version of an approved package? | The owner, each time | A standing permission for patch versions with the same names and licences would speed up security fixes |

**Answer (2026-12-24):** the owner approved the documents with the proposed defaults of P4-Q1 to P4-Q3.

The product questions P4-Q4 to P4-Q7 are in the task contract §12.

**Level 2 matters:** a package, version or licence outside §3.2; a browser download; any other action, secret, write permission or artifact; a change to accepted Go code, the API or its limits; a PRD change beyond the drafted hunks; a runtime call to another origin.

## 8. Known source discrepancies (reported, not edited)

- Plan `04` line 16 ("device language") and line 83 ("one translation file per language") deviate from FR-15 and D-11. The PRD governs: Bahasa Indonesia first, then the last language used, and one file.
- Plan `04` line 103 ("automatically on first visit") is superseded by D-23. Lines 5, 6 and §04.8 do not mention SP-04, D-19, D-20, D-22, NFR-05 or NFR-06.
- Plan `05` line 43 proposes dnd-kit; it is not in the set of §3.2.
- `README.md` lines 7, 57, 76 and 79, and plan `00` lines 8, 10, 72 and 162, are out of date. Not material to Phase 04.
- Plan `00` line 80 ("created on first visit") is superseded by D-23, like plan `04` line 103.
- Accepting Q5 of ADR 0003 (the peer address only) means that a reverse proxy puts every child behind one address. The shell then meets `rate_limited` far more often. Still open for Phase 07.

## 9. Traceability and related documents

| Source | Used for |
| --- | --- |
| `prd.md` D-01, NFR-03 | §3.2, §3.3 |
| `prd.md` FR-01 to FR-03, D-09, D-23, D-24 | §3.7 |
| `prd.md` FR-15, D-11, D-19 | §3.3, §3.7 |
| `prd.md` SP-01 to SP-05, D-21 | §3.1, §3.8, §3.9 |
| `prd.md` NFR-06, NFR-07, D-13 | §3.6, §3.9 |
| ADR 0001 §3.1 to §3.4, §5; ADR 0002 §3.2 | §3.5, §3.6, §3.11 |
| ADR 0003 §3.6, §3.7, §3.9 | §3.8 to §3.10 |
| Scope-readiness findings P4-R1-03, P4-R1-05, P4-R1-13, P4-R1-14, P4-R2-01, P4-R2-02 | §3.1, §3.2, §3.5, §3.7, §3.9 |
| `docs/tasks/04-web-app-shell.md` | the contract that uses these conventions |

## 10. Source identity

Drafted against commit `ecec320a908e8f89239c65e2cd3f4c6504055eb0` on branch `main`, tree `7c15e14f8f1b58e6fdb999e807cb31e373134cbd`, which pins every tracked file. The only tracked change at drafting is the PRD amendment. Checked with plain `sha256sum -c` on 2026-12-24 (44 of 44 OK before any edit). The PRD line below is the amended working-tree file, not committed; if the draft changes before approval, this line changes with it.

```text
73311939f40eaaf90102dfa9011b80d9349c2575e1515d325e2cb190f1504b81  docs/prd.md   (working tree, with D-23 and D-24; not committed)
bec15416dece9d04442c01f5388aa754b04e3a7092fb7c703f4df03b03badeb4  docs/implementation-plan/04-web-app-shell.md
529d3c15866e3dea5766cfffd4daca2ce01e3e47c8a601fb32821160ec7ed9aa  docs/adr/0001-backend-layout-toolchain-and-ci.md
2ba244e8b01ace44e021020cd570f43de4f5b20290b7f54ad75bb269f3f67691  docs/adr/0002-persistence-level-store-and-sqlite-driver.md
58d5a36d7c0b228e4f64581e656cf14ffe3f8dbd5bb0e86b88a64cee56ea38ba  docs/adr/0003-http-server-api-conventions-and-operations.md
feeb691478fbbff0acd01ccacaeff54ed6e3ddebfd02047ae1cf55435b0ce7f1  docs/tasks/03-http-api.md
825438e1b831983d8ce72f34260e9e6de9101b4b048cf16c2537fb132a1edef4  .github/workflows/ci.yml
f30dcda4362cadcadfa8594088a194f09ff2383aa0197d763ebd8b92f2432ae3  .gitignore
f07aaa2aac46742cd29a7874a89b9705990096bf47ed602bba9177dc67b644ce  internal/api/server.go
008b80b62ed918b4d672ca407781f656f54671a75c30d9a31fbf6f3915975543  internal/api/limits.go
405197623d26f74df803ec4460a084c1eca92a5f56128ba8fcfe55655810e9dc  internal/limit/limiters.go
```

## Appendix A — Look-up evidence (2026-12-24, read-only, nothing installed)

| Fact | Source |
| --- | --- |
| Versions, licences, dependencies, engine ranges, scripts, release dates | `registry.npmjs.org`, the metadata of each package version. The tree was resolved from this metadata by a script outside the repository; npm's own result can differ, so the first lockfile is compared with §3.2 |
| Advisories: none for the 108 names and versions of §3.2 | `registry.npmjs.org`, bulk advisory service |
| `lightningcss` 1.33.0 is MPL-2.0 and a required package of `vite` 8.4.5 | `registry.npmjs.org` |
| `typescript-eslint` 8.77.0 requires TypeScript `>=4.8.4 <6.1.0` | `registry.npmjs.org` |
| Vite's support policy; build target, asset inlining, proxy, preview headers; no type check | Vite documentation: `docs/releases.md` on the main branch, the rest at tag `v7.3.8` |
| esbuild works with `--ignore-scripts` as long as optional packages are installed | esbuild documentation, "Additional npm flags" |
| Type stripping is stable; no `.tsx`; file extensions required | Node.js 26 documentation, "Modules: TypeScript" |
| Node 26.15.1, npm 11.21.3, LTS dates | `nodejs.org` release index; Node release schedule |
| Node 26.15.1 is available to the action | `actions/node-versions` manifest |
| `actions/setup-node` v7.2.0, SHA, inputs, MIT licence | public GitHub API and the action's files at that tag |
| Chrome 158, Firefox 161 and Node 22.23.5 on `ubuntu-24.04`, image 20261129.29.1 | `actions/runner-images`, Ubuntu 24.04 readme |
| Installed Chrome is supported; installed Firefox and Safari are not | Playwright documentation at tag `v1.66.1`, "Browsers" |
| `noJsxLiterals` (since 2.2.4) and its options; the two React hook rules are on by default | Biome documentation |
| `ignore-scripts` and `npm run`; `--before` | npm 11 documentation, "Config", and the option definitions at tag `v11.21.3` |
| No locking between tabs may be assumed for `localStorage` | HTML standard, "Web storage" (read by the first draft review) |
| Chromium keeps a copy of `localStorage` in each process and learns of other changes later | Chromium source, `cached_storage_area.h` (read by the second draft review) |
| Safari's seven-day deletion; Web Locks and `persist()` need a secure context; `localStorage` errors; the `storage` event | MDN Web Docs; WebKit blog, "Updates to Storage Policy" |
| `//go:embed` and other modules | `go doc embed`, go1.27.5 |

**Not confirmed (`UNVERIFIED`):** that the packages work together; their behaviour at runtime, network use included; the size of the browser downloads of P4-Q2; a green run on GitHub.
