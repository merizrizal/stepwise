// Unfinished programs on the built app with a real Stepwise server: what the next opening of a level
// shows after each thing that a child can do with it (GR-K1 to GR-K6, INV-7). After the steps the
// browser holds only what it may, at the same address and with the same history (GR-K3). The
// recorder counts what the page sends: one reading of a level for each visit, and no run but those
// of the taps (GR-R2). A test that leaves during a playback holds the clock of the page, and no test
// sleeps.
//
// Shown in editor.spec.ts and not here again: an unfinished program that is too long for a later
// version of its level is dropped and said, and one that still fits that version is kept.
//
// The IDs and codes here are real ones of temporary databases. What is read from the storage is
// compared in the page, and a test gives only yes or no about it to expect().

import type { Page } from "@playwright/test";
import type { Pathway } from "../src/keys.ts";
import type { BlockType } from "../src/play/program.ts";
import { profilesKey } from "../src/storage/format.ts";
import { languageKey } from "../src/storage/language.ts";
import { translations } from "../src/translations.ts";
import { typeCode } from "./support/codes.ts";
import { holdAnswers, untilRead, watchAnswers } from "./support/held.ts";
import {
  importLevels,
  type LevelContent,
  solveBefore,
  type TreePlan,
  testLevels,
  testTree,
  writeTree,
} from "./support/levels.ts";
import {
  test as cachingTest,
  comeBack,
  leaveByBack,
  shownAgain,
  watchShowing,
} from "./support/page-cache.ts";
import { listOf, type MadeProfile, makeProfiles, openWithList } from "./support/profiles.ts";
import { expect, type StepwiseServer, startServer } from "./support/server.ts";
import type { Recorder } from "./support/test.ts";
import {
  board,
  card,
  characterAt,
  choice,
  control,
  expectNoResult,
  expectResult,
  paletteBlock,
  picture,
  programBlocks,
  programOnPage,
  runControl,
} from "./support/visit-screens.ts";

const { blockNames, editorPictures, levelRefusals, pictures } = translations;

const runPath = "/api/v1/runs";
const levelPath = "/api/v1/levels/";

const test = cachingTest.extend<{ plan: TreePlan }>({
  plan: [testTree, { option: true }],
  server: async ({ place, plan }, use) => {
    const server = await startServer(place, { levels: writeTree(plan) });
    await use(server);
    await server.stop();
  },
});

// Pages whose clock stands, also the one of the browser with the page cache.
const stopped = new Set<Page>();

// From now on the time of the page passes only when a test says so. The clock has to be installed
// before the page is opened.
async function stopClock(page: Page): Promise<void> {
  if (!stopped.has(page)) {
    await page.clock.pauseAt(Date.now() + 60_000);
    stopped.add(page);
  }
}

// The recorder asks each page for a task of it, which needs its time to pass.
async function resumeClocks(): Promise<void> {
  for (const page of stopped) {
    stopped.delete(page);
    if (!page.isClosed()) {
      await page.clock.resume();
    }
  }
}

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
});

test.afterEach(async ({ context, recorder }) => {
  await resumeClocks();
  // What the pages have to report comes first.
  await recorder.findings();
  await Promise.all(context.pages().map((page) => page.goto("about:blank")));
});

const [walls] = testLevels.wallsAndTurns.contents as readonly [LevelContent];
const [few] = testLevels.fewBlocks.contents as readonly [LevelContent];
const [nested] = testLevels.builderNested.contents as readonly [LevelContent];
const [repeating] = testLevels.builderRepeat.contents as readonly [LevelContent];
// The levels at the first two positions of the youngest pathway, as the server names them.
const first = testLevels.wallsAndTurns.id;
const second = testLevels.fewBlocks.id;
// Where the character stands on them before a run.
const firstStart = "0,0 east";
const secondStart = "0,4 east";

// The way that solves the first level, three steps into its wall, and two unfinished programs.
const way = walls.way.map(({ type }) => type);
const intoTheWall: readonly BlockType[] = ["move", "move", "move"];
const two: readonly BlockType[] = ["move", "turn_left"];

