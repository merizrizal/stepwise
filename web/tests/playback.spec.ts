// The playback in every state, on the built app with a real Stepwise server: what each control, Run
// and the editor do before, during and after it; each step against the answer that the page
// received; a wall and an edge in each direction; 200 steps; and what is announced. The time of
// the page stands, so a step passes only when a test lets it pass, and no test sleeps. Answers
// that a test makes or changes itself are named as replaced.

import type { Locator, Page } from "@playwright/test";
import type { TraceStep } from "../src/api/play-answers.ts";
import type { Language, Pathway } from "../src/keys.ts";
import type { BlockType } from "../src/play/program.ts";
import { translations } from "../src/translations.ts";
import { holdAnswers } from "./support/held.ts";
import {
  importLevels,
  type LevelContent,
  solveBefore,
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
  characterAt,
  choice,
  control,
  expectNoResult,
  expectResult,
  paletteBlock,
  programBlocks,
  resultArea,
  runControl,
  type ShownStar,
} from "./support/visit-screens.ts";

const { editorPictures, errors, hintPictures, hintTexts, levelRefusals, resultPictures } =
  translations;

const runPath = "/api/v1/runs";
const levelList = "/api/v1/pathways/explorer/levels";

const test = base.extend({
  server: async ({ place }, use) => {
    const server = await startServer(place, { levels: writeTree(testTree) });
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

// From now on the time of the page passes only when the test says so. The clock has to be installed
// before the page is opened.
async function stopClock(page: Page): Promise<void> {
  await page.clock.pauseAt(Date.now() + 60_000);
  stopped.add(page);
}

const pass = (page: Page, milliseconds: number) => page.clock.runFor(milliseconds);
// The time of one step (GR-A4).
const stepTime = 400;

interface Cell {
  readonly x: number;
  readonly y: number;
  readonly direction: string;
}

// The parts of an answer to a run that a test compares the page with, as the page received them.
interface Answer {
  readonly outcome: keyof typeof hintTexts | "reached_goal";
  readonly steps: readonly TraceStep[];
}

const levelButtons = (page: Page) => page.locator("ol").getByRole("button");

// Gives where the character starts, from the answer to the reading of the level that the page got.
async function openLevel(page: Page, position: number, language: Language = "id"): Promise<Cell> {
  const read = page.waitForResponse((one) =>
    new URL(one.url()).pathname.startsWith("/api/v1/levels/"),
  );
  await levelButtons(page)
    .nth(position - 1)
    .click();
  const { start } = await (await read).json();
  await expect(board(page, language)).toBeVisible();
  return start;
}

// A new player who has solved every level before this one, on the screen of this one.
async function arriveAt(
  page: Page,
  server: StepwiseServer,
  pathway: Pathway,
  position = 1,
  language: Language = "id",
): Promise<Cell> {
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
  return openLevel(page, position, language);
}

// A tap on a block of the palette, or on a control of the editor.
type Tap = BlockType | "placeOn" | "more";

const editorControl = (page: Page, name: keyof typeof editorPictures, language: Language = "id") =>
  page.getByRole("button", { name: editorPictures[name][language], exact: true });

async function build(page: Page, taps: readonly Tap[], language: Language = "id"): Promise<void> {
  for (const tap of taps) {
    const target =
      tap === "placeOn" || tap === "more"
        ? editorControl(page, tap, language)
        : paletteBlock(page, tap, language);
    await target.click();
  }
}

// Takes this many blocks from the end of a program without a repeat.
async function removeLast(page: Page, count: number): Promise<void> {
  for (let taken = 0; taken < count; taken += 1) {
    await programBlocks(page).last().click();
    await editorControl(page, "remove").click();
  }
}

const runsSent = (recorder: Recorder) => recorder.sent("POST", runPath);
// Every call of the app to the server so far.
const calls = (recorder: Recorder) =>
  recorder.requests.filter(({ url }) => url.includes("/api/")).length;

const rests = (target: Locator, isResting = true) =>
  expect(target).toHaveAttribute("aria-disabled", String(isResting));

// Taps Run and gives the answer that the page received, once the app has it.
async function runTo(page: Page, language: Language = "id"): Promise<Answer> {
  const answered = page.waitForResponse((one) => new URL(one.url()).pathname === runPath);
  await runControl(page, "run", language).click();
  const answer: Answer = await (await answered).json();
  if (answer.steps.length > 0) {
    await rests(runControl(page, "pause", language), false);
  } else {
    await expect(resultArea(page).locator("img")).toHaveCount(1);
  }
  return answer;
}

// The paths of the blocks that are marked as running, as the lists of the program nest them.
const markedBlocks = (page: Page): Promise<string[]> =>
  page.locator("li[aria-current='step']").evaluateAll((marked) =>
    marked.map((block) => {
      const path: number[] = [];
      for (let at: Element | null = block; at; at = at.parentElement?.closest("li") ?? null) {
        const list = [...(at.parentElement as Element).children];
        path.unshift(list.filter((one) => one.querySelector(":scope > button")).indexOf(at));
      }
      return path.join(".");
    }),
  );

// As characterAt says it.
const where = ({ x, y, direction }: Cell) => `${x},${y} ${direction}`;

// The character and the marked block are those of the start, step 0, or of this step of the answer.
async function expectPicture(
  page: Page,
  start: Cell,
  { steps }: Answer,
  step: number,
  language: Language = "id",
): Promise<void> {
  const entry = steps[step - 1];
  const character = expect.poll(() => characterAt(page, language), {
    message: `the character at step ${step}`,
    intervals: [50],
  });
  await character.toBe(where(entry ? { ...entry.position, direction: entry.direction } : start));
  expect(await markedBlocks(page), `the block of step ${step}`).toEqual(
    entry ? [entry.block.join(".")] : [],
  );
}

// The same, while no result is shown: then nothing of one is in the document (GR-R3).
async function expectStep(
  page: Page,
  start: Cell,
  answer: Answer,
  step: number,
  language: Language = "id",
): Promise<void> {
  await expectPicture(page, start, answer, step, language);
  await expectNoResult(page);
}

// The result of the answer is shown, with the character where its last step left it and no block
// marked as running.
async function expectEnd(
  page: Page,
  start: Cell,
  answer: Answer,
  pathway: Pathway,
  language: Language = "id",
  star?: ShownStar,
): Promise<void> {
  await expectResult(page, pathway, answer.outcome, language, star);
  const last = answer.steps.at(-1);
  const at = last ? { ...last.position, direction: last.direction } : start;
  await expect.poll(() => characterAt(page, language), { intervals: [50] }).toBe(where(at));
  await expect(page.locator("li[aria-current='step']")).toHaveCount(0);
}

// What a screen reader is told, from the start of the page: each change in each live region, with
// the words and the names of pictures that came into it, "" where something only went away; and
// each arrival of the focus at something that is no control and no screen, with its name and what
// it holds. The result of a run is told in the second way and has the region "result".
interface Told {
  readonly region: string;
  readonly said: string;
}

async function recordAnnouncements(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const told: { region: string; said: string }[] = [];
    Reflect.set(window, "told", told);
    const live =
      'output, [role="status"], [role="alert"], [role="log"], [aria-live]:not([aria-live="off"])';
    // The live regions of the play screen, in the order in which they stand, and the place of
    // the result, which is none of them.
    const names = ["waiting", "message", "line", "answer"];
    const result = "main div[tabindex='-1']";
    const nameOf = (region: Element) => {
      if (region.matches(result)) {
        return "result";
      }
      const at = [...document.querySelectorAll(live)].indexOf(region);
      return names[at] ?? `region ${at}`;
    };
    const words = (node: Node): string => {
      if (!(node instanceof Element)) {
        return node.textContent ?? "";
      }
      const own = node.getAttribute("aria-label") ?? node.getAttribute("alt") ?? "";
      return own + [...node.childNodes].map(words).join("");
    };
    const tell = (region: Element, came: readonly Node[]) =>
      told.push({ region: nameOf(region), said: came.map(words).join("").trim() });
    // A name that is set by other elements is said as well as what the element holds.
    const named = (element: Element) =>
      (element.getAttribute("aria-labelledby") ?? "")
        .split(" ")
        .map((id) => document.getElementById(id))
        .map((one) => (one === null ? "" : words(one)))
        .join("");
    document.addEventListener("focusin", ({ target }) => {
      if (target instanceof Element && !target.matches("button, main")) {
        const region = target.matches(result) ? "result" : "focus";
        told.push({ region, said: (named(target) + words(target)).trim() });
      }
    });
    new MutationObserver((changes) => {
      for (const { type, target, addedNodes } of changes) {
        const element = target instanceof Element ? target : target.parentElement;
        const around = element?.closest(live);
        if (around) {
          tell(around, type === "childList" ? [...addedNodes] : [target]);
          continue;
        }
        // A region that comes with what it holds.
        for (const node of addedNodes) {
          if (node instanceof Element) {
            const regions = [...(node.matches(live) ? [node] : []), ...node.querySelectorAll(live)];
            for (const region of regions) {
              tell(region, [region]);
            }
          }
        }
      }
    }).observe(document, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: ["alt", "aria-label", "aria-live", "role"],
    });
  });
}

