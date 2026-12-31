// Run on the built app with a real Stepwise server: what a run that is refused or lost leaves, one
// answer of the server after the other (GR-R4, GR-C4). Each test reads the words, the controls, the
// program and the requests. Nothing reads the level or sends a run by itself. The words and the next
// step are in the window when the answer comes, also with the longest program and from the end of
// the page. Answers that a test makes itself are named as replaced. The limit of runs is here only
// where the window is concerned.

import type { Locator, Page, Route } from "@playwright/test";
import type { Language, Pathway } from "../src/keys.ts";
import type { BlockType } from "../src/play/program.ts";
import { cardFace, cardName } from "../src/screens/picker.ts";
import { translations } from "../src/translations.ts";
import { holdAnswers } from "./support/held.ts";
import {
  importLevels,
  type LevelContent,
  numberedLevels,
  solveBefore,
  solveLevel,
  type TreeLevel,
  type TreePlan,
  testLevels,
  testTree,
  writeTree,
} from "./support/levels.ts";
import { listOf, type MadeProfile, makeProfiles, openWithList } from "./support/profiles.ts";
import { test as base, expect, type StepwiseServer, startServer } from "./support/server.ts";
import type { Recorder } from "./support/test.ts";
import {
  board,
  buttonNames,
  card,
  choice,
  control,
  counter,
  deleteOnServer,
  expectNoResult,
  expectResult,
  paletteBlock,
  programBlocks,
  programOnPage,
  runControl,
  runNames,
} from "./support/visit-screens.ts";

const { editorPictures, errors, languages: ownNames, levelRefusals, pictures } = translations;

const runPath = "/api/v1/runs";
const levelPath = "/api/v1/levels/";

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
const message = (page: Page) => page.getByRole("status").nth(1);
const tryAgain = (page: Page, language: Language = "id") => control(page, "tryAgain", language);
const runsSent = (recorder: Recorder) => recorder.sent("POST", runPath);
const bodies = (recorder: Recorder) => runsSent(recorder).map((body) => JSON.parse(body));
const levelReads = (recorder: Recorder) =>
  recorder.requests.filter(({ url }) => new URL(url).pathname.startsWith(levelPath)).length;
// How many runs and how many readings of a level the page has sent.
const sent = (recorder: Recorder) => [runsSent(recorder).length, levelReads(recorder)];
const times = <T>(count: number, one: T): T[] => Array<T>(count).fill(one);
const turning = ["move", "turn_left", "turn_right"] as const;

const rests = (target: Locator, isResting = true) =>
  expect(target).toHaveAttribute("aria-disabled", String(isResting));
// A tap on a control that says that it does nothing.
const tapResting = (target: Locator) => target.click({ force: true });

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
): Promise<MadeProfile> {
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
  return profile;
}

type Tap = BlockType | "placeOn";

async function build(page: Page, taps: readonly Tap[], language: Language = "id"): Promise<void> {
  for (const tap of taps) {
    const target =
      tap === "placeOn"
        ? page.getByRole("button", { name: editorPictures.placeOn[language], exact: true })
        : paletteBlock(page, tap, language);
    await target.click();
  }
}

// Every control of a level without a result and without a chosen block, in the order of the page.
function controlsOf(
  program: readonly BlockType[],
  { isReadingOffered = false, palette = turning as readonly BlockType[] } = {},
  language: Language = "id",
): string[] {
  const named = (blocks: readonly BlockType[]) =>
    blocks.map((block) => translations.blockNames[block][language]);
  return [
    pictures.back[language],
    ...(isReadingOffered ? [pictures.tryAgain[language]] : []),
    ...runNames(language),
    ...named(palette),
    editorPictures.placeBack[language],
    editorPictures.placeOn[language],
    ...named(program),
  ];
}

const contentOf = (level: { readonly contents: readonly [LevelContent] }) => level.contents[0];
const wallsAndTurns = contentOf(testLevels.wallsAndTurns);
const nested = contentOf(testLevels.builderNested);

