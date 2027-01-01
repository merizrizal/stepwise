// Child safety and secrecy (WR-C2, WR-A7 to WR-A9, INV-2, INV-4, INV-5): one session through every
// screen of the app, on the build in Chrome with a real Stepwise server, in which every request,
// answer, console line, page, history entry and storage value is searched by support/capture.ts for
// what may not be there. Other tests here plant faults on made-up pages, so that the same search is
// seen to find them.
//
// The screens come from navigation.ts and the ways to them from support/visit-screens.ts, so a
// screen that has no way here fails the session.
//
// The IDs and codes of the session are real ones of temporary databases. Nothing here prints one: a
// finding names kinds and places, and a test waits for a screen without a locator assertion, because
// a failed one writes the page, and so perhaps a code, into a file.
//
// Where an answer is not the server's own, a comment beside it says "replaced" or "lost".
//
// Not proven here: other browsers and devices, and what capture.ts says that it does not see.

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Browser, BrowserContext, Page } from "@playwright/test";
import { screenNames } from "../src/app/navigation.ts";
import { translations } from "../src/translations.ts";
import {
  type Capture,
  type HeldCall,
  type Screen,
  type Searched,
  startCapture,
} from "./support/capture.ts";
import { recoverPath, typeCode } from "./support/codes.ts";
import { holdAnswers } from "./support/held.ts";
import {
  importLevels,
  type LevelContent,
  listLevels,
  numberedLevels,
  runLevel,
  solveBefore,
  type TreeLevel,
  type TreePlan,
  testLevels,
  testTree,
  writeTree,
} from "./support/levels.ts";
import { listOf, type MadeProfile, makeProfiles, openWithList } from "./support/profiles.ts";
import { test as base, expect, type StepwiseServer, startServer } from "./support/server.ts";
import { test as pageTest, type Recorder, record } from "./support/test.ts";
import {
  anyLevel,
  board,
  card,
  choice,
  control,
  counter,
  expectNoResult,
  expectResult,
  levelList,
  marksIn,
  me,
  newCode,
  openStored,
  paletteBlock,
  prepare,
  programBlocks,
  programOnPage,
  recipes,
  resultArea,
  runControl,
  text,
} from "./support/visit-screens.ts";

const dist = fileURLToPath(new URL("../dist", import.meta.url));
const players = "/api/v1/players";
const { errors, cards: cardWords, codes, deletion, languages: ownNames } = translations;
const { blockNames, editorPictures, levelRefusals } = translations;
const runPath = "/api/v1/runs";

type Value = () => string;

// As the shared recorder, which runs for each test without being named, but it tells the kind of a
// finding only: an address or the text of an error could hold an ID here.
// The first server of a session has a tree with several levels, so that the map shows a level that
// is locked.
const sessionTree = {
  explorer: numberedLevels("explorer", 3),
  builder: numberedLevels("builder", 1),
};

const test = base.extend({
  server: async ({ place }, use) => {
    const server = await startServer(place, { levels: writeTree(sessionTree) });
    await use(server);
    await server.stop();
  },
  recorder: async ({ context, origin }, use) => {
    const recorder = await record(context, origin);
    await use(recorder);
    const kinds = (await recorder.findings()).map((one) => one.split(":")[0]);
    expect(kinds, "what no page may do").toEqual([]);
  },
});

const answerTo = (page: Page, method: string, path: string) =>
  page.waitForResponse(
    (answer) => answer.request().method() === method && new URL(answer.url()).pathname === path,
  );

// A failed test writes a page into a file, and a page can show a code. So every page is left before
// its context closes, after what it has to report has come.
async function empty(pages: readonly Page[]): Promise<void> {
  for (const page of pages) {
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve)));
    await page.goto("about:blank");
  }
}

// This runs also when a test has run out of time, and reaches the pages of every context.
test.afterEach(async ({ browser }) => {
  await empty(browser.contexts().flatMap((context) => context.pages()));
});

interface Lived {
  // The player whom the first device created and the second one recovered and deleted.
  readonly first: Value;
  readonly creationCode: Value;
  // The code of "show code", which the second device typed.
  readonly shownCode: Value;
}

// A code that no player has, typed wrong on purpose.
const wrongCode = () => "Z9Y8X7";

// A creation, a language save, a new code, a wrong code, a recovery on a second device, failed calls
// and a delete, as a child would do them, on two devices.
async function liveThrough(
  capture: Capture,
  one: BrowserContext,
  other: BrowserContext,
): Promise<Lived> {
  // The first device.
  const page = await one.newPage();
  const taken = (screen: Screen, state: string) => capture.snapshot(page, screen, state);
  await page.goto("/");
  await control(page, "play").waitFor();
  await taken("start", "first visit");

  // A creation whose answer is lost: the server makes the player, and the page never hears of it.
  await page.route(`**${players}`, async (route) => {
    const answer = await (await route.fetch()).json();
    capture.secret("id", () => answer.player_id);
    capture.secret(
      "code",
      () => answer.recovery_code,
      () => answer.player_id,
    );
    await route.abort("failed");
  });
  await control(page, "play").click();
  await text(page, errors.general.id).waitFor();
  await taken("start", "after a lost creation");
  await page.unroute(`**${players}`);

  const creation = answerTo(page, "POST", players);
  await control(page, "play").click();
  const created = await (await creation).json();
  const first = () => created.player_id as string;
  capture.player(one, first);
  await choice(page).waitFor();
  await taken("pathway", "after the creation");

  await choice(page).click();
  const levels = page.locator("ol").getByRole("button");
  await levels.nth(2).waitFor();
  await taken("map", "levels");
  await levels.nth(0).click();
  await board(page).waitFor();
  await taken("level", "the board");
  await control(page, "back").click();
  await levels.nth(2).click();
  await text(page, translations.map.locked.id).waitFor();
  await taken("map", "a locked level");

  await control(page, "settings").click();
  await control(page, "showCode").waitFor();
  await taken("settings", "opened");
  for (const [shown, chosen] of [
    ["id", "en"],
    ["en", "id"],
  ] as const) {
    const saved = answerTo(page, "PATCH", me);
    await page.getByRole("button", { name: ownNames[chosen][shown], exact: true }).click();
    await saved;
  }

  await control(page, "showCode").click();
  await control(page, "confirm").waitFor();
  await taken("show-code", "the warning");
  const making = answerTo(page, "POST", newCode);
  await control(page, "confirm").click();
  const made = await (await making).json();
  const shownCode = () => made.recovery_code as string;
  await marksIn("id").code(page).waitFor();
  await taken("code", "the new code");
  await control(page, "back").click();
  await control(page, "showCode").waitFor();
  await taken("settings", "after the code was left");

  await control(page, "enterCode").click();
  await control(page, "send").waitFor();
  await taken("code-entry", "empty, from the settings");
  await typeCode(page, wrongCode);
  await taken("code-entry", "a wrong code typed");
  // The server's own refusal, 404.
  const refused = answerTo(page, "POST", recoverPath);
  await control(page, "send").click();
  expect((await refused).status()).toBe(404);
  await text(page, errors.recoveryFailed.id).waitFor();
  await taken("code-entry", "a code that did not work");
  capture.player(one, undefined, [first]);
  await control(page, "home").click();
  await control(page, "newPlayer").waitFor();
  await taken("start", "one player");

  // The second device, on which the code is typed.
  const second = await other.newPage();
  const seen = (screen: Screen, state: string) => capture.snapshot(second, screen, state);
  await second.goto("/");
  await control(second, "play").waitFor();
  await seen("start", "first visit on the second device");
  await control(second, "enterCode").click();
  await control(second, "send").waitFor();
  await seen("code-entry", "empty, on the second device");
  capture.player(other, first);
  await typeCode(second, shownCode);
  await seen("code-entry", "the new code typed");
  await control(second, "send").click();
  await choice(second).waitFor();
  await seen("pathway", "after the recovery");

  // A replaced 500.
  const levelLists = "**/api/v1/pathways/*/levels";
  await second.route(levelLists, (route) => route.fulfill({ status: 500 }));
  await choice(second).click();
  await control(second, "tryAgain").waitFor();
  await seen("map", "the levels not read");
  await second.unroute(levelLists);
  await control(second, "tryAgain").click();
  await second.locator("ol").getByRole("button").first().waitFor();

  // A new code whose answer is lost: it is made, and no screen may show it.
  await control(second, "settings").click();
  await control(second, "showCode").click();
  await second.route(`**${newCode}`, async (route) => {
    const answer = await (await route.fetch()).json();
    capture.secret("code", () => answer.recovery_code, first);
    await route.abort("failed");
  });
  await control(second, "confirm").click();
  await text(second, codes.lost.id).waitFor();
  await seen("show-code", "after a lost answer");
  await second.unroute(`**${newCode}`);
  await control(second, "back").click();

  // A replaced 500 for the delete, and then the delete itself.
  await control(second, "deletePlayer").click();
  await control(second, "confirm").waitFor();
  await seen("deletion", "the question");
  await second.route(`**${me}`, (route) =>
    route.request().method() === "DELETE" ? route.fulfill({ status: 500 }) : route.fallback(),
  );
  await control(second, "confirm").click();
  await text(second, deletion.notKnown.id).waitFor();
  await seen("deletion", "not known whether deleted");
  await second.unroute(`**${me}`);
  await control(second, "confirm").click();
  await control(second, "play").waitFor();
  await seen("start", "after the last player was deleted");

  // Back on the first device: the server's own 401 for the card.
  await page.reload();
  const marked = page.getByRole("button", {
    name: new RegExp(translations.pictures.removeCard.id),
  });
  await marked.waitFor();
  await taken("start", "a card of a deleted player");
  await marked.click();
  await text(page, cardWords.removeUnknown.id).waitFor();
  await taken("card-removal", "the question");
  await control(page, "confirm").click();
  await control(page, "play").waitFor();
  await taken("start", "after the card was taken away");

  return { first, creationCode: () => created.recovery_code as string, shownCode };
}

