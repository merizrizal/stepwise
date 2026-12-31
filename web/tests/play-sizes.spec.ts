// The play screen on the build in Chrome with a real Stepwise server: at the three sizes every cell of
// a board at its place (GR-B1), every block of the longest program inside the repeats that hold it
// (GR-T3) and the board and the controls of a run in the window at the first step of a playback
// (GR-A9); at one size the whole loop by the keyboard with the focus after each change (GR-T5), and
// what differs without colour (GR-B2, WR-A4). The sizes, targets and names of each state are in
// every-screen.spec.ts. Answers that a test makes itself are named as replaced.
//
// Not proven here: other browsers and devices, a screen reader, a real finger, and that a child
// understands the pictures.

import type { Locator, Page } from "@playwright/test";
import type { Language, Pathway } from "../src/keys.ts";
import type { Block, BlockType } from "../src/play/program.ts";
import { translations } from "../src/translations.ts";
import {
  importLevels,
  type LevelContent,
  solveBefore,
  type TreePlan,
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
  programBlocks,
  resultArea,
  runControl,
} from "./support/visit-screens.ts";

const { blockNames, editorPictures, resultPictures } = translations;

const runPath = "/api/v1/runs";
const sizes = [
  ["800 by 1280", 800, 1280],
  ["1280 by 800", 1280, 800],
  ["1366 by 768", 1366, 768],
] as const;

const test = base.extend({
  server: async ({ place }, use) => {
    const server = await startServer(place, { levels: writeTree(testTree) });
    await use(server);
    await server.stop();
  },
});

// Pages whose time passes only when a test says so.
const stopped = new WeakSet<Page>();

test.afterEach(async ({ context, page, recorder }) => {
  if (stopped.has(page)) {
    await page.clock.resume();
  }
  // What the pages have to report comes first.
  await recorder.findings();
  await Promise.all(context.pages().map((one) => one.goto("about:blank")));
});

// The clock has to be installed before the page is opened.
async function stopClock(page: Page): Promise<void> {
  await page.clock.pauseAt(Date.now() + 60_000);
  stopped.add(page);
}

const levels = (page: Page) => page.locator("ol").getByRole("button");
const numberOnPage = (page: Page) => page.locator("main p[translate='no']");

// A new player of this language who has solved every level before this one, stored in the page.
async function makePlayer(
  page: Page,
  server: StepwiseServer,
  pathway: Pathway,
  position: number,
  language: Language,
): Promise<void> {
  const [profile] = await makeProfiles(server, language);
  if (profile === undefined) {
    throw new Error("No player was made.");
  }
  if (position > 1) {
    await solveBefore(server, profile.id(), testTree, pathway, position);
  }
  await openWithList(page, listOf([{ profile }]));
}

// To the screen of a level by taps.
async function arriveAt(
  page: Page,
  server: StepwiseServer,
  pathway: Pathway,
  position: number,
  language: Language,
): Promise<void> {
  await makePlayer(page, server, pathway, position, language);
  await card(page, 0).click();
  await choice(page, language, pathway).click();
  await levels(page)
    .nth(position - 1)
    .click();
  await expect(board(page, language)).toBeVisible();
}

// A tap on a block of the palette, or on a control of the editor.
type Tap = BlockType | "placeOn" | "more";

async function build(page: Page, language: Language, taps: readonly Tap[]): Promise<void> {
  for (const tap of taps) {
    const target =
      tap === "placeOn" || tap === "more"
        ? page.getByRole("button", { name: editorPictures[tap][language], exact: true })
        : paletteBlock(page, tap, language);
    await target.click();
  }
}

// The taps that build these blocks, each repeat with its first count of 2.
const tapsOf = (blocks: readonly Block[]): Tap[] =>
  blocks.flatMap((block) =>
    block.type === "repeat" ? ["repeat", ...tapsOf(block.body), "placeOn"] : [block.type],
  );

interface Placed {
  readonly type: BlockType;
  // Which of the blocks, in the order in which they are read, are the repeats that hold this one.
  readonly holders: readonly number[];
}

function placedOf(blocks: readonly Block[]): Placed[] {
  const placed: Placed[] = [];
  const add = (list: readonly Block[], holders: readonly number[]) => {
    for (const block of list) {
      const at = placed.push({ type: block.type, holders }) - 1;
      if (block.type === "repeat") {
        add(block.body, [...holders, at]);
      }
    }
  };
  add(blocks, []);
  return placed;
}

