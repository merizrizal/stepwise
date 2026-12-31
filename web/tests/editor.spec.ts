// The editor of a level on the build in Chrome, with a real Stepwise server (GR-E1 to GR-E10, GR-K1,
// GR-K2, GR-K5, GR-T3 to GR-T5, GR-V1 to GR-V3, INV-4): the blocks of the level, adding at the one
// place, choosing, moving, counting and removing by taps, the number of blocks and the answers at
// the limits, the same by mouse, by a finger and by the keyboard, nothing by dragging, and the
// program as code for Builder.
//
// The program is read from the page as a screen reader names its blocks. The levels are stored by
// the real import. Nothing here runs a program.
//
// The IDs here are real ones of temporary databases. No test gives one, or a stored text, to
// expect(), which would print it.

import { readFileSync } from "node:fs";
import type { Locator, Page } from "@playwright/test";
import type { Language, Pathway } from "../src/keys.ts";
import type { BlockType } from "../src/play/program.ts";
import { type EditorPictureName, translations } from "../src/translations.ts";
import {
  importLevels,
  type LevelContent,
  numberedLevels,
  solveBefore,
  type TreeLevel,
  type TreePlan,
  testLevels,
  writeTree,
} from "./support/levels.ts";
import { listOf, makeProfiles, openWithList } from "./support/profiles.ts";
import { test as base, expect, type StepwiseServer, startServer } from "./support/server.ts";
import type { Recorder } from "./support/test.ts";
import {
  board,
  buttonNames,
  card,
  choice,
  control,
  counter,
  paletteBlock,
  placeMark,
  program,
  programBlocks,
  programOnPage,
  runControl,
  runNames,
} from "./support/visit-screens.ts";

const { blockNames, editorPictures, editorRefusalPictures, editorRefusals, levelRefusals } =
  translations;
// The names of the blocks as they are read from the page.
const M = blockNames.move.id;
const L = blockNames.turn_left.id;
const R = blockNames.turn_right.id;
// A repeat as it begins: twice.
const U = `${blockNames.repeat.id} 2`;

const contentOf = ({ contents }: TreeLevel): LevelContent => contents?.[0] as LevelContent;

// Two blocks in the palette and twelve blocks at most, for Builder too.
const fewContent = { ...contentOf(testLevels.fewBlocks), size: 6 };
const builderFew = { id: "builder-few", contents: [fewContent] as const };

const editorTree = {
  explorer: [
    testLevels.wallsAndTurns,
    testLevels.fewBlocks,
    testLevels.noStarTarget,
    ...numberedLevels("explorer", 8).slice(3),
    testLevels.explorerRepeat,
  ],
  builder: [
    builderFew,
    ...numberedLevels("builder", 3).slice(1),
    testLevels.builderRepeat,
    ...numberedLevels("builder", 8).slice(4),
    testLevels.builderNested,
  ],
} satisfies TreePlan;

