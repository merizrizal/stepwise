// What follows a success, on the built app with a real Stepwise server: the star of this run, the
// next level as the list of the server gives it, "play again", and what each of them leaves behind.
// Playbacks are skipped to their end, so no test waits for one. Answers that a test makes or holds
// itself are named as replaced or held.

import type { Page } from "@playwright/test";
import type { Language, Pathway } from "../src/keys.ts";
import type { BlockType } from "../src/play/program.ts";
import { translations } from "../src/translations.ts";
import { holdAnswers } from "./support/held.ts";
import {
  importLevels,
  type LevelContent,
  listLevels,
  solveBefore,
  solveLevel,
  type TreePlan,
  testLevels,
  testTree,
  writeTree,
} from "./support/levels.ts";
import { listOf, type MadeProfile, makeProfiles, openWithList } from "./support/profiles.ts";
import { test as base, expect, type StepwiseServer, startServer } from "./support/server.ts";
import {
  board,
  card,
  characterAt,
  choice,
  control,
  counter,
  deleteOnServer,
  expectNoResult,
  expectResult,
  paletteBlock,
  programBlocks,
  programOnPage,
  resultArea,
  runControl,
  type ShownStar,
} from "./support/visit-screens.ts";

const { pictures, resultPictures, successTexts } = translations;

const runPath = "/api/v1/runs";
const listPath = (pathway: Pathway) => `/api/v1/pathways/${pathway}/levels`;

const test = base.extend<{ plan: TreePlan }>({
  plan: [testTree, { option: true }],
  server: async ({ place, plan }, use) => {
    const server = await startServer(place, { levels: writeTree(plan) });
    await use(server);
    await server.stop();
  },
});

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
});

test.afterEach(async ({ context, recorder }) => {
  // What the pages have to report comes first.
  await recorder.findings();
  await Promise.all(context.pages().map((page) => page.goto("about:blank")));
});

const levels = (page: Page) => page.locator("ol").getByRole("button");
const numberOnPage = (page: Page) => page.locator("main p[translate='no']");
const message = (page: Page) => page.getByRole("status").nth(1);
const wayOn = (page: Page, name: "playAgain" | "nextLevel", language: Language = "id") =>
  page.getByRole("button", { name: resultPictures[name][language], exact: true });
// The place of the next level: what stands behind the result.
const nextPlace = (page: Page) => page.locator("main div[tabindex='-1'] + div");
const waiting = (page: Page) =>
  nextPlace(page).getByRole("img", { name: pictures.waiting.id, exact: true });

const rests = (page: Page, name: "run" | "skip" | "backToStart", isResting: boolean) =>
  expect(runControl(page, name)).toHaveAttribute("aria-disabled", String(isResting));

async function openLevel(page: Page, position: number): Promise<void> {
  await levels(page)
    .nth(position - 1)
    .click();
  await expect(board(page)).toBeVisible();
}

// A new player who has solved every level before this one, on the screen of this one.
async function arriveAt(
  page: Page,
  server: StepwiseServer,
  plan: TreePlan,
  { pathway = "explorer" as Pathway, position = 1 } = {},
): Promise<MadeProfile> {
  const [profile] = (await makeProfiles(server, "id")) as [MadeProfile];
  if (position > 1) {
    await solveBefore(server, profile.id(), plan, pathway, position);
  }
  await openWithList(page, listOf([{ profile }]));
  await card(page, 0).click();
  await choice(page, "id", pathway).click();
  await openLevel(page, position);
  return profile;
}

async function build(page: Page, blocks: readonly BlockType[]): Promise<void> {
  for (const block of blocks) {
    await paletteBlock(page, block).click();
  }
}

const [walls] = testLevels.wallsAndTurns.contents as readonly [LevelContent];
const way = walls.way.map(({ type }) => type);
// The same way with two turns more that change nothing, which is too long for the star.
const longer = (walls.longerWay ?? []).map(({ type }) => type);

// Takes every block of a program without a repeat away.
async function empty(page: Page): Promise<void> {
  const remove = page.getByRole("button", {
    name: translations.editorPictures.remove.id,
    exact: true,
  });
  while ((await programBlocks(page).count()) > 0) {
    await programBlocks(page).first().click();
    await remove.click();
  }
}

// Run, and to the end of the playback by a tap.
async function runToEnd(page: Page): Promise<void> {
  await runControl(page, "run").click();
  await rests(page, "skip", false);
  await runControl(page, "skip").click();
}