const move = { type: "move" } as const;
const left = { type: "turn_left" } as const;
const right = { type: "turn_right" } as const;
// 20 blocks, two repeats deep: the longer way of the nested level. And for the youngest pathway 12
// blocks with one repeat, the most that its last test level takes.
const longest: Record<Pathway, readonly Block[]> = {
  explorer: [
    { type: "repeat", count: 2, body: [move, right, move, left] },
    ...[move, right, move, left, move, right, move],
  ],
  builder: testLevels.builderNested.contents[0].longerWay ?? [],
};

// The ground of each cell of a level, row by row.
const groundsOf = ({ size, walls, start, goal }: LevelContent): string[] =>
  Array.from({ length: size }, (_, y) =>
    Array.from({ length: size }, (_, x) => {
      const isAt = (one: { x: number; y: number }) => one.x === x && one.y === y;
      return walls.some(isAt) ? "wall" : isAt(start) ? "start" : isAt(goal) ? "goal" : "cell";
    }).join(" "),
  );

// What the board draws where, told by the places of its drawings and not by their order.
const drawnBoard = (page: Page, language: Language) =>
  board(page, language).evaluate((element) => {
    const all = [...element.querySelectorAll("img")];
    const boxes = all.map((one) => ({
      name: /\/(cell|wall|start|goal|character-[a-z]+)-[^/]*\.svg/.exec(one.src)?.[1] ?? one.src,
      box: one.getBoundingClientRect(),
    }));
    const cells = boxes.filter(({ name }) => !name.startsWith("character-"));
    const first = Math.min(...cells.map(({ box }) => box.left));
    const top = Math.min(...cells.map(({ box }) => box.top));
    const side = cells[0]?.box.width ?? 1;
    const at = ({ box }: (typeof boxes)[number]) => ({
      x: Math.round((box.left - first) / side),
      y: Math.round((box.top - top) / side),
    });
    const rows: string[][] = [];
    for (const one of cells) {
      const { x, y } = at(one);
      rows[y] ??= [];
      const row = rows[y] as string[];
      row[x] = row[x] === undefined ? one.name : `${row[x]}+${one.name}`;
    }
    return {
      rows: rows.map((row) => row.join(" ")),
      characters: boxes
        .filter(({ name }) => name.startsWith("character-"))
        .map((one) => ({ ...at(one), name: one.name })),
    };
  });

for (const [pathway, position, language, content] of [
  ["explorer", 1, "id", testLevels.wallsAndTurns.contents[0]],
  ["builder", 9, "en", testLevels.builderNested.contents[0]],
] as const) {
  test(`play sizes: every cell, wall, start and goal of a ${content.size} by ${content.size} level and its character stand where the level has them, at three sizes`, async ({
    page,
    server,
  }) => {
    await arriveAt(page, server, pathway, position, language);
    const { x, y, direction } = content.start;
    for (const [name, width, height] of sizes) {
      await page.setViewportSize({ width, height });
      expect(await drawnBoard(page, language), name).toEqual({
        rows: groundsOf(content),
        characters: [{ x, y, name: `character-${direction}` }],
      });
    }
  });
}

