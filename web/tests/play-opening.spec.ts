// Opening a level on the build in Chrome, with a real Stepwise server (GR-O1 to GR-O4, GR-B1 to
// GR-B4, GR-T4, GR-T5, INV-5): the waiting, the number and the board, and what the screen says when
// the level cannot be read or is gone.
//
// The levels are stored by the real import, and each cell of a board is compared with the content
// that the test wrote, by where its drawings are on the page. Where an answer is not the server's
// own, the name of the test says "replaced" or "lost"; a delayed one is its own.
//
// The IDs here are real ones of temporary databases. No test gives one, or a stored text, to
// expect(), which would print it.

import { readFileSync } from "node:fs";
import type { Page, Route } from "@playwright/test";
import type { Cell, Direction } from "../src/api/play-answers.ts";
import type { Language, Pathway } from "../src/keys.ts";
import { nicknameWord } from "../src/text.ts";
import { translations } from "../src/translations.ts";
import { holdAnswers } from "./support/held.ts";
import {
  importLevels,
  type LevelContent,
  solveBefore,
  type TreeLevel,
  type TreePlan,
  testLevels,
  testTree,
  writeTree,
} from "./support/levels.ts";
import {
  listOf,
  type MadeProfile,
  makeProfiles,
  openWithList,
  storedList,
} from "./support/profiles.ts";
import { test as base, expect, type StepwiseServer, startServer } from "./support/server.ts";
import type { Recorder } from "./support/test.ts";
import {
  anyLevel,
  board,
  buttonNames,
  card,
  choice,
  control,
  deleteOnServer,
  paletteBlock,
  runNames,
} from "./support/visit-screens.ts";

const { pictures: names, errors, levelRefusals, blockNames, editorPictures } = translations;

// The test levels, each at a place where the import allows it, or other levels of one test.
const test = base.extend<{ plan: TreePlan }>({
  plan: [testTree, { option: true }],
  server: async ({ place, plan }, use) => {
    const server = await startServer(place, { levels: writeTree(plan) });
    await use(server);
    await server.stop();
  },
});

test.afterEach(async ({ context, recorder }) => {
  // What the pages have to report comes first.
  await recorder.findings();
  await Promise.all(context.pages().map((page) => page.goto("about:blank")));
});

const levels = (page: Page) => page.locator("ol").getByRole("button");
// The numeral of the open level. It is marked as not to be translated, as a character of a code is.
const number = (page: Page) => page.locator("main p[translate='no']");
const waiting = (page: Page, language: Language = "id") =>
  page.getByRole("img", { name: names.waiting[language], exact: true });
const tryAgain = (page: Page, language: Language = "id") => control(page, "tryAgain", language);
const back = (page: Page, language: Language = "id") => control(page, "back", language);

// Each reading of one level, in the order of sending.
const levelReads = ({ requests }: Recorder) =>
  requests
    .map(({ method, url }) => `${method} ${new URL(url).pathname}`)
    .filter((one) => one.includes(" /api/v1/levels"));
const readingsOf = (...levelsRead: readonly { readonly id: string }[]) =>
  levelsRead.map(({ id }) => `GET /api/v1/levels/${id}`);

const contentOf = ({ contents }: TreeLevel): LevelContent => contents?.[0] as LevelContent;

// What a level document puts at each place: the rows from the top, each from the left.
function documented({ size, walls, start, goal }: LevelContent): string[][] {
  return Array.from({ length: size }, (_, y) =>
    Array.from({ length: size }, (_, x) => {
      const isHere = (cell: Cell) => cell.x === x && cell.y === y;
      if (isHere(start)) {
        return `start+character-${start.direction}`;
      }
      if (walls.some(isHere)) {
        return "wall";
      }
      return isHere(goal) ? "goal" : "cell";
    }),
  );
}

