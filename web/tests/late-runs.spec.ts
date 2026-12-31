// Answers that come after the child has gone on, on the built app with a real Stepwise server: the
// answer to a run in every place where the child can be by then, and the late reading of a level and
// of the list that follows a success (GR-R6, GR-C3, INV-7, WR-C8, WR-P5).
//
// Every answer is the server's own; none is made by a test. It is kept back after the server has
// done the work, or the call is kept back before it reaches the server. A lost answer is one that
// never reaches the page. A test looks at the screen only when the app has read the answer, or has
// been told that there is none, so it cannot pass because nothing had come yet. Then the whole page
// is compared with what it was before, with the focus and the scroll position.
//
// Shown elsewhere and not here again: a late 429 (run-limit.spec.ts), a late 409 in a new visit
// (run-refusals.spec.ts), a program that is changed while its successful run waits
// (unfinished.spec.ts), and late answers that are not about playing (late-answers.spec.ts).
//
// The IDs here are real ones of temporary databases. A test gives only numbers, names of what
// differs and yes or no about them to expect().

import type { Page } from "@playwright/test";
import type { BlockType } from "../src/play/program.ts";
import { translations } from "../src/translations.ts";
import {
  answersRead,
  holdAnswers,
  holdCalls,
  silenceReadings,
  untilRead,
  watchAnswers,
} from "./support/held.ts";
import {
  importLevels,
  type LevelContent,
  solveBefore,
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
  board,
  card,
  cards,
  choice,
  control,
  counter,
  deleteOnServer,
  expectNoResult,
  expectResult,
  levelList,
  paletteBlock,
  picture,
  programOnPage,
  runControl,
} from "./support/visit-screens.ts";

const { blockNames, pictures, playbackPictures, resultPictures } = translations;

const runPath = "/api/v1/runs";

const test = base.extend({
  server: async ({ place }, use) => {
    const server = await startServer(place, { levels: writeTree(testTree) });
    await use(server);
    await server.stop();
  },
});

// Pages whose clock stands.
const stopped = new WeakSet<Page>();

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
});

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

// The two levels of the youngest pathway that are played here.
interface Level {
  readonly position: number;
  readonly id: string;
  // The way to its goal.
  readonly way: readonly BlockType[];
}

const levelAt = (
  position: number,
  { id, contents }: { readonly id: string; readonly contents: readonly [LevelContent] },
): Level => ({ position, id, way: contents[0].way.map(({ type }) => type) });

const firstLevel = levelAt(1, testLevels.wallsAndTurns);
const secondLevel = levelAt(2, testLevels.fewBlocks);

const levels = (page: Page) => page.locator("ol").getByRole("button");
const message = (page: Page) => page.getByRole("status").nth(1);
// The waiting sign of the frame, which stands while a run of the open player has not ended.
const frameSign = (page: Page) => picture(page, "waiting");
const run = (page: Page) => runControl(page, "run");
const hourglass = (page: Page) => run(page).locator("img[src*='/waiting-']");
const nextControl = (page: Page) =>
  page.getByRole("button", { name: resultPictures.nextLevel.id, exact: true });
const runsSent = (recorder: Recorder) => recorder.sent("POST", runPath);
const runOf = (levelId: string, version: number, program: readonly BlockType[]) => ({
  level_id: levelId,
  level_version: version,
  program: { blocks: program.map((type) => ({ type })) },
});
// The last run that the page has sent.
const lastRun = (recorder: Recorder) => JSON.parse(runsSent(recorder).at(-1) ?? "{}");

// A program as programOnPage gives it, with the place behind its last block.
const written = (blocks: readonly BlockType[]) =>
  [...blocks.map((block) => blockNames[block].id), "|"].join(" ");

async function build(page: Page, blocks: readonly BlockType[]): Promise<void> {
  for (const block of blocks) {
    await paletteBlock(page, block).click();
  }
}

async function openLevel(page: Page, position: number): Promise<void> {
  await levels(page)
    .nth(position - 1)
    .click();
  await expect(board(page)).toBeVisible();
}

// From the start screen to the map of a stored player.
async function openMap(page: Page, who: 0 | 1): Promise<void> {
  await card(page, who).click();
  await choice(page).click();
  await expect(levels(page).first()).toBeVisible();
}

// The one way back of a level, or of the settings.
async function toMap(page: Page): Promise<void> {
  await control(page, "back").click();
  await expect(control(page, "settings")).toBeVisible();
  await expect(levels(page).first()).toBeVisible();
}