interface Box {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

const isInside = (inner: Box, outer: Box) =>
  inner.left >= outer.left - 0.5 &&
  inner.top >= outer.top - 0.5 &&
  inner.right <= outer.right + 0.5 &&
  inner.bottom <= outer.bottom + 0.5;
const isApart = (one: Box, other: Box) =>
  one.right <= other.left + 0.5 ||
  other.right <= one.left + 0.5 ||
  one.bottom <= other.top + 0.5 ||
  other.bottom <= one.top + 0.5;

async function withoutColour(page: Page): Promise<void> {
  const session = await page.context().newCDPSession(page);
  await session.send("Emulation.setEmulatedVisionDeficiency", { type: "achromatopsia" });
}

// How much the lines of a frame stand out from the room just inside them, without colour: the
// contrast of the two, at the middle of the left, the upper and the lower side.
async function frameContrasts(page: Page, frame: Locator): Promise<number[]> {
  const picture = (await frame.screenshot()).toString("base64");
  return page.evaluate(async (data) => {
    const bytes = Uint8Array.from(atob(data), (one) => one.charCodeAt(0));
    const image = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
    const canvas = new OffscreenCanvas(image.width, image.height);
    const context = canvas.getContext("2d") as OffscreenCanvasRenderingContext2D;
    context.drawImage(image, 0, 0);
    const light = (x: number, y: number) => {
      const parts = [...context.getImageData(x, y, 1, 1).data].slice(0, 3).map((value) => {
        const part = value / 255;
        return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
      });
      const [red, green, blue] = parts as [number, number, number];
      return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
    };
    const contrast = (one: number, other: number) =>
      (Math.max(one, other) + 0.05) / (Math.min(one, other) + 0.05);
    const [wide, high] = [Math.floor(image.width / 2), Math.floor(image.height / 2)];
    // The line of a repeat is 3 px wide, and 6 px of room lie inside it.
    return [
      contrast(light(1, high), light(5, high)),
      contrast(light(wide, 1), light(wide, 5)),
      contrast(light(wide, image.height - 2), light(wide, image.height - 6)),
    ];
  }, picture);
}

for (const language of ["id", "en"] as const) {
  test(`play sizes: with 20 blocks two repeats deep on the 8 by 8 level, each block lies inside the frame of every repeat that holds it and outside every other one, at three sizes and without colour, in ${language}`, async ({
    page,
    server,
  }) => {
    await arriveAt(page, server, "builder", 9, language);
    await build(page, language, tapsOf(longest.builder));
    const placed = placedOf(longest.builder);
    expect(placed).toHaveLength(20);
    expect(Math.max(...placed.map(({ holders }) => holders.length))).toBe(2);
    const repeats = placed.flatMap(({ type }, at) => (type === "repeat" ? [at] : []));
    await expect(programBlocks(page)).toHaveCount(placed.length);
    for (const [at, { type }] of placed.entries()) {
      const name = blockNames[type][language];
      await expect(programBlocks(page).nth(at)).toHaveAccessibleName(
        type === "repeat" ? `${name} 2` : name,
      );
    }
    // The frame of a repeat is the entry of the list that holds its button and what is inside it.
    const frame = (at: number) => programBlocks(page).nth(at).locator("xpath=..");
    const boxesOf = () =>
      page.evaluate(() => {
        const list = document.querySelector("main ol:not([translate])") as Element;
        const boxOf = (element: Element) => {
          const { left, top, right, bottom } = element.getBoundingClientRect();
          return { left, top, right, bottom };
        };
        return [...list.querySelectorAll("button")].map((one) => ({
          button: boxOf(one),
          entry: boxOf(one.parentElement as Element),
        }));
      });
    await withoutColour(page);
    for (const [size, width, height] of sizes) {
      await page.setViewportSize({ width, height });
      const boxes = await boxesOf();
      const faults: string[] = [];
      for (const [at, { holders }] of placed.entries()) {
        const { button } = boxes[at] as (typeof boxes)[number];
        for (const repeat of repeats) {
          const { entry } = boxes[repeat] as (typeof boxes)[number];
          if (holders.includes(repeat) || repeat === at) {
            if (!isInside(button, entry)) {
              faults.push(`block ${at} is not inside repeat ${repeat}`);
            }
          } else if (!isApart(button, entry)) {
            faults.push(`block ${at} lies on repeat ${repeat}, which does not hold it`);
          }
        }
      }
      expect(faults, size).toEqual([]);
      for (const repeat of repeats) {
        for (const contrast of await frameContrasts(page, frame(repeat))) {
          expect(contrast, `${size}, the frame of repeat ${repeat}`).toBeGreaterThanOrEqual(3);
        }
      }
    }
  });
}

// The board and the four controls of a run that are not whole in the window.
async function outOfWindow(page: Page, language: Language): Promise<string[]> {
  const window = page.viewportSize() as { width: number; height: number };
  const parts = [
    ["board", board(page, language)],
    ...(["run", "backToStart", "skip"] as const).map(
      (name) => [name, runControl(page, name, language)] as const,
    ),
    // Its name changes, and it is the second of the four.
    ["pause or go on", runControl(page, "run", language).locator("xpath=following-sibling::*[1]")],
  ] as const;
  const out: string[] = [];
  for (const [name, part] of parts) {
    const box = await (part as Locator).boundingBox();
    if (
      box === null ||
      box.x < 0 ||
      box.y < 0 ||
      box.x + box.width > window.width ||
      box.y + box.height > window.height
    ) {
      out.push(`${name}: ${JSON.stringify(box)}`);
    }
  }
  return out;
}

const scrollToEnd = (page: Page) =>
  page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));

