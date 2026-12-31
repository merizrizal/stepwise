// Run on the built app with a real Stepwise server: the wait after the limit of runs (GR-R5, GR-R6,
// GR-R4). Where it is said to be real, the answer 429 is the server's own: inside the route of the
// page's request the test first uses up the runs of the player, and then the request goes on. The
// clock of the page stands from before that tap, so the wait passes only when a test lets the time
// pass. Answers that a test makes itself are named as replaced.

import type { Page, Response } from "@playwright/test";
import type { BlockType } from "../src/play/program.ts";
import { translations } from "../src/translations.ts";
import {
  importLevels,
  runLevel,
  solveBefore,
  type TreePlan,
  testLevels,
  testTree,
  useUpRuns,
  writeTree,
} from "./support/levels.ts";
import { listOf, type MadeProfile, makeProfiles, openWithList } from "./support/profiles.ts";
import { test as base, expect, type StepwiseServer, startServer } from "./support/server.ts";
import type { Recorder } from "./support/test.ts";
import {
  board,
  card,
  choice,
  control,
  expectNoResult,
  paletteBlock,
  picture,
  programOnPage,
  runControl,
} from "./support/visit-screens.ts";

const { errors, levelRefusals, blockNames } = translations;

const runPath = "/api/v1/runs";

// The first level of the youngest pathway, which every player can run.
const first = testLevels.wallsAndTurns;
const [{ way }] = first.contents;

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

const message = (page: Page) => page.getByRole("status").nth(1);
// The waiting sign of the frame, which stands while a run of the open player has not ended.
const frameSign = (page: Page) => picture(page, "waiting");
const run = (page: Page) => runControl(page, "run");
const hourglass = (page: Page) => run(page).locator("img[src*='/waiting-']");
const runsSent = (recorder: Recorder) => recorder.sent("POST", runPath);
const pageTime = (page: Page) => page.evaluate(() => Date.now());

// A program as programOnPage gives it, with the place behind its last block.
const written = (blocks: readonly BlockType[]) =>
  [...blocks.map((block) => blockNames[block].id), "|"].join(" ");

async function expectWaiting(page: Page): Promise<void> {
  await expect(run(page)).toHaveAttribute("aria-disabled", "true");
  await expect(hourglass(page)).toBeVisible();
}

async function expectReady(page: Page): Promise<void> {
  await expect(run(page)).toHaveAttribute("aria-disabled", "false");
  await expect(hourglass(page)).toHaveCount(0);
}

// A tap and a key on a control that says that it does nothing.
async function tapInVain(page: Page): Promise<void> {
  await run(page).click({ force: true });
  await run(page).press("Enter");
}

// Run shows that it waits, a tap sends nothing, and the editor takes one block more.
async function expectHeld(
  page: Page,
  recorder: Recorder,
  program: readonly BlockType[],
): Promise<readonly BlockType[]> {
  await expectWaiting(page);
  await expect.poll(() => programOnPage(page)).toBe(written(program));
  await tapInVain(page);
  const longer: readonly BlockType[] = [...program, "turn_right"];
  await paletteBlock(page, "turn_right").click();
  await expect.poll(() => programOnPage(page)).toBe(written(longer));
  await expectWaiting(page);
  await tapInVain(page);
  await expectNoResult(page);
  expect(runsSent(recorder)).toHaveLength(1);
  return longer;
}

// The time of the wait but for its last millisecond, and then that one.
async function passTheWait(page: Page, milliseconds: number): Promise<void> {
  await page.clock.runFor(milliseconds - 1);
  await expectWaiting(page);
  await page.clock.runFor(1);
  await expectReady(page);
}

const runAnswer = (page: Page) =>
  page.waitForResponse((one) => new URL(one.url()).pathname === runPath);

// After the wait nothing has been sent by itself, however long the child waits, and one tap sends
// one run of what is on the screen. What the server answers is not the subject: only the clock of
// the page has moved, so it may refuse again.
async function expectOneTapOneRun(
  page: Page,
  recorder: Recorder,
  levelId: string,
  program: readonly BlockType[],
): Promise<void> {
  await page.clock.runFor(600_000);
  await expectReady(page);
  expect(runsSent(recorder)).toHaveLength(1);
  const answer = runAnswer(page);
  await run(page).click();
  await answer;
  expect(runsSent(recorder)).toHaveLength(2);
  expect(JSON.parse(runsSent(recorder)[1] ?? "")).toEqual({
    level_id: levelId,
    level_version: 1,
    program: { blocks: program.map((type) => ({ type })) },
  });
}