async function toSettings(page: Page): Promise<void> {
  await control(page, "settings").click();
  await expect(control(page, "showCode")).toBeVisible();
}

// Two new players of this browser. The first one has solved every level before the position and
// is on the map.
async function arrive(
  page: Page,
  server: StepwiseServer,
  position = 1,
): Promise<{ readonly one: MadeProfile; readonly list: string }> {
  await watchAnswers(page);
  const [one, other] = await makeProfiles(server, "id", "id");
  if (one === undefined || other === undefined) {
    throw new Error("No players were made.");
  }
  if (position > 1) {
    await solveBefore(server, one.id(), testTree, "explorer", position);
  }
  const list = listOf([
    { profile: one, pathway: "explorer" },
    { profile: other, pathway: "explorer" },
  ]);
  await openWithList(page, list);
  await openMap(page, 0);
  return { one, list };
}

async function runToEnd(page: Page): Promise<void> {
  await run(page).click();
  await expect(runControl(page, "skip")).toHaveAttribute("aria-disabled", "false");
  await runControl(page, "skip").click();
}

async function expectWaiting(page: Page): Promise<void> {
  await expect(run(page)).toHaveAttribute("aria-disabled", "true");
  await expect(hourglass(page)).toBeVisible();
  await expect(frameSign(page)).toHaveCount(1);
}

async function expectReady(page: Page): Promise<void> {
  await expect(run(page)).toHaveAttribute("aria-disabled", "false");
  await expect(hourglass(page)).toHaveCount(0);
  await expect(frameSign(page)).toHaveCount(0);
}

// A level of the player whose run waits: Run shows that it waits, a tap and a key on it send
// nothing, and the editor takes one block more. Gives the program that is there then.
async function expectHeld(
  page: Page,
  recorder: Recorder,
  program: readonly BlockType[],
): Promise<readonly BlockType[]> {
  const tapInVain = async () => {
    await run(page).click({ force: true });
    await run(page).press("Enter");
  };
  await expectWaiting(page);
  await expect.poll(() => programOnPage(page)).toBe(written(program));
  await tapInVain();
  const longer: readonly BlockType[] = [...program, "turn_right"];
  await paletteBlock(page, "turn_right").click();
  await expect.poll(() => programOnPage(page)).toBe(written(longer));
  await expectWaiting(page);
  await tapInVain();
  await expectNoResult(page);
  expect(runsSent(recorder)).toHaveLength(1);
  return longer;
}

// One tap on the Run that is free again sends one run, of what is on the screen.
async function expectOneTapOneRun(
  page: Page,
  recorder: Recorder,
  levelId: string,
  program: readonly BlockType[],
): Promise<void> {
  const before = runsSent(recorder).length;
  const answered = page.waitForResponse((one) => new URL(one.url()).pathname === runPath);
  await run(page).click();
  expect((await answered).status()).toBe(200);
  expect(runsSent(recorder)).toHaveLength(before + 1);
  expect(lastRun(recorder)).toEqual(runOf(levelId, 1, program));
}

// Everything that the page shows, and where the child is on it: the words, the controls, the
// pictures, the message, every other part of the document, the focus, the scroll position, the
// address, the history, the language and the storage. The first call remembers it. A later one
// gives the names of what differs, and no value. endsWaiting: the waiting sign of the frame and the
// one of Run go meanwhile, which the caller asserts by itself, so they are left out of both.
function look(page: Page, first?: { readonly endsWaiting: boolean }): Promise<string[]> {
  return page.evaluate(
    ([isFirst, endsWaiting, runName]) => {
      const before = Reflect.get(window, "pageSeen");
      const isWithoutSigns = isFirst ? endsWaiting : before.endsWaiting;
      const main = document.querySelector("main") as HTMLElement;
      const body = document.body.cloneNode(true) as HTMLElement;
      if (isWithoutSigns) {
        for (const sign of body.querySelectorAll("img[src*='/waiting-']")) {
          sign.parentElement?.remove();
        }
        body.querySelector(`button[aria-label="${runName}"]`)?.removeAttribute("aria-disabled");
      }
      const all = (selector: string) => [...body.querySelectorAll(selector)];
      const now: Record<string, string> = {
        words: body.textContent ?? "",
        controls: all("button")
          .map((one) =>
            ["aria-label", "aria-pressed", "aria-disabled"].map((name) => one.getAttribute(name)),
          )
          .join("; "),
        pictures: all("img")
          .map((one) => `${one.getAttribute("src")} ${one.getAttribute("alt")}`)
          .join("; "),
        message: all("output")[1]?.innerHTML ?? "",
        "another part of the document": body.innerHTML,
        "scroll position": [
          `${window.scrollX} ${window.scrollY}`,
          ...[...document.querySelectorAll("*")]
            .filter((one) => one.scrollTop !== 0 || one.scrollLeft !== 0)
            .map((one) => `${one.tagName} ${one.scrollLeft} ${one.scrollTop}`),
        ].join("; "),
        address: window.location.href,
        history: String(window.history.length),
        language: document.documentElement.lang,
        storage: JSON.stringify(window.localStorage),
      };
      if (isFirst) {
        Reflect.set(window, "pageSeen", { now, endsWaiting, focus: document.activeElement });
        Reflect.set(main, "isSeen", true);
        return [];
      }
      return [
        ...(Reflect.get(main, "isSeen") === true ? [] : ["another visit"]),
        ...(before.focus === document.activeElement ? [] : ["focus"]),
        ...Object.keys(now).filter((key) => now[key] !== before.now[key]),
      ];
    },
    [first !== undefined, first?.endsWaiting === true, playbackPictures.run.id] as const,
  );
}