// A program as programOnPage gives it, with the place behind its last block.
const written = (blocks: readonly BlockType[]) =>
  [...blocks.map((block) => blockNames[block].id), "|"].join(" ");

const levels = (page: Page) => page.locator("ol").getByRole("button");
const run = (page: Page) => runControl(page, "run");
const told = (page: Page) => page.getByText(levelRefusals.levelChanged.id, { exact: true });
// The waiting sign of the frame, which stands while a run of the open player has not ended.
const frameSign = (page: Page) => picture(page, "waiting");

// What the browser may hold here (WR-K1), and where it has to stay.
interface Home {
  readonly stored: readonly (readonly [string, string])[];
  readonly address: string;
  readonly length: number;
}

// Words of a program, of a run and of its result, none of which may be anywhere in the storage.
const words = [
  ...["move", "turn_", "repeat", "blocks", "program", "run", "outcome", "trace", "steps"],
  ...["reached", "hit_wall", "left_grid", "ended_short", "step_", "limit", "star", "level"],
  ...[...testTree.explorer, ...testTree.builder].map(({ id }) => id),
  ...Object.values(blockNames).flatMap(({ id, en }) => [id, en]),
].map((word) => word.toLowerCase());

// The whole storage of the browser against what it may hold, the address and the history. Each
// answer is yes or no, because the stored list holds IDs.
const inTheBrowser = (page: Page, home: Home) =>
  page.evaluate(
    async ({ stored, address, length, words }) => {
      const read = (storage: Storage) =>
        Array.from({ length: storage.length }, (_, at) => storage.key(at) as string).map(
          (key) => [key, storage.getItem(key) ?? ""] as const,
        );
      const local = read(window.localStorage);
      const session = read(window.sessionStorage);
      const texts = [...local, ...session].flat().join("\n").toLowerCase();
      return {
        holdsWhatItMayAndNothingElse:
          local.length === stored.length &&
          stored.every(([key, value]) => window.localStorage.getItem(key) === value) &&
          session.length === 0,
        hasNoOtherStore:
          document.cookie === "" &&
          (await indexedDB.databases()).length === 0 &&
          (await caches.keys()).length === 0,
        holdsNoWordOfARun: words.every((word) => !texts.includes(word)),
        isAtTheSameAddress: window.location.href === address,
        hasTheSameHistory: window.history.length === length && window.history.state === null,
      };
    },
    { ...home, words },
  );

// Where each page has to stay, noted when its players arrive. The steps of a child below check it
// after each of them.
const homes = new WeakMap<Page, Home>();

async function expectNothingStored(page: Page): Promise<void> {
  const home = homes.get(page);
  expect(home !== undefined && (await inTheBrowser(page, home))).toEqual({
    holdsWhatItMayAndNothingElse: true,
    hasNoOtherStore: true,
    holdsNoWordOfARun: true,
    isAtTheSameAddress: true,
    hasTheSameHistory: true,
  });
}

const readsOf = (recorder: Recorder) =>
  recorder.requests
    .map(({ url }) => new URL(url).pathname)
    .filter((path) => path.startsWith(levelPath))
    .map((path) => path.slice(levelPath.length));

// Every level that the page has read, in the order of the visits, and the number of runs that it
// has sent. The clock of the page has to run.
async function expectSent(recorder: Recorder, reads: readonly string[], runs: number) {
  await recorder.findings();
  expect(readsOf(recorder)).toEqual(reads);
  expect(recorder.sent("POST", runPath)).toHaveLength(runs);
}

// New players of this browser on the start screen. The levels before the position are solved for
// each of them.
async function arrive(
  page: Page,
  server: StepwiseServer,
  { pathway = "explorer" as Pathway, position = 1, players = 1 } = {},
): Promise<readonly MadeProfile[]> {
  const made = await makeProfiles(server, ...Array<"id">(players).fill("id"));
  if (position > 1) {
    for (const profile of made) {
      await solveBefore(server, profile.id(), testTree, pathway, position);
    }
  }
  const list = listOf(made.map((profile) => ({ profile, pathway })));
  await openWithList(page, list);
  homes.set(page, {
    stored: [
      [profilesKey, list],
      [languageKey, "id"],
    ],
    address: page.url(),
    length: await page.evaluate(() => window.history.length),
  });
  return made;
}

