// The whole way of a child on the built app with a real Stepwise server, from a browser that has
// stored nothing: Play, the pathway, the map, a program that fails, its hint, a change, success,
// the next level and back to the map; the same progress after a reload and, with a recovery code,
// in a second browser; and one player in two tabs.
//
// Every step of the child is a tap in a context with touch, on what the screen shows. Nothing is
// forced, no call to the server stands in place of a step, and no answer is replaced. The one
// exception are the keys of a code: typeCode() clicks them from within the page, so that no
// locator is named after a character of the code.
//
// The clock of the page stands, so a playback passes only when the test moves the clock. No test
// waits for one, and "skip" is not tapped.
//
// The codes and IDs here are real ones of temporary databases. No test gives one to expect() and no
// locator is built from one. While a code is on a screen no locator is expected to be anything: such
// a failed expectation writes the page of that moment into a file, before a page can be emptied. The
// screen that shows a code is left as soon as the code is read, and every page is emptied before a
// test ends.
//
// Not proven here: other browsers and devices, and the time that a child needs.

import type { BrowserContext, Locator, Page } from "@playwright/test";
import type { RunOutcome } from "../src/api/play-answers.ts";
import { type Pathway, pathways } from "../src/keys.ts";
import type { BlockType } from "../src/play/program.ts";
import { translations } from "../src/translations.ts";
import { shownCode, typeCode } from "./support/codes.ts";
import { type LevelContent, testLevels, testTree, writeTree } from "./support/levels.ts";
import { storedList } from "./support/profiles.ts";
import { test as base, expect, startServer } from "./support/server.ts";
import { type Recorder, record } from "./support/test.ts";
import { openTwoPages } from "./support/two-pages.ts";
import {
  board,
  card,
  cards,
  characterAt,
  choice,
  control,
  counter,
  expectNoResult,
  expectResult,
  paletteBlock,
  programBlocks,
  programOnPage,
  runControl,
  type ShownStar,
} from "./support/visit-screens.ts";

const { pictures, blockNames, editorPictures, resultPictures } = translations;

const runPath = "/api/v1/runs";

const test = base.extend({
  server: async ({ place }, use) => {
    const server = await startServer(place, { levels: writeTree(testTree) });
    await use(server);
    await server.stop();
  },
});

test.use({ hasTouch: true });

// The second browser of a test.
const others: { readonly context: BrowserContext; readonly recorder: Recorder }[] = [];

test.afterEach(async ({ context, recorder }) => {
  const opened = others.splice(0);
  const contexts = [context, ...opened.map((one) => one.context)];
  const pages = contexts.flatMap((one) => one.pages());
  // The recorder asks each page for a task of it, which needs its time to pass.
  // Only the first browser has a replaced clock.
  await context.clock.resume();
  // What the pages have to report comes first. A failed test writes a page into a file, so every
  // page is left before its context closes.
  const found = await Promise.all(
    [recorder, ...opened.map((one) => one.recorder)].map((one) => one.findings()),
  );
  await Promise.all(pages.map((page) => page.goto("about:blank")));
  await Promise.all(opened.map((one) => one.context.close()));
  expect(found.flat(), "what no page may do").toEqual([]);
});

// From now on the time of the page passes only when the test says so.
async function stopClock(page: Page): Promise<void> {
  await page.clock.pauseAt(Date.now() + 60_000);
}

const levels = (page: Page) => page.locator("ol").getByRole("button");
const level = (page: Page, position: number) => levels(page).nth(position - 1);
const numberOnPage = (page: Page) => page.locator("main p[translate='no']");
const nextLevel = (page: Page) =>
  page.getByRole("button", { name: resultPictures.nextLevel.id, exact: true });
const remove = (page: Page) =>
  page.getByRole("button", { name: editorPictures.remove.id, exact: true });

// The map by the names of its levels, which say what is solved, what is open, what is locked and
// where a star is, and by the stars that are drawn. It is the map of a pathway whose first "solved"
// levels were solved with a star, and the one behind them is open.
async function expectMap(page: Page, pathway: Pathway, solved: number): Promise<void> {
  const names = testTree[pathway].map((_, at) => {
    const position = at + 1;
    return position <= solved
      ? `${pictures.levelSolved.id}, ${position}, ${pictures.star.id}`
      : `${(position === solved + 1 ? pictures.levelCurrent : pictures.levelLocked).id}, ${position}`;
  });
  await expect
    .poll(() => levels(page).evaluateAll((all) => all.map((one) => one.getAttribute("aria-label"))))
    .toEqual(names);
  await expect(page.locator("ol img[src*='/star-']")).toHaveCount(solved);
}