// What was told since the last call.
const toldNow = (page: Page): Promise<Told[]> =>
  page.evaluate(() => (Reflect.get(window, "told") as Told[]).splice(0));
// Only what a screen reader would say.
const saidNow = async (page: Page) => (await toldNow(page)).filter(({ said }) => said !== "");
// From the start of the page until now, nothing of a result was said.
const expectNoResultTold = async (page: Page) => {
  const said = await saidNow(page);
  expect(said.length, "the record hears the page").toBeGreaterThan(0);
  expect(said.filter(({ region }) => region === "result")).toEqual([]);
};

// The controls and Run in each state, and the editor (GR-A10, GR-E13, GR-R4, GR-R5, GR-S7), written
// from those rules and not from the code. null: it rests, and a tap does nothing. "waits": Run
// rests with the hourglass.
interface Row {
  readonly hold: "pauses" | "goes on" | null;
  readonly back: "to the start" | null;
  readonly skip: "to the end" | null;
  readonly run: "sends" | "waits" | null;
  readonly editor: "changes" | null;
}

const nothingToPlay = { hold: null, back: null, skip: null } as const;
const free = { ...nothingToPlay, run: "sends", editor: "changes" } as const;
const playing = {
  hold: "pauses",
  back: "to the start",
  skip: "to the end",
  run: null,
  editor: null,
} as const;
const held = { ...playing, hold: "goes on" } as const;