interface Toured {
  // How many ways to screens were taken.
  readonly ways: number;
  // The players whose IDs the browser stored.
  readonly stored: readonly Value[];
  // The codes that code entry showed, and those that the code screen showed.
  readonly typed: readonly Value[];
  readonly shown: readonly Value[];
}

// Every way of visit-screens.ts to every screen of the list, each with players of its own.
async function tourScreens(
  capture: Capture,
  context: BrowserContext,
  server: StepwiseServer,
  recorder: Recorder,
): Promise<Toured> {
  let ways = 0;
  const stored: Value[] = [];
  const typed: Value[] = [];
  const shown: Value[] = [];
  for (const screen of screenNames) {
    for (const recipe of recipes[screen]) {
      ways += 1;
      const page = await context.newPage();
      const parts = await prepare(recipe, { page, recorder }, server);
      for (const made of parts.made) {
        capture.secret("id", () => made.id());
        capture.secret(
          "code",
          () => made.code(),
          () => made.id(),
        );
      }
      const own = parts.made.slice(0, recipe.stored).map((made) => () => made.id());
      // On these two screens no player is open.
      const isOpen = recipe.hasPlayer && screen !== "card-removal" && screen !== "not-saved";
      capture.player(context, isOpen ? own[0] : undefined, own);
      stored.push(...own);

      // A damaged or a newer list is put there by the test itself.
      if (recipe.list !== undefined) {
        capture.storedByTest(parts.list);
      }
      await openStored(page, "id", parts.list);
      const making = screen === "code" ? answerTo(page, "POST", newCode) : undefined;
      await recipe.reach(parts);
      await marksIn("id")[screen](page).waitFor();
      const from = recipe.from === undefined ? "tour" : `tour, from ${recipe.from}`;
      await capture.snapshot(page, screen, from);

      if (making !== undefined) {
        const made = await (await making).json();
        shown.push(() => made.recovery_code as string);
        await control(page, "back").click();
        await control(page, "showCode").waitFor();
        await capture.snapshot(page, "settings", `${from}, after the code was left`);
      }
      if (screen === "code-entry") {
        const last = parts.made.at(-1) as MadeProfile;
        await typeCode(page, last.code);
        typed.push(() => last.code());
        await capture.snapshot(page, screen, `${from}, a code typed`);
        await control(page, "back").click();
        const to = recipe.hasPlayer ? "settings" : "start";
        await marksIn("id")[to](page).waitFor();
        await capture.snapshot(page, to, `${from}, after code entry was left`);
      }
      await capture.settle();
      // The next page must not read the players of this one.
      await page.evaluate(() => window.localStorage.clear());
      await page.close();
    }
  }
  return { ways, stored, typed, shown };
}

test("child safety: a session through every screen, with a creation, a recovery, a new code, failed calls and a delete, has no ID and no code outside their places, no field, link, cookie or other origin, and no solution, some answers replaced or lost", async ({
  browser,
  context,
  place,
  server,
  recorder,
}) => {
  test.setTimeout(120_000);
  const capture = startCapture(server.origin);
  await capture.watch(context);
  const other = await browser.newContext({ baseURL: server.origin });
  let tour: StepwiseServer | undefined;
  try {
    await capture.watch(other);
    const lived = await liveThrough(capture, context, other);

    // A server of its own for the tour, so that the limit of creations is full again.
    await server.stop();
    tour = await startServer(place);
    const toured = await tourScreens(capture, context, tour, recorder);
    expect(toured.ways).toBe(screenNames.flatMap((screen) => recipes[screen]).length);

    capture.readBuild(dist);
    const searched = await capture.search();
    expect(searched.findings, "what may not be there").toEqual([]);

    // The search would find nothing in a capture that is empty.
    expect(searched.screens).toEqual([...screenNames].sort());
    for (const [name, number] of Object.entries(searched.numbers)) {
      expect(number, name).toBeGreaterThan(0);
    }
    expect(capture.countRequests(context)).toBe(recorder.requests.length);
    expect(capture.countRequests(other)).toBeGreaterThan(0);
    test.info().annotations.push({
      type: "searched",
      description: JSON.stringify({ ...searched.numbers, ...searched.browserLines }),
    });
    // The errors of the session really came: the server's own 401 and 404, a replaced 500 and a lost
    // answer each made Chrome write its line, and no other line was written.
    const written = Object.keys(searched.browserLines).join("\n");
    for (const cause of ["status of 401", "status of 404", "status of 500", "net::ERR_FAILED"]) {
      expect(written).toContain(cause);
    }

    // And each value was found where it may be.
    const { first, creationCode, shownCode } = lived;
    const all = (values: readonly Value[], wanted: (value: Value) => boolean) =>
      values.length > 0 && values.every(wanted);
    const found = searched.isFound;
    expect({
      "the ID in the header of its calls": found("id", first, "header"),
      "the ID in the answer of the creation": found("id", first, "answer of the creation"),
      "the ID in the answer of the recovery": found("id", first, "answer of the recovery"),
      "the ID in the stored list": found("id", first, "stored list"),
      "the code of the creation in its answer": found(
        "code",
        creationCode,
        "answer of the creation",
      ),
      "the new code in its answer": found("code", shownCode, "answer of the new code"),
      "the new code on the code screen": found("code", shownCode, "code screen"),
      "the new code on code entry": found("code", shownCode, "code entry"),
      "the new code in the request of the recovery": found(
        "code",
        shownCode,
        "request of the recovery",
      ),
      "the wrong code on code entry": found("code", wrongCode, "code entry"),
      "the wrong code in the request of the recovery": found(
        "code",
        wrongCode,
        "request of the recovery",
      ),
      "each stored ID of the tour in a header": all(toured.stored, (id) =>
        found("id", id, "header"),
      ),
      "each stored ID of the tour in the stored list": all(toured.stored, (id) =>
        found("id", id, "stored list"),
      ),
      "each new code of the tour on the code screen": all(toured.shown, (code) =>
        found("code", code, "code screen"),
      ),
      "each typed code of the tour on code entry": all(toured.typed, (code) =>
        found("code", code, "code entry"),
      ),
    }).toEqual({
      "the ID in the header of its calls": true,
      "the ID in the answer of the creation": true,
      "the ID in the answer of the recovery": true,
      "the ID in the stored list": true,
      "the code of the creation in its answer": true,
      "the new code in its answer": true,
      "the new code on the code screen": true,
      "the new code on code entry": true,
      "the new code in the request of the recovery": true,
      "the wrong code on code entry": true,
      "the wrong code in the request of the recovery": true,
      "each stored ID of the tour in a header": true,
      "each stored ID of the tour in the stored list": true,
      "each new code of the tour on the code screen": true,
      "each typed code of the tour on code entry": true,
    });
  } finally {
    await empty(other.pages());
    await other.close();
    await tour?.stop();
  }
});

// The levels of the play session: the test levels, with a level of the older pathway that has no
// star target at the second place.
const playTree = {
  explorer: testTree.explorer,
  builder: [
    { id: "builder-1" },
    { id: "builder-2", hasStarTarget: false },
    ...testTree.builder.slice(2),
  ],
} satisfies TreePlan;

// Later trees for the refusals that the server gives of itself. The first level of the youngest
// pathway gets a second version that takes nine blocks, and then a third one.
const [walls] = testLevels.wallsAndTurns.contents as readonly [LevelContent];
const secondWalls: LevelContent = { ...walls, maxBlocks: 9 };
const thirdWalls: LevelContent = { ...secondWalls, starTarget: 9 };
const wallsUpTo = (...later: LevelContent[]): TreeLevel => ({
  id: testLevels.wallsAndTurns.id,
  contents: [walls, ...later],
});
const inFront: TreeLevel = { id: "explorer-1" };
const withExplorer = (
  explorer: readonly TreeLevel[],
  retired: readonly TreeLevel[] = [],
): TreePlan => ({ ...playTree, explorer, retired: { explorer: retired } });
const behindWalls = testTree.explorer.slice(1);
const laterTrees = {
  changed: withExplorer([wallsUpTo(secondWalls), ...behindWalls]),
  changedAgain: withExplorer([wallsUpTo(secondWalls, thirdWalls), ...behindWalls]),
  // A level that nobody has solved comes before the second one, which locks it.
  locking: withExplorer([wallsUpTo(secondWalls, thirdWalls), inFront, ...behindWalls]),
  retiringOne: withExplorer([wallsUpTo(secondWalls, thirdWalls), ...behindWalls], [inFront]),
  // The first level goes too. One level more keeps the level with "repeat" at its place.
  retiringTwo: withExplorer(
    [
      testLevels.fewBlocks,
      testLevels.noStarTarget,
      ...numberedLevels("explorer", 9).slice(3),
      testLevels.explorerRepeat,
    ],
    [inFront, wallsUpTo(secondWalls, thirdWalls)],
  ),
};