async function openLevel(page: Page, position: number): Promise<void> {
  await page
    .locator("ol")
    .getByRole("button")
    .nth(position - 1)
    .click();
  await expect(board(page)).toBeVisible();
}

// Leaves the level for the map and opens one from there, as a new visit.
async function fromTheMap(page: Page, position: number): Promise<void> {
  await control(page, "back").click();
  await openLevel(page, position);
}

// To a level of one of the two players by the map and the start screen: 0 is the first player, 1 the
// second.
async function asPlayer(page: Page, who: 0 | 1, position: number): Promise<void> {
  await control(page, "back").click();
  await control(page, "home").click();
  await card(page, who).click();
  await choice(page).click();
  await openLevel(page, position);
}

// Two new players of this browser, neither of which has run anything, and the first level of one.
async function arrive(
  page: Page,
  server: StepwiseServer,
  who: 0 | 1 = 0,
): Promise<readonly [MadeProfile, MadeProfile]> {
  await page.clock.install();
  const [one, other] = await makeProfiles(server, "id", "id");
  if (one === undefined || other === undefined) {
    throw new Error("No players were made.");
  }
  await openWithList(page, listOf([{ profile: one }, { profile: other }]));
  await card(page, who).click();
  await choice(page).click();
  await openLevel(page, 1);
  return [one, other];
}

const built: readonly BlockType[] = ["move", "turn_right"];

async function build(page: Page): Promise<void> {
  for (const block of built) {
    await paletteBlock(page, block).click();
  }
  await expect.poll(() => programOnPage(page)).toBe(written(built));
}

// From now on the time of the page passes only when the test says so. Gives that time.
async function stopClock(page: Page): Promise<number> {
  await page.clock.pauseAt(Date.now() + 60_000);
  stopped.add(page);
  return pageTime(page);
}

// The next run of the page finds the runs of its player used up. Its own request goes on to the
// server, and the answer to it comes to the page as the server gave it. The first of the runs
// before it solves the level, so that the map opens the one behind it.
async function useUpBeforeTheRun(
  page: Page,
  server: StepwiseServer,
  player: MadeProfile,
): Promise<void> {
  await page.route(
    `**${runPath}`,
    async (route) => {
      await useUpRuns(server, player.id(), first, way);
      await route.fallback();
    },
    { times: 1 },
  );
}

// The same, and the answer is kept back until the test gives it.
async function holdTheLimit(page: Page, server: StepwiseServer, player: MadeProfile) {
  let give: (() => Promise<void>) | undefined;
  await page.route(
    `**${runPath}`,
    async (route) => {
      await useUpRuns(server, player.id(), first, way);
      const response = await route.fetch();
      give = () => route.fulfill({ response });
    },
    { times: 1 },
  );
  return {
    isHeld: () => give !== undefined,
    async release(): Promise<Response> {
      const answer = runAnswer(page);
      await give?.();
      return answer;
    },
  };
}

// The answer that reached the page is the server's limit of this player. It gives one run back
// after at most one second.
async function expectLimitOfServer(answer: Response): Promise<void> {
  expect(answer.status()).toBe(429);
  expect(await answer.headerValue("retry-after")).toBe("1");
  expect(await answer.json()).toEqual({ error: { code: "rate_limited", limit: "run_player" } });
}

// The server itself would take a run of this player, so only the wait of the page holds Run.
async function expectRunsLeft(server: StepwiseServer, player: MadeProfile): Promise<void> {
  expect((await runLevel(server, player.id(), first, [])).outcome).toBe("ended_short");
}

// One second of the server and the margin of one second of the app.
const realWait = 2_000;

interface Place {
  readonly name: string;
  // From the level on which the limit was met.
  readonly go: (page: Page) => Promise<void>;
  // Whether it is the visit of the run, which alone says why nothing came.
  readonly isSaid: boolean;
  // What the level shows there, and which level it is.
  readonly program: readonly BlockType[];
  readonly level: string;
  // Another player, whom the server would not refuse.
  readonly isOther?: true;
}

