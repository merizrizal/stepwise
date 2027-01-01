// The play screen with the words hidden as for the check without reading (WR-A1, V-20): the style that the review command adds to the build is added here, and
// then every text of the page is gone through, whatever it says. So a word that a later change
// brings to one of these states is found as well. Numerals stay painted: the number of the level,
// the counter and the count of a repeat.
//
// Each state is reached by the taps of the page on a real server. The answers to a run, and two
// to the reading of a level, are of this test: the server does not judge them. An import beside
// the server gives the level a new version.
//
// The IDs here are real ones of temporary databases. No test gives one to expect().

import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import type { Pathway } from "../src/keys.ts";
import type { BlockType } from "../src/play/program.ts";
import { nicknameWord } from "../src/text.ts";
import { translations } from "../src/translations.ts";
import {
  importLevels,
  type LevelContent,
  solveBefore,
  testLevels,
  testTree,
  writeTree,
} from "./support/levels.ts";
import { listOf, makeProfiles, openWithList } from "./support/profiles.ts";
import { test as base, expect, type StepwiseServer, startServer } from "./support/server.ts";
import {
  board,
  card,
  choice,
  control,
  paletteBlock,
  resultArea,
  runControl,
} from "./support/visit-screens.ts";

const { blockNames, editorRefusals, errors, levelRefusals, pictures, successTexts, hintTexts } =
  translations;

const test = base.extend({
  server: async ({ place }, use) => {
    const server = await startServer(place, { levels: writeTree(testTree) });
    await use(server);
    await server.stop();
  },
});

test.afterEach(async ({ context, recorder }) => {
  // What the pages have to report comes first.
  await recorder.findings();
  await Promise.all(context.pages().map((page) => page.goto("about:blank")));
});

// The texts of the page, each the text that one element holds by itself or that its style puts
// before or behind it. written: all that are laid out, painted or not. painted: those whose
// letters can be seen.
const textsOf = (page: Page) =>
  page.evaluate(() => {
    const written: string[] = [];
    const painted: string[] = [];
    const add = (words: string, style: CSSStyleDeclaration) => {
      if (words === "") {
        return;
      }
      written.push(words);
      if (style.webkitTextFillColor !== "rgba(0, 0, 0, 0)" && style.visibility !== "hidden") {
        painted.push(words);
      }
    };
    for (const element of [document.body, ...document.body.querySelectorAll("*")]) {
      if (!element.checkVisibility()) {
        continue;
      }
      const own = [...element.childNodes].filter((node) => node.nodeType === Node.TEXT_NODE);
      // The lines of the code count as one space (GR-V2).
      const words = own.map((node) => node.textContent).join("");
      add(words.replace(/\s+/g, " ").trim(), getComputedStyle(element));
      for (const part of ["::before", "::after"]) {
        const style = getComputedStyle(element, part);
        const content = /^"(.*)"$/s.exec(style.content)?.[1] ?? "";
        add(content.trim(), style);
      }
    }
    return { written, painted: painted.sort() };
  });

// The state is there: each of these words stands on the page. And nothing but these numerals is
// painted.
async function expectOnlyNumerals(
  page: Page,
  words: readonly string[],
  numerals: readonly string[],
): Promise<void> {
  await expect
    .poll(async () => {
      const { written } = await textsOf(page);
      return words.filter((one) => !written.includes(one));
    })
    .toEqual([]);
  expect((await textsOf(page)).painted).toEqual([...numerals].sort());
}

interface Answer {
  readonly status: number;
  readonly json: object;
  readonly headers?: Record<string, string>;
}

const refusal = (status: number, code: string): Answer => ({ status, json: { error: { code } } });
// A result without steps, which is shown at once.
const ending = (outcome: string): Answer => ({
  status: 200,
  json: { outcome, star: false, block_count: 2, steps: [] },
});

const levels = (page: Page) => page.locator("ol").getByRole("button");