// Before the answer is let go. The window is made lower than the screen and scrolled to its end, and
// the focus is put on a control, so that a change of either would be seen.
async function remember(page: Page, endsWaiting = false): Promise<void> {
  await page.setViewportSize({ width: 1280, height: 360 });
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await page
    .getByRole("button")
    .last()
    .evaluate((element) => (element as HTMLElement).focus({ preventScroll: true }));
  const isToBeSeen = () =>
    page.evaluate(() => window.scrollY > 0 && document.activeElement?.tagName === "BUTTON");
  expect(await isToBeSeen()).toBe(true);
  await look(page, { endsWaiting });
}

const fullWindow = (page: Page) => page.setViewportSize({ width: 1280, height: 720 });

// The answer to the run that is tapped next, held back.
interface Waiting {
  count(): number;
  // Lets it come to the page.
  come(): Promise<void>;
}

interface Answer {
  readonly name: string;
  readonly program: (level: Level) => readonly BlockType[];
  readonly is401?: true;
  // What watchAnswers notes when the app has read it, or has been told that there is none.
  readonly read: string;
  hold(page: Page, server: StepwiseServer, player: MadeProfile): Promise<Waiting>;
}

// The answer as the server gave it at the tap. outcome: what it has to say, so that the test is
// about that kind of answer.
async function answered(
  page: Page,
  player: MadeProfile,
  outcome: "reached_goal" | "ended_short",
  end: "release" | "lose",
): Promise<Waiting> {
  const held = await holdAnswers(page, runPath, "POST", player, 1);
  return {
    count: held.count,
    async come() {
      expect(held.bodies.map((body) => body.outcome)).toEqual([outcome]);
      await held[end]();
    },
  };
}

const answers: readonly Answer[] = [
  {
    name: "success",
    program: ({ way }) => way,
    read: `POST ${runPath} 200`,
    hold: (page, _server, player) => answered(page, player, "reached_goal", "release"),
  },
  {
    name: "failure",
    program: () => ["move"],
    read: `POST ${runPath} 200`,
    hold: (page, _server, player) => answered(page, player, "ended_short", "release"),
  },
  {
    name: "401",
    program: () => ["move"],
    is401: true,
    read: `POST ${runPath} 401`,
    // The player is deleted only when the child is where the test wants them, so that no other call
    // learns of it first: the run is kept back before it reaches the server.
    async hold(page, server, player) {
      const held = await holdCalls(page, runPath, "POST", { owner: player, times: 1 });
      return {
        count: held.count,
        async come() {
          await deleteOnServer(server, player);
          // So that only the answer to the run can tell the app.
          await silenceReadings(page, player);
          await held.release();
        },
      };
    },
  },
  {
    name: "lost answer",
    // A run that the server has judged and saved, which the app never learns.
    program: ({ way }) => way,
    read: `POST ${runPath} lost`,
    hold: (page, _server, player) => answered(page, player, "reached_goal", "lose"),
  },
];

interface Place {
  readonly name: string;
  // The level on which Run is tapped.
  readonly runs: Level;
  // From there to the place.
  readonly go: (page: Page) => Promise<void>;
  // A level of the player of the run, which is shown there.
  readonly level?: Level;
  // Whether another player is open there.
  readonly isOther?: true;
}

