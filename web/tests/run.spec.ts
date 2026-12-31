// Run on the built app with a real Stepwise server: one tap sends one run, the character walks the
// trace of the answer, and the success or the hint follows; what goes wrong is said and the program
// stays. No test waits for a long playback in real time: it skips, or it moves the clock of the page.
// Answers that a test makes itself are named as replaced.

import type { Locator, Page } from "@playwright/test";
import type { Language, Pathway } from "../src/keys.ts";
import type { BlockType } from "../src/play/program.ts";
import { translations } from "../src/translations.ts";
import { holdAnswers } from "./support/held.ts";
import {
  importLevels,
  type LevelContent,
  numberedLevels,
  solveBefore,
  type TreeLevel,
  type TreePlan,
  testLevels,
  testTree,
  writeTree,
} from "./support/levels.ts";
import { listOf, makeProfiles, openWithList } from "./support/profiles.ts";
import { test as base, expect, type StepwiseServer, startServer } from "./support/server.ts";
import type { Recorder } from "./support/test.ts";
import {
  board,
  card,
  choice,
  control,
  counter,
  paletteBlock,
  programBlocks,
  programOnPage,
  resultArea,
  runControl,
} from "./support/visit-screens.ts";

const {
  blockNames,
  editorPictures,
  errors,
  hintPictures,
  hintTexts,
  levelRefusals,
  resultPictures,
  successTexts,
} = translations;

const runPath = "/api/v1/runs";

const test = base.extend<{ plan: TreePlan }>({
  plan: [testTree, { option: true }],
  server: async ({ place, plan }, use) => {
    const server = await startServer(place, { levels: writeTree(plan) });
    await use(server);
    await server.stop();
  },
});

// Pages whose clock stands.
const stopped = new WeakSet<Page>();

test.afterEach(async ({ context, recorder }) => {
  // The recorder asks each page for a task of it, which needs its time to pass.
  for (const page of context.pages()) {
    if (stopped.has(page)) {
      await page.clock.resume();
    }
  }
  // What the pages have to report comes first.
  await recorder.findings();
  await Promise.all(context.pages().map((page) => page.goto("about:blank")));
});

const levels = (page: Page) => page.locator("ol").getByRole("button");
const message = (page: Page) => page.getByRole("status").nth(1);

async function openLevel(page: Page, position: number, language: Language = "id"): Promise<void> {
  await levels(page)
    .nth(position - 1)
    .click();
  await expect(board(page, language)).toBeVisible();
}

// A new player who has solved every level before this one, on the screen of this one.
async function arriveAt(
  page: Page,
  server: StepwiseServer,
  pathway: Pathway,
  position = 1,
  language: Language = "id",
): Promise<void> {
  const [profile] = await makeProfiles(server, language);
  if (profile === undefined) {
    throw new Error("No player was made.");
  }
  if (position > 1) {
    await solveBefore(server, profile.id(), testTree, pathway, position);
  }
  await openWithList(page, listOf([{ profile }]));
  await card(page, 0).click();
  await choice(page, language, pathway).click();
  await openLevel(page, position, language);
}

// A tap on a block of the palette, or on a control of the editor.
type Tap = BlockType | "placeOn" | "more";

async function build(page: Page, taps: readonly Tap[], language: Language = "id"): Promise<void> {
  for (const tap of taps) {
    const target =
      tap === "placeOn" || tap === "more"
        ? page.getByRole("button", { name: editorPictures[tap][language], exact: true })
        : paletteBlock(page, tap, language);
    await target.click();
  }
}

async function empty(page: Page): Promise<void> {
  const remove = page.getByRole("button", { name: editorPictures.remove.id, exact: true });
  while ((await programBlocks(page).count()) > 0) {
    await programBlocks(page).first().click();
    await remove.click();
  }
}

const runsSent = (recorder: Recorder) => recorder.sent("POST", runPath);
const times = <T>(count: number, one: T): T[] => Array<T>(count).fill(one);