// The test levels with other levels on the youngest pathway.
const withExplorer = (
  explorer: readonly TreeLevel[],
  retired: readonly TreeLevel[] = [],
): TreePlan => ({
  ...testTree,
  explorer,
  ...(retired.length === 0 ? {} : { retired: { explorer: retired } }),
});
// The first level of the youngest pathway with a second version that differs as said.
const firstWith = (changes: Partial<LevelContent>): TreeLevel => ({
  id: testLevels.wallsAndTurns.id,
  contents: [wallsAndTurns, { ...wallsAndTurns, ...changes }],
});
const newVersion = (changes: Partial<LevelContent>) =>
  withExplorer([firstWith(changes), ...testTree.explorer.slice(1)]);
// The first level retired, and one level more so that the level with "repeat" keeps its place.
const retiring = (level: TreeLevel) =>
  withExplorer(
    [
      testLevels.fewBlocks,
      testLevels.noStarTarget,
      ...numberedLevels("explorer", 9).slice(3),
      testLevels.explorerRepeat,
    ],
    [level],
  );
// An unsolved level before the second one.
const lockingSecond = withExplorer([
  testLevels.wallsAndTurns,
  ...numberedLevels("explorer", 1),
  ...testTree.explorer.slice(1),
]);

// Nothing that reads out a change holds the control (it is told by the focus and by Tab).
const isInLiveRegion = (target: Locator) =>
  target.evaluate(
    (element) => element.closest("output, [role=status], [role=alert], [aria-live]") !== null,
  );

for (const [pathway, language, plan] of [
  ["explorer", "id", newVersion({ starTarget: 9 })],
  [
    "builder",
    "en",
    { ...testTree, builder: [{ id: "builder-1", version: 2 }, ...testTree.builder.slice(1)] },
  ],
] as const) {
  test(`run refusals: 409 in the ${pathway} pathway: the text, a control that reads the level again only when it is tapped, Run at rest until then, the program kept, and the next run names the new version`, async ({
    page,
    server,
    recorder,
  }) => {
    await page.clock.install();
    await arriveAt(page, server, pathway, 1, language);
    await build(page, ["move", "turn_right"], language);
    const built = await programOnPage(page);
    await expect
      .poll(() => buttonNames(page))
      .toEqual(controlsOf(["move", "turn_right"], {}, language));
    await importLevels(server, plan);
    const run = runControl(page, "run", language);
    await run.click();
    await expect(message(page)).toHaveText(levelRefusals.levelChanged[language]);
    await expect(message(page).locator("img")).toBeVisible();
    await expect(run).toBeFocused();
    await rests(run);
    await rests(paletteBlock(page, "move", language), false);
    await expect
      .poll(() => buttonNames(page))
      .toEqual(controlsOf(["move", "turn_right"], { isReadingOffered: true }, language));
    expect(await isInLiveRegion(tryAgain(page, language))).toBe(false);
    await expectNoResult(page);
    expect(await programOnPage(page)).toBe(built);
    expect(sent(recorder)).toEqual([1, 1]);

    // A change of the program and time that passes bring nothing back and send nothing.
    await build(page, ["move"], language);
    await rests(run);
    await tapResting(run);
    await page.clock.fastForward(600_000);
    await expect(message(page)).toHaveText(levelRefusals.levelChanged[language]);
    await expect(tryAgain(page, language)).toBeVisible();
    expect(sent(recorder)).toEqual([1, 1]);
    const changed = await programOnPage(page);

    // Two quick taps read once.
    await tryAgain(page, language).dblclick();
    await expect(board(page, language)).toBeVisible();
    await expect(page.getByRole("main")).toBeFocused();
    await expect(message(page)).toBeEmpty();
    await expect(tryAgain(page, language)).toHaveCount(0);
    // It fits, so nothing says that the level has changed.
    await expect(page.getByText(levelRefusals.levelChanged[language])).toHaveCount(0);
    expect(await programOnPage(page)).toBe(changed);
    await expect
      .poll(() => buttonNames(page))
      .toEqual(controlsOf(["move", "turn_right", "move"], {}, language));
    await rests(run, false);
    await page.clock.fastForward(600_000);
    expect(sent(recorder)).toEqual([1, 2]);

    await run.click();
    await rests(runControl(page, "skip", language), false);
    await expect(message(page)).toBeEmpty();
    expect(sent(recorder)).toEqual([2, 2]);
    expect(bodies(recorder).map((body) => body.level_version)).toEqual([1, 2]);
    expect(bodies(recorder)[1].program).toEqual({
      blocks: [{ type: "move" }, { type: "turn_right" }, { type: "move" }],
    });
  });
}