// A key on a control without a move of the page, also where the control is out of the window.
async function pressWithoutScroll(page: Page, target: Locator): Promise<void> {
  await target.evaluate((element) => (element as HTMLElement).focus({ preventScroll: true }));
  await page.keyboard.press("Enter");
}

const running = (page: Page) => page.locator("main li[aria-current='step']");
const rests = (target: Locator, isResting: boolean) =>
  expect(target).toHaveAttribute("aria-disabled", String(isResting));

// From the end of the program: Run, then the first step of the playback, and both again for a
// playback that is repeated.
async function expectFirstStepInView(page: Page, language: Language, at: string): Promise<void> {
  const pause = runControl(page, "pause", language);
  await scrollToEnd(page);
  await pressWithoutScroll(page, runControl(page, "run", language));
  await rests(pause, false);
  expect(await outOfWindow(page, language), `${at}, when the playback begins`).toEqual([]);
  await page.clock.runFor(400);
  await expect(running(page)).toHaveCount(1);
  expect(await outOfWindow(page, language), `${at}, at the first step`).toEqual([]);
  await runControl(page, "skip", language).click();
  await expect(resultArea(page)).toBeFocused();
  // Again from the start, without a request (GR-A10).
  await scrollToEnd(page);
  await pressWithoutScroll(page, runControl(page, "backToStart", language));
  await rests(runControl(page, "goOn", language), false);
  await scrollToEnd(page);
  await pressWithoutScroll(page, runControl(page, "goOn", language));
  await page.clock.runFor(400);
  await expect(running(page)).toHaveCount(1);
  expect(await outOfWindow(page, language), `${at}, at the first step again`).toEqual([]);
  await runControl(page, "skip", language).click();
  await expect(resultArea(page)).toBeFocused();
}