// From the start screen to the map of a stored player.
async function openMap(page: Page, who = 0, pathway: Pathway = "explorer"): Promise<void> {
  await card(page, who).click();
  await choice(page, "id", pathway).click();
  await expect(levels(page).first()).toBeVisible();
  await expectNothingStored(page);
}

async function openLevel(page: Page, position: number): Promise<void> {
  await levels(page)
    .nth(position - 1)
    .click();
  await expect(board(page)).toBeVisible();
  await expectNothingStored(page);
}

// One tap on the way back, and the map is there without a question (GR-K6).
async function toMap(page: Page): Promise<void> {
  await control(page, "back").click();
  await expect(control(page, "settings")).toBeVisible();
  await expect(levels(page).first()).toBeVisible();
  await expect(control(page, "confirm")).toHaveCount(0);
  await expect(board(page)).toHaveCount(0);
  await expectNothingStored(page);
}

// From a level by the map and the start screen to the map of a stored player.
async function byTheStartScreen(page: Page, who: number, pathway?: Pathway): Promise<void> {
  await toMap(page);
  await control(page, "home").click();
  await expect(control(page, "newPlayer")).toBeVisible();
  await expectNothingStored(page);
  await openMap(page, who, pathway);
}

// From a level to the map of another player without the start screen: their code is entered on the
// code entry of the settings.
async function byTheCode(page: Page, other: MadeProfile): Promise<void> {
  await toMap(page);
  await control(page, "settings").click();
  await control(page, "enterCode").click();
  await expect(control(page, "send")).toBeVisible();
  await typeCode(page, other.code);
  await control(page, "send").click();
  await choice(page).click();
  await expect(levels(page).first()).toBeVisible();
  await expectNothingStored(page);
}

async function build(page: Page, blocks: readonly BlockType[]): Promise<void> {
  for (const block of blocks) {
    await paletteBlock(page, block).click();
  }
  await expectNothingStored(page);
}

const remove = (page: Page) =>
  page.getByRole("button", { name: editorPictures.remove.id, exact: true });

async function removeLast(page: Page): Promise<void> {
  await programBlocks(page).last().click();
  await remove(page).click();
  await expectNothingStored(page);
}

// Takes every block of a program without a repeat away.
async function empty(page: Page): Promise<void> {
  while ((await programBlocks(page).count()) > 0) {
    await removeLast(page);
  }
}

const rests = (page: Page, name: "run" | "pause" | "backToStart" | "skip", isResting = true) =>
  expect(runControl(page, name)).toHaveAttribute("aria-disabled", String(isResting));

// Run, and to the end of the playback by a tap.
async function runToEnd(page: Page): Promise<void> {
  await run(page).click();
  await rests(page, "skip", false);
  await runControl(page, "skip").click();
  await expectNothingStored(page);
}

// Run, and two steps of the playback. The result has not been shown.
async function runTwoSteps(page: Page): Promise<void> {
  await stopClock(page);
  await run(page).click();
  await rests(page, "skip", false);
  await page.clock.runFor(800);
  await rests(page, "skip", false);
  await expectNoResult(page);
  await expectNothingStored(page);
}

// A level that is there to be built on: this program, the character on the start, no result, no
// playback, and Run ready.
async function expectBuilding(
  page: Page,
  program: readonly BlockType[],
  start = firstStart,
): Promise<void> {
  await expect.poll(() => programOnPage(page)).toBe(written(program));
  await expectNoResult(page);
  await expect.poll(() => characterAt(page)).toBe(start);
  for (const name of ["pause", "backToStart", "skip"] as const) {
    await rests(page, name);
  }
  await rests(page, "run", false);
  await expect(paletteBlock(page, "move")).toHaveAttribute("aria-disabled", "false");
}