const table = {
  "with the result of an answer without steps": free,
  "before a run": free,
  "while a run waits for its answer": { ...nothingToPlay, run: "waits", editor: null },
  "after a change of the program": free,
  "after a lost answer": free,
  "after a refused run that can be sent again": free,
  "after a refused run that no other can follow": { ...free, run: null },
  "while the playback runs": playing,
  "while the playback is held": held,
  "while the playback is held at the start": { ...held, back: null },
  "with the result shown": { ...free, back: "to the start" },
  "while the playback is repeated": playing,
} satisfies Record<string, Row>;

type State = keyof typeof table;

// Where the page stands in the playback, for the states that have one.
interface Stands {
  readonly start: Cell;
  readonly answer: Answer;
  readonly step: number;
}

// Brings the page to a state, from wherever it is after a tap of the test.
type Reach = () => Promise<Stands>;

const columns = ["hold", "back", "skip", "run", "editor"] as const;

// The four controls of a run. The second one has two names.
function runTargets(page: Page) {
  return {
    run: runControl(page, "run"),
    hold: runControl(page, "pause").or(runControl(page, "goOn")),
    back: runControl(page, "backToStart"),
    skip: runControl(page, "skip"),
  };
}

// What a child can tap in the editor while a block is chosen: a block of the palette, a placed
// block, a control of the place and one of the block.
async function editorTargets(page: Page): Promise<Locator[]> {
  const targets = [
    paletteBlock(page, "move"),
    editorControl(page, "placeBack"),
    editorControl(page, "remove"),
  ];
  return (await programBlocks(page).count()) > 0
    ? [...targets, programBlocks(page).last()]
    : targets.slice(0, 2);
}

// Every block and control of the editor says that it rests.
const editorAwake = (page: Page) =>
  page.locator("main button").evaluateAll(
    (all, names) => {
      const awake = all.filter((one) => one.getAttribute("aria-disabled") !== "true");
      return awake
        .map((one) => one.getAttribute("aria-label") ?? "")
        .filter((name) => !names.includes(name));
    },
    [
      translations.pictures.back.id,
      translations.pictures.home.id,
      ...Object.values(translations.playbackPictures).map(({ id }) => id),
      translations.pictures.goOn.id,
    ],
  );