const places: readonly Place[] = [
  { name: "on the map", runs: firstLevel, go: toMap },
  {
    name: "in the settings",
    runs: firstLevel,
    async go(page) {
      await toMap(page);
      await toSettings(page);
    },
  },
  {
    name: "on the level of another player",
    runs: firstLevel,
    isOther: true,
    async go(page) {
      await toMap(page);
      await control(page, "home").click();
      await openMap(page, 1);
      await openLevel(page, 1);
    },
  },
  {
    name: "on another level",
    runs: secondLevel,
    level: firstLevel,
    async go(page) {
      await toMap(page);
      await openLevel(page, firstLevel.position);
    },
  },
  {
    name: "in a new visit of the level",
    runs: firstLevel,
    level: firstLevel,
    async go(page) {
      await toMap(page);
      await openLevel(page, firstLevel.position);
    },
  },
];

// The run of the player who is open now is not held by the run of the other one: it is sent at
// once, and what comes is its own.
async function expectOwnRun(page: Page, recorder: Recorder): Promise<void> {
  await expectReady(page);
  await build(page, ["turn_right"]);
  const before = runsSent(recorder).length;
  await runToEnd(page);
  await expectResult(page, "explorer", "ended_short");
  expect(runsSent(recorder)).toHaveLength(before + 1);
  expect(lastRun(recorder)).toEqual(runOf(firstLevel.id, 1, ["turn_right"]));
}

// The start screen with the card of the first player marked and the other one as it was.
async function expectMarkedCard(page: Page, list: string): Promise<void> {
  const mark = new RegExp(`${pictures.notFound.id}, ${pictures.removeCard.id}$`);
  await expect(cards(page)).toHaveCount(2);
  await expect(card(page, 0)).toHaveAccessibleName(mark);
  await expect(card(page, 1)).not.toHaveAccessibleName(new RegExp(pictures.notFound.id));
  // The mark is in memory only, and nothing is taken away (WR-P5).
  expect((await storedList(page)) === list).toBe(true);
}

function titleOf(answer: Answer, place: Place): string {
  const start = `late runs: ${answer.name} that comes ${place.name}`;
  const other = "whose own run is sent at once and answered as its own";
  const own =
    "Run waits there for the old run, a change of the program works and a tap sends nothing";
  if (place.isOther) {
    const end = answer.is401
      ? "marks the card of its own player only, and the screen stays"
      : "changes nothing there";
    return `${start}, ${other}, ${end}`;
  }
  if (answer.is401) {
    const before = place.level === undefined ? "" : `: ${own}, and then it`;
    return `${start}${before} leads to the start screen with the card marked`;
  }
  return place.level === undefined
    ? `${start} changes nothing there`
    : `${start}: ${own}, then only the waiting signs go, and one tap sends one run`;
}

for (const answer of answers) {
  for (const place of places) {
    test(titleOf(answer, place), async ({ page, server, recorder }) => {
      const leadsAway = answer.is401 === true && place.isOther !== true;
      const { one, list } = await arrive(page, server, place.runs.position);
      await openLevel(page, place.runs.position);
      const sent = answer.program(place.runs);
      await build(page, sent);
      const waiting = await answer.hold(page, server, one);
      await run(page).click();
      await expect.poll(waiting.count).toBe(1);
      await place.go(page);

      let shown: readonly BlockType[] = [];
      if (place.level !== undefined) {
        // What the child had on that level: the program that was sent, or none.
        shown = await expectHeld(page, recorder, place.level === place.runs ? sent : []);
      }
      if (place.isOther) {
        await expectOwnRun(page, recorder);
      }
      const runs = place.isOther ? 2 : 1;
      expect(runsSent(recorder)).toHaveLength(runs);
      await recorder.findings();
      const requests = recorder.requests.length;

      await remember(page, place.level !== undefined);
      // The other player's own run has been read too.
      const read = await answersRead(page, answer.read);
      await waiting.come();
      await untilRead(page, answer.read, read + 1);

      if (leadsAway) {
        await expect(control(page, "newPlayer")).toBeVisible();
        await expectMarkedCard(page, list);
        await expect(message(page)).toBeEmpty();
        await expect(board(page)).toHaveCount(0);
        await expect(page.locator("main ol")).toHaveCount(0);
        expect(runsSent(recorder)).toHaveLength(1);
        return;
      }
      if (place.level !== undefined) {
        await expectReady(page);
      }
      expect(await look(page)).toEqual([]);
      // The late answer has sent nothing (GR-R2).
      await recorder.findings();
      expect(recorder.requests).toHaveLength(requests);
      await fullWindow(page);

      if (place.level !== undefined) {
        // No playback of the old answer, also after a success.
        await expectNoResult(page);
        for (const name of ["pause", "backToStart", "skip"] as const) {
          await expect(runControl(page, name)).toHaveAttribute("aria-disabled", "true");
        }
        await expectOneTapOneRun(page, recorder, place.level.id, shown);
      }
      if (answer.is401) {
        await toMap(page);
        await control(page, "home").click();
        await expect(control(page, "newPlayer")).toBeVisible();
        await expectMarkedCard(page, list);
      }
    });
  }
}

