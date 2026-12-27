# Task 04 — Web App Shell (Start Screen, Profiles, Recovery, Languages, Pathways, Level Map, Settings)

**Status:** **Approved by the product owner on 2026-12-24** ("I approved and accepted the documents"), together with the PRD amendment D-23 and D-24 and ADR 0004, at rev 4 and after three independent reviews. The approval covers every item marked `PROPOSED` or `PROPOSED (Level 1)` and the defaults P4-Q1 to P4-Q7 as written in §12. Labels such as `REPORTED`, "draft" and "uncommitted" below describe the time of writing. Review history: rev 1 had an independent draft review (2026-12-24: `DRAFT_SPEC_READY`, 11 non-blocking findings); a second independent review of rev 2 on the same day found them resolved (`DRAFT_SPEC_READY`, 6 new non-blocking findings). A third review found those resolved in rev 3 (`DRAFT_SPEC_READY`, 1 new non-blocking wording finding, P4-DR-18). Rev 4 makes only that correction, in the reviewer's wording, and has not been reviewed separately. Gates before implementation preflight (`REQUIRED_BEFORE_PREFLIGHT`): the PRD amendment D-23 and D-24, ADR 0004 **including its package set**, and this contract approved and committed; the owner's answers to P4-Q1 to P4-Q7 (§12) or an explicit decision to accept the proposed defaults. Approval alone authorizes no implementation: a commit comes first, then a single implementation plan, then preflight, then a separately authorized implementation.
**Revision:** rev 6 (2026-12-26): the owner postpones V-18 and V-19 (§9, §11, §12: P4-Q5); no rule changes. Rev 5 (2026-12-26): answers to the implementation review and its re-review. A language chosen while a player is being created wins (WR-S4, WR-L4); the window of WR-K2 is no longer called very small; V-11 has the case; §12 has two accepted limits and the confirmed risk. The owner approved the new wording of WR-S4, WR-L4 and WR-K2 ("Yes, I approve") and agreed to the rest ("I agree with the recommendation") on 2026-12-26; not independently reviewed as a document. Rev 4 (2026-12-24): wording of WR-W5, V-13 and one row of §7 (P4-DR-18, Appendix D). Rev 3 (2026-12-24): answers to the second draft review (Appendix D). Rev 2 (2026-12-24): answers to the first draft review (Appendix C). Rev 1 (2026-12-24): first draft.
**Delivery:** Phase 04 of the proposed roadmap (`docs/implementation-plan/04-web-app-shell.md`). This bounded capability only.
**Product source:** Stepwise — MVP PRD v0.2 (`docs/prd.md`), including the **uncommitted** working-tree amendment D-23 and D-24 (hash in §12).
**Scope verdict in force:** Phase 04 `SCOPE_READY` (scope-readiness review, round 2, 2026-12-24), bound to commit `ecec320a908e8f89239c65e2cd3f4c6504055eb0`. Round 2 ran in the same session as round 1, so it is **not independent**. It authorizes only the writing of this contract, ADR 0004 and the PRD amendment. It is not a draft review and not an approval.
**Architecture:** `docs/adr/0001-backend-layout-toolchain-and-ci.md`, `docs/adr/0002-persistence-level-store-and-sqlite-driver.md` and `docs/adr/0003-http-server-api-conventions-and-operations.md` (all approved) and `docs/adr/0004-web-app-shell-toolchain-and-browser-conventions.md` (approved together with this contract on 2026-12-24).
**Required previous work:** Phases 01, 02 and 03 (accepted and merged at the basis commit).