const test = base.extend<{ plan: TreePlan }>({
  plan: [editorTree, { option: true }],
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
const back = (page: Page) => control(page, "back");

async function openLevel(page: Page, position: number, language: Language = "id"): Promise<void> {
  await levels(page)
    .nth(position - 1)
    .click();
  await expect(board(page, language)).toBeVisible();
}

async function openMapOf(
  page: Page,
  pathway: Pathway,
  at = 0,
  language: Language = "id",
): Promise<void> {
  await card(page, at).click();
  await choice(page, language, pathway).click();
  await expect(levels(page).first()).toBeVisible();
}

// A new player on the start screen, for whom the levels before this one are solved.
async function arrive(
  page: Page,
  server: StepwiseServer,
  pathway: Pathway,
  position: number,
  players = 1,
  language: Language = "id",
): Promise<void> {
  const made = await makeProfiles(server, ...Array<Language>(players).fill(language));
  if (position > 1) {
    for (const profile of made) {
      await solveBefore(server, profile.id(), editorTree, pathway, position);
    }
  }
  await openWithList(page, listOf(made.map((profile) => ({ profile }))));
}

async function arriveAt(
  page: Page,
  server: StepwiseServer,
  pathway: Pathway,
  position: number,
): Promise<void> {
  await arrive(page, server, pathway, position);
  await openMapOf(page, pathway);
  await openLevel(page, position);
}

async function add(page: Page, ...blocks: readonly BlockType[]): Promise<void> {
  for (const block of blocks) {
    await paletteBlock(page, block).click();
  }
}

const times = (count: number, block: BlockType): BlockType[] => Array(count).fill(block);

// Each control of the editor, which every name of its pictures but the one of the place is for.
type ControlName = Exclude<EditorPictureName, "place">;
const editorControl = (page: Page, name: ControlName, language: Language = "id") =>
  page.getByRole("button", { name: editorPictures[name][language], exact: true });

// A placed block, by its place in the order in which the program is read.
const placed = (page: Page, at: number) => programBlocks(page).nth(at);

async function choose(page: Page, at: number): Promise<void> {
  await placed(page, at).click();
  await expect(placed(page, at)).toHaveAttribute("aria-pressed", "true");
}

async function remove(page: Page, at: number): Promise<void> {
  await choose(page, at);
  await editorControl(page, "remove").click();
}

// The program as it is read from the page, with its one place and the number of its blocks.
async function expectProgram(page: Page, written: string, most: number): Promise<void> {
  await expect.poll(() => programOnPage(page)).toBe(written);
  await expect(placeMark(page)).toHaveCount(1);
  await expect(counter(page)).toHaveText(`${await programBlocks(page).count()}/${most}`);
}

// Where the answer to a tap stands: in a part of the page that a screen reader announces.
const announced = (page: Page, what: Locator) => page.locator("main output").filter({ has: what });

// The answer to a tap that the level refuses: its picture, and for Builder its sentence too.
async function expectRefusal(
  page: Page,
  pathway: Pathway,
  kind: "programFull" | "noRepeatHere",
): Promise<void> {
  const sentence = page.getByText(editorRefusals[kind].id, { exact: true });
  const picture = announced(page, page.locator("img")).locator("img");
  await expect(picture).toHaveCount(1);
  await expect(picture).toHaveAttribute(
    "src",
    new RegExp(kind === "programFull" ? "/program-full-" : "/no-repeat-here-"),
  );
  if (pathway === "builder") {
    await expect(announced(page, sentence)).toHaveCount(1);
    await expect(picture).toHaveAttribute("alt", "");
  } else {
    await expect(sentence).toHaveCount(0);
    await expect(picture).toHaveAttribute("alt", editorRefusalPictures[kind].id);
  }
}

const expectNoRefusal = (page: Page) => expect(announced(page, page.locator("img"))).toHaveCount(0);

// What was sent for levels and runs, in the order of sending.
const sentFor = ({ requests }: Recorder) =>
  requests
    .map(({ method, url }) => `${method} ${new URL(url).pathname}`)
    .filter((one) => one.includes(" /api/v1/levels") || one.includes(" /api/v1/runs"));

for (const { pathway, opened } of [
  {
    pathway: "explorer",
    opened: [
      [1, testLevels.wallsAndTurns],
      [2, testLevels.fewBlocks],
      [9, testLevels.explorerRepeat],
    ],
  },
  {
    pathway: "builder",
    opened: [
      [1, builderFew],
      [4, testLevels.builderRepeat],
    ],
  },
] as const) {
  test(`editor: the palette of the ${pathway} pathway holds exactly the blocks of each level, in its order, and the program begins empty with its one place`, async ({
    page,
    server,
  }) => {
    await arrive(page, server, pathway, 9);
    await openMapOf(page, pathway);
    for (const [at, [position, level]] of opened.entries()) {
      await openLevel(page, position);
      const { allowedBlocks, maxBlocks } = contentOf(level);
      await expect
        .poll(() => buttonNames(page))
        .toEqual([
          translations.pictures.back.id,
          ...runNames("id"),
          ...allowedBlocks.map((block) => blockNames[block].id),
          editorPictures.placeBack.id,
          editorPictures.placeOn.id,
        ]);
      for (const block of allowedBlocks) {
        const button = paletteBlock(page, block);
        const file = block.replace("_", "-");
        await expect(button.locator("img")).toHaveAttribute("src", new RegExp(`/${file}-`));
        // Explorer has the picture alone, Builder the word with it.
        await expect(button).toHaveText(pathway === "builder" ? blockNames[block].id : "");
      }
      await expectProgram(page, "|", maxBlocks);
      // There is no other place to move to, so both controls rest.
      for (const name of ["placeBack", "placeOn"] as const) {
        await expect(editorControl(page, name)).toHaveAttribute("aria-disabled", "true");
      }
      if (at + 1 < opened.length) {
        await back(page).click();
      }
    }
  });
}

test("editor: a block goes to the one place, at the end, at the beginning, in the middle, into an empty repeat and into a filled one, also two deep", async ({
  page,
  server,
}) => {
  await arriveAt(page, server, "builder", 9);
  const shows = (written: string) => expectProgram(page, written, 20);
  await add(page, "move");
  await shows(`${M} |`);
  await add(page, "turn_left");
  await shows(`${M} ${L} |`);
  // Adding leaves the focus on the palette.
  await expect(paletteBlock(page, "turn_left")).toBeFocused();
  await editorControl(page, "placeBack").click();
  await editorControl(page, "placeBack").click();
  await shows(`| ${M} ${L}`);
  await add(page, "turn_right");
  await shows(`${R} | ${M} ${L}`);
  await editorControl(page, "placeOn").click();
  await add(page, "move");
  await shows(`${R} ${M} ${M} | ${L}`);
  await editorControl(page, "placeOn").click();
  await add(page, "repeat");
  await shows(`${R} ${M} ${M} ${L} ${U}[|]`);
  await add(page, "move");
  await shows(`${R} ${M} ${M} ${L} ${U}[${M} |]`);
  await editorControl(page, "placeBack").click();
  await add(page, "turn_left");
  await shows(`${R} ${M} ${M} ${L} ${U}[${L} | ${M}]`);
  await add(page, "repeat");
  await shows(`${R} ${M} ${M} ${L} ${U}[${L} ${U}[|] ${M}]`);
  await add(page, "turn_right");
  await shows(`${R} ${M} ${M} ${L} ${U}[${L} ${U}[${R} |] ${M}]`);
  // Out of the inner repeat and then out of the outer one.
  for (let step = 0; step < 3; step += 1) {
    await editorControl(page, "placeOn").click();
  }
  await shows(`${R} ${M} ${M} ${L} ${U}[${L} ${U}[${R}] ${M}] |`);
  await expect(editorControl(page, "placeOn")).toHaveAttribute("aria-disabled", "true");
  // The count stands as a numeral with each repeat.
  await expect(program(page).locator("button span[translate='no']")).toHaveText(["2", "2"]);
});

test("editor: each repeat has a frame around its count and what it holds, also when that is nothing and two deep", async ({
  page,
  server,
}) => {
  await arriveAt(page, server, "builder", 9);
  await add(page, "repeat", "repeat");
  // The place goes out of both, so that the inner one holds nothing at all.
  await editorControl(page, "placeOn").click();
  await editorControl(page, "placeOn").click();
  await expectProgram(page, `${U}[${U}[]] |`, 20);
  const frames = await program(page)
    .locator("li:has(> ol)")
    .evaluateAll((all) =>
      all.map((entry) => {
        const [block, inside] = [...entry.children].map((one) => one.getBoundingClientRect()) as [
          DOMRect,
          DOMRect,
        ];
        const outer = entry.getBoundingClientRect();
        const style = getComputedStyle(entry);
        const widths = [style.borderTopWidth, style.borderRightWidth];
        widths.push(style.borderBottomWidth, style.borderLeftWidth);
        return {
          isFramed:
            style.borderTopStyle === "solid" && widths.every((one) => Number.parseFloat(one) >= 3),
          isAround: [block, inside].every(
            (part) =>
              part.left >= outer.left &&
              part.right <= outer.right &&
              part.top >= outer.top &&
              part.bottom <= outer.bottom,
          ),
          isSetIn: inside.left > block.left && inside.top >= block.bottom,
          isRoomy: inside.height >= 48,
        };
      }),
    );
  const framed = { isFramed: true, isAround: true, isSetIn: true, isRoomy: true };
  expect(frames).toEqual([framed, framed]);
});

test("editor: a tap on a placed block chooses it and puts the place behind it, and remove is there only while a block is chosen", async ({
  page,
  server,
  recorder,
}) => {
  await arriveAt(page, server, "explorer", 1);
  const shows = (written: string) => expectProgram(page, written, 12);
  await add(page, "move", "turn_left", "turn_right");
  await expect(editorControl(page, "remove")).toHaveCount(0);
  await choose(page, 1);
  await shows(`${M} ${L}* | ${R}`);
  // The block that was tapped keeps the focus, although the place moves in the list.
  await expect(placed(page, 1)).toBeFocused();
  await expect(editorControl(page, "remove")).toHaveCount(1);
  // A second tap on the chosen block does nothing.
  await placed(page, 1).click();
  await shows(`${M} ${L}* | ${R}`);
  await choose(page, 0);
  await shows(`${M}* | ${L} ${R}`);
  // Moving the place lets the block go. The focus stays on the control that was tapped.
  await editorControl(page, "placeOn").click();
  await shows(`${M} ${L} | ${R}`);
  await expect(editorControl(page, "remove")).toHaveCount(0);
  await expect(editorControl(page, "placeOn")).toBeFocused();
  // From a place in front of it.
  for (let step = 0; step < 2; step += 1) {
    await editorControl(page, "placeBack").click();
  }
  await shows(`| ${M} ${L} ${R}`);
  await placed(page, 2).focus();
  await page.keyboard.press("Enter");
  await shows(`${M} ${L} ${R}* |`);
  await expect(placed(page, 2)).toBeFocused();
  await editorControl(page, "placeBack").click();
  await shows(`${M} ${L} | ${R}`);
  await expect(editorControl(page, "placeBack")).toBeFocused();
  expect(sentFor(recorder)).toEqual([`GET /api/v1/levels/${testLevels.wallsAndTurns.id}`]);
});

test("editor: remove takes the chosen block, from the middle, the end and the beginning, a repeat leaves its content in its place, and the focus goes to a block that stays", async ({
  page,
  server,
}) => {
  await arriveAt(page, server, "builder", 4);
  const shows = (written: string) => expectProgram(page, written, 20);
  await add(page, "move", "repeat", "turn_left", "turn_right");
  await editorControl(page, "placeOn").click();
  await add(page, "move", "move");
  await shows(`${M} ${U}[${L} ${R}] ${M} ${M} |`);
  // The repeat in the middle: one block less, and its content stays in order.
  await remove(page, 1);
  await shows(`${M} ${L} ${R} | ${M} ${M}`);
  await expect(placed(page, 1)).toBeFocused();
  // The last block: the one before it is next.
  await remove(page, 4);
  await shows(`${M} ${L} ${R} ${M} |`);
  await expect(placed(page, 3)).toBeFocused();
  // The first block, by the keyboard.
  await choose(page, 0);
  await editorControl(page, "remove").focus();
  await page.keyboard.press("Enter");
  await shows(`| ${L} ${R} ${M}`);
  await expect(placed(page, 0)).toBeFocused();
  await remove(page, 1);
  await remove(page, 1);
  await shows(`${L} |`);
  await expect(placed(page, 0)).toBeFocused();
  // The only block: the focus goes to the palette.
  await remove(page, 0);
  await shows("|");
  await expect(paletteBlock(page, "move")).toBeFocused();
  await expect(editorControl(page, "remove")).toHaveCount(0);
});

test("editor: at the longest program a tap on the palette is answered with a picture for Explorer, also when a repeat is the twelfth block", async ({
  page,
  server,
}) => {
  await arriveAt(page, server, "explorer", 9);
  await add(page, ...times(11, "move"), "repeat");
  const full = `${Array(11).fill(M).join(" ")} ${U}[|]`;
  await expectProgram(page, full, 12);
  await expectNoRefusal(page);
  // The palette does not rest: its tap is answered.
  await expect(paletteBlock(page, "move")).toHaveAttribute("aria-disabled", "false");
  await add(page, "move");
  await expectRefusal(page, "explorer", "programFull");
  await expectProgram(page, full, 12);
  await editorControl(page, "placeOn").click();
  await add(page, "repeat");
  await expectRefusal(page, "explorer", "programFull");
  await expectProgram(page, `${Array(11).fill(M).join(" ")} ${U}[] |`, 12);
});

test("editor: at the longest program Builder is answered with the sentence too, each time anew, and the answer goes with the next change", async ({
  page,
  server,
}) => {
  await arriveAt(page, server, "builder", 1);
  await add(page, ...times(12, "move"));
  const full = `${Array(12).fill(M).join(" ")} |`;
  await expectProgram(page, full, 12);
  await add(page, "move");
  await expectRefusal(page, "builder", "programFull");
  await expectProgram(page, full, 12);
  const answer = announced(page, page.locator("img")).locator("img");
  await answer.evaluate((one) => Reflect.set(one, "isSeen", true));
  await add(page, "turn_right");
  await expectRefusal(page, "builder", "programFull");
  expect(await answer.evaluate((one) => Reflect.get(one, "isSeen") === true)).toBe(false);
  // Choosing a block is the next change.
  await choose(page, 0);
  await expectNoRefusal(page);
  await editorControl(page, "remove").click();
  await add(page, "turn_right");
  await expectNoRefusal(page);
  await expectProgram(page, `${R} | ${Array(11).fill(M).join(" ")}`, 12);
});

for (const { pathway, position } of [
  { pathway: "explorer", position: 9 },
  { pathway: "builder", position: 4 },
] as const) {
  test(`editor: a repeat in a repeat on a level without nesting is answered for ${pathway}, and the program stays`, async ({
    page,
    server,
  }) => {
    await arriveAt(page, server, pathway, position);
    const most = pathway === "builder" ? 20 : 12;
    await add(page, "repeat");
    await expectProgram(page, `${U}[|]`, most);
    await add(page, "repeat");
    await expectRefusal(page, pathway, "noRepeatHere");
    await expectProgram(page, `${U}[|]`, most);
    await add(page, "move");
    await expectNoRefusal(page);
    await expectProgram(page, `${U}[${M} |]`, most);
  });
}

test("editor: on a level with nesting a third repeat in two is answered too", async ({
  page,
  server,
}) => {
  await arriveAt(page, server, "builder", 9);
  await add(page, "repeat", "repeat");
  await expectNoRefusal(page);
  await add(page, "repeat");
  await expectRefusal(page, "builder", "noRepeatHere");
  await expectProgram(page, `${U}[${U}[|]]`, 20);
});

test("editor: the program is there again when the level is opened again, another player sees an empty one, each opening reads the level once and nothing is stored or run", async ({
  page,
  server,
  recorder,
}) => {
  await arrive(page, server, "explorer", 1, 2);
  await openMapOf(page, "explorer");
  await openLevel(page, 1);
  const stored = () =>
    page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]));
  const before = await stored();
  const address = page.url();
  await add(page, "move", "turn_left");
  await choose(page, 0);
  await expectProgram(page, `${M}* | ${L}`, 12);
  expect((await stored()) === before).toBe(true);
  expect(page.url() === address).toBe(true);

  await back(page).click();
  await openLevel(page, 1);
  await expectProgram(page, `${M} ${L} |`, 12);

  // Another player has nothing of it, and neither has the first one afterwards (GR-K2).
  await control(page, "back").click();
  await control(page, "home").click();
  await openMapOf(page, "explorer", 1);
  await openLevel(page, 1);
  await expectProgram(page, "|", 12);
  await control(page, "back").click();
  await control(page, "home").click();
  await openMapOf(page, "explorer", 0);
  await openLevel(page, 1);
  await expectProgram(page, "|", 12);

  const { id } = testLevels.wallsAndTurns;
  expect(sentFor(recorder)).toEqual(Array(4).fill(`GET /api/v1/levels/${id}`));
});