test("run refusals: 409 with a program that no longer fits the new version: the reading drops it, the level opens empty and says that it has changed", async ({
  page,
  server,
  recorder,
}) => {
  await arriveAt(page, server, "explorer");
  await build(page, times(12, "move" as const));
  await importLevels(server, newVersion({ maxBlocks: 11 }));
  await runControl(page, "run").click();
  await expect(message(page)).toHaveText(levelRefusals.levelChanged.id);
  await expect(programBlocks(page)).toHaveCount(12);
  await tryAgain(page).click();
  await expect(board(page)).toBeVisible();
  // Said once, by the screen: the message of the run has gone.
  await expect(message(page)).toBeEmpty();
  await expect(page.getByText(levelRefusals.levelChanged.id, { exact: true })).toHaveCount(1);
  await expect(counter(page)).toHaveText("0/11");
  await expect.poll(() => programOnPage(page)).toBe("|");
  await expect.poll(() => buttonNames(page)).toEqual(controlsOf([]));
  expect(sent(recorder)).toEqual([1, 2]);
  await runControl(page, "run").click();
  await expectResult(page, "explorer", "ended_short");
  expect(bodies(recorder)[1]).toEqual({
    level_id: testLevels.wallsAndTurns.id,
    level_version: 2,
    program: { blocks: [] },
  });

  // The note of the dropped program stays for the visit. A later refusal of the same kind puts the
  // control beside it, and neither covers the other or the number.
  const smaller = { ...wallsAndTurns, maxBlocks: 11 };
  const changedTwice = {
    id: testLevels.wallsAndTurns.id,
    contents: [wallsAndTurns, smaller, { ...smaller, starTarget: 9 }] as const,
  };
  await importLevels(server, withExplorer([changedTwice, ...testTree.explorer.slice(1)]));
  await runControl(page, "run").click();
  await expect(tryAgain(page)).toBeVisible();
  const note = page.getByText(levelRefusals.levelChanged.id, { exact: true }).last();
  const number = page.locator("main p[translate='no']");
  for (const [width, height] of [
    [1366, 768],
    [1280, 800],
    [800, 1280],
  ] as const) {
    await page.setViewportSize({ width, height });
    await expectApart(tryAgain(page), note);
    await expectApart(tryAgain(page), number);
    await expectApart(tryAgain(page), board(page));
  }
});

// Neither covers a part of the other.
async function expectApart(one: Locator, other: Locator): Promise<void> {
  const [a, b] = [await one.boundingBox(), await other.boundingBox()];
  expect(
    a !== null &&
      b !== null &&
      (a.x + a.width <= b.x ||
        b.x + b.width <= a.x ||
        a.y + a.height <= b.y ||
        b.y + b.height <= a.y),
    `${one} and ${other}`,
  ).toBe(true);
}

test("run refusals: 409 after a success on the old version: the program that solved it, unchanged, is still there after the new reading", async ({
  page,
  server,
  recorder,
}) => {
  await arriveAt(page, server, "explorer");
  const way = wallsAndTurns.way.map(({ type }) => type);
  await build(page, way);
  const built = await programOnPage(page);
  await runControl(page, "run").click();
  await rests(runControl(page, "skip"), false);
  await runControl(page, "skip").click();
  await expectResult(page, "explorer", "reached_goal", "id", "earned");
  await importLevels(server, newVersion({ starTarget: 9 }));
  await runControl(page, "run").click();
  await expect(message(page)).toHaveText(levelRefusals.levelChanged.id);
  // Nothing of the success is left, its ways on neither.
  await expectNoResult(page);
  await expect.poll(() => buttonNames(page)).toEqual(controlsOf(way, { isReadingOffered: true }));
  // By the keyboard. The control goes with the tap, so the focus is on the screen and not lost.
  // (A second click of a double click would put it there as well.)
  await tryAgain(page).press("Enter");
  await expect(board(page)).toBeVisible();
  await expect(page.getByRole("main")).toBeFocused();
  await expect(page.getByText(levelRefusals.levelChanged.id)).toHaveCount(0);
  expect(await programOnPage(page)).toBe(built);
  await runControl(page, "run").click();
  await rests(runControl(page, "skip"), false);
  expect(bodies(recorder).map((body) => body.level_version)).toEqual([1, 1, 2]);
});