for (const [pathway, language, count] of [
  ["explorer", "id", 12],
  ["builder", "en", 20],
] as const) {
  test(`play sizes: at three sizes, from the end of ${count} blocks of the ${pathway} pathway, the whole board and the four controls are in the window when the playback begins, at its first step and when it is played again`, async ({
    page,
    server,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.clock.install();
    await arriveAt(page, server, pathway, 9, language);
    await build(page, language, tapsOf(longest[pathway]));
    await expect(programBlocks(page)).toHaveCount(count);
    await stopClock(page);
    for (const [size, width, height] of sizes) {
      await page.setViewportSize({ width, height });
      // The program is longer than the room below the board on every size.
      expect(
        await page.evaluate(
          () => document.documentElement.scrollHeight - document.documentElement.clientHeight,
        ),
        size,
      ).toBeGreaterThan(0);
      await expectFirstStepInView(page, language, size);
    }
  });
}

test("play sizes: with the note that the level has changed above the board, and after a lost run with its message as well, the playback still begins with the board and the controls in the window, at three sizes (replaced answer for the lost run)", async ({
  page,
  server,
}) => {
  const language = "en";
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.clock.install();
  await arriveAt(page, server, "builder", 9, language);
  await build(page, language, tapsOf(longest.builder));
  await control(page, "back", language).click();
  // A new version of the level that takes one block less, so the kept program is dropped.
  const narrowed: TreePlan = {
    ...testTree,
    builder: [
      ...testTree.builder.slice(0, -1),
      {
        id: testLevels.builderNested.id,
        contents: [
          testLevels.builderNested.contents[0],
          { ...testLevels.builderNested.contents[0], maxBlocks: 19 },
        ],
      },
    ],
  };
  await importLevels(server, narrowed);
  await levels(page).nth(8).click();
  const note = page.getByRole("status").nth(2);
  await expect(note).toHaveText(translations.levelRefusals.levelChanged[language]);
  await build(page, language, tapsOf(longest.builder.slice(0, -1)));
  await expect(programBlocks(page)).toHaveCount(19);
  await stopClock(page);
  for (const [size, width, height] of sizes) {
    await page.setViewportSize({ width, height });
    await page.route(`**${runPath}`, (route) => route.fulfill({ status: 500 }), { times: 1 });
    await scrollToEnd(page);
    await pressWithoutScroll(page, runControl(page, "run", language));
    const message = page.getByRole("status").nth(1);
    await expect(message).toHaveText(translations.errors.general[language]);
    await expect(note).not.toBeEmpty();
    // The screen shows its top then, with the words, and Run is ready (GR-R4).
    await expect(message).toBeInViewport({ ratio: 1 });
    await rests(runControl(page, "run", language), false);
    await expectFirstStepInView(page, language, size);
  }
});

// Tab or Shift+Tab, as the control lies behind the focused element or before it, until the focus
// is on it. Nothing here gives the focus by a script.
async function tabTo(page: Page, target: Locator): Promise<void> {
  await expect(target).toBeVisible();
  const isBefore = await target.evaluate((element) => {
    const from = document.activeElement;
    return (
      from !== null &&
      !element.contains(from) &&
      (from.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_PRECEDING) !== 0
    );
  });
  const isThere = () => target.evaluate((element) => element === document.activeElement);
  for (let taken = 0; taken < 60 && !(await isThere()); taken += 1) {
    await page.keyboard.press(isBefore ? "Shift+Tab" : "Tab");
  }
  await expect(target, "Tab does not reach the control").toBeFocused();
}

// The focus is on this, and never on the page itself.
async function expectFocus(page: Page, target: Locator, when: string): Promise<void> {
  await expect(target, when).toBeFocused();
  expect(await page.evaluate(() => document.activeElement?.closest("main") !== null), when).toBe(
    true,
  );
}

// Enter or Space on a control that the keyboard has reached, and then where the focus is.
async function press(
  page: Page,
  target: Locator,
  after: Locator = target,
  key: "Enter" | "Space" = "Enter",
): Promise<void> {
  await tabTo(page, target);
  await page.keyboard.press(key);
  await expectFocus(page, after, `after ${await after.evaluate((one) => one.ariaLabel ?? "it")}`);
}

const editorControl = (page: Page, name: keyof typeof editorPictures, language: Language) =>
  page.getByRole("button", { name: editorPictures[name][language], exact: true });

// A wrong program and the right one of the first level of each pathway.
const loops = {
  explorer: {
    language: "id",
    wrong: ["move", "move", "move"],
    right: ["move", "move", "turn_right", "move", "move", "turn_left", "move", "move"],
  },
  builder: {
    language: "en",
    wrong: ["move", "move", "turn_right", "move"],
    right: ["move", "move", "move", "move", "move"],
  },
} as const;

for (const pathway of ["explorer", "builder"] as const) {
  test(`play sizes: by the keyboard alone, from the start screen of the ${pathway} pathway over building, running, pausing, skipping, the hint, a change, the success and the next level, the focus is after each change where it belongs and never on the page itself (replaced answers for a failed reading and an older version)`, async ({
    page,
    server,
  }) => {
    const { language, wrong, right } = loops[pathway];
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.clock.install();
    await makePlayer(page, server, pathway, 1, language);
    const frame = page.getByRole("main");
    await press(page, card(page, 0), frame);
    await press(page, choice(page, language, pathway), frame, "Space");
    // A level that cannot be read at first.
    await page.route("**/api/v1/levels/*", (route) => route.fulfill({ status: 500 }), { times: 1 });
    await press(page, levels(page).first(), frame);
    const again = control(page, "tryAgain", language);
    await press(page, again, frame);
    await expect(board(page, language)).toBeVisible();

    // Build, choose and remove.
    const block = (type: BlockType) => paletteBlock(page, type, language);
    const placed = (at: number) => programBlocks(page).nth(at);
    for (const type of wrong) {
      await press(page, block(type), block(type), "Space");
    }
    const last = wrong.length - 1;
    await press(page, placed(last));
    await expect(placed(last)).toHaveAttribute("aria-pressed", "true");
    // The block before the removed one takes the focus, as there is none behind it.
    await press(page, editorControl(page, "remove", language), placed(last - 1));
    await press(page, block(wrong[last] as BlockType));

    // Run, pause, go on and skip, to the hint.
    await stopClock(page);
    const run = runControl(page, "run", language);
    const pause = runControl(page, "pause", language);
    const goOn = runControl(page, "goOn", language);
    const skip = runControl(page, "skip", language);
    await press(page, run);
    await rests(pause, false);
    await expectFocus(page, run, "while the playback runs");
    await press(page, pause, goOn);
    await press(page, goOn, pause, "Space");
    await press(page, skip, resultArea(page));
    await expect(resultArea(page).locator("img")).toHaveCount(1);

    // A change takes the hint away, and the program is built anew.
    await press(page, block("move"));
    await expect(resultArea(page)).toBeEmpty();
    for (let count = wrong.length + 1; count > 0; count -= 1) {
      await press(page, placed(0));
      await press(
        page,
        editorControl(page, "remove", language),
        count === 1 ? block("move") : placed(0),
      );
    }
    await expect(programBlocks(page)).toHaveCount(0);
    for (const type of right) {
      await press(page, block(type));
    }

    // Run to the end by itself: the success takes the focus from Run.
    await press(page, run);
    await rests(pause, false);
    await page.clock.runFor(400 * (right.length + 1));
    await expectFocus(page, resultArea(page), "when the playback ends by itself");
    // Back to the start and on again.
    const back = runControl(page, "backToStart", language);
    await press(page, back);
    await expect(resultArea(page)).toBeEmpty();
    await press(page, goOn, pause);
    await page.clock.runFor(400 * (right.length + 1));
    await expectFocus(page, resultArea(page), "when the repeated playback ends");
    const way = (name: "playAgain" | "nextLevel") =>
      page.getByRole("button", { name: resultPictures[name][language], exact: true });
    await press(page, way("playAgain"), run);
    await press(page, run);
    await rests(skip, false);
    await press(page, skip, resultArea(page), "Space");
    await press(page, way("nextLevel"), frame);
    await expect(numberOnPage(page)).toHaveText("2");
    await expect(board(page, language)).toBeVisible();

    // A run of an older version, and the level read again.
    await page.route(
      `**${runPath}`,
      (route) =>
        route.fulfill({ status: 409, json: { error: { code: "level_version_outdated" } } }),
      { times: 1 },
    );
    await press(page, block("move"));
    await press(page, run);
    await expect(page.getByRole("status").nth(1)).not.toBeEmpty();
    await expectFocus(page, run, "after a refused run");
    await press(page, again, frame);
    await expect(board(page, language)).toBeVisible();
    await press(page, control(page, "back", language), frame);
    await expect(levels(page).first()).toBeVisible();
  });
}

// What a part draws, told without any colour: the lines and shadows of its elements and of what a
// style adds before and after them, pale parts, and the shapes of its pictures. Two parts with the
// same shape differ by colour alone, or by nothing.
const shapeOf = (target: Locator) =>
  target.evaluate(async (element) => {
    const shapes: string[] = [];
    for (const one of [element, ...element.querySelectorAll("*")]) {
      for (const added of [null, "::before", "::after"]) {
        const style = getComputedStyle(one, added);
        if (added !== null && style.content === "none") {
          continue;
        }
        const lines = (["Top", "Right", "Bottom", "Left"] as const).map((side) =>
          style[`border${side}Style`] === "none"
            ? "none"
            : `${style[`border${side}Style`]} ${style[`border${side}Width`]}`,
        );
        const shadow = style.boxShadow.replace(/rgba?\([^)]*\)/g, "");
        let drawing = "";
        if (added === null && one instanceof HTMLImageElement) {
          const answer = await fetch(one.src);
          drawing = (await answer.text()).replace(/#[0-9a-fA-F]{3,8}\b/g, "#");
        }
        shapes.push([added, ...lines, shadow, style.opacity, drawing].join("|"));
      }
    }
    return shapes.join("\n");
  });

interface Look {
  readonly name: string;
  readonly shape: string;
  readonly grey: Buffer;
}

// Without the line of the keyboard and away from the pointer. around widens the picture by what a
// style draws beside the part.
async function look(page: Page, name: string, target: Locator, around = 0): Promise<Look> {
  await expect(target).toBeVisible();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.mouse.move(0, 0);
  await target.scrollIntoViewIfNeeded();
  const shape = await shapeOf(target);
  if (around === 0) {
    return { name, shape, grey: await target.screenshot() };
  }
  const { x, y, width, height } = (await target.boundingBox()) as NonNullable<
    Awaited<ReturnType<Locator["boundingBox"]>>
  >;
  const clip = { x: x - around, y: y - 8, width: width + 2 * around, height: height + 16 };
  return { name, shape, grey: await page.screenshot({ clip }) };
}

// The pairs that cannot be told apart without colour.
function alike(looks: readonly Look[]): string[] {
  return looks.flatMap((one, at) =>
    looks
      .slice(at + 1)
      .flatMap((other) => [
        ...(one.shape === other.shape ? [`${one.name} and ${other.name} have one shape`] : []),
        ...(one.grey.equals(other.grey)
          ? [`${one.name} and ${other.name} look the same without colour`]
          : []),
      ]),
  );
}

test("play sizes: without colour, a free cell, a wall, the start and the goal of the board differ from each other, and so do the four directions of the character", async ({
  page,
  server,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await arriveAt(page, server, "explorer", 1, "id");
  await withoutColour(page);
  // The rows of the board and their cells; the character is the last part of the grid.
  const cellAt = (x: number, y: number) =>
    board(page, "id").locator(":scope > div > div").nth(y).locator(":scope > div").nth(x);
  const character = board(page, "id").locator("img[src*='/character-']").locator("xpath=..");
  const run = runControl(page, "run", "id");
  const directions: Look[] = [];
  for (const [direction, turns] of [
    ["east", []],
    ["north", ["turn_left"]],
    ["south", ["turn_right"]],
    ["west", ["turn_left", "turn_left"]],
  ] as const) {
    await build(page, "id", turns);
    await run.click();
    if (turns.length > 0) {
      await runControl(page, "skip", "id").click();
    }
    await expect(resultArea(page)).toBeFocused();
    await expect(character.locator("img")).toHaveAttribute(
      "src",
      new RegExp(`/character-${direction}-`),
    );
    directions.push(await look(page, direction, character));
    for (let count = turns.length; count > 0; count -= 1) {
      await programBlocks(page).first().click();
      await editorControl(page, "remove", "id").click();
    }
  }
  expect(alike(directions)).toEqual([]);
  // The character leaves the start, so that the start itself is seen.
  await build(page, "id", ["move", "move"]);
  await run.click();
  await runControl(page, "skip", "id").click();
  await expect(character.locator("img")).toHaveAttribute("src", /\/character-east-/);
  const grounds: Look[] = [];
  for (const [name, x, y] of [
    ["cell", 1, 1],
    ["wall", 3, 0],
    ["start", 0, 0],
    ["goal", 4, 2],
  ] as const) {
    await expect(cellAt(x, y).locator("img")).toHaveAttribute("src", new RegExp(`/${name}-`));
    grounds.push(await look(page, name, cellAt(x, y)));
  }
  expect(alike(grounds)).toEqual([]);
});

test("play sizes: without colour, a plain, a chosen, a running and a marked block of the program differ from each other at one place, and so does the marked end of the program from no mark", async ({
  page,
  server,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.clock.install();
  await arriveAt(page, server, "builder", 1, "en");
  await withoutColour(page);
  // North, and out of the board: the second block fails.
  await build(page, "en", ["turn_left", "move"]);
  const block = programBlocks(page).nth(1);
  const entry = block.locator("xpath=..");
  // The pointers reach 36 px beside the block.
  const blockLook = (name: string) => look(page, name, block, 36);
  const marks = async (name: string): Promise<Look> => ({
    ...(await blockLook(name)),
    // The entry too: its pointer and lines belong to the block.
    shape: await shapeOf(entry),
  });
  const plain = await marks("plain");
  await block.click();
  await expect(block).toHaveAttribute("aria-pressed", "true");
  const chosen = await marks("chosen");
  // Another block is chosen, so this one is plain again.
  await programBlocks(page).first().click();
  await stopClock(page);
  await runControl(page, "run", "en").click();
  await rests(runControl(page, "pause", "en"), false);
  await page.clock.runFor(800);
  await expect(entry).toHaveAttribute("aria-current", "step");
  await runControl(page, "pause", "en").click();
  const runningBlock = await marks("running");
  await runControl(page, "skip", "en").click();
  await expect(entry).toHaveAttribute("data-marked", "true");
  const marked = await marks("marked");
  expect(alike([plain, chosen, runningBlock, marked])).toEqual([]);

  // The end of a program that ran short: one block east, and nothing more.
  await programBlocks(page).first().click();
  await editorControl(page, "remove", "en").click();
  await programBlocks(page).first().click();
  await editorControl(page, "remove", "en").click();
  await build(page, "en", ["move"]);
  const list = page.locator("main ol:not([translate])").first().locator("xpath=..");
  const unmarked = await look(page, "no mark", list, 36);
  await runControl(page, "run", "en").click();
  await rests(runControl(page, "skip", "en"), false);
  await runControl(page, "skip", "en").click();
  await expect(list.locator("[data-marked]")).toHaveCount(1);
  expect(alike([unmarked, await look(page, "the end marked", list, 36)])).toEqual([]);
});

test("play sizes: without colour, an earned star differs from an empty one, and a success without a star target has neither", async ({
  page,
  server,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await arriveAt(page, server, "explorer", 3, "id");
  await withoutColour(page);
  const succeed = async (blocks: readonly Tap[]) => {
    await build(page, "id", blocks);
    await runControl(page, "run", "id").click();
    await rests(runControl(page, "skip", "id"), false);
    await runControl(page, "skip", "id").click();
    await expect(resultArea(page)).toBeFocused();
  };
  const pictures = resultArea(page).locator("img");
  const { way } = testLevels.noStarTarget.contents[0] as LevelContent;
  await succeed(tapsOf(way));
  await expect(pictures).toHaveCount(1);
  // The first level of the pathway has a star target: once within it and once above it.
  await control(page, "back", "id").click();
  await levels(page).first().click();
  await expect(board(page, "id")).toBeVisible();
  const { way: short, longerWay } = testLevels.wallsAndTurns.contents[0] as LevelContent;
  const stars: Look[] = [];
  for (const [name, blocks] of [
    ["earned", short],
    ["empty", longerWay ?? []],
  ] as const) {
    while ((await programBlocks(page).count()) > 0) {
      await programBlocks(page).first().click();
      await editorControl(page, "remove", "id").click();
    }
    await succeed(tapsOf(blocks));
    await expect(pictures).toHaveCount(2);
    stars.push(await look(page, name, pictures.last()));
  }
  expect(alike(stars)).toEqual([]);
});

test("play sizes: without colour, each control of a run and of the editor differs where it rests from where it is ready", async ({
  page,
  server,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.clock.install();
  await arriveAt(page, server, "explorer", 9, "id");
  await withoutColour(page);
  const seen = new Map<string, Look[]>();
  // Notes how a control looks now, and that it rests or not.
  const note = async (name: string, target: Locator, isResting: boolean) => {
    await rests(target, isResting);
    const one = await look(page, `${name} ${isResting ? "resting" : "ready"}`, target);
    seen.set(name, [...(seen.get(name) ?? []), one]);
  };
  const ofEditor = (name: keyof typeof editorPictures) => editorControl(page, name, "id");
  const noteEditor = (name: keyof typeof editorPictures, isResting: boolean) =>
    note(name, ofEditor(name), isResting);
  const placed = (at: number) => programBlocks(page).nth(at);

  // One block: the place behind it, then before it.
  await build(page, "id", ["move"]);
  await noteEditor("placeBack", false);
  await noteEditor("placeOn", true);
  await ofEditor("placeBack").click();
  await noteEditor("placeBack", true);
  await noteEditor("placeOn", false);
  // Two blocks: the first one chosen, then the second.
  await build(page, "id", ["turn_left"]);
  await placed(0).click();
  await noteEditor("moveEarlier", true);
  await noteEditor("moveLater", false);
  await placed(1).click();
  await noteEditor("moveEarlier", false);
  await noteEditor("moveLater", true);
  // A repeat behind them, where the place is: the block before it can go into it.
  await build(page, "id", ["repeat"]);
  await placed(1).click();
  await noteEditor("moveIn", false);
  await noteEditor("moveOut", true);
  await ofEditor("moveIn").click();
  await noteEditor("moveIn", true);
  await noteEditor("moveOut", false);
  // The repeat: its count at 2 and at 9.
  await placed(1).click();
  await noteEditor("fewer", true);
  await noteEditor("more", false);
  for (let count = 2; count < 9; count += 1) {
    await ofEditor("more").click();
  }
  await noteEditor("fewer", false);
  await noteEditor("more", true);

  // The four of a run: before it, and while it plays.
  const run = runControl(page, "run", "id");
  const second = run.locator("xpath=following-sibling::*[1]");
  const controls = [
    ["run", run],
    ["pause", second],
    ["backToStart", runControl(page, "backToStart", "id")],
    ["skip", runControl(page, "skip", "id")],
  ] as const;
  for (const [name, target] of controls) {
    await note(name, target, name !== "run");
  }
  await stopClock(page);
  await run.click();
  await rests(second, false);
  await page.clock.runFor(400);
  await expect(running(page)).toHaveCount(1);
  for (const [name, target] of controls) {
    await note(name, target, name === "run");
  }
  // To go on is another sign than to pause.
  const pausing = await look(page, "pause", second);
  await second.click();
  expect(alike([pausing, await look(page, "go on", runControl(page, "goOn", "id"))])).toEqual([]);

  expect([...seen.keys()]).toHaveLength(12);
  for (const [name, looks] of seen) {
    expect(looks, name).toHaveLength(2);
    expect(alike(looks), name).toEqual([]);
  }
});