test("unfinished: each of two levels keeps its own program while they are left and opened again in turn, also after a later change", async ({
  page,
  server,
  recorder,
}) => {
  await arrive(page, server, { position: 2 });
  await openMap(page);
  const turned: readonly BlockType[] = ["move", "turn_right"];
  const turns = [
    { position: 1, kept: [] as readonly BlockType[], change: () => build(page, two) },
    { position: 2, kept: [], change: () => build(page, turned) },
    { position: 1, kept: two, change: () => build(page, ["move"]) },
    { position: 2, kept: turned, change: () => removeLast(page) },
    { position: 1, kept: [...two, "move" as const], change: async () => {} },
    { position: 2, kept: ["move" as const], change: async () => {} },
  ];
  for (const { position, kept, change } of turns) {
    await openLevel(page, position);
    await expectBuilding(page, kept, position === 1 ? firstStart : secondStart);
    await expect(told(page)).toHaveCount(0);
    await change();
    await toMap(page);
  }
  await expectSent(recorder, [first, second, first, second, first, second], 0);
});

// How the first player leaves the level for the other one.
const leftStates = [
  { after: "while their program is built", program: two, outcome: undefined },
  { after: "after a run of theirs failed", program: intoTheWall, outcome: "hit_wall" },
  { after: "after a success of theirs", program: way, outcome: "reached_goal" },
] as const;

for (const by of ["a recovery code from the settings", "the start screen"] as const) {
  for (const { after, program, outcome } of leftStates) {
    test(`unfinished: another player, opened by ${by} ${after}, sees an empty program and no result on the same level, and the first one finds theirs gone`, async ({
      page,
      server,
      recorder,
    }) => {
      const made = await arrive(page, server, { players: 2 });
      const [one, other] = made as [MadeProfile, MadeProfile];
      const byCode = by !== "the start screen";
      await openMap(page, 0);
      await openLevel(page, 1);
      await build(page, program);
      if (outcome !== undefined) {
        await runToEnd(page);
        const star = outcome === "reached_goal" ? "earned" : undefined;
        await expectResult(page, "explorer", outcome, "id", star);
      }

      await (byCode ? byTheCode(page, other) : byTheStartScreen(page, 1));
      await openLevel(page, 1);
      await expectBuilding(page, []);
      await expect(told(page)).toHaveCount(0);
      await build(page, ["turn_right"]);

      // The first one again: neither their own program nor the one of the other is there (GR-K2).
      await (byCode ? byTheCode(page, one) : byTheStartScreen(page, 0));
      await openLevel(page, 1);
      await expectBuilding(page, []);
      await expect(told(page)).toHaveCount(0);
      await expectSent(recorder, [first, first, first], outcome === undefined ? 0 : 1);
    });
  }
}

test("unfinished: the start screen ends the programs of every level, also for the same player again, and what is built then is kept", async ({
  page,
  server,
  recorder,
}) => {
  await arrive(page, server, { position: 2 });
  await openMap(page);
  await openLevel(page, 1);
  await build(page, two);
  await toMap(page);
  await openLevel(page, 2);
  await build(page, ["move", "turn_right"]);

  await byTheStartScreen(page, 0);
  await openLevel(page, 1);
  await expectBuilding(page, []);
  await expect(told(page)).toHaveCount(0);
  await toMap(page);
  await openLevel(page, 2);
  await expectBuilding(page, [], secondStart);
  await expect(told(page)).toHaveCount(0);
  await build(page, ["move"]);
  await toMap(page);
  await openLevel(page, 2);
  await expectBuilding(page, ["move"], secondStart);
  await expectSent(recorder, [first, second, first, second, second], 0);
});

test("unfinished: a reload leads to the start screen, and the programs of every level are gone", async ({
  page,
  server,
  recorder,
}) => {
  await arrive(page, server, { position: 2 });
  await openMap(page);
  await openLevel(page, 1);
  await build(page, two);
  await toMap(page);
  await openLevel(page, 2);
  await build(page, ["move", "turn_right"]);

  await page.reload();
  await expect(control(page, "newPlayer")).toBeVisible();
  await expectNothingStored(page);
  await openMap(page);
  await openLevel(page, 1);
  await expectBuilding(page, []);
  await toMap(page);
  await openLevel(page, 2);
  await expectBuilding(page, [], secondStart);
  await expectSent(recorder, [first, second, first, second], 0);
});