const places: readonly Place[] = [
  {
    name: "on the level where it was met",
    go: async () => {},
    isSaid: true,
    program: built,
    level: first.id,
  },
  {
    name: "on another level of the same player",
    go: (page) => fromTheMap(page, 2),
    isSaid: false,
    program: [],
    level: testLevels.fewBlocks.id,
  },
  {
    name: "in a new visit of the level",
    go: (page) => fromTheMap(page, 1),
    isSaid: false,
    program: built,
    level: first.id,
  },
  {
    name: "for another player on the same page, who has runs left on the server",
    go: (page) => asPlayer(page, 1, 1),
    isSaid: false,
    program: [],
    level: first.id,
    isOther: true,
  },
];

for (const { name, go, isSaid, program, level, isOther } of places) {
  test(`run limit: the server's own limit, ${name}: Run waits for the whole time and the margin, a tap sends nothing, the editor works, and afterwards only a new tap sends`, async ({
    page,
    server,
    recorder,
  }) => {
    const [player, other] = await arrive(page, server);
    await build(page);
    await useUpBeforeTheRun(page, server, player);
    const stood = await stopClock(page);
    const answer = runAnswer(page);
    await run(page).click();
    await expectLimitOfServer(await answer);
    await expect(message(page)).toHaveText(errors.rateLimited.id);
    await expect(message(page).locator("img")).toBeVisible();

    await go(page);
    if (isOther) {
      await expectRunsLeft(server, other);
    }
    const shown = await expectHeld(page, recorder, program);
    const expectSaid = async () => {
      if (isSaid) {
        await expect(message(page)).toHaveText(errors.rateLimited.id);
      } else {
        await expect(message(page)).toBeEmpty();
      }
    };
    await expectSaid();
    // The time of the page has stood since before the tap.
    expect(await pageTime(page)).toBe(stood);

    await page.clock.runFor(realWait - 1);
    await expectWaiting(page);
    await expectSaid();
    await page.clock.runFor(1);
    await expectReady(page);
    await expect(message(page)).toBeEmpty();
    await expect.poll(() => programOnPage(page)).toBe(written(shown));
    await expectOneTapOneRun(page, recorder, level, shown);
  });
}

// One level at which the child stops while the page waits. go: from the stop before it.
interface Stop {
  readonly go?: (page: Page) => Promise<void>;
  readonly program: readonly BlockType[];
  readonly level: string;
  readonly isOther?: true;
}

// From a new visit of the first player: that level, another one of theirs and then another player.
const fromTheFirst: readonly Stop[] = [
  { program: built, level: first.id },
  { go: (page) => fromTheMap(page, 2), program: [], level: testLevels.fewBlocks.id },
  { go: (page) => asPlayer(page, 1, 1), program: [], level: first.id, isOther: true },
];
// From the level of the other player: back to the first one, whose unfinished programs ended with
// the start screen (GR-K2).
const fromTheOther: readonly Stop[] = [
  { program: [], level: first.id, isOther: true },
  { go: (page) => asPlayer(page, 0, 1), program: [], level: first.id },
  { go: (page) => fromTheMap(page, 2), program: [], level: testLevels.fewBlocks.id },
];

// Where the child is when an answer 429 comes that was kept back. look: what shows there that the
// app has dealt with it.
const whereItComes: readonly {
  readonly name: string;
  readonly leave: (page: Page) => Promise<void>;
  readonly look: (page: Page) => Promise<void>;
  readonly stops: readonly Stop[];
}[] = [
  {
    name: "on the map",
    leave: async (page) => {
      await control(page, "back").click();
      await expect(control(page, "settings")).toBeVisible();
    },
    look: (page) => openLevel(page, 1),
    stops: fromTheFirst,
  },
  {
    name: "in a new visit of the level, where Run waits for the old run",
    leave: async (page) => {
      await fromTheMap(page, 1);
      await expect(frameSign(page)).toBeVisible();
      await expectWaiting(page);
    },
    look: async () => {},
    stops: fromTheFirst,
  },
  {
    name: "on the level of another player, whose Run was ready",
    leave: async (page) => {
      await asPlayer(page, 1, 1);
      await expectReady(page);
      await expect(frameSign(page)).toHaveCount(0);
    },
    look: async () => {},
    stops: fromTheOther,
  },
];