// From now on the time of the page passes only when the test says so. The clock has to be installed
// before the page is opened.
async function stopClock(page: Page): Promise<void> {
  await page.clock.pauseAt(Date.now() + 60_000);
  stopped.add(page);
}

const rests = (target: Locator, isResting = true) =>
  expect(target).toHaveAttribute("aria-disabled", String(isResting));

// A tap on a control that says that it does nothing.
const tapResting = (target: Locator) => target.click({ force: true });

// The result of the run is on the page, as its pathway shows it. For a success the star is demanded
// by name; a failure has none.
async function expectResult(
  page: Page,
  pathway: Pathway,
  outcome: keyof typeof hintTexts | "reached_goal",
  language: Language = "id",
  star?: "earned",
): Promise<void> {
  if ((outcome === "reached_goal") !== (star !== undefined)) {
    throw new Error(`The star of ${outcome} is ${star}: name it for a success, and only there.`);
  }
  const area = resultArea(page);
  const pictures = area.locator("img");
  await expect(pictures).toHaveCount(star === undefined ? 1 : 2);
  const picture = pictures.first();
  if (star !== undefined) {
    await expect(pictures.last()).toHaveAttribute("src", /\/star-/);
    await expect(pictures.last()).toHaveAttribute("alt", translations.pictures.star[language]);
  }
  const [file, name, words] =
    outcome === "reached_goal"
      ? ["success", resultPictures.success, successTexts.reachedGoal]
      : [
          `${pathway}-${outcome.replaceAll("_", "-")}`,
          hintPictures[`${pathway}_${outcome}`],
          hintTexts[outcome],
        ];
  await expect(picture).toHaveAttribute("src", new RegExp(`/${file}-`));
  await expect(picture).toHaveAttribute("alt", pathway === "builder" ? "" : name[language]);
  await expect(area).toHaveText(pathway === "builder" ? words[language] : "");
}

