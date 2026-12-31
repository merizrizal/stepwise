// After a failure, on the built app with a real Stepwise server: the hint of the pathway, the marked
// place of the Builder pathway, both in the window at once, and going on (GR-F1 to GR-F6, GR-T5,
// WR-A5). No test waits for a playback in real time: it skips, or it moves the clock of the page.
// Answers that a test makes itself are named as replaced.

import type { Locator, Page } from "@playwright/test";
import type { Pathway } from "../src/keys.ts";
import type { BlockType } from "../src/play/program.ts";
import { translations } from "../src/translations.ts";
import { solveBefore, testLevels, testTree, writeTree } from "./support/levels.ts";
import { listOf, makeProfiles, openWithList } from "./support/profiles.ts";
import { test as base, expect, type StepwiseServer, startServer } from "./support/server.ts";
import {
  board,
  card,
  characterAt,
  choice,
  expectNoResult,
  expectResult,
  paletteBlock,
  program,
  programBlocks,
  resultArea,
  runControl,
} from "./support/visit-screens.ts";

const { editorPictures } = translations;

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

// Each failure of a level: the program that the server judges so, and what it marks. A block is
// named by its place in the lists, from 0, and the end of the program by "end".
type Tap = BlockType | keyof typeof editorPictures | { readonly block: number };
interface Failure {
  readonly outcome: "hit_wall" | "left_grid" | "ended_short" | "step_limit";
  readonly taps: readonly Tap[];
  readonly marks: readonly string[];
  // Whether the character ends where it began.
  readonly isUnmoved?: boolean;
}

const times = <T>(count: number, one: T): T[] => Array<T>(count).fill(one);
const tool = (page: Page, name: keyof typeof editorPictures) =>
  page.getByRole("button", { name: editorPictures[name].id, exact: true });
const rests = (target: Locator, isResting = true) =>
  expect(target).toHaveAttribute("aria-disabled", String(isResting));

async function build(page: Page, taps: readonly Tap[]): Promise<void> {
  for (const tap of taps) {
    const target =
      typeof tap === "object"
        ? programBlocks(page).nth(tap.block)
        : tap === "move" || tap === "turn_left" || tap === "turn_right" || tap === "repeat"
          ? paletteBlock(page, tap)
          : tool(page, tap);
    await target.click();
  }
}

async function empty(page: Page): Promise<void> {
  while ((await programBlocks(page).count()) > 0) {
    await programBlocks(page).first().click();
    await tool(page, "remove").click();
  }
}

async function open(page: Page, server: StepwiseServer, pathway: Pathway, position: number) {
  // The character is where its step left it, with no movement to wait for.
  await page.emulateMedia({ reducedMotion: "reduce" });
  const [profile] = await makeProfiles(server, "id");
  if (profile === undefined) {
    throw new Error("No player was made.");
  }
  if (position > 1) {
    await solveBefore(server, profile.id(), testTree, pathway, position);
  }
  await openWithList(page, listOf([{ profile }]));
  await card(page, 0).click();
  await choice(page, "id", pathway).click();
  await page
    .locator("ol")
    .getByRole("button")
    .nth(position - 1)
    .click();
  await expect(board(page)).toBeVisible();
}

// Run, and to the end at once: an answer without steps has nothing to skip.
async function runAndSkip(page: Page): Promise<void> {
  await runControl(page, "run").click();
  await expect(resultArea(page).locator("img").or(skipAwake(page)).first()).toBeVisible();
  if (await skipAwake(page).isVisible()) {
    await skipAwake(page).click();
  }
}
const skipAwake = (page: Page) =>
  runControl(page, "skip").and(page.locator("[aria-disabled=false]"));

// What the program marks, from its top to its bottom.
const marked = (page: Page): Promise<string[]> =>
  program(page).evaluate((top) => {
    const pathOf = (entry: Element): string => {
      const list = entry.parentElement as Element;
      const blocks = [...list.children].filter((one) => one.querySelector(":scope > button"));
      const at = String(blocks.indexOf(entry));
      return list === top ? at : `${pathOf(list.parentElement as Element)}.${at}`;
    };
    return [...(top.parentElement as Element).querySelectorAll("[data-marked]")].map((one) => {
      if (one.tagName !== "LI") {
        return "end";
      }
      // A screen reader hears it too.
      return one.getAttribute("aria-current") === "location" ? pathOf(one) : "unnamed";
    });
  });

// The lines around a block and the pointer beside it, without any colour: what tells two marks
// apart in grey (WR-A4).
const shapeOf = (block: Locator) =>
  block.evaluate((button) => {
    const pointer = (part: string) => {
      const { content, display, borderLeftWidth, borderRightWidth } = getComputedStyle(
        button,
        part,
      );
      return content === "none" || display === "none"
        ? "none"
        : `${borderLeftWidth} ${borderRightWidth}`;
    };
    const lines = getComputedStyle(button).boxShadow.replaceAll(/(rgba?|color)\([^)]*\) ?/g, "");
    return [lines, pointer("::before"), pointer("::after")];
  });