async function add(page: Page, ...blocks: readonly BlockType[]): Promise<void> {
  for (const block of blocks) {
    await paletteBlock(page, block).click();
  }
}

// A new player who stands at this level, on the map, with the style of the review command added.
// Runs and readings of a level get the next answer that the test has set, if there is one.
async function arrive(page: Page, server: StepwiseServer, pathway: Pathway, position: number) {
  // The very style that the review command adds to the build for that check.
  const review = readFileSync(new URL("./support/review.ts", import.meta.url), "utf8");
  const noWords = /const noWords = `([^`]*)`;/.exec(review)?.[1] ?? "";
  expect(noWords).toContain("-webkit-text-fill-color: transparent");
  await page.route("**/assets/review.css", (route) =>
    route.fulfill({ contentType: "text/css", body: noWords }),
  );
  const next: { run?: Answer; level?: Answer | undefined } = {};
  await page.route("**/api/v1/runs", (route) =>
    next.run === undefined ? route.fallback() : route.fulfill(next.run),
  );
  await page.route("**/api/v1/levels/*", (route) =>
    next.level === undefined ? route.fallback() : route.fulfill(next.level),
  );
  const [profile] = await makeProfiles(server, "id");
  if (profile === undefined) {
    throw new Error("No player was made.");
  }
  await solveBefore(server, profile.id(), testTree, pathway, position);
  await openWithList(page, listOf([{ profile }]));
  await page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const link = document.createElement("link");
        link.rel = "stylesheet";
        link.href = "/assets/review.css";
        link.onload = resolve;
        link.onerror = reject;
        document.head.append(link);
      }),
  );
  await card(page, 0).click();
  await choice(page, "id", pathway).click();
  const open = () =>
    levels(page)
      .nth(position - 1)
      .click();
  const run = async (answer: Answer) => {
    next.run = answer;
    await runControl(page, "run").click();
  };
  return { next, open, run, nickname: nicknameWord(profile.nickname, "id") };
}

// The level at this place of a pathway after an import that lets it take fewer blocks.
async function narrow(
  server: StepwiseServer,
  pathway: Pathway,
  position: number,
  content: LevelContent,
  maxBlocks: number,
): Promise<void> {
  const order = testTree[pathway].map((level, at) =>
    at === position - 1 ? { id: level.id, contents: [content, { ...content, maxBlocks }] } : level,
  );
  await importLevels(server, { ...testTree, [pathway]: order });
}

test("hidden words: for the older pathway no word of the play screen is painted, in the failed and the refused reading, the editor and its refusals, each hint, the success, each message of a run, try again and the note of a changed level, while the numerals are (replaced answers)", async ({
  page,
  server,
}) => {
  const { next, open, run, nickname } = await arrive(page, server, "builder", 4);
  const [content] = testLevels.builderRepeat.contents as readonly [LevelContent];
  const tryAgain = pictures.tryAgain.id;
  const back = () => control(page, "back").click();

  next.level = refusal(500, "internal_error");
  await open();
  await expectOnlyNumerals(page, [nickname, errors.general.id, tryAgain], ["4"]);
  await back();
  next.level = refusal(404, "unknown_level");
  await open();
  await expectOnlyNumerals(page, [levelRefusals.levelGone.id], ["4"]);
  await back();
  next.level = undefined;
  await open();
  await expect(board(page)).toBeVisible();

  await add(page, "repeat", "move");
  const { move, turn_left, turn_right, repeat } = blockNames;
  const words = [move.id, turn_left.id, turn_right.id, repeat.id, "repeat 2 { move() }"];
  const numerals = ["4", "2", "2/20"];
  await expectOnlyNumerals(page, [nickname, ...words], numerals);
  // The place is inside the repeat, and this level has no nesting.
  await add(page, "repeat");
  await expectOnlyNumerals(page, [editorRefusals.noRepeatHere.id], numerals);

  for (const outcome of ["hit_wall", "left_grid", "ended_short", "step_limit"] as const) {
    await run(ending(outcome));
    await expectOnlyNumerals(page, [hintTexts[outcome].id], numerals);
  }
  await run(ending("reached_goal"));
  await expectOnlyNumerals(page, [successTexts.reachedGoal.id], numerals);

  await run(refusal(500, "internal_error"));
  await expectOnlyNumerals(page, [errors.general.id], numerals);
  await run(refusal(422, "invalid_program"));
  await expectOnlyNumerals(page, [errors.general.id], numerals);
  await run(refusal(409, "level_version_outdated"));
  await expectOnlyNumerals(page, [levelRefusals.levelChanged.id, tryAgain], numerals);
  // The level is read again, and the program of the success is not kept.
  await control(page, "tryAgain").click();
  await expect(page.getByText(levelRefusals.levelChanged.id)).toHaveCount(0);

  await run(refusal(404, "unknown_level"));
  await expectOnlyNumerals(page, [levelRefusals.levelGone.id], ["4", "0/20"]);
  await back();
  await open();
  await expect(board(page)).toBeVisible();
  await run(refusal(403, "level_locked"));
  await expectOnlyNumerals(page, [levelRefusals.levelLocked.id], ["4", "0/20"]);
  await back();
  await open();
  await expect(board(page)).toBeVisible();
  await run({
    ...refusal(429, "rate_limited"),
    json: { error: { code: "rate_limited", limit: "run_player" } },
    headers: { "Retry-After": "600" },
  });
  await expectOnlyNumerals(page, [errors.rateLimited.id], ["4", "0/20"]);

  // A program of six blocks is kept, and the level then takes five.
  await add(page, "move", "move", "move", "move", "move", "move");
  await back();
  await narrow(server, "builder", 4, content, 5);
  await open();
  await expectOnlyNumerals(page, [levelRefusals.levelChanged.id], ["4", "0/5"]);
  await add(page, "move", "move", "move", "move", "move", "move");
  await expectOnlyNumerals(page, [editorRefusals.programFull.id], ["4", "5/5"]);
});

test("hidden words: for the youngest pathway the numerals alone are painted on the play screen, also with a refusal of the editor, a hint, the success, a message of a run, try again and the note of a changed level (replaced answers)", async ({
  page,
  server,
}) => {
  const { open, run, nickname } = await arrive(page, server, "explorer", 9);
  const [content] = testLevels.explorerRepeat.contents as readonly [LevelContent];
  await open();
  await expect(board(page)).toBeVisible();

  await add(page, "repeat", "move");
  const numerals = ["9", "2", "2/12"];
  await expectOnlyNumerals(page, [nickname], numerals);
  await add(page, "repeat");
  await expect(
    page.getByRole("img", {
      name: translations.editorRefusalPictures.noRepeatHere.id,
      exact: true,
    }),
  ).toBeVisible();
  await expectOnlyNumerals(page, [], numerals);
  await run(ending("hit_wall"));
  await expect(resultArea(page).locator("img")).toHaveCount(1);
  await expectOnlyNumerals(page, [], numerals);
  await run(ending("reached_goal"));
  await expect(resultArea(page).locator("img")).toHaveCount(2);
  await expectOnlyNumerals(page, [], numerals);
  await run(refusal(409, "level_version_outdated"));
  await expectOnlyNumerals(page, [levelRefusals.levelChanged.id, pictures.tryAgain.id], numerals);

  await control(page, "tryAgain").click();
  await expect(page.getByText(levelRefusals.levelChanged.id)).toHaveCount(0);
  await add(page, "move", "move", "move", "move", "move", "move");
  await control(page, "back").click();
  await narrow(server, "explorer", 9, content, 5);
  await open();
  await expectOnlyNumerals(page, [levelRefusals.levelChanged.id], ["9", "0/5"]);
});