// The names and the drawings of every success and hint, of the stars and of the ways on, none of
// which may be in the document before a result is shown, also not where nothing is seen (GR-R3).
// The name of the earned star is a part of other words, so it is looked for as a whole name.
const resultWords = [
  ...Object.values(hintPictures),
  ...Object.values(hintTexts),
  ...Object.values(resultPictures),
  successTexts.reachedGoal,
  {
    id: `alt="${translations.pictures.star.id}"`,
    en: `alt="${translations.pictures.star.en}"`,
  },
].flatMap(({ id, en }) => [id, en]);
const resultDrawings =
  /\/(success|star|empty-star|next-level|play-again|(explorer|builder)-(hit-wall|left-grid|ended-short|step-limit))-[^"]*\.svg/;

async function expectNoResult(page: Page): Promise<void> {
  await expect(resultArea(page)).toBeEmpty();
  const all = await page.evaluate(() => document.documentElement.outerHTML);
  expect(resultWords.filter((words) => all.includes(words))).toEqual([]);
  expect(all).not.toMatch(resultDrawings);
}

// Where the character is drawn: the column and the row of the cell that its drawing covers, and the
// way it looks.
const characterAt = (page: Page, language: Language = "id"): Promise<string> =>
  board(page, language).evaluate((element) => {
    const all = [...element.querySelectorAll("img")];
    const character = all.filter((one) => one.src.includes("/character-"));
    const cells = all.filter((one) => !character.includes(one)).map((one) => one.parentElement);
    const boxes = cells.map((one) => (one as Element).getBoundingClientRect());
    const box = (character[0] as HTMLImageElement).getBoundingClientRect();
    const left = Math.min(...boxes.map((one) => one.left));
    const top = Math.min(...boxes.map((one) => one.top));
    const side = boxes[0]?.width ?? 1;
    const column = (box.left - left) / side;
    const row = (box.top - top) / side;
    const off = Math.abs(column - Math.round(column)) + Math.abs(row - Math.round(row));
    const looks = /character-(north|east|south|west)-/.exec((character[0] as HTMLImageElement).src);
    return off < 0.05 && character.length === 1
      ? `${Math.round(column)},${Math.round(row)} ${looks?.[1]}`
      : `between cells: ${column},${row}`;
  });

// Run, and then to the end of the playback by a tap.
async function runAndSkip(page: Page, language: Language = "id"): Promise<void> {
  await runControl(page, "run", language).click();
  await rests(runControl(page, "skip", language), false);
  await runControl(page, "skip", language).click();
}

// On the first level of each pathway: a program for each way in which a run can end there, and where
// the server's trace leaves the character. The step limit needs a level with nesting and has a test
// of its own.
const endings = {
  explorer: [
    [
      "reached_goal",
      ["move", "move", "turn_right", "move", "move", "turn_left", "move", "move"],
      "4,2 east",
    ],
    ["hit_wall", ["move", "move", "move"], "2,0 east"],
    ["left_grid", ["turn_left", "move"], "0,0 north"],
    ["ended_short", ["move", "move"], "2,0 east"],
  ],
  builder: [
    ["reached_goal", times(5, "move" as const), "5,0 east"],
    ["hit_wall", ["move", "move", "turn_right", "move"], "2,0 south"],
    ["left_grid", ["turn_left", "move"], "0,0 north"],
    ["ended_short", ["move", "turn_left"], "1,0 north"],
  ],
} as const;

for (const [pathway, language] of [
  ["explorer", "id"],
  ["builder", "en"],
] as const) {
  test(`run: on the first level of the ${pathway} pathway each way a run can end is played and then shown, the character ends where the server says, and the program stays`, async ({
    page,
    server,
    recorder,
  }) => {
    await arriveAt(page, server, pathway, 1, language);
    for (const [at, [outcome, blocks, ending]] of endings[pathway].entries()) {
      // The program of the run before is taken away block by block, which the free editor allows.
      if (at > 0) {
        const remove = page.getByRole("button", {
          name: editorPictures.remove[language],
          exact: true,
        });
        while ((await programBlocks(page).count()) > 0) {
          await programBlocks(page).first().click();
          await remove.click();
        }
      }
      await build(page, blocks, language);
      const built = await programOnPage(page);
      const answered = page.waitForResponse((one) => new URL(one.url()).pathname === runPath);
      await runAndSkip(page, language);
      expect((await (await answered).json()).outcome).toBe(outcome);
      const star = outcome === "reached_goal" ? ("earned" as const) : undefined;
      await expectResult(page, pathway, outcome, language, star);
      await expect.poll(() => characterAt(page, language), outcome).toBe(ending);
      expect(await programOnPage(page)).toBe(built);
      await expect(message(page)).toBeEmpty();
    }
    // Every run of this test was one tap.
    expect(runsSent(recorder)).toHaveLength(endings[pathway].length);
  });
}

test("run: a program that does not end is stopped by the server after 200 steps, and skipping gets to the hint of the step limit", async ({
  page,
  server,
}) => {
  await arriveAt(page, server, "builder", 9);
  await build(page, ["repeat", "repeat", "turn_left", "turn_left", "turn_left"]);
  // Both repeats from twice to nine times.
  for (const at of [0, 1]) {
    await programBlocks(page).nth(at).click();
    await build(page, times(7, "more" as const));
  }
  const answered = page.waitForResponse((one) => new URL(one.url()).pathname === runPath);
  await runAndSkip(page);
  const { outcome, steps } = await (await answered).json();
  expect([outcome, steps.length]).toEqual(["step_limit", 200]);
  await expectResult(page, "builder", "step_limit");
  await expect.poll(() => characterAt(page)).toBe("0,0 east");
});

test("run: the result is not in the document while the playback runs or is held, also not hidden, and comes only after the last step was shown", async ({
  page,
  server,
}) => {
  await page.clock.install();
  await arriveAt(page, server, "explorer");
  await build(page, ["move", "move", "move"]);
  await expectNoResult(page);
  await stopClock(page);
  const answered = page.waitForResponse((one) => new URL(one.url()).pathname === runPath);
  await runControl(page, "run").click();
  await answered;
  await rests(runControl(page, "pause"), false);
  // The steps of the clock of the page: the start, and after each of them one step more.
  await expectNoResult(page);
  await expect.poll(() => characterAt(page)).toBe("0,0 east");
  for (const [cell, marked] of [
    ["1,0 east", 0],
    ["2,0 east", 1],
    // The third move meets the wall: the character stays.
    ["2,0 east", 2],
  ] as const) {
    await page.clock.runFor(400);
    await expect.poll(() => characterAt(page)).toBe(cell);
    await expect(page.locator("li[aria-current='step']")).toHaveCount(1);
    await expect(programBlocks(page).nth(marked).locator("xpath=..")).toHaveAttribute(
      "aria-current",
      "step",
    );
    await expectNoResult(page);
    // No part of the page has a style of its own, which the content policy would refuse.
    await expect(page.locator("#root [style]")).toHaveCount(0);
  }
  await page.clock.runFor(400);
  await expectResult(page, "explorer", "hit_wall");
  await expect(page.locator("li[aria-current='step']")).toHaveCount(0);
});

for (const motion of ["no-preference", "reduce"] as const) {
  test(`run: with motion "${motion}" the character moves to its cell ${motion === "reduce" ? "at once, and an attempt at a wall is still seen" : "by a transition, and an attempt at a wall by a keyframe"}`, async ({
    page,
    server,
  }) => {
    await page.emulateMedia({ reducedMotion: motion });
    await page.clock.install();
    await arriveAt(page, server, "explorer");
    await build(page, ["move", "move", "move"]);
    await stopClock(page);
    const answered = page.waitForResponse((one) => new URL(one.url()).pathname === runPath);
    await runControl(page, "run").click();
    await answered;
    await rests(runControl(page, "pause"), false);
    const drawing = board(page).locator("img[src*='/character-']");
    const moves = () =>
      drawing.evaluate((element) => {
        const holder = element.parentElement as HTMLElement;
        const bar = getComputedStyle(holder, "::after");
        return {
          transition: getComputedStyle(holder).transitionDuration,
          animation: getComputedStyle(element).animationName !== "none",
          bar: bar.content !== "none" && Number.parseFloat(bar.width) > 0,
        };
      });
    const isReduced = motion === "reduce";
    await page.clock.runFor(400);
    expect(await moves()).toEqual({
      transition: isReduced ? "0s" : "0.3s",
      animation: false,
      bar: false,
    });
    await page.clock.runFor(800);
    expect(await moves()).toEqual({
      transition: isReduced ? "0s" : "0.3s",
      animation: !isReduced,
      bar: true,
    });
    // The result keeps what the last step showed.
    await page.clock.runFor(400);
    await expectResult(page, "explorer", "hit_wall");
    expect((await moves()).bar).toBe(true);
  });
}

test("run: five quick taps send one run, and taps during the playback send none", async ({
  page,
  server,
  recorder,
}) => {
  await arriveAt(page, server, "explorer");
  await build(page, times(3, "turn_left" as const));
  const held = await holdAnswers(page, runPath, "POST");
  const run = runControl(page, "run");
  for (let tap = 0; tap < 5; tap += 1) {
    await tapResting(run);
  }
  await expect.poll(held.count).toBe(1);
  await expect(run).toBeFocused();
  await rests(run);
  await expect(run.locator("img[src*='/waiting-']")).toBeVisible();
  await held.release();
  await rests(runControl(page, "pause"), false);
  await tapResting(run);
  await runControl(page, "skip").click();
  await expectResult(page, "explorer", "ended_short");
  await rests(run, false);
  expect(runsSent(recorder)).toHaveLength(1);
});

test("run: an empty program and one with an empty repeat are sent as they are and get the hint of a run that ended short, at once and with the character on the start", async ({
  page,
  server,
  recorder,
}) => {
  await page.clock.install();
  await arriveAt(page, server, "explorer", 9);
  await rests(runControl(page, "run"), false);
  // No time of the page passes from here on, so a result without steps does not wait for any.
  await stopClock(page);
  await runControl(page, "run").click();
  await expectResult(page, "explorer", "ended_short");
  await expect.poll(() => characterAt(page)).toBe("0,0 east");
  await expect(counter(page)).toHaveText("0/12");
  await build(page, ["repeat"]);
  await runControl(page, "run").click();
  await expectResult(page, "explorer", "ended_short");
  await expect(counter(page)).toHaveText("1/12");
  expect(runsSent(recorder).map((body) => JSON.parse(body).program)).toEqual([
    { blocks: [] },
    { blocks: [{ type: "repeat", count: 2, body: [] }] },
  ]);
});

for (const [pathway, programs] of [
  [
    "explorer",
    [
      ["flat", ["move", "move", "turn_left"]],
      ["with a repeat", ["repeat", "move", "turn_left"]],
      ["empty", []],
    ],
  ],
  [
    "builder",
    [
      ["flat", ["move", "move", "turn_left"]],
      ["with a repeat", ["repeat", "move", "turn_left"]],
      ["nested", ["repeat", "move", "repeat", "turn_left", "move"]],
      ["empty", []],
    ],
  ],
] as const) {
  test(`run: in the ${pathway} pathway the number beside the program is the block_count that the server counted, for every shape of program that the pathway allows`, async ({
    page,
    server,
  }) => {
    await arriveAt(page, server, pathway, 9);
    const most = pathway === "builder" ? 20 : 12;
    for (const [shape, taps] of programs) {
      await empty(page);
      await build(page, taps);
      const answered = page.waitForResponse((one) => new URL(one.url()).pathname === runPath);
      await runControl(page, "run").click();
      const { block_count } = await (await answered).json();
      expect(block_count, shape).toBe(taps.length);
      await expect(counter(page), shape).toHaveText(`${block_count}/${most}`);
      // The free editor again, after the playback or at once.
      if (taps.length > 0) {
        await runControl(page, "skip").click();
      }
      await rests(runControl(page, "run"), false);
    }
  });
}

test("run: the body of the request is the level as it was read and the program as it was built, member by member", async ({
  page,
  server,
  recorder,
}) => {
  await arriveAt(page, server, "builder", 9);
  // A repeat of three around a move and a repeat of two, and a turn after it.
  await build(page, ["repeat", "move", "repeat", "turn_left", "placeOn", "placeOn", "turn_right"]);
  await programBlocks(page).first().click();
  await build(page, ["more"]);
  await expect
    .poll(() => programOnPage(page))
    .toBe(
      `${blockNames.repeat.id} 3*[${blockNames.move.id} ${blockNames.repeat.id} 2[${blockNames.turn_left.id}]] | ${blockNames.turn_right.id}`,
    );
  await runControl(page, "run").click();
  await expect.poll(() => runsSent(recorder).length).toBe(1);
  expect(JSON.parse(runsSent(recorder)[0] as string)).toStrictEqual({
    level_id: "builder-nested",
    level_version: 1,
    program: {
      blocks: [
        {
          type: "repeat",
          count: 3,
          body: [{ type: "move" }, { type: "repeat", count: 2, body: [{ type: "turn_left" }] }],
        },
        { type: "turn_right" },
      ],
    },
  });
});

const wallsAndTurns = testLevels.wallsAndTurns.contents[0];
// The test levels with other levels on the youngest pathway.
const withExplorer = (
  explorer: readonly TreeLevel[],
  retired: readonly TreeLevel[] = [],
): TreePlan => ({
  ...testTree,
  explorer,
  ...(retired.length === 0 ? {} : { retired: { explorer: retired } }),
});
// A later version of the first level, which takes one block less.
const newVersion = (content: LevelContent) =>
  withExplorer([
    { id: testLevels.wallsAndTurns.id, contents: [content, { ...content, maxBlocks: 11 }] },
    ...testTree.explorer.slice(1),
  ]);

test("run: the version in the body is that of the level as it was read, also after an import between the map and the opening", async ({
  page,
  server,
  recorder,
}) => {
  const [profile] = await makeProfiles(server, "id");
  await openWithList(page, listOf([{ profile: profile as NonNullable<typeof profile> }]));
  await card(page, 0).click();
  await choice(page, "id", "explorer").click();
  await expect(levels(page).first()).toBeVisible();
  await importLevels(server, newVersion(wallsAndTurns));
  await openLevel(page, 1);
  await build(page, ["move"]);
  await runControl(page, "run").click();
  await expectResult(page, "explorer", "ended_short");
  await expect(message(page)).toBeEmpty();
  expect(runsSent(recorder).map((body) => JSON.parse(body).level_version)).toEqual([2]);
});

test("run: opening a level, changing its program, leaving it, coming back and time that passes send no run, and after a run nothing sends a second one", async ({
  page,
  server,
  recorder,
}) => {
  await page.clock.install();
  await arriveAt(page, server, "explorer");
  const comeBack = () =>
    page.evaluate(() => {
      window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
      window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
    });
  const wander = async () => {
    await page.clock.runFor(600_000);
    await control(page, "back").click();
    await openLevel(page, 1);
    await comeBack();
    await expect(board(page)).toBeVisible();
    await page.clock.runFor(600_000);
  };
  await build(page, ["move", "move", "turn_left"]);
  await wander();
  expect(runsSent(recorder)).toEqual([]);
  await expectNoResult(page);

  await runControl(page, "run").click();
  await expect.poll(() => runsSent(recorder).length).toBe(1);
  await rests(runControl(page, "pause"), false);
  // Left in the middle of the playback: the new visit has none, and nothing is sent for it.
  await comeBack();
  await expect(board(page)).toBeVisible();
  await rests(runControl(page, "pause"));
  await expectNoResult(page);
  await wander();
  await expectNoResult(page);
  expect(runsSent(recorder)).toHaveLength(1);
});

test("run: from the tap on Run until the result the editor rests and the program can still be read, and after the result the child goes on", async ({
  page,
  server,
}) => {
  await arriveAt(page, server, "explorer", 9);
  await build(page, ["repeat", "move", "placeOn", "turn_left"]);
  const built = await programOnPage(page);
  const palette = paletteBlock(page, "move");
  const place = page.getByRole("button", { name: editorPictures.placeBack.id, exact: true });
  const expectResting = async () => {
    for (const target of [palette, paletteBlock(page, "repeat"), place]) {
      await rests(target);
    }
    for (const block of await programBlocks(page).all()) {
      await rests(block);
      // Readable: its pictures are as strong as ever, and a dashed line says that it rests.
      expect(
        await block.evaluate((element) => ({
          line: getComputedStyle(element).borderTopStyle,
          pictures: [...element.querySelectorAll("img")].map(
            (one) => getComputedStyle(one).opacity,
          ),
        })),
      ).toEqual({ line: "dashed", pictures: expect.not.arrayContaining(["0.35"]) });
    }
    await tapResting(palette);
    await tapResting(programBlocks(page).first());
    await tapResting(place);
    expect(await programOnPage(page)).toBe(built);
  };
  const held = await holdAnswers(page, runPath, "POST");
  await runControl(page, "run").click();
  await expect.poll(held.count).toBe(1);
  await expectResting();
  await held.release();
  await rests(runControl(page, "pause"), false);
  await runControl(page, "pause").click();
  await expectResting();
  await runControl(page, "skip").click();
  await expectResult(page, "explorer", "hit_wall");
  await rests(palette, false);
  // Back to the start the playback is there again, and the editor rests with it.
  await runControl(page, "backToStart").click();
  await expectNoResult(page);
  await expectResting();
  await runControl(page, "skip").click();
  await expectResult(page, "explorer", "hit_wall");
  await rests(palette, false);
  await build(page, ["move"]);
  await expect(programBlocks(page)).toHaveCount(4);
});

// What an import does to the level that is open, and what Run then says.
for (const { what, position, plan, text } of [
  {
    what: "a level of an older version",
    position: 1,
    plan: newVersion(wallsAndTurns),
    text: levelRefusals.levelChanged.id,
  },
  {
    what: "a level that is gone",
    position: 1,
    // One level more, so that the level with "repeat" keeps its place.
    plan: withExplorer(
      [
        testLevels.fewBlocks,
        testLevels.noStarTarget,
        ...numberedLevels("explorer", 9).slice(3),
        testLevels.explorerRepeat,
      ],
      [testLevels.wallsAndTurns],
    ),
    text: levelRefusals.levelGone.id,
  },
  {
    what: "a level that is locked now",
    position: 2,
    plan: withExplorer([
      testLevels.wallsAndTurns,
      ...numberedLevels("explorer", 1),
      ...testTree.explorer.slice(1),
    ]),
    text: levelRefusals.levelLocked.id,
  },
]) {
  test(`run: ${what}, by an import after the level was opened, is said when Run is tapped, and the program stays`, async ({
    page,
    server,
    recorder,
  }) => {
    await arriveAt(page, server, "explorer", position);
    await build(page, ["move", "turn_right"]);
    const built = await programOnPage(page);
    await importLevels(server, plan);
    await runControl(page, "run").click();
    await expect(message(page)).toHaveText(text);
    await expect(message(page).locator("img")).toBeVisible();
    // Another run of this level cannot succeed, so Run rests, and the editor is free.
    await rests(runControl(page, "run"));
    await rests(paletteBlock(page, "move"), false);
    await tapResting(runControl(page, "run"));
    await expectNoResult(page);
    expect(await programOnPage(page)).toBe(built);
    // The level is not read again by itself, and nothing else is sent.
    expect(runsSent(recorder)).toHaveLength(1);
    expect(recorder.requests.filter(({ url }) => url.includes("/api/v1/levels/"))).toHaveLength(1);
  });
}

test("run: an answer that is lost or an error of the server keeps the program and is said, and only another tap sends again (replaced answers)", async ({
  page,
  server,
  recorder,
}) => {
  await arriveAt(page, server, "explorer");
  await build(page, ["move", "move"]);
  const built = await programOnPage(page);
  let sent = 0;
  await page.route(`**${runPath}`, (route) => {
    sent += 1;
    if (sent === 1) {
      return route.abort("connectionreset");
    }
    return sent === 2 ? route.fulfill({ status: 500 }) : route.fallback();
  });
  for (const tap of [1, 2]) {
    await runControl(page, "run").click();
    await expect(message(page)).toHaveText(errors.general.id);
    await rests(runControl(page, "run"), false);
    await rests(paletteBlock(page, "move"), false);
    await expectNoResult(page);
    expect(await programOnPage(page)).toBe(built);
    expect(runsSent(recorder)).toHaveLength(tap);
  }
  await runAndSkip(page);
  await expectResult(page, "explorer", "ended_short");
  await expect(message(page)).toBeEmpty();
  expect(runsSent(recorder)).toHaveLength(3);
});

test("run: after a limit of the server Run waits and the message stays until the time has passed, then both go, and nothing is sent by itself (replaced answer)", async ({
  page,
  server,
  recorder,
}) => {
  await page.clock.install();
  await arriveAt(page, server, "explorer");
  await build(page, ["move"]);
  await page.route(`**${runPath}`, (route) =>
    route.fulfill({
      status: 429,
      headers: { "Retry-After": "600" },
      json: { error: { code: "rate_limited", limit: "run_player" } },
    }),
  );
  const run = runControl(page, "run");
  await run.click();
  await expect(message(page)).toHaveText(errors.rateLimited.id);
  await rests(run);
  await expect(run.locator("img[src*='/waiting-']")).toBeVisible();
  // The editor is free while the page waits.
  await rests(paletteBlock(page, "move"), false);
  await tapResting(run);
  await page.clock.fastForward(590_000);
  await expect(message(page)).toHaveText(errors.rateLimited.id);
  await rests(run);
  await page.clock.fastForward(11_000);
  await expect(message(page)).toBeEmpty();
  await rests(run, false);
  expect(runsSent(recorder)).toHaveLength(1);
});

// A program that solves the level, one of the same length that does not, and one that solves it with
// too many blocks for the star.
for (const [pathway, programs] of [
  [
    "explorer",
    [
      ["move", "move", "turn_right", "move", "move", "turn_left", "move", "move"],
      times(8, "move" as const),
      [
        ...["turn_left", "turn_right", "move", "move", "turn_right"],
        ...["move", "move", "turn_left", "move", "move"],
      ],
    ],
  ],
  [
    "builder",
    [
      times(5, "move" as const),
      times(5, "turn_left" as const),
      ["turn_left", "turn_right", "move", "move", "move", "move", "move"],
    ],
  ],
] as const) {
  test(`run: before Run a right, a wrong and a too long program of the ${pathway} pathway leave the page the same except for the blocks, the counter and the preview`, async ({
    page,
    server,
    recorder,
  }) => {
    await arriveAt(page, server, pathway);
    // The page without the program, its number and its code.
    const rest = () =>
      page.evaluate(() => {
        const copy = document.getElementById("root")?.cloneNode(true) as HTMLElement;
        for (const part of copy.querySelectorAll("ol, pre, span[translate='no']")) {
          part.replaceChildren();
        }
        return copy.outerHTML;
      });
    const seen = [];
    for (const taps of programs) {
      await empty(page);
      await build(page, taps as readonly BlockType[]);
      await expect(programBlocks(page)).toHaveCount(taps.length);
      await page.mouse.move(0, 0);
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      seen.push(await rest());
      await expectNoResult(page);
    }
    expect(seen[1]).toBe(seen[0]);
    expect(seen[2]).toBe(seen[0]);
    expect(runsSent(recorder)).toEqual([]);
  });
}

// GR-A9 at the sizes, on the largest grid with the longest program (P5-PF-05).
for (const [size, width, height] of [
  ["1366 by 768", 1366, 768],
  ["1280 by 800", 1280, 800],
  ["800 by 1280", 800, 1280],
] as const) {
  test(`run: at ${size}, with the 8 by 8 level and 20 blocks, Run at the end of the page brings the whole board and the four controls into the window`, async ({
    page,
    server,
  }) => {
    await page.setViewportSize({ width, height });
    await arriveAt(page, server, "builder", 9);
    await build(page, ["repeat", "repeat", ...times(9, "move" as const), "placeOn"]);
    await build(page, times(9, "turn_left" as const));
    await expect(programBlocks(page)).toHaveCount(20);
    const held = await holdAnswers(page, runPath, "POST");
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    // On the upright size Run is out of the window here, so it is reached by the keyboard without
    // moving the page first.
    await runControl(page, "run").evaluate((element) =>
      (element as HTMLElement).focus({ preventScroll: true }),
    );
    await page.keyboard.press("Enter");
    await expect.poll(held.count).toBe(1);
    const parts = [
      board(page),
      runControl(page, "run"),
      runControl(page, "pause"),
      runControl(page, "backToStart"),
      runControl(page, "skip"),
    ];
    const expectInWindow = async (all: readonly Locator[]) => {
      for (const part of all) {
        const box = await part.boundingBox();
        expect(box).not.toBeNull();
        const { x, y, width: wide, height: high } = box as NonNullable<typeof box>;
        expect([x >= 0, y >= 0, x + wide <= width, y + high <= height]).toEqual([
          true,
          true,
          true,
          true,
        ]);
      }
    };
    await expectInWindow(parts);
    await held.release();
    await rests(runControl(page, "skip"), false);
    // Also now that the playback runs.
    await expectInWindow(parts);
    await runControl(page, "skip").click();
    await expectResult(page, "builder", "hit_wall");
    // The result has its place below the controls, in the window too, and so does the place that
    // it marks (GR-F6). Where the board stands above the program, it gives way for that, and only
    // as far as the place needs: GR-A9 is about the start of a playback.
    const marked = page.locator("main li[data-marked]");
    const isTall = height > width;
    await expectInWindow([...parts.slice(isTall ? 1 : 0), resultArea(page), marked]);
    if (isTall) {
      const box = await marked.boundingBox();
      expect(Math.round((box?.y ?? 0) + (box?.height ?? 0))).toBe(height - 12);
    }
  });
}