// The time of a run, after which it counts as lost.
const runLimit = 25_000;

test("late runs: a run without any answer ends after its 25 s as lost: until then Run waits in a new visit of the level, then it is free there without a message, and only a new tap sends", async ({
  page,
  server,
  recorder,
}) => {
  await page.clock.install();
  await arrive(page, server);
  await openLevel(page, 1);
  await build(page, firstLevel.way);
  // The first run stays here: it gets no answer at all.
  const held = await holdCalls(page, runPath, "POST", { times: 1 });
  await page.clock.pauseAt(Date.now() + 60_000);
  stopped.add(page);
  const stood = await page.evaluate(() => Date.now());
  await run(page).click();
  await expect.poll(held.count).toBe(1);
  await toMap(page);
  await openLevel(page, 1);
  const shown = await expectHeld(page, recorder, firstLevel.way);
  expect(await page.evaluate(() => Date.now())).toBe(stood);

  await remember(page, true);
  await page.clock.runFor(runLimit - 1);
  await expectWaiting(page);
  expect(await answersRead(page, `POST ${runPath} lost`)).toBe(0);
  await page.clock.runFor(1);
  await untilRead(page, `POST ${runPath} lost`);
  await expectReady(page);
  expect(await look(page)).toEqual([]);
  await expect(message(page)).toBeEmpty();
  await page.clock.runFor(600_000);
  await expectReady(page);
  expect(await look(page)).toEqual([]);
  expect(runsSent(recorder)).toHaveLength(1);

  await fullWindow(page);
  await expectOneTapOneRun(page, recorder, firstLevel.id, shown);
});

test("late runs: a success that the server saves after the map was read changes nothing on that map, which may still show the level open; the next reading shows it solved, and the unchanged program is gone at the next opening", async ({
  page,
  server,
  recorder,
}) => {
  await arrive(page, server);
  await openLevel(page, 1);
  await build(page, firstLevel.way);
  // The run waits before it reaches the server, so the map is read before the save.
  const held = await holdCalls(page, runPath, "POST");
  await run(page).click();
  await expect.poll(held.count).toBe(1);
  await toMap(page);
  const first = levels(page).first();
  const named = (name: string) => new RegExp(`^${name}, 1`);
  await expect(first).toHaveAccessibleName(named(pictures.levelCurrent.id));
  await remember(page);
  await held.release();
  await untilRead(page, `POST ${runPath} 200`);
  expect(await look(page)).toEqual([]);
  await expect(first).toHaveAccessibleName(named(pictures.levelCurrent.id));

  await fullWindow(page);
  await toSettings(page);
  await toMap(page);
  await expect(first).toHaveAccessibleName(named(pictures.levelSolved.id));
  await openLevel(page, 1);
  await expect.poll(() => programOnPage(page)).toBe("|");
  await expectNoResult(page);
  await expectReady(page);
  expect(runsSent(recorder)).toHaveLength(1);
});

const levelPath = `/api/v1/levels/${firstLevel.id}`;

// Lets the held answer come and compares the screen after the app has read it: nothing of it may be
// there, and nothing may be sent for it.
async function expectNothingOf(
  page: Page,
  recorder: Recorder,
  held: { release(): Promise<void> },
  read: string,
): Promise<void> {
  await recorder.findings();
  const requests = recorder.requests.length;
  await remember(page);
  const before = await answersRead(page, read);
  await held.release();
  await untilRead(page, read, before + 1);
  expect(await look(page)).toEqual([]);
  await recorder.findings();
  expect(recorder.requests).toHaveLength(requests);
  await fullWindow(page);
}