test("run refusals: 409 and then a reading that is lost (replaced answer): another try is offered, the program is still kept, and nothing is read or sent by itself", async ({
  page,
  server,
  recorder,
}) => {
  await page.clock.install();
  await arriveAt(page, server, "explorer");
  await build(page, ["move", "turn_right"]);
  const built = await programOnPage(page);
  await importLevels(server, newVersion({ starTarget: 9 }));
  await runControl(page, "run").click();
  await expect(message(page)).toHaveText(levelRefusals.levelChanged.id);
  await page.route(`**${levelPath}*`, (route) => route.abort("connectionreset"), { times: 1 });
  await tryAgain(page).click();
  await expect(page.getByText(errors.general.id, { exact: true })).toBeVisible();
  await expect(message(page)).toBeEmpty();
  await expect(board(page)).toHaveCount(0);
  await expect.poll(() => buttonNames(page)).toEqual([pictures.back.id, pictures.tryAgain.id]);
  await page.clock.fastForward(600_000);
  expect(sent(recorder)).toEqual([1, 2]);
  await tryAgain(page).click();
  await expect(board(page)).toBeVisible();
  expect(await programOnPage(page)).toBe(built);
  await rests(runControl(page, "run"), false);
  await runControl(page, "run").click();
  await rests(runControl(page, "skip"), false);
  expect(sent(recorder)).toEqual([2, 3]);
  expect(bodies(recorder).map((body) => body.level_version)).toEqual([1, 2]);
});

test("run refusals: 409 and then a reading that finds the level gone: it says so, and only the way to the map is left", async ({
  page,
  server,
  recorder,
}) => {
  await page.clock.install();
  await arriveAt(page, server, "explorer");
  await build(page, ["move"]);
  await importLevels(server, newVersion({ starTarget: 9 }));
  await runControl(page, "run").click();
  await expect(message(page)).toHaveText(levelRefusals.levelChanged.id);
  await importLevels(server, retiring(firstWith({ starTarget: 9 })));
  await tryAgain(page).click();
  await expect(page.getByText(levelRefusals.levelGone.id, { exact: true })).toBeVisible();
  await expect(message(page)).toBeEmpty();
  await expect.poll(() => buttonNames(page)).toEqual([pictures.back.id]);
  await page.clock.fastForward(600_000);
  expect(sent(recorder)).toEqual([1, 2]);
  await control(page, "back").click();
  await expect(control(page, "settings")).toBeVisible();
});

// 404 and 403: the level of the visit, the import beside it, and the level that a new visit can
// open at the same place of the map.
for (const { status, what, position, plan, text } of [
  {
    status: "404",
    what: "a level retired by an import",
    position: 1,
    plan: retiring(testLevels.wallsAndTurns),
    text: levelRefusals.levelGone.id,
  },
  {
    status: "403",
    what: "a level that an import locked with an unsolved one in front",
    position: 2,
    plan: lockingSecond,
    text: levelRefusals.levelLocked.id,
  },
]) {
  test(`run refusals: ${status}, ${what}: the text, no control to read it again, Run at rest for the whole visit also after changes and time, the program kept and one request; a new visit reads anew`, async ({
    page,
    server,
    recorder,
  }) => {
    await page.clock.install();
    await arriveAt(page, server, "explorer", position);
    const palette = position === 1 ? turning : (["move", "turn_right"] as const);
    await build(page, ["move", "turn_right"]);
    const built = await programOnPage(page);
    await importLevels(server, plan);
    const run = runControl(page, "run");
    await run.click();
    await expect(message(page)).toHaveText(text);
    await expect(message(page).locator("img")).toBeVisible();
    await expect(run).toBeFocused();
    await rests(run);
    await expect
      .poll(() => buttonNames(page))
      .toEqual(controlsOf(["move", "turn_right"], { palette }));
    await expectNoResult(page);
    expect(await programOnPage(page)).toBe(built);

    const editorControl = (name: "placeBack" | "remove") =>
      page.getByRole("button", { name: editorPictures[name].id, exact: true });
    for (const change of [
      () => build(page, ["move"]),
      () => editorControl("placeBack").click(),
      () => programBlocks(page).first().click(),
      () => editorControl("remove").click(),
    ]) {
      await change();
      await rests(run);
      await tapResting(run);
      await expect(message(page)).toHaveText(text);
    }
    await expect(programBlocks(page)).toHaveCount(2);
    await page.clock.fastForward(600_000);
    await rests(run);
    await expect(tryAgain(page)).toHaveCount(0);
    expect(sent(recorder)).toEqual([1, 1]);

    // The way to the map, and from there a visit of its own.
    await control(page, "back").click();
    await expect(control(page, "settings")).toBeVisible();
    await openLevel(page, position);
    await expect(message(page)).toBeEmpty();
    await rests(runControl(page, "run"), false);
    expect(sent(recorder)).toEqual([1, 2]);
  });
}

