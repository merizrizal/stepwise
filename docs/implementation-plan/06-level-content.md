# 06. Level Content

**Phase boundary:** PROPOSED.
**Authority:** This file is a roadmap phase, not an approved implementation task contract.
**Source requirements:** PRD v0.2 (`docs/prd.md`) — Goal (15 levels per pathway, pacing), Users and pathways table (unlock levels for repeat and nested repeat, grid sizes), FR-05, FR-06, FR-12 (hint text), FR-15 (both languages); PRD DoD items 1 and 7; PRD suggested chunk 9.
**Decisions applied:** D-03 (levels authored as versioned JSON in the repository and imported into the DB), D-04 (new version vs new level ID), D-07 (block counting), D-08 (reference solution per level).
**Decision gaps:** G-05 (step limit confirmed by real levels).

## 06.1 Goal

All 30 levels and all hints, in Bahasa Indonesia and English, each level validated and proven solvable.

Target outcome:

```text
level designs -> JSON in repo with reference solutions -> CI validation + solvability -> imported to DB
  -> hints per outcome and age in both languages -> no missing keys
```

## 06.2 Estimate

```text
3–5 engineer-days
18–30 focused hours
```

## 06.3 Scope

Included:

* 15 Explorer levels: sequencing first, `repeat` from level 9; grids 5×5 to 6×6; max 12 blocks.
* 15 Builder levels: `repeat` from level 4, nested repeat from level 9; grids 6×6 to 8×8; max 20 blocks.
* Star targets for levels where a shorter solution exists.
* Hints for each failure outcome for each pathway, plus any level titles, in both languages.

Excluded:

* Level editor and user-made levels (out of scope). Read-aloud audio.

## 06.4 Assumptions

- [ ] Hints are per outcome and pathway, not per level, as FR-12 reads; per-level hints would need owner approval.
- [ ] A native Bahasa Indonesia speaker reviews the Indonesian text for children's reading level.
- [ ] Explorer picture hints can be built from simple bundled illustrations or icons.

## 06.5 Ordered Tasks

### Step 1 - Level progression design

Estimate:

```text
1 engineer-day
6 hours
```

Tasks:

- [ ] Write a one-line purpose for each of the 30 levels (concept introduced, grid size, blocks allowed).
- [ ] Check the progression against the pathway table: when repeat and nested repeat unlock, max program lengths, grid size ranges.

Done when:

- [ ] The progression table is reviewed and approved by the owner.

### Step 2 - Author and check levels

Estimate:

```text
1–2 engineer-days
6–12 hours
```

Tasks:

- [ ] Author all 30 level definitions as JSON in the repository, each with a reference solution (D-03, D-08).
- [ ] Set star targets from the shortest reference solution, counted with the D-07 rule; review any advisory-search warning about a shorter program.
- [ ] Run validation and the solvability check on every level in CI.
- [ ] Record the longest step count of any intended solution to confirm or challenge the 200-step limit (G-05).

Done when:

- [ ] All 30 levels pass validation and solvability (PRD DoD item 1) and import into the DB.

### Step 3 - Hints and text in two languages

Estimate:

```text
1–2 engineer-days
6–12 hours
```

Tasks:

- [ ] Write Builder hints for `hit_wall`, `left_grid`, `ended_short` and `step_limit` in both languages.
- [ ] Produce Explorer picture hints for the same outcomes.
- [ ] Add all strings to the translation files and run the missing-key check.

Done when:

- [ ] Every screen, hint and level text exists in both languages with no missing keys (PRD DoD item 7).

## 06.6 Phase Definition of Done

This phase is done when:

- [ ] 15 levels per pathway are in the DB, unlocked in order, each solvable.
- [ ] Hints are age-appropriate and exist for every failure outcome in both languages.
- [ ] G-05 is closed with evidence from real levels.

## 06.7 Risks

| Risk | Mitigation |
| ---- | ---------- |
| Difficulty jumps that stop children | Purpose table first; play test in 07 |
| Indonesian text written at the wrong reading level | Native-speaker review |
| Levels are solvable but not by the intended concept (e.g. loops not needed) | Max length and star targets that make the concept worth using |
| A wrong reference solution or a too-easy star target | CI replay fails wrong solutions; advisory search warns about easy stars (D-08) |
| Changing a released level confuses players | Small fixes as a new version; significant redesigns as a new level ID (D-04) |

## 06.8 Proposed Requirement Coverage and Handoff

| Requirement / AC source | Proposed phase responsibility | Existing accepted behavior / justified deferral | Risk or unapproved decision |
| --- | --- | --- | --- |
| Goal: 15 levels per pathway | All 30 levels | — | — |
| FR-05 | Ordered levels | Unlock logic in 03 | — |
| FR-06 | Every level checked | Checker in 01, import in 02 | D-03, D-08 |
| FR-12 | Hint text | Display in 05 | — |
| FR-15 | Both languages | Mechanism in 04 | — |
| DoD items 1, 7 | Verified here | — | — |

A scope-ready verdict and a separately approved task contract are still required before implementation.