test("unfinished: after a success the level opens empty while the program is unchanged, also after a change that was taken back, and keeps a changed one, also one of as many blocks", async ({
  page,
  server,
  recorder,
}) => {
  await arrive(page, server);
  await openMap(page);
  const reopen = async (kept: readonly BlockType[]) => {
    await toMap(page);
    await openLevel(page, 1);
    await expectBuilding(page, kept);
    await expect(told(page)).toHaveCount(0);
  };
  const solve = async () => {
    await build(page, way);
    await runToEnd(page);
    await expectResult(page, "explorer", "reached_goal", "id", "earned");
  };
  // As many blocks as the way, and another one at the end.
  const changed: readonly BlockType[] = [...way.slice(0, -1), "turn_left"];
  const change = async () => {
    await removeLast(page);
    await build(page, ["turn_left"]);
  };
  const changeBack = async () => {
    await removeLast(page);
    await build(page, ["move"]);
  };

  await openLevel(page, 1);
  await solve();
  await reopen([]);

  await solve();
  await change();
  await reopen(changed);
  // Changed back on a later visit, it is the program of the success again.
  await changeBack();
  await reopen([]);

  await solve();
  await change();
  await changeBack();
  await expect.poll(() => programOnPage(page)).toBe(written(way));
  await reopen([]);
  await expectSent(recorder, [first, first, first, first, first], 3);
});

for (const { what, program, kept } of [
  { what: "a success, finds the level solved and empty", program: way, kept: [] },
  { what: "a run that fails, finds the program", program: intoTheWall, kept: intoTheWall },
]) {
  test(`unfinished: a child who leaves while the playback runs of ${what} at the next opening, and no result comes`, async ({
    page,
    server,
    recorder,
  }) => {
    await page.clock.install();
    await arrive(page, server);
    await openMap(page);
    await openLevel(page, 1);
    await build(page, program);
    await runTwoSteps(page);
    await toMap(page);
    const state = kept === program ? pictures.levelCurrent : pictures.levelSolved;
    await expect(levels(page).first()).toHaveAccessibleName(new RegExp(`^${state.id}, 1`));
    await openLevel(page, 1);
    await expectBuilding(page, kept);
    await page.clock.runFor(600_000);
    await expectBuilding(page, kept);
    await expectNothingStored(page);
    await resumeClocks();
    await expectSent(recorder, [first, first], 1);
  });
}

for (const { what, isBack, kept } of [
  {
    what: "changes the program before the answer comes finds the changed one",
    isBack: false,
    kept: [...way.slice(0, -1), "turn_left"] as readonly BlockType[],
  },
  {
    what: "changes the program and takes the change back before the answer comes finds it empty",
    isBack: true,
    kept: [] as readonly BlockType[],
  },
]) {
  test(`unfinished: a child who leaves a run that will succeed, comes back and ${what} at the next opening (held answer)`, async ({
    page,
    server,
    recorder,
  }) => {
    await arrive(page, server);
    await openMap(page);
    await openLevel(page, 1);
    await build(page, way);
    const held = await holdAnswers(page, runPath, "POST");
    await run(page).click();
    await expect.poll(() => held.count()).toBe(1);
    expect(held.bodies[0]?.outcome).toBe("reached_goal");

    await toMap(page);
    await openLevel(page, 1);
    // The success is not known to the app yet.
    await expect.poll(() => programOnPage(page)).toBe(written(way));
    await removeLast(page);
    await build(page, ["turn_left"]);
    if (isBack) {
      await removeLast(page);
      await build(page, ["move"]);
    }
    await expect(frameSign(page)).toHaveCount(1);
    await held.release();
    // The app has dealt with the answer: the sign goes. It shows nothing here.
    await expect(frameSign(page)).toHaveCount(0);
    await expectNoResult(page);
    await expectNothingStored(page);

    await toMap(page);
    await openLevel(page, 1);
    await expectBuilding(page, kept);
    await expect(told(page)).toHaveCount(0);
    await expectNothingStored(page);
    await expectSent(recorder, [first, first, first], 1);
  });
}