async function expectSuccess(
  page: Page,
  star: ShownStar,
  pathway: Pathway = "explorer",
): Promise<void> {
  await expectResult(page, pathway, "reached_goal", "id", star);
}

// What stands on a success without a next level: no such control, no waiting sign, no message, and
// the way to the map marked as the main one, which leads there.
async function expectMapAsMainWay(page: Page): Promise<void> {
  await expect(wayOn(page, "playAgain")).toBeVisible();
  await expect(wayOn(page, "nextLevel")).toHaveCount(0);
  await expect(nextPlace(page)).toBeEmpty();
  await expect(message(page)).toBeEmpty();
  const back = control(page, "back");
  await expect(back).not.toHaveCSS("box-shadow", "none");
  await back.click();
  await expect(control(page, "settings")).toBeVisible();
  await expect(message(page)).toBeEmpty();
}

test("success: the star is the one of this run, also the empty one after a star was earned before, which the map keeps, and none without a star target, with no number for it anywhere", async ({
  page,
  server,
}) => {
  const profile = await arriveAt(page, server, testTree);
  // The way to the map is not marked before a result.
  await expect(control(page, "back")).toHaveCSS("box-shadow", "none");
  await build(page, way);
  await runToEnd(page);
  await expectSuccess(page, "earned");
  await expect(wayOn(page, "nextLevel")).toBeVisible();
  await expect(control(page, "back")).toHaveCSS("box-shadow", "none");

  await wayOn(page, "playAgain").click();
  await build(page, ["turn_left", "turn_right"]);
  await expect(programBlocks(page)).toHaveCount(longer.length);
  await runToEnd(page);
  await expectSuccess(page, "empty");
  // Nothing beside the pictures and their names speaks of the star, and no target is on the page.
  await expect(resultArea(page)).toHaveText("");
  await expect(message(page)).toBeEmpty();
  await expect(counter(page)).toHaveText(`${longer.length}/${walls.maxBlocks}`);

  await control(page, "back").click();
  const { id, en } = pictures.star;
  await expect(levels(page).first()).toHaveAccessibleName(new RegExp(`, 1, (${id}|${en})$`));

  // The third level has no star target: nothing stands for a star.
  await solveLevel(server, profile.id(), {
    pathway: "explorer",
    id: testLevels.fewBlocks.id,
    star: true,
    content: testLevels.fewBlocks.contents[0],
  });
  await control(page, "back").click();
  await choice(page, "id", "explorer").click();
  await openLevel(page, 3);
  const [bare] = testLevels.noStarTarget.contents as readonly [LevelContent];
  await build(
    page,
    bare.way.map(({ type }) => type),
  );
  await runToEnd(page);
  await expectSuccess(page, "none");
  await expect(resultArea(page).locator("img")).toHaveCount(1);
});

test("success: Builder reads the same sentence with a star and with an empty one", async ({
  page,
  server,
}) => {
  await arriveAt(page, server, testTree, { pathway: "builder" });
  await build(page, Array<BlockType>(5).fill("move"));
  await runToEnd(page);
  await expectSuccess(page, "earned", "builder");
  await wayOn(page, "playAgain").click();
  // Two turns behind the way, which the run never comes to: the blocks count all the same.
  await build(page, ["turn_left", "turn_right"]);
  await runToEnd(page);
  await expectSuccess(page, "empty", "builder");
  await expect(resultArea(page)).toHaveText(successTexts.reachedGoal.id);
});

