# 04. Web App Shell

**Phase boundary:** PROPOSED.
**Authority:** This file is a roadmap phase, not an approved implementation task contract.
**Source requirements:** PRD v0.2 (`docs/prd.md`) — Goal (play within one minute, no sign-up), Users and pathways, FR-01, FR-02, FR-03, FR-14, FR-15, SP-01, SP-03, SP-05, SP-06, NFR-03, NFR-04; owner decision D-01 (React); PRD suggested chunk 6.
**Decisions applied:** D-05 (new recovery code on each show), D-09 (up to 4 profiles per browser), D-11 (language per profile with device default), D-13 (frontend CI jobs).
**Decision gaps:** Build tool and styling approach are open proposals for the spec.

## 04.1 Goal

A React web app that takes a child from opening the page to a level map with no sign-up, in Bahasa Indonesia or English.

Target outcome:

```text
open app (device language) -> first visit: anonymous profile created
                           -> later visits: pick profile by avatar, or "new player"
  -> choose pathway -> level map (solved / current / locked, stars)
  -> settings (language, new recovery code, delete)
```

## 04.2 Estimate

```text
3.5–6 engineer-days
21–36 focused hours
```

## 04.3 Scope

Included:

* React app scaffold with TypeScript (proposed build tool: Vite), typed API client for v1.
* Translation file for Bahasa Indonesia and English, language switch on the start screen and in settings, missing-key check.
* Start screen with profile picker, pathway choice (Explorer / Builder), level map, settings screen with recovery code and delete profile.
* Up to 4 stored profile IDs so progress survives a reload; recovery-code entry on a new device.
* Frontend tests and the translation-key check added to the GitHub Actions workflow (D-13).

Excluded:

* The board, editor and animation (Phase 05). Level text content (Phase 06). Sound (out of scope).

## 04.4 Assumptions

- [ ] Recovery-code entry uses a fixed-character keypad or a field limited to the Crockford Base32 alphabet (case-insensitive, O as 0, I/L as 1), which is not free text under SP-01. Confirm in spec.
- [ ] Anyone using the device can open any profile stored on it (accepted in D-09).
- [ ] Explorer screens need no reading: icons and pictures only.
- [ ] No third-party fonts, analytics or CDN scripts are loaded at runtime (SP-04); assets are bundled.

## 04.5 Ordered Tasks

### Step 1 - App scaffold and API client

Estimate:

```text
0.5–1 engineer-day
3–6 hours
```

Tasks:

- [ ] Create the React + TypeScript app with lint, type-check, unit-test and build commands.
- [ ] Add a typed API client for the v1 endpoints that sends the bearer ID.
- [ ] Proxy API calls to the Go server in development.
- [ ] Add lint, type-check, unit tests and build to the GitHub Actions workflow.

Done when:

- [ ] The app builds and a smoke test calls `/healthz` through the client.

### Step 2 - Translations

Estimate:

```text
0.5–1 engineer-day
3–6 hours
```

Tasks:

- [ ] Add one translation file per language with shared keys; Bahasa Indonesia is the default.
- [ ] Add a test that fails on any key missing in either language or any hard-coded UI string; run it in CI.
- [ ] Remember the last language used as the device default (D-11).
- [ ] Send the current language when creating a profile; save changes with `PATCH /players/me`; switch to a profile's language when it is opened.

Done when:

- [ ] Switching language updates every visible string and persists across reload, and opening a profile with the other language switches the app to it.

### Step 3 - Profile, start screen and pathway choice

Estimate:

```text
1.5–2.5 engineer-days
9–15 hours
```

Tasks:

- [ ] Create a profile automatically on first visit and store the ID in the browser.
- [ ] Store up to 4 profile IDs; the start screen shows each profile's avatar and nickname plus a "new player" button, with no text entry (D-09).
- [ ] Show nickname and avatar; start screen leads to pathway choice in one or two taps.
- [ ] Allow switching pathway at any time with progress kept per pathway.

Done when:

- [ ] A first-time visitor reaches the level map in under one minute with no sign-up; reload keeps the same profile.
- [ ] Two profiles on one browser keep separate progress, and the picker opens the right one.

### Step 4 - Level map and settings

Estimate:

```text
1–1.5 engineer-days
6–9 hours
```

Tasks:

- [ ] Level map showing solved, current and locked levels and stars, without relying on colour alone (NFR-04).
- [ ] Settings: language switch; "show code", which generates a new recovery code and says, in words for Builder and with a picture for Explorer, that the old code stops working (D-05); enter a recovery code; delete profile with a clear confirmation.
- [ ] Check every tap target is at least 48 px and works with touch and mouse.

Done when:

- [ ] Recovery on a second browser restores the same level map; delete removes that profile from the picker, and deleting the last profile returns the app to a fresh first visit.

## 04.6 Phase Definition of Done

This phase is done when:

- [ ] No free-text input, chat, sharing, leaderboard or external link exists in the app (SP-01, SP-03, SP-05).
- [ ] Translation coverage test passes for both languages.
- [ ] The shell works on a 10-inch tablet and a laptop in current Chrome, Safari and Firefox (NFR-03).

## 04.7 Risks

| Risk | Mitigation |
| ---- | ---------- |
| React drag-and-drop and UI libraries pull in tracking or external assets | Review dependencies for network calls; bundle everything |
| Losing the stored ID loses progress for children who never saw their code | Make "show code" easy to find in settings (D-05) |
| A code written on paper stops working after "show code" is tapped again | Clear warning before generating a new code |
| Explorer screens drift into needing reading | Review every Explorer screen against "no sentences required" |

## 04.8 Proposed Requirement Coverage and Handoff

| Requirement / AC source | Proposed phase responsibility | Existing accepted behavior / justified deferral | Risk or unapproved decision |
| --- | --- | --- | --- |
| Goal: one minute, no sign-up | Auto profile, short path to map | — | — |
| FR-01, FR-02, FR-03 | Profiles, profile picker, stored IDs, recovery UI | API in 03 | D-05, D-09 |
| FR-14 | Level map | — | — |
| FR-15 | Translation files, switch, device default, saved choice | Content strings in 06 | D-11 |
| SP-01, SP-03, SP-05, SP-06 | Built into shell | Final review in 07 | Recovery-code input vs SP-01 |
| NFR-03, NFR-04 | Device and accessibility checks | Final check in 07 | — |
| D-01 | React app | — | Build tool proposed, not approved |

A scope-ready verdict and a separately approved task contract are still required before implementation.