test("unfinished: a child who leaves before a success is answered, and opens the level after the answer has come to the map, finds it empty (held answer)", async ({
  page,
  server,
  recorder,
}) => {
  await watchAnswers(page);
  await arrive(page, server);
  await openMap(page);
  await openLevel(page, 1);
  await build(page, way);
  const held = await holdAnswers(page, runPath, "POST");
  await run(page).click();
  await expect.poll(() => held.count()).toBe(1);
  expect(held.bodies[0]?.outcome).toBe("reached_goal");
  await toMap(page);
  await held.release();
  await untilRead(page, `POST ${runPath} 200`);
  await expectNothingStored(page);
  await openLevel(page, 1);
  await expectBuilding(page, []);
  await expectNothingStored(page);
  await expectSent(recorder, [first, first], 1);
});

// The test tree with a second version of the first level of the youngest pathway.
const secondVersion = (content: LevelContent): TreePlan => ({
  ...testTree,
  explorer: [{ id: first, contents: [walls, content] }, ...testTree.explorer.slice(1)],
});
// One wall more, which leaves the way free.
const oneWallMore: LevelContent = { ...walls, walls: [...walls.walls, { x: 0, y: 4 }] };

for (const { when, program, isSolved } of [
  { when: "an unfinished program", program: two, isSolved: false },
  { when: "the program of a success", program: way, isSolved: true },
]) {
  test(`unfinished: an import that takes a block of ${when} out of the level drops it at the next opening, and that is said once`, async ({
    page,
    server,
    recorder,
  }) => {
    await arrive(page, server);
    await openMap(page);
    await openLevel(page, 1);
    await build(page, program);
    if (isSolved) {
      await runToEnd(page);
      await expectResult(page, "explorer", "reached_goal", "id", "earned");
    }
    await toMap(page);
    // Without "turn left", and with another start.
    await importLevels(server, secondVersion(few));
    await openLevel(page, 1);
    await expectBuilding(page, [], secondStart);
    await expect(told(page)).toBeVisible();
    await expectNothingStored(page);
    await toMap(page);
    await openLevel(page, 1);
    await expectBuilding(page, [], secondStart);
    await expect(told(page)).toHaveCount(0);
    await expectSent(recorder, [first, first, first], isSolved ? 1 : 0);
  });
}

test("unfinished: after a success an import that leaves the program fit keeps it for the new version, and nothing is said", async ({
  page,
  server,
  recorder,
}) => {
  await arrive(page, server);
  await openMap(page);
  await openLevel(page, 1);
  await build(page, way);
  await runToEnd(page);
  await expectResult(page, "explorer", "reached_goal", "id", "earned");
  await toMap(page);
  await importLevels(server, secondVersion(oneWallMore));
  // The success was of the version before, so the program is unfinished on this one (GR-K4).
  await openLevel(page, 1);
  await expectBuilding(page, way);
  await expect(told(page)).toHaveCount(0);
  await toMap(page);
  await openLevel(page, 1);
  await expectBuilding(page, way);
  await expectNothingStored(page);
  await expectSent(recorder, [first, first, first], 1);
});

test("unfinished: an import that takes nesting away from the level drops a nested program at the next opening, and that is said", async ({
  page,
  server,
  recorder,
}) => {
  const { id } = testLevels.builderNested;
  await arrive(page, server, { pathway: "builder", position: 9 });
  await openMap(page, 0, "builder");
  await openLevel(page, 9);
  await build(page, ["repeat", "repeat", "move"]);
  const repeat = `${blockNames.repeat.id} 2`;
  const built = `${repeat}[${repeat}[${blockNames.move.id} |]]`;
  await expect.poll(() => programOnPage(page)).toBe(built);
  await toMap(page);
  await importLevels(server, {
    ...testTree,
    builder: [...testTree.builder.slice(0, 8), { id, contents: [nested, repeating] }],
  });
  await openLevel(page, 9);
  await expect.poll(() => programOnPage(page)).toBe("|");
  await expect(told(page)).toBeVisible();
  await expectNothingStored(page);
  await expectSent(recorder, [id, id], 0);
});