type PlayPathway = "explorer" | "builder";
type Move = "move" | "turn_left" | "turn_right";
type Outcome = "reached_goal" | "hit_wall" | "left_grid" | "ended_short" | "step_limit";

const times = <T>(count: number, one: T): T[] => Array.from({ length: count }, () => one);
const typesOf = (blocks: readonly { readonly type: string }[] | undefined): Move[] =>
  (blocks ?? []).map(({ type }) => type as Move);

const levelButtons = (page: Page) => page.locator("ol").getByRole("button");
const message = (page: Page) => page.getByRole("status").nth(1);
// The answer of the editor to a tap that the level refused.
// It stands beside the counter.
const editorAnswer = (page: Page) => page.locator("main span[translate='no'] + output img");
const editorControl = (page: Page, name: "remove" | "more") =>
  page.getByRole("button", { name: editorPictures[name].id, exact: true });
const wayOn = (page: Page, name: "playAgain" | "nextLevel") =>
  page.getByRole("button", { name: translations.resultPictures[name].id, exact: true });
const resultPicture = (page: Page) => resultArea(page).locator("img").first();
// The block of the step on the board. There is none before the first step of a playback.
const runningStep = (page: Page) => page.locator("main li[aria-current='step']");

async function openLevel(page: Page, position: number): Promise<void> {
  await levelButtons(page)
    .nth(position - 1)
    .click();
  await board(page).waitFor();
}

// Leaves the level for the map and opens one from there, as a new visit.
async function reopen(page: Page, position: number): Promise<void> {
  await control(page, "back").click();
  await openLevel(page, position);
}

async function build(page: Page, blocks: readonly (Move | "repeat")[]): Promise<void> {
  for (const block of blocks) {
    await paletteBlock(page, block).click();
  }
}

// Takes every block away. A repeat leaves what it holds, which is taken after it.
async function clear(page: Page): Promise<void> {
  while ((await programBlocks(page).count()) > 0) {
    await programBlocks(page).first().click();
    await editorControl(page, "remove").click();
  }
}

// A tap on Run, and then to the end of its playback by a tap. The tap on "skip" does nothing once
// there is nothing left to skip, so it is repeated until the result stands.
async function runToEnd(page: Page): Promise<void> {
  const answered = page.waitForResponse((one) => new URL(one.url()).pathname === runPath);
  await runControl(page, "run").click();
  await answered;
  await expect(async () => {
    await runControl(page, "skip").click({ force: true });
    await expect(resultPicture(page)).toBeVisible({ timeout: 200 });
  }).toPass();
}

// The next run of the page gets this answer in place of the server's.
async function replaceRun(
  page: Page,
  status: number,
  body: object | undefined,
  headers: Record<string, string> = {},
): Promise<void> {
  await page.route(
    `**${runPath}`,
    (route) =>
      route.fulfill({
        status,
        headers,
        ...(body === undefined ? {} : { json: body }),
      }),
    { times: 1 },
  );
}

const refusalOf = (code: string, more: object = {}) => ({ error: { code, ...more } });

interface Playing {
  readonly page: Page;
  // A picture of the level screen as it is now.
  taken(state: string, held?: HeldCall): Promise<void>;
}

// The states of one level that both pathways have: a level read that is held or fails,
// the refusal of the longest program, a chosen block, a playback, runs that wait, every outcome of a
// run, and every success with its list read, held and lost. The level is solved at the end, and the
// level behind it is open.
async function playFirstLevel(
  { page, taken }: Playing,
  pathway: PlayPathway,
  programs: {
    readonly hitWall: readonly Move[];
    readonly way: readonly Move[];
    readonly longer: readonly Move[];
  },
): Promise<void> {
  const reading = await holdAnswers(page, anyLevel, "GET", undefined, 1);
  await levelButtons(page).first().click();
  await expect.poll(() => reading.count()).toBe(1);
  await taken("the level is being read", "level");
  await reading.release();
  await board(page).waitFor();
  await taken("the board");

  await control(page, "back").click();
  // A replaced 500.
  await page.route(`**${anyLevel}`, (route) => route.fulfill({ status: 500 }), { times: 1 });
  await levelButtons(page).first().click();
  await control(page, "tryAgain").waitFor();
  await taken("the level could not be read");
  await control(page, "tryAgain").click();
  await board(page).waitFor();

  await build(page, times(13, "move"));
  await expect(editorAnswer(page)).toHaveCount(1);
  await taken("a program that is too long was refused");
  await clear(page);
  await build(page, programs.hitWall);
  await programBlocks(page).first().click();
  await taken("a chosen block");
  await runToEnd(page);
  await expectResult(page, pathway, "hit_wall");
  await taken("the hint of a wall");
  await programBlocks(page).first().click();
  await editorControl(page, "remove").click();
  await expectNoResult(page);
  await taken("changed after a hint");

  const failures: readonly [Outcome, readonly Move[], string][] = [
    ["ended_short", [], "an empty program"],
    ["left_grid", ["turn_left", "move"], "the hint of the edge"],
    ["ended_short", ["move"], "the hint of a short way"],
  ];
  for (const [outcome, program, state] of failures) {
    await clear(page);
    await build(page, program);
    await runToEnd(page);
    await expectResult(page, pathway, outcome);
    await taken(state);
  }

  // A run whose answer is on its way, and then its playback: running, held and held at the start.
  await clear(page);
  await build(page, times(12, "turn_left"));
  const run = await holdAnswers(page, runPath, "POST", undefined, 1);
  await runControl(page, "run").click();
  await expect.poll(() => run.count()).toBe(1);
  await taken("a run waits", "run");
  await run.release();
  await expect(runControl(page, "pause")).toHaveAttribute("aria-disabled", "false");
  await taken("a playback runs");
  await runningStep(page).waitFor();
  await runControl(page, "pause").click();
  await runControl(page, "goOn").waitFor();
  await taken("a playback is held");
  await runControl(page, "backToStart").click();
  await taken("a playback is held at the start");
  await runControl(page, "skip").click();
  await expectResult(page, pathway, "ended_short");

  // The child leaves while a run waits, and comes back.
  await clear(page);
  await build(page, ["move"]);
  const earlier = await holdAnswers(page, runPath, "POST", undefined, 1);
  await runControl(page, "run").click();
  await expect.poll(() => earlier.count()).toBe(1);
  await reopen(page, 1);
  await expect(runControl(page, "run")).toHaveAttribute("aria-disabled", "true");
  await taken("Run waits for a run of an earlier visit", "run");
  await earlier.release();
  await expect(runControl(page, "run")).toHaveAttribute("aria-disabled", "false");

  await clear(page);
  await build(page, programs.way);
  await runToEnd(page);
  await expectResult(page, pathway, "reached_goal", "id", "earned");
  await wayOn(page, "nextLevel").waitFor();
  await taken("a success with a star");
  await wayOn(page, "playAgain").click();
  await clear(page);
  await build(page, programs.longer);
  await runToEnd(page);
  await expectResult(page, pathway, "reached_goal", "id", "empty");
  await wayOn(page, "nextLevel").waitFor();
  await taken("a success with an empty star");

  const list = levelList.replace("explorer", pathway);
  await wayOn(page, "playAgain").click();
  const held = await holdAnswers(page, list, "GET", undefined, 1);
  await runToEnd(page);
  await expect.poll(() => held.count()).toBe(1);
  await taken("a success while the list is read", "levels");
  await held.release();
  await wayOn(page, "nextLevel").waitFor();
  await wayOn(page, "playAgain").click();
  // A lost answer.
  await page.route(`**${list}`, (route) => route.abort("failed"), { times: 1 });
  await runToEnd(page);
  await expect(page.locator("main div[tabindex='-1'] + div")).toBeEmpty();
  await taken("a success whose list was lost");
  await wayOn(page, "playAgain").click();
  await runToEnd(page);
  await wayOn(page, "nextLevel").click();
  await board(page).waitFor();
  await taken("the next level");
}