// The hint stands, with its mark, also after a choice and a move of the place.
async function expectFailure(page: Page, pathway: Pathway, { outcome, marks }: Failure) {
  await expectResult(page, pathway, outcome);
  expect(await marked(page)).toEqual(marks);
}

async function expectGoingOn(page: Page, pathway: Pathway, failure: Failure, start: string) {
  await build(page, failure.taps);
  await runAndSkip(page);
  await expectFailure(page, pathway, failure);
  await expect(resultArea(page)).toBeFocused();
  await expect(resultArea(page)).toBeInViewport({ ratio: 1 });
  expect((await characterAt(page)) === start).toBe(failure.isUnmoved === true);
  const ended = await characterAt(page);
  // The next Tab reaches a control of the screen.
  await page.keyboard.press("Tab");
  await expect(page.locator("main button:focus")).toHaveCount(1);

  if ((await programBlocks(page).count()) > 0) {
    await programBlocks(page).first().click();
    await expect(programBlocks(page).first()).toHaveAttribute("aria-pressed", "true");
    await expectFailure(page, pathway, failure);
    await tool(page, "placeBack").click();
    await expectFailure(page, pathway, failure);
  }
  expect(await characterAt(page)).toBe(ended);

  // Run again, with nothing changed.
  await runAndSkip(page);
  await expectFailure(page, pathway, failure);
  await expect(resultArea(page)).toBeFocused();

  // The first change takes both away, and the character is back.
  await paletteBlock(page, "turn_left").click();
  await expectNoResult(page);
  expect(await marked(page)).toEqual([]);
  expect(await characterAt(page)).toBe(start);
  await empty(page);
}

test("failure: Builder, on a level with nesting, each way to fail has its hint and marks the block where it failed, also inside a repeat, or the end, also of an empty program, or nothing; a choice and a move of the place keep both, Run goes again, and the first change takes both away", async ({
  page,
  server,
}) => {
  await open(page, server, "builder", 9);
  const start = await characterAt(page);
  const nine = (block: number): Tap[] => [{ block }, ...times<Tap>(7, "more")];
  const failures: readonly Failure[] = [
    { outcome: "ended_short", taps: [], marks: ["end"], isUnmoved: true },
    // The fourth move meets a wall, in the second turn of the repeat.
    { outcome: "hit_wall", taps: ["repeat", "move", "move"], marks: ["0.1"] },
    { outcome: "left_grid", taps: ["turn_left", "move"], marks: ["1"] },
    { outcome: "ended_short", taps: ["move"], marks: ["end"] },
    // A turn and then 9 times 9 times 3 turns are more than the 200 steps of a run, which ends
    // looking west.
    {
      outcome: "step_limit",
      taps: [
        ...(["turn_right", "repeat", "repeat", "turn_left", "turn_left", "turn_left"] as const),
        ...nine(1),
        ...nine(2),
      ],
      marks: [],
    },
  ];
  for (const failure of failures) {
    await expectGoingOn(page, "builder", failure, start);
  }

  // A marked block is neither the chosen nor the running one, by more than colour (GR-F2, WR-A4).
  // Five turns to the left and a move leave the grid to the north.
  await build(page, [...times<Tap>(5, "turn_left"), "move"]);
  const first = programBlocks(page).nth(0);
  const second = programBlocks(page).nth(5);
  await runControl(page, "run").click();
  const current = page.locator("main li[aria-current='step']");
  await expect(current).toHaveCount(1);
  await runControl(page, "pause").click();
  const running = await shapeOf(current.locator("> button"));
  await runControl(page, "skip").click();
  await expectResult(page, "builder", "left_grid");
  const atBlock = await shapeOf(second);
  const plain = await shapeOf(first);
  await first.click();
  const chosen = await shapeOf(first);
  await second.click();
  const both = await shapeOf(second);
  const shapes = [plain, chosen, running, atBlock, both].map((shape) => shape.join(" / "));
  expect(new Set(shapes).size).toBe(shapes.length);
  // Chosen and marked, it shows both: the line inside and the lines around.
  expect(both[0]).toContain("inset");
  expect(both[2]).toBe(atBlock[2]);
  expect(atBlock[2]).not.toBe("none");

  // The result goes while the focus is in it: the focus goes to Run and is not lost (WR-A5).
  await runAndSkip(page);
  await expect(resultArea(page)).toBeFocused();
  await paletteBlock(page, "move").evaluate((button) => (button as HTMLElement).click());
  await expectNoResult(page);
  await expect(runControl(page, "run")).toBeFocused();
});