// Where the child is when the browser's Back button is used.
const beforeBack = [
  { where: "while the program is built", program: two, isKept: true, step: "build" },
  { where: "while a run that fails plays", program: intoTheWall, isKept: true, step: "play" },
  { where: "with the result of a failed run", program: intoTheWall, isKept: true, step: "end" },
  { where: "while a run that succeeds plays", program: way, isKept: false, step: "play" },
  { where: "with a success shown", program: way, isKept: false, step: "end" },
] as const;

for (const isCached of [true, false]) {
  for (const { where, program, isKept, step } of beforeBack) {
    const comesBack = isCached
      ? `from the page cache the level is read again${isKept ? " with its program" : " empty, because it was solved"}, with no result and no playback`
      : "without the page cache the start screen is shown and the program is gone";
    test(`unfinished: Back leaves the app ${where}, and on coming back ${comesBack}, and no run is sent`, async ({
      page: plain,
      recorder: plainRecorder,
      cached,
      server,
    }) => {
      const { page, recorder } = isCached ? cached : { page: plain, recorder: plainRecorder };
      await page.emulateMedia({ reducedMotion: "reduce" });
      await watchShowing(page);
      await page.clock.install();
      await page.goto("/healthz");
      await arrive(page, server);
      await openMap(page);
      await openLevel(page, 1);
      await build(page, program);
      if (step === "play") {
        await runTwoSteps(page);
      } else if (step === "end") {
        await runToEnd(page);
        await expectResult(
          page,
          "explorer",
          program === way ? "reached_goal" : "hit_wall",
          "id",
          program === way ? "earned" : undefined,
        );
      }
      const runs = step === "build" ? 0 : 1;
      await expectNothingStored(page);
      await stopClock(page);

      await leaveByBack(page);
      await comeBack(page);
      if (isCached) {
        await expect(board(page)).toBeVisible();
      } else {
        await expect(control(page, "newPlayer")).toBeVisible();
      }
      // Both witnesses: the page came out of the cache, or it did not.
      expect(await shownAgain(page)).toEqual({ persisted: isCached, windowKept: isCached });
      await expectNothingStored(page);
      if (!isCached) {
        await openMap(page);
        await openLevel(page, 1);
      }
      const kept = isCached && isKept ? program : [];
      await expectBuilding(page, kept);
      await expect(told(page)).toHaveCount(0);
      // However long the child waits, nothing plays on and nothing is sent.
      await page.clock.runFor(600_000);
      await expectBuilding(page, kept);
      await expectNothingStored(page);
      await resumeClocks();
      await expectSent(recorder, [first, first], runs);
    });
  }
}

test("unfinished: Back leaves the app while a run waits, and on coming back from the page cache the level is read again with its program, the answer of that run shows nothing and no run is sent (held answer)", async ({
  cached,
  server,
}) => {
  const { page, recorder } = cached;
  await page.emulateMedia({ reducedMotion: "reduce" });
  await watchShowing(page);
  await page.goto("/healthz");
  await arrive(page, server);
  await openMap(page);
  await openLevel(page, 1);
  await build(page, way);
  const held = await holdAnswers(page, runPath, "POST");
  await run(page).click();
  await expect.poll(() => held.count()).toBe(1);
  expect(held.bodies[0]?.outcome).toBe("reached_goal");

  await leaveByBack(page);
  await comeBack(page);
  await expect(board(page)).toBeVisible();
  expect(await shownAgain(page)).toEqual({ persisted: true, windowKept: true });
  await expect.poll(() => programOnPage(page)).toBe(written(way));
  await expect(frameSign(page)).toHaveCount(1);
  await expectNoResult(page);
  await expectNothingStored(page);

  // The app has dealt with the answer: the sign goes. It shows nothing here, and it counts.
  await held.release();
  await expect(frameSign(page)).toHaveCount(0);
  await expectNoResult(page);
  await rests(page, "run", false);
  await expectNothingStored(page);
  await toMap(page);
  await openLevel(page, 1);
  await expectBuilding(page, []);
  await expectSent(recorder, [first, first, first], 1);
});