// Each answer that stops a run, replaced or lost, on the level at this place, each in a visit of
// its own. The wait comes last, because it holds on the whole page; the page is loaded anew after
// it, which ends the wait.
async function refuseRuns({ page, taken }: Playing, position: number): Promise<void> {
  const ready = async () => {
    await reopen(page, position);
    if ((await programBlocks(page).count()) === 0) {
      await build(page, ["move"]);
    }
  };
  const answers = [
    ["a refused run", 422, refusalOf("invalid_program", { details: [] }), errors.general],
    ["a run that the server failed", 500, undefined, errors.general],
    [
      "a run of an older version",
      409,
      refusalOf("level_version_outdated"),
      levelRefusals.levelChanged,
    ],
    ["a run of a level that is gone", 404, refusalOf("unknown_level"), levelRefusals.levelGone],
    ["a run of a locked level", 403, refusalOf("level_locked"), levelRefusals.levelLocked],
  ] as const;
  for (const [state, status, body, words] of answers) {
    await ready();
    await replaceRun(page, status, body);
    await runControl(page, "run").click();
    await expect(message(page)).toHaveText(words.id);
    await taken(state);
  }
  await ready();
  await page.route(`**${runPath}`, (route) => route.abort("failed"), { times: 1 });
  await runControl(page, "run").click();
  await expect(message(page)).toHaveText(errors.general.id);
  await taken("a lost run");

  await ready();
  const wait = refusalOf("rate_limited", { limit: "run_player" });
  await replaceRun(page, 429, wait, { "Retry-After": "600" });
  await runControl(page, "run").click();
  await expect(message(page)).toHaveText(errors.rateLimited.id);
  await taken("a run over the limit");
  await reopen(page, position);
  await expect(runControl(page, "run")).toHaveAttribute("aria-disabled", "true");
  await taken("Run waits after a limit in a new visit");
}

test("child safety: in both pathways programs are built and run, with their playbacks, hints, successes, next levels and refusals, and a second player opens the same level, with no ID outside its places, no program or result in the storage, the address or the history, and no answer with another member, some answers replaced, held or lost", async ({
  context,
  place,
  server,
  recorder,
}) => {
  // Measured at about half a minute; the usual limit of a test is too short for it.
  test.setTimeout(120_000);
  // A server of its own, with the levels of the play screen, in the place of the session tree.
  await server.stop();
  const play = await startServer(place, { levels: writeTree(playTree) });
  try {
    const capture = startCapture(play.origin);
    await capture.watch(context);
    const page = await context.newPage();
    await page.emulateMedia({ reducedMotion: "reduce" });

    // The first player, the second one, and two who have come far in one pathway each.
    const made = await makeProfiles(play, "id", "id", "id", "id");
    const [first, second, builder, explorer] = made as [
      MadeProfile,
      MadeProfile,
      MadeProfile,
      MadeProfile,
    ];
    for (const one of made) {
      capture.secret("id", () => one.id());
      capture.secret(
        "code",
        () => one.code(),
        () => one.id(),
      );
    }
    const stored = made.map((one) => () => one.id());
    await solveBefore(play, builder.id(), playTree, "builder", 9);
    await solveBefore(play, explorer.id(), playTree, "explorer", 9);

    // Who sends a run now: each run that the page sends is counted.
    let who: "explorer" | "builder" | "second player" = "explorer";
    const runs = { explorer: 0, builder: 0, "second player": 0 };
    context.on("request", (request) => {
      if (new URL(request.url()).pathname === runPath) {
        runs[who] += 1;
      }
    });
    let pathway: PlayPathway = "explorer";
    const playing: Playing = {
      page,
      taken: (state, held) => capture.snapshot(page, "level", `${pathway}: ${state}`, held),
    };
    const { taken } = playing;

    const enter = async (one: MadeProfile, to: PlayPathway, position?: number) => {
      pathway = to;
      who = one === second ? "second player" : to;
      capture.player(context, () => one.id(), stored);
      await card(page, made.indexOf(one)).click();
      await choice(page, "id", to).click();
      await levelButtons(page).first().waitFor();
      // The history is compared with that of the first picture, which is taken before a level.
      await capture.snapshot(page, "map", `${to}: before a level is opened`);
      if (position !== undefined) {
        await openLevel(page, position);
      }
    };
    // From a level, over the map, to the start screen, where no player is open.
    const leave = async () => {
      await control(page, "back").click();
      await levelButtons(page).first().waitFor();
      await capture.snapshot(page, "map", `${pathway}: after a level is left`);
      capture.player(context, undefined, stored);
      await control(page, "home").click();
      await card(page, 0).waitFor();
      await capture.snapshot(page, "start", "after the map is left");
    };
    const reload = async () => {
      capture.player(context, undefined, stored);
      await page.reload();
      await card(page, 0).waitFor();
    };

    capture.player(context, undefined, stored);
    await openWithList(page, listOf(made.map((profile) => ({ profile }))));

    // The youngest pathway: the first level with everything, the second, and one without a target.
    await enter(first, "explorer");
    await playFirstLevel(playing, "explorer", {
      hitWall: ["move", "move", "move"],
      way: typesOf(walls.way),
      longer: typesOf(walls.longerWay),
    });
    const few = testLevels.fewBlocks.contents[0] as LevelContent;
    await build(page, typesOf(few.way));
    await runToEnd(page);
    await expectResult(page, "explorer", "reached_goal", "id", "earned");
    await wayOn(page, "nextLevel").click();
    await board(page).waitFor();
    const bare = testLevels.noStarTarget.contents[0] as LevelContent;
    await build(page, typesOf(bare.way));
    await runToEnd(page);
    await expectResult(page, "explorer", "reached_goal", "id", "none");
    await taken("a success on a level without a star target");
    // No level of this pathway reaches the limit of steps, so this answer is replaced.
    await wayOn(page, "playAgain").click();
    const endless = { outcome: "step_limit", star: false, block_count: 6, steps: [] };
    await replaceRun(page, 200, endless);
    await runToEnd(page);
    await expectResult(page, "explorer", "step_limit");
    await taken("the hint of the limit of steps");
    await refuseRuns(playing, 3);
    await reload();

    // The older pathway, with its code to read.
    await enter(first, "builder");
    await playFirstLevel(playing, "builder", {
      hitWall: ["turn_right", "move", "turn_left", "move", "move"],
      way: times(5, "move"),
      longer: ["turn_left", "turn_right", ...times<Move>(5, "move")],
    });
    await build(page, times(5, "move"));
    await runToEnd(page);
    await expectResult(page, "builder", "reached_goal", "id", "none");
    await taken("a success on a level without a star target");
    // A program that the level no longer takes after its next reading. The refusals of the runs and
    // the limit of that reading are replaced.
    await wayOn(page, "playAgain").click();
    // A change, so that it is no program of the success, which would be dropped without a word.
    await build(page, ["turn_left"]);
    const outdated = refusalOf("level_version_outdated");
    await replaceRun(page, 409, outdated);
    await runControl(page, "run").click();
    await expect(message(page)).toHaveText(levelRefusals.levelChanged.id);
    await page.route(
      `**${anyLevel}`,
      async (route) => {
        const response = await route.fetch();
        await route.fulfill({ response, json: { ...(await response.json()), max_blocks: 2 } });
      },
      { times: 1 },
    );
    await control(page, "tryAgain").click();
    await board(page).waitFor();
    await expect(page.getByText(levelRefusals.levelChanged.id, { exact: true })).toBeVisible();
    await expect(programBlocks(page)).toHaveCount(0);
    await taken("a program that was dropped");
    await replaceRun(page, 409, outdated);
    await runControl(page, "run").click();
    await expect(message(page)).toHaveText(levelRefusals.levelChanged.id);
    await taken("an older version after a program was dropped");
    await refuseRuns(playing, 2);
    await reload();

    // The second player opens the levels that the first one has played.
    for (const [to, program] of [
      ["explorer", ["move"]],
      ["builder", ["turn_left"]],
    ] as const) {
      await enter(second, to, 1);
      await expect.poll(() => programOnPage(page)).toBe("|");
      await taken("the second player opens the level of the first one");
      await build(page, program);
      await runToEnd(page);
      await expectResult(page, to, "ended_short");
      await taken("the run of the second player");
      await leave();
    }

    // Repeats: one in one, which this level does not allow.
    await enter(builder, "builder", 4);
    await build(page, ["repeat", "repeat"]);
    await expect(editorAnswer(page)).toHaveCount(1);
    await taken("a repeat in a repeat was refused");
    // Nesting, on 8 by 8: two repeats inside each other and no third one. 9 times 9 times 3 turns
    // go past the limit of steps.
    await reopen(page, 9);
    await build(page, ["repeat", "repeat", "turn_left", "turn_left", "turn_left", "repeat"]);
    await expect(editorAnswer(page)).toHaveCount(1);
    await taken("a third repeat was refused");
    for (const at of [0, 1]) {
      await programBlocks(page).nth(at).click();
      for (let more = 0; more < 7; more += 1) {
        await editorControl(page, "more").click();
      }
    }
    const outer = `${blockNames.repeat.id} 9`;
    await expect.poll(() => programOnPage(page)).toContain(`${outer}[${outer}`);
    await taken("a nested program on 8 by 8");
    await runControl(page, "run").click();
    await expect(runControl(page, "pause")).toHaveAttribute("aria-disabled", "false");
    await taken("a long playback runs");
    await runningStep(page).waitFor();
    await runControl(page, "pause").click();
    await runControl(page, "goOn").waitFor();
    await taken("a long playback is held");
    await runControl(page, "backToStart").click();
    await taken("a long playback is held at the start");
    await runControl(page, "skip").click();
    await expectResult(page, "builder", "step_limit");
    await taken("the hint of the limit of steps, from the server");
    await leave();

    await enter(explorer, "explorer", 9);
    await build(page, ["repeat", "repeat"]);
    await expect(editorAnswer(page)).toHaveCount(1);
    await taken("a repeat in a repeat was refused");
    // The server's own 429: the runs of this player are used up just before this one is sent on.
    await page.route(
      `**${runPath}`,
      async (route) => {
        const level = { id: testLevels.explorerRepeat.id };
        await Promise.all(
          Array.from({ length: 25 }, () =>
            runLevel(play, explorer.id(), level, []).catch(() => undefined),
          ),
        );
        await route.fallback();
      },
      { times: 1 },
    );
    const limited = page.waitForResponse((one) => new URL(one.url()).pathname === runPath);
    await runControl(page, "run").click();
    expect((await limited).status()).toBe(429);
    await expect(message(page)).toHaveText(errors.rateLimited.id);
    await taken("a run over the limit of the server");
    await reload();

    const solvedIn = async (of: PlayPathway) =>
      (await listLevels(play, first.id(), of)).filter((one) => one.state === "solved").length;
    const solved = { explorer: await solvedIn("explorer"), builder: await solvedIn("builder") };

    // The server's own refusals, by later imports beside it. A changed level first.
    await enter(first, "explorer", 1);
    await clear(page);
    await build(page, times(10, "move"));
    await importLevels(play, laterTrees.changed);
    await runControl(page, "run").click();
    await expect(message(page)).toHaveText(levelRefusals.levelChanged.id);
    await taken("the server's refusal of an older version");
    await control(page, "tryAgain").click();
    await board(page).waitFor();
    await expect(page.getByText(levelRefusals.levelChanged.id, { exact: true })).toBeVisible();
    await expect(programBlocks(page)).toHaveCount(0);
    await taken("a program that the server's new version dropped");
    await build(page, ["move"]);
    await importLevels(play, laterTrees.changedAgain);
    await runControl(page, "run").click();
    await expect(message(page)).toHaveText(levelRefusals.levelChanged.id);
    await taken("the server's refusal after a program was dropped");
    await leave();

    // A locked level, a level that is gone at a run, and one that is gone at its reading.
    await enter(second, "explorer", 1);
    await clear(page);
    await build(page, typesOf(walls.way));
    await runToEnd(page);
    await expectResult(page, "explorer", "reached_goal", "id", "earned");
    await reopen(page, 2);
    await build(page, ["move"]);
    await importLevels(play, laterTrees.locking);
    await runControl(page, "run").click();
    await expect(message(page)).toHaveText(levelRefusals.levelLocked.id);
    await taken("the server's refusal of a locked level");
    await reopen(page, 2);
    await build(page, ["move"]);
    await importLevels(play, laterTrees.retiringOne);
    await runControl(page, "run").click();
    await expect(message(page)).toHaveText(levelRefusals.levelGone.id);
    await taken("the server's refusal of a level that is gone");
    await control(page, "back").click();
    await levelButtons(page).first().waitFor();
    await importLevels(play, laterTrees.retiringTwo);
    await levelButtons(page).first().click();
    await expect(page.getByText(levelRefusals.levelGone.id, { exact: true })).toBeVisible();
    await taken("the level is gone");
    await leave();

    capture.readBuild(dist);
    const searched = await capture.search();
    expect(searched.findings, "what may not be there").toEqual([]);
    expect(searched.screens).toEqual(["level", "map", "start"]);
    for (const [name, number] of Object.entries(searched.numbers)) {
      expect(number, name).toBeGreaterThan(0);
    }
    expect(capture.countRequests(context)).toBe(recorder.requests.length);
    for (const [name, number] of Object.entries({ ...runs, ...solved })) {
      expect(number, name).toBeGreaterThan(0);
    }
    test.info().annotations.push({
      type: "played",
      description: JSON.stringify({
        "runs that the page sent": runs,
        "levels that the server has as solved by the first player": solved,
        ...searched.numbers,
        ...searched.browserLines,
      }),
    });
    const written = Object.keys(searched.browserLines).join("\n");
    for (const cause of ["403", "404", "409", "422", "429", "500"]) {
      expect(written).toContain(`status of ${cause}`);
    }
    expect(written).toContain("net::ERR_FAILED");
    expect(
      made.map((one) => [
        searched.isFound("id", () => one.id(), "header"),
        searched.isFound("id", () => one.id(), "stored list"),
      ]),
    ).toEqual(times(made.length, [true, true]));
  } finally {
    await empty(context.pages());
    await play.stop();
  }
});