test("failure: Explorer, each way to fail has its hint as a picture alone and marks nothing, and going on is the same (replaced answer for the step limit)", async ({
  page,
  server,
}) => {
  await open(page, server, "explorer", 1);
  const start = await characterAt(page);
  const failures: readonly Failure[] = [
    { outcome: "ended_short", taps: [], marks: [], isUnmoved: true },
    // A wall stands three cells ahead, and the grid ends above the start.
    { outcome: "hit_wall", taps: ["move", "move", "move"], marks: [] },
    { outcome: "left_grid", taps: ["turn_left", "move"], marks: [] },
    { outcome: "ended_short", taps: ["move"], marks: [] },
  ];
  for (const failure of failures) {
    await expectGoingOn(page, "explorer", failure, start);
  }
  const { x, y, direction } = testLevels.wallsAndTurns.contents[0].start;
  const steps = Array.from({ length: 200 }, (_, at) => ({
    ...{ step: at + 1, block: [0], event: "turned_left" },
    ...{ position: { x, y }, direction: "north" },
  }));
  await page.route("**/api/v1/runs", (route) =>
    route.fulfill({ json: { outcome: "step_limit", star: false, block_count: 1, steps } }),
  );
  const limit: Failure = { outcome: "step_limit", taps: ["turn_left"], marks: [] };
  expect(direction).not.toBe("north");
  await expectGoingOn(page, "explorer", limit, start);
});

// 20 blocks, two repeats deep. The last one, a move, leaves the grid to the north.
const tallest: readonly Tap[] = [
  ...(["repeat", "repeat"] as const),
  ...(["turn_left", "turn_right", "turn_left", "turn_right", "turn_left", "turn_right"] as const),
  "placeOn",
  ...(["turn_left", "turn_right"] as const),
  "placeOn",
  ...(["turn_left", "turn_right", "turn_left", "turn_right"] as const),
  ...(["turn_left", "turn_right", "turn_left", "turn_right"] as const),
  "turn_left",
  "move",
];

// Where the hint, the marked place and the program stand in the window.
const places = (page: Page) =>
  page.evaluate(() => {
    const [hint, mark, list] = [
      "main div[tabindex='-1'] > span",
      "main [data-marked]",
      "main ol:not([translate])",
    ].map((one) => {
      const found = document.querySelector(one) as Element;
      return found.getBoundingClientRect().toJSON() as DOMRect;
    }) as [DOMRect, DOMRect, DOMRect];
    const middle = document.elementFromPoint(mark.x + mark.width / 4, mark.y + mark.height / 2);
    return {
      ...{ hint, mark, list, width: innerWidth, height: innerHeight },
      isOnTop: middle?.closest("[data-marked]") !== null,
    };
  });

// GR-F6: both inside the window, the marked place with the 8px of its lines, and apart.
async function expectBothInView(page: Page, isTall: boolean): Promise<void> {
  const { hint, mark, list, width, height, isOnTop } = await places(page);
  const lines = 8;
  for (const [box, more] of [
    [hint, 0],
    [mark, lines],
  ] as const) {
    expect(box.top - more).toBeGreaterThanOrEqual(0);
    expect(box.bottom + more).toBeLessThanOrEqual(height);
    expect(box.left).toBeGreaterThanOrEqual(0);
    expect(box.right).toBeLessThanOrEqual(width);
  }
  expect(isOnTop).toBe(true);
  // Above the marked place on the tall size, beside the program on the wide ones.
  if (isTall) {
    expect(mark.top - lines).toBeGreaterThanOrEqual(hint.bottom);
  } else {
    expect(hint.right).toBeLessThanOrEqual(list.left);
  }
}

// Run by the keyboard without moving the page, and the playback to its end by the clock of the
// page or by skip, again by the keyboard: the test scrolls nothing from then on. atEnd: the child
// looks at the end of the program while the character walks.
async function playThrough(
  page: Page,
  outcome: "left_grid" | "ended_short",
  { atEnd, bySkip = false }: { readonly atEnd: boolean; readonly bySkip?: boolean },
): Promise<void> {
  const press = async (name: "run" | "skip") => {
    await runControl(page, name).evaluate((button) =>
      (button as HTMLElement).focus({ preventScroll: true }),
    );
    await page.keyboard.press("Enter");
  };
  await press("run");
  await rests(runControl(page, "skip"), false);
  if (atEnd) {
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  }
  await expectNoResult(page);
  if (bySkip) {
    await press("skip");
  } else {
    await page.clock.runFor(60_000);
  }
  await expectResult(page, "builder", outcome);
  await expect(resultArea(page)).toBeFocused();
}