test("run refusals: 401, the player deleted beside the page: the start screen with the card marked, no message of the run, nothing of the level and no further request of it", async ({
  page,
  server,
  recorder,
}) => {
  await page.clock.install();
  const profile = await arriveAt(page, server, "explorer");
  await build(page, ["move"]);
  await deleteOnServer(server, profile);
  await runControl(page, "run").click();
  await expect(control(page, "newPlayer")).toBeVisible();
  await expect
    .poll(() => buttonNames(page))
    .toEqual([
      cardName(cardFace({ kind: "unknown" }, profile), 1, "id"),
      pictures.newPlayer.id,
      pictures.enterCode.id,
      ownNames.id.id,
      ownNames.en.id,
    ]);
  await expect(message(page)).toBeEmpty();
  await expect(board(page)).toHaveCount(0);
  await expect(page.locator("main ol")).toHaveCount(0);
  await page.clock.fastForward(600_000);
  expect(sent(recorder)).toEqual([1, 1]);
});

// A word that no text of the app holds. Every replaced answer below carries it.
const word = "Zyzzyva";
const refusal = (status: number, code: string) => ({
  status,
  json: { error: { code, message: word }, detail: word },
});
const judged = (changes: object) => ({
  status: 200,
  json: { outcome: "ended_short", star: false, block_count: 2, steps: [], note: word, ...changes },
});
const beside = {
  step: 1,
  block: [0],
  event: "moved",
  position: { x: 9, y: 0 },
  direction: "east",
};

// Every answer of task 05 §7 that the server does not give to a correct app. undefined: no answer.
const replaced: readonly (readonly [string, Parameters<Route["fulfill"]>[0] | undefined])[] = [
  ["422 invalid_program", refusal(422, "invalid_program")],
  ["400", refusal(400, "invalid_request")],
  ["413", refusal(413, "request_too_large")],
  ["415", refusal(415, "unsupported_media_type")],
  ["an unknown code", refusal(418, `${word}_code`)],
  ["500", refusal(500, "internal_error")],
  ["no answer", undefined],
  ["no JSON", { status: 200, contentType: "text/html", body: `<p>${word}</p>` }],
  ["an unknown outcome", judged({ outcome: word })],
  ["a missing member", judged({ star: undefined })],
  ["a step outside the grid", judged({ steps: [beside] })],
];

test("run refusals: every other refusal and every lost answer (replaced answers): the general text, the same program, Run ready, one request for each tap, and nothing of the answer on the page", async ({
  page,
  server,
  recorder,
}) => {
  await page.clock.install();
  await arriveAt(page, server, "explorer");
  await build(page, ["move", "turn_right"]);
  const built = await programOnPage(page);
  let answer: (typeof replaced)[number][1];
  await page.route(`**${runPath}`, (route) =>
    answer === undefined ? route.abort("connectionreset") : route.fulfill(answer),
  );
  const run = runControl(page, "run");
  for (const [at, [name, one]] of replaced.entries()) {
    answer = one;
    // The tap takes the message of the row before away.
    await run.click();
    await expect.poll(() => runsSent(recorder).length, name).toBe(at + 1);
    await rests(run, false);
    await expect(message(page), name).toHaveText(errors.general.id);
    await expect(message(page).locator("img"), name).toBeVisible();
    await expect(run, name).toBeFocused();
    await rests(paletteBlock(page, "move"), false);
    await expect.poll(() => buttonNames(page), name).toEqual(controlsOf(["move", "turn_right"]));
    await expectNoResult(page);
    expect(await programOnPage(page), name).toBe(built);
    const all = await page.evaluate(() => document.documentElement.outerHTML.toLowerCase());
    for (const detail of [word, "invalid_", "internal_error", "too_large", "media_type"]) {
      expect(all.includes(detail.toLowerCase()), `${name}: ${detail}`).toBe(false);
    }
  }
  await page.clock.fastForward(600_000);
  expect(sent(recorder)).toEqual([replaced.length, 1]);
});