interface Drawing {
  // The name of its file, without the ending.
  readonly name: string;
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

const drawingsOf = (page: Page, language: Language = "id"): Promise<Drawing[]> =>
  board(page, language)
    .locator("img")
    .evaluateAll((all) =>
      (all as HTMLImageElement[]).map((one) => {
        const { left, top, width, height } = one.getBoundingClientRect();
        const name = /\/assets\/(.+)-.{8}\.svg$/.exec(one.src)?.[1] ?? "no drawing";
        return { name, left, top, width, height };
      }),
    );

// The places that the drawings take, from the left or from the top.
const places = (values: readonly number[]) =>
  [...new Set(values.map((one) => Math.round(one)))].sort((one, other) => one - other);

// What stands at each place of the board, by where the drawings are on the page. The order of the
// elements says nothing here, apart from what lies on what in one place.
async function drawnBoard(page: Page, language: Language = "id"): Promise<string[][]> {
  const drawings = await drawingsOf(page, language);
  const lefts = places(drawings.map(({ left }) => left));
  const tops = places(drawings.map(({ top }) => top));
  return tops.map((top) =>
    lefts.map((left) =>
      drawings
        .filter((one) => Math.round(one.left) === left && Math.round(one.top) === top)
        .map(({ name }) => name)
        .join("+"),
    ),
  );
}

async function expectBoard(page: Page, content: LevelContent): Promise<void> {
  await expect(board(page)).toBeVisible();
  await expect.poll(() => drawnBoard(page)).toEqual(documented(content));
  await expect(waiting(page)).toHaveCount(0);
  await expect(tryAgain(page)).toHaveCount(0);
  // The way back, the four controls of a run and the editor of an empty program: the blocks of this
  // level and the two controls of the place. Nothing else to tap.
  await expect
    .poll(() => buttonNames(page))
    .toEqual([
      names.back.id,
      ...runNames("id"),
      ...content.allowedBlocks.map((block) => blockNames[block].id),
      editorPictures.placeBack.id,
      editorPictures.placeOn.id,
    ]);
}

async function expectWaiting(page: Page, position: number): Promise<void> {
  await expect(waiting(page)).toBeVisible();
  await expect(number(page)).toHaveText(String(position));
  await expect(board(page)).toHaveCount(0);
  await expect(page.locator("main img[src*='/cell-'], main img[src*='/wall-']")).toHaveCount(0);
}

async function expectNotReadable(page: Page, position: number): Promise<void> {
  await expect(page.getByText(errors.general.id, { exact: true })).toBeVisible();
  await expect(page.locator("main img[src*='/general-error-']")).toBeVisible();
  await expect(tryAgain(page)).toBeVisible();
  await expect(number(page)).toHaveText(String(position));
  await expect(board(page)).toHaveCount(0);
  await expect(waiting(page)).toHaveCount(0);
}

interface Player {
  readonly profile: MadeProfile;
}

// Players of this server, stored in the page, which then stands on the start screen.
async function arrive(
  page: Page,
  server: StepwiseServer,
  ...languages: readonly Language[]
): Promise<Player[]> {
  const made = await makeProfiles(server, ...languages);
  const players = made.map((profile) => ({ profile }));
  await openWithList(page, listOf(players));
  return players;
}

async function openMap(
  page: Page,
  pathway: Pathway = "explorer",
  language: Language = "id",
  at = 0,
): Promise<void> {
  await card(page, at).click();
  await choice(page, language, pathway).click();
  await expect(levels(page).first()).toBeVisible();
}

// The level at the first place after its import as a second version with other content: a larger
// grid, other walls, another start that looks another way, and another goal.
const changed: LevelContent = {
  size: 6,
  walls: [
    { x: 0, y: 1 },
    { x: 3, y: 3 },
    { x: 5, y: 0 },
  ],
  start: { x: 5, y: 5, direction: "north" },
  goal: { x: 5, y: 1 },
  allowedBlocks: ["move", "turn_left", "turn_right"],
  nestingAllowed: false,
  maxBlocks: 12,
  way: Array.from({ length: 4 }, () => ({ type: "move" }) as const),
};
const withSecondVersion: TreePlan = {
  ...testTree,
  explorer: [
    {
      id: testLevels.wallsAndTurns.id,
      contents: [contentOf(testLevels.wallsAndTurns), changed],
    },
    ...testTree.explorer.slice(1),
  ],
};

for (const { pathway, opened } of [
  {
    pathway: "explorer",
    opened: [
      [1, testLevels.wallsAndTurns],
      [2, testLevels.fewBlocks],
      [3, testLevels.noStarTarget],
      [9, testLevels.explorerRepeat],
    ],
  },
  {
    pathway: "builder",
    opened: [
      [4, testLevels.builderRepeat],
      [9, testLevels.builderNested],
    ],
  },
] as const) {
  test(`play opening: each test level of the ${pathway} pathway is read once when it is opened and shows its number and its board, every cell where the level document has it`, async ({
    page,
    server,
    recorder,
  }) => {
    const [player] = (await arrive(page, server, "id")) as [Player];
    await solveBefore(server, player.profile.id(), testTree, pathway, 9);
    await openMap(page, pathway);
    // The map by itself reads no level.
    expect(levelReads(recorder)).toEqual([]);
    for (const [at, [position, level]] of opened.entries()) {
      await levels(page)
        .nth(position - 1)
        .click();
      await expectBoard(page, contentOf(level));
      // Asked for after the answer, whose version is another number.
      await expect(number(page)).toHaveText(String(position));
      const read = opened.slice(0, at + 1).map(([, one]) => one);
      expect(levelReads(recorder)).toEqual(readingsOf(...read));
      await back(page).click();
      await expect(levels(page).first()).toBeVisible();
    }
  });
}

const straight = Array.from({ length: 4 }, () => ({ type: "move" }) as const);
const looking = (direction: Direction, start: Cell, goal: Cell, walls: Cell[]): TreeLevel => ({
  id: `looks-${direction}`,
  contents: [
    {
      ...{ size: 5, walls, start: { ...start, direction }, goal, way: straight },
      ...{ allowedBlocks: ["move"], nestingAllowed: false, maxBlocks: 12 },
    },
  ],
});
const north = looking("north", { x: 2, y: 4 }, { x: 2, y: 0 }, [
  { x: 0, y: 0 },
  { x: 4, y: 1 },
]);
const south = looking("south", { x: 0, y: 0 }, { x: 0, y: 4 }, [
  { x: 1, y: 0 },
  { x: 4, y: 4 },
]);

test.describe(() => {
  const plan = { explorer: [north, south] };
  test.use({ plan });

  test("play opening: a character that looks north or south is drawn that way, on the start where the level document has it", async ({
    page,
    server,
  }) => {
    const [player] = (await arrive(page, server, "id")) as [Player];
    await solveBefore(server, player.profile.id(), plan, "explorer", 2);
    await openMap(page);
    for (const [at, level] of plan.explorer.entries()) {
      await levels(page).nth(at).click();
      await expectBoard(page, contentOf(level));
      await back(page).click();
    }
  });
});

test("play opening: the version that is read is newer than the one that the map listed: the board is that of the read level, and the number stays the place in the list", async ({
  page,
  server,
  recorder,
}) => {
  await arrive(page, server, "id");
  await openMap(page);
  // The map is there with the first version. The import comes before the tap.
  await importLevels(server, withSecondVersion);
  await levels(page).first().click();
  await expectBoard(page, changed);
  await expect(number(page)).toHaveText("1");
  expect(levelReads(recorder)).toEqual(readingsOf(testLevels.wallsAndTurns));
});

test("play opening: while a delayed reading runs there is a waiting sign with the number and no board, also not the one of the level that was open before", async ({
  page,
  server,
  recorder,
}) => {
  const [player] = (await arrive(page, server, "id")) as [Player];
  await solveBefore(server, player.profile.id(), testTree, "explorer", 2);
  await openMap(page);
  await levels(page).first().click();
  await expectBoard(page, contentOf(testLevels.wallsAndTurns));
  await back(page).click();

  const held = await holdAnswers(page, anyLevel, "GET");
  await levels(page).nth(1).click();
  await expect.poll(() => held.count()).toBe(1);
  await expectWaiting(page, 2);
  // Only the way back can be tapped meanwhile.
  await expect(page.getByRole("button")).toHaveCount(1);
  await held.release();
  await expectBoard(page, contentOf(testLevels.fewBlocks));

  // The same level again is read again, and nothing of the reading before is shown.
  await back(page).click();
  await levels(page).nth(1).click();
  await expect.poll(() => held.count()).toBe(1);
  await expectWaiting(page, 2);
  await held.release();
  await expectBoard(page, contentOf(testLevels.fewBlocks));
  const { wallsAndTurns, fewBlocks } = testLevels;
  expect(levelReads(recorder)).toEqual(readingsOf(wallsAndTurns, fewBlocks, fewBlocks));
});

test("play opening: without a network, after replaced answers that are no level and without an answer the screen says that it did not work, repeats nothing by itself, and the next try of the child shows the board", async ({
  page,
  server,
  recorder,
}) => {
  await page.clock.install();
  await arrive(page, server, "id");
  await openMap(page);
  const { id } = testLevels.wallsAndTurns;
  const code = (one: string) => ({ json: { error: { code: one } } });
  const faults: Record<string, (route: Route) => Promise<void> | undefined> = {
    "no network": (route) => route.abort("internetdisconnected"),
    "a 500 of the server": (route) => route.fulfill({ status: 500, ...code("internal_error") }),
    "a page with a 200": (route) =>
      route.fulfill({ status: 200, contentType: "text/html", body: "<title>Login</title>" }),
    "a level without its grid": (route) =>
      route.fulfill({ status: 200, json: { schema_version: 1, id, version: 1 } }),
    "a refusal": (route) => route.fulfill({ status: 403, ...code("level_locked") }),
    "no answer": () => undefined,
  };
  let fault: ((route: Route) => Promise<void> | undefined) | undefined;
  await page.route(`**${anyLevel}`, (route) => (fault ? fault(route) : route.continue()));
  let count = 0;
  const expectFault = async (name: string) => {
    count += 1;
    if (name === "no answer") {
      await expect.poll(() => levelReads(recorder).length).toBe(count);
      await expectWaiting(page, 1);
      await page.clock.fastForward(16_000);
    }
    await expectNotReadable(page, 1);
    expect(levelReads(recorder).length, name).toBe(count);
  };
  for (const [name, one] of Object.entries(faults)) {
    fault = one;
    await levels(page).first().click();
    await expectFault(name);
    await page.clock.fastForward("30:00");
    await expectNotReadable(page, 1);
    expect(levelReads(recorder).length, name).toBe(count);
    // Another try that does not work either.
    await tryAgain(page).click();
    await expectFault(name);
    fault = undefined;
    await tryAgain(page).click();
    count += 1;
    await expectBoard(page, contentOf(testLevels.wallsAndTurns));
    await expect(page.getByRole("main")).toBeFocused();
    // A level that has come is not asked for again either.
    await page.clock.fastForward("30:00");
    expect(levelReads(recorder).length, name).toBe(count);
    await back(page).click();
  }
  expect(new Set(levelReads(recorder))).toEqual(new Set(readingsOf(testLevels.wallsAndTurns)));
});

test("play opening: another try by keyboard leaves the focus in the screen, while it reads, after it fails again and after it shows the board (replaced answers)", async ({
  page,
  server,
  recorder,
}) => {
  await arrive(page, server, "id");
  await openMap(page);
  // The first reading fails at once. Each one after it waits until the test says how it ends.
  let readings = 0;
  const waitingCalls: ((isFailed: boolean) => Promise<void>)[] = [];
  await page.route(`**${anyLevel}`, async (route) => {
    readings += 1;
    if (readings === 1) {
      await route.fulfill({ status: 500 });
    } else {
      waitingCalls.push((isFailed) =>
        isFailed ? route.fulfill({ status: 500 }) : route.continue(),
      );
    }
  });
  await levels(page).first().click();
  await expectNotReadable(page, 1);
  const main = page.getByRole("main");
  await expect(main).toBeFocused();

  for (const [count, key, isFailed] of [
    [2, "Enter", true],
    [3, "Space", false],
  ] as const) {
    // From the screen, one step to the way back and one to the other try.
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await expect(tryAgain(page)).toBeFocused();
    await page.keyboard.press(key);
    await expect.poll(() => waitingCalls.length).toBe(count - 1);
    await expectWaiting(page, 1);
    await expect(main).toBeFocused();
    await waitingCalls[count - 2]?.(isFailed);
    await (isFailed
      ? expectNotReadable(page, 1)
      : expectBoard(page, contentOf(testLevels.wallsAndTurns)));
    await expect(main).toBeFocused();
    expect(levelReads(recorder).length).toBe(count);
  }
});

test("play opening: a player whom the server no longer knows is led to the start screen with a marked card when a level is opened, and stays stored", async ({
  page,
  server,
  recorder,
}) => {
  const [gone] = (await arrive(page, server, "id", "id")) as [Player, Player];
  await openMap(page);
  const list = await storedList(page);
  await deleteOnServer(server, gone.profile);
  await levels(page).first().click();
  await expect(control(page, "newPlayer")).toBeVisible();
  const marked = new RegExp(`${names.notFound.id}, ${names.removeCard.id}$`);
  await expect(card(page, 0)).toHaveAccessibleName(marked);
  await expect(card(page, 1)).not.toHaveAccessibleName(marked);
  await expect(board(page)).toHaveCount(0);
  // Only yes or no, because the text holds the IDs. The pathway of the tap was noted before it.
  expect((await storedList(page)) === list).toBe(true);
  expect(levelReads(recorder)).toEqual(readingsOf(testLevels.wallsAndTurns));
});

test.describe(() => {
  const { wallsAndTurns, fewBlocks } = testLevels;
  test.use({ plan: { explorer: [wallsAndTurns, fewBlocks] } });

  test("play opening: a level that an import has retired meanwhile is said to be gone with a picture, offers no other try, and the way back leads to a map without it", async ({
    page,
    server,
    recorder,
  }) => {
    await page.clock.install();
    await arrive(page, server, "id");
    await openMap(page);
    await expect(levels(page)).toHaveCount(2);
    await importLevels(server, { explorer: [fewBlocks], retired: { explorer: [wallsAndTurns] } });
    await levels(page).first().click();
    await expect(page.getByText(levelRefusals.levelGone.id, { exact: true })).toBeVisible();
    await expect(page.locator("main img[src*='/level-gone-']")).toBeVisible();
    await expect(number(page)).toHaveText("1");
    await expect(board(page)).toHaveCount(0);
    await expect(waiting(page)).toHaveCount(0);
    await expect(tryAgain(page)).toHaveCount(0);
    await expect(page.getByRole("button")).toHaveCount(1);
    await page.clock.fastForward("30:00");
    expect(levelReads(recorder)).toEqual(readingsOf(wallsAndTurns));

    await back(page).click();
    await expect(levels(page)).toHaveCount(1);
    await levels(page).first().click();
    await expectBoard(page, contentOf(fewBlocks));
    expect(levelReads(recorder)).toEqual(readingsOf(wallsAndTurns, fewBlocks));
  });
});

test("play opening: a return as from the page cache of the browser reads the level again and shows no board of before", async ({
  page,
  server,
  recorder,
}) => {
  await arrive(page, server, "id");
  await openMap(page);
  await levels(page).first().click();
  await expectBoard(page, contentOf(testLevels.wallsAndTurns));
  await importLevels(server, withSecondVersion);
  const held = await holdAnswers(page, anyLevel, "GET");
  await page.evaluate(() => {
    window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
  });
  await expect.poll(() => held.count()).toBe(1);
  await expectWaiting(page, 1);
  await held.release();
  await expectBoard(page, changed);
  const { wallsAndTurns } = testLevels;
  expect(levelReads(recorder)).toEqual(readingsOf(wallsAndTurns, wallsAndTurns));
});

test.describe(() => {
  test.use({ hasTouch: true });

  test("play opening: a tap on the board, on the start, a wall, the goal or a free cell, by mouse and by touch, changes nothing, sends nothing and moves no focus", async ({
    page,
    server,
    recorder,
  }) => {
    await arrive(page, server, "id");
    await openMap(page);
    await levels(page).first().click();
    const content = contentOf(testLevels.wallsAndTurns);
    await expectBoard(page, content);
    await recorder.findings();
    const sent = recorder.requests.length;
    const before = await page.evaluate(() => {
      const main = document.querySelector("main") as HTMLElement;
      Reflect.set(main, "isSeen", true);
      return main.innerHTML;
    });
    const drawings = await drawingsOf(page);
    for (const name of ["character-east", "wall", "goal", "cell"]) {
      const { left, top, width, height } = drawings.find((one) => one.name === name) as Drawing;
      const [x, y] = [left + width / 2, top + height / 2];
      await page.mouse.click(x, y);
      await page.mouse.dblclick(x, y);
      await page.touchscreen.tap(x, y);
    }
    await recorder.findings();
    expect(recorder.requests.length).toBe(sent);
    expect(recorder.consoleLines).toEqual([]);
    const after = await page.evaluate(() => {
      const main = document.querySelector("main") as HTMLElement;
      return {
        isSameVisit: Reflect.get(main, "isSeen") === true,
        isFocused: document.activeElement === main,
        isUnselected: window.getSelection()?.toString() === "",
        html: main.innerHTML,
      };
    });
    expect(after).toEqual({
      ...{ isSameVisit: true, isFocused: true, isUnselected: true },
      html: before,
    });
  });
});

test("play opening: the board is one picture with one name in the language of the player, with no control, nothing that takes the focus and no style of its own, and the number is a numeral in no list", async ({
  page,
  server,
}) => {
  const players = await arrive(page, server, "id", "en");
  for (const [at, language] of (["id", "en"] as const).entries()) {
    expect(players[at]?.profile.language).toBe(language);
    await openMap(page, "explorer", language, at);
    await levels(page).first().click();
    const one = board(page, language);
    await expect(one).toHaveCount(1);
    await expect(one).toHaveAccessibleName(translations.board.name[language]);
    // Its drawings have no names, so nothing inside is read.
    await expect(one.getByRole("img")).toHaveCount(0);
    await expect(one.locator("img:not([alt=''])")).toHaveCount(0);
    await expect(one.locator("img[draggable='false']")).toHaveCount(5 * 5 + 1);
    await expect(
      one.locator("button, a, input, select, textarea, [tabindex], [contenteditable]"),
    ).toHaveCount(0);
    // The policy of the page forbids a style that stands on an element (INV-5).
    await expect(page.locator("#root [style]")).toHaveCount(0);
    await expect(number(page)).toHaveText("1");
    expect(await number(page).evaluate((element) => element.closest("ol, ul") === null)).toBe(true);
    // The keyboard goes from the way back over the controls of a run to the blocks of the palette,
    // not into the board.
    await page.keyboard.press("Tab");
    await expect(back(page, language)).toBeFocused();
    for (const name of runNames(language)) {
      await page.keyboard.press("Tab");
      await expect(page.getByRole("button", { name, exact: true })).toBeFocused();
    }
    await page.keyboard.press("Tab");
    await expect(paletteBlock(page, "move", language)).toBeFocused();
    expect(
      await page.evaluate(() => document.activeElement?.closest("[role='img']") ?? null),
    ).toBeNull();
    await back(page, language).click();
    await control(page, "home", language).click();
  }
});

const sizes = [
  ["tablet upright", 800, 1280],
  ["tablet across", 1280, 800],
  ["laptop", 1366, 768],
] as const;

test("play opening: a 5 by 5 and an 8 by 8 board stand whole in the window at three sizes, with square cells in as many rows and columns, and nothing scrolls", async ({
  page,
  server,
}) => {
  const [player] = (await arrive(page, server, "id")) as [Player];
  await solveBefore(server, player.profile.id(), testTree, "builder", 9);
  for (const [pathway, position, size] of [
    ["explorer", 1, 5],
    ["builder", 9, 8],
  ] as const) {
    await openMap(page, pathway);
    await levels(page)
      .nth(position - 1)
      .click();
    await expect(board(page)).toBeVisible();
    for (const [name, width, height] of sizes) {
      await page.setViewportSize({ width, height });
      const at = `${size} by ${size}, ${name}`;
      await expect(board(page), at).toBeInViewport({ ratio: 1 });
      await expect(number(page), at).toBeInViewport({ ratio: 1 });
      expect(
        await page.evaluate(() => {
          const { scrollWidth, clientWidth, scrollHeight, clientHeight } = document.documentElement;
          return [scrollWidth - clientWidth, scrollHeight - clientHeight];
        }),
        at,
      ).toEqual([0, 0]);
      const drawings = await drawingsOf(page);
      const cell = drawings[0]?.width ?? 0;
      // At each of these sizes a cell is at least as large as a control.
      expect(cell, at).toBeGreaterThanOrEqual(48);
      for (const one of drawings) {
        expect(Math.abs(one.width - cell), at).toBeLessThan(0.5);
        expect(Math.abs(one.height - cell), at).toBeLessThan(0.5);
      }
      for (const side of [
        places(drawings.map(({ left }) => left)),
        places(drawings.map(({ top }) => top)),
      ]) {
        expect(side.length, at).toBe(size);
        const steps = side.slice(1).map((place, index) => place - (side[index] as number));
        for (const step of steps) {
          expect(Math.abs(step - cell), at).toBeLessThanOrEqual(1);
        }
      }
      const box = await board(page).boundingBox();
      test.info().annotations.push({
        type: "measured",
        description: `${at}: cell ${cell}, board ${JSON.stringify(box)}`,
      });
    }
    await back(page).click();
    await control(page, "home").click();
  }
});

test("play opening: with the words hidden as for the check without reading, the number of the level is still seen", async ({
  page,
  server,
}) => {
  // The very style that the review command adds to the build for that check.
  const review = readFileSync(new URL("./support/review.ts", import.meta.url), "utf8");
  const noWords = /const noWords = `([^`]*)`;/.exec(review)?.[1] ?? "";
  expect(noWords).toContain("-webkit-text-fill-color: transparent");
  await page.route("**/assets/review.css", (route) =>
    route.fulfill({ contentType: "text/css", body: noWords }),
  );
  const [player] = (await arrive(page, server, "id")) as [Player];
  await openMap(page);
  await levels(page).first().click();
  await expect(board(page)).toBeVisible();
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
  const paint = (selector: string, words: string) =>
    page.locator(selector, { hasText: words }).evaluate((element) => {
      const { color, webkitTextFillColor } = getComputedStyle(element);
      return { isHidden: webkitTextFillColor === "rgba(0, 0, 0, 0)", color, webkitTextFillColor };
    });
  const shown = await paint("main p[translate='no']", "1");
  expect(shown.isHidden).toBe(false);
  expect(shown.webkitTextFillColor).toBe(shown.color);
  const nickname = nicknameWord(player.profile.nickname, "id");
  await expect(page.getByText(nickname, { exact: true })).toBeVisible();
  expect((await paint("main span > span", nickname)).isHidden).toBe(true);
});