test("unfinished: one tap on the way back leads to the map without a question while the program is built, while a run waits, plays or is held, after each failure and after a success", async ({
  page,
  server,
  recorder,
}) => {
  await page.clock.install();
  await watchAnswers(page);
  await arrive(page, server);
  await openMap(page);
  await openLevel(page, 1);
  let openings = 1;
  const leaveAndOpen = async (kept: readonly BlockType[]) => {
    await toMap(page);
    await openLevel(page, 1);
    openings += 1;
    await expectBuilding(page, kept);
    await expect(told(page)).toHaveCount(0);
  };

  // Building.
  await build(page, ["move"]);
  await leaveAndOpen(["move"]);

  // Waiting. The answer comes to the map.
  const held = await holdAnswers(page, runPath, "POST");
  await run(page).click();
  await expect.poll(() => held.count()).toBe(1);
  await expect(frameSign(page)).toHaveCount(1);
  await toMap(page);
  await held.release();
  await untilRead(page, `POST ${runPath} 200`);
  await page.unroute(`**${runPath}`);
  await openLevel(page, 1);
  openings += 1;
  await expectBuilding(page, ["move"]);

  // Playing.
  await stopClock(page);
  await run(page).click();
  await rests(page, "skip", false);
  await rests(page, "pause", false);
  await expectNoResult(page);
  await leaveAndOpen(["move"]);

  // Held.
  await run(page).click();
  await rests(page, "pause", false);
  await runControl(page, "pause").click();
  await expect(runControl(page, "goOn")).toHaveAttribute("aria-disabled", "false");
  await expectNoResult(page);
  await leaveAndOpen(["move"]);

  // Each failure that this level can have, and the success.
  const ends = [
    { program: ["move"], outcome: "ended_short" },
    { program: intoTheWall, outcome: "hit_wall" },
    { program: ["turn_left", "move"], outcome: "left_grid" },
    { program: way, outcome: "reached_goal" },
  ] as const;
  for (const { program, outcome } of ends) {
    await empty(page);
    await build(page, program);
    await runToEnd(page);
    const star = outcome === "reached_goal" ? "earned" : undefined;
    await expectResult(page, "explorer", outcome, "id", star);
    await leaveAndOpen(outcome === "reached_goal" ? [] : program);
  }
  await resumeClocks();
  await expectSent(recorder, Array<string>(openings).fill(first), 7);
});

test("unfinished: one tap on the way back leads to the map also after too many steps, and the nested program is there again", async ({
  page,
  server,
  recorder,
}) => {
  const { id } = testLevels.builderNested;
  await arrive(page, server, { pathway: "builder", position: 9 });
  await openMap(page, 0, "builder");
  await openLevel(page, 9);
  await build(page, ["repeat", "repeat", "turn_left", "turn_left", "turn_left"]);
  const more = page.getByRole("button", { name: editorPictures.more.id, exact: true });
  for (const at of [0, 1]) {
    await programBlocks(page).nth(at).click();
    for (let count = 2; count < 9; count += 1) {
      await more.click();
    }
  }
  const repeat = `${blockNames.repeat.id} 9`;
  const turns = Array<string>(3).fill(blockNames.turn_left.id).join(" ");
  // Without the mark of the chosen block and without the place, which are not kept.
  const program = async () => (await programOnPage(page)).replace(/\*| \|/g, "").replace("|", "");
  await expect.poll(program).toBe(`${repeat}[${repeat}[${turns}]]`);
  await runToEnd(page);
  await expectResult(page, "builder", "step_limit");
  await toMap(page);
  await expectNothingStored(page);
  await openLevel(page, 9);
  await expect.poll(program).toBe(`${repeat}[${repeat}[${turns}]]`);
  await expectNoResult(page);
  await rests(page, "run", false);
  await expectNothingStored(page);
  await expectSent(recorder, [id, id], 1);
});