test("success: each success reads the list once and a repeated playback reads none, back to start takes nothing away, and 'play again', the first change and a new run take the success away, keep the program and send what they should", async ({
  page,
  server,
  recorder,
}) => {
  await arriveAt(page, server, testTree);
  await build(page, way);
  const built = await programOnPage(page);
  const start = await characterAt(page);
  // The map read the list too, so both are counted from the run on.
  const listReads = () => recorder.sent("GET", listPath("explorer")).length;
  const before = listReads();
  const runs = () => recorder.sent("POST", runPath).length;
  const expectWays = async () => {
    await expectSuccess(page, "earned");
    await expect(wayOn(page, "nextLevel")).toBeVisible();
    await expect(wayOn(page, "playAgain")).toBeVisible();
  };
  const expectTakenAway = async () => {
    await expectNoResult(page);
    await expect.poll(() => characterAt(page)).toBe(start);
  };

  await runToEnd(page);
  await expectWays();
  expect(listReads()).toBe(before + 1);

  for (let again = 0; again < 2; again += 1) {
    await runControl(page, "backToStart").click();
    await expectTakenAway();
    await runControl(page, "skip").click();
    await expectWays();
  }
  // A choice of a block leaves the program, and so the success.
  await programBlocks(page).first().click();
  await expectWays();
  await programBlocks(page).first().click();
  expect([listReads(), runs()]).toEqual([before + 1, 1]);
  // The blocks are those that were built; the chosen one and the place moved with the choice.
  const kept = await programOnPage(page);
  const blocksOnly = (text: string) => text.replace(/[*|]/g, "").replace(/\s+/g, " ").trim();
  expect(blocksOnly(kept)).toBe(blocksOnly(built));

  await wayOn(page, "playAgain").click();
  await expectTakenAway();
  await expect(runControl(page, "run")).toBeFocused();
  await rests(page, "run", false);
  await rests(page, "backToStart", true);
  expect(await programOnPage(page)).toBe(kept);

  await runToEnd(page);
  await expectWays();
  expect([listReads(), runs()]).toEqual([before + 2, 2]);

  // The first change of the program.
  await build(page, ["move"]);
  await expectTakenAway();
  await expect(wayOn(page, "playAgain")).toHaveCount(0);
  await expect(programBlocks(page)).toHaveCount(way.length + 1);
  expect([listReads(), runs()]).toEqual([before + 2, 2]);
  await empty(page);
  await build(page, way);

  await runToEnd(page);
  await expectWays();
  // Run after a success takes it away and sends one request.
  const held = await holdAnswers(page, runPath, "POST");
  await runControl(page, "run").click();
  await expect.poll(held.count).toBe(1);
  await expectTakenAway();
  expect([listReads(), runs()]).toEqual([before + 3, 4]);
  await held.release();
  await rests(page, "skip", false);
  await runControl(page, "skip").click();
  await expectWays();
  expect([listReads(), runs()]).toEqual([before + 4, 4]);
});

// The first level of the youngest pathway, a new level behind it in its second version, and then
// what stood behind the first one.
const added = "explorer-added";
const [straight] = testLevels.noStarTarget.contents as readonly [LevelContent];
const putBehind: TreePlan = {
  ...testTree,
  explorer: [
    testLevels.wallsAndTurns,
    { id: added, contents: [straight, { ...straight, maxBlocks: 9 }] },
    ...testTree.explorer.slice(1),
  ],
};

test("success: the next level is the entry of the list behind the solved one, also one that an import has just put there, opened with its ID, version and position as a new visit that has nothing of the old one", async ({
  page,
  server,
  recorder,
}) => {
  await arriveAt(page, server, testTree);
  await build(page, way);
  await runControl(page, "run").click();
  await rests(page, "skip", false);
  // Put behind while the playback runs, before the list is read.
  await importLevels(server, putBehind);
  await runControl(page, "skip").click();
  await expectSuccess(page, "earned");
  await wayOn(page, "nextLevel").click();

  await expect(numberOnPage(page)).toHaveText("2");
  await expect(board(page)).toBeVisible();
  await expect(page.getByRole("main")).toBeFocused();
  await expectNoResult(page);
  await expect(programBlocks(page)).toHaveCount(0);
  await expect(counter(page)).toHaveText("0/9");
  const { x, y, direction } = straight.start;
  await expect.poll(() => characterAt(page)).toBe(`${x},${y} ${direction}`);
  await rests(page, "run", false);
  await expect(wayOn(page, "playAgain")).toHaveCount(0);
  await expect(wayOn(page, "nextLevel")).toHaveCount(0);
  await expect(nextPlace(page)).toHaveCount(0);
  await expect(message(page)).toBeEmpty();
  expect(recorder.sent("GET", `/api/v1/levels/${added}`)).toHaveLength(1);

  await build(page, ["move"]);
  await runControl(page, "run").click();
  await expect.poll(() => recorder.sent("POST", runPath).length).toBe(2);
  expect(JSON.parse(recorder.sent("POST", runPath)[1] as string)).toEqual({
    level_id: added,
    level_version: 2,
    program: { blocks: [{ type: "move" }] },
  });
});

const short: TreePlan = {
  explorer: [testLevels.wallsAndTurns, testLevels.fewBlocks],
  builder: [{ id: "builder-only" }],
};

test.describe(() => {
  test.use({ plan: short });

  test("success: after the last level of a pathway, also of one with one level only, there is no next level and no error, and the map is the main way", async ({
    page,
    server,
  }) => {
    const profile = await arriveAt(page, server, short, { pathway: "builder" });
    await build(page, Array<BlockType>(5).fill("move"));
    await runToEnd(page);
    await expectSuccess(page, "earned", "builder");
    await expectMapAsMainWay(page);

    await solveBefore(server, profile.id(), short, "explorer", 2);
    await control(page, "back").click();
    await choice(page, "id", "explorer").click();
    await openLevel(page, 2);
    const [few] = testLevels.fewBlocks.contents as readonly [LevelContent];
    await build(
      page,
      few.way.map(({ type }) => type),
    );
    await runToEnd(page);
    await expectSuccess(page, "earned");
    await expectMapAsMainWay(page);
  });
});