Labels: `DOCUMENTED`, `OBSERVED`, `REPORTED` (an owner decision relayed from a session message, not yet approved in a repository file), `INFERRED`, `PROPOSED (Level 1)` (this contract's engineering choice, approved with it), `UNVERIFIED`. Rule IDs `WR-…` are introduced by this contract so that the verification matrix is traceable; they are not PRD identifiers. Nothing in this document was run: no package was installed and no build, test or format command was executed to write it.

---

## 1. Objective and observable outcomes

A React web app that takes a child from opening the page to a level map, without sign-up, in Bahasa Indonesia or English:

```text
first visit  -> start screen -> Play -> profile created -> choose pathway -> level map
later visits -> start screen -> pick a profile          -> choose pathway -> level map
another device -> start screen -> enter recovery code   -> choose pathway -> the same level map
level map -> settings: language, show code, enter code, delete profile
```

Observable results when done:

1. A first visit creates nothing until the child taps Play. One tap creates one profile (D-23).
2. Up to 4 profiles per browser, told apart without reading. A full browser refuses "new player" and code entry without calling the server (D-09, D-24).
3. A recovery code entered in a second browser opens the same profile and level map (FR-03).
4. Every text exists in both languages, in one file; the language follows the profile (FR-15, D-11).
5. The level map shows solved, current and locked levels and earned stars, without relying on colour (FR-14, NFR-04).
6. Deleting a profile removes it from the server and the browser; deleting the last one returns the app to the first-visit screen (SP-06).
7. No text field, no external request, no external link, and the player ID nowhere but in the browser's storage and the request header (SP-01 to SP-05, D-21).

## 2. Prerequisites and accepted interfaces

- **Baseline:** commit `ecec320a908e8f89239c65e2cd3f4c6504055eb0`, branch `main`, clean tree (`OBSERVED`). Earlier evidence, not re-run here (`REPORTED`): 2089 tests pass, 0 fail, 2 skipped; the race run is clean. CI on this commit is `UNVERIFIED`.
- **API used by the shell** (`internal/api`, `OBSERVED`):

  | Call | Bearer | Success | Refusals the shell must handle |
  | --- | --- | --- | --- |
  | `POST /api/v1/players`, body `{"language"}` | no | `201` `{"player_id","nickname","avatar","recovery_code"}` | `429 rate_limited` with `limit` `profile_create_ip` |
  | `POST /api/v1/players/recover`, body `{"code"}` | no | `200` `{"player_id"}` only | `404 recovery_failed`; `429 rate_limited` with `limit` `recovery_ip`; `429 recovery_blocked` |
  | `GET /api/v1/players/me` | yes | `200` `{"nickname","avatar","language"}` | `401 unauthorized` |
  | `PATCH /api/v1/players/me`, body `{"language"}` | yes | `200`, the same object | `401 unauthorized` |
  | `POST /api/v1/players/me/recovery-code`, no body | yes | `200` `{"recovery_code"}` | `401 unauthorized` |
  | `DELETE /api/v1/players/me` | yes | `204` | `401 unauthorized` |
  | `GET /api/v1/pathways/{pathway}/levels` | yes | `200` `{"pathway","levels":[{"id","version","position","state","star","best_blocks"}]}` | `401 unauthorized` |
  | `GET /healthz` | no | `200` `{"status":"ok"}` | `503` |

  Every call can also end in `500 internal_error`, no answer at all, or an answer that is not from the API. Errors are `{"error":{"code",…}}`. Both 429 codes carry `Retry-After` in whole seconds. A request with a body needs `Content-Type: application/json`.
- **What the API tells and does not tell** (`OBSERVED`): the creation answer has no language; a recovery uses the code up even if the answer never arrives; a deleted and an unknown ID give the same 401; a profile does not reveal its ID or whether a code is pending; the level list does not say whether a level has a star target; `levels` is `[]` for an empty pathway; several levels can be `current`; an open level can be `locked` again after an import (task 03 HR-U1).
- **Key lists:** 32 nickname and 16 avatar keys in `internal/store/keys.go`, unexported. A stored key is never renamed or removed.
- **Limits** (`internal/limit/limiters.go`): creation 60 at once, then 1 a minute per address; recovery 30 at once, then 3 a minute per address. No option of the server command changes them.
- **Preserved without change:** every Go file, `go.mod`, `go.sum`, the `go` job of `.github/workflows/ci.yml`, `.gitattributes`, ADRs 0001 to 0003 and tasks 01 to 03.
- **Consumers (not built here):** Phase 05 (play screen, opened through WR-M6), Phase 06 (texts, levels), Phase 07 (serving, final device and privacy checks).

## 3. Authoritative product rules and the rules this contract fixes

Approved product rules are quoted with their PRD IDs. Rules fixed here are `PROPOSED (Level 1)` unless a source is cited. D-23 and D-24 are `REPORTED` until the owner approves the PRD amendment. Appendix B is the decision-fidelity table.

"Refused before a call" means that the browser sends no request at all. "Picture" means bundled art or an icon with a meaning, not decoration.

### 3.1 Packages, layout and build (ADR 0004 §3.1 to §3.6, §3.9)

- **WR-D1 Approved set only.** `package.json` and the lockfile hold only what ADR 0004 §3.2 names, at exactly the versions named there, brought-in packages included. Anything else, another version and browser downloads included, is Level 2 (DR-3).
- **WR-D2 Install without scripts.** `npm ci --ignore-scripts` works, and no command relies on a `pre` or `post` script.
- **WR-D3 Go stays unaffected.** With `web/node_modules` present, `go build ./...`, `go vet ./...`, `go test ./...` and `go mod verify` give the same result as before, and the format check of ADR 0004 §3.5 prints nothing. No Go file changes.
- **WR-D4 CI.** A separate `web` job as ADR 0004 §3.6. The `go` job, triggers and permissions do not change.
- **WR-D5 Build output.** As ADR 0004 §3.9: same origin, no inline script or style, no `data:` asset, hashed file names, no source map, usable under the stated policy.

### 3.2 First visit and creation (FR-01, D-23, D-11)

- **WR-S1 First visit.** With no stored profile the app shows the start screen: Play, recovery-code entry and the language switch. **Opening or reloading the page creates nothing** and sends no creation request.
- **WR-S2 Play.** The tap creates the profile with no further question and leads to the pathway choice. There is no sign-up step (D-23).
- **WR-S3 One tap, one creation.** While a creation runs, Play and "new player" do nothing more, however often they are tapped. A creation is never started by rendering, reloading or a timer.
- **WR-S4 Language sent.** The body carries the language the app shows at that moment (FR-15). If the child has chosen another language by the time the new profile opens from this creation, the profile opens in that language, which is then saved with it as in WR-L6. This does not apply when the child has left the screen, or when the ID could not be stored at first (WR-K4).
- **WR-S5 The creation code is not used.** The `recovery_code` of the creation answer is neither stored nor shown, because FR-03 shows codes from settings and "show code" makes a new one (D-05). It is dropped at once.
- **WR-S6 Creation fails.** After a timeout, a network failure, a 5xx or an unexpected answer the app says that it did not work and offers Play again. It never repeats the call by itself. A profile that the server may have created stays there without an owner; nothing is lost to the child.
- **WR-S7 Creation limit.** On `429` with `profile_create_ip` the app says to try later and enables the button again when `Retry-After` has passed. Stored profiles stay usable.
- **WR-S8 New player.** With 1 to 3 stored profiles the start screen offers "new player", which follows WR-S2 to WR-S7.

### 3.3 Profile picker (FR-02, D-09, D-19, D-20)

- **WR-P1 Entries.** The start screen shows one card for each stored profile, in stored order, with its avatar picture and nickname word. The keys come from `GET /api/v1/players/me`, one call for each. No text entry is needed.
- **WR-P2 A second visual cue.** Each card also has a cue that does not depend on the avatar, on reading or on colour alone, for example a shape with a number of dots. It is chosen by the `mark` stored with the profile (ADR 0004 §3.7), so it stays the same on this browser when another profile is removed, and two cards never share it. The same cue appears next to the avatar on the other screens of that profile. On another device the same profile can have another cue.
- **WR-P3 Opening.** One tap on a card opens that profile, switches the app to its language (WR-L4) and leads to the pathway choice.
- **WR-P4 Profile cannot be read now.** On no answer, a 5xx or any answer other than 401, the card stays, shows a neutral picture and its cue, and offers another try. The ID is kept.
- **WR-P5 Profile unknown to the server (401).** The card stays and shows that this player cannot be found. The ID is **never removed automatically**. The child or adult may remove the card after a confirmation that says what it means. This is not the "remove from this device" that D-24 leaves out, because the server has no such profile. `PROPOSED`, P4-Q4. The same applies when a 401 arrives on any later screen of the profile that is open: the app returns to the picker and marks the card. A 401 for a profile that is no longer open only marks its card (WR-C8).
- **WR-P6 Unknown keys.** A nickname or avatar key that the app does not know shows a neutral word or picture and changes nothing else.
- **WR-P7 Shared device.** Any stored profile can be opened by anyone (accepted risk, D-09). The app adds no lock and does not suggest that there is one.

### 3.4 Full browser (D-24)

- **WR-F1 Refusal.** With 4 or more stored profiles, "new player" and recovery-code entry, from the start screen and from settings, are **refused before any call**. The list is read from storage at the moment of the tap.
- **WR-F2 Explanation.** The app explains, with a picture, that the browser is full and that a profile must be deleted first, and leads back to the picker. Deleting is done in the settings of the chosen profile. The app deletes and replaces nothing by itself.
- **WR-F3 Side effect.** On a full browser a code is refused **even if it belongs to a profile already stored there**, because the app cannot know that without using the code up. The code stays valid.
- **WR-F4 A returned ID is never thrown away.** If another tab filled the list during a call, the ID that the server returned is still stored, even if the list then holds more than 4. This is the one case in which the limit of FR-02 is exceeded, and it lasts until profiles are deleted. All cards are shown, and WR-F1 applies until fewer than 4 are left.
- **WR-F5 Cards that count.** A card of WR-P5 counts as stored until it is removed.

### 3.5 Recovery-code entry (FR-03, D-06, D-22, D-23, SP-01)

- **WR-R1 Where.** From the start screen, on a first visit too, and from settings (D-23).
- **WR-R2 Keypad.** Entry uses a fixed on-screen keypad with the 32 characters of the Crockford Base32 alphabet (0 to 9 and A to Z without I, L, O and U), a delete key, a send key and six places. **There is no text field**, so nothing can be pasted or typed (SP-01). **The look-alikes of D-06 are shown:** the 0 key also shows a small O, and the 1 key a small I and L, so a child who reads a handwritten 0 as O finds the key. The accessible names say the same. These keys enter 0 and 1; the server's own reading of O, I and L does not change.
- **WR-R3 Only complete codes.** The send key works only with six characters, and the child taps it. Nothing is sent before that, and nothing is sent automatically at the sixth character.
- **WR-R4 Checks before sending.** In this order: fewer than 4 stored profiles (WR-F1), storage works (WR-K3). If either fails, no call is made and the code stays unused.
- **WR-R5 Never repeated automatically.** One tap is one request. The send key does nothing while a request runs.
- **WR-R6 Success.** The ID is stored first; then the profile is read and opened, unless the child has left code entry (WR-C8). If that read fails, the stored card is shown as in WR-P4.
- **WR-R7 Already stored.** If the ID is already in the list, that profile is opened and no second entry is made. The code is then used up.
- **WR-R8 Refusals.** `recovery_failed`: the app says that the code did not work, without a reason (D-06), and keeps the characters so that one can be corrected. `rate_limited` and `recovery_blocked`: the app says to try later, keeps the characters and enables the send key when `Retry-After` has passed. The app does not claim that a refused code is wrong when it was not checked.
- **WR-R9 Answer lost.** After a timeout, a network failure, a 5xx or an unexpected answer the app says that it does not know whether the code was used, and that a new code can be made on the first device. The child may send the same code again.

### 3.6 Language and texts (FR-15, D-11, D-19)

- **WR-L1 One file, two languages.** All interface text, nickname words and text alternatives of pictures come from the one translation file (ADR 0004 §3.3). Each key has a non-empty text in both languages.
- **WR-L2 No hard-coded text.** No interface text stands outside the file. The lint step fails for such text in JSX, attributes included. It cannot see text built in `.ts` files or set as the page title, so the review checks those. The lint exceptions list holds only technical values, such as `button`, and the product name, and is part of the review. `index.html` holds no text except the name "Stepwise".
- **WR-L3 Device default.** The start screen uses the last language used on this browser, and **Bahasa Indonesia when there is none**. The language of the browser or system is not consulted.
- **WR-L4 Profile language.** Opening a profile switches the app to that profile's language, which also becomes the device default. An unknown value counts as `id`. Exception: WR-S4.
- **WR-L5 Switch.** On the start screen the switch changes the device default only. With a profile open, in settings, it changes the text at once, sends `PATCH` and becomes the device default.
- **WR-L6 Failed save.** If the `PATCH` fails, the chosen language stays on the screen, and the app says that it is not saved in the profile and offers another try. The next opening of the profile uses the language the server has. Two quick switches end with the last one, on the screen and on the server: a choice made while a save runs is kept and sent when that save has ended, and only the last such choice is sent.
- **WR-L7 Page language.** The `lang` attribute of the page always equals the language shown.
- **WR-L8 Switch without reading.** Each language in the switch is marked by its own name in its own language, and the current one is marked without relying on colour.

### 3.7 Pathway choice (Users and pathways, FR-05)

- **WR-W1 Choice.** After a profile is opened or created the app offers Explorer and Builder, each with a picture. The age range may be shown as numerals.
- **WR-W2 Switch at any time.** The map leads back to the choice in one tap. Progress is the server's and separate for each pathway; switching changes nothing on the server.
- **WR-W3 Last pathway.** The last pathway of a profile may be stored and marked on the choice screen. It does not skip the screen.
- **WR-W4 Speed.** From the start screen a new player reaches the map with two taps: Play and a pathway.
- **WR-W5 Back to the start screen.** The pathway choice, the map and settings each have a control that leads to the start screen in one tap, without a reload and without reading, so that another child can pick a profile (D-09). Settings also lead back to the map. **Every other screen** (code entry, show code, the delete question, each explanation and error screen, the placeholder of WR-M6) has a visible control, usable without reading, that leads to the screen it came from or to the start screen. These controls work while a call runs (WR-C8). Going back starts no call that changes something and changes nothing in the list; the screen that is shown then may read its data (WR-P1, WR-M5); leaving code entry drops the characters.
- **WR-W6 The browser's Back button** leaves the app from every screen, because the app adds no history entry (ADR 0004 §3.3). Stored profiles are not affected. A call that is running then counts as a lost answer, as when the page is closed. If the child comes back, the app shows the start screen or the screen that was left, a recovery code is not shown again, and no call that changes something is sent by itself.

### 3.8 Level map (FR-05, FR-13, FR-14, NFR-04)

- **WR-M1 The server's list is the truth.** The map shows the levels of `GET /api/v1/pathways/{pathway}/levels` in the given order, with the given `position` as the label. The app computes no state, no unlock and no star (FR-10). An unknown `state` counts as `locked`.
- **WR-M2 Three states.** Solved, current and locked differ by picture or shape as well as by colour, and each has a text alternative.
- **WR-M3 Stars.** A star is shown only when `star` is true. The app does not show an empty star, because the list does not say whether a level has a star target. `best_blocks` need not be shown.
- **WR-M4 Any list.** The map works with 0, 1 and 15 levels, with several `current` levels, with none, and with a level that was open before and is locked now. With 0 levels it says so with a picture.
- **WR-M5 Fresh.** The list is read each time the map is shown. An old list is not shown as if it were current.
- **WR-M6 Hook for Phase 05.** Tapping a solved or current level calls one function with the level's `id`, `version`, `position` and pathway. In this phase it opens a placeholder screen with the level's number and a way back, which Phase 05 replaces. It does not call `GET /levels/{id}` or `POST /runs`. Tapping a locked level opens nothing and gives a visible answer that is not colour alone.
- **WR-M7 New level version.** A solved level stays solved and keeps its star after a new version (FR-13); the app shows what the list says and mentions no version.

### 3.9 Settings (FR-03, FR-15, SP-06, D-05)

- **WR-T1 Content.** For the open profile: language, show code, enter code, delete profile. "Show code" is easy to find, because it is the only protection against losing the stored ID.
- **WR-T2 Warning first.** "Show code" explains, before any call, that a code shown earlier stops working: with a picture for Explorer, and with words as well for Builder. The call is made only after a second tap (D-05).
- **WR-T3 Showing.** The six characters are shown large, in the shapes of the keypad but without its small look-alikes, until the screen is left. The code is not stored, copied or written anywhere else. The app says that the code works once and should be written down.
- **WR-T4 Answer lost.** After a timeout, a network failure, a 5xx or an unexpected answer the app says that no code can be shown, that an earlier code may no longer work, and that a new one can be made. It never repeats the call by itself.
- **WR-T5 Delete.** Deleting asks for a separate confirmation with a picture, says that all progress is lost, and shows which profile it is (avatar, nickname, cue). No request is sent before the confirmation, and leaving the question deletes nothing. The confirming button is not at the place of the button that opened the question.
- **WR-T6 When the ID leaves the browser.** After `204` it is removed from the list and from every backup copy (WR-K6). After `401` it is removed too, because the child has just confirmed and the profile no longer exists. After no answer, a 5xx or anything else the ID **stays** and the app says that the profile is not deleted yet or that it does not know. **If the browser cannot write the list or a backup copy after a `204` or `401`,** the card stays, marked as in WR-P5, and the app says that the player is deleted but could not be removed from this browser, and offers another try. The same applies to the removal of a card (WR-P5).
- **WR-T7 Last delete.** When no profile is left, the app shows the first-visit start screen. The device language stays.

### 3.10 Browser storage (FR-02; ADR 0004 §3.7)

- **WR-K1 Content.** Only the IDs, the mark and optionally the last pathway of each, and the device language, in the format of ADR 0004 §3.7, plus the backup copies of WR-K5 and, for a moment, the test value of WR-K3.
- **WR-K2 Read again before writing.** Every decision that depends on the list and every write starts from the value in storage, never from a copy in memory. **Where Web Locks exist, every write of the list, whatever its reason, runs its read, change and write under the write lock, and one creation or recovery also holds the add lock from the check to the write** (ADR 0004 §3.7). The app works without locks. **After it stores a new ID, the tab checks for a short time that the ID is still in the list and adds it again if it is missing** (ADR 0004 §3.7). A window remains in which two tabs write in the same instant and one change is lost, larger without locks than with them (§12; measured in ADR 0004 §3.7).
- **WR-K3 Storage does not work.** If the test of ADR 0004 §3.7 fails, "new player", Play and code entry make **no call**, and the app explains with a picture that this browser cannot remember a player. `PROPOSED`, P4-Q7.
- **WR-K4 Write fails after a call.** If the ID cannot be stored although the test passed, it is kept in memory, the profile is usable until the page closes, and the app says that it is not saved and offers another try.
- **WR-K5 Damaged or newer data.** Usable entries are used. Before the next write the raw text is kept in a backup copy of its own; an earlier copy is never overwritten, and if the copy cannot be made, the list is not written (ADR 0004 §3.7). For a creation or a recovery the copy is made before the call; if that fails, WR-K3 applies. The app never restores from a copy by itself. **Newer data:** the profiles can be seen and opened, but the app writes nothing on its own; before a creation, a recovery, a delete or the removal of a card it makes no call and asks for a reload, and only if the child chooses to go on is the copy made and the list written (ADR 0004 §3.7). The app does not crash and does not treat unreadable data as a first visit without saying so.
- **WR-K6 Only these actions remove an ID:** a confirmed delete (WR-T6) and a confirmed removal of an unknown profile (WR-P5). Either one removes the ID from the list and blanks it in every backup copy; other IDs in a copy stay.

### 3.11 Calls and errors (ADR 0003 §3.9, NFR-05; ADR 0004 §3.8)

- **WR-C1 One client.** All calls go through one typed client, which holds only the calls of §2.
- **WR-C2 Credential.** The ID is sent only in the `Authorization` header, and only to the same origin. It never appears in a URL, the page, a message, an error object or the console (HR-A4, D-21).
- **WR-C3 Error codes to texts.** Each error code that the shell can meet has its own message or shares a general one on purpose. An unknown code, a body that is not JSON and an unexpected status use the general message. Codes, statuses and technical words are never shown to a child.
- **WR-C4 No automatic repetition** of `POST`, `PATCH` or `DELETE`. A `GET` is repeated only when the child asks or the screen is opened again.
- **WR-C5 Timeouts.** Every call ends after a fixed time. For calls that change something it is longer than the server's write timeout of 20 s, so that the app does not give up on an answer that is still coming (Level 1: 25 s; reads 15 s).
- **WR-C6 Waiting.** A running call shows that something happens, and its button does nothing more. The language switch is the exception: a tap on the other language during a running save is kept and sent after it (WR-L6).
- **WR-C7 `Retry-After`.** While the page stays open, the app never sends the limited call before the time has passed, and never sends it by itself afterwards. The time is not stored (WR-K1), so after a reload the child can tap again; the server then refuses again and the wait starts anew. If the header is missing or unreadable, it waits 60 s.
- **WR-C8 Late answers and waits.** An answer belongs to the profile and the screen that asked for it. If the child has left that screen, the answer opens nothing, moves nobody and shows nothing on another profile's screen:
  - *Creation or recovery:* the returned ID is still stored, and its card is on the start screen.
  - *Any `401`:* it marks the card of its own profile (WR-P5). *Delete with `204` or `401`:* the ID is removed as in WR-T6. In both cases the app goes to the start screen only if that same profile is still open.
  - *Show code:* the code is dropped. When the settings of that profile are next shown while the page stays open, they say that a code was made but not shown and that an earlier code no longer works.
  - *Language:* a kept choice is still sent for its own profile (WR-L6) and does not change the language on the screen.
  - *Waiting for a lock* is shown like a running call and ends after a fixed time (Level 1: 30 s for the add lock, 5 s for the write lock). If the add lock does not come, or the child leaves before it comes, no call is made. If the write lock does not come, the write counts as failed (WR-K4, WR-T6).

### 3.12 Reading, accessibility and child safety (Users and pathways, SP-01 to SP-05, NFR-03, NFR-04)

- **WR-A1 No reading needed.** The start screen, picker, code entry, pathway choice, full-browser, storage and error screens, and **every Explorer screen**, can be used without reading: each action and each message has a picture that carries its meaning. Text may stand beside it. The age group is not known before the pathway choice.
- **WR-A2 Builder** may use short words and short sentences.
- **WR-A3 Targets.** Everything that can be tapped is at least 48 by 48 CSS pixels and works with touch, mouse and keyboard. No action needs hovering, a double tap, a long press or a drag.
- **WR-A4 Not colour alone.** No state, result or choice is shown by colour alone.
- **WR-A5 Names.** Each control has an accessible name from the translation file, focus is visible, and a new screen receives the focus.
- **WR-A6 Sizes.** The screens fit a 10-inch tablet in both orientations and a laptop, without sideways scrolling.
- **WR-A7 No free text.** The app has no text field, no text area, no editable element, no file or camera input and no voice input (SP-01, SP-02).
- **WR-A8 Nothing social and nothing outside.** No chat, sharing, comments or leaderboard (SP-03); no analytics, advertising or tracking (SP-04); no external link (SP-05); no request to another origin, fonts and pictures included.
- **WR-A9 No solution.** The app never asks for or shows a reference solution (D-08).
- **WR-A10 Placeholders.** During development, art and words may be placeholders, marked as such. Acceptance of the phase needs the final 16 avatar pictures, the icons and the 32 nickname words in both languages (P4-Q6).

## 4. In-scope implementation boundary

Authorized for the future implementer once the PRD amendment, ADR 0004 and this contract are approved and committed, and a single plan is approved:

1. `web/` (new): everything of ADR 0004 §3.5, including application code, translation file, art, unit tests, browser tests and their helpers.
2. `.github/workflows/ci.yml`: the new `web` job only.
3. `.gitignore`: the entries of ADR 0004 §3.5 only.
4. `README.md`: a short addition to the "Development" section with the frontend commands, and a note on the local Go format command of ADR 0004 §3.5 (optional; no other change).
5. Test helpers may build and start `cmd/levelimport` and `cmd/stepwiseserver`, and write level trees and databases into temporary directories.

## 5. Explicit exclusions and deferrals

| Excluded | Goes to | Reason |
| --- | --- | --- |
| Board, block editor, trace playback, hints, success screen, `GET /levels/{id}`, `POST /runs` in the client | Phase 05 | Plan 05 |
| Level titles, hint texts, the 30 levels, `levels/` | Phase 06 | Plan 06 |
| Serving the build, Docker, TLS, proxy, cache and policy headers in production | Phase 07 | ADR 0004 §3.9 |
| Final privacy review, final device check, play tests | Phase 07 | Plan 07, D-12 |
| Read-aloud, sound, offline play | Out of the MVP or later | PRD |
| "Remove from this device" for a profile that exists, replacing the oldest profile, automatic creation, automatic deletion of an empty profile after a recovery | Not chosen by the owner | DR-1, DR-2 |
| Any change to Go code, the API, its limits, the schema or the key lists | Level 2 | Accepted work |
| Pushing, merging, deploying | Owner | `AGENTS.md` |

## 6. Architecture and data constraints (invariants; acceptance conditions)

- **INV-1 The server alone decides** outcomes, stars, states and unlocks (FR-10).
- **INV-2 The player ID is the only credential.** It lives in the browser's storage, in memory and in the `Authorization` header, and nowhere else.
- **INV-3 No screen loses an ID or uses up a code** without the child's own action.
- **INV-4 No personal data** is asked for, stored or sent (SP-01, SP-02).
- **INV-5 Same origin.** No CORS, no cookies, no third-party request (NFR-06, SP-04).
- **INV-6 One translation file** feeds every text (FR-15).
- **INV-7 Accepted Phase 01 to 03 code and contracts do not change.** A key in `keys.go` is never renamed or removed.
- **INV-8 CI least privilege.** `contents: read`, no secrets, only approved actions pinned to a full SHA.
- **INV-9 The approved package set is closed** (DR-3).
- **INV-10 A Level 2 matter is reported, never decided by the implementer.**

## 7. Domain outcomes and edge cases

| Case | Required result |
| --- | --- |
| The page is opened or reloaded with nothing stored | Start screen; no creation request |
| Play is tapped five times quickly | One request, one profile |
| Creation answer lost, then Play again | A second request and one stored profile; the first one is unreachable on the server |
| "New player" or code entry with 4 profiles stored | No request; explanation; nothing changes |
| A code of a stored profile, 4 stored | Refused without a request; the code stays valid (WR-F3) |
| A code of a stored profile, fewer than 4 stored | That profile opens; no second card; the code is used up |
| Two tabs with 3 profiles each add one | With locks: one succeeds, the other is refused. Without: normally both IDs are kept, 5 cards, nothing more can be added; the remaining window is that of WR-K2 |
| Tab A deletes a profile, tab B still shows it | B updates its picker; if the child acts first, the 401 rule applies (WR-P5) |
| Server unreachable at start | Cards with neutral pictures and their cues; all IDs kept |
| One stored ID gives 401, others work | One marked card, the others normal |
| All stored IDs give 401, for example after the server's database was replaced | All cards marked; nothing removed by itself |
| Recovery is blocked by the server-wide cap | "Try later"; the code was not checked and stays valid |
| Storage is blocked | No creation and no recovery request; explanation |
| Storage fills up between the test and the write | The profile works until the page closes; "not saved" is shown |
| Stored data is damaged | Usable entries shown; backup kept; no crash |
| Stored data is damaged a second time | A second backup copy; the first one is unchanged |
| A profile whose ID is also in a backup copy is deleted | The ID is gone from the list and from the copy; other IDs in the copy stay |
| Another child wants to play | One tap to the start screen from the pathway choice, the map or settings |
| The browser's Back button | Leaves the app; the stored profiles are there on the next visit |
| A child opens code entry by mistake | One tap leads back; no recovery request |
| An answer for profile A arrives after child B has opened profile B | B's screen does not change (WR-C8) |
| Another tab removes a card while a delete or a removal is being confirmed | Only the confirmed profile is affected, never the one that took its place (ADR 0004 §3.8) |
| Delete gives `204`, but the browser cannot write | The card stays, marked; "could not be removed from this browser"; another try is offered |
| An older app tab meets a list of a newer version | Profiles can be opened; nothing is overwritten unless the child chooses to go on after the request to reload |
| Language switch without a connection | The new language is shown; "not saved in the profile" |
| Delete, answer lost | The card stays; a second delete gives 401 and removes it |
| Last profile deleted | First-visit screen; device language kept |
| A pathway without levels | A picture that says so; no error |
| An open level is locked again after an import | Shown as locked on the next reading |
| `500`, or an HTML page in place of JSON | General message; no technical text |

## 8. Requirement and acceptance traceability

Dispositions: **CURRENT** (this task), **ALREADY_ACCEPTED** (Phases 01 to 03, preserved), **DEFERRED** (named phase), **OUTSIDE**.

| PRD item | Requirement (short) | Disposition | Rules | Evidence (§9) |
| --- | --- | --- | --- | --- |
| Goal | Playing within one minute, no sign-up | CURRENT up to the map; DEFERRED (05) for the first level | WR-S2, WR-W4 | V-6, V-19 |
| Users and pathways | Explorer without sentences, Builder short; switch at any time, progress per pathway | CURRENT for the shell; DEFERRED (05, 06) for play and hints | WR-A1, WR-A2, WR-W1, WR-W2 | V-13, V-19 |
| FR-01 | Anonymous profile on Play; "new player" | CURRENT; ALREADY_ACCEPTED (server) | WR-S1 to WR-S8 | V-6 |
| FR-02 | Up to 4 IDs in the browser; picker; full browser | CURRENT | WR-P, WR-F, WR-K | V-7, V-8, V-9 |
| FR-03 | Show and enter a recovery code | CURRENT; ALREADY_ACCEPTED (server) | WR-R, WR-T1 to WR-T4 | V-10, V-12 |
| FR-05 | Levels unlock in order | ALREADY_ACCEPTED (rule); CURRENT (display); DEFERRED (06): 15 levels | WR-M1, WR-M4 | V-14 |
| FR-10 | The client decides nothing | CURRENT for the map; DEFERRED (05) for runs | WR-M1, INV-1 | V-14 |
| FR-13 | A new version takes nothing away | ALREADY_ACCEPTED; CURRENT (display) | WR-M7 | V-14 |
| FR-14 | Map with states and stars | CURRENT | WR-M1 to WR-M5 | V-14 |
| FR-15 | Two languages, one file, default, switch, saved with the profile | CURRENT; DEFERRED (06) for level and hint texts | WR-L, WR-S4 | V-4, V-11 |
| SP-01 | No free text | CURRENT; DEFERRED (07) final review | WR-A7, WR-R2 | V-16 |
| SP-02 | No personal data | CURRENT | WR-A7, WR-K1 | V-9, V-16 |
| SP-03 | Nothing social | CURRENT | WR-A8 | V-16 |
| SP-04 | No tracking; logs without the ID | CURRENT (client); ALREADY_ACCEPTED (server logs) | WR-A8, WR-C2 | V-16 |
| SP-05 | No external links | CURRENT | WR-A8 | V-16 |
| SP-06 | Delete profile and progress | CURRENT (screen); ALREADY_ACCEPTED (server) | WR-T5 to WR-T7 | V-12 |
| NFR-03 | Tablet and laptop; three browsers; touch and mouse | CURRENT; DEFERRED (07) final check | WR-A3, WR-A6 | V-15, V-18 |
| NFR-04 | 48 px; not colour alone | CURRENT | WR-A3, WR-A4, WR-M2 | V-15 |
| NFR-05 | Limits | ALREADY_ACCEPTED (server); CURRENT: behaviour at a limit | WR-S7, WR-R8, WR-C7 | V-5, V-6, V-10 |
| NFR-06 | One image, same origin | CURRENT: build fit for it; DEFERRED (07) | WR-D5 | V-3 |
| NFR-07 | CI on GitHub Actions | CURRENT: frontend job; ALREADY_ACCEPTED: Go job | WR-D4 | V-1, V-2 |
| D-01 | React | CURRENT | WR-D1 | V-1 |
| D-05 | New code on each "show code" | CURRENT; ALREADY_ACCEPTED (server) | WR-T2 to WR-T4 | V-12 |
| D-06 | Single use, one answer for every failure, forgiving entry | ALREADY_ACCEPTED (server); CURRENT: keypad and wording | WR-R2, WR-R8 | V-10 |
| D-09 | 4 profiles, picked by avatar and nickname | CURRENT | WR-P1, WR-P3, WR-F1, WR-W5 | V-7, V-8, V-13 |
| D-10 | Limits for a class of 30 | ALREADY_ACCEPTED | — | — |
| D-11 | Language per profile, device default | CURRENT | WR-L3 to WR-L5 | V-11 |
| D-13 | GitHub Actions | CURRENT | WR-D4 | V-2 |
| D-19 | Keys, words, bundled pictures | CURRENT; ALREADY_ACCEPTED (keys) | WR-P1, WR-P6, WR-L1, WR-A10 | V-4, V-7 |
| D-20 | `GET /players/me`; recovery returns only the ID | CURRENT (use); ALREADY_ACCEPTED (server) | WR-P1, WR-R6 | V-7, V-10 |
| D-21 | The ID stays out of logs | ALREADY_ACCEPTED (server); CURRENT: out of URLs and console | WR-C2 | V-16 |
| D-22 | Recovery blocked for a cooldown | ALREADY_ACCEPTED (server); CURRENT: wording and waiting | WR-R8, WR-C7 | V-10 |
| D-23 | First profile on Play; code entry on the start screen | CURRENT | WR-S1, WR-S2, WR-R1 | V-6, V-10 |
| D-24 | Full browser refuses before the server is called | CURRENT | WR-F1 to WR-F3 | V-8 |
| Accepted risks | ID unchanged on recovery; shared device; directory against commit; blocked recovery; pseudonymous tag | ALREADY_ACCEPTED (stated, not closed) | WR-P7 | — |
| Open question | Step limit of 200 | OUTSIDE (06) | — | — |
| DoD item 4 | From opening to solving level 1 without sign-up | CURRENT up to the map; DEFERRED (05) | WR-S2, WR-W4 | V-6 |
| DoD item 5 | Progress survives a reload; a code restores it elsewhere | CURRENT for the shell; DEFERRED (05) for progress made by playing | WR-K1, WR-R6 | V-9, V-10 |
| DoD item 6 | Deleting removes all rows | ALREADY_ACCEPTED (server); CURRENT (screen) | WR-T6 | V-12 |
| DoD item 7 | Both languages, no missing key | CURRENT for the shell; DEFERRED (05, 06) | WR-L1, WR-L2 | V-4 |
| DoD item 8 | Review against SP-01 to SP-06 | CURRENT: evidence for the shell; DEFERRED (07): the review | WR-A7, WR-A8 | V-16 |

**Inputs that earlier documents leave to Phase 04:**

| Input | Disposition | Where |
| --- | --- | --- |
| ADR 0001 §3.1, §6: frontend directory, build tool, styling | CURRENT | ADR 0004 §3.3, §3.5 |
| ADR 0001 §3.4: frontend CI job, translation check | CURRENT | WR-D4, V-2, V-4 |
| ADR 0001 §5: Go files in the frontend tree | CURRENT | WR-D3 |
| ADR 0002 §3.8, §6; task 02 §5: words and pictures for the keys | CURRENT, with owner input P4-Q6 | WR-L1, WR-A10 |
| ADR 0003 §6; task 03 §5: typed client, picker, settings | CURRENT | WR-C1, WR-P, WR-T |
| ADR 0003 §3.9: codes, not texts | CURRENT | WR-C3 |

**GAP:** none found. P4-Q1 to P4-Q7 are confirmations, not requirement gaps (§12).

## 9. Verification contract (for the future implementation; nothing here has been run)

Every row is a **future** obligation. The drafting unit ran none of it. Mandatory: V-1 to V-17 and V-20 for the executor; V-18 and V-19 need a person and are postponed (§11).

**Seams that exist (`OBSERVED`; confirm by reading before use):** `cmd/levelimport <levels-dir> <database-file>`; `cmd/stepwiseserver` with `-db`, `-levels` and `-addr` (or `STEPWISE_DB`, `STEPWISE_LEVELS`, `STEPWISE_ADDR`), which does not report a port it chose itself, so a test picks one; the tree `internal/levelset/testdata/trees/valid` (one level per pathway); `/healthz` to wait for the start; the shapes in `internal/api/contract_test.go` and `fixture_test.go`; `internal/store/keys.go`, `internal/api/errors.go` and `internal/limit/limiters.go`, which a frontend test can read as text.

**Seams that this task creates:** the unit-test and browser-test set-up of ADR 0004 §3.3 and §3.10; a helper that writes a level tree with 1 to 15 levels per pathway in the format of ADR 0002 §3.5, with a star target where a test needs one; a helper that solves levels by calling `POST /api/v1/runs` from **test code**, not through the app's client.

**Real server or replaced answer.** Success paths, 401, `recovery_failed`, deletion and one real `rate_limited` run against a real Stepwise server with a real database. Lost answers, 500, `recovery_blocked` and answers that are not JSON may be produced by the browser test tool's request interception. The report says which was used. Each test worker has its own Stepwise server and preview server; no test depends on more than 60 creations or 30 recoveries on one server, except the one that provokes the limit.

| ID | Required behaviour | Positive and negative scenarios | Seam | Required observed outcome |
| --- | --- | --- | --- | --- |
| V-1 | Packages (WR-D1, WR-D2) | Names, versions, licences and install scripts in the lockfile compared with ADR 0004 §3.2; no range in `package.json`; a clean install with scripts off, then all commands; a made-up extra package makes the comparison fail | Unit test over the lockfile; shell | Exact match, brought-in packages included; the negative case fails |
| V-2 | Checks and CI (WR-D3, WR-D4) | Lint, type check, unit tests, build and browser tests exit 0; with `web/node_modules` present the accepted Go checks give the baseline result; `git diff` of `ci.yml` shows only the new job; actions, SHAs and permissions read | Shell; `git diff` | All exit 0; the Go job is byte-identical; no Go file changed |
| V-3 | Build output (WR-D5) | No inline script or style, `data:` asset or source map in `web/dist`; hashed names; the whole browser suite runs with the policy of ADR 0004 §3.9 and reports no violation; an inline script added on purpose is blocked | Reading `web/dist`; preview server with the policy header | As stated |
| V-4 | Texts, keys and art (WR-L1, WR-L2, WR-C3, WR-P6, WR-A10) | Every key has both languages, non-empty; every nickname key and avatar key of `keys.go` has its word and picture, and the app has none that `keys.go` lacks; every error code of `errors.go` is mapped or on the list of codes that use the general message; **deliberate failures:** a missing language, a missing nickname, a hard-coded text in an element and in an attribute; the page title and texts built in `.ts` files read by the reviewer; an unknown key from the server shows the neutral form; a list of all pictures and words still marked as placeholders | Unit tests reading the Go files as text; type check; lint | Each deliberate failure is caught by a named check; the placeholder list is in the report |
| V-5 | Client (WR-C1 to WR-C5, WR-C7) | Each call against a real server, `/healthz` included; no bearer on the three open calls; error mapping for every code, an unknown code, HTML and an empty body; timeouts with a controlled clock; no second request after a failed write; `Retry-After` present, missing and unreadable | Unit tests with a replaced `fetch`; real server | As stated; the request count is exact |
| V-6 | First visit and creation (WR-S1 to WR-S8, WR-W4) | Load and reload with nothing stored: no creation request; five quick taps: one request and one row; the body carries `id`, then `en` after a switch; the returned code appears neither in storage nor on the page; lost answer; real `profile_create_ip` limit; "new player" with 1 to 3 profiles; two taps from start to map | Browser; request log; real server | As stated |
| V-7 | Picker (WR-P1 to WR-P7) | 1 to 4 cards; reload keeps them; each opens the right profile; **two profiles with the same avatar, and with the same avatar and nickname,** still differ by the cue, which stays the same after another profile is deleted; offline and 500 keep the card; a deleted profile's card is marked and removed only after confirmation; one 401 among good ones; 401 on a later screen | Browser; replaced profile answers for equal avatars | No ID lost without confirmation |
| V-8 | Full browser (WR-F1 to WR-F5) | With 4 stored: "new player", code entry from the start screen and from settings; the code of a stored profile; a marked card counts; after one delete both work again | Browser; request log | **The log shows no request** for a refused action, and the refused code still works later |
| V-9 | Storage (WR-K1 to WR-K6) | Exact stored content after each flow; blocked storage: no creation or recovery request; write fails after the call; damaged, partly damaged and newer data, with backup; two tabs that add, delete and switch at the same time, repeatedly, **with and without Web Locks**; five entries are shown and block adding. **Locks:** while another page holds the write lock, no reason for writing changes the list; while a creation waits for its answer, a delete in another tab finishes. **Check after storing:** another page writes an old list right after a new ID was stored, and the ID comes back; a profile deleted in the same tab right after it was stored does not. **Changed order:** another page removes an earlier entry while a delete, a card removal or a late answer is pending, and only the intended profile is affected. **Backup:** a second damaged value makes a second copy and leaves the first unchanged; a copy that cannot be written stops the list write, and a creation or recovery before its call; a confirmed delete and a confirmed card removal blank that ID in every copy and leave another ID there; a delete with `204` and with `401`, and a card removal, when the list or a copy cannot be written: marked card, message, and a second try that works. **Newer version:** the profiles open and the stored text stays unchanged; Play, code entry, delete and card removal send no request before the child goes on; after going on, a copy exists and all usable entries are in the list | Browser with two pages in one context; replaced storage functions; unit tests of the format | No ID is lost in the test runs, with and without Web Locks; the report names the window that tests cannot exclude (WR-K2). Nothing stored beyond WR-K1 |
| V-10 | Recovery (WR-R1 to WR-R9) | A code from browser context A opens the same profile and map in context B; from the start screen on a first visit and from settings; no request with 0 to 5 characters or at the sixth; quick double tap sends once; used and wrong codes; already stored profile; storage blocked and 4 profiles: no request and the code still works; both 429 codes; no answer, a 500 and an answer that is not JSON; read fails after success; the 0 key shows O and the 1 key I and L, in their names too, and they enter 0 and 1 | Two browser contexts; real server; interception where stated | As stated; the 32 keys equal the alphabet |
| V-11 | Language (WR-L3 to WR-L8) | First visit in Indonesian with an English browser; switch and reload; profiles with different languages; `PATCH` seen by the next `GET`; failed `PATCH`; two quick switches while the first save is delayed, and while it fails: the second is sent after the first has ended, and the next `GET` gives the last choice; a switch while a creation waits for its answer: the player opens in the later language, one `PATCH` is sent and the next `GET` gives that language (WR-S4); the `lang` attribute after each | Browser; real server | As stated |
| V-12 | Settings (WR-T1 to WR-T7) | No request before the second tap; the new code works and the old one does not; the code is gone after leaving the screen; no answer and a 500 for both calls; the delete question shows the avatar, nickname and cue of the open profile, sends nothing before the confirmation, deletes nothing when left, and its confirming button does not overlap the place of the opening button; delete with `204`, `401`, 500 and no answer; the last delete; after a delete the same ID gives 401 and no row is left in the database | Browser; real server; the database read by a test helper or the accepted Go test for the rows | As stated |
| V-13 | Pathways, moving between screens and late answers (WR-W1 to WR-W3, WR-W5, WR-W6, WR-C8) | Two profiles, two pathways each, separate progress; switch from the map; last pathway marked; from the pathway choice, the map and settings one tap to the start screen, where the other profile opens in its own language; the page address and the length of the history do not change over the whole session; Back leaves the app from each screen, and coming back shows the stored profiles, no recovery code and no call that changes something, also after Back during a running recovery; every screen named in WR-W5 has its way back, which sends no call that changes something. **Late answers,** each delayed until another profile is open: a `401`, a creation, a recovery, a new code, a delete and a language save leave the open screen and its language unchanged, and each has the result of WR-C8; the same `401` and delete while their own profile is still open on another screen; **add lock** held by another page: the wait is shown, ends, and no call is made, also when the child leaves first; **write lock** held by another page past the limit after a creation: "not saved" (WR-K4) | Browser; two pages; interception for the delays; request log; levels solved by the test helper | As stated |
| V-14 | Map (WR-M1 to WR-M7) | 0, 1 and 15 levels; solved with and without a star; several `current` levels; an import while the server runs that locks an open level again; a new version of a solved level; an unknown state; tap on each state; no call to `/levels/{id}` or `/runs`; fresh reading on return | Browser; level-tree helper; real server; replaced answers for what the server cannot produce | The map equals the list in every case |
| V-15 | Targets, sizes, names, focus and waiting (WR-A3 to WR-A6, WR-M2, WR-C6) | Every control on **every** screen is measured; tablet sizes in both orientations and a laptop size; touch, mouse and keyboard; no sideways scrolling; the three states and all choices compared in greyscale pictures; every control has a non-empty accessible name that comes from the translation file, in both languages; with the keyboard, focus is visible on every control, and after each change of screen the focus is in the new screen; with a delayed answer, each action that calls the server shows a waiting sign, and a second tap sends nothing (the language switch follows WR-L6 instead) | Browser measurement; interception for the delay; request log; review of screenshots | At least 48 by 48; states can be told apart; no control without a name or visible focus; one request for each action, except that the language switch sends a kept choice afterwards |
| V-16 | Child safety and secrecy (WR-A7 to WR-A9, WR-C2) | Over a scripted session through every screen: all requests go to the same origin; no input, text area, select, editable element or external link in the page; the player ID appears in no URL, page source, title, history entry or console line, and in requests only in the header; a recovery code appears only in the two answers, the recovery request and on its screen; no `solution` anywhere; a test page that leaks an ID makes the check fail | Browser; request, console and page capture | No finding; the negative case is caught |
| V-17 | Rule coverage (all WR rules of §3) | A table: WR ID, V row, test name, result | Completion report | Every rule has passing evidence, or its deviation is reported |
| V-18 | Devices (NFR-03, WR-A3, WR-A6) — **by a person** | First visit, picker, recovery, language, map, settings and delete on a laptop in current Chrome, **Firefox** and **Safari**, and on a 10-inch tablet with touch | Real devices; a written checklist with versions | Each flow works, or the fault is recorded |
| V-19 | Without reading (WR-A1, WR-A2) — **by a person** | Someone who did not build the app uses all screens of WR-A1 with the words hidden: first visit, picking a profile, code entry, full browser, an error, the Explorer map, Explorer settings; time from opening to the map | The app with a test style that hides text | Each action found without help, or the fault is recorded; under one minute to the map |
| V-20 | Regression and scope (INV-7) | Full Go checks of ADR 0001 §3.2 and `go run ./cmd/levelcheck internal/rules/testdata/levels/valid`; `git diff --stat`; `git status` | Shell | Baseline result; only files of §4 changed |

A green GitHub Actions run is owner-triggered after an authorized push; the executor must not push.

## 10. Implementation authority

- **LEVEL_0** (autonomous): installing the approved set with scripts off, compiling, debugging, tests, fixtures, temporary servers and databases, in-scope repairs.
- **LEVEL_1** (choose and record the reasoning): file, component and key names; layout and look of screens, including the form of the cue; wording of messages in both languages; state handling; styling; timeout values above the bound of WR-C5; the waiting times for locks (WR-C8) and the time of the check after storing a new ID; test structure; the allow-list of the lint rule; whether the last pathway is stored; the content of the placeholder screen; the README note.
- **LEVEL_2** (stop and ask the owner): a package, version, licence or browser download outside the approved set; another action, secret, write permission or artifact; any change to Go code, the API, its limits, the schema or the key lists; a PRD change beyond the drafted hunks; any change to D-01 to D-24, the accepted risks or DR-1 to DR-3; a text field for a child; a call to another origin; weakening an invariant of §6; a product-visible rule that the PRD, ADR 0004 and this contract do not settle.

## 11. Completion criteria and evidence (for the future executor)

The executor may finish with **`READY_FOR_REVIEW`** only when all of these hold:

1. V-1 to V-17 and V-20 exist and pass locally, with the commands and results in the report. A skipped test is reported as skipped.
2. Every WR rule of §3 is mapped to passing evidence in the V-17 table, or the deviation is reported.
3. Checklists for V-18 and V-19 are ready to use, with the parts the executor could not do listed as **not done**. The executor never reports a check on a real device or by a person as passed without that person's result.
4. Every Level 1 choice is listed with its reason, and every placeholder of WR-A10 is listed.
5. The report includes the base revision, the changed files, the exact working-tree state, the Go, Node, npm and browser versions, which answers were replaced in tests, unverified checks, deviations and questions for the owner.
6. Only the files of §4 were created or changed.

Otherwise it finishes **`BLOCKED`** (a Level 2 question, missing access or tooling) or **`INCOMPLETE`** (evidence missing). These verdicts are for the future implementation, not for the session that drafted this contract.

**Phase 04 done** additionally needs, outside the executor's authority: V-18 (as decided in P4-Q5) and V-19 done by a person; final art and words approved (P4-Q6); a push by the owner and a green workflow on GitHub; an independent review that accepts the implementation.

**Postponed by the owner on 2026-12-26: V-18 and V-19.** **Neither check has been done, and neither counts as passed.** The owner merged Phase 04 without them and had them recorded here as postponed, so they no longer hold back "Phase 04 done". Both are due before launch, in Phase 07 at the latest (P4-Q5). Until then these are unverified:

- V-18: the app in Firefox and in Safari, and on a real tablet with touch. The automatic tests use Chrome on a computer only (NFR-03, WR-A3, WR-A6).
- V-19: whether a person who did not build the app can use its screens without reading, and reaches the map in under one minute (WR-A1, WR-A2).

The forms are `web/tests/review/devices.md` and `web/tests/review/without-reading.md`. A fault that they show is repaired then, also in the code of this phase.

## 12. Sources and unresolved matters

**Basis:** commit `ecec320a908e8f89239c65e2cd3f4c6504055eb0`; 44 of 44 source hashes verified before any edit; ADR 0004 §10 lists the ones it depends on, and the tree hash there pins the rest. `docs/prd.md` is the **working-tree draft** with D-23 and D-24 (SHA-256 `73311939f40eaaf90102dfa9011b80d9349c2575e1515d325e2cb190f1504b81`), not committed.

```text
bec15416dece9d04442c01f5388aa754b04e3a7092fb7c703f4df03b03badeb4  docs/implementation-plan/04-web-app-shell.md
58d5a36d7c0b228e4f64581e656cf14ffe3f8dbd5bb0e86b88a64cee56ea38ba  docs/adr/0003-http-server-api-conventions-and-operations.md
feeb691478fbbff0acd01ccacaeff54ed6e3ddebfd02047ae1cf55435b0ce7f1  docs/tasks/03-http-api.md
76570ef529ccc9cb527317962f0e5ff5ab69023b05b26b83f7afc858befc012b  internal/api/players.go
84085d48ffed2bb6878908ac7925c6785db136fca441502d0e55448c0d080df7  internal/api/levels.go
e0505a79857d54d4576c81e1bd0e00cbffcd49cb8e7a97b000ca3678bc12e03f  internal/api/errors.go
504b3d89bd8dfd3179b1a627731d96e2f1427a4c2bde775f37797fbffde42f43  internal/api/respond.go
96da30f680c70a2cd40a6336f0846fbaaea72d4592f4a3cf46592e52a1cbda18  internal/api/unlock.go
405197623d26f74df803ec4460a084c1eca92a5f56128ba8fcfe55655810e9dc  internal/limit/limiters.go
8051777548000aa9e2cc63ca9de18b87c184e82ad9737889ed682df5cb625de8  internal/store/keys.go
```

Also read: plans `00` and `05` to `07`, ADR 0001, ADR 0002 (§3.2, §3.5, §3.8, §5, §6), task 01 §3.1, task 02 on player keys, `cmd/stepwiseserver`, `cmd/levelimport`, the CI workflow, the Phase 04 scope-readiness review (rounds 1 and 2, working documents kept outside this repository) and the owner's global agent instructions, also kept outside this repository.

**Owner decisions recorded (`REPORTED`, 2026-12-24; "I accept the recommendations for DR-1, DR-2 and DR-3, including network look-ups for the ADR."):** DR-1 (D-23), DR-2 (D-24), DR-3 (ADR 0004 §3.1). They become approved when the owner approves the PRD amendment and ADR 0004.

**Owner confirmations with a proposed default (none blocks this draft):**

| ID | Question | Proposed default |
| --- | --- | --- |
| P4-Q1 to P4-Q3 | Package set; browser downloads; new versions | ADR 0004 §7 |
| P4-Q4 | What happens to a stored ID that the server does not know (401)? | The card stays and is marked; it is removed only after a confirmation (WR-P5). A confirmed delete that ends in 401 also removes it (WR-T6) |
| P4-Q5 | Does the check on a real Safari and a 10-inch tablet gate Phase 04 or Phase 07, and who does it? | It gates "Phase 04 done", not `READY_FOR_REVIEW`, because faults in storage and touch are cheaper to find before the play screen is built. If no device is at hand, the owner moves it to Phase 07 and says so |
| P4-Q6 | Who supplies the 16 avatar pictures, the icons and the 32 nickname words in two languages? | The implementer makes simple original drawings and drafts the words; the owner approves the drawings, and a native speaker named by the owner checks the Indonesian words |
| P4-Q7 | May a child play when the browser cannot store anything? | No profile is created and code entry is refused too, so that no code is used up; the app explains why (WR-K3). The other choice is a profile that is lost when the page closes |

**Answer (2026-12-24):** the owner approved the documents with the proposed defaults of P4-Q1 to P4-Q7. **Named by the owner on 2026-12-24:** the product owner, merizrizal, does both the check on a real Safari and a 10-inch tablet (P4-Q5) and the native-speaker check of the Indonesian words (P4-Q6). Both checks are needed for "Phase 04 done", not for the plan or preflight. **Changed on 2026-12-26:** the owner has checked the Indonesian words, and has postponed V-18, with V-19, to Phase 07 at the latest (§11).

**Also `PROPOSED` and visible to a child:** the creation code is not shown (WR-S5); a failed language save keeps the new language on the screen (WR-L6); the pathway screen is always shown (WR-W3); the 0 and 1 keys also show O, I and L, instead of separate keys (WR-R2); the browser's Back button leaves the app (WR-W6). **An exception to the limit of 4 (FR-02, D-09):** after a race between two tabs, a fifth profile is kept until one is deleted, because dropping its ID would lose it for good (WR-F4).

**Level 2 questions:** none blocks this draft.

**Remaining risks stated, not closed:** the browser can lose the stored IDs, Safari after seven days without use included (ADR 0004 §3.7); a lost answer to a recovery can use up the code (WR-R9); a second tab can bring the list above 4 until profiles are deleted (WR-F4); two tabs that write in the same instant can lose one change, which can be a new ID; this is more likely without Web Locks, that is without HTTPS, and is not excluded with them (WR-K2); a backup copy can keep part of a damaged ID (ADR 0004 §3.7); Firefox and Safari have no automatic check.

**Confirmed and accepted by the owner on 2026-12-26:** the risk that two tabs which write in the same instant lose one change, with the measurements in ADR 0004 §3.7. **Known limits of a language chosen while a player is being created (WR-S4), accepted on the same day:**

- If that choice cannot be saved, only the settings say so and offer another try (WR-L6). A player who is opened again from the start screen before that has the language of the first tap, without a message.
- Another tab that shows the start screen meanwhile can have read the new card before the choice was saved. It then opens the player in the language of the first tap, which also becomes the device default. The server keeps the later choice.

**Known source discrepancies (reported, not edited):** plan `04` lines 16, 83 and 103 and its missing requirements; `README.md` lines 7, 57, 76 and 79; plan `00` lines 8, 10, 72, 80 and 162; plan `05` line 43. Details in ADR 0004 §8.

---

## Appendix A — Disposition of the scope-readiness findings

| ID | Disposition | Where |
| --- | --- | --- |
| P4-R1-01 (DR-1) | **Decided.** PRD D-23 (draft) | WR-S1, WR-S2, WR-R1, V-6 |
| P4-R1-02 (DR-2) | **Decided.** PRD D-24 (draft), with its side effect | WR-F1 to WR-F3, V-8 |
| P4-R1-03 (DR-3) | **Decided** as a rule; the set and the SHA are proposed and await approval | ADR 0004 §3.1, §3.2, §3.6; WR-D1, WR-D2 |
| P4-R1-04 | Rule: space and storage are checked before the call; no automatic repetition; the ID is stored first | WR-R4 to WR-R6, WR-R9, V-10 |
| P4-R1-05 | Rule: versioned format, reading again before writing, damaged data and the life of its backup copies. Browser deletion confirmed for Safari; remaining risk stated | WR-K1 to WR-K6, V-9, ADR 0004 §3.7 |
| P4-R1-06 | Rule: never dropped on a network error, a 5xx or a 401 by itself; removal is asked first (P4-Q4) | WR-P4, WR-P5, WR-K6, V-7 |
| P4-R1-07 | Rule: a second cue that is not colour alone | WR-P2, V-7 |
| P4-R1-08 | Resolved: the PRD governs | WR-L1, WR-L3, V-11 |
| P4-R1-09 | Placeholders allowed; final art and words before acceptance; supplier is P4-Q6 | WR-A10, §11 |
| P4-R1-10 | Rule: a test reads the Go file as text and compares both sides | WR-L1, WR-P6, V-4 |
| P4-R1-11 | Rule: these screens and all Explorer screens work without reading; evidence by a person | WR-A1, V-19 |
| P4-R1-12 | Rule: fixed on-screen keypad, no text field | WR-R2, WR-A7, V-10, V-16 |
| P4-R1-13 | Settled: `web/go.mod`, ignore entries, local format command | ADR 0004 §3.5; WR-D3, V-2 |
| P4-R1-14 | Settled: build guarantees and what Phase 07 serves; no deep links | ADR 0004 §3.9; WR-D5, V-3 |
| P4-R1-15 | Rule: earned stars only; any list; hook for Phase 05 | WR-M3, WR-M4, WR-M6, V-14 |
| P4-R1-16 | Test set-up defined; one server for each test worker; device checks are P4-Q5 | §9, V-18, ADR 0004 §3.10 |
| P4-R2-01 | Rule: every write of the list is coordinated where Web Locks exist; a new ID is checked after storing; the remaining window is stated; a returned ID is never thrown away | WR-F4, WR-K2, V-9 |
| P4-R2-02 | Settled: anything outside the set, development tools and browser downloads included, is Level 2 | ADR 0004 §3.1; WR-D1 |

## Appendix B — Decision fidelity

| Decision | Affirmative rules | Negative rules | ADR 0004 | This contract | Evidence |
| --- | --- | --- | --- | --- | --- |
| D-05 | "Show code" makes a new code and ends the old one | The code is not stored | §3.8 | WR-T2 to WR-T4, WR-S5 | V-12 |
| D-06 | Six characters, single use | No reason given for a failure; "not checked" is not called wrong | — | WR-R2, WR-R8 | V-10 |
| D-09 | Up to 4 profiles, picked by avatar and nickname | No text entry; no lock suggested | §3.7 | WR-P1, WR-P3, WR-P7 | V-7 |
| D-11 | Saved with the profile; the last language used is the device default | The system language is not consulted | §3.7 | WR-L3 to WR-L6 | V-11 |
| D-19 | Words from the translation file, pictures from bundled art | No emoji or web font as art; keys never renamed | §3.3 | WR-L1, WR-P6, WR-A10 | V-4 |
| D-20 | The picker reads each profile with `GET /players/me` | The recovery answer is not expected to hold a profile | — | WR-P1, WR-R6 | V-7, V-10 |
| D-21 | The ID travels in the header | Not in a URL, the page or the console | §3.8 | WR-C2 | V-16 |
| D-22 | The app waits for `Retry-After` | No automatic sending afterwards | — | WR-R8, WR-C7 | V-10 |
| D-23 | The first visit shows the start screen; Play creates the first profile, without sign-up; the start screen offers code entry | No creation on opening the page; no automatic deletion of an empty profile after a recovery | §2 | WR-S1 to WR-S3, WR-R1, §5 | V-6, V-10 |
| D-24 | At 4 profiles, "new player" and code entry are refused before the server is called; a profile must be deleted first | No request; no "remove from this device" for an existing profile; no replacing of the oldest | §3.7 | WR-F1 to WR-F3, §5 | V-8 |
| DR-3 | Named set, exact versions, lockfile, permissive licences, `setup-node` by SHA | No install scripts, no network use at runtime, nothing outside the set, no browser download | §3.1, §3.2, §3.6 | WR-D1, WR-D2, WR-D4 | V-1, V-2, V-16 |
| SP-01, SP-05 | Fixed keypad and fixed words | No text field; no external link | — | WR-R2, WR-A7, WR-A8 | V-16 |

## Appendix C — Answers to the first draft review (rev 1)

Independent draft review, 2026-12-24, on rev 1 of ADR 0004 and this contract: `DRAFT_SPEC_READY`, no blocking finding. The PRD amendment was not changed.

| ID | Answer in rev 2 | Where |
| --- | --- | --- |
| P4-DR-01 | The first lockfile has exactly the versions of the ADR; no patch allowance | ADR 0004 §3.1; WR-D1, V-1 |
| P4-DR-02 | Every write of the list runs under a lock where Web Locks exist; the remaining window is stated (corrected again by P4-DR-12, Appendix D) | ADR 0004 §3.7, §5; WR-K2, V-9, §12 |
| P4-DR-03 | Numbered backup copies, their use, and blanking of a removed ID | ADR 0004 §3.7; WR-K5, WR-K6, WR-T6, V-9 |
| P4-DR-04 | One tap to the start screen; behaviour of the Back button | WR-W5, WR-W6, V-13 |
| P4-DR-05 | Scenarios for names, focus, waiting and the delete question | V-5, V-12, V-15 |
| P4-DR-06 | "While the page stays open" | WR-C7 |
| P4-DR-07 | Look-alikes shown on the 0 and 1 keys; listed for the owner | WR-R2, V-10, §12 |
| P4-DR-08 | "Until profiles are deleted"; listed for the owner | WR-F4, §12; ADR 0004 §3.7 |
| P4-DR-09 | Row for ADR 0001 §3.1; README note allowed | ADR 0004 §3.11; §4 |
| P4-DR-10 | Age of the versions stated, also in P4-Q1 | ADR 0004 §3.2, §5, §7 |
| P4-DR-11 | Lost answers include a 5xx; limits of the lint rule; plan `00` line 80 | WR-R9, WR-T4, WR-L2, V-4, V-10, V-12; ADR 0004 §3.3, §8 |

## Appendix D — Answers to the second draft review (rev 2)

Second independent draft review, 2026-12-24, on rev 2 of ADR 0004 and this contract: `DRAFT_SPEC_READY`, P4-DR-01 to P4-DR-11 resolved, no blocking finding. The PRD amendment was not changed.

| ID | Answer in rev 3 | Where |
| --- | --- | --- |
| P4-DR-12 | No claim of complete protection by locks; a new ID is checked after storing | ADR 0004 §3.7, §5; WR-K2, V-9, §12 |
| P4-DR-13 | Rule for late answers and for waiting for a lock | WR-C8, WR-P5, WR-R6, V-13 |
| P4-DR-14 | Every screen has a way back | WR-W5, V-13 |
| P4-DR-15 | A delete that the browser cannot save; data of a newer version | WR-T6, WR-K5, V-9; ADR 0004 §3.7 |
| P4-DR-16 | The language switch is the stated exception; choices are sent one after the other | WR-C6, WR-L6, V-11, V-15 |
| P4-DR-17 | Reference in WR-T6; versions of platform packages; the test value | WR-T6, WR-K1; ADR 0004 §3.1, §3.7 |

**Third independent review,** 2026-12-24, on rev 3: `DRAFT_SPEC_READY`, P4-DR-12 to P4-DR-17 resolved. P4-DR-18 ("going back starts no call" contradicted the fresh reading of WR-P1 and WR-M5) is corrected in rev 4: WR-W5, V-13, §7.

One further change by the author in rev 3, not from a finding: a screen addresses a profile by a handle and not by its position in the list, so that a late answer cannot affect another profile (ADR 0004 §3.8, V-9).