interface First {
  // The first level of the pathway and the one behind it.
  readonly next: string;
  // A program that meets a wall, and where the character stays.
  readonly failing: readonly BlockType[];
  readonly stays: string;
  // How many blocks the child takes away from the end of it, and what it adds then.
  readonly taken: number;
  readonly added: readonly BlockType[];
  readonly goal: string;
}

const typesOf = (content: LevelContent) => content.way.map(({ type }) => type);
const [walls] = testLevels.wallsAndTurns.contents as readonly [LevelContent];
const shortest = typesOf(walls);
const longer = (walls.longerWay ?? []).map(({ type }) => type);
const straight = Array<BlockType>(5).fill("move");

const firstLevels: Readonly<Record<Pathway, First>> = {
  explorer: {
    next: testTree.explorer[1]?.id ?? "",
    failing: ["move", "move", "move"],
    stays: "2,0 east",
    taken: 1,
    added: shortest.slice(2),
    goal: "4,2 east",
  },
  builder: {
    next: testTree.builder[1]?.id ?? "",
    failing: ["move", "move", "turn_right", "move"],
    stays: "2,0 south",
    taken: 2,
    added: straight.slice(2),
    goal: "5,0 east",
  },
};

const namesOf = (blocks: readonly BlockType[]) => blocks.map((block) => blockNames[block].id);
// The names of the blocks of the program, from its start. No program here has a repeat.
const expectProgram = (page: Page, blocks: readonly BlockType[]) =>
  expect
    .poll(() =>
      programBlocks(page).evaluateAll((all) => all.map((one) => one.getAttribute("aria-label"))),
    )
    .toEqual(namesOf(blocks));

type Tap = (target: Locator) => Promise<void>;
const plainTap: Tap = (target) => target.tap();

async function build(page: Page, blocks: readonly BlockType[], tap: Tap): Promise<void> {
  for (const block of blocks) {
    await tap(paletteBlock(page, block));
  }
}

// One tap on Run and the whole playback, and what the server itself has answered.
async function run(page: Page, tap: Tap): Promise<{ outcome: RunOutcome; star: boolean }> {
  const answered = page.waitForResponse((one) => new URL(one.url()).pathname === runPath);
  await tap(runControl(page, "run"));
  const answer = await (await answered).json();
  // The playback has begun, and the time of the page stands until now.
  await expect(runControl(page, "pause")).toHaveAttribute("aria-disabled", "false");
  // Far more than the steps of these programs take.
  await page.clock.runFor(10_000);
  return { outcome: answer.outcome, star: answer.star };
}

// From the start screen of a stored player to the map, by its card.
async function backToMap(page: Page, pathway: Pathway): Promise<void> {
  await card(page, 0).tap();
  await choice(page, "id", pathway).tap();
}

// The map of the other pathway of this player has nothing of this one, and this one keeps its own.
async function expectOwnMaps(page: Page, pathway: Pathway, solved: number): Promise<void> {
  const other = pathways.find((one) => one !== pathway) as Pathway;
  await control(page, "back").tap();
  await choice(page, "id", other).tap();
  await expectMap(page, other, 0);
  await control(page, "back").tap();
  await choice(page, "id", pathway).tap();
  await expectMap(page, pathway, solved);
}

