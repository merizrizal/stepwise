# 04. Web App Shell

**Phase boundary:** PROPOSED.
**Authority:** This file is a roadmap phase, not an approved implementation task contract.
**Source requirements:** PRD rev 20 — Goal (play within one minute, no sign-up), Users and pathways, FR-01, FR-02, FR-03, FR-14, FR-15, SP-01, SP-03, SP-05, SP-06, NFR-03, NFR-04; owner decision D-01 (React); PRD suggested chunk 6.
**Decision gaps:** G-02 (when the recovery code can be shown). Build tool and styling approach are open proposals for the spec.

## 04.1 Goal

A React web app that takes a child from opening the page to a level map with no sign-up, in Bahasa Indonesia or English.

Target outcome:

```text
open app -> anonymous profile created -> choose language -> choose pathway
  -> level map (solved / current / locked, stars) -> settings (recovery code, delete)
```

## 04.2 Estimate

```text
3–5 engineer-days
18–30 focused hours
```

## 04.3 Scope

Included:

* React app scaffold with TypeScript (proposed build tool: Vite), typed API client for v1.
* Translation file for Bahasa Indonesia and English, language switch on the start screen and in settings, missing-key check.
* Start screen, pathway choice (Explorer / Builder), level map, settings screen with recovery code and delete profile.
* Stored profile ID so progress survives a reload; recovery-code entry on a new device.

Excluded:

* The board, editor and animation (Phase 05). Level text content (Phase 06). Sound (out of scope).

## 04.4 Assumptions

- [ ] Recovery-code entry uses a fixed-character keypad or a field limited to the code alphabet, which is not free text under SP-01. Confirm in spec.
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
- [ ] Add a test that fails on any key missing in either language or any hard-coded UI string.
- [ ] Save the language choice to the profile.

Done when:

- [ ] Switching language updates every visible string and persists across reload.

### Step 3 - Profile, start screen and pathway choice

Estimate:

```text
1–1.5 engineer-days
6–9 hours
```

Tasks:

- [ ] Create a profile automatically on first visit and store the ID in the browser.
- [ ] Show nickname and avatar; start screen leads to pathway choice in one or two taps.
- [ ] Allow switching pathway at any time with progress kept per pathway.

Done when:

- [ ] A first-time visitor reaches the level map in under one minute with no sign-up; reload keeps the same profile.

### Step 4 - Level map and settings

Estimate:

```text
1–1.5 engineer-days
6–9 hours
```

Tasks:

- [ ] Level map showing solved, current and locked levels and stars, without relying on colour alone (NFR-04).
- [ ] Settings: language switch, show recovery code (per G-02), enter a recovery code, delete profile with a clear confirmation.
- [ ] Check every tap target is at least 48 px and works with touch and mouse.

Done when:

- [ ] Recovery on a second browser restores the same level map; delete returns the app to a fresh first visit.

## 04.6 Phase Definition of Done

This phase is done when:

- [ ] No free-text input, chat, sharing, leaderboard or external link exists in the app (SP-01, SP-03, SP-05).
- [ ] Translation coverage test passes for both languages.
- [ ] The shell works on a 10-inch tablet and a laptop in current Chrome, Safari and Firefox (NFR-03).

## 04.7 Risks

| Risk | Mitigation |
| ---- | ---------- |
| React drag-and-drop and UI libraries pull in tracking or external assets | Review dependencies for network calls; bundle everything |
| Losing the stored ID loses progress for children who never saw their code | Make the recovery code easy to find in settings; G-02 decides how |
| Explorer screens drift into needing reading | Review every Explorer screen against "no sentences required" |

## 04.8 Proposed Requirement Coverage and Handoff

| Requirement / AC source | Proposed phase responsibility | Existing accepted behavior / justified deferral | Risk or unapproved decision |
| --- | --- | --- | --- |
| Goal: one minute, no sign-up | Auto profile, short path to map | — | — |
| FR-01, FR-02, FR-03 | Profile, stored ID, recovery UI | API in 03 | G-02 |
| FR-14 | Level map | — | — |
| FR-15 | Translation files, switch, saved choice | Content strings in 06 | — |
| SP-01, SP-03, SP-05, SP-06 | Built into shell | Final review in 07 | Recovery-code input vs SP-01 |
| NFR-03, NFR-04 | Device and accessibility checks | Final check in 07 | — |
| D-01 | React app | — | Build tool proposed, not approved |

A scope-ready verdict and a separately approved task contract are still required before implementation.