// Keeps back the answer to each run until the test gives it: the server's own, or one of the test.
async function holdRuns(page: Page) {
  let answer: Parameters<Route["fulfill"]>[0] | undefined;
  let give: (() => Promise<void>) | undefined;
  await page.route(`**${runPath}`, async (route) => {
    const own = answer ?? { response: await route.fetch() };
    give = () => route.fulfill(own);
  });
  return {
    // The next answers are this one. Without one they are the server's.
    replaceBy(one?: Parameters<Route["fulfill"]>[0]) {
      answer = one;
    },
    async release() {
      await expect.poll(() => give !== undefined).toBe(true);
      const now = give;
      give = undefined;
      await now?.();
    },
  };
}

const scrolled = (page: Page) => page.evaluate(() => window.scrollY);
const toTheEnd = (page: Page) =>
  page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));

// Whether the whole of each part is in the window.
async function expectInWindow(page: Page, ...parts: readonly Locator[]): Promise<void> {
  const size = page.viewportSize() ?? { width: 0, height: 0 };
  for (const part of parts) {
    await expect
      .poll(async () => {
        const box = await part.boundingBox();
        return (
          box !== null &&
          box.height > 0 &&
          box.x >= 0 &&
          box.y >= 0 &&
          box.x + box.width <= size.width &&
          box.y + box.height <= size.height
        );
      }, `${part} is in the window`)
      .toBe(true);
  }
}

// Run by the keyboard from the end of the page, where on a tall window Run is out of sight. While
// the answer is held the child is at the end again.
async function runFromTheEnd(page: Page, held: { release(): Promise<void> }): Promise<void> {
  await toTheEnd(page);
  await runControl(page, "run").evaluate((element) =>
    (element as HTMLElement).focus({ preventScroll: true }),
  );
  await page.keyboard.press("Enter");
  await rests(runControl(page, "run"));
  await toTheEnd(page);
  expect(await scrolled(page)).toBeGreaterThan(0);
  await held.release();
}

const nestedTwice: TreeLevel = {
  id: testLevels.builderNested.id,
  contents: [nested, { ...nested, starTarget: 9 }],
};
const before = testTree.builder.slice(0, 8);
const extra: TreeLevel = { id: "builder-extra" };