// One row of the table: first every cell that rests, on one and the same page, then every cell
// that does something, each from the state reached anew.
async function expectRow(
  page: Page,
  recorder: Recorder,
  state: State,
  reach: Reach,
): Promise<void> {
  const row: Row = table[state];
  const at = (column: string) => `${state}: ${column}`;
  await reach();

  const before = await page.locator("#root").innerHTML();
  const sent = calls(recorder);
  const resting = columns.filter((column) => row[column] === null || row[column] === "waits");
  for (const column of resting) {
    const targets = column === "editor" ? await editorTargets(page) : [runTargets(page)[column]];
    for (const target of targets) {
      await expect(target, at(column)).toHaveAttribute("aria-disabled", "true");
      await target.click({ force: true });
      expect(await page.locator("#root").innerHTML(), at(column)).toBe(before);
    }
  }
  if (row.editor === null) {
    expect(await editorAwake(page), at("editor")).toEqual([]);
  }
  await expect(
    runControl(page, "run").locator("img[src*='/waiting-']"),
    at("the hourglass of Run"),
  ).toHaveCount(row.run === "waits" ? 1 : 0);
  expect(calls(recorder), at("calls after taps on what rests")).toBe(sent);

  for (const column of columns) {
    const effect = row[column];
    if (effect === null || effect === "waits") {
      continue;
    }
    const { start, answer, step } = await reach();
    const blocks = await programBlocks(page).count();
    const runs = runsSent(recorder).length;
    const target = column === "editor" ? paletteBlock(page, "move") : runTargets(page)[column];
    await expect(target, at(column)).toHaveAttribute("aria-disabled", "false");
    await target.click();
    if (effect === "pauses") {
      await expect(runControl(page, "goOn"), at(column)).toBeVisible();
      await pass(page, 5 * stepTime);
      await expectStep(page, start, answer, step);
    } else if (effect === "goes on") {
      await expect(runControl(page, "pause"), at(column)).toBeVisible();
      await pass(page, stepTime);
      await expectStep(page, start, answer, step + 1);
    } else if (effect === "to the start") {
      await expect(runControl(page, "goOn"), at(column)).toBeVisible();
      await pass(page, 5 * stepTime);
      await expectStep(page, start, answer, 0);
    } else if (effect === "to the end") {
      await expectEnd(page, start, answer, "explorer");
      await rests(runControl(page, "skip"));
    } else if (effect === "sends") {
      await expect.poll(() => runsSent(recorder).length, at(column)).toBe(runs + 1);
      // A new run takes what was there away: it plays from the start, or without steps it has
      // its result at once.
      if (blocks === 0) {
        await expectResult(page, "explorer", "ended_short");
      } else {
        await rests(runControl(page, "pause"), false);
        await expectNoResult(page);
        await expect.poll(() => characterAt(page), at(column)).toBe(where(start));
      }
    } else {
      // The editor: one block more, and whatever was played is gone.
      await expect(programBlocks(page), at(column)).toHaveCount(blocks + 1);
      await expectNoResult(page);
      await expect.poll(() => characterAt(page), at(column)).toBe(where(start));
      await rests(runControl(page, "backToStart"));
      // As it was, for the state that is reached next.
      await removeLast(page, 1);
    }
  }
}

// The way to the map and back: a new visit, without a playback, with the program that was kept.
async function visitAgain(page: Page): Promise<Cell> {
  await control(page, "back").click();
  return openLevel(page, 1);
}

// Three moves on the first level of Explorer: two steps, and the third meets the wall.
const intoTheWall = ["move", "move", "move"] as const;
const noAnswer: Answer = { outcome: "ended_short", steps: [] };