// Values that no server made.
const madeId = () => "5f0c1e9a7b2d4c6e8a1f3b5d7c9e0a2b";
const otherId = () => "c4e8a2f61b3d5970e1c3a5f7b9d20486";
const madeCode = () => "7Q2M9X";
const briefCode = () => "M4K8QZ";

const emptyPage =
  '<!doctype html><html lang="en"><head><title>Stepwise</title></head><body><main></main></body></html>';

// A page of the origin that a test puts together, watched by the capture and searched like the
// session. The context is its own, so that the shared recorder does not see the faults.
async function searchMadeUp(
  browser: Browser,
  origin: string,
  work: (page: Page, capture: Capture, context: BrowserContext) => Promise<void>,
): Promise<Searched> {
  const context = await browser.newContext();
  try {
    const capture = startCapture(origin);
    await capture.watch(context);
    capture.secret("id", madeId);
    capture.secret("code", madeCode, madeId);
    capture.secret("code", briefCode, madeId);
    await context.route(
      (url) => url.origin === origin && url.pathname === "/",
      (route) => route.fulfill({ contentType: "text/html", body: emptyPage }),
    );
    const page = await context.newPage();
    await work(page, capture, context);
    return await capture.search();
  } finally {
    await context.close();
  }
}

pageTest(
  "child safety: the search finds a made-up ID in the address, the text and a console line of a made-up page, its first 8 characters alone, and a made-up code in an attribute",
  async ({ browser, origin }) => {
    const inAll = await searchMadeUp(browser, origin, async (page, capture) => {
      await page.goto(`${origin}/?player=${madeId()}`);
      await page.evaluate((id) => {
        const paragraph = document.createElement("p");
        paragraph.textContent = id;
        document.querySelector("main")?.append(paragraph);
        console.log(id);
      }, madeId());
      await capture.snapshot(page, "made-up", "an ID");
    });
    expect(inAll.findings).toEqual([
      "a console line of the app, log",
      "a query or a fragment in an address, page",
      "an ID, address of a page",
      "an ID, console line: text",
      "an ID, console line: values",
      "an ID, page write, markup",
      "an ID, page: address",
      "an ID, screen made-up (an ID): address",
      "an ID, screen made-up (an ID): navigation history",
      "an ID, screen made-up (an ID): page source",
      "an ID, screen made-up (an ID): page text",
      "another address, page",
      "another address, screen made-up (an ID)",
    ]);

    const inPart = await searchMadeUp(browser, origin, async (page, capture) => {
      await page.goto(origin);
      await page.evaluate(
        (start) => {
          document.querySelector("main")?.append(start);
          console.log(start);
        },
        madeId().slice(0, 8),
      );
      await capture.snapshot(page, "made-up", "a part");
    });
    expect(inPart.findings).toEqual([
      "a console line of the app, log",
      "the first 8 characters of an ID, console line: text",
      "the first 8 characters of an ID, console line: values",
      "the first 8 characters of an ID, page write, text",
      "the first 8 characters of an ID, screen made-up (a part): page source",
      "the first 8 characters of an ID, screen made-up (a part): page text",
    ]);

    const inAttribute = await searchMadeUp(browser, origin, async (page, capture) => {
      await page.goto(origin);
      await page.evaluate(
        ([code, apart]) => {
          const main = document.querySelector("main");
          main?.setAttribute("data-note", code);
          main?.setAttribute("aria-label", apart);
        },
        [madeCode(), [...madeCode()].join(", ")] as const,
      );
      await capture.snapshot(page, "made-up", "an attribute");
    });
    expect(inAttribute.findings).toEqual([
      "a recovery code, page write, attribute",
      "a recovery code, screen made-up (an attribute): attribute",
      "a recovery code, screen made-up (an attribute): page source",
    ]);
  },
);