test("late runs: the reading of a level that comes late changes nothing on the map, in the settings or on another level", async ({
  page,
  server,
  recorder,
}) => {
  await arrive(page, server, 2);
  const elsewhere: readonly (readonly [(page: Page) => Promise<void>, boolean])[] = [
    [async () => {}, false],
    [toSettings, true],
    [(there) => openLevel(there, 2), true],
  ];
  for (const [go, isAway] of elsewhere) {
    const held = await holdAnswers(page, levelPath, "GET", undefined, 1);
    await levels(page).first().click();
    await expect.poll(held.count).toBe(1);
    await expect(board(page)).toHaveCount(0);
    await toMap(page);
    await go(page);
    await expectNothingOf(page, recorder, held, `GET ${levelPath} 200`);
    if (isAway) {
      await toMap(page);
    }
  }
  expect(runsSent(recorder)).toHaveLength(0);
});

const [walls] = testLevels.wallsAndTurns.contents as readonly [LevelContent];

test("late runs: the reading of a level that comes late does not appear in a new visit of it, which has the newer version and runs that one", async ({
  page,
  server,
  recorder,
}) => {
  await arrive(page, server);
  const held = await holdAnswers(page, levelPath, "GET", undefined, 1);
  await levels(page).first().click();
  await expect.poll(held.count).toBe(1);
  await toMap(page);
  // A second version with a shorter longest program.
  const contents = [walls, { ...walls, maxBlocks: 11 }] as const;
  await importLevels(server, {
    ...testTree,
    explorer: [{ id: firstLevel.id, contents }, ...testTree.explorer.slice(1)],
  });
  await openLevel(page, 1);
  await expect(counter(page)).toHaveText("0/11");
  await build(page, ["move"]);
  await expectNothingOf(page, recorder, held, `GET ${levelPath} 200`);
  await expect(counter(page)).toHaveText("1/11");
  const answered = page.waitForResponse((one) => new URL(one.url()).pathname === runPath);
  await run(page).click();
  expect((await answered).status()).toBe(200);
  expect(runsSent(recorder)).toHaveLength(1);
  expect(lastRun(recorder)).toEqual(runOf(firstLevel.id, 2, ["move"]));
});

// Solves the level that is shown, with the list that follows the success held back.
async function solveWithHeldList(page: Page, { way }: Level) {
  await build(page, way);
  const held = await holdAnswers(page, levelList, "GET", undefined, 1);
  await runToEnd(page);
  await expect.poll(held.count).toBe(1);
  // In the place of the next level.
  await expect(picture(page, "waiting")).toHaveCount(1);
  await expect(nextControl(page)).toHaveCount(0);
  return held;
}

test("late runs: the list after a success that comes late changes nothing on the map, in the settings or in a new visit of the level, which has no next level", async ({
  page,
  server,
  recorder,
}) => {
  await arrive(page, server);
  await openLevel(page, 1);
  const elsewhere: readonly (readonly [string, (page: Page) => Promise<void>])[] = [
    ["map", toMap],
    [
      "settings",
      async (there) => {
        await toMap(there);
        await toSettings(there);
      },
    ],
    [
      "new visit",
      async (there) => {
        await toMap(there);
        await openLevel(there, 1);
      },
    ],
  ];
  for (const [where, go] of elsewhere) {
    const held = await solveWithHeldList(page, firstLevel);
    await go(page);
    await expectNothingOf(page, recorder, held, `GET ${levelList} 200`);
    await expect(nextControl(page)).toHaveCount(0);
    if (where === "new visit") {
      await expectNoResult(page);
    } else {
      if (where === "settings") {
        await toMap(page);
      }
      await openLevel(page, 1);
    }
  }
  expect(runsSent(recorder)).toHaveLength(elsewhere.length);
});

test("late runs: the list after a success that comes late on another level gives the success there no next level, which comes with its own list", async ({
  page,
  server,
  recorder,
}) => {
  await arrive(page, server);
  await openLevel(page, 1);
  const older = await solveWithHeldList(page, firstLevel);
  await toMap(page);
  await openLevel(page, 2);
  const own = await solveWithHeldList(page, secondLevel);

  await expectNothingOf(page, recorder, older, `GET ${levelList} 200`);
  await expect(nextControl(page)).toHaveCount(0);
  await expect(picture(page, "waiting")).toHaveCount(1);
  await expectResult(page, "explorer", "reached_goal", "id", "earned");

  await own.release();
  await nextControl(page).click();
  await expect(page.locator("main p[translate='no']")).toHaveText("3");
  await expect(board(page)).toBeVisible();
  expect(runsSent(recorder)).toHaveLength(2);
});