// The first level of each pathway in a later version that takes fewer blocks, and one more
// version with other walls in which a short program still fits.
const narrow = (content: LevelContent, maxBlocks: number): LevelContent => ({
  ...content,
  maxBlocks,
});
const shorter = narrow(contentOf(testLevels.wallsAndTurns), 10);
const otherWalls = { ...narrow(shorter, 11), walls: [...shorter.walls, { x: 0, y: 4 }] };
const changedTree = (...later: readonly LevelContent[]): TreePlan => ({
  explorer: [
    {
      id: testLevels.wallsAndTurns.id,
      contents: [contentOf(testLevels.wallsAndTurns), ...later],
    },
    ...editorTree.explorer.slice(1),
  ],
  builder: [
    { id: builderFew.id, contents: [fewContent, narrow(fewContent, 11)] },
    ...editorTree.builder.slice(1),
  ],
});

for (const { pathway, blocks, most } of [
  { pathway: "explorer", blocks: 11, most: 10 },
  { pathway: "builder", blocks: 12, most: 11 },
] as const) {
  test(`editor: a kept program that no longer fits the ${pathway} level after an import is dropped, and that is said with a picture and words`, async ({
    page,
    server,
  }) => {
    await arriveAt(page, server, pathway, 1);
    await add(page, ...times(blocks, "move"));
    await back(page).click();
    await importLevels(server, changedTree(shorter));
    await openLevel(page, 1);
    const told = page.getByText(levelRefusals.levelChanged.id, { exact: true });
    await expect(announced(page, told)).toHaveCount(1);
    await expect(page.locator("main output img[src*='/level-changed-']")).toBeVisible();
    await expectProgram(page, "|", most);
    // It stays for the visit, and is not said again on the next one.
    await add(page, "move", "move");
    await expect(told).toBeVisible();
    await back(page).click();
    await openLevel(page, 1);
    await expectProgram(page, `${M} ${M} |`, most);
    await expect(told).toHaveCount(0);
  });
}

test("editor: an import after which the kept program still fits says nothing and keeps it", async ({
  page,
  server,
}) => {
  await arriveAt(page, server, "explorer", 1);
  await add(page, "move", "turn_left");
  await back(page).click();
  await importLevels(server, changedTree(shorter));
  await importLevels(server, changedTree(shorter, otherWalls));
  await openLevel(page, 1);
  await expectProgram(page, `${M} ${L} |`, 11);
  await expect(page.getByText(levelRefusals.levelChanged.id, { exact: true })).toHaveCount(0);
});