// What the focused control shows of itself below the hint.
const isUncovered = (target: Locator) =>
  target.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const hint = document.querySelector("main div[tabindex='-1'] > span") as Element;
    const over = hint.getBoundingClientRect();
    const isApart = box.right <= over.left || box.left >= over.right;
    return box.top >= 0 && box.bottom <= innerHeight && (isApart || box.top >= over.bottom);
  });

// Puts a block this far below the lower edge of the hint. Gives its middle and that edge.
const scrollTo = (block: Locator, below: number) =>
  block.evaluate((button, by) => {
    const hint = document.querySelector("main div[tabindex='-1'] > span") as Element;
    const under = hint.getBoundingClientRect().bottom;
    window.scrollBy(0, button.getBoundingClientRect().top - under - by);
    const box = button.getBoundingClientRect();
    return [box.x + box.width / 2, under] as const;
  }, below);

for (const [size, width, height] of [
  ["1366 by 768", 1366, 768],
  ["1280 by 800", 1280, 800],
  ["800 by 1280", 800, 1280],
] as const) {
  const isTall = height > width;
  test(`failure: at ${size}, with 20 nested blocks, the hint and the marked place are in the window together, at the last block, at the end behind it and near the top${isTall ? ", and no button that gets the focus or a tap stays under the hint" : ""}`, async ({
    page,
    server,
  }) => {
    await page.setViewportSize({ width, height });
    await page.clock.install();
    await open(page, server, "builder", 9);
    await build(page, tallest);
    await expect(programBlocks(page)).toHaveCount(20);

    await playThrough(page, "left_grid", { atEnd: true, bySkip: true });
    expect(await marked(page)).toEqual(["10"]);
    await expectBothInView(page, isTall);

    // The last block is a turn now: the program ends short, and its end is marked.
    await build(page, [{ block: 19 }, "remove", "turn_right"]);
    await playThrough(page, "ended_short", { atEnd: false });
    expect(await marked(page)).toEqual(["end"]);
    await expectBothInView(page, isTall);
    // The place of the next block stands at the end too, above the mark and apart from it.
    const placeBox = await program(page).locator(":scope > li:last-child img").boundingBox();
    const endBox = await page.locator("main [data-marked]").boundingBox();
    expect((placeBox?.y ?? 0) + (placeBox?.height ?? 0)).toBeLessThanOrEqual(endBox?.y ?? 0);

    // A failure near the top of the program while the child looks at its end: the app scrolls back
    // to it, and on the tall size it stays below the hint. The program is then as before.
    await build(page, [{ block: 3 }, "remove", "move"]);
    await playThrough(page, "left_grid", { atEnd: true });
    expect(await marked(page)).toEqual(["0.0.1"]);
    await expectBothInView(page, isTall);

    if (!isTall) {
      return;
    }
    await build(page, [{ block: 3 }, "remove", "turn_right"]);
    await playThrough(page, "ended_short", { atEnd: false });
    // Back through the program by the keyboard: each block comes below the hint (WR-A5).
    await programBlocks(page)
      .last()
      .evaluate((button) => (button as HTMLElement).focus({ preventScroll: true }));
    for (let at = 18; at >= 0; at -= 1) {
      await page.keyboard.press("Shift+Tab");
      await expect(programBlocks(page).nth(at)).toBeFocused();
      expect(await isUncovered(programBlocks(page).nth(at))).toBe(true);
    }
    // A tap on the part of a block that looks out below the hint brings the whole block out.
    const block = programBlocks(page).nth(2);
    const [x, under] = await scrollTo(block, -20);
    expect(await isUncovered(block)).toBe(false);
    await page.mouse.click(x, under + 10);
    await expect(block).toHaveAttribute("aria-pressed", "true");
    await expect.poll(() => isUncovered(block)).toBe(true);
    // The place of the next block stands after the chosen one. A tap on the next block takes it
    // from above that block, which moves up: it does not go under the hint.
    const lower = programBlocks(page).nth(3);
    const [left, below] = await scrollTo(lower, 4);
    await page.mouse.click(left, below + 20);
    await expect(lower).toHaveAttribute("aria-pressed", "true");
    await expect.poll(() => isUncovered(lower)).toBe(true);
    // A tap on a block that nothing covers scrolls nothing. The first change, here one that keeps
    // the height of the page, takes the hint away, and nothing moves as it goes.
    const scrolled = () => page.evaluate(() => scrollY);
    const stood = await scrolled();
    await programBlocks(page).nth(8).click();
    await expectResult(page, "builder", "ended_short");
    expect(await scrolled()).toBe(stood);
    const above = () => block.evaluate((button) => Math.round(button.getBoundingClientRect().top));
    const seen = await above();
    await tool(page, "moveLater").evaluate((button) => {
      (button as HTMLElement).focus({ preventScroll: true });
      (button as HTMLElement).click();
    });
    await expectNoResult(page);
    expect(await above()).toBe(seen);
  });
}