for (const [size, width, height] of [
  ["1366 by 768", 1366, 768],
  ["1280 by 800", 1280, 800],
  ["800 by 1280", 800, 1280],
] as const) {
  test(`run refusals: at ${size}, with 20 blocks and Run from the end of the page, each refusal and a lost answer are in the window with the next step, the page moves for nothing else, and Run keeps the focus`, async ({
    page,
    server,
    recorder,
  }) => {
    await page.setViewportSize({ width, height });
    await page.clock.install();
    const profile = await arriveAt(page, server, "builder", 9);
    await build(page, ["repeat", "repeat", ...times(9, "move" as const), "placeOn"]);
    await build(page, times(9, "turn_left" as const));
    await expect(programBlocks(page)).toHaveCount(20);
    const held = await holdRuns(page);
    const run = runControl(page, "run");
    const last = programBlocks(page).last();
    const boardTop = async () => Math.round((await board(page).boundingBox())?.y ?? -1);
    const expectSaid = async (text: string, ...next: Locator[]) => {
      await expect(message(page)).toHaveText(text);
      await expectInWindow(page, message(page), ...next);
      await expect(run).toBeFocused();
    };

    // A lost answer, twice: the same words come into the window again.
    held.replaceBy({ status: 500 });
    for (const _ of [1, 2]) {
      await runFromTheEnd(page, held);
      await expectSaid(errors.general.id, run);
    }
    const topWithMessage = await boardTop();

    // Then the child scrolls and goes on, and the app does not take the page back.
    await toTheEnd(page);
    const down = await scrolled(page);
    await last.click();
    await expect(last).toHaveAttribute("aria-pressed", "true");
    expect(await scrolled(page)).toBeGreaterThanOrEqual(down);

    // The limit, and the end of its wait: the message goes and no block moves.
    held.replaceBy({
      status: 429,
      headers: { "Retry-After": "1" },
      json: { error: { code: "rate_limited", limit: "run_player" } },
    });
    await runFromTheEnd(page, held);
    await expectSaid(errors.rateLimited.id, run);
    await toTheEnd(page);
    const at = await last.boundingBox();
    await page.clock.fastForward(5_000);
    await expect(message(page)).toBeEmpty();
    await rests(run, false);
    expect(await last.boundingBox()).toEqual(at);

    // 409: the control that reads again is under the words, above the board, which it does not move.
    held.replaceBy();
    await importLevels(server, {
      ...testTree,
      builder: [...before, nestedTwice],
    });
    await runFromTheEnd(page, held);
    await expectSaid(
      levelRefusals.levelChanged.id,
      tryAgain(page),
      control(page, "back"),
      board(page),
    );
    expect(await boardTop()).toBe(topWithMessage);
    const offered = await tryAgain(page).boundingBox();
    const words = await message(page).boundingBox();
    expect(offered?.y).toBeGreaterThanOrEqual((words?.y ?? 0) + (words?.height ?? 0));
    expect((offered?.y ?? 0) + (offered?.height ?? 0)).toBeLessThanOrEqual(topWithMessage);
    expect(offered?.height).toBeGreaterThanOrEqual(48);
    await tryAgain(page).click();
    await expect(board(page)).toBeVisible();
    await expect(counter(page)).toHaveText("20/20");

    // 403: the way to the map.
    await importLevels(server, { ...testTree, builder: [...before, extra, nestedTwice] });
    await runFromTheEnd(page, held);
    await expectSaid(levelRefusals.levelLocked.id, control(page, "back"));
    await expect(tryAgain(page)).toHaveCount(0);

    // 404: the level is opened again, unlocked by the level in front, and then retired.
    await solveLevel(server, profile.id(), { pathway: "builder", id: extra.id, star: true });
    await control(page, "back").click();
    await openLevel(page, 10);
    await expect(counter(page)).toHaveText("20/20");
    await importLevels(server, {
      ...testTree,
      builder: [...before, extra],
      retired: { builder: [nestedTwice] },
    });
    await runFromTheEnd(page, held);
    await expectSaid(levelRefusals.levelGone.id, control(page, "back"));
    await expect(tryAgain(page)).toHaveCount(0);
    expect(sent(recorder)).toEqual([6, 3]);
  });
}

test("run refusals: an answer that comes for a visit that was left moves nothing, says nothing and adds no control, and neither does waiting for it", async ({
  page,
  server,
  recorder,
}) => {
  await page.clock.install();
  await arriveAt(page, server, "explorer");
  await build(page, times(12, "move" as const));
  await importLevels(server, newVersion({ starTarget: 9 }));
  const held = await holdAnswers(page, runPath, "POST");
  await runControl(page, "run").click();
  await expect.poll(held.count).toBe(1);
  await control(page, "back").click();
  await openLevel(page, 1);
  await expect(programBlocks(page)).toHaveCount(12);
  const run = runControl(page, "run");
  await toTheEnd(page);
  await run.evaluate((element) => (element as HTMLElement).focus({ preventScroll: true }));
  const down = await scrolled(page);
  expect(down).toBeGreaterThan(0);
  await page.clock.fastForward(10_000);
  await rests(run);
  expect(await scrolled(page)).toBe(down);
  await held.release();
  // Run is ready: the app has dealt with the old answer.
  await rests(run, false);
  await expect(message(page)).toBeEmpty();
  await expect(tryAgain(page)).toHaveCount(0);
  await expect(run).toBeFocused();
  expect(await scrolled(page)).toBe(down);
  expect(sent(recorder)).toEqual([1, 2]);
});