for (const pathway of pathways) {
  const first = firstLevels[pathway];

  test(`whole loop: ${pathway}, from an empty browser by taps alone to a failure, its hint, a change, success and the next level; the map shows it, also after a reload, and with a recovery code in a second browser`, async ({
    page,
    browser,
    server,
    recorder,
  }) => {
    let taps = 0;
    const tap: Tap = async (target) => {
      await target.tap();
      taps += 1;
    };

    // The first visit.
    await page.clock.install();
    await page.goto("/");
    await expect(control(page, "play")).toBeVisible();
    await expect(cards(page)).toHaveCount(0);
    // Yes or no: a stored list holds an ID.
    expect((await storedList(page)) === null).toBe(true);
    await stopClock(page);

    await tap(control(page, "play"));
    await tap(choice(page, "id", pathway));
    await expectMap(page, pathway, 0);
    await tap(level(page, 1));
    await expect(board(page)).toBeVisible();
    await expect(numberOnPage(page)).toHaveText("1");
    const start = await characterAt(page);

    // A program that fails, and the hint of this pathway.
    await build(page, first.failing, tap);
    await expectProgram(page, first.failing);
    const built = await programOnPage(page);
    expect(await run(page, tap)).toEqual({ outcome: "hit_wall", star: false });
    await expectResult(page, pathway, "hit_wall");
    await expect.poll(() => characterAt(page)).toBe(first.stays);
    // The program is still there.
    expect(await programOnPage(page)).toBe(built);

    // The change. Its first step takes the hint away and puts the character back.
    const kept = first.failing.slice(0, -first.taken);
    for (let left = first.failing.length; left > kept.length; left -= 1) {
      await tap(programBlocks(page).last());
      await tap(remove(page));
      await expectNoResult(page);
      await expect.poll(() => characterAt(page)).toBe(start);
    }
    await build(page, first.added, tap);
    await expectProgram(page, [...kept, ...first.added]);

    // The second try.
    expect(await run(page, tap)).toEqual({ outcome: "reached_goal", star: true });
    await expectResult(page, pathway, "reached_goal", "id", "earned");
    await expect.poll(() => characterAt(page)).toBe(first.goal);
    test.info().annotations.push({
      type: "taps to the first solved level",
      description: `${pathway}: ${taps} taps from the opening to the success on level 1, the failed first try included; "skip" is not tapped and so not counted`,
    });
    expect(recorder.sent("POST", runPath)).toHaveLength(2);

    // The next level.
    await tap(nextLevel(page));
    await expect(numberOnPage(page)).toHaveText("2");
    await expect(board(page)).toBeVisible();
    await expectNoResult(page);
    await expect(programBlocks(page)).toHaveCount(0);
    await expect(counter(page)).toHaveText(/^0\//);
    expect(recorder.sent("GET", `/api/v1/levels/${first.next}`)).toHaveLength(1);

    await tap(control(page, "back"));
    await expectMap(page, pathway, 1);
    await expectOwnMaps(page, pathway, 1);

    // A reload.
    await page.reload();
    await expect(cards(page)).toHaveCount(1);
    await backToMap(page, pathway);
    await expectMap(page, pathway, 1);

    // A code, made by taps. It is read and the screen is left before anything else is looked at.
    await control(page, "settings").tap();
    await control(page, "showCode").tap();
    await control(page, "confirm").tap();
    // A wait, which is no expectation: a failed one would write the code into a file.
    await page.locator("main ol > li").nth(5).waitFor();
    const code = await shownCode(page);
    await control(page, "back").tap();
    await control(page, "back").tap();
    await expectMap(page, pathway, 1);

    // Another browser that has stored nothing.
    const context = await browser.newContext({ baseURL: server.origin, hasTouch: true });
    const watched = await record(context, server.origin);
    others.push({ context, recorder: watched });
    const elsewhere = await context.newPage();
    await elsewhere.goto("/");
    await expect(control(elsewhere, "play")).toBeVisible();
    await expect(cards(elsewhere)).toHaveCount(0);
    expect((await storedList(elsewhere)) === null).toBe(true);

    await control(elsewhere, "enterCode").tap();
    await typeCode(elsewhere, code);
    await control(elsewhere, "send").tap();
    await choice(elsewhere, "id", pathway).tap();
    await expectMap(elsewhere, pathway, 1);
    await expectOwnMaps(elsewhere, pathway, 1);
    expect(watched.sent("POST", "/api/v1/players/recover")).toHaveLength(1);
  });
}

// The same level of the same player in two tabs, solved in both: one way earns the star and one
// does not, in both orders. Both tabs have the level open before either runs.
for (const [order, ways] of [
  ["without a star first and with one second", [longer, shortest]],
  ["with a star first and without one second", [shortest, longer]],
] as const) {
  test(`whole loop: one player in two tabs, solved ${order}: both tabs work, and the map of both shows the star`, async ({
    page,
    recorder,
  }) => {
    // One clock for both tabs.
    await page.clock.install();
    await page.goto("/");
    await control(page, "play").tap();
    await expect(choice(page)).toBeVisible();

    const { one, other } = await openTwoPages(page, "with locks");
    await stopClock(page);
    const tabs = [one, other];
    for (const [at, tab] of tabs.entries()) {
      await tab.bringToFront();
      await backToMap(tab, "explorer");
      await expectMap(tab, "explorer", 0);
      await level(tab, 1).tap();
      await expect(board(tab)).toBeVisible();
      await build(tab, ways[at] as readonly BlockType[], plainTap);
      await expectProgram(tab, ways[at] as readonly BlockType[]);
    }

    for (const [at, tab] of tabs.entries()) {
      const star: ShownStar = ways[at] === shortest ? "earned" : "empty";
      await tab.bringToFront();
      expect(await run(tab, plainTap)).toEqual({
        outcome: "reached_goal",
        star: star === "earned",
      });
      await expectResult(tab, "explorer", "reached_goal", "id", star);
    }

    for (const tab of tabs) {
      await tab.bringToFront();
      await control(tab, "back").tap();
      await expectMap(tab, "explorer", 1);
    }
    expect(recorder.sent("POST", runPath)).toHaveLength(2);
  });
}