test("success: a list that cannot be read, that does not hold the level or that says the next one is locked gives no control and no error, and a star that does not fit the count is shown as it came (replaced answers)", async ({
  page,
  server,
}) => {
  const profile = await arriveAt(page, server, testTree);
  const real = { pathway: "explorer", levels: await listLevels(server, profile.id(), "explorer") };
  const [first, second, ...others] = real.levels;
  const address = `**${listPath("explorer")}`;
  const lists = [
    ["lost", undefined],
    ["without the level", { ...real, levels: [second, ...others] }],
    ["with the next one locked", { ...real, levels: [first, { ...second, state: "locked" }] }],
  ] as const;
  // The server says that the longer way earned a star.
  await page.route(`**${runPath}`, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), star: true } });
  });
  for (const [what, json] of lists) {
    await test.step(what, async () => {
      await build(page, longer);
      await page.route(
        address,
        (route) => (json === undefined ? route.abort("connectionreset") : route.fulfill({ json })),
        { times: 1 },
      );
      await runToEnd(page);
      await expectSuccess(page, "earned");
      await expectMapAsMainWay(page);
      await openLevel(page, 1);
      // The program of a solved level is not kept for another visit.
      await expect(programBlocks(page)).toHaveCount(0);
    });
  }
});

test("success: while the list is read a waiting sign stands where the next level comes, nothing moves when it comes or does not, and the way to the map works (held answers)", async ({
  page,
  server,
}) => {
  await arriveAt(page, server, testTree);
  const lists = await holdAnswers(page, listPath("explorer"), "GET");
  // Everything around the place, which must stand still.
  const boxes = () =>
    Promise.all(
      [
        nextPlace(page),
        resultArea(page),
        wayOn(page, "playAgain"),
        board(page),
        runControl(page, "run"),
        paletteBlock(page, "move"),
      ].map((one) => one.boundingBox()),
    );
  for (const viewport of [
    { width: 1366, height: 768 },
    { width: 800, height: 1280 },
  ]) {
    await page.setViewportSize(viewport);
    await build(page, way);
    await runToEnd(page);
    await expect.poll(lists.count).toBe(1);
    await expect(waiting(page)).toBeVisible();
    await expect(wayOn(page, "nextLevel")).toHaveCount(0);
    await expect(control(page, "back")).toHaveAttribute("aria-disabled", "false");
    const held = await boxes();
    await lists.release();
    await expect(wayOn(page, "nextLevel")).toBeVisible();
    await expect(waiting(page)).toHaveCount(0);
    // The control stands exactly in the place of the sign.
    expect(await boxes()).toEqual(held);
    expect(await wayOn(page, "nextLevel").boundingBox()).toEqual(held[0]);
    await wayOn(page, "playAgain").click();
    await empty(page);
  }

  // To the map while the list is read: the late answer changes nothing there.
  await build(page, way);
  await runToEnd(page);
  await expect(waiting(page)).toBeVisible();
  await control(page, "back").click();
  // The map reads the list for itself, and that answer is held too.
  await expect.poll(lists.count).toBe(2);
  await lists.release();
  await expect(levels(page).first()).toBeVisible();
  await expect(message(page)).toBeEmpty();
  await openLevel(page, 1);
  await expectNoResult(page);
});

test("success: a player who is deleted before the list is read is led to the start screen, and the card is marked", async ({
  page,
  server,
}) => {
  const profile = await arriveAt(page, server, testTree);
  await build(page, way);
  await runControl(page, "run").click();
  await rests(page, "skip", false);
  await deleteOnServer(server, profile);
  const answered = page.waitForResponse(
    (one) => new URL(one.url()).pathname === listPath("explorer"),
  );
  await runControl(page, "skip").click();
  expect((await answered).status()).toBe(401);
  await expect(card(page, 0)).toHaveAccessibleName(new RegExp(pictures.removeCard.id));
  // The start screen has no place for a result, and nothing of the level is left.
  await expect(resultArea(page)).toHaveCount(0);
  await expect(paletteBlock(page, "move")).toHaveCount(0);
  await expect(message(page)).toBeEmpty();
});