test("playback: in every state with nothing to play pause or go on, back to start, skip, Run and the editor are tapped and rest or do what the table says, also after an answer without steps (replaced answers for a lost and a refused run)", async ({
  page,
  server,
  recorder,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.clock.install();
  const start = await arriveAt(page, server, "explorer");
  await stopClock(page);
  const stands = { start, answer: noAnswer, step: 0 };
  const chooseFirst = () => programBlocks(page).first().click();
  const fresh = async () => {
    await visitAgain(page);
    await chooseFirst();
  };

  // While the program is empty.
  await expectRow(page, recorder, "with the result of an answer without steps", async () => {
    await visitAgain(page);
    await runTo(page);
    await expectResult(page, "explorer", "ended_short");
    return stands;
  });

  await visitAgain(page);
  await build(page, intoTheWall);
  await expectRow(page, recorder, "before a run", async () => {
    await fresh();
    await expectNoResult(page);
    return stands;
  });

  const answers = await holdAnswers(page, runPath, "POST");
  await expectRow(page, recorder, "while a run waits for its answer", async () => {
    await fresh();
    await runControl(page, "run").click();
    await expect.poll(answers.count).toBe(1);
    return stands;
  });
  await answers.release();
  await rests(runControl(page, "skip"), false);
  await page.unroute(`**${runPath}`);

  await expectRow(page, recorder, "after a change of the program", async () => {
    await fresh();
    await runTo(page);
    await runControl(page, "skip").click();
    await expectResult(page, "explorer", "hit_wall");
    // A block more and the same block away again: a change takes the result and the playback.
    await build(page, ["move"]);
    await removeLast(page, 1);
    await chooseFirst();
    await expectNoResult(page);
    return stands;
  });

  for (const [state, answer] of [
    ["after a lost answer", "lost"],
    ["after a refused run that can be sent again", "refused"],
  ] as const) {
    await expectRow(page, recorder, state, async () => {
      await fresh();
      await page.route(
        `**${runPath}`,
        (route) =>
          answer === "lost"
            ? route.abort("connectionreset")
            : route.fulfill({ status: 422, json: { error: { code: "invalid_program" } } }),
        { times: 1 },
      );
      await runControl(page, "run").click();
      await expect(page.getByRole("status").nth(1)).toHaveText(errors.general.id);
      return stands;
    });
  }

  // A version more of the level with each call, by an import beside the running server, so that
  // the level that was read is an old one each time the state is reached.
  const [content] = testLevels.wallsAndTurns.contents as readonly [LevelContent];
  const versions = [content];
  const addVersion = () => {
    versions.push({ ...content, maxBlocks: content.maxBlocks - versions.length });
    const changed = { id: testLevels.wallsAndTurns.id, contents: versions };
    return importLevels(server, {
      ...testTree,
      explorer: [changed, ...testTree.explorer.slice(1)],
    });
  };
  await expectRow(page, recorder, "after a refused run that no other can follow", async () => {
    await fresh();
    await addVersion();
    await runControl(page, "run").click();
    await expect(page.getByRole("status").nth(1)).toHaveText(levelRefusals.levelChanged.id);
    return stands;
  });
});

test("playback: in every state of a playback, running, held, held at the start, with the result and repeated, pause or go on, back to start, skip, Run and the editor are tapped and rest or do what the table says", async ({
  page,
  server,
  recorder,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.clock.install();
  await arriveAt(page, server, "explorer");
  await build(page, intoTheWall);
  await stopClock(page);
  // A new visit with a chosen block, a run, and the taps and the time that lead to the state.
  const reach =
    (step: number, ...further: (() => Promise<unknown>)[]): Reach =>
    async () => {
      const start = await visitAgain(page);
      await programBlocks(page).first().click();
      const answer = await runTo(page);
      for (const act of further) {
        await act();
      }
      return { start, answer, step };
    };
  const oneStep = () => pass(page, stepTime);
  const tap = (name: "pause" | "goOn" | "backToStart" | "skip") => () =>
    runControl(page, name).click();

  await expectRow(page, recorder, "while the playback runs", reach(1, oneStep));
  await expectRow(page, recorder, "while the playback is held", reach(1, oneStep, tap("pause")));
  await expectRow(
    page,
    recorder,
    "while the playback is held at the start",
    reach(0, oneStep, tap("backToStart")),
  );
  await expectRow(page, recorder, "with the result shown", reach(3, tap("skip")));
  await expectRow(
    page,
    recorder,
    "while the playback is repeated",
    reach(1, tap("skip"), tap("backToStart"), tap("goOn"), oneStep),
  );
});

test("playback: at the first, a middle and the last step pause, go on, back to start and skip do what they say, back to start after a success and after a failure plays the same answer again, and no request is sent", async ({
  page,
  server,
  recorder,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await recordAnnouncements(page);
  await page.clock.install();
  const start = await arriveAt(page, server, "explorer");
  const [{ way }] = testLevels.wallsAndTurns.contents as readonly [LevelContent];
  await build(
    page,
    way.map(({ type }) => type),
  );
  await stopClock(page);
  await expectNoResultTold(page);
  // The map read the list too, so the readings are counted from the run on.
  const listReads = () => recorder.sent("GET", levelList).length;
  const readBefore = listReads();
  const answer = await runTo(page);
  expect([answer.outcome, answer.steps.length]).toEqual(["reached_goal", 8]);
  expect(listReads()).toBe(readBefore);
  const sent = calls(recorder);
  // What is told when Run is tapped is about the wait only.
  expect((await saidNow(page)).map(({ region }) => region)).toEqual(["waiting"]);

  let shown = 0;
  const expectShown = async () => {
    // The way of the level earns the star.
    await expectEnd(page, start, answer, "explorer", "id", "earned");
    shown += 1;
  };
  const tap = async (name: "pause" | "goOn" | "backToStart" | "skip") => {
    await runControl(page, name).click();
  };
  const goTo = async (step: number) => {
    await pass(page, step * stepTime);
    await expectStep(page, start, answer, step);
  };
  // Back to the start, where the playback is held, and on to this step again.
  const again = async (step: number) => {
    await tap("backToStart");
    await pass(page, 5 * stepTime);
    await expectStep(page, start, answer, 0);
    await rests(runControl(page, "backToStart"));
    await tap("goOn");
    await goTo(step);
  };

  for (const step of [1, 4, 8]) {
    // The playback runs from the start.
    await goTo(step);
    // Back to start from a running playback.
    await again(step);
    await tap("pause");
    await pass(page, 5 * stepTime);
    await expectStep(page, start, answer, step);
    // Back to start from a held one.
    await again(step);
    await tap("pause");
    await tap("goOn");
    // Going on takes a whole step time.
    await pass(page, stepTime - 1);
    await expectStep(page, start, answer, step);
    await pass(page, 1);
    if (step < 8) {
      await expectStep(page, start, answer, step + 1);
    } else {
      await expectShown();
    }
    // Skip from the running step.
    await again(step);
    await tap("skip");
    await expectShown();
    // Skip from the held step.
    await again(step);
    await tap("pause");
    await tap("skip");
    await expectShown();
    await tap("backToStart");
    await expectStep(page, start, answer, 0);
    await tap("goOn");
  }
  // After the success, to the end by the clock alone.
  await goTo(8);
  await pass(page, stepTime);
  await expectShown();
  // The one success had the list read once, however often it was played again, and nothing else.
  expect(shown).toBeGreaterThan(1);
  expect(listReads()).toBe(readBefore + 1);
  expect(calls(recorder)).toBe(sent + 1);
  expect(runsSent(recorder)).toHaveLength(1);
  // Told once each time that the success was shown, with its star, and nothing for a step.
  const said = resultPictures.success.id + translations.pictures.star.id;
  const success = { region: "result", said };
  expect(await saidNow(page)).toEqual(Array(shown).fill(success));

  // The same program without its last move ends short of the goal.
  await removeLast(page, 1);
  await toldNow(page);
  const failure = await runTo(page);
  expect([failure.outcome, failure.steps.length]).toEqual(["ended_short", 7]);
  await pass(page, 8 * stepTime);
  await expectEnd(page, start, failure, "explorer");
  const after = calls(recorder);
  await tap("backToStart");
  await pass(page, 5 * stepTime);
  await expectStep(page, start, failure, 0);
  await tap("goOn");
  for (const step of [1, 2, 3, 4, 5, 6, 7]) {
    await pass(page, stepTime);
    await expectStep(page, start, failure, step);
  }
  await pass(page, stepTime);
  await expectEnd(page, start, failure, "explorer");
  expect(calls(recorder)).toBe(after);
  expect(runsSent(recorder)).toHaveLength(2);
  const hint = { region: "result", said: hintPictures.explorer_ended_short.id };
  expect((await saidNow(page)).filter(({ region }) => region !== "waiting")).toEqual([hint, hint]);
});

// Two repeats inside each other, both turns, all four directions, and the last move meets a wall.
const nestedProgram: readonly Tap[] = [
  "repeat",
  "repeat",
  "move",
  "placeOn",
  "turn_right",
  "move",
  "turn_left",
  "placeOn",
  "turn_left",
  "turn_left",
  "move",
  "move",
];

for (const motion of ["no-preference", "reduce"] as const) {
  const isReduced = motion === "reduce";
  test(`playback: with motion "${motion}" each step of a program with nested repeats stands where the answer says, with its block marked, 400 ms after the one before${isReduced ? ", with no transition and no animation" : ""}`, async ({
    page,
    server,
  }) => {
    await page.emulateMedia({ reducedMotion: motion });
    await page.clock.install();
    const start = await arriveAt(page, server, "builder", 9);
    await build(page, nestedProgram);
    await stopClock(page);
    const answer = await runTo(page);
    expect([answer.outcome, answer.steps.length]).toEqual(["hit_wall", 14]);
    expect(new Set(answer.steps.map(({ direction }) => direction)).size).toBe(4);
    expect(Math.max(...answer.steps.map(({ block }) => block.length))).toBe(3);
    const character = board(page).locator("img[src*='/character-']");
    const movement = () =>
      character.evaluate((element) => ({
        transition: getComputedStyle(element.parentElement as Element).transitionDuration,
        moving: document.getAnimations().length > 0,
      }));
    await expectStep(page, start, answer, 0);
    for (const [at] of answer.steps.entries()) {
      await pass(page, stepTime - 1);
      await expectStep(page, start, answer, at);
      await pass(page, 1);
      // With motion the character is on its way first, and the check waits for its cell.
      if (isReduced) {
        expect(await movement(), `step ${at + 1}`).toEqual({ transition: "0s", moving: false });
      }
      await expectStep(page, start, answer, at + 1);
      if (!isReduced) {
        expect((await movement()).transition, `step ${at + 1}`).toBe("0.3s");
      }
      if (at === 0) {
        // The running block differs by its shape: a second line around it and a pointer.
        const look = (block: Locator) =>
          block.evaluate((element) => ({
            line: getComputedStyle(element).boxShadow,
            pointer: getComputedStyle(element, "::before").borderLeftWidth,
          }));
        const marked = page.locator("li[aria-current='step'] > button");
        await expect(marked).toHaveCount(1);
        expect(await look(marked)).not.toEqual(await look(programBlocks(page).last()));
        expect((await look(marked)).pointer).toBe("18px");
      }
    }
    await pass(page, stepTime);
    await expectEnd(page, start, answer, "builder");
    if (isReduced) {
      expect(await movement()).toEqual({ transition: "0s", moving: false });
    }
  });
}

// The first level of Builder has one wall at (2,1), 6 by 6 cells and the goal at (5,0). A program
// for the wall from each side and for each edge of the grid.
const blockOf = { M: "move", L: "turn_left", R: "turn_right" } as const;
const walls = [
  ["hit_wall", "east", "RMLMM"],
  ["hit_wall", "north", "RMMLMMLM"],
  ["left_grid", "east", "RMMLMMMMMM"],
  ["left_grid", "south", "RMMMMMM"],
  ["hit_wall", "south", "MMRM"],
  ["hit_wall", "west", "MMMRMRM"],
  ["left_grid", "north", "LM"],
  ["left_grid", "west", "LLM"],
] as const;

test("playback: a wall and an edge of the grid in each of the four directions are tried, and the character stays in its cell", async ({
  page,
  server,
}) => {
  await page.clock.install();
  const start = await arriveAt(page, server, "builder");
  await stopClock(page);
  let built = "";
  for (const [outcome, direction, program] of walls) {
    const what = `${outcome} ${direction}`;
    // Only the end of the program that differs is taken away and built.
    let same = 0;
    while (same < built.length && built[same] === program[same]) {
      same += 1;
    }
    await removeLast(page, built.length - same);
    await build(
      page,
      [...program.slice(same)].map((letter) => blockOf[letter as keyof typeof blockOf]),
    );
    built = program;
    const answer = await runTo(page);
    const [before, last] = answer.steps.slice(-2) as [TraceStep, TraceStep];
    expect([answer.outcome, last.event, last.direction], what).toEqual([
      outcome,
      outcome,
      direction,
    ]);
    expect(last.position, what).toEqual(before.position);
    const steps = answer.steps.length;
    await pass(page, (steps - 1) * stepTime);
    await expectStep(page, start, answer, steps - 1);
    await pass(page, stepTime);
    await expectStep(page, start, answer, steps);
    const attempt = await board(page)
      .locator("img[src*='/character-']")
      .evaluate((element) => {
        const bar = getComputedStyle(element.parentElement as Element, "::after");
        const [top, right, bottom, left, width, height] = [
          ...[bar.top, bar.right, bar.bottom, bar.left, bar.width, bar.height],
        ].map(Number.parseFloat) as [number, number, number, number, number, number];
        const across = width > height;
        return {
          // The side of the cell at which the bar stands.
          bar: across ? (top < bottom ? "north" : "south") : left < right ? "west" : "east",
          push: getComputedStyle(element).animationName,
        };
      });
    expect(attempt.bar, what).toBe(direction);
    expect(attempt.push, what).toContain(`push-${direction}`);
    await pass(page, stepTime);
    await expectEnd(page, start, answer, "builder");
  }
});

// 81 rounds of a move and two turns are 243 steps between two cells, and a run ends after 200.
test("playback: 200 steps play with the clock and can be skipped, nothing is announced for a step, and the result is announced once each time it is shown", async ({
  page,
  server,
  recorder,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await recordAnnouncements(page);
  await page.clock.install();
  const start = await arriveAt(page, server, "builder", 9);
  await build(page, ["repeat", "repeat", "move", "turn_left", "turn_left"]);
  // Both repeats from twice to nine times.
  for (const at of [0, 1]) {
    await programBlocks(page).nth(at).click();
    await build(page, Array<Tap>(7).fill("more"));
  }
  await stopClock(page);
  await expectNoResultTold(page);
  const answer = await runTo(page);
  expect([answer.outcome, answer.steps.length]).toEqual(["step_limit", 200]);
  const sent = calls(recorder);
  expect((await saidNow(page)).map(({ region }) => region)).toEqual(["waiting"]);

  for (let step = 1; step <= 200; step += 1) {
    await pass(page, stepTime);
    await expectStep(page, start, answer, step);
  }
  expect(await toldNow(page), "told during 200 steps").toEqual([]);
  const result = { region: "result", said: hintTexts.step_limit.id };
  const expectToldOnce = async (when: string) => {
    await expectEnd(page, start, answer, "builder");
    expect(await saidNow(page), when).toEqual([result]);
  };
  await pass(page, stepTime);
  await expectToldOnce("after the last step");

  const fromStart = async () => {
    await runControl(page, "backToStart").click();
    await expectStep(page, start, answer, 0);
    await runControl(page, "goOn").click();
  };
  // Repeated, all 200 steps again in one go.
  await fromStart();
  await pass(page, 200 * stepTime);
  await expectStep(page, start, answer, 200);
  expect(await saidNow(page), "told during a repeated playback").toEqual([]);
  await pass(page, stepTime);
  await expectToldOnce("after a repeated playback");
  // Skipped from the start and from the middle.
  await fromStart();
  await runControl(page, "skip").click();
  await expectToldOnce("after a skip from the start");
  await fromStart();
  await pass(page, 100 * stepTime);
  await expectStep(page, start, answer, 100);
  await runControl(page, "skip").click();
  await expectToldOnce("after a skip from the middle");
  expect(calls(recorder)).toBe(sent);
  expect(runsSent(recorder)).toHaveLength(1);
});

test("playback: a turn whose entry lies two cells further and a reached_goal after a step beside the goal are shown as they came (replaced answers)", async ({
  page,
  server,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.clock.install();
  const start = await arriveAt(page, server, "explorer");
  await stopClock(page);
  // The answer of the server with one change, for the next run only.
  const replaceNext = (change: (answer: Answer) => object) =>
    page.route(
      `**${runPath}`,
      async (route) => {
        const response = await route.fetch();
        await route.fulfill({ response, json: change(await response.json()) });
      },
      { times: 1 },
    );

  await build(page, ["turn_right", "turn_left", "move"]);
  await replaceNext((real) => {
    // What the server says of this turn: the character stays where it was.
    expect(real.steps[0]?.position).toEqual({ x: 0, y: 0 });
    const [turn, ...others] = real.steps as [TraceStep, ...TraceStep[]];
    const { x, y } = turn.position;
    return { ...real, steps: [{ ...turn, position: { x, y: y + 2 } }, ...others] };
  });
  const jumped = await runTo(page);
  expect(jumped.steps[0]).toMatchObject({ event: "turned_right", position: { x: 0, y: 2 } });
  for (const step of [1, 2, 3]) {
    await pass(page, stepTime);
    await expectStep(page, start, jumped, step);
  }
  await pass(page, stepTime);
  await expectEnd(page, start, jumped, "explorer");

  // All but the last move of the way: it ends at (3,2), beside the goal at (4,2).
  await removeLast(page, 3);
  const [{ way }] = testLevels.wallsAndTurns.contents as readonly [LevelContent];
  await build(
    page,
    way.slice(0, -1).map(({ type }) => type),
  );
  await replaceNext((real) => {
    expect(real.outcome).toBe("ended_short");
    return { ...real, outcome: "reached_goal" };
  });
  const claimed = await runTo(page);
  expect([claimed.outcome, claimed.steps.at(-1)?.position]).toEqual([
    "reached_goal",
    { x: 3, y: 2 },
  ]);
  await pass(page, 7 * stepTime);
  await expectStep(page, start, claimed, 7);
  await pass(page, stepTime);
  // The answer says that no star was earned, and the level has a star target.
  await expectEnd(page, start, claimed, "explorer", "id", "empty");
});