for (const { name, leave, look, stops } of whereItComes) {
  test(`run limit: the server's own limit that comes late, ${name}: the wait holds wherever a level is opened, without the message, and afterwards only a new tap sends`, async ({
    page,
    server,
    recorder,
  }) => {
    const [player, other] = await arrive(page, server);
    await build(page);
    const held = await holdTheLimit(page, server, player);
    const stood = await stopClock(page);
    await run(page).click();
    await expect.poll(held.isHeld).toBe(true);
    await leave(page);
    await expectLimitOfServer(await held.release());
    await look(page);
    // The run has ended for the app, and Run waits all the same.
    await expect(frameSign(page)).toHaveCount(0);
    await expectWaiting(page);

    let shown: readonly BlockType[] = [];
    for (const { go, program, isOther } of stops) {
      await go?.(page);
      if (isOther) {
        await expectRunsLeft(server, other);
      }
      shown = await expectHeld(page, recorder, program);
      await expect(message(page)).toBeEmpty();
    }
    expect(await pageTime(page)).toBe(stood);

    await passTheWait(page, realWait);
    await expect(message(page)).toBeEmpty();
    await expectOneTapOneRun(page, recorder, stops.at(-1)?.level ?? "", shown);
  });
}

test("run limit: a long wait for the address (replaced answer): it holds for every level and player until the last millisecond of the time and the margin, and afterwards only a new tap sends", async ({
  page,
  server,
  recorder,
}) => {
  const [player] = await arrive(page, server);
  // So that the first player has a second level to open.
  await solveBefore(server, player.id(), testTree, "explorer", 2);
  await build(page);
  await page.route(
    `**${runPath}`,
    (route) =>
      route.fulfill({
        status: 429,
        headers: { "Retry-After": "600" },
        json: { error: { code: "rate_limited", limit: "run_ip" } },
      }),
    { times: 1 },
  );
  const stood = await stopClock(page);
  await run(page).click();
  await expect(message(page)).toHaveText(errors.rateLimited.id);
  await expectHeld(page, recorder, built);
  await expect(message(page)).toHaveText(errors.rateLimited.id);
  await fromTheMap(page, 2);
  await expectHeld(page, recorder, []);
  await asPlayer(page, 1, 1);
  const shown = await expectHeld(page, recorder, []);
  await expect(message(page)).toBeEmpty();
  expect(await pageTime(page)).toBe(stood);

  await passTheWait(page, 600_000 + 1_000);
  await expectOneTapOneRun(page, recorder, first.id, shown);
});

test("run limit: a wait and a level of an older version meet: Run waits, and when the wait has passed it rests, with the words and the control that reads the level again", async ({
  page,
  server,
  recorder,
}) => {
  // The second player's run is refused by the limit, and its answer is kept back.
  const [, other] = await arrive(page, server, 1);
  const held = await holdTheLimit(page, server, other);
  const stood = await stopClock(page);
  await run(page).click();
  await expect.poll(held.isHeld).toBe(true);

  // The first player's run of the same level is refused for its version.
  await asPlayer(page, 0, 1);
  await build(page);
  const [content] = first.contents;
  const newer = { id: first.id, contents: [content, { ...content, starTarget: 9 }] as const };
  await importLevels(server, { ...testTree, explorer: [newer, ...testTree.explorer.slice(1)] });
  await run(page).click();
  const outdated = levelRefusals.levelChanged.id;
  const again = control(page, "tryAgain");
  await expect(message(page)).toHaveText(outdated);
  await expect(run(page)).toHaveAttribute("aria-disabled", "true");
  await expect(hourglass(page)).toHaveCount(0);

  // The limit comes: Run waits.
  await expectLimitOfServer(await held.release());
  await expectWaiting(page);
  await expect(message(page)).toHaveText(outdated);
  await expect(again).toBeVisible();
  await tapInVain(page);
  await paletteBlock(page, "move").click();
  await expect.poll(() => programOnPage(page)).toBe(written([...built, "move"]));
  expect(await pageTime(page)).toBe(stood);
  await page.clock.runFor(realWait - 1);
  await expectWaiting(page);

  // The wait has passed: Run rests, because this level has a new version.
  await page.clock.runFor(1);
  await expect(hourglass(page)).toHaveCount(0);
  await expect(run(page)).toHaveAttribute("aria-disabled", "true");
  await expect(message(page)).toHaveText(outdated);
  await expect(again).toBeVisible();
  await tapInVain(page);
  await page.clock.runFor(600_000);
  await expect(run(page)).toHaveAttribute("aria-disabled", "true");
  expect(runsSent(recorder)).toHaveLength(2);
});