// The very style that the review command adds to the build for the check without reading, ready
// where the page looks for it. What it gives adds the style to the page that is open.
async function noWordsStyle(page: Page): Promise<() => Promise<unknown>> {
  const review = readFileSync(new URL("./support/review.ts", import.meta.url), "utf8");
  const noWords = /const noWords = `([^`]*)`;/.exec(review)?.[1] ?? "";
  expect(noWords).toContain("-webkit-text-fill-color: transparent");
  await page.route("**/assets/review.css", (route) =>
    route.fulfill({ contentType: "text/css", body: noWords }),
  );
  return () =>
    page.evaluate(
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
}

// Whether the letters of it are not painted.
const isHidden = (one: Locator) =>
  one.evaluate((element) => getComputedStyle(element).webkitTextFillColor === "rgba(0, 0, 0, 0)");

test("editor: with the words hidden as for the check without reading, the counter and the count stay visible and the words of the blocks do not", async ({
  page,
  server,
}) => {
  const hideWords = await noWordsStyle(page);
  await arriveAt(page, server, "builder", 9);
  await add(page, "repeat", "move");
  await hideWords();
  await expect.poll(() => isHidden(paletteBlock(page, "move").locator("span"))).toBe(true);
  expect(await isHidden(placed(page, 1).getByText(M, { exact: true }))).toBe(true);
  expect(await isHidden(placed(page, 0).getByText(blockNames.repeat.id, { exact: true }))).toBe(
    true,
  );
  expect(await isHidden(placed(page, 0).getByText("2", { exact: true }))).toBe(false);
  expect(await isHidden(counter(page))).toBe(false);
});

// A row of controls with words, as SignControl draws it, and the gap above it.
const rowBelow = 114;

// The row of the controls of a run stands in that room: below the board, in the window, and none
// of them over another.
async function expectRunControls(
  page: Page,
  field: { readonly y: number; readonly height: number },
  height: number,
  language: Language = "id",
): Promise<void> {
  const boxes = [];
  for (const name of ["run", "pause", "backToStart", "skip"] as const) {
    const box = await runControl(page, name, language).boundingBox();
    expect(box).not.toBeNull();
    boxes.push(box as NonNullable<typeof box>);
  }
  for (const [at, box] of boxes.entries()) {
    expect(box.y).toBeGreaterThanOrEqual(field.y + field.height);
    expect(box.y + box.height).toBeLessThanOrEqual(height);
    expect(box.y).toBe(boxes[0]?.y);
    expect(box.x).toBeGreaterThanOrEqual((boxes[at - 1]?.x ?? 0) + (boxes[at - 1]?.width ?? 0));
  }
}

test("editor: at the three sizes the board and the palette stay where they are while the program grows, and on the wide sizes the board stays in the window while the program scrolls", async ({
  page,
  server,
}) => {
  await arriveAt(page, server, "builder", 9);
  const sizes = [
    { width: 800, height: 1280 },
    { width: 1280, height: 800 },
    { width: 1366, height: 768 },
  ];
  const overflow = () =>
    page.evaluate(() => {
      const { scrollWidth, scrollHeight, clientWidth, clientHeight } = document.documentElement;
      return [scrollWidth - clientWidth, scrollHeight - clientHeight];
    });
  const boxOf = async (one: Locator) => {
    const box = await one.boundingBox();
    expect(box).not.toBeNull();
    return box as NonNullable<typeof box>;
  };
  const places = async () =>
    [await boxOf(board(page)), await boxOf(paletteBlock(page, "move"))] as const;
  // An empty program needs no scrolling.
  const empty: Awaited<ReturnType<typeof places>>[] = [];
  for (const size of sizes) {
    await page.setViewportSize(size);
    expect(await overflow()).toEqual([0, 0]);
    empty.push(await places());
  }
  // Twenty blocks, two repeats deep.
  await add(page, "repeat", "repeat", ...times(9, "move"));
  await editorControl(page, "placeOn").click();
  await add(page, ...times(9, "turn_left"));
  await expect(programBlocks(page)).toHaveCount(20);
  for (const [at, size] of sizes.entries()) {
    await page.setViewportSize(size);
    await page.evaluate(() => window.scrollTo(0, 0));
    const [sideways] = await overflow();
    expect(sideways).toBe(0);
    expect(await places()).toEqual(empty[at]);
    const [atTop, palette] = await places();
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const scrolled = await boxOf(board(page));
    const list = await boxOf(program(page));
    if (size.width > size.height) {
      // Beside the palette and the program, and in the window from the top of the page to its
      // end, with room below it for one row of controls.
      expect(atTop.x + atTop.width).toBeLessThan(palette.x);
      expect(size.height - atTop.y - atTop.height).toBeGreaterThanOrEqual(rowBelow);
      await page.evaluate(() => window.scrollTo(0, 0));
      await expectRunControls(page, atTop, size.height);
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      for (const one of [atTop, scrolled]) {
        expect(one.y).toBeGreaterThanOrEqual(0);
        expect(one.y + one.height).toBeLessThanOrEqual(size.height);
      }
      expect(scrolled.x + scrolled.width).toBeLessThan(list.x);
    } else {
      expect(atTop.y + atTop.height).toBeLessThan(palette.y);
    }
  }
});

// A repeat by its count, as it is named.
const repeats = (count: number) => `${blockNames.repeat.id} ${count}`;
const [thrice, fourTimes] = [repeats(3), repeats(4)];

interface Step {
  // What is tapped.
  readonly tap: (page: Page) => Locator;
  // The program after that tap, as it was meant: written here and worked out nowhere.
  readonly shows: string;
  // What has the focus then, where it is not what was tapped.
  readonly focus?: (page: Page) => Locator;
}

const toAdd = (block: BlockType) => (page: Page) => paletteBlock(page, block);
const toChoose = (at: number) => (page: Page) => placed(page, at);
const toUse = (name: ControlName) => (page: Page) => editorControl(page, name);

// One program on the level with nesting, built and then changed with every kind of tap.
const builtAndChanged: readonly Step[] = [
  { tap: toAdd("move"), shows: `${M} |` },
  { tap: toAdd("repeat"), shows: `${M} ${U}[|]` },
  { tap: toAdd("turn_left"), shows: `${M} ${U}[${L} |]` },
  { tap: toAdd("repeat"), shows: `${M} ${U}[${L} ${U}[|]]` },
  { tap: toAdd("move"), shows: `${M} ${U}[${L} ${U}[${M} |]]` },
  { tap: toUse("placeOn"), shows: `${M} ${U}[${L} ${U}[${M}] |]` },
  { tap: toUse("placeOn"), shows: `${M} ${U}[${L} ${U}[${M}]] |` },
  { tap: toAdd("turn_right"), shows: `${M} ${U}[${L} ${U}[${M}]] ${R} |` },
  // The last block goes up, into the outer repeat, into the inner one and out of both again.
  { tap: toChoose(5), shows: `${M} ${U}[${L} ${U}[${M}]] ${R}* |` },
  { tap: toUse("moveEarlier"), shows: `${M} ${R}* | ${U}[${L} ${U}[${M}]]` },
  { tap: toUse("moveIn"), shows: `${M} ${U}[${R}* | ${L} ${U}[${M}]]` },
  { tap: toUse("moveLater"), shows: `${M} ${U}[${L} ${R}* | ${U}[${M}]]` },
  { tap: toUse("moveIn"), shows: `${M} ${U}[${L} ${U}[${R}* | ${M}]]` },
  { tap: toUse("moveLater"), shows: `${M} ${U}[${L} ${U}[${M} ${R}* |]]` },
  { tap: toUse("moveOut"), shows: `${M} ${U}[${L} ${U}[${M}] ${R}* |]` },
  { tap: toUse("moveOut"), shows: `${M} ${U}[${L} ${U}[${M}]] ${R}* |` },
  // Into the repeat before it: to its end.
  { tap: toUse("moveIn"), shows: `${M} ${U}[${L} ${U}[${M}] ${R}* |]` },
  { tap: toUse("moveOut"), shows: `${M} ${U}[${L} ${U}[${M}]] ${R}* |` },
  // Both counts, and the inner repeat goes up with what it holds.
  { tap: toChoose(1), shows: `${M} ${U}*[${L} ${U}[${M}]] | ${R}` },
  { tap: toUse("more"), shows: `${M} ${thrice}*[${L} ${U}[${M}]] | ${R}` },
  { tap: toUse("more"), shows: `${M} ${fourTimes}*[${L} ${U}[${M}]] | ${R}` },
  { tap: toUse("fewer"), shows: `${M} ${thrice}*[${L} ${U}[${M}]] | ${R}` },
  { tap: toChoose(3), shows: `${M} ${thrice}[${L} ${U}*[${M}] |] ${R}` },
  { tap: toUse("more"), shows: `${M} ${thrice}[${L} ${thrice}*[${M}] |] ${R}` },
  { tap: toUse("moveEarlier"), shows: `${M} ${thrice}[${thrice}*[${M}] | ${L}] ${R}` },
  // The first block goes down, past the repeat.
  { tap: toChoose(0), shows: `${M}* | ${thrice}[${thrice}[${M}] ${L}] ${R}` },
  { tap: toUse("moveLater"), shows: `${thrice}[${thrice}[${M}] ${L}] ${M}* | ${R}` },
  // A block is taken away, and one is added at a place that was moved there.
  { tap: toChoose(3), shows: `${thrice}[${thrice}[${M}] ${L}* |] ${M} ${R}` },
  {
    tap: toUse("remove"),
    shows: `${thrice}[${thrice}[${M}] |] ${M} ${R}`,
    focus: toChoose(3),
  },
  { tap: toUse("placeBack"), shows: `${thrice}[${thrice}[${M} |]] ${M} ${R}` },
  { tap: toAdd("turn_left"), shows: `${thrice}[${thrice}[${M} ${L} |]] ${M} ${R}` },
  // With a repeat before it and one behind it, a block goes into the one before.
  { tap: toChoose(4), shows: `${thrice}[${thrice}[${M} ${L}]] ${M}* | ${R}` },
  { tap: toAdd("repeat"), shows: `${thrice}[${thrice}[${M} ${L}]] ${M} ${U}[|] ${R}` },
  { tap: toChoose(4), shows: `${thrice}[${thrice}[${M} ${L}]] ${M}* | ${U}[] ${R}` },
  { tap: toUse("moveIn"), shows: `${thrice}[${thrice}[${M} ${L}] ${M}* |] ${U}[] ${R}` },
];

type Way = "mouse" | "finger" | "keyboard";

// By Tab or Shift+Tab to the control, from the control that has the focus or else from the frame.
async function tabTo(page: Page, target: Locator): Promise<void> {
  await expect(target).toBeVisible();
  const steps = await target.evaluate((element) => {
    const buttons: Element[] = [...document.querySelectorAll("button")];
    const from = document.activeElement === null ? -1 : buttons.indexOf(document.activeElement);
    if (from < 0) {
      document.querySelector("main")?.focus({ preventScroll: true });
    }
    return buttons.indexOf(element) - from;
  });
  for (let taken = 0; taken < Math.abs(steps); taken += 1) {
    await page.keyboard.press(steps > 0 ? "Tab" : "Shift+Tab");
  }
  await expect(target, "Tab does not reach the control").toBeFocused();
}

async function tapBy(way: Way, page: Page, target: Locator, at: number): Promise<void> {
  if (way === "mouse") {
    await target.click();
  } else if (way === "finger") {
    await target.tap();
  } else {
    await tabTo(page, target);
    await page.keyboard.press(at % 2 === 0 ? "Enter" : "Space");
  }
}

for (const { way, how } of [
  { way: "mouse", how: "by mouse" },
  { way: "finger", how: "by a finger" },
  { way: "keyboard", how: "by the keyboard alone" },
] as const) {
  test.describe(() => {
    test.use({ hasTouch: way === "finger" });

    test(`editor: a nested program is built and then changed ${how}, and after each tap it is the program that was meant, with the focus on what was tapped`, async ({
      page,
      server,
      recorder,
    }) => {
      await arriveAt(page, server, "builder", 9);
      for (const [at, step] of builtAndChanged.entries()) {
        await tapBy(way, page, step.tap(page), at);
        await expectProgram(page, step.shows, 20);
        await expect((step.focus ?? step.tap)(page), `focus after tap ${at + 1}`).toBeFocused();
      }
      // What stands there at the end: the blocks, both counts, the place and the number.
      await expectProgram(page, `${thrice}[${thrice}[${M} ${L}] ${M}* |] ${U}[] ${R}`, 20);
      await expect(counter(page)).toHaveText("7/20");
      const counts = program(page).locator("button span[translate='no']");
      await expect(counts).toHaveText(["3", "3", "2"]);
      await expect(program(page).locator("button[aria-pressed='true']")).toHaveCount(1);
      expect(sentFor(recorder)).toEqual([`GET /api/v1/levels/${testLevels.builderNested.id}`]);
    });
  });
}

// The controls that a chosen block can have, with the file of the picture of each.
const blockControls = [
  ["moveEarlier", "move-earlier"],
  ["moveLater", "move-later"],
  ["moveIn", "move-in"],
  ["moveOut", "move-out"],
  ["fewer", "fewer"],
  ["more", "more"],
] as const;

// Whether a control rests, and that it is seen without colour: the dashed line and the pale picture.
async function expectResting(control: Locator, isResting: boolean): Promise<void> {
  await expect(control).toHaveAttribute("aria-disabled", String(isResting));
  const look = await control.evaluate((one) => [
    getComputedStyle(one).borderTopStyle,
    getComputedStyle(one.querySelector("img") as Element).opacity,
  ]);
  expect(look).toEqual(isResting ? ["dashed", "0.35"] : ["solid", "1"]);
}

// A click and a key on a control that rests. Playwright would wait for it to rest no more, so the
// click is forced.
async function tapResting(page: Page, control: Locator): Promise<void> {
  await control.click({ force: true });
  await control.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Space");
}

test("editor: a control with nothing to do is seen to rest and gives no answer to a tap, at the first and the last place and at a count of 2 and 9", async ({
  page,
  server,
}) => {
  await arriveAt(page, server, "explorer", 9);
  await add(page, "move", "repeat", "move");
  await editorControl(page, "placeOn").click();
  await add(page, "move");

  // The chosen block and which of its controls rest. A block that is no repeat has no count.
  const cases = [
    {
      chosen: 0,
      written: `${M}* | ${U}[${M}] ${M}`,
      resting: ["moveEarlier", "moveOut"],
    },
    {
      chosen: 2,
      written: `${M} ${U}[${M}* |] ${M}`,
      resting: ["moveEarlier", "moveLater", "moveIn"],
    },
    {
      chosen: 3,
      written: `${M} ${U}[${M}] ${M}* |`,
      resting: ["moveLater", "moveOut"],
    },
    {
      chosen: 1,
      written: `${M} ${U}*[${M}] | ${M}`,
      resting: ["moveIn", "moveOut", "fewer"],
    },
  ];
  for (const { chosen, written, resting } of cases) {
    await choose(page, chosen);
    await expectProgram(page, written, 12);
    const controls = blockControls.slice(0, chosen === 1 ? 6 : 4);
    await expect(editorControl(page, "fewer")).toHaveCount(chosen === 1 ? 1 : 0);
    await expect(editorControl(page, "more")).toHaveCount(chosen === 1 ? 1 : 0);
    for (const [name, file] of controls) {
      const control = editorControl(page, name);
      await expect(control.locator("img")).toHaveAttribute("src", new RegExp(`/${file}-`));
      const isResting = resting.includes(name);
      await expectResting(control, isResting);
      if (isResting) {
        await tapResting(page, control);
        await expectProgram(page, written, 12);
        await expectNoRefusal(page);
      }
    }
  }

  // At nine, more rests and fewer does not.
  for (let count = 2; count < 9; count += 1) {
    await editorControl(page, "more").click();
  }
  const nine = `${M} ${repeats(9)}*[${M}] | ${M}`;
  await expectProgram(page, nine, 12);
  await expectResting(editorControl(page, "more"), true);
  await expectResting(editorControl(page, "fewer"), false);
  await tapResting(page, editorControl(page, "more"));
  await expectProgram(page, nine, 12);
  await expectNoRefusal(page);

  // The first and the last place of the program.
  for (const { name, written, other } of [
    { name: "placeBack", written: `| ${M} ${repeats(9)}[${M}] ${M}`, other: "placeOn" },
    { name: "placeOn", written: `${M} ${repeats(9)}[${M}] ${M} |`, other: "placeBack" },
  ] as const) {
    const control = editorControl(page, name);
    while ((await control.getAttribute("aria-disabled")) === "false") {
      await control.click();
    }
    await expectProgram(page, written, 12);
    await expectResting(control, true);
    await expectResting(editorControl(page, other), false);
    await tapResting(page, control);
    await expectProgram(page, written, 12);
    await expectNoRefusal(page);
  }
});

test("editor: a control keeps the focus when it begins to rest with that tap, and also when the controls of the chosen block go, by mouse and by the keyboard", async ({
  page,
  server,
}) => {
  await arriveAt(page, server, "explorer", 9);
  await add(page, "move", "turn_left", "turn_right");
  const shows = (written: string) => expectProgram(page, written, 12);
  const [earlier, later, into, out, fewer, more] = blockControls.map(([name]) =>
    editorControl(page, name),
  ) as [Locator, Locator, Locator, Locator, Locator, Locator];
  // Still on the control, which has begun to rest.
  const restsWithFocus = async (control: Locator) => {
    await expectResting(control, true);
    await expect(control).toBeFocused();
  };

  await choose(page, 1);
  await earlier.click();
  await shows(`${L}* | ${M} ${R}`);
  await restsWithFocus(earlier);
  await later.click();
  await shows(`${M} ${L}* | ${R}`);
  await expect(later).toBeFocused();
  await later.click();
  await shows(`${M} ${R} ${L}* |`);
  await restsWithFocus(later);
  // The same by the keyboard, to the one before and on to the first.
  await tabTo(page, earlier);
  await page.keyboard.press("Enter");
  await shows(`${M} ${L}* | ${R}`);
  await page.keyboard.press("Space");
  await shows(`${L}* | ${M} ${R}`);
  await restsWithFocus(earlier);

  // Into a repeat and out of it.
  await choose(page, 2);
  await editorControl(page, "remove").click();
  await editorControl(page, "placeBack").click();
  await editorControl(page, "placeBack").click();
  await shows(`| ${L} ${M}`);
  await editorControl(page, "placeOn").click();
  await editorControl(page, "placeOn").click();
  await add(page, "repeat");
  await editorControl(page, "placeOn").click();
  await shows(`${L} ${M} ${U}[] |`);
  await choose(page, 1);
  await into.click();
  await shows(`${L} ${U}[${M}* |]`);
  await restsWithFocus(into);
  await tabTo(page, out);
  await page.keyboard.press("Enter");
  await shows(`${L} ${U}[] ${M}* |`);
  await restsWithFocus(out);

  // Both ends of a count.
  await choose(page, 1);
  await expectResting(fewer, true);
  await more.click();
  for (let count = 3; count < 9; count += 1) {
    await page.keyboard.press("Enter");
  }
  await shows(`${L} ${repeats(9)}*[] | ${M}`);
  await restsWithFocus(more);
  await tabTo(page, fewer);
  for (let count = 9; count > 2; count -= 1) {
    await page.keyboard.press("Space");
  }
  await shows(`${L} ${U}*[] | ${M}`);
  await restsWithFocus(fewer);

  // Moving the place lets the chosen block go, and with it its controls and those of its count.
  await editorControl(page, "placeBack").click();
  await shows(`${L} ${U}[|] ${M}`);
  await expect(earlier).toHaveCount(0);
  await expect(more).toHaveCount(0);
  await expect(editorControl(page, "placeBack")).toBeFocused();
  for (let step = 0; step < 2; step += 1) {
    await page.keyboard.press("Enter");
  }
  await shows(`| ${L} ${U}[] ${M}`);
  await restsWithFocus(editorControl(page, "placeBack"));
  await choose(page, 0);
  await tabTo(page, editorControl(page, "placeOn"));
  await page.keyboard.press("Enter");
  await shows(`${L} ${U}[|] ${M}`);
  await expect(later).toHaveCount(0);
  await expect(editorControl(page, "placeOn")).toBeFocused();
});

// The answer to a refused tap on a control is there again when it is tapped again, put in anew so
// that it is said again.
async function expectAnswerAnew(
  page: Page,
  pathway: Pathway,
  control: Locator,
  written: string,
): Promise<void> {
  await control.click();
  await expectRefusal(page, pathway, "noRepeatHere");
  await expectProgram(page, written, 20);
  const answer = announced(page, page.locator("img")).locator("img");
  await answer.evaluate((one) => Reflect.set(one, "isSeen", true));
  await control.click();
  await expectRefusal(page, pathway, "noRepeatHere");
  expect(await answer.evaluate((one) => Reflect.get(one, "isSeen") === true)).toBe(false);
  await expectProgram(page, written, 20);
  // The control does not rest, and keeps the focus.
  await expectResting(control, false);
  await expect(control).toBeFocused();
}

for (const { pathway, position, most } of [
  { pathway: "explorer", position: 9, most: 12 },
  { pathway: "builder", position: 4, most: 20 },
] as const) {
  test(`editor: a filled repeat is not moved into a repeat on a level without nesting for ${pathway}, and each tap is answered anew`, async ({
    page,
    server,
  }) => {
    await arriveAt(page, server, pathway, position);
    await add(page, "repeat", "move");
    await editorControl(page, "placeOn").click();
    await add(page, "repeat", "turn_left");
    const written = `${U}[${M}] ${U}[${L} |]`;
    await expectProgram(page, written, most);
    const into = editorControl(page, "moveIn");
    for (const { chosen, shows } of [
      // To the end of the repeat before it, and to the beginning of the one behind it.
      { chosen: 2, shows: `${U}[${M}] ${U}*[${L}] |` },
      { chosen: 0, shows: `${U}*[${M}] | ${U}[${L}]` },
    ]) {
      await choose(page, chosen);
      await expectNoRefusal(page);
      await expectProgram(page, shows, most);
      await into.click();
      await expectRefusal(page, pathway, "noRepeatHere");
      await expectProgram(page, shows, most);
      const answer = announced(page, page.locator("img")).locator("img");
      await answer.evaluate((one) => Reflect.set(one, "isSeen", true));
      await into.click();
      await expectRefusal(page, pathway, "noRepeatHere");
      expect(await answer.evaluate((one) => Reflect.get(one, "isSeen") === true)).toBe(false);
      await expectProgram(page, shows, most);
      await expectResting(into, false);
      await expect(into).toBeFocused();
      await expect(placed(page, chosen)).toHaveAttribute("aria-pressed", "true");
    }
    // A plain block still goes into a repeat. The place goes to the end of the program first.
    for (let step = 0; step < 3; step += 1) {
      await editorControl(page, "placeOn").click();
    }
    await add(page, "turn_right");
    await expectProgram(page, `${U}[${M}] ${U}[${L}] ${R} |`, most);
    await choose(page, 4);
    await into.click();
    await expectNoRefusal(page);
    await expectProgram(page, `${U}[${M}] ${U}[${L} ${R}* |]`, most);
  });
}

test("editor: on a level with nesting no move makes a third repeat in two, also of one that holds a repeat, and each tap is answered anew", async ({
  page,
  server,
}) => {
  await arriveAt(page, server, "builder", 9);
  const into = editorControl(page, "moveIn");
  // Two repeats in one. Neither goes into the other one.
  await add(page, "repeat", "repeat");
  await editorControl(page, "placeOn").click();
  await add(page, "repeat");
  await expectProgram(page, `${U}[${U}[] ${U}[|]]`, 20);
  await choose(page, 2);
  await expectAnswerAnew(page, "builder", into, `${U}[${U}[] ${U}*[] |]`);
  await choose(page, 1);
  await expectNoRefusal(page);
  await expectAnswerAnew(page, "builder", into, `${U}[${U}*[] | ${U}[]]`);
  // A repeat that holds a repeat goes into no repeat at all.
  await editorControl(page, "remove").click();
  await choose(page, 1);
  await editorControl(page, "remove").click();
  await editorControl(page, "placeOn").click();
  await add(page, "repeat", "repeat");
  await expectProgram(page, `${U}[] ${U}[${U}[|]]`, 20);
  await choose(page, 1);
  await expectAnswerAnew(page, "builder", into, `${U}[] ${U}*[${U}[]] |`);
});

test("editor: at the longest program blocks are still moved, counted and removed, and only adding is refused", async ({
  page,
  server,
}) => {
  await arriveAt(page, server, "explorer", 9);
  await add(page, ...times(10, "move"), "turn_left", "repeat");
  const moves = Array(10).fill(M).join(" ");
  const shows = async (written: string) => {
    await expectProgram(page, `${moves} ${written}`, 12);
    await expectNoRefusal(page);
  };
  await shows(`${L} ${U}[|]`);
  await expect(counter(page)).toHaveText("12/12");
  await choose(page, 10);
  for (const [name, written] of [
    ["moveIn", `${U}[${L}* |]`],
    ["moveOut", `${U}[] ${L}* |`],
    ["moveEarlier", `${L}* | ${U}[]`],
    ["moveLater", `${U}[] ${L}* |`],
    ["placeBack", `${U}[] | ${L}`],
  ] as const) {
    await editorControl(page, name).click();
    await shows(written);
  }
  await choose(page, 10);
  await editorControl(page, "more").click();
  await shows(`${thrice}*[] | ${L}`);
  await editorControl(page, "fewer").click();
  await shows(`${U}*[] | ${L}`);
  // Adding is refused, also while a block is chosen, and nothing else changes.
  await add(page, "move");
  await expectRefusal(page, "explorer", "programFull");
  await expectProgram(page, `${moves} ${U}*[] | ${L}`, 12);
  // Removing works, and then one more block fits.
  await editorControl(page, "remove").click();
  await shows(`| ${L}`);
  await expect(counter(page)).toHaveText("11/12");
  await add(page, "turn_right");
  await shows(`${R} | ${L}`);
  await add(page, "move");
  await expectRefusal(page, "explorer", "programFull");
  await expectProgram(page, `${moves} ${R} | ${L}`, 12);
});

// The middle of what is on the page, in the window.
async function middleOf(target: Locator): Promise<readonly [number, number]> {
  const box = await target.boundingBox();
  expect(box).not.toBeNull();
  const { x, y, width, height } = box as NonNullable<typeof box>;
  return [x + width / 2, y + height / 2];
}

// A level with a program that has a chosen block in a repeat, and drags that a child might try:
// each from one thing to another, so that no tap is meant.
async function beforeDragging(page: Page, server: StepwiseServer) {
  await page.setViewportSize({ width: 1366, height: 768 });
  await arriveAt(page, server, "builder", 9);
  await add(page, "move", "repeat", "turn_left");
  await editorControl(page, "placeOn").click();
  await add(page, "turn_right");
  const written = `${M} ${U}[${L}* |] ${R}`;
  // The corner of the frame of the repeat, where the list holds no block.
  const frame = program(page).locator("li:has(> ol)");
  const drags: readonly (readonly [Locator | "frame", Locator])[] = [
    // A block onto a block, a repeat above the first one and a block out to the palette.
    [placed(page, 3), placed(page, 0)],
    [placed(page, 1), placed(page, 0)],
    [placed(page, 0), paletteBlock(page, "move")],
    // A block of the palette into the program and onto the place.
    [paletteBlock(page, "turn_left"), placed(page, 0)],
    [paletteBlock(page, "repeat"), placeMark(page)],
    // The chosen block onto a control, and the list onto a block and onto the board.
    [placed(page, 2), editorControl(page, "remove")],
    ["frame", placed(page, 3)],
    ["frame", board(page)],
    // A long swipe to the right, which a browser can take for the way back.
    [board(page), placed(page, 3)],
  ];
  const pointOf = async (one: Locator | "frame"): Promise<readonly [number, number]> => {
    if (one !== "frame") {
      return middleOf(one);
    }
    const box = await frame.boundingBox();
    expect(box).not.toBeNull();
    const { x, y, height } = box as NonNullable<typeof box>;
    return [x + 6, y + height - 6];
  };
  // How often the page was pressed and touched, to see that each drag reached it, and how often a
  // button was clicked. A mouse that is let go elsewhere clicks what holds both places, which is
  // no button.
  const watch = () =>
    page.evaluate(() => {
      const seen: Record<string, number> = { mousedown: 0, touchstart: 0, touchmove: 0, click: 0 };
      Reflect.set(window, "seen", seen);
      for (const name of Object.keys(seen)) {
        document.addEventListener(
          name,
          ({ target }) => {
            if (name !== "click" || (target as Element).closest("button") !== null) {
              seen[name] = (seen[name] ?? 0) + 1;
            }
          },
          { capture: true, passive: true },
        );
      }
    });
  const seen = () => page.evaluate(() => Reflect.get(window, "seen") as Record<string, number>);
  const unchanged = async () => {
    await expectProgram(page, written, 20);
    await expect(placed(page, 2)).toHaveAttribute("aria-pressed", "true");
    await expect(editorControl(page, "remove")).toHaveCount(1);
    await expectNoRefusal(page);
  };
  return { written, drags, pointOf, watch, seen, unchanged };
}

test("editor: a drag with a mouse over blocks, palette and program changes nothing", async ({
  page,
  server,
}) => {
  const { drags, pointOf, watch, seen, unchanged } = await beforeDragging(page, server);
  await choose(page, 2);
  await unchanged();
  await watch();
  for (const [from, to] of drags) {
    const start = await pointOf(from);
    const end = await pointOf(to);
    await page.mouse.move(...start);
    await page.mouse.down();
    await page.mouse.move(...end, { steps: 10 });
    await page.mouse.up();
    await unchanged();
  }
  expect(await seen()).toEqual({
    mousedown: drags.length,
    touchstart: 0,
    touchmove: 0,
    click: 0,
  });
});

test.describe(() => {
  test.use({ hasTouch: true });

  test("editor: a drag with a finger over blocks, palette and program changes nothing", async ({
    context,
    page,
    server,
  }) => {
    const { drags, pointOf, watch, seen, unchanged } = await beforeDragging(page, server);
    // The raw events of a finger, as Chrome gets them from a screen.
    const session = await context.newCDPSession(page);
    const touch = (
      type: "touchStart" | "touchMove" | "touchEnd",
      ...points: (readonly [number, number])[]
    ) =>
      session.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: points.map(([x, y]) => ({ x, y })),
      });
    // Without moving they are a tap: the block is chosen by them.
    await touch("touchStart", await pointOf(placed(page, 2)));
    await touch("touchEnd");
    await unchanged();
    await watch();
    for (const [from, to] of drags) {
      // A drag can scroll the page, which it may.
      await page.evaluate(() => window.scrollTo(0, 0));
      const [x, y] = await pointOf(from);
      const [toX, toY] = await pointOf(to);
      await touch("touchStart", [x, y]);
      for (let step = 1; step <= 10; step += 1) {
        await touch("touchMove", [x + ((toX - x) * step) / 10, y + ((toY - y) * step) / 10]);
      }
      await touch("touchEnd");
      await unchanged();
    }
    const events = await seen();
    expect(events.touchstart).toBe(drags.length);
    expect(events.touchmove).toBeGreaterThanOrEqual(drags.length);
    expect(events.click).toBe(0);
  });
});

test("editor: at the three sizes choosing a block or a repeat and letting it go moves neither the board, the program nor the two controls of the place", async ({
  page,
  server,
}) => {
  await arriveAt(page, server, "explorer", 9);
  await add(page, "move", "repeat", "turn_left");
  await editorControl(page, "placeOn").click();
  // Where each of them stands now, on the page and not in the window.
  const stand = () =>
    Promise.all(
      [
        board(page),
        program(page),
        editorControl(page, "placeBack"),
        editorControl(page, "placeOn"),
      ].map((one) =>
        one.evaluate((part) => {
          const { x, y } = part.getBoundingClientRect();
          return [x, y + window.scrollY];
        }),
      ),
    );
  for (const size of [
    { width: 800, height: 1280 },
    { width: 1280, height: 800 },
    { width: 1366, height: 768 },
  ]) {
    await page.setViewportSize(size);
    // Nothing chosen, then a block, a repeat, and nothing again.
    await editorControl(page, "placeBack").click();
    await editorControl(page, "placeOn").click();
    await expect(editorControl(page, "remove")).toHaveCount(0);
    const before = await stand();
    await choose(page, 0);
    await expect(editorControl(page, "moveLater")).toBeVisible();
    expect(await stand()).toEqual(before);
    await choose(page, 1);
    await expect(editorControl(page, "more")).toBeVisible();
    expect(await stand()).toEqual(before);
    await editorControl(page, "placeBack").click();
    await editorControl(page, "placeOn").click();
    await expect(editorControl(page, "remove")).toHaveCount(0);
    expect(await stand()).toEqual(before);
  }
});

// The sizes of WR-A6, with the program of 20 blocks two repeats deep and the fullest column of
// tools: a chosen repeat with all its controls and the answer at the longest program.
for (const language of ["id", "en"] as const) {
  test(`editor: in ${language}, with 20 blocks two repeats deep and a chosen block with its refusal, nothing scrolls sideways, every target is 48 by 48, and at 1366 by 768 the tools stand in the window with room below the board`, async ({
    page,
    server,
  }) => {
    const sizes = [
      { width: 800, height: 1280 },
      { width: 1366, height: 768 },
    ];
    await arrive(page, server, "builder", 9, 1, language);
    await openMapOf(page, "builder", 0, language);
    await openLevel(page, 9, language);
    const tap = async (...blocks: readonly BlockType[]) => {
      for (const block of blocks) {
        await paletteBlock(page, block, language).click();
      }
    };
    const boxOf = async (one: Locator) => {
      const box = await one.boundingBox();
      expect(box).not.toBeNull();
      return box as NonNullable<typeof box>;
    };
    const stays = async () =>
      [
        await boxOf(board(page, language)),
        await boxOf(paletteBlock(page, "move", language)),
      ] as const;
    const empty: Awaited<ReturnType<typeof stays>>[] = [];
    for (const size of sizes) {
      await page.setViewportSize(size);
      empty.push(await stays());
    }

    await tap("repeat", "repeat", ...times(9, "move"));
    await editorControl(page, "placeOn", language).click();
    await tap(...times(9, "turn_left"));
    await expect(programBlocks(page)).toHaveCount(20);
    await choose(page, 1);
    await tap("move");
    const answer = page
      .locator("main output")
      .filter({ has: page.getByText(editorRefusals.programFull[language], { exact: true }) });
    await expect(answer).toHaveCount(1);
    // All that a chosen repeat has: the palette, two for the place, remove, four that move and
    // two that count.
    const tools = [
      ...(["move", "turn_left", "turn_right", "repeat"] as const).map((block) =>
        paletteBlock(page, block, language),
      ),
      ...(
        ["placeBack", "placeOn", "remove", "moveEarlier", "moveLater", "moveIn", "moveOut"] as const
      ).map((name) => editorControl(page, name, language)),
      editorControl(page, "fewer", language),
      editorControl(page, "more", language),
      counter(page),
      answer,
    ];

    for (const [at, size] of sizes.entries()) {
      await page.setViewportSize(size);
      await page.evaluate(() => window.scrollTo(0, 0));
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        ),
      ).toBe(0);
      const small = await page.getByRole("button").evaluateAll((all) =>
        all.flatMap((one) => {
          const { width, height } = one.getBoundingClientRect();
          return width < 48 || height < 48
            ? [`${one.getAttribute("aria-label")}: ${width} by ${height}`]
            : [];
        }),
      );
      expect(small).toEqual([]);
      const overlapping = await page.getByRole("button").evaluateAll((all) => {
        const boxes = all.map((one) => one.getBoundingClientRect());
        return boxes.flatMap((one, first) =>
          boxes
            .slice(first + 1)
            .filter(
              (other) =>
                one.left < other.right &&
                other.left < one.right &&
                one.top < other.bottom &&
                other.top < one.bottom,
            )
            .map(() => all[first]?.getAttribute("aria-label")),
        );
      });
      expect(overlapping).toEqual([]);
      expect(await stays()).toEqual(empty[at]);
      if (size.height !== 768) {
        continue;
      }
      // At the top of the page and at its end, where the tools stay while the program scrolls.
      for (const end of [false, true]) {
        await page.evaluate(
          (isEnd) => window.scrollTo(0, isEnd ? document.documentElement.scrollHeight : 0),
          end,
        );
        for (const tool of tools) {
          const { x, y, width, height } = await boxOf(tool);
          expect(x >= 0 && x + width <= size.width && y >= 0 && y + height <= size.height).toBe(
            true,
          );
        }
      }
      await page.evaluate(() => window.scrollTo(0, 0));
      const [atTop] = await stays();
      expect(size.height - atTop.y - atTop.height).toBeGreaterThanOrEqual(rowBelow);
      await expectRunControls(page, atTop, size.height, language);
    }
  });
}

// The code preview: the one element of the page that shows text as it is written.
const preview = (page: Page) => page.locator("main pre");
// The code as GR-V2 reads it, of every preview on the page: each run of white space is one space.
// Nothing is trimmed, so that white space before or behind the statements is seen.
const codeOnPage = async (page: Page) =>
  (await preview(page).allTextContents()).map((code) => code.replace(/\s+/g, " "));
// Waits until there is one preview and it reads so.
const expectCode = (page: Page, code: string) =>
  expect.poll(() => codeOnPage(page)).toEqual([code]);

test("editor: the code preview of builder is the exact text of the program, in its lines, and follows each block that is added, moved, counted and removed", async ({
  page,
  server,
}) => {
  await arriveAt(page, server, "builder", 9);
  await expectCode(page, "");
  await add(page, "move");
  await expectCode(page, "move()");
  await add(page, "repeat");
  await expectCode(page, "move() repeat 2 { }");
  await add(page, "turn_left");
  await expectCode(page, "move() repeat 2 { turn_left() }");
  await add(page, "repeat");
  await expectCode(page, "move() repeat 2 { turn_left() repeat 2 { } }");
  await add(page, "turn_right");
  const built = "move() repeat 2 { turn_left() repeat 2 { turn_right() } }";
  await expectCode(page, built);
  // Each statement has a line of its own and the body of a repeat stands further in, also as it
  // is shown.
  const lines = [
    "move()",
    "repeat 2 {",
    "  turn_left()",
    "  repeat 2 {",
    "    turn_right()",
    "  }",
    "}",
  ].join("\n");
  expect(await preview(page).textContent()).toBe(lines);
  expect(await preview(page).innerText()).toBe(lines);

  // The count of the inner repeat. Choosing and moving the place leave the code as it is.
  await choose(page, 3);
  await expectCode(page, built);
  await editorControl(page, "more").click();
  await expectCode(page, "move() repeat 2 { turn_left() repeat 3 { turn_right() } }");
  await editorControl(page, "fewer").click();
  await expectCode(page, built);
  await editorControl(page, "placeBack").click();
  await expectCode(page, built);

  // The right turn goes out of the inner repeat, up twice, down once and into the repeat behind
  // it.
  await choose(page, 4);
  for (const [name, code] of [
    ["moveOut", "move() repeat 2 { turn_left() repeat 2 { } turn_right() }"],
    ["moveEarlier", "move() repeat 2 { turn_left() turn_right() repeat 2 { } }"],
    ["moveEarlier", "move() repeat 2 { turn_right() turn_left() repeat 2 { } }"],
    ["moveLater", "move() repeat 2 { turn_left() turn_right() repeat 2 { } }"],
    ["moveIn", built],
  ] as const) {
    await editorControl(page, name).click();
    await expectCode(page, code);
  }

  // Removing: a repeat leaves its content, down to the empty program.
  for (const [at, code] of [
    [1, "move() turn_left() repeat 2 { turn_right() }"],
    [0, "turn_left() repeat 2 { turn_right() }"],
    [1, "turn_left() turn_right()"],
    [1, "turn_left()"],
    [0, ""],
  ] as const) {
    await remove(page, at);
    await expectCode(page, code);
  }
});

test("editor: the code preview is the same text after a change of language, and for a player with the other language", async ({
  page,
  server,
}) => {
  const made = await makeProfiles(server, "id", "en");
  for (const profile of made) {
    await solveBefore(server, profile.id(), editorTree, "builder", 9);
  }
  await openWithList(page, listOf(made.map((profile) => ({ profile }))));
  const code = ["repeat 2 {", "  move()", "  turn_left()", "  turn_right()", "}"].join("\n");
  for (const [at, language] of (["id", "en"] as const).entries()) {
    await openMapOf(page, "builder", at, language);
    await openLevel(page, 9, language);
    for (const block of ["repeat", "move", "turn_left", "turn_right"] as const) {
      await paletteBlock(page, block, language).click();
    }
    await expectCode(page, "repeat 2 { move() turn_left() turn_right() }");
    expect(await preview(page).textContent()).toBe(code);
    // The same player changes the language and opens the level again, with the kept program.
    const other = language === "id" ? "en" : "id";
    await control(page, "back", language).click();
    await control(page, "settings", language).click();
    const toOther = { name: translations.languages[other][language], exact: true };
    await page.getByRole("button", toOther).click();
    await control(page, "back", other).click();
    await openLevel(page, 9, other);
    await expect(paletteBlock(page, "move", other)).toBeVisible();
    expect(await preview(page).textContent()).toBe(code);
    await control(page, "back", other).click();
    await control(page, "home", other).click();
  }
});

test("editor: an explorer level has no code preview, also with a program that has a repeat", async ({
  page,
  server,
}) => {
  await arriveAt(page, server, "explorer", 9);
  await expect(preview(page)).toHaveCount(0);
  await add(page, "repeat", "move");
  await expectProgram(page, `${U}[${M} |]`, 12);
  await expect(preview(page)).toHaveCount(0);
  await expect(page.getByText("move()")).toHaveCount(0);
  await choose(page, 0);
  await expect(preview(page)).toHaveCount(0);
});

test("editor: the code preview is no field: it takes no focus, no text is chosen in it, and no tap or key changes it", async ({
  page,
  server,
}) => {
  await arriveAt(page, server, "builder", 9);
  await add(page, "repeat", "move");
  await expectCode(page, "repeat 2 { move() }");
  await expect(
    page.locator("main input, main textarea, main select, main [contenteditable]"),
  ).toHaveCount(0);
  expect(
    await preview(page).evaluate((one) => [
      (one as HTMLElement).isContentEditable,
      (one as HTMLElement).tabIndex,
      one.childElementCount,
      document.designMode,
    ]),
  ).toEqual([false, -1, 0, "off"]);
  await preview(page).dblclick();
  await expect(preview(page)).not.toBeFocused();
  await expect(paletteBlock(page, "move")).not.toBeFocused();
  expect(await page.evaluate(() => String(window.getSelection()).trim())).toBe("");
  await page.keyboard.type("abc");
  for (const key of ["Backspace", "Delete", "Enter", "Space"]) {
    await page.keyboard.press(key);
  }
  await expectCode(page, "repeat 2 { move() }");
  await expectProgram(page, `${U}[${M} |]`, 20);
});

test("editor: at the three sizes the code preview of 20 blocks two repeats deep keeps its lines in its box, nothing scrolls sideways, it stands below the program on the wide sizes and beside it on the upright tablet, and choosing a block moves neither it nor the board, the palette or the program", async ({
  page,
  server,
}) => {
  await arriveAt(page, server, "builder", 9);
  // Where it stands on the upright tablet while the program is still empty.
  await page.setViewportSize({ width: 800, height: 1280 });
  const atStart = await preview(page).boundingBox();
  // The longest lines there can be, in the inner repeat.
  await add(page, "repeat", "repeat", ...times(9, "turn_right"));
  await editorControl(page, "placeOn").click();
  await add(page, ...times(9, "turn_left"));
  await expect(programBlocks(page)).toHaveCount(20);
  // Two repeats and their two closing brackets around 18 statements.
  const lines = 22;
  expect((await preview(page).textContent())?.split("\n")).toHaveLength(lines);

  const boxOf = async (one: Locator) => {
    const box = await one.boundingBox();
    expect(box).not.toBeNull();
    return box as NonNullable<typeof box>;
  };
  // Where each of them stands now, on the page and not in the window.
  const stand = () =>
    Promise.all(
      [
        board(page),
        paletteBlock(page, "move"),
        program(page),
        editorControl(page, "placeBack"),
        editorControl(page, "placeOn"),
        preview(page),
      ].map((one) =>
        one.evaluate((part) => {
          const { x, y } = part.getBoundingClientRect();
          return [x, y + window.scrollY];
        }),
      ),
    );
  for (const size of [
    { width: 800, height: 1280 },
    { width: 1280, height: 800 },
    { width: 1366, height: 768 },
  ]) {
    await page.setViewportSize(size);
    await page.evaluate(() => window.scrollTo(0, 0));
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      ),
    ).toBe(0);
    const [code, list, place, field] = [
      await boxOf(preview(page)),
      await boxOf(program(page)),
      await boxOf(editorControl(page, "placeBack")),
      await boxOf(board(page)),
    ];
    expect(code.x).toBeGreaterThanOrEqual(0);
    expect(code.x + code.width).toBeLessThanOrEqual(size.width);
    // As many rows as lines: none has gone on in a second one, and none would have run out.
    const shown = await preview(page).evaluate((one) => {
      const style = getComputedStyle(one);
      const around = [style.paddingTop, style.paddingBottom, style.borderTopWidth];
      around.push(style.borderBottomWidth);
      const inside = around.reduce(
        (height, part) => height - Number.parseFloat(part),
        one.getBoundingClientRect().height,
      );
      return {
        rows: Math.round(inside / Number.parseFloat(style.lineHeight)),
        wraps: style.whiteSpace,
        runsOut: one.scrollWidth > one.clientWidth,
      };
    });
    expect(shown).toEqual({ rows: lines, wraps: "pre-wrap", runsOut: false });
    if (size.width > size.height) {
      // Below the program, in its column, with the room below the board as before.
      expect(code.y).toBeGreaterThanOrEqual(list.y + list.height);
      expect(Math.abs(code.x - list.x)).toBeLessThanOrEqual(1);
      expect(size.height - field.y - field.height).toBeGreaterThanOrEqual(rowBelow);
      await expectRunControls(page, field, size.height);
    } else {
      // To the right of the program, from its top, and below the tools.
      expect(code.x).toBeGreaterThanOrEqual(list.x + list.width);
      expect(Math.abs(code.y - list.y)).toBeLessThanOrEqual(1);
      expect(code.y).toBeGreaterThanOrEqual(place.y + place.height);
      // It has not moved while the program grew.
      expect([code.x, code.y]).toEqual([atStart?.x, atStart?.y]);
    }

    const before = await stand();
    // A plain block, then a repeat, then nothing again.
    await choose(page, 2);
    expect(await stand()).toEqual(before);
    await choose(page, 1);
    await expect(editorControl(page, "more")).toBeVisible();
    expect(await stand()).toEqual(before);
    await editorControl(page, "placeBack").click();
    await editorControl(page, "placeOn").click();
    await expect(editorControl(page, "remove")).toHaveCount(0);
    expect(await stand()).toEqual(before);
  }
});

test("editor: with the words hidden as for the check without reading, the code preview is hidden too, while the number of the level, the counter, the count of a repeat and the numbers of the map are seen", async ({
  page,
  server,
}) => {
  const hideWords = await noWordsStyle(page);
  await arriveAt(page, server, "builder", 9);
  await add(page, "repeat", "move");
  await expectCode(page, "repeat 2 { move() }");
  await hideWords();
  await expect.poll(() => isHidden(preview(page))).toBe(true);
  // Only the paint of the letters goes. The box stays where it was.
  await expect(preview(page)).toBeVisible();
  await expect(page.locator("main p")).toHaveText("9");
  for (const numeral of [
    page.locator("main p"),
    counter(page),
    placed(page, 0).getByText("2", { exact: true }),
  ]) {
    expect(await isHidden(numeral)).toBe(false);
  }
  await back(page).click();
  expect(await isHidden(levels(page).first().locator("span > img + span"))).toBe(false);
});