pageTest(
  "child safety: the search finds, on made-up pages, what else may not be on a page, in the storage, in a request, an answer or a built file",
  async ({ browser, origin }) => {
    const folder = mkdtempSync(join(tmpdir(), "stepwise-build-"));
    // A server of its own, which sets a cookie.
    const server = createServer((_request, response) => {
      response.setHeader("Set-Cookie", "made=up");
      response.end();
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const standIn = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
    try {
      writeFileSync(join(folder, "made-up.js"), "const Solution = 1; navigator.share();");
      const searched = await searchMadeUp(browser, origin, async (page, capture, context) => {
        capture.secret("id", otherId);
        await context.route(`**${players}`, (route) =>
          route.fulfill({
            status: 201,
            json: { player_id: madeId(), recovery_code: madeCode(), again: madeId() },
          }),
        );
        await context.route("**/api/v1/pathways/explorer/levels", (route) =>
          route.fulfill({ json: { pathway: "explorer", levels: [], solution: [] } }),
        );
        await context.route("http://elsewhere.test/**", (route) =>
          route.fulfill({ contentType: "image/svg+xml", body: "<svg/>" }),
        );
        // A page with a policy of its own, which stops a picture from elsewhere.
        await context.route(`${origin}/strict`, (route) =>
          route.fulfill({
            contentType: "text/html",
            headers: { "Content-Security-Policy": "img-src 'none'" },
            body: emptyPage.replace("<main></main>", '<img src="http://elsewhere.test/b.svg">'),
          }),
        );
        // Only an answer that a server gave shows its cookie header.
        await page.goto(standIn);
        await page.goto(`${origin}/strict`);
        await page.goto(origin);
        await page.evaluate(
          async ([id, other, code, brief]) => {
            const main = document.querySelector("main") as HTMLElement;
            document.title = id;
            window.history.replaceState({ note: id }, "");
            window.localStorage.setItem("note", id.slice(0, 8));
            window.sessionStorage.setItem("note", id);
            window.localStorage.setItem("brief", brief);
            window.localStorage.removeItem("brief");
            main.title = other;
            main.removeAttribute("title");
            Reflect.set(document, "cookie", "a=b");
            window.indexedDB.open("made-up");
            main.innerHTML =
              "<form><input><textarea></textarea></form><div contenteditable>x</div>" +
              '<a href="https://elsewhere.test/">x</a><iframe></iframe>' +
              '<img src="http://elsewhere.test/a.svg">';
            await (await fetch("/api/v1/players/me", { headers: { "X-Player": id } })).text();
            await (await fetch(`/api/v1/players/me?${id}`)).text();
            const changed = { "Content-Type": "application/json" };
            await (
              await fetch("/api/v1/players/me", {
                method: "PATCH",
                headers: changed,
                body: JSON.stringify({ language: "id", player: id }),
              })
            ).text();
            await (await fetch("/api/v1/players", { method: "POST", body: code })).text();
            await (await fetch("/api/v1/pathways/explorer/levels")).text();
            await new Promise((resolve) => {
              new WebSocket(`ws://${window.location.host}/made-up`).onerror = resolve;
            });
            console.warn("made up");
            setTimeout(() => {
              throw new Error(id);
            });
          },
          [madeId(), otherId(), madeCode(), briefCode()] as const,
        );
        await capture.snapshot(page, "made-up", "faults");
        capture.readBuild(folder);
      });
      const screen = "screen made-up (faults)";
      expect(searched.findings).toEqual(
        expect.arrayContaining([
          `a cookie, ${screen}`,
          "a cookie, page: answer header set-cookie",
          `a database, a cache or a service worker, ${screen}`,
          `a field or an editable element, ${screen}`,
          `a form, ${screen}`,
          `a frame or an embedded thing, ${screen}`,
          `a link, ${screen}`,
          `an address to another origin, ${screen}`,
          "another origin, another call",
          `another storage key, ${screen}`,
          `something in the session storage, ${screen}`,
          "a body that the call may not have, creation",
          "a body that the call may not have, language save",
          "a query or a fragment in an address, reading",
          "a request that the policy blocked, img-src",
          "a console line of the app, warning",
          "an uncaught error, page",
          "a websocket, page",
          "a feature of the browser that the app may not use, built file",
          "the word solution, built file",
          "the word solution, levels: answer",
          "an ID, a call of the history",
          "an ID, creation: answer",
          "an ID, language save: request body",
          "an ID, page write, attribute",
          "an ID, reading: address",
          "an ID, reading: header another header",
          `an ID, ${screen}: history state`,
          `an ID, ${screen}: session storage, a value`,
          `an ID, ${screen}: title`,
          "an ID, uncaught error",
          "a recovery code, creation: request body",
          "a recovery code, storage write (local), a value",
          `the first 8 characters of an ID, ${screen}: local storage, a value`,
        ]),
      );
    } finally {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
      rmSync(folder, { recursive: true, force: true });
    }
  },
);

// The calls, pages and storage of the app with made-up values, for one player who is open. With
// "open" another player is open, and then the same ID and code are not where they may be.
async function useInTheirPlaces(
  page: Page,
  capture: Capture,
  context: BrowserContext,
  origin: string,
  open: Value,
): Promise<void> {
  await context.route(`**${players}`, (route) =>
    route.fulfill({
      status: 201,
      json: { player_id: madeId(), recovery_code: madeCode() },
    }),
  );
  await context.route(`**${me}`, (route) => route.fulfill({ json: {} }));
  await context.route(`**${recoverPath}`, (route) =>
    route.fulfill({ json: { player_id: madeId() } }),
  );
  await context.route(`**${newCode}`, (route) =>
    route.fulfill({ json: { recovery_code: madeCode() } }),
  );
  await context.route("**/api/v1/pathways/explorer/levels", (route) =>
    route.fulfill({ json: { pathway: "explorer", levels: [] } }),
  );
  await context.route("**/api/v1/levels/made-up-1", (route) => route.fulfill({ json: {} }));
  await page.goto(origin);
  capture.player(context, open);
  await page.evaluate(
    async ([id, code]) => {
      const post = (path: string, body: object, headers: Record<string, string> = {}) =>
        fetch(path, {
          method: "POST",
          headers: { "Content-Type": "application/json", ...headers },
          body: JSON.stringify(body),
        }).then((answer) => answer.text());
      const bearer = { Authorization: `Bearer ${id}` };
      // Before the creation and recovery, after which this device has been given the ID.
      await (await fetch("/api/v1/players/me", { headers: bearer })).text();
      await post("/api/v1/players", { language: "id" });
      await post("/api/v1/players/recover", { code });
      await (
        await fetch("/api/v1/players/me/recovery-code", { method: "POST", headers: bearer })
      ).text();
      await (await fetch("/api/v1/pathways/explorer/levels", { headers: bearer })).text();
      await (await fetch("/api/v1/levels/made-up-1", { headers: bearer })).text();
      window.localStorage.setItem("stepwise.profiles", JSON.stringify({ profiles: [{ id }] }));
      const places = [...code].map((character) => `<li>${character}</li>`).join("");
      (document.querySelector("main") as HTMLElement).innerHTML =
        `<ol translate="no">${places}</ol>`;
    },
    [madeId(), madeCode()] as const,
  );
  await capture.snapshot(page, "code-entry", "typed");
  await capture.snapshot(page, "code", "shown");
}

pageTest(
  "child safety: the search leaves a made-up ID and code alone in their own places, and finds them there for another player",
  async ({ browser, origin: own }) => {
    const theirs = await searchMadeUp(browser, own, (page, capture, context) =>
      useInTheirPlaces(page, capture, context, own, madeId),
    );
    expect(theirs.findings).toEqual([]);
    const places = [
      ["id", madeId, "header"],
      ["id", madeId, "answer of the creation"],
      ["id", madeId, "answer of the recovery"],
      ["id", madeId, "stored list"],
      ["code", madeCode, "answer of the creation"],
      ["code", madeCode, "answer of the new code"],
      ["code", madeCode, "request of the recovery"],
      ["code", madeCode, "code entry"],
      ["code", madeCode, "code screen"],
    ] as const;
    expect(places.filter(([kind, value, at]) => !theirs.isFound(kind, value, at))).toEqual([]);

    const notTheirs = await searchMadeUp(browser, own, (page, capture, context) =>
      useInTheirPlaces(page, capture, context, own, otherId),
    );
    expect(notTheirs.findings).toEqual(
      expect.arrayContaining([
        "a recovery code, screen code (shown): the places of a code",
        "an ID, level: header authorization",
        "an ID, levels: header authorization",
        "an ID, new code: header authorization",
        "an ID, reading: header authorization",
      ]),
    );
  },
);

// On the real play screen, with a player of the server: what is on it is put there by the test.
test("child safety: the search takes neither the number, the counter, the count of a repeat nor the code to read for a recovery code, and finds a code that stands in each of them or in a block, an editable code and a link in a hint", async ({
  context,
  server,
  recorder,
}) => {
  const capture = startCapture(server.origin);
  await capture.watch(context);
  capture.secret("code", madeCode);
  const page = await context.newPage();
  const [profile] = (await makeProfiles(server, "id")) as [MadeProfile];
  capture.secret("id", () => profile.id());
  capture.player(context, undefined, [() => profile.id()]);
  // The test levels, whose fourth one has "repeat", so that a count is on the screen.
  await importLevels(server, { ...sessionTree, builder: testTree.builder });
  await solveBefore(server, profile.id(), testTree, "builder", 4);
  await openWithList(page, listOf([{ profile }]));
  capture.player(context, () => profile.id(), [() => profile.id()]);
  await card(page, 0).click();
  await choice(page, "id", "builder").click();
  await openLevel(page, 4);
  await build(page, ["repeat", "move"]);
  await runToEnd(page);
  await expectResult(page, "builder", "ended_short");
  const taken = (state: string) => capture.snapshot(page, "level", state);
  await taken("as it is");

  const number = page.locator("main p[translate='no']");
  const preview = page.locator("main pre");
  const block = programBlocks(page).first();
  const count = block.locator("span[translate='no']").last();
  await expect(number).toHaveText("4");
  await expect(counter(page)).toHaveText("2/20");
  await expect(count).toHaveText(/^[2-9]$/);
  await expect(preview).toContainText("move()");

  // The first text of the part is changed and then given back, so that the app can go on.
  for (const [part, state] of [
    [number, "a code as the number"],
    [counter(page), "a code in the counter"],
    [count, "a code as the count of a repeat"],
    [preview, "a code in the code to read"],
  ] as const) {
    const kept = await part.evaluate((element, code) => {
      const first = element.firstChild as Text;
      const before = first.data;
      first.data = code;
      return before;
    }, madeCode());
    await taken(state);
    await part.evaluate((element, before) => {
      (element.firstChild as Text).data = before;
    }, kept);
  }
  await block.evaluate((element, code) => element.append(code), madeCode());
  await taken("a code in a block");
  await block.evaluate((element) => element.lastChild?.remove());
  await preview.evaluate((element) => element.setAttribute("contenteditable", "true"));
  await taken("a code to read that can be changed");
  await preview.evaluate((element) => element.removeAttribute("contenteditable"));
  await resultArea(page).evaluate((element) => {
    const link = document.createElement("a");
    link.href = "/";
    element.append(link);
  });
  await taken("a link in the hint");
  await resultArea(page).evaluate((element) => element.lastChild?.remove());

  const searched = await capture.search();
  const onScreen = (state: string, kind: string, place?: string) =>
    `${kind}, screen level (${state})${place === undefined ? "" : `: ${place}`}`;
  const codeIn = (state: string) => [
    onScreen(state, "a recovery code", "page source"),
    onScreen(state, "a recovery code", "page text"),
  ];
  expect(searched.findings.filter((one) => one.includes("screen level ("))).toEqual(
    [
      ...codeIn("a code as the number"),
      ...codeIn("a code in the counter"),
      ...codeIn("a code as the count of a repeat"),
      ...codeIn("a code in the code to read"),
      ...codeIn("a code in a block"),
      onScreen("a code to read that can be changed", "a field or an editable element"),
      onScreen("a link in the hint", "a link"),
    ].sort(),
  );
  // Beside the pictures there are only the writes of the code, none of the app.
  expect(searched.findings.filter((one) => !one.includes("screen level ("))).toEqual([
    "a recovery code, page write, text",
  ]);
  expect(capture.countRequests(context)).toBe(recorder.requests.length);
});

pageTest(
  "child safety: the search takes the reading of one level and a run in its right form for calls of the open player, finds a forbidden member in the answer of a level, and takes every other address of a level or a run for another call",
  async ({ browser, origin }) => {
    const searched = await searchMadeUp(browser, origin, async (page, capture, context) => {
      await context.route("**/api/v1/levels/made-up-1", (route) =>
        route.fulfill({ json: { schema_version: 1, id: "made-up-1", solution: { blocks: [] } } }),
      );
      await context.route(/\/api\/v1\/(runs|runs\/1|levels|levels\/made-up-1\/more)$/, (route) =>
        route.fulfill({ json: {} }),
      );
      await page.goto(origin);
      capture.player(context, madeId);
      await page.evaluate(
        async ([id, run]) => {
          const bearer = { Authorization: `Bearer ${id}` };
          const post = (path: string, body: string) =>
            fetch(path, { method: "POST", headers: bearer, body }).then((answer) => answer.text());
          await (await fetch("/api/v1/levels/made-up-1", { headers: bearer })).text();
          await post("/api/v1/runs", run);
          await post("/api/v1/runs/1", "{}");
          await (await fetch("/api/v1/levels")).text();
          await (await fetch("/api/v1/levels/made-up-1/more")).text();
        },
        [madeId(), JSON.stringify(madeRun())] as const,
      );
      await capture.snapshot(page, "made-up", "a level and a run");
    });
    expect(searched.findings).toEqual([
      "a body that the call may not have, another call",
      "an ID, another call: header authorization",
      "an answer that has not the form of the API, level: answer",
      "another call, changing",
      "another call, reading",
      "the word solution, level: answer",
    ]);
    // The reading of the level itself is a known call, which may carry the ID.
    expect(searched.isFound("id", madeId, "header")).toBe(true);
  },
);

// A run in the form that the app sends, with two repeats inside each other.
const madeRun = () => ({
  level_id: "made-up-1",
  level_version: 1,
  program: {
    blocks: [
      { type: "move" },
      {
        type: "repeat",
        count: 2,
        body: [{ type: "repeat", count: 9, body: [{ type: "turn_left" }] }],
      },
      { type: "turn_right" },
    ],
  },
});

interface MadeCall {
  readonly method?: string;
  readonly path?: string;
  // null: no body.
  readonly body?: string | null;
  // The player in the header. The open one has madeId.
  readonly id?: Value;
  readonly status?: number;
  readonly answer?: string;
}

// One call of a made-up page while madeId is open, with an answer that the test gives.
const searchCall = (browser: Browser, origin: string, call: MadeCall) =>
  searchMadeUp(browser, origin, async (page, capture, context) => {
    const { method = "POST", path = "/api/v1/runs", id = madeId, status = 200 } = call;
    const body = call.body === undefined ? JSON.stringify(madeRun()) : call.body;
    await context.route(`**${path}`, (route) =>
      route.fulfill({ status, contentType: "application/json", body: call.answer ?? "{}" }),
    );
    capture.secret("id", otherId);
    await page.goto(origin);
    capture.player(context, madeId);
    await page.evaluate(
      async ([method, path, id, body]) => {
        const headers = { Authorization: `Bearer ${id}` };
        await (await fetch(path as string, { method: method as string, headers, body })).text();
      },
      [method, path, id(), body] as const,
    );
    await capture.snapshot(page, "made-up", "a call");
  });

// The findings of each case, by its name, so that a failure shows which case it is.
async function findingsOf<T>(
  cases: Record<string, T>,
  search: (one: T) => Promise<readonly string[]>,
): Promise<Record<string, readonly string[]>> {
  const found: Record<string, readonly string[]> = {};
  for (const [name, one] of Object.entries(cases)) {
    found[name] = await search(one);
  }
  return found;
}

const sameForEach = <T>(cases: Record<string, unknown>, wanted: T): Record<string, T> =>
  Object.fromEntries(Object.keys(cases).map((name) => [name, wanted]));

pageTest(
  "child safety: the search leaves a run in its right form alone, and finds every other body of a run, another player, another method and another address",
  async ({ browser, origin }) => {
    const right = await searchCall(browser, origin, {});
    expect(right.findings).toEqual([]);
    expect(right.isFound("id", madeId, "header")).toBe(true);

    const run = madeRun();
    const whole = (body: object): MadeCall => ({ body: JSON.stringify(body) });
    const withBlocks = (...blocks: object[]) => whole({ ...run, program: { blocks } });
    const repeat = (count: unknown, ...body: object[]) => ({ type: "repeat", count, body });
    const move = { type: "move" };
    const more = { type: "move", note: 1 };
    const bodies: Record<string, MadeCall> = {
      "a member more in the run": whole({ ...run, note: 1 }),
      "a member less in the run": whole({ level_id: run.level_id, program: run.program }),
      "a member twice": {
        body: JSON.stringify(run).replace('{"', '{"level_id":"note","'),
      },
      "a member more in the program": whole({ ...run, program: { blocks: [], note: 1 } }),
      "a member more in a block": withBlocks(more),
      "a member more in a repeat": withBlocks({ ...repeat(2, move), note: 1 }),
      "a member more in a nested block": withBlocks(repeat(2, repeat(2, more))),
      "a block of no kind": withBlocks({ type: "jump" }),
      "a count of 10": withBlocks(repeat(10, move)),
      "a count of 1": withBlocks(repeat(1, move)),
      "a count with a fraction": withBlocks(repeat(2.5, move)),
      "a text as count": withBlocks(repeat("2", move)),
      "three repeats deep": withBlocks(repeat(2, repeat(2, repeat(2, move)))),
      "blocks that are no list": whole({ ...run, program: { blocks: {} } }),
      "a level ID of another form": whole({ ...run, level_id: "Made Up" }),
      "a version of 0": whole({ ...run, level_version: 0 }),
      "a text as version": whole({ ...run, level_version: "1" }),
      "no body": { body: null },
    };
    const found = await findingsOf(bodies, async (call) => {
      return (await searchCall(browser, origin, call)).findings;
    });
    expect(found).toEqual(sameForEach(bodies, ["a body that the call may not have, run"]));

    const another = await searchCall(browser, origin, { id: otherId });
    expect(another.findings).toEqual(["an ID, run: header authorization"]);

    const calls: Record<string, MadeCall> = {
      "another method": { method: "PUT" },
      "a longer address": { path: "/api/v1/runs/1" },
      "a shorter address": { path: "/api/v1/run" },
    };
    const elsewhere = await findingsOf(calls, async (call) => {
      return (await searchCall(browser, origin, call)).findings;
    });
    expect(elsewhere).toEqual(
      sameForEach(calls, [
        "a body that the call may not have, another call",
        "an ID, another call: header authorization",
        "another call, changing",
      ]),
    );
  },
);

pageTest(
  "child safety: the search finds, in the answer of a level, of a run and of a refusal, a member that the API does not give, a reference solution under another name too",
  async ({ browser, origin }) => {
    const level = {
      schema_version: 1,
      id: "made-up-1",
      version: 1,
      pathway: "explorer",
      grid: { width: 5, height: 5 },
      walls: [{ x: 1, y: 1 }],
      start: { x: 0, y: 0, direction: "east" },
      goal: { x: 4, y: 0 },
      allowed_blocks: ["move"],
      nesting_allowed: false,
      max_blocks: 12,
      star_target: 4,
    };
    const step = {
      step: 1,
      block: [0],
      event: "moved",
      position: { x: 1, y: 0 },
      direction: "east",
    };
    const result = { outcome: "ended_short", star: false, block_count: 1, steps: [step] };
    const refusal = { error: { code: "invalid_program", details: [{ code: "c", path: "p" }] } };
    const way = { blocks: [{ type: "move" }] };
    const read = (answer: string): MadeCall => ({
      method: "GET",
      path: "/api/v1/levels/made-up-1",
      body: null,
      answer,
    });
    const ofLevel = (answer: object) => read(JSON.stringify(answer));
    const ofRun = (answer: object, status = 200): MadeCall => ({
      answer: JSON.stringify(answer),
      status,
    });

    for (const call of [ofLevel(level), ofRun(result), ofRun(refusal, 422)]) {
      expect((await searchCall(browser, origin, call)).findings).toEqual([]);
    }
    const inLevel = "an answer that has not the form of the API, level: answer";
    const inRun = "an answer that has not the form of the API, run: answer";
    const cases: Record<string, readonly [MadeCall, readonly string[]]> = {
      "a solution under its own name": [
        ofLevel({ ...level, solution: way }),
        [inLevel, "the word solution, level: answer"],
      ],
      "a solution under another name": [ofLevel({ ...level, way }), [inLevel]],
      "a solution inside the grid": [
        ofLevel({ ...level, grid: { width: 5, height: 5, way } }),
        [inLevel],
      ],
      "a solution in the place of a number": [ofLevel({ ...level, max_blocks: way }), [inLevel]],
      "a member twice in a level": [
        read(JSON.stringify(level).replace('{"', '{"walls":[],"')),
        [inLevel],
      ],
      "an answer that is no JSON": [read("move, move"), [inLevel]],
      "a member more in a run": [ofRun({ ...result, way }), [inRun]],
      "a member more in a step": [ofRun({ ...result, steps: [{ ...step, way }] }), [inRun]],
      "a member more in a position": [
        ofRun({ ...result, steps: [{ ...step, position: { x: 1, y: 0, way } }] }),
        [inRun],
      ],
      "a member more in a refusal": [ofRun({ error: { code: "level_locked", way } }, 403), [inRun]],
      "a result under a refusal": [ofRun(result, 409), [inRun]],
    };
    const found = await findingsOf(cases, async ([call]) => {
      return (await searchCall(browser, origin, call)).findings;
    });
    expect(found).toEqual(
      Object.fromEntries(Object.entries(cases).map(([name, [, wanted]]) => [name, wanted])),
    );
  },
);

// A place of the storage, its key, and what is written there; null takes the value away.
type Written = readonly ["localStorage" | "sessionStorage", string, string | null];

// A made-up page that writes these into the storage, one after the other. kept: a stored text that
// the test names as its own.
async function searchStored(
  browser: Browser,
  origin: string,
  writes: readonly Written[],
  kept?: string,
): Promise<readonly string[]> {
  const searched = await searchMadeUp(browser, origin, async (page, capture) => {
    if (kept !== undefined) {
      capture.storedByTest(kept);
    }
    await page.goto(origin);
    await page.evaluate((all) => {
      for (const [area, key, value] of all) {
        if (value === null) {
          window[area].removeItem(key);
        } else {
          window[area].setItem(key, value);
        }
      }
    }, writes);
    await capture.snapshot(page, "made-up", "storage");
  });
  return searched.findings;
}

const inLocal = (key: string, value: string | null): Written => ["localStorage", key, value];
const listName = "stepwise.profiles";
const languageName = "stepwise.language";
const program = '{"blocks":[{"type":"move"}]}';
const onStorage = "screen made-up (storage)";

pageTest(
  "child safety: the search finds a program inside the stored list, in a copy of it too and also when it is there for a moment, and leaves a text alone that the test itself stores",
  async ({ browser, origin }) => {
    const entry = { id: madeId(), mark: 1, pathway: "builder" };
    const list = (members: object) => JSON.stringify({ version: 1, profiles: [entry], ...members });
    const good = list({});
    const inList = [
      `another member or form in the stored list, ${onStorage}`,
      "another member or form in the stored list, storage write",
    ];
    const others: Record<string, string> = {
      "a program in the list": list({ program }),
      "a program in an entry": list({ profiles: [{ ...entry, program }] }),
      "a program as pathway": list({ profiles: [{ ...entry, pathway: program }] }),
      "a program as mark": list({ profiles: [{ ...entry, mark: program }] }),
      "another form of an ID": list({ profiles: [{ ...entry, id: "zz" }] }),
      "a program as version": list({ version: program }),
      "a program as profiles": list({ profiles: program }),
      "a member twice": good.replace('{"', '{"version":"move","'),
      "no list at all": "move",
    };
    const other = list({ program });

    const fine = [inLocal(listName, good), inLocal(`${listName}.backup.1`, good)];
    expect(await searchStored(browser, origin, fine)).toEqual([]);
    const found = await findingsOf(others, (value) =>
      searchStored(browser, origin, [inLocal(listName, value)]),
    );
    expect(found).toEqual(sameForEach(others, inList));
    const copy = [inLocal(`${listName}.backup.1`, other)];
    expect(await searchStored(browser, origin, copy)).toEqual(inList);
    const brief = [inLocal(listName, other), inLocal(listName, good)];
    expect(await searchStored(browser, origin, brief)).toEqual([
      "another member or form in the stored list, storage write",
    ]);
    // Just the text that the test names, and no other one.
    expect(await searchStored(browser, origin, [inLocal(listName, other)], other)).toEqual([]);
    const longer = [inLocal(listName, `${other} `)];
    expect(await searchStored(browser, origin, longer, other)).toEqual(inList);
  },
);

pageTest(
  "child safety: the search finds a program in a storage key of its own, a result in the session storage and another stored language, also when they are there for a moment",
  async ({ browser, origin }) => {
    const search = (...writes: Written[]) => searchStored(browser, origin, writes);
    const otherWrite = "a write to another storage key, page";
    const sessionWrite = "a write to the session storage, page";

    // What the app itself writes beside the list.
    expect(await search(inLocal(languageName, "en"))).toEqual([]);
    const testValue = "-".repeat(200);
    expect(
      await search(inLocal("stepwise.test", testValue), inLocal("stepwise.test", null)),
    ).toEqual([]);

    expect(await search(inLocal("program", program))).toEqual([
      otherWrite,
      `another storage key, ${onStorage}`,
    ]);
    for (const key of ["program", "stepwise.test"]) {
      expect(await search(inLocal(key, program), inLocal(key, null))).toEqual([otherWrite]);
    }
    const result: Written = ["sessionStorage", "result", '{"outcome":"ended_short"}'];
    expect(await search(result)).toEqual([
      sessionWrite,
      `something in the session storage, ${onStorage}`,
    ]);
    expect(await search(result, ["sessionStorage", "result", null])).toEqual([sessionWrite]);
    expect(await search(inLocal(languageName, program))).toEqual([
      `another stored language, ${onStorage}`,
      "another stored language, storage write",
    ]);
    expect(await search(inLocal(languageName, "move"), inLocal(languageName, "id"))).toEqual([
      "another stored language, storage write",
    ]);
  },
);

// A made-up page of which a picture is taken before and after what the test does on it.
async function searchHistory(
  browser: Browser,
  origin: string,
  work: (page: Page) => Promise<unknown>,
): Promise<readonly string[]> {
  const searched = await searchMadeUp(browser, origin, async (page, capture, context) => {
    await context.route(`${origin}/move`, (route) =>
      route.fulfill({ contentType: "text/html", body: emptyPage }),
    );
    await page.goto(origin);
    await capture.snapshot(page, "made-up", "before");
    await work(page);
    await capture.snapshot(page, "made-up", "after");
  });
  return searched.findings;
}

pageTest(
  "child safety: the search finds a program in the address and in the state of the history, and a second entry of the history",
  async ({ browser, origin }) => {
    const after = "screen made-up (after)";
    const call = "a call of the history, page";
    const address = ["another address, page", `another address, ${after}`];
    const works: Record<string, (page: Page) => Promise<unknown>> = {
      nothing: async () => {},
      "a state": (page) =>
        page.evaluate(() => window.history.replaceState({ blocks: [{ type: "move" }] }, "")),
      "another address": (page) => page.goto(`${origin}/move`),
      "a program in the address": (page) =>
        page.evaluate(() => window.history.replaceState(null, "", "/move")),
      "a second entry": (page) => page.evaluate(() => window.history.pushState(null, "")),
    };
    const found = await findingsOf(works, (work) => searchHistory(browser, origin, work));
    expect(found).toEqual({
      nothing: [],
      "a state": [call, `a state in the history, ${after}`],
      // Opening it is also a call that the app does not make, and adds an entry.
      "another address": [...address, "another call, reading", `the history grew, ${after}`],
      "a program in the address": [call, ...address],
      "a second entry": [call, `the history grew, ${after}`],
    });
  },
);
