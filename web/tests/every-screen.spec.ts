// Every screen of the app, on the build in Chrome with a real Stepwise server (WR-A1, WR-A3 to
// WR-A6, WR-M2, WR-C6, WR-C8, WR-L6, WR-L8, WR-P2): what reacts to a tap, no sideways scrolling,
// names and pictures in both languages, the focus by the keyboard, every action by mouse, touch and
// keyboard, the waiting sign with one request for each action that calls the server or waits for
// another tab, and what differs without colour.
//
// The screens come from navigation.ts and the ways to them from support/visit-screens.ts, so a
// screen that has no way, no measured state or no action here fails a test.
//
// Where an answer is not the server's own, the name of the test, of the measured state or of the
// action says "replaced"; a delayed one is its own. The IDs and codes here are real ones of temporary databases. A failed assertion prints
// both sides, and Playwright writes the page of a failed test into a file. So a test reads names,
// words of the app and numbers, never a character of a code, and every page is emptied before a test
// ends.
//
// Not proven here: other browsers and devices, a screen reader, a real finger, and that a child
// understands the pictures.

import { readFileSync } from "node:fs";
import type { BrowserContext, Locator, Page, Route } from "@playwright/test";
import type { RunOutcome } from "../src/api/play-answers.ts";
import { codeKeys } from "../src/app/code-input.ts";
import { type ScreenName, screenNames } from "../src/app/navigation.ts";
import { cueSign } from "../src/art/index.ts";
import { type Language, languages, type Pathway, pathways } from "../src/keys.ts";
import type { Refusal } from "../src/play/editor.ts";
import type { NextLevelState } from "../src/play/next-level.ts";
import type {
  PlayControls,
  PlayedLevel,
  PlayState,
  RunNotice,
  ShownResult,
} from "../src/play/play-session.ts";
import type { BlockType } from "../src/play/program.ts";
import { notSavedName } from "../src/screens/explanations.ts";
import { levelFace } from "../src/screens/level-map.ts";
import { pathwayChoices } from "../src/screens/pathway-choice.ts";
import { cardFace, cardName, removeAgainName } from "../src/screens/picker.ts";
import { addLockName, writeLockName } from "../src/storage/locks.ts";
import type { ProfileHandle } from "../src/storage/profiles.ts";
import { avatarName, nicknameWord } from "../src/text.ts";
import { type PictureName, translations } from "../src/translations.ts";
import { placesHold, recoverPath, typeCode } from "./support/codes.ts";
import { holdAnswers, holdElsewhere, silenceReadings } from "./support/held.ts";
import {
  importLevels,
  type LevelContent,
  listLevels,
  numberedLevels,
  solveBefore,
  solveLevel,
  type TreePlan,
  testLevels,
  writeTree,
} from "./support/levels.ts";
import { listOf, type MadeProfile, makeProfiles, storedList } from "./support/profiles.ts";
import { test as base, expect, type StepwiseServer, startServer } from "./support/server.ts";
import { refuseLists } from "./support/storage.ts";
import type { Recorder } from "./support/test.ts";
import { lockState } from "./support/two-pages.ts";
import {
  anyLevel,
  board,
  card,
  cards,
  choice,
  control,
  deleteOnServer,
  marksIn,
  me,
  newCode,
  openStored,
  type Parts,
  paletteBlock,
  prepare,
  programBlocks,
  programOnPage,
  type Recipe,
  type RunControlName,
  recipes,
  resultArea,
  runControl,
  runName,
  runNames,
} from "./support/visit-screens.ts";

const sizes = [
  { size: "tablet upright", width: 800, height: 1280 },
  { size: "tablet across", width: 1280, height: 800 },
  { size: "laptop", width: 1366, height: 768 },
] as const;
const laptop = sizes[2];

const players = "/api/v1/players";
const { languages: ownNames, explanations, cards: cardWords, deletion, codes } = translations;

const sign = (name: PictureName, language: Language) => translations.pictures[name][language];
const languageNames = (language: Language) => languages.map((one) => ownNames[one][language]);
const otherOf = (language: Language): Language => (language === "id" ? "en" : "id");
const keyNames = codeKeys.map(({ name }) => name);

// A level tree of its own, only for the screens of the map.
const test = base.extend<{ plan: TreePlan | undefined }>({
  plan: [undefined, { option: true }],
  server: async ({ place, plan }, use) => {
    const server = await startServer(place, plan === undefined ? {} : { levels: writeTree(plan) });
    await use(server);
    await server.stop();
  },
});

test.afterEach(async ({ context, recorder }) => {
  // What the pages have to report comes first. A page can show a code.
  await recorder.findings();
  await Promise.all(context.pages().map((page) => page.goto("about:blank")));
});

interface Scene {
  readonly page: Page;
  readonly server: StepwiseServer;
  readonly recorder: Recorder;
  readonly language: Language;
}

// A new page for each case and an empty storage after it, so that nothing of one stays for the
// next: no route, no lock, no wait and no stored player.
async function onNewPage(
  context: BrowserContext,
  recorder: Recorder,
  work: (page: Page) => Promise<void>,
): Promise<void> {
  const page = await context.newPage();
  await work(page);
  await recorder.findings();
  for (const one of context.pages()) {
    await one.unrouteAll({ behavior: "ignoreErrors" });
    await one.evaluate(() => {
      // A tab that only held a lock shares the storage as well, and a blank page has none.
      if (window.location.protocol !== "about:") {
        window.localStorage.clear();
      }
    });
    await one.goto("about:blank");
    await one.close();
  }
}

interface Arriving {
  // Which of the recipes of the screen, where there are two ways to it.
  readonly at?: number;
  readonly pathway?: Pathway;
  // After the page was opened and before the way is taken.
  readonly before?: (parts: Parts) => Promise<void>;
}

// To a screen by its recipe.
async function arrive(
  { page, server, recorder, language }: Scene,
  screen: ScreenName,
  { at = 0, pathway, before }: Arriving = {},
): Promise<Parts> {
  const recipe = recipes[screen][at] as Recipe;
  const parts = await prepare(recipe, { page, recorder }, server, language, pathway);
  await openStored(page, language, parts.list);
  await before?.(parts);
  await recipe.reach(parts);
  await expect(marksIn(language, pathway)[screen](page)).toBeVisible();
  return parts;
}

// Another try beside a card that could not be taken away.
const againControl = (page: Page, language: Language) =>
  page.getByRole("button", { name: new RegExp(`^${sign("tryAgain", language)}, `) });

// The question is confirmed while the list cannot be written.
async function failRemoval(page: Page, language: Language): Promise<void> {
  await refuseLists(page, true);
  await control(page, "confirm", language).click();
  await expect(againControl(page, language)).toBeVisible();
  await refuseLists(page, false);
}

const made = (server: StepwiseServer, language: Language, count: number) =>
  makeProfiles(server, ...Array<Language>(count).fill(language));
const listFor = (profiles: readonly MadeProfile[]) =>
  listOf(profiles.map((profile) => ({ profile })));

// The avatar and nickname of the player that the next creation of the page makes. The answer holds
// the ID and a code, which are not read.
function newcomerOf(page: Page): Promise<Pick<MadeProfile, "nickname" | "avatar">> {
  return page
    .waitForResponse(
      (answer) =>
        answer.request().method() === "POST" && new URL(answer.url()).pathname === players,
    )
    .then(async (answer) => {
      const { nickname, avatar } = await answer.json();
      return { nickname, avatar };
    });
}

// Makes the stored list one of a newer version.
const makeNewer = (page: Page) =>
  page.evaluate(() => {
    const key = "stepwise.profiles";
    const text = window.localStorage.getItem(key) as string;
    window.localStorage.setItem(key, text.replace('"version":1', '"version":2'));
  });

// Names of cards, as picker.ts makes them.
const knownCard = (profile: MadeProfile, mark: number, language: Language) =>
  cardName(cardFace({ kind: "known", looks: profile }, profile), mark, language);
const unreadCard = (
  kind: "reading" | "unknown" | "not-readable" | "not-removed",
  mark: number,
  language: Language,
) => cardName(cardFace({ kind }, undefined), mark, language);
const looksFace = (looks: Pick<MadeProfile, "nickname" | "avatar">) =>
  cardFace({ kind: "known", looks }, looks);

interface Shown {
  // The names of the controls, in the order of the page.
  readonly controls: readonly string[];
  // The texts and the named pictures that stand outside of controls.
  readonly texts?: readonly string[];
  readonly pictures?: readonly string[];
  // Whether the child has come here by a tap, so that the focus is in the new screen.
  readonly moved: boolean;
}

// What stands in the frame for an open profile: avatar, nickname and cue (WR-P2).
function frameOf(
  profile: Pick<MadeProfile, "nickname" | "avatar"> | undefined,
  mark: number,
  language: Language,
): { texts: string[]; pictures: string[] } {
  return {
    texts: [nicknameWord(profile?.nickname ?? "", language)],
    pictures: [avatarName(profile?.avatar ?? "", language), cueSign(mark).name[language]],
  };
}

function withFrame(
  profile: Pick<MadeProfile, "nickname" | "avatar"> | undefined,
  mark: number,
  language: Language,
  { controls, texts = [], pictures = [] }: Omit<Shown, "moved">,
): Shown {
  const frame = frameOf(profile, mark, language);
  return {
    controls,
    texts: [...frame.texts, ...texts],
    pictures: [...frame.pictures, ...pictures],
    moved: true,
  };
}

const back = (language: Language) => [sign("back", language)];
const backAndHome = (language: Language) => [sign("back", language), sign("home", language)];

function startShows(
  language: Language,
  cardNames: readonly string[],
  { notice = false, moved = false, texts = [] as string[] } = {},
): Shown {
  return {
    controls: [
      ...(notice ? [sign("damagedData", language)] : []),
      ...cardNames,
      sign(cardNames.length === 0 ? "play" : "newPlayer", language),
      sign("enterCode", language),
      ...languageNames(language),
    ],
    texts,
    moved,
  };
}

const pathwayNames = (language: Language) =>
  pathwayChoices({} as ProfileHandle, { state: "nothing", profiles: [] }, language).map(
    ({ name }) => name,
  );

// What a state of the play screen has beside the way back.
interface LevelState extends Partial<Omit<Shown, "moved">> {
  readonly boards?: number;
  // The code preview, as GR-V2 reads it: each run of white space is one space. Left out: there is
  // none.
  readonly code?: string;
}

// The stages of a visit that has its level: the rows of the state table of play-session.ts, with what
// each one does with the editor and the three controls of a playback. A test below reads the table
// there and fails when the two name other rows.
type Stage = "open" | "sent" | "running" | "held" | "heldAtStart" | "result";
const stageControls: Readonly<Record<Stage, Omit<PlayControls, "run">>> = {
  open: { editor: true, pauseOrGoOn: undefined, backToStart: false, skip: false },
  sent: { editor: false, pauseOrGoOn: undefined, backToStart: false, skip: false },
  running: { editor: false, pauseOrGoOn: "pause", backToStart: true, skip: true },
  held: { editor: false, pauseOrGoOn: "go-on", backToStart: true, skip: true },
  heldAtStart: { editor: false, pauseOrGoOn: "go-on", backToStart: false, skip: true },
  result: { editor: true, pauseOrGoOn: undefined, backToStart: true, skip: false },
};

// Which state of the session a measured state of the play screen is in. What is left out is not
// there: no notice, no result, no dropped program and no refused tap. The screen is asked for each of
// these (expectCovers), so that a state cannot claim what it does not show.
type Covers =
  | { readonly kind: Exclude<PlayState["kind"], "level"> }
  | {
      readonly kind: "level";
      readonly stage: Stage;
      readonly run: PlayControls["run"];
      readonly notice?: RunNotice;
      readonly outcome?: RunOutcome;
      readonly star?: ShownResult["star"];
      readonly next?: Exclude<NextLevelState["kind"], "nothing">;
      readonly dropped?: true;
      readonly refused?: Refusal;
    };

// Where a member has to be measured: in each pathway, only in the older one, in either one, or why no
// screen can show it.
type Need = "each" | "builder" | "once" | { readonly never: string };

// Every member of the types of the session. A new one is a type error here, and then the test below
// fails until a measured state covers it.
const needed: {
  readonly kind: Readonly<Record<PlayState["kind"], Need>>;
  readonly stage: Readonly<Record<Stage, Need>>;
  readonly run: Readonly<Record<PlayControls["run"], Need>>;
  readonly notice: Readonly<Record<RunNotice, Need>>;
  readonly outcome: Readonly<Record<RunOutcome, Need>>;
  readonly star: Readonly<Record<ShownResult["star"], Need>>;
  readonly next: Readonly<Record<NextLevelState["kind"], Need>>;
  readonly dropped: Readonly<Record<`${PlayedLevel["dropped"]}`, Need>>;
  readonly refused: Readonly<Record<Refusal, Need>>;
} = {
  kind: {
    nothing: { never: "the app opens no level without a tap on the map" },
    reading: "once",
    level: "each",
    "not-readable": "once",
    gone: "once",
  },
  stage: {
    open: "each",
    sent: "each",
    running: "each",
    held: "each",
    heldAtStart: "each",
    result: "each",
  },
  run: { ready: "each", waiting: "each", resting: "each" },
  notice: {
    wait: "each",
    outdated: "each",
    gone: "each",
    locked: "each",
    refused: "each",
    lost: "each",
  },
  outcome: {
    reached_goal: "each",
    hit_wall: "each",
    left_grid: "each",
    ended_short: "each",
    step_limit: "each",
  },
  star: { earned: "each", empty: "each", none: "each" },
  next: {
    nothing: { never: "before the list is asked for, which is drawn as its reading" },
    reading: "each",
    found: "each",
    none: "each",
  },
  dropped: { true: "each", false: "each" },
  refused: {
    "too-long": "each",
    "nested-repeat": "each",
    "too-deep": "builder",
    "block-not-allowed": { never: "the palette holds no block that the level does not allow" },
  },
};

const { errors: errorWords, levelRefusals: levelWords } = translations;
const noticeWords: Readonly<Record<RunNotice, Readonly<Record<Language, string>>>> = {
  wait: errorWords.rateLimited,
  outdated: levelWords.levelChanged,
  gone: levelWords.levelGone,
  locked: levelWords.levelLocked,
  refused: errorWords.general,
  lost: errorWords.general,
};
// The picture of the answer to a refused tap.
const refusalDrawings: Readonly<Record<Refusal, string | undefined>> = {
  "too-long": "program-full",
  "nested-repeat": "no-repeat-here",
  "too-deep": "no-repeat-here",
  "block-not-allowed": undefined,
};

interface State {
  readonly name: string;
  // Brings the page into the state and says what stands on it.
  readonly set: (scene: Scene) => Promise<Shown>;
  // Of every state of a level.
  readonly covers?: Covers;
}

const fifteen = {
  explorer: numberedLevels("explorer", 15),
  builder: numberedLevels("builder", 1),
};
const mapPlan: TreePlan = { builder: numberedLevels("builder", 1) };
const [fewContent] = testLevels.fewBlocks.contents;
// A palette of two blocks for the older pathway, on its smallest grid.
const builderFew = { id: "builder-few", contents: [{ ...fewContent, size: 6 }] as const };
// A level with walls at the first place of the youngest pathway and one with "repeat" at the
// ninth, from which the import allows it. In the older one a level without a star target at the
// third place, one with "repeat" at the fourth and an 8 by 8 level at the ninth, from which the
// import allows nesting.
const levelPlan = {
  explorer: [
    testLevels.wallsAndTurns,
    testLevels.fewBlocks,
    testLevels.noStarTarget,
    ...numberedLevels("explorer", 8).slice(3),
    testLevels.explorerRepeat,
  ],
  builder: [
    builderFew,
    { id: "builder-2" },
    { id: "builder-3", hasStarTarget: false },
    testLevels.builderRepeat,
    ...numberedLevels("builder", 8).slice(4),
    testLevels.builderNested,
  ],
} satisfies TreePlan;
// The same with the first level of the youngest pathway retired, and one level more so that the
// level with "repeat" keeps its place.
const withoutFirst: TreePlan = {
  ...levelPlan,
  explorer: [
    testLevels.fewBlocks,
    testLevels.noStarTarget,
    ...numberedLevels("explorer", 9).slice(3),
    testLevels.explorerRepeat,
  ],
  retired: { explorer: [testLevels.wallsAndTurns] },
};
// The same with a later version of the first level of each pathway, which takes one block less
// than the levels of the states have when they are full.
const fewerBlocks = (content: LevelContent, maxBlocks: number) =>
  [content, { ...content, maxBlocks }] as const;
const narrowed: TreePlan = {
  explorer: [
    {
      id: testLevels.wallsAndTurns.id,
      contents: fewerBlocks(testLevels.wallsAndTurns.contents[0], 10),
    },
    ...levelPlan.explorer.slice(1),
  ],
  builder: [
    { id: builderFew.id, contents: fewerBlocks(builderFew.contents[0], 11) },
    ...levelPlan.builder.slice(1),
  ],
};
// The one level of the youngest pathway that the server has without a plan of a test.
const firstLevel = "/api/v1/levels/explorer-straight-run";

// The map as the server lists it now.
async function mapControls(
  { server, language }: Scene,
  profile: MadeProfile,
  pathway: Pathway,
  more: readonly string[] = [],
): Promise<string[]> {
  const listed = await listLevels(server, profile.id(), pathway);
  return [
    ...backAndHome(language),
    ...listed.map((one) => levelFace(one as never, language).name),
    ...more,
    sign("settings", language),
  ];
}

// Fifteen levels of the youngest pathway, one solved with a star, one without.
async function fillMap({ server }: Scene, profile: MadeProfile): Promise<void> {
  await importLevels(server, fifteen);
  await solveLevel(server, profile.id(), { pathway: "explorer", id: "explorer-1", star: true });
  await solveLevel(server, profile.id(), { pathway: "explorer", id: "explorer-2", star: false });
}

const levels = (page: Page) => page.locator("ol").getByRole("button");

// What stands on the play screen. The number is a numeral and the code of Builder is code, both
// marked as not to be translated and so none of the texts that are read, and the board is one
// picture whose drawings have no names: each state asks for all three.
async function levelShows(
  { page, language }: Scene,
  profile: MadeProfile | undefined,
  number: number,
  { boards = 0, controls = back(language), texts = [], pictures = [], code }: LevelState = {},
): Promise<Shown> {
  // The board first, so that with one the number is asked for after the answer of the level.
  await expect(board(page, language)).toHaveCount(boards);
  await expect(page.locator("main p[translate='no']")).toHaveText(String(number));
  await expect
    .poll(async () =>
      (await page.locator("main pre[translate='no']").allTextContents()).map((one) =>
        one.replace(/\s+/g, " "),
      ),
    )
    .toEqual(code === undefined ? [] : [code]);
  return withFrame(profile, 1, language, { controls, texts, pictures });
}

const placeName = (language: Language) => translations.editorPictures.place[language];
const blockNames = (language: Language, blocks: readonly BlockType[]) =>
  blocks.map((block) => translations.blockNames[block][language]);

// The controls of a level with its editor, in the order of the page: the way back, after a run of
// an older version the control that reads the level again, the four of a run, beside a success its
// ways on, the palette, what moves the place, what a chosen block or a chosen repeat has, and the
// blocks of the program. While a playback is held, the second of the four goes on.
function editorControls(
  language: Language,
  palette: readonly BlockType[],
  {
    chosen,
    program = [],
    isHeld = false,
    isReadingOffered = false,
    ways = [],
  }: {
    chosen?: "block" | "repeat";
    program?: readonly string[];
    isHeld?: boolean;
    isReadingOffered?: boolean;
    ways?: readonly string[];
  } = {},
): string[] {
  const { placeBack, placeOn, remove, moveEarlier, moveLater, moveIn, moveOut, fewer, more } =
    translations.editorPictures;
  const ofBlock = [remove, moveEarlier, moveLater, moveIn, moveOut];
  const signs = [
    placeBack,
    placeOn,
    ...(chosen === undefined ? [] : ofBlock),
    ...(chosen === "repeat" ? [fewer, more] : []),
  ];
  const run = runNames(language);
  if (isHeld) {
    run[1] = runName("goOn", language);
  }
  return [
    ...back(language),
    ...(isReadingOffered ? [sign("tryAgain", language)] : []),
    ...run,
    ...ways,
    ...blockNames(language, palette),
    ...signs.map((one) => one[language]),
    ...program,
  ];
}

const turning = ["move", "turn_left", "turn_right"] as const;
const everyBlock = [...turning, "repeat"] as const;

// To a level of the map, with the levels before it solved.
async function openLevelAt(scene: Scene, pathway: Pathway, position: number): Promise<Parts> {
  const parts = await arrive(scene, "map", {
    pathway,
    before: async ({ made: own }) => {
      if (position > 1) {
        const id = (own[0] as MadeProfile).id();
        await solveBefore(scene.server, id, levelPlan, pathway, position);
      }
    },
  });
  await levels(scene.page)
    .nth(position - 1)
    .click();
  await expect(board(scene.page, scene.language)).toBeVisible();
  return parts;
}

async function addBlocks({ page, language }: Scene, ...blocks: BlockType[]): Promise<void> {
  for (const block of blocks) {
    await paletteBlock(page, block, language).click();
  }
}

// The name of a repeat as it begins: twice.
const twice = (language: Language) => `${translations.blockNames.repeat[language]} 2`;

// The code of the longest program of the states below: moves in two repeats.
const longestCode = `repeat 2 { repeat 2 { ${Array<string>(18).fill("move()").join(" ")} } }`;

// One "repeat" more than the level takes, on a level where the repeats before it are taken: the
// refusal is answered, and the program stays.
async function refusedRepeat(
  scene: Scene,
  pathway: Pathway,
  position: number,
  taken: number,
): Promise<Shown> {
  const { language } = scene;
  const parts = await openLevelAt(scene, pathway, position);
  await addBlocks(scene, ...Array<BlockType>(taken + 1).fill("repeat"));
  const { noRepeatHere } = translations.editorRefusals;
  return levelShows(scene, parts.made[0], position, {
    boards: 1,
    controls: editorControls(language, everyBlock, {
      program: Array<string>(taken).fill(twice(language)),
    }),
    texts: pathway === "builder" ? [noRepeatHere[language]] : [],
    pictures: [
      placeName(language),
      ...(pathway === "builder" ? [] : [translations.editorRefusalPictures.noRepeatHere[language]]),
    ],
    ...(pathway === "builder"
      ? { code: taken === 1 ? "repeat 2 { }" : "repeat 2 { repeat 2 { } }" }
      : {}),
  });
}

// What a program brings to the play screen, for one pathway.
function editorStates(pathway: Pathway): readonly State[] {
  const isBuilder = pathway === "builder";
  return [
    {
      name: `a nested program with a chosen block, ${pathway}`,
      covers: { kind: "level", stage: "open", run: "ready" },
      async set(scene) {
        const { page, language } = scene;
        const parts = await openLevelAt(scene, pathway, 9);
        const [move, , right] = blockNames(language, turning);
        const left = translations.blockNames.turn_left[language];
        await addBlocks(
          scene,
          ...(isBuilder ? (["repeat", "move"] as const) : (["move"] as const)),
        );
        await addBlocks(scene, "repeat", isBuilder ? "turn_right" : "turn_left");
        if (!isBuilder) {
          await addBlocks(scene, "move");
        }
        const chosen = programBlocks(page).nth(isBuilder ? 3 : 2);
        await chosen.click();
        await expect(chosen).toHaveAttribute("aria-pressed", "true");
        const program = isBuilder
          ? [twice(language), move, twice(language), right]
          : [move, twice(language), left, move];
        return levelShows(scene, parts.made[0], 9, {
          boards: 1,
          controls: editorControls(language, everyBlock, {
            chosen: "block",
            program: program as string[],
          }),
          pictures: [placeName(language)],
          ...(isBuilder ? { code: "repeat 2 { move() repeat 2 { turn_right() } }" } : {}),
        });
      },
    },
    {
      name: `the longest program with its refusal, ${pathway}`,
      covers: { kind: "level", stage: "open", run: "ready", refused: "too-long" },
      async set(scene) {
        const { language } = scene;
        const parts = await openLevelAt(scene, pathway, 9);
        const [move] = blockNames(language, turning) as [string, string, string];
        const repeats = isBuilder ? 2 : 1;
        const moves = (isBuilder ? 20 : 12) - repeats;
        await addBlocks(scene, ...Array<BlockType>(repeats).fill("repeat"));
        await addBlocks(scene, ...Array<BlockType>(moves + 1).fill("move"));
        const { programFull } = translations.editorRefusals;
        return levelShows(scene, parts.made[0], 9, {
          boards: 1,
          controls: editorControls(language, everyBlock, {
            program: [
              ...Array<string>(repeats).fill(twice(language)),
              ...Array<string>(moves).fill(move),
            ],
          }),
          texts: isBuilder ? [programFull[language]] : [],
          pictures: [
            placeName(language),
            ...(isBuilder ? [] : [translations.editorRefusalPictures.programFull[language]]),
          ],
          ...(isBuilder ? { code: longestCode } : {}),
        });
      },
    },
    {
      // The most that the column of the editor holds: every control and the answer.
      name: `a chosen repeat with its refusal in the longest program, ${pathway}`,
      covers: { kind: "level", stage: "open", run: "ready", refused: "too-long" },
      async set(scene) {
        const { page, language } = scene;
        const parts = await openLevelAt(scene, pathway, 9);
        const [move] = blockNames(language, turning) as [string, string, string];
        const repeats = isBuilder ? 2 : 1;
        const moves = (isBuilder ? 20 : 12) - repeats;
        await addBlocks(scene, ...Array<BlockType>(repeats).fill("repeat"));
        await addBlocks(scene, ...Array<BlockType>(moves).fill("move"));
        const chosen = programBlocks(page).first();
        await chosen.click();
        await expect(chosen).toHaveAttribute("aria-pressed", "true");
        await addBlocks(scene, "move");
        const { programFull } = translations.editorRefusals;
        return levelShows(scene, parts.made[0], 9, {
          boards: 1,
          controls: editorControls(language, everyBlock, {
            chosen: "repeat",
            program: [
              ...Array<string>(repeats).fill(twice(language)),
              ...Array<string>(moves).fill(move),
            ],
          }),
          texts: isBuilder ? [programFull[language]] : [],
          pictures: [
            placeName(language),
            ...(isBuilder ? [] : [translations.editorRefusalPictures.programFull[language]]),
          ],
          ...(isBuilder ? { code: longestCode } : {}),
        });
      },
    },
    {
      name: `a repeat refused inside a repeat on a level without nesting, ${pathway}`,
      covers: { kind: "level", stage: "open", run: "ready", refused: "nested-repeat" },
      set: (scene) => refusedRepeat(scene, pathway, isBuilder ? 4 : 9, 1),
    },
    ...(isBuilder
      ? [
          {
            name: `a third repeat refused inside two, ${pathway}`,
            covers: { kind: "level", stage: "open", run: "ready", refused: "too-deep" },
            set: (scene: Scene) => refusedRepeat(scene, pathway, 9, 2),
          } as const,
        ]
      : []),
    {
      name: `a program that was dropped because the level changed, ${pathway}`,
      covers: { kind: "level", stage: "open", run: "ready", dropped: true },
      async set(scene) {
        const { page, server, language } = scene;
        const parts = await openLevelAt(scene, pathway, 1);
        await addBlocks(scene, ...Array<BlockType>(isBuilder ? 12 : 11).fill("move"));
        await control(page, "back", language).click();
        await importLevels(server, narrowed);
        await levels(page).first().click();
        return levelShows(scene, parts.made[0], 1, {
          boards: 1,
          controls: editorControls(language, isBuilder ? ["move", "turn_right"] : turning),
          texts: [translations.levelRefusals.levelChanged[language]],
          pictures: [placeName(language)],
          // The program begins empty again, and so does its code.
          ...(isBuilder ? { code: "" } : {}),
        });
      },
    },
  ];
}

const anyRun = "/api/v1/runs";
const { resultPictures } = translations;

const paletteOf = (pathway: Pathway): readonly BlockType[] =>
  pathway === "builder" ? ["move", "turn_right"] : turning;

// Answers each run with an answer of this test: the server does not judge it.
const answerRuns = (page: Page, status: number, json: object, headers?: Record<string, string>) =>
  page.route(`**${anyRun}`, (route) =>
    route.fulfill({ status, json, ...(headers === undefined ? {} : { headers }) }),
  );

// A trace of turns on the start, which names the first block of the program: long enough to stay in
// its playback for as long as a state is measured.
function turnsOnTheSpot(pathway: Pathway, outcome: RunOutcome, count: number) {
  const level =
    pathway === "builder" ? builderFew.contents[0] : testLevels.wallsAndTurns.contents[0];
  const { x, y, direction } = level.start;
  const steps = Array.from({ length: count }, (_, at) => ({
    ...{ step: at + 1, block: [0], event: "turned_left" },
    ...{ position: { x, y }, direction },
  }));
  return { outcome, star: false, block_count: 1, steps };
}

// The first level of a pathway with these blocks in its program. What then stands on the page.
async function openBuilt(scene: Scene, pathway: Pathway, ...blocks: BlockType[]) {
  const parts = await openLevelAt(scene, pathway, 1);
  await addBlocks(scene, ...blocks);
  const { language } = scene;
  const shown = (
    more: {
      isHeld?: boolean;
      isReadingOffered?: boolean;
      texts?: readonly string[];
      pictures?: readonly string[];
    } = {},
  ) =>
    levelShows(scene, parts.made[0], 1, {
      boards: 1,
      controls: editorControls(language, paletteOf(pathway), {
        program: blockNames(language, blocks),
        isHeld: more.isHeld ?? false,
        isReadingOffered: more.isReadingOffered ?? false,
      }),
      texts: more.texts ?? [],
      pictures: [placeName(language), ...(more.pictures ?? [])],
      ...(pathway === "builder" ? { code: codeOf(blocks) } : {}),
    });
  return { ...parts, shown };
}

const codeOf = (blocks: readonly BlockType[]) => blocks.map((block) => `${block}()`).join(" ");

const running = (page: Page, language: Language) =>
  expect(runControl(page, "pause", language)).toHaveAttribute("aria-disabled", "false");

// Before a result: while a run is answered, played and held.
function runStates(pathway: Pathway): readonly State[] {
  return [
    {
      name: `a run that waits for its answer, ${pathway}`,
      covers: { kind: "level", stage: "sent", run: "waiting" },
      async set(scene) {
        const { page, language } = scene;
        const { shown } = await openBuilt(scene, pathway, "move");
        const held = await holdAnswers(page, anyRun, "POST");
        await runControl(page, "run", language).click();
        await expect.poll(held.count).toBe(1);
        return shown({ pictures: [sign("waiting", language)] });
      },
    },
    {
      name: `a playback that runs, ${pathway} (replaced answer)`,
      covers: { kind: "level", stage: "running", run: "resting" },
      async set(scene) {
        const { page, language } = scene;
        const { shown } = await openBuilt(scene, pathway, "move");
        await answerRuns(page, 200, turnsOnTheSpot(pathway, "step_limit", 200));
        await runControl(page, "run", language).click();
        await running(page, language);
        return shown();
      },
    },
    {
      name: `a playback that is held, ${pathway} (replaced answer)`,
      covers: { kind: "level", stage: "held", run: "resting" },
      async set(scene) {
        const { page, language } = scene;
        const { shown } = await openBuilt(scene, pathway, "move");
        await answerRuns(page, 200, turnsOnTheSpot(pathway, "step_limit", 200));
        await runControl(page, "run", language).click();
        await running(page, language);
        // After a step, whose block is marked: before it the playback is held at the start.
        await expect(page.locator("li[aria-current='step']")).toHaveCount(1);
        await runControl(page, "pause", language).click();
        return shown({ isHeld: true });
      },
    },
    {
      // The result and its mark are hidden again.
      name: `a playback that is held at the start again after a failure, ${pathway}`,
      covers: { kind: "level", stage: "heldAtStart", run: "resting" },
      async set(scene) {
        const { page, language } = scene;
        const { shown } = await openBuilt(scene, pathway, ...endings[pathway].hit_wall);
        await runControl(page, "run", language).click();
        await running(page, language);
        await runControl(page, "skip", language).click();
        await expect(resultArea(page).locator("img")).toHaveCount(1);
        await runControl(page, "backToStart", language).click();
        return shown({ isHeld: true });
      },
    },
    {
      // The editor is free, and only Run waits, with the sign of the frame for the old run.
      name: `a Run that waits for the run of an earlier visit, ${pathway}`,
      covers: { kind: "level", stage: "open", run: "waiting" },
      async set(scene) {
        const { page, language } = scene;
        const { shown } = await openBuilt(scene, pathway, "move");
        const held = await holdAnswers(page, anyRun, "POST");
        await runControl(page, "run", language).click();
        await expect.poll(held.count).toBe(1);
        await control(page, "back", language).click();
        await levels(page).first().click();
        return shown({ pictures: [sign("waiting", language)] });
      },
    },
    {
      // The words stayed in the visit of the run.
      name: `a Run that waits after a limit in a new visit, ${pathway} (replaced answer)`,
      covers: { kind: "level", stage: "open", run: "waiting" },
      async set(scene) {
        const { page, language } = scene;
        const { shown } = await openBuilt(scene, pathway, "move");
        await answerRuns(
          page,
          429,
          { error: { code: "rate_limited", limit: "run_player" } },
          { "Retry-After": "600" },
        );
        await runControl(page, "run", language).click();
        await expect(page.getByRole("status").nth(1)).not.toBeEmpty();
        await control(page, "back", language).click();
        await levels(page).first().click();
        return shown();
      },
    },
  ];
}

// The programs that end in each way on the first level of each pathway, which the server judges.
// The step limit needs more blocks than these levels take, so its answer is one of this test.
const endings: Readonly<Record<Pathway, Readonly<Record<RunOutcome, readonly BlockType[]>>>> = {
  explorer: {
    reached_goal: ["move", "move", "turn_right", "move", "move", "turn_left", "move", "move"],
    hit_wall: ["move", "move", "move"],
    left_grid: ["turn_left", "move"],
    ended_short: ["move", "move"],
    step_limit: ["move"],
  },
  builder: {
    reached_goal: ["move", "move", "turn_right", "turn_right", "turn_right", "move", "move"],
    hit_wall: ["move", "turn_right", "turn_right", "turn_right", "move"],
    left_grid: ["turn_right", "move", "move"],
    ended_short: ["move", "turn_right"],
    step_limit: ["move"],
  },
};

// An answer without steps has nothing to play again (GR-A10). The server judges it.
function emptyResultState(pathway: Pathway): State {
  return {
    name: `the result of an empty program, ${pathway}`,
    covers: { kind: "level", stage: "open", run: "ready", outcome: "ended_short" },
    async set(scene) {
      const { page, language } = scene;
      const { shown } = await openBuilt(scene, pathway);
      await runControl(page, "run", language).click();
      await expect(resultArea(page).locator("img")).toHaveCount(1);
      const name = translations.hintPictures[`${pathway}_ended_short`];
      const words = translations.hintTexts.ended_short;
      return shown(
        pathway === "builder" ? { texts: [words[language]] } : { pictures: [name[language]] },
      );
    },
  };
}

// Each failure of each pathway, after its last step was skipped to, and that of an empty program.
function resultStates(pathway: Pathway): readonly State[] {
  const outcomes = (Object.keys(endings[pathway]) as RunOutcome[]).filter(
    (outcome) => outcome !== "reached_goal",
  );
  const failures = outcomes.map((outcome): State => {
    const isReplaced = outcome === "step_limit";
    return {
      name: `the result ${outcome}, ${pathway}${isReplaced ? " (replaced answer)" : ""}`,
      covers: { kind: "level", stage: "result", run: "ready", outcome },
      async set(scene) {
        const { page, language } = scene;
        const { shown } = await openBuilt(scene, pathway, ...endings[pathway][outcome]);
        if (isReplaced) {
          await answerRuns(page, 200, turnsOnTheSpot(pathway, outcome, 200));
        }
        await runControl(page, "run", language).click();
        await running(page, language);
        await runControl(page, "skip", language).click();
        await expect(resultArea(page).locator("img")).toHaveCount(1);
        const name = translations.hintPictures[`${pathway}_${outcome as Failure}`];
        const words = translations.hintTexts[outcome as Failure];
        return shown(
          pathway === "builder" ? { texts: [words[language]] } : { pictures: [name[language]] },
        );
      },
    };
  });
  return [...failures, emptyResultState(pathway)];
}

type Failure = Exclude<RunOutcome, "reached_goal">;

const wayOn = (page: Page, name: "playAgain" | "nextLevel", language: Language) =>
  page.getByRole("button", { name: translations.resultPictures[name][language], exact: true });
const levelLists = (pathway: Pathway) => `**/api/v1/pathways/${pathway}/levels`;

interface Success {
  readonly program?: readonly BlockType[];
  readonly position?: number;
  readonly star?: "earned" | "empty" | "none";
  // What becomes of the reading of the list after the success.
  readonly list?: "given" | "held" | "lost";
  // The blocks of the level, where they are not those of the first one.
  readonly palette?: readonly BlockType[];
}

// What the list gives for the place of the next level.
const nextOf = { given: "found", held: "reading", lost: "none" } as const;

// The success on a level, with its star and the ways on beside it.
function successState(
  pathway: Pathway,
  what: string,
  { program = endings[pathway].reached_goal, position = 1, ...rest }: Success = {},
): State {
  const { star = "earned", list = "given", palette = paletteOf(pathway) } = rest;
  const isReplaced = list === "lost";
  return {
    name: `a success ${what}, ${pathway}${isReplaced ? " (replaced answer)" : ""}`,
    covers: {
      ...{ kind: "level", stage: "result", run: "ready" },
      ...{ outcome: "reached_goal", star, next: nextOf[list] },
    },
    async set(scene) {
      const { page, language } = scene;
      const parts = await openLevelAt(scene, pathway, position);
      await addBlocks(scene, ...program);
      if (list === "held") {
        await holdAnswers(page, levelLists(pathway), "GET");
      } else if (list === "lost") {
        await page.route(levelLists(pathway), (route) => route.fulfill({ status: 500 }));
      }
      await runControl(page, "run", language).click();
      await running(page, language);
      await runControl(page, "skip", language).click();
      await expect(resultArea(page).locator("img")).toHaveCount(star === "none" ? 1 : 2);
      // The waiting sign in the place of the next level, until the list has come.
      await expect(
        page.getByRole("img", { name: sign("waiting", language), exact: true }),
      ).toHaveCount(list === "held" ? 1 : 0);
      await expect(wayOn(page, "nextLevel", language)).toHaveCount(list === "given" ? 1 : 0);
      const ways = ["playAgain", ...(list === "given" ? (["nextLevel"] as const) : [])] as const;
      const starName = { earned: translations.pictures.star, empty: resultPictures.emptyStar };
      return levelShows(scene, parts.made[0], position, {
        boards: 1,
        controls: editorControls(language, palette, {
          program: blockNames(language, program),
          ways: ways.map((name) => resultPictures[name][language]),
        }),
        texts: pathway === "builder" ? [translations.successTexts.reachedGoal[language]] : [],
        pictures: [
          placeName(language),
          ...(pathway === "builder" ? [] : [resultPictures.success[language]]),
          ...(star === "none" ? [] : [starName[star][language]]),
          ...(list === "held" ? [sign("waiting", language)] : []),
        ],
        ...(pathway === "builder" ? { code: codeOf(program) } : {}),
      });
    },
  };
}

// With and without the next level, and with each kind of star.
function successStates(pathway: Pathway): readonly State[] {
  const longer: readonly BlockType[] = [
    "turn_left",
    "turn_right",
    ...endings.explorer.reached_goal,
  ];
  const [{ way }] = testLevels.noStarTarget.contents as readonly [LevelContent];
  // Four turns that change nothing, and too many blocks for the star.
  const builderLonger: readonly BlockType[] = [
    ...Array<BlockType>(4).fill("turn_right"),
    ...endings.builder.reached_goal,
  ];
  const ofOwn =
    pathway === "explorer"
      ? { longer, without: way.map(({ type }) => type), palette: turning }
      : // The third level of the older pathway is the straight one.
        { longer: builderLonger, without: Array<BlockType>(5).fill("move"), palette: turning };
  return [
    successState(pathway, "with a star"),
    successState(pathway, "while the list of the levels is read", { list: "held" }),
    successState(pathway, "without a next level", { list: "lost" }),
    successState(pathway, "with an empty star", { program: ofOwn.longer, star: "empty" }),
    successState(pathway, "on a level without a star target", {
      position: 3,
      program: ofOwn.without,
      palette: ofOwn.palette,
      star: "none",
    }),
  ];
}

// What Run does beside each reason why a run gave nothing to play (GR-R4, GR-R5).
const runBeside: Readonly<Record<RunNotice, PlayControls["run"]>> = {
  wait: "waiting",
  outdated: "resting",
  gone: "resting",
  locked: "resting",
  refused: "ready",
  lost: "ready",
};

// Both say that the level has changed: the message of the refused run, and the note of the program
// that was dropped when the level was opened.
function refusedAfterDropped(pathway: Pathway): State {
  return {
    name: `a run of an older version after a program was dropped, ${pathway} (replaced answer)`,
    covers: { kind: "level", stage: "open", run: "resting", notice: "outdated", dropped: true },
    async set(scene) {
      const { page, server, language } = scene;
      const isBuilder = pathway === "builder";
      const parts = await openLevelAt(scene, pathway, 1);
      await addBlocks(scene, ...Array<BlockType>(isBuilder ? 12 : 11).fill("move"));
      await control(page, "back", language).click();
      await importLevels(server, narrowed);
      await levels(page).first().click();
      await expect(board(page, language)).toBeVisible();
      await answerRuns(page, 409, { error: { code: "level_version_outdated" } });
      await runControl(page, "run", language).click();
      await expect(page.getByRole("status").nth(1)).not.toBeEmpty();
      const { levelChanged } = translations.levelRefusals;
      return levelShows(scene, parts.made[0], 1, {
        boards: 1,
        controls: editorControls(language, isBuilder ? ["move", "turn_right"] : turning, {
          isReadingOffered: true,
        }),
        texts: [levelChanged[language], levelChanged[language]],
        pictures: [placeName(language)],
        ...(isBuilder ? { code: "" } : {}),
      });
    },
  };
}

// Each reason why a run gave nothing to play, in the message area. The answers are of this test.
function noticeStates(pathway: Pathway): readonly State[] {
  const refusals = [
    ["the limit of runs", 429, "rate_limited", "wait"],
    ["a level of an older version", 409, "level_version_outdated", "outdated"],
    ["a run of a level that is gone", 404, "unknown_level", "gone"],
    ["a run of a level that is locked", 403, "level_locked", "locked"],
    ["a run that was refused", 422, "invalid_program", "refused"],
    ["a run that failed", 500, "internal_error", "lost"],
  ] as const;
  const said = refusals.map(([name, status, code, notice]): State => {
    return {
      name: `${name}, ${pathway} (replaced answer)`,
      covers: { kind: "level", stage: "open", run: runBeside[notice], notice },
      async set(scene) {
        const { page, language } = scene;
        const { shown } = await openBuilt(scene, pathway, "move");
        await answerRuns(
          page,
          status,
          { error: { code, ...(status === 429 ? { limit: "run_player" } : {}) } },
          status === 429 ? { "Retry-After": "600" } : undefined,
        );
        await runControl(page, "run", language).click();
        await expect(page.getByRole("status").nth(1)).not.toBeEmpty();
        // Only an older version can be read again.
        const texts = [noticeWords[notice][language]];
        return shown({ texts, isReadingOffered: status === 409 });
      },
    };
  });
  return [...said, refusedAfterDropped(pathway)];
}

function settingsShows(language: Language, more: readonly string[] = []): string[] {
  return [
    ...backAndHome(language),
    sign("showCode", language),
    sign("enterCode", language),
    sign("deletePlayer", language),
    ...languageNames(language),
    ...more,
  ];
}

// The settings, with a language that could not be saved.
async function failLanguage(
  scene: Scene,
  pathway: Pathway,
): Promise<{ parts: Parts; shown: Shown }> {
  const { page, language } = scene;
  const parts = await arrive(scene, "settings", { pathway });
  await page.route(`**${me}`, (route) =>
    route.request().method() === "PATCH" ? route.fulfill({ status: 500 }) : route.fallback(),
  );
  const other = otherOf(language);
  await page.getByRole("button", { name: ownNames[other][language], exact: true }).click();
  await page.getByRole("button", { name: ownNames[language][other], exact: true }).click();
  const [first] = parts.made as [MadeProfile];
  const shown = withFrame(first, 1, language, {
    controls: settingsShows(language, [sign("tryAgain", language)]),
    texts: [translations.settings.languageNotSaved[language]],
  });
  return { parts, shown };
}

// Back from the warning before the answer for a new code, which is replaced.
async function leaveCode(
  scene: Scene,
  pathway: Pathway,
  answer: { status: number; json?: object },
  text: keyof typeof codes,
): Promise<Shown> {
  const { page, language } = scene;
  const parts = await arrive(scene, "show-code", { pathway });
  const held: Route[] = [];
  await page.route(`**${newCode}`, (route) => {
    held.push(route);
  });
  await control(page, "confirm", language).click();
  await expect.poll(() => held.length).toBe(1);
  await control(page, "back", language).click();
  await held[0]?.fulfill(answer);
  const [first] = parts.made as [MadeProfile];
  return withFrame(first, 1, language, {
    controls: settingsShows(language),
    texts: [codes[text][language]],
  });
}

function showCodeShows(
  language: Language,
  profile: MadeProfile,
  pathway: Pathway,
  more: readonly string[] = [],
): Shown {
  const isWorded = pathway === "builder";
  return withFrame(profile, 1, language, {
    controls: [...back(language), sign("confirm", language)],
    texts: [...(isWorded ? [codes.warning[language]] : []), ...more],
    pictures: isWorded ? [] : [sign("oldCodeEnds", language)],
  });
}

function codeShows(language: Language, profile: MadeProfile, pathway: Pathway): Shown {
  const hints = [sign("writeDown", language), sign("worksOnce", language)];
  return withFrame(profile, 1, language, {
    controls: back(language),
    texts: pathway === "builder" ? hints : [],
    pictures: pathway === "builder" ? [] : hints,
  });
}

function deleteShows(
  language: Language,
  profile: MadeProfile,
  pathway: Pathway,
  more: readonly string[] = [],
): Shown {
  const isWorded = pathway === "builder";
  return withFrame(profile, 1, language, {
    controls: [...back(language), sign("confirm", language)],
    texts: [...(isWorded ? [deletion.question[language]] : []), ...more],
    pictures: isWorded ? [] : [sign("deletePlayer", language), sign("progressLost", language)],
  });
}

// A delete that does not happen, by a replaced answer.
async function failDelete(
  scene: Scene,
  pathway: Pathway,
  answer: { status: number; json?: object; headers?: Record<string, string> },
  text: "notDeleted" | "notKnown",
): Promise<Shown> {
  const { page, language } = scene;
  const parts = await arrive(scene, "deletion", { pathway });
  await page.route(`**${me}`, (route) =>
    route.request().method() === "DELETE" ? route.fulfill(answer) : route.fallback(),
  );
  await control(page, "confirm", language).click();
  const [first] = parts.made as [MadeProfile];
  return deleteShows(language, first, pathway, [deletion[text][language]]);
}

function entryShows(language: Language, ways: readonly string[]): string[] {
  return [...ways, ...keyNames, sign("erase", language), sign("send", language)];
}

const startStates: readonly State[] = [
  {
    name: "a first visit",
    async set({ page, language }) {
      await openStored(page, language);
      return startShows(language, []);
    },
  },
  {
    name: "one player",
    async set({ page, server, language }) {
      const own = await made(server, language, 1);
      await openStored(page, language, listFor(own));
      return startShows(language, [knownCard(own[0] as MadeProfile, 1, language)]);
    },
  },
  {
    name: "four players",
    async set({ page, server, language }) {
      const own = await made(server, language, 4);
      await openStored(page, language, listFor(own));
      return startShows(
        language,
        own.map((one, at) => knownCard(one, at + 1, language)),
      );
    },
  },
  {
    name: "seven players, the last with a mark written as a number",
    async set({ page, server, language }) {
      const own = await made(server, language, 7);
      const marks = [1, 2, 3, 4, 5, 6, 12];
      await openStored(
        page,
        language,
        listOf(own.map((profile, at) => ({ profile, mark: marks[at] as number }))),
      );
      return startShows(
        language,
        own.map((one, at) => knownCard(one, marks[at] as number, language)),
      );
    },
  },
  {
    name: "two players whose cards are still being read",
    async set({ page, server, language }) {
      const own = await made(server, language, 2);
      for (const profile of own) {
        await silenceReadings(page, profile);
      }
      await openStored(page, language, listFor(own));
      return startShows(
        language,
        own.map((_, at) => unreadCard("reading", at + 1, language)),
      );
    },
  },
  {
    name: "a card of a player that the server does not know",
    async set({ page, server, language }) {
      const own = await made(server, language, 2);
      await deleteOnServer(server, own[0] as MadeProfile);
      await openStored(page, language, listFor(own));
      return startShows(language, [
        unreadCard("unknown", 1, language),
        knownCard(own[1] as MadeProfile, 2, language),
      ]);
    },
  },
  {
    name: "a card that cannot be read now (replaced answer)",
    async set({ page, server, language }) {
      const own = await made(server, language, 2);
      await page.route(`**${me}`, async (route) => {
        const authorization = await route.request().headerValue("authorization");
        const isFirst = authorization === `Bearer ${(own[0] as MadeProfile).id()}`;
        await (isFirst ? route.fulfill({ status: 500 }) : route.fallback());
      });
      await openStored(page, language, listFor(own));
      return startShows(language, [
        unreadCard("not-readable", 1, language),
        knownCard(own[1] as MadeProfile, 2, language),
      ]);
    },
  },
  {
    name: "a card that could not be taken away",
    async set(scene) {
      const { page, language } = scene;
      const parts = await arrive(scene, "card-removal");
      await failRemoval(page, language);
      const face = cardFace({ kind: "not-removed" }, undefined);
      return startShows(
        language,
        [
          unreadCard("not-removed", 1, language),
          removeAgainName(face, 1, language),
          knownCard(parts.made[1] as MadeProfile, 2, language),
        ],
        { moved: true },
      );
    },
  },
  {
    name: "a player that is not saved",
    async set(scene) {
      const { page, language } = scene;
      const newcomer = newcomerOf(page);
      const parts = await arrive(scene, "not-saved");
      const looks = await newcomer;
      await control(page, "back", language).click();
      return startShows(
        language,
        [
          knownCard(parts.made[0] as MadeProfile, 1, language),
          knownCard(parts.made[1] as MadeProfile, 2, language),
          cardName(looksFace(looks), 3, language),
          notSavedName(looksFace(looks), 3, language),
        ],
        { moved: true },
      );
    },
  },
  {
    name: "a notice of data that cannot be read",
    async set({ page, server, language }) {
      const own = await made(server, language, 1);
      await openStored(page, language, listFor(own).replace("]}", ',{"id":"zz"}]}'));
      return startShows(language, [knownCard(own[0] as MadeProfile, 1, language)], {
        notice: true,
      });
    },
  },
  {
    name: "the message of a creation that did not work (replaced answer)",
    async set({ page, language }) {
      await openStored(page, language);
      await page.route(`**${players}`, (route) => route.fulfill({ status: 500 }));
      await control(page, "play", language).click();
      return startShows(language, [], { texts: [translations.errors.general[language]] });
    },
  },
  {
    name: "the message of the limit, while the control rests (replaced answer)",
    async set({ page, language }) {
      await openStored(page, language);
      await page.route(`**${players}`, (route) =>
        route.fulfill({
          status: 429,
          headers: { "Retry-After": "600" },
          json: { error: { code: "rate_limited", limit: "profile_create_ip" } },
        }),
      );
      await control(page, "play", language).click();
      return startShows(language, [], { texts: [translations.errors.rateLimited[language]] });
    },
  },
];

const states: Readonly<Record<ScreenName, readonly State[]>> = {
  start: startStates,
  "card-removal": [
    {
      name: "the server does not know the player",
      async set(scene) {
        const { language } = scene;
        await arrive(scene, "card-removal");
        return withFrame(undefined, 1, language, {
          controls: [...back(language), sign("confirm", language)],
          texts: [cardWords.removeUnknown[language]],
        });
      },
    },
    {
      name: "the card could not be taken away before",
      async set(scene) {
        const { page, language } = scene;
        await arrive(scene, "card-removal");
        await failRemoval(page, language);
        await card(page, 0).click();
        return withFrame(undefined, 1, language, {
          controls: [...back(language), sign("confirm", language)],
          texts: [cardWords.removeDeleted[language]],
        });
      },
    },
  ],
  "full-browser": [
    {
      name: "from the start screen",
      async set(scene) {
        const { language } = scene;
        await arrive(scene, "full-browser");
        return {
          controls: back(language),
          texts: [explanations.full[language]],
          moved: true,
        };
      },
    },
    {
      name: "from the settings",
      async set(scene) {
        const { language } = scene;
        const parts = await arrive(scene, "full-browser", { at: 1 });
        return withFrame(parts.made[0], 1, language, {
          controls: back(language),
          texts: [explanations.full[language]],
        });
      },
    },
  ],
  "no-storage": [
    {
      name: "explained",
      async set(scene) {
        const { language } = scene;
        await arrive(scene, "no-storage");
        return {
          controls: back(language),
          texts: [explanations.noStorage[language]],
          moved: true,
        };
      },
    },
  ],
  "newer-data": [
    {
      name: "every player stored",
      async set(scene) {
        const { language } = scene;
        await arrive(scene, "newer-data");
        return {
          controls: [...back(language), sign("reload", language), sign("goOn", language)],
          texts: [explanations.newer[language]],
          moved: true,
        };
      },
    },
    {
      name: "a player in memory only",
      async set(scene) {
        const { page, language } = scene;
        await arrive(scene, "not-saved");
        await control(page, "back", language).click();
        await refuseLists(page, false);
        await makeNewer(page);
        await control(page, "newPlayer", language).click();
        return {
          controls: [...back(language), sign("goOn", language)],
          texts: [explanations.newerAndNotSaved[language]],
          moved: true,
        };
      },
    },
  ],
  "damaged-data": [
    {
      name: "explained",
      async set(scene) {
        const { language } = scene;
        await arrive(scene, "damaged-data");
        return {
          controls: back(language),
          texts: [explanations.damaged[language]],
          moved: true,
        };
      },
    },
  ],
  "not-saved": [
    {
      name: "another try to save",
      async set(scene) {
        const { page, language } = scene;
        const newcomer = newcomerOf(page);
        await arrive(scene, "not-saved");
        return withFrame(await newcomer, 3, language, {
          controls: [...back(language), sign("tryAgain", language)],
          texts: [explanations.notSaved[language]],
        });
      },
    },
    {
      name: "a newer list",
      async set(scene) {
        const { page, language } = scene;
        const newcomer = newcomerOf(page);
        await arrive(scene, "not-saved");
        const looks = await newcomer;
        await control(page, "back", language).click();
        await refuseLists(page, false);
        await makeNewer(page);
        await page
          .getByRole("button", { name: notSavedName(looksFace(looks), 3, language), exact: true })
          .click();
        return withFrame(looks, 3, language, {
          controls: [...back(language), sign("goOn", language)],
          texts: [explanations.notSavedForNewer[language]],
        });
      },
    },
  ],
  pathway: [
    {
      name: "none chosen",
      async set(scene) {
        const { language } = scene;
        const parts = await arrive(scene, "pathway");
        return withFrame(parts.made[0], 1, language, {
          controls: [...back(language), ...pathwayNames(language)],
        });
      },
    },
    {
      name: "the last one marked",
      async set({ page, server, language }) {
        const own = await made(server, language, 1);
        await openStored(
          page,
          language,
          listOf([{ profile: own[0] as MadeProfile, pathway: "builder" }]),
        );
        await card(page, 0).click();
        return withFrame(own[0], 1, language, {
          controls: [...back(language), ...pathwayNames(language)],
        });
      },
    },
  ],
  map: [
    {
      name: "the older pathway with one level",
      async set(scene) {
        const { language } = scene;
        const parts = await arrive(scene, "map", { pathway: "builder" });
        const [first] = parts.made as [MadeProfile];
        return withFrame(first, 1, language, {
          controls: await mapControls(scene, first, "builder"),
        });
      },
    },
    {
      name: "a pathway without a level",
      async set(scene) {
        const { language } = scene;
        const parts = await arrive(scene, "map");
        const [first] = parts.made as [MadeProfile];
        return withFrame(first, 1, language, {
          controls: await mapControls(scene, first, "explorer"),
          texts: [sign("noLevels", language)],
        });
      },
    },
    {
      name: "15 levels, solved with and without a star, open and locked",
      async set(scene) {
        const { language } = scene;
        const parts = await arrive(scene, "map", {
          before: ({ made: own }) => fillMap(scene, own[0] as MadeProfile),
        });
        const [first] = parts.made as [MadeProfile];
        const controls = await mapControls(scene, first, "explorer");
        expect(controls).toHaveLength(18);
        return withFrame(first, 1, language, { controls });
      },
    },
    {
      name: "a tap on a locked level",
      async set(scene) {
        const { page, language } = scene;
        const parts = await arrive(scene, "map", {
          before: ({ made: own }) => fillMap(scene, own[0] as MadeProfile),
        });
        await levels(page).nth(4).click();
        const [first] = parts.made as [MadeProfile];
        return withFrame(first, 1, language, {
          controls: await mapControls(scene, first, "explorer"),
          texts: [translations.map.locked[language]],
        });
      },
    },
    {
      name: "the levels could not be read (replaced answer)",
      async set(scene) {
        const { page, language } = scene;
        const parts = await arrive(scene, "map", {
          before: async () => {
            await page.route("**/api/v1/pathways/*/levels", (route) =>
              route.fulfill({ status: 500 }),
            );
          },
        });
        const [first] = parts.made as [MadeProfile];
        return withFrame(first, 1, language, {
          controls: [
            ...backAndHome(language),
            sign("tryAgain", language),
            sign("settings", language),
          ],
          texts: [translations.errors.general[language]],
        });
      },
    },
  ],
  level: [
    {
      name: "a level that is still read",
      covers: { kind: "reading" },
      async set(scene) {
        const { page, language } = scene;
        const parts = await arrive(scene, "map");
        await holdAnswers(page, anyLevel, "GET");
        await levels(page).first().click();
        return levelShows(scene, parts.made[0], 1, { pictures: [sign("waiting", language)] });
      },
    },
    {
      name: "a 5 by 5 level with walls",
      covers: { kind: "level", stage: "open", run: "ready" },
      async set(scene) {
        const { language } = scene;
        const parts = await arrive(scene, "map");
        await levels(scene.page).first().click();
        return levelShows(scene, parts.made[0], 1, {
          boards: 1,
          controls: editorControls(language, turning),
          pictures: [placeName(language)],
        });
      },
    },
    {
      name: "an 8 by 8 level of the older pathway",
      covers: { kind: "level", stage: "open", run: "ready" },
      async set(scene) {
        const { page, server } = scene;
        const parts = await arrive(scene, "map", {
          pathway: "builder",
          before: ({ made: own }) =>
            solveBefore(server, (own[0] as MadeProfile).id(), levelPlan, "builder", 9),
        });
        await levels(page).nth(8).click();
        const { language } = scene;
        return levelShows(scene, parts.made[0], 9, {
          boards: 1,
          controls: editorControls(language, everyBlock),
          pictures: [placeName(language)],
          code: "",
        });
      },
    },
    {
      name: "a level that could not be read (replaced answer)",
      covers: { kind: "not-readable" },
      async set(scene) {
        const { page, language } = scene;
        const parts = await arrive(scene, "map", {
          before: async () => {
            await page.route(`**${anyLevel}`, (route) => route.fulfill({ status: 500 }));
          },
        });
        await levels(page).first().click();
        return levelShows(scene, parts.made[0], 1, {
          controls: [...back(language), sign("tryAgain", language)],
          texts: [translations.errors.general[language]],
        });
      },
    },
    {
      name: "a level that is gone",
      covers: { kind: "gone" },
      async set(scene) {
        const { page, server, language } = scene;
        const parts = await arrive(scene, "map");
        await importLevels(server, withoutFirst);
        await levels(page).first().click();
        return levelShows(scene, parts.made[0], 1, {
          texts: [translations.levelRefusals.levelGone[language]],
        });
      },
    },
  ],
  settings: [
    ...(["explorer", "builder"] as const).map(
      (pathway): State => ({
        name: `the ${pathway} pathway`,
        async set(scene) {
          const { language } = scene;
          const parts = await arrive(scene, "settings", { pathway });
          return withFrame(parts.made[0], 1, language, { controls: settingsShows(language) });
        },
      }),
    ),
    ...(["explorer", "builder"] as const).map(
      (pathway): State => ({
        name: `the language not saved, ${pathway} (replaced answers)`,
        set: async (scene) => (await failLanguage(scene, pathway)).shown,
      }),
    ),
    ...(["explorer", "builder"] as const).flatMap((pathway): State[] => [
      {
        name: `the notice of a lost code, ${pathway} (replaced answer)`,
        set: (scene) => leaveCode(scene, pathway, { status: 500 }, "lost"),
      },
      {
        name: `the notice of a code not shown, ${pathway} (replaced answer)`,
        set: (scene) =>
          leaveCode(scene, pathway, { status: 200, json: { recovery_code: "WMWMWM" } }, "notShown"),
      },
    ]),
  ],
  "show-code": [
    ...(["explorer", "builder"] as const).map(
      (pathway): State => ({
        name: `the warning, ${pathway}`,
        async set(scene) {
          const { language } = scene;
          const parts = await arrive(scene, "show-code", { pathway });
          return showCodeShows(language, parts.made[0] as MadeProfile, pathway);
        },
      }),
    ),
    ...(["explorer", "builder"] as const).map(
      (pathway): State => ({
        name: `the warning with the message of a lost answer, ${pathway} (replaced answer)`,
        async set(scene) {
          const { page, language } = scene;
          const parts = await arrive(scene, "show-code", { pathway });
          await page.route(`**${newCode}`, (route) => route.fulfill({ status: 500 }));
          await control(page, "confirm", language).click();
          return showCodeShows(language, parts.made[0] as MadeProfile, pathway, [
            codes.lost[language],
          ]);
        },
      }),
    ),
  ],
  code: (["explorer", "builder"] as const).map(
    (pathway): State => ({
      name: `the code, ${pathway}`,
      async set(scene) {
        const { language } = scene;
        const parts = await arrive(scene, "code", { pathway });
        return codeShows(language, parts.made[0] as MadeProfile, pathway);
      },
    }),
  ),
  deletion: [
    ...(["explorer", "builder"] as const).map(
      (pathway): State => ({
        name: `the question, ${pathway}`,
        async set(scene) {
          const { language } = scene;
          const parts = await arrive(scene, "deletion", { pathway });
          return deleteShows(language, parts.made[0] as MadeProfile, pathway);
        },
      }),
    ),
    {
      name: "after a try whose end is not known, builder (replaced answer)",
      set: (scene) => failDelete(scene, "builder", { status: 500 }, "notKnown"),
    },
    {
      name: "after a try that was refused, explorer (replaced answer)",
      set: (scene) =>
        failDelete(
          scene,
          "explorer",
          {
            status: 429,
            headers: { "Retry-After": "1" },
            json: { error: { code: "rate_limited", limit: "profile_create_ip" } },
          },
          "notDeleted",
        ),
    },
  ],
  "code-entry": [
    {
      name: "from the start screen, nothing entered",
      async set(scene) {
        const { language } = scene;
        await arrive(scene, "code-entry");
        return { controls: entryShows(language, back(language)), moved: true };
      },
    },
    ...(["explorer", "builder"] as const).map(
      (pathway): State => ({
        name: `from the settings, ${pathway}, six entered`,
        async set(scene) {
          const { page, language } = scene;
          const parts = await arrive(scene, "code-entry", { at: 1, pathway });
          await typeCode(page, () => "WMWMWM");
          return withFrame(parts.made[0], 1, language, {
            controls: entryShows(language, backAndHome(language)),
          });
        },
      }),
    ),
    {
      name: "a code that did not work, builder (replaced answer)",
      async set(scene) {
        const { page, language } = scene;
        const parts = await arrive(scene, "code-entry", { at: 1, pathway: "builder" });
        await page.route(`**${recoverPath}`, (route) =>
          route.fulfill({ status: 404, json: { error: { code: "recovery_failed" } } }),
        );
        await typeCode(page, () => "WMWMWM");
        await control(page, "send", language).click();
        return withFrame(parts.made[0], 1, language, {
          controls: entryShows(language, backAndHome(language)),
          texts: [translations.errors.recoveryFailed[language]],
        });
      },
    },
  ],
  "general-error": [
    {
      name: "after a fault",
      async set(scene) {
        const { language } = scene;
        await arrive(scene, "general-error");
        return {
          controls: back(language),
          texts: [translations.errors.general[language]],
          moved: true,
        };
      },
    },
  ],
};

// The screen of a level is in the state that it claims: what Run, the editor and the controls of a
// playback do, what the message area, the screen and the editor say, and what stands as the result
// and beside it.
async function expectCovers({ page, language }: Scene, covers: Covers): Promise<void> {
  // The waiting sign of the frame, the message area, the line of the screen and the answer of the
  // editor, in this order.
  const [message, news, answer] = [1, 2, 3].map((at) => page.getByRole("status").nth(at)) as [
    Locator,
    Locator,
    Locator,
  ];
  const { levelChanged, levelGone } = translations.levelRefusals;
  await expect(board(page, language)).toHaveCount(covers.kind === "level" ? 1 : 0);
  if (covers.kind !== "level") {
    const words = {
      nothing: undefined,
      reading: "",
      "not-readable": translations.errors.general[language],
      gone: levelGone[language],
    }[covers.kind];
    await expect(news).toHaveText(words as string);
    await expect(news.getByRole("img", { name: sign("waiting", language) })).toHaveCount(
      covers.kind === "reading" ? 1 : 0,
    );
    await expect(control(page, "tryAgain", language)).toHaveCount(
      covers.kind === "not-readable" ? 1 : 0,
    );
    return;
  }
  const rests = (target: Locator, isResting: boolean) =>
    expect(target).toHaveAttribute("aria-disabled", String(isResting));
  const { editor, pauseOrGoOn, backToStart, skip } = stageControls[covers.stage];
  const run = runControl(page, "run", language);
  await rests(run, covers.run !== "ready");
  await expect(hourglassIn(run)).toHaveCount(covers.run === "waiting" ? 1 : 0);
  await rests(paletteBlock(page, "move", language), !editor);
  const held = pauseOrGoOn === "go-on" ? "goOn" : "pause";
  await rests(runControl(page, held, language), pauseOrGoOn === undefined);
  await rests(runControl(page, "backToStart", language), !backToStart);
  await rests(runControl(page, "skip", language), !skip);
  const { notice, outcome, star, next, dropped = false, refused } = covers;
  await expect(message).toHaveText(notice === undefined ? "" : noticeWords[notice][language]);
  const pictures = resultArea(page).locator("img");
  if (outcome === undefined) {
    await expect(resultArea(page)).toBeEmpty();
  } else {
    const drawing =
      outcome === "reached_goal" ? "success" : `(explorer|builder)-${outcome.replace("_", "-")}`;
    await expect(pictures.first()).toHaveAttribute("src", new RegExp(`/${drawing}-`));
    await expect(pictures).toHaveCount(star === "earned" || star === "empty" ? 2 : 1);
    const stars = { earned: "star", empty: "empty-star", none: undefined }[star ?? "none"];
    if (stars !== undefined) {
      await expect(pictures.last()).toHaveAttribute("src", new RegExp(`/${stars}-`));
    }
  }
  await expect(wayOn(page, "nextLevel", language)).toHaveCount(next === "found" ? 1 : 0);
  if (next !== undefined) {
    await expect(
      page.getByRole("img", { name: sign("waiting", language), exact: true }),
    ).toHaveCount(next === "reading" ? 1 : 0);
  }
  await expect(news).toHaveText(dropped ? levelChanged[language] : "");
  const drawn = refused === undefined ? undefined : refusalDrawings[refused];
  await expect(answer.locator("img")).toHaveCount(drawn === undefined ? 0 : 1);
  if (drawn !== undefined) {
    await expect(answer.locator("img")).toHaveAttribute("src", new RegExp(`/${drawn}-`));
  }
}

// What stands on the page. A picture and a text count only when they are seen.
const readScreen = (page: Page) =>
  page.evaluate(() => {
    const main = document.querySelector("main") ?? document.body;
    const isSeen = (element: Element) => {
      const { width, height } = element.getBoundingClientRect();
      return width > 0 && height > 0;
    };
    const buttons = [...document.querySelectorAll("button")];
    const controls = buttons.map((one) => one.getAttribute("aria-label") ?? "");
    // The hourglass is not the picture of a control.
    const unpictured = controls.filter(
      (_, at) =>
        ![...(buttons[at]?.querySelectorAll("img") ?? [])].some(
          (one) => isSeen(one) && !one.src.includes("/waiting-"),
        ),
    );
    const texts: string[] = [];
    // Texts outside of controls that have no picture beside them.
    const bare: string[] = [];
    const walker = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      const words = node.textContent?.trim() ?? "";
      const holder = node.parentElement;
      const isCode = holder?.closest("button, [translate='no']") !== null;
      if (words === "" || holder === null || isCode || !isSeen(holder)) {
        continue;
      }
      texts.push(words);
      const beside = [holder, holder.parentElement].some((around) =>
        [...(around?.querySelectorAll("img") ?? [])].some(
          (one) => one.closest("button") === null && isSeen(one),
        ),
      );
      if (!beside) {
        bare.push(words);
      }
    }
    const pictures = [...main.querySelectorAll("img")]
      .filter((one) => one.closest("button") === null && one.alt !== "")
      .map((one) => one.alt);
    const groups = [...main.querySelectorAll("fieldset")].map(
      (one) => one.getAttribute("aria-label") ?? "",
    );
    // It has no words, so it stands for the group of the two languages (WR-L8).
    const globes = [...main.querySelectorAll("fieldset > img[src*='/languages-']")];
    return {
      controls,
      texts: texts.sort(),
      pictures: pictures.sort(),
      groups,
      globes: globes.filter(isSeen).length,
      bare,
      unpictured,
    };
  });

function expectedOf({ controls, texts = [], pictures = [] }: Shown, language: Language) {
  const names = languageNames(language);
  const hasSwitch = names.some((one) => controls.includes(one));
  return {
    controls: [...controls],
    texts: [...texts].sort(),
    pictures: [...pictures].sort(),
    groups: hasSwitch ? [sign("languages", language)] : [],
    globes: hasSwitch ? 1 : 0,
    bare: [],
    // A key is its characters and a language is its own name (WR-R2, WR-L8). Nothing else.
    unpictured: controls.filter((one) => keyNames.includes(one) || names.includes(one)),
  };
}

// What is wrong at the size of the window, one line for each finding.
const faultsOfSize = (page: Page) =>
  page.evaluate(async () => {
    await Promise.all([...document.images].map((one) => one.decode().catch(() => undefined)));
    const faults: string[] = [];
    const { scrollWidth, clientWidth } = document.documentElement;
    if (scrollWidth > clientWidth) {
      faults.push(`the page is ${scrollWidth - clientWidth} wider than the window`);
    }
    for (const element of document.querySelectorAll("#root *")) {
      const { left, right, width } = element.getBoundingClientRect();
      if (width > 0 && (left < -0.5 || right > clientWidth + 0.5)) {
        faults.push(`${element.tagName} from ${left} to ${right}`);
      }
    }
    for (const picture of document.images) {
      if (picture.naturalWidth === 0) {
        faults.push(`a picture that is not there: ${picture.src}`);
      }
    }
    for (const control of document.querySelectorAll("button")) {
      // What can be tapped is what the window shows.
      control.scrollIntoView({ block: "center", inline: "center" });
      const { left, top, width, height } = control.getBoundingClientRect();
      const name = control.getAttribute("aria-label");
      if (width < 48 || height < 48) {
        faults.push(`${name}: ${width} by ${height}`);
      }
      // What reacts to a tap at the edges and toward the corners of 48 by 48 around the middle.
      const [x, y] = [left + width / 2, top + height / 2];
      for (const [dx, dy] of [
        [0, 0],
        [-23.5, 0],
        [23.5, 0],
        [0, -23.5],
        [0, 23.5],
        [-16, -16],
        [16, -16],
        [-16, 16],
        [16, 16],
      ] as const) {
        if (document.elementFromPoint(x + dx, y + dy)?.closest("button") !== control) {
          faults.push(`${name}: no control at ${dx}, ${dy}`);
        }
      }
    }
    window.scrollTo(0, 0);
    return faults;
  });

// The line that shows where the keyboard is, at every control in the order of the page. With
// isSeenWhole each control that is reached also stands whole in the window, with nothing over its
// middle.
async function faultsOfKeyboard(page: Page, isSeenWhole = false): Promise<string[]> {
  const count = await page.getByRole("button").count();
  // Tab goes on from the frame, which is before the first control.
  await page.evaluate(() => document.querySelector("main")?.focus({ preventScroll: true }));
  const faults: string[] = [];
  for (let at = 0; at < count; at += 1) {
    await page.keyboard.press("Tab");
    const fault = await page.evaluate(
      ([place, isWhole]) => {
        const button = document.querySelectorAll("button")[place] as HTMLButtonElement;
        const name = button.getAttribute("aria-label");
        if (document.activeElement !== button) {
          return `Tab does not reach ${name}`;
        }
        if (isWhole) {
          const { left, top, right, bottom } = button.getBoundingClientRect();
          const { clientWidth, clientHeight } = document.documentElement;
          if (
            left < -0.5 ||
            top < -0.5 ||
            right > clientWidth + 0.5 ||
            bottom > clientHeight + 0.5
          ) {
            return `${name} is not whole in the window: ${left}, ${top} to ${right}, ${bottom}`;
          }
          const middle = document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
          if (middle?.closest("button") !== button) {
            return `${name} is covered`;
          }
        }
        const { outlineStyle, outlineWidth, outlineColor } = getComputedStyle(button);
        const isSeen =
          outlineStyle !== "none" &&
          Number.parseFloat(outlineWidth) >= 3 &&
          !outlineColor.endsWith(", 0)");
        return isSeen ? "" : `no line at ${name}`;
      },
      [at, isSeenWhole] as const,
    );
    if (fault !== "") {
      faults.push(fault);
    }
  }
  return faults;
}

const isFocusInScreen = (page: Page) =>
  page.evaluate(() => document.querySelector("main")?.contains(document.activeElement) === true);

// The screens whose states need other levels than those of the server without a plan.
const statePlans: Partial<Record<ScreenName, TreePlan>> = { map: mapPlan, level: levelPlan };

// What is measured together: the states of each screen, and apart from them those that a program
// and a run bring to the play screen, which in one test would come close to its time limit.
const ofLevel = [
  ["program", editorStates],
  ["run", runStates],
  ["result", resultStates],
  ["success", successStates],
  ["message", noticeStates],
] as const;
const measured = [
  ...screenNames.map((screen) => ({ screen, what: screen as string, list: states[screen] })),
  ...ofLevel.flatMap(([what, list]) =>
    pathways.map((pathway) => ({
      screen: "level" as const,
      what: `level with a ${what} of the ${pathway} pathway`,
      list: list(pathway),
    })),
  ),
];

for (const { screen, what, list } of measured) {
  test.describe(() => {
    test.use({ plan: statePlans[screen] });

    for (const language of languages) {
      test(`every screen: ${what}, in ${language}: in every state and at three sizes each control reacts on 48 by 48, with the name and the picture of the file, nothing is wider than the window, each message has a picture, and the keyboard shows where it is`, async ({
        context,
        server,
        recorder,
      }) => {
        const faults: string[] = [];
        let controls = 0;
        for (const state of list) {
          await onNewPage(context, recorder, async (page) => {
            await page.setViewportSize(laptop);
            const shown = await state.set({ page, server, recorder, language });
            await expect
              .poll(() => readScreen(page), `${state.name}: what stands on it`)
              .toEqual(expectedOf(shown, language));
            for (const [at, name] of shown.controls.entries()) {
              await expect(page.getByRole("button").nth(at)).toHaveAccessibleName(name);
            }
            if (shown.moved) {
              expect(await isFocusInScreen(page), `${state.name}: focus`).toBe(true);
            }
            if (state.covers !== undefined) {
              await expectCovers({ page, server, recorder, language }, state.covers);
            }
            for (const { size, width, height } of sizes) {
              await page.setViewportSize({ width, height });
              for (const fault of await faultsOfSize(page)) {
                faults.push(`${state.name}, ${size}: ${fault}`);
              }
              // The play screen moves with the size of the window, so the keyboard is tried at
              // each one.
              if (screen === "level") {
                for (const fault of await faultsOfKeyboard(page, true)) {
                  faults.push(`${state.name}, ${size}: ${fault}`);
                }
              }
            }
            if (screen !== "level") {
              for (const fault of await faultsOfKeyboard(page)) {
                faults.push(`${state.name}: ${fault}`);
              }
            }
            controls += shown.controls.length;
          });
        }
        expect(faults).toEqual([]);
        test.info().annotations.push({
          type: "measured",
          description: `${list.length} states, ${controls} controls, ${sizes.length} sizes`,
        });
      });
    }
  });
}

// The value of a member of the session that a state claims to show.
function claimed(covers: Covers, member: keyof typeof needed): string | undefined {
  if (member === "kind") {
    return covers.kind;
  }
  if (covers.kind !== "level") {
    return undefined;
  }
  return member === "dropped" ? String(covers.dropped === true) : covers[member];
}

test("every screen: the measured states of the play screen cover each kind, stage, notice, outcome, star, next level, dropped program and refused tap of its session, in each pathway that can show it", () => {
  const ofPathway = (pathway: Pathway) => ofLevel.flatMap(([, list]) => list(pathway));
  const all = [...states.level, ...pathways.flatMap(ofPathway)];
  expect(
    all.filter(({ covers }) => covers === undefined).map(({ name }) => name),
    "states of a level that do not say what they cover",
  ).toEqual([]);
  const findings: string[] = [];
  for (const [member, values] of Object.entries(needed) as [
    keyof typeof needed,
    Readonly<Record<string, Need>>,
  ][]) {
    for (const [value, need] of Object.entries(values)) {
      const isIn = (list: readonly State[]) =>
        list.some(({ covers }) => covers !== undefined && claimed(covers, member) === value);
      if (typeof need === "object") {
        if (isIn(all)) {
          findings.push(`${member} ${value} is claimed, though ${need.never}`);
        }
        continue;
      }
      const where = {
        each: pathways.map((pathway) => [pathway, ofPathway(pathway)] as const),
        builder: [["builder", ofPathway("builder")] as const],
        once: [["either pathway", all] as const],
      }[need];
      for (const [name, list] of where) {
        if (!isIn(list)) {
          findings.push(`no measured state of ${name} has ${member} ${value}`);
        }
      }
    }
  }
  expect(findings).toEqual([]);
});

test("every screen: the stages that are measured are the rows of the state table of the session", () => {
  const source = readFileSync(new URL("../src/play/play-session.ts", import.meta.url), "utf8");
  const table = /\nconst stages = \{\n([\s\S]*?)\n\} as const;\n/.exec(source)?.[1] ?? "";
  // A line that is no row stands here as it is, and so fails.
  const rows = table.split("\n").map((line) => /^ {2}(\w+): \{/.exec(line)?.[1] ?? line);
  expect(rows.sort()).toEqual(Object.keys(stageControls).sort());
});

for (const screen of screenNames) {
  test(`every screen: ${screen} has a way to it, a state that is measured and an action`, () => {
    expect([
      recipes[screen]?.length,
      states[screen]?.length,
      actions[screen]?.length,
    ]).not.toContain(0);
    expect([recipes[screen], states[screen], actions[screen]]).not.toContain(undefined);
  });
}

interface Tap {
  readonly target: Locator;
  // What one tap on it has to do.
  readonly check: () => Promise<void>;
}

interface Action {
  readonly name: string;
  // Brings the page to the control.
  readonly set: (scene: Scene) => Promise<readonly Tap[]>;
}

// Another screen is shown, and the focus is in it (WR-A5).
async function movedTo(
  { page, language }: Scene,
  screen: ScreenName,
  pathway?: Pathway,
): Promise<void> {
  await expect(marksIn(language, pathway)[screen](page)).toBeVisible();
  await expect(page.getByRole("main")).toBeFocused();
}

const one = (target: Locator, check: () => Promise<void>): readonly Tap[] => [{ target, check }];

const sent = ({ recorder }: Scene, method: string, path: string) =>
  recorder.sent(method, path).length;

const storedCount = async (page: Page) =>
  (JSON.parse((await storedList(page)) ?? '{"profiles":[]}') as { profiles: unknown[] }).profiles
    .length;

const languageControl = (page: Page, of: Language, shown: Language) =>
  page.getByRole("button", { name: ownNames[of][shown], exact: true });

// One tap on a control of the screen that leads to another one.
function leads(
  name: string,
  from: ScreenName,
  target: (scene: Scene) => Locator,
  to: ScreenName,
  arriving: Arriving = {},
): Action {
  return {
    name,
    async set(scene) {
      await arrive(scene, from, arriving);
      return one(target(scene), () => movedTo(scene, to));
    },
  };
}

const the =
  (name: PictureName) =>
  ({ page, language }: Scene) =>
    control(page, name, language);

async function startWith(scene: Scene, count: number): Promise<readonly MadeProfile[]> {
  const own = await made(scene.server, scene.language, count);
  await openStored(scene.page, scene.language, count === 0 ? undefined : listFor(own));
  return own;
}

// To the first level of the map, on the levels that the server has without a plan of a test.
async function openFirstLevel(scene: Scene, pathway: Pathway): Promise<void> {
  await arrive(scene, "map", { pathway });
  await levels(scene.page).first().click();
  await expect(board(scene.page, scene.language)).toBeVisible();
}

// "Play again", then Run and skip to the success again, and the next level, each by one tap, on one
// page: the server makes only so many players for one test. It judges both runs.
function successAction(pathway: Pathway): Action {
  return {
    name: `the ways on after a success, ${pathway}`,
    async set(scene) {
      const { page, language } = scene;
      const { length } = endings[pathway].reached_goal;
      await openFirstLevel(scene, pathway);
      for (const block of endings[pathway].reached_goal) {
        await paletteBlock(page, block, language).click();
      }
      await runControl(page, "run", language).click();
      await running(page, language);
      await runControl(page, "skip", language).click();
      await expect(resultArea(page)).toBeFocused();
      return [
        {
          target: wayOn(page, "playAgain", language),
          async check() {
            await expect(resultArea(page)).toBeEmpty();
            await expect(wayOn(page, "playAgain", language)).toHaveCount(0);
            // The control went with the tap, so the focus is on Run, and the program stays.
            await expect(runControl(page, "run", language)).toBeFocused();
            await expect(programBlocks(page)).toHaveCount(length);
          },
        },
        { target: runControl(page, "run", language), check: () => running(page, language) },
        {
          target: runControl(page, "skip", language),
          check: () => expect(resultArea(page)).toBeFocused(),
        },
        {
          target: wayOn(page, "nextLevel", language),
          async check() {
            await expect(page.locator("main p[translate='no']")).toHaveText("2");
            await expect(board(page, language)).toBeVisible();
            await expect(programBlocks(page)).toHaveCount(0);
            await expect(resultArea(page)).toBeEmpty();
            await expect(page.getByRole("main")).toBeFocused();
          },
        },
      ];
    },
  };
}

// Run, pause, go on, back to start and skip, each by one tap, on one playback of one pathway.
function runAction(pathway: Pathway): Action {
  return {
    name: `the controls of a run, ${pathway} (replaced answer)`,
    async set(scene) {
      const { page, language } = scene;
      await openFirstLevel(scene, pathway);
      await paletteBlock(page, "move", language).click();
      await answerRuns(page, 200, turnsOnTheSpot(pathway, "step_limit", 200));
      const of = (name: RunControlName) => runControl(page, name, language);
      const rests = (name: RunControlName, isResting: boolean) =>
        expect(of(name)).toHaveAttribute("aria-disabled", String(isResting));
      const tap = (name: RunControlName, check: () => Promise<void>) => ({
        target: of(name),
        check,
      });
      return [
        tap("run", async () => {
          await rests("pause", false);
          await rests("run", true);
          await expect(of("run")).toBeFocused();
        }),
        tap("pause", async () => {
          await expect(of("goOn")).toBeFocused();
        }),
        tap("goOn", async () => {
          await expect(of("pause")).toBeFocused();
        }),
        tap("backToStart", async () => {
          await rests("backToStart", true);
          await expect(of("backToStart")).toBeFocused();
        }),
        tap("skip", async () => {
          await expect(resultArea(page).locator("img")).toHaveCount(1);
          await rests("run", false);
          // The result takes the focus from the control that brought it (GR-T5).
          await expect(resultArea(page)).toBeFocused();
        }),
      ];
    },
  };
}

// What the editor does with a tap, for one pathway.
function editorActions(pathway: Pathway): readonly Action[] {
  const move = ({ page, language }: Scene) => paletteBlock(page, "move", language);
  const editorControl = (
    { page, language }: Scene,
    name: Exclude<keyof typeof translations.editorPictures, "place">,
  ) =>
    page.getByRole("button", {
      name: translations.editorPictures[name][language],
      exact: true,
    });
  // The program with its chosen block and its place, after a tap whose control keeps the focus.
  const reads = (scene: Scene, target: Locator, written: string) => ({
    target,
    check: async () => {
      await expect.poll(() => programOnPage(scene.page)).toBe(written);
      await expect(target).toBeFocused();
    },
  });
  const [moveName, leftName] = blockNames("id", ["move", "turn_left"]) as [string, string];
  const [two, three] = [twice("id"), `${translations.blockNames.repeat.id} 3`];
  // Whether the place stands before or behind the one block of the program.
  const entries = ({ page }: Scene) =>
    page.locator("main ol:not([translate]) > li > button, main ol:not([translate]) > li > img");
  const tags = (scene: Scene) => entries(scene).evaluateAll((all) => all.map((one) => one.tagName));
  const withOneBlock = async (scene: Scene) => {
    await openFirstLevel(scene, pathway);
    await addBlocks(scene, "move");
    await expect(programBlocks(scene.page)).toHaveCount(1);
  };
  return [
    {
      name: `add a block, ${pathway}`,
      async set(scene) {
        await openFirstLevel(scene, pathway);
        return one(move(scene), async () => {
          await expect(programBlocks(scene.page)).toHaveCount(1);
          await expect(move(scene)).toBeFocused();
        });
      },
    },
    {
      name: `choose a block, ${pathway}`,
      async set(scene) {
        await withOneBlock(scene);
        const block = programBlocks(scene.page).first();
        return one(block, () => expect(block).toHaveAttribute("aria-pressed", "true"));
      },
    },
    {
      name: `move the place back and on, ${pathway}`,
      async set(scene) {
        await withOneBlock(scene);
        const shows = (order: readonly string[]) => () =>
          expect.poll(() => tags(scene)).toEqual(order);
        return [
          { target: editorControl(scene, "placeBack"), check: shows(["IMG", "BUTTON"]) },
          { target: editorControl(scene, "placeOn"), check: shows(["BUTTON", "IMG"]) },
        ];
      },
    },
    {
      name: `remove a block, ${pathway}`,
      async set(scene) {
        await withOneBlock(scene);
        await programBlocks(scene.page).first().click();
        return one(editorControl(scene, "remove"), async () => {
          await expect(programBlocks(scene.page)).toHaveCount(0);
          await expect(move(scene)).toBeFocused();
        });
      },
    },
    {
      name: `move a block later and earlier, ${pathway}`,
      async set(scene) {
        await openLevelAt(scene, pathway, 9);
        await addBlocks(scene, "move", "turn_left");
        await programBlocks(scene.page).first().click();
        return [
          reads(scene, editorControl(scene, "moveLater"), `${leftName} ${moveName}* |`),
          reads(scene, editorControl(scene, "moveEarlier"), `${moveName}* | ${leftName}`),
        ];
      },
    },
    {
      name: `move a block into a repeat and out of it, ${pathway}`,
      async set(scene) {
        await openLevelAt(scene, pathway, 9);
        await addBlocks(scene, "repeat");
        await editorControl(scene, "placeOn").click();
        await addBlocks(scene, "move");
        await programBlocks(scene.page).nth(1).click();
        return [
          reads(scene, editorControl(scene, "moveIn"), `${two}[${moveName}* |]`),
          reads(scene, editorControl(scene, "moveOut"), `${two}[] ${moveName}* |`),
        ];
      },
    },
    {
      name: `count a repeat more and fewer, ${pathway}`,
      async set(scene) {
        await openLevelAt(scene, pathway, 9);
        await addBlocks(scene, "repeat");
        await programBlocks(scene.page).first().click();
        return [
          reads(scene, editorControl(scene, "more"), `${three}*[] |`),
          reads(scene, editorControl(scene, "fewer"), `${two}*[] |`),
        ];
      },
    },
  ];
}

const startActions: readonly Action[] = [
  {
    name: "Play creates a player",
    async set(scene) {
      await startWith(scene, 0);
      const before = sent(scene, "POST", players);
      return one(control(scene.page, "play", scene.language), async () => {
        await movedTo(scene, "pathway");
        expect(sent(scene, "POST", players) - before).toBe(1);
      });
    },
  },
  {
    name: "enter a code, on a first visit",
    async set(scene) {
      await startWith(scene, 0);
      return one(control(scene.page, "enterCode", scene.language), () =>
        movedTo(scene, "code-entry"),
      );
    },
  },
  {
    name: "the two languages",
    async set(scene) {
      const { page, language } = scene;
      await startWith(scene, 0);
      const other = otherOf(language);
      const speaks = async (wanted: Language) => {
        await expect(page.locator("html")).toHaveAttribute("lang", wanted);
        await expect(control(page, "play", wanted)).toBeVisible();
      };
      return [
        { target: languageControl(page, other, language), check: () => speaks(other) },
        { target: languageControl(page, language, other), check: () => speaks(language) },
      ];
    },
  },
  {
    name: "a card opens its player",
    async set(scene) {
      await startWith(scene, 2);
      return one(card(scene.page, 1), async () => {
        await movedTo(scene, "pathway");
        await expect(
          scene.page.getByRole("img", { name: cueSign(2).name[scene.language], exact: true }),
        ).toBeVisible();
      });
    },
  },
  {
    name: "new player",
    async set(scene) {
      await startWith(scene, 2);
      return one(control(scene.page, "newPlayer", scene.language), async () => {
        await movedTo(scene, "pathway");
        expect(await storedCount(scene.page)).toBe(3);
      });
    },
  },
  leads("enter a code, with players", "start", the("enterCode"), "code-entry"),
  {
    name: "the notice of unreadable data opens its explanation",
    async set(scene) {
      const { page, server, language } = scene;
      const own = await made(server, language, 1);
      await openStored(page, language, listFor(own).replace("]}", ',{"id":"zz"}]}'));
      return one(control(page, "damagedData", language), () => movedTo(scene, "damaged-data"));
    },
  },
  {
    name: "a card that cannot be read is read again (replaced answer)",
    async set(scene) {
      const { page, server, language } = scene;
      const own = await made(server, language, 1);
      let failures = 0;
      await page.route(`**${me}`, async (route) => {
        failures += 1;
        await (failures === 1 ? route.fulfill({ status: 500 }) : route.fallback());
      });
      await openStored(page, language, listFor(own));
      await expect(card(page, 0)).toHaveAccessibleName(unreadCard("not-readable", 1, language));
      return one(card(page, 0), async () => {
        await expect(card(page, 0)).toHaveAccessibleName(
          knownCard(own[0] as MadeProfile, 1, language),
        );
      });
    },
  },
  {
    name: "a card of a player that is not known asks before it goes",
    async set(scene) {
      const { page, server, language } = scene;
      const own = await made(server, language, 1);
      await deleteOnServer(server, own[0] as MadeProfile);
      await openStored(page, language, listFor(own));
      await expect(card(page, 0)).toHaveAccessibleName(unreadCard("unknown", 1, language));
      return one(card(page, 0), () => movedTo(scene, "card-removal"));
    },
  },
  {
    name: "another try beside a card takes it away",
    async set(scene) {
      const { page, language } = scene;
      await arrive(scene, "card-removal");
      await failRemoval(page, language);
      const again = againControl(page, language);
      return one(again, async () => {
        await expect(cards(page)).toHaveCount(1);
      });
    },
  },
  {
    name: "the control of a player that is not saved",
    async set(scene) {
      const { page, language } = scene;
      await arrive(scene, "not-saved");
      await control(page, "back", language).click();
      const unsaved = page.getByRole("button", {
        name: new RegExp(`^${sign("notSaved", language)}, `),
      });
      return one(unsaved, () => movedTo(scene, "not-saved"));
    },
  },
  {
    name: "new player with four stored",
    async set(scene) {
      await startWith(scene, 4);
      return one(control(scene.page, "newPlayer", scene.language), () =>
        movedTo(scene, "full-browser"),
      );
    },
  },
  {
    name: "enter a code with four stored",
    async set(scene) {
      await startWith(scene, 4);
      return one(control(scene.page, "enterCode", scene.language), () =>
        movedTo(scene, "full-browser"),
      );
    },
  },
];

const actions: Readonly<Record<ScreenName, readonly Action[]>> = {
  start: startActions,
  "card-removal": [
    {
      name: "back",
      async set(scene) {
        await arrive(scene, "card-removal");
        return one(control(scene.page, "back", scene.language), async () => {
          await movedTo(scene, "start");
          await expect(cards(scene.page)).toHaveCount(2);
        });
      },
    },
    {
      name: "confirm",
      async set(scene) {
        await arrive(scene, "card-removal");
        return one(control(scene.page, "confirm", scene.language), async () => {
          await movedTo(scene, "start");
          await expect(cards(scene.page)).toHaveCount(1);
        });
      },
    },
  ],
  "full-browser": [
    leads("back, opened from the start screen", "full-browser", the("back"), "start"),
    leads("back, opened from the settings", "full-browser", the("back"), "start", { at: 1 }),
  ],
  "no-storage": [leads("back", "no-storage", the("back"), "start")],
  "newer-data": [
    leads("back", "newer-data", the("back"), "start"),
    {
      name: "open the page again",
      async set(scene) {
        await arrive(scene, "newer-data");
        await scene.page.evaluate(() => Reflect.set(window, "isSame", true));
        return one(control(scene.page, "reload", scene.language), async () => {
          await expect(marksIn(scene.language).start(scene.page)).toBeVisible();
          expect(await scene.page.evaluate(() => Reflect.get(window, "isSame"))).toBeUndefined();
        });
      },
    },
    {
      name: "go on",
      async set(scene) {
        await arrive(scene, "newer-data");
        return one(control(scene.page, "goOn", scene.language), async () => {
          await movedTo(scene, "start");
          expect(
            await scene.page.evaluate(() =>
              window.localStorage.getItem("stepwise.profiles")?.includes('"version":1'),
            ),
          ).toBe(true);
        });
      },
    },
  ],
  "damaged-data": [leads("back", "damaged-data", the("back"), "start")],
  "not-saved": [
    leads("back", "not-saved", the("back"), "start"),
    {
      name: "try again",
      async set(scene) {
        await arrive(scene, "not-saved");
        await refuseLists(scene.page, false);
        return one(control(scene.page, "tryAgain", scene.language), async () => {
          await movedTo(scene, "pathway");
          expect(await storedCount(scene.page)).toBe(3);
        });
      },
    },
    {
      name: "go on, over a newer list",
      async set(scene) {
        const { page, language } = scene;
        await arrive(scene, "not-saved");
        await control(page, "back", language).click();
        await refuseLists(page, false);
        await makeNewer(page);
        await page
          .getByRole("button", { name: new RegExp(`^${sign("notSaved", language)}, `) })
          .click();
        return one(control(page, "goOn", language), async () => {
          await movedTo(scene, "pathway");
          expect(await storedCount(page)).toBe(3);
        });
      },
    },
  ],
  pathway: [
    leads("back", "pathway", the("back"), "start"),
    ...(["explorer", "builder"] as const).map((pathway) =>
      leads(pathway, "pathway", ({ page, language }) => choice(page, language, pathway), "map"),
    ),
  ],
  map: [
    leads("back", "map", the("back"), "pathway"),
    leads("home", "map", the("home"), "start"),
    leads("settings", "map", the("settings"), "settings"),
    ...[
      { name: "a solved level", at: 0 },
      { name: "an open level", at: 1 },
    ].map(
      ({ name, at }): Action => ({
        name,
        async set(scene) {
          await arrive(scene, "map", {
            before: ({ made: own }) =>
              solveLevel(scene.server, (own[0] as MadeProfile).id(), {
                pathway: "explorer",
                id: "explorer-1",
                star: true,
              }),
          });
          return one(levels(scene.page).nth(at), async () => {
            await expect(board(scene.page, scene.language)).toBeVisible();
            await expect(
              scene.page.locator("main p", { hasText: new RegExp(`^${at + 1}$`) }),
            ).toBeVisible();
            await expect(scene.page.getByRole("main")).toBeFocused();
          });
        },
      }),
    ),
    {
      name: "a locked level",
      async set(scene) {
        await arrive(scene, "map");
        return one(levels(scene.page).nth(2), async () => {
          await expect(
            scene.page.getByText(translations.map.locked[scene.language], { exact: true }),
          ).toBeVisible();
          await expect(marksIn(scene.language).map(scene.page)).toBeVisible();
        });
      },
    },
    {
      name: "try again, after a reading that failed (replaced answer)",
      async set(scene) {
        const { page, language } = scene;
        let readings = 0;
        await arrive(scene, "map", {
          before: async () => {
            await page.route("**/api/v1/pathways/*/levels", async (route) => {
              readings += 1;
              await (readings === 1 ? route.fulfill({ status: 500 }) : route.fallback());
            });
          },
        });
        return one(control(page, "tryAgain", language), async () => {
          await expect(levels(page)).toHaveCount(3);
        });
      },
    },
  ],
  level: [
    leads("back", "level", the("back"), "map"),
    ...pathways.flatMap(editorActions),
    ...pathways.map(runAction),
    ...pathways.map(successAction),
    // Both on one page: the server makes only so many players for one test.
    {
      name: "try again, after a reading of the level that failed, and after a run of a level of an older version (replaced answers)",
      async set(scene) {
        const { page, language } = scene;
        let readings = 0;
        await arrive(scene, "map", {
          before: async () => {
            await page.route(`**${anyLevel}`, async (route) => {
              readings += 1;
              await (readings === 1 ? route.fulfill({ status: 500 }) : route.fallback());
            });
          },
        });
        await levels(page).first().click();
        await answerRuns(page, 409, { error: { code: "level_version_outdated" } });
        const again = control(page, "tryAgain", language);
        const readAnew = async () => {
          await expect(board(page, language)).toBeVisible();
          await expect(page.getByRole("main")).toBeFocused();
          await expect(again).toHaveCount(0);
        };
        return [
          { target: again, check: readAnew },
          {
            target: paletteBlock(page, "move", language),
            check: () => expect(programBlocks(page)).toHaveCount(1),
          },
          {
            target: runControl(page, "run", language),
            check: () => expect(again).toBeVisible(),
          },
          {
            target: again,
            async check() {
              await readAnew();
              await expect(programBlocks(page)).toHaveCount(1);
              await expect(page.getByRole("status").nth(1)).toBeEmpty();
            },
          },
        ];
      },
    },
  ],
  settings: [
    leads("back", "settings", the("back"), "map"),
    leads("home", "settings", the("home"), "start"),
    leads("show a code", "settings", the("showCode"), "show-code"),
    leads("enter a code", "settings", the("enterCode"), "code-entry"),
    leads("delete the player", "settings", the("deletePlayer"), "deletion"),
    {
      name: "the two languages",
      async set(scene) {
        const { page, language } = scene;
        await arrive(scene, "settings");
        const other = otherOf(language);
        const saved = (wanted: Language, count: number) => async () => {
          await expect(page.locator("html")).toHaveAttribute("lang", wanted);
          await expect.poll(() => sent(scene, "PATCH", me)).toBe(count);
          await expect(
            page.getByRole("img", { name: sign("waiting", wanted), exact: true }),
          ).toHaveCount(0);
        };
        return [
          { target: languageControl(page, other, language), check: saved(other, 1) },
          { target: languageControl(page, language, other), check: saved(language, 2) },
        ];
      },
    },
    {
      name: "another try to save the language (replaced answer)",
      async set(scene) {
        const { page, language } = scene;
        await failLanguage(scene, "explorer");
        const again = control(page, "tryAgain", language);
        await expect(again).toBeVisible();
        await page.unrouteAll({ behavior: "ignoreErrors" });
        const before = sent(scene, "PATCH", me);
        return one(again, async () => {
          await expect.poll(() => sent(scene, "PATCH", me)).toBe(before + 1);
          await expect(again).toHaveCount(0);
        });
      },
    },
  ],
  "show-code": [
    leads("back", "show-code", the("back"), "settings"),
    {
      name: "confirm",
      async set(scene) {
        await arrive(scene, "show-code");
        const before = sent(scene, "POST", newCode);
        return one(control(scene.page, "confirm", scene.language), async () => {
          await movedTo(scene, "code");
          expect(sent(scene, "POST", newCode) - before).toBe(1);
        });
      },
    },
  ],
  code: [leads("back", "code", the("back"), "settings")],
  deletion: [
    {
      name: "back",
      async set(scene) {
        await arrive(scene, "deletion");
        const before = sent(scene, "DELETE", me);
        return one(control(scene.page, "back", scene.language), async () => {
          await movedTo(scene, "settings");
          expect(sent(scene, "DELETE", me) - before).toBe(0);
        });
      },
    },
    {
      name: "confirm",
      async set(scene) {
        await arrive(scene, "deletion");
        const before = sent(scene, "DELETE", me);
        return one(control(scene.page, "confirm", scene.language), async () => {
          await movedTo(scene, "start");
          await expect(cards(scene.page)).toHaveCount(1);
          expect(sent(scene, "DELETE", me) - before).toBe(1);
        });
      },
    },
  ],
  "code-entry": [
    leads("back, opened from the start screen", "code-entry", the("back"), "start"),
    leads("back, opened from the settings", "code-entry", the("back"), "settings", { at: 1 }),
    leads("home, opened from the settings", "code-entry", the("home"), "start", { at: 1 }),
    {
      name: "each of the 32 keys and erase",
      async set(scene) {
        const { page, language } = scene;
        await arrive(scene, "code-entry");
        return codeKeys.flatMap(({ character, name }) => [
          {
            target: page.getByRole("button", { name, exact: true }),
            check: async () => {
              await expect.poll(() => placesHold(page, () => character)).toBe(true);
            },
          },
          {
            target: control(page, "erase", language),
            check: async () => {
              await expect.poll(() => placesHold(page, () => "")).toBe(true);
            },
          },
        ]);
      },
    },
    {
      name: "send",
      async set(scene) {
        const { page } = scene;
        const parts = await arrive(scene, "code-entry");
        await typeCode(page, (parts.made.at(-1) as MadeProfile).code);
        const before = sent(scene, "POST", recoverPath);
        return one(control(page, "send", scene.language), async () => {
          await movedTo(scene, "pathway");
          expect(sent(scene, "POST", recoverPath) - before).toBe(1);
        });
      },
    },
  ],
  "general-error": [leads("back", "general-error", the("back"), "start")],
};

const ways = [
  { way: "mouse", how: "one click" },
  { way: "touch", how: "one tap with touch" },
  { way: "keyboard", how: "Enter or Space after Tab" },
] as const;

type Way = (typeof ways)[number]["way"];

// By Tab or Shift+Tab, as many steps as there are controls from the focus to the control. Without
// a focused control they are counted from the frame, which is before the first one.
async function tabTo(page: Page, target: Locator): Promise<void> {
  await expect(target).toBeVisible();
  const steps = await target.evaluate((element) => {
    const buttons: Element[] = [...document.querySelectorAll("button")];
    const to = buttons.indexOf(element);
    const from = document.activeElement === null ? -1 : buttons.indexOf(document.activeElement);
    if (from < 0) {
      document.querySelector("main")?.focus({ preventScroll: true });
    }
    return to - from;
  });
  for (let taken = 0; taken < Math.abs(steps); taken += 1) {
    await page.keyboard.press(steps > 0 ? "Tab" : "Shift+Tab");
  }
  await expect(target, "Tab does not reach the control").toBeFocused();
}

async function tapBy(way: Way, page: Page, target: Locator, at: number): Promise<void> {
  if (way === "mouse") {
    await target.click();
  } else if (way === "touch") {
    await target.tap();
  } else {
    await tabTo(page, target);
    await page.keyboard.press(at % 2 === 0 ? "Enter" : "Space");
  }
}

// The levels of the actions on the map: one to solve, one open and one locked.
const actionPlan: TreePlan = {
  explorer: numberedLevels("explorer", 3),
  builder: numberedLevels("builder", 1),
};
// The screens whose actions need other levels than those of the server without a plan. The level
// screen needs "repeat" for some of them.
const actionPlans: Partial<Record<ScreenName, TreePlan>> = { map: actionPlan, level: levelPlan };

for (const { way, how } of ways) {
  test.describe(() => {
    test.use({ hasTouch: way === "touch" });

    for (const screen of screenNames) {
      test.describe(() => {
        test.use({ plan: actionPlans[screen] });

        test(`every screen: ${screen}: each of its actions works by ${how}`, async ({
          context,
          server,
          recorder,
        }) => {
          let taps = 0;
          for (const action of actions[screen]) {
            await onNewPage(context, recorder, async (page) => {
              try {
                for (const [at, tap] of (
                  await action.set({ page, server, recorder, language: "id" })
                ).entries()) {
                  await tapBy(way, page, tap.target, at + taps);
                  await tap.check();
                  taps += 1;
                }
              } catch (error) {
                (error as Error).message = `${action.name}: ${(error as Error).message}`;
                throw error;
              }
            });
          }
          test.info().annotations.push({
            type: "measured",
            description: `${actions[screen].length} actions, ${taps} taps`,
          });
        });
      });
    }
  });
}

interface Running {
  // The control that was tapped, and where its middle was.
  readonly target: Locator;
  readonly at: readonly [number, number];
  // Whether it stays while it runs. Then it rests with an hourglass.
  readonly stays: boolean;
  // What says that something runs.
  readonly sign: Locator;
  // How often the call has been sent by now.
  readonly count: () => Promise<number> | number;
  readonly sent: number;
  readonly release: () => Promise<void>;
  // What shows that the action has ended.
  readonly done: () => Promise<void>;
}

interface Wait {
  readonly name: string;
  // How many controls rest with an hourglass while it runs.
  readonly resting: number;
  // How many controls of the screen rest without one, because there is nothing to do with them.
  readonly off?: number;
  // Whether the control is tapped again at each size, where the hourglass is looked at.
  readonly isTappedAtEachSize?: true;
  // Brings the page to the control and holds what the action waits for. The tap that begins the
  // action is made.
  readonly begin: (scene: Scene) => Promise<Running>;
}

const waitingSign = (page: Page, language: Language) =>
  page.getByRole("img", { name: sign("waiting", language), exact: true });
const hourglassIn = (target: Locator) => target.locator("img[src*='/waiting-']");

// A call to the server whose answer is held back.
async function heldCall(
  scene: Scene,
  [method, path]: readonly [string, string],
  target: Locator,
  stays: boolean,
  done: () => Promise<void>,
): Promise<Running> {
  const { page, language } = scene;
  const held = await holdAnswers(page, path, method);
  const before = sent(scene, method, path);
  const at = await middleOf(target);
  await target.click();
  await expect.poll(() => held.count()).toBe(1);
  return {
    target,
    at,
    stays,
    sign: waitingSign(page, language),
    count: () => sent(scene, method, path) - before,
    sent: 1,
    release: () => held.release(),
    done,
  };
}

// A write or an adding that waits for a lock that another tab holds.
async function heldLock(
  scene: Scene,
  name: string,
  target: Locator,
  done: () => Promise<void>,
  stays = true,
): Promise<Running> {
  const { page, language } = scene;
  const release = await holdElsewhere(page, name);
  const at = await middleOf(target);
  await target.click();
  await expect.poll(async () => (await lockState(page, name)).pending).toBe(1);
  return {
    target,
    at,
    stays,
    sign: waitingSign(page, language),
    count: () => 0,
    sent: 0,
    release,
    done,
  };
}

// The call that a lock wait ends in, when there is one.
const creations = (scene: Scene) => sent(scene, "POST", players);
const recoveries = (scene: Scene) => sent(scene, "POST", recoverPath);

const waits: readonly Wait[] = [
  {
    name: "a creation by Play",
    resting: 1,
    async begin(scene) {
      await startWith(scene, 0);
      return heldCall(
        scene,
        ["POST", players],
        control(scene.page, "play", scene.language),
        true,
        () => movedTo(scene, "pathway"),
      );
    },
  },
  {
    name: "a creation by 'new player'",
    resting: 1,
    async begin(scene) {
      await startWith(scene, 2);
      return heldCall(
        scene,
        ["POST", players],
        control(scene.page, "newPlayer", scene.language),
        true,
        () => movedTo(scene, "pathway"),
      );
    },
  },
  ...[
    { from: "the start screen", at: 0 },
    { from: "the settings", at: 1 },
  ].map(
    ({ from, at }): Wait => ({
      name: `a recovery from ${from}`,
      resting: 1,
      async begin(scene) {
        const parts = await arrive(scene, "code-entry", { at });
        await typeCode(scene.page, (parts.made.at(-1) as MadeProfile).code);
        return heldCall(
          scene,
          ["POST", recoverPath],
          control(scene.page, "send", scene.language),
          true,
          () => movedTo(scene, "pathway"),
        );
      },
    }),
  ),
  ...(["explorer", "builder"] as const).flatMap((pathway): Wait[] => [
    {
      name: `a new recovery code, ${pathway}`,
      resting: 1,
      async begin(scene) {
        await arrive(scene, "show-code", { pathway });
        return heldCall(
          scene,
          ["POST", newCode],
          control(scene.page, "confirm", scene.language),
          true,
          () => movedTo(scene, "code", pathway),
        );
      },
    },
    {
      name: `a deletion, ${pathway}`,
      resting: 1,
      async begin(scene) {
        await arrive(scene, "deletion", { pathway });
        return heldCall(
          scene,
          ["DELETE", me],
          control(scene.page, "confirm", scene.language),
          true,
          () => movedTo(scene, "start"),
        );
      },
    },
  ]),
  {
    name: "a card that is read again after a failure (replaced answer)",
    resting: 0,
    async begin(scene) {
      const { page, server, language } = scene;
      const own = await made(server, language, 1);
      let failures = 0;
      await page.route(`**${me}`, async (route) => {
        failures += 1;
        await (failures === 1 ? route.fulfill({ status: 500 }) : route.fallback());
      });
      await openStored(page, language, listFor(own));
      await expect(card(page, 0)).toHaveAccessibleName(unreadCard("not-readable", 1, language));
      const running = await heldCall(scene, ["GET", me], card(page, 0), true, () =>
        movedTo(scene, "pathway"),
      );
      return { ...running, sign: hourglassIn(card(page, 0)) };
    },
  },
  {
    name: "the reading of the levels, on opening the map",
    resting: 0,
    async begin(scene) {
      await arrive(scene, "pathway");
      return heldCall(
        scene,
        ["GET", "/api/v1/pathways/explorer/levels"],
        choice(scene.page, scene.language),
        false,
        async () => {
          await expect(levels(scene.page)).toHaveCount(1);
        },
      );
    },
  },
  {
    name: "another reading of the levels, after one that failed (replaced answer)",
    resting: 0,
    async begin(scene) {
      const { page, language } = scene;
      let readings = 0;
      await arrive(scene, "map", {
        before: async () => {
          await page.route("**/api/v1/pathways/*/levels", async (route) => {
            readings += 1;
            await (readings === 1 ? route.fulfill({ status: 500 }) : route.fallback());
          });
        },
      });
      const again = control(page, "tryAgain", language);
      await expect(again).toBeVisible();
      return heldCall(
        scene,
        ["GET", "/api/v1/pathways/explorer/levels"],
        again,
        false,
        async () => {
          await expect(levels(page)).toHaveCount(1);
        },
      );
    },
  },
  {
    name: "the reading of the level, on opening it",
    resting: 0,
    async begin(scene) {
      const { page, language } = scene;
      await arrive(scene, "map");
      return heldCall(scene, ["GET", firstLevel], levels(page).first(), false, () =>
        expect(board(page, language)).toBeVisible(),
      );
    },
  },
  {
    name: "another reading of the level, after one that failed (replaced answer)",
    resting: 0,
    async begin(scene) {
      const { page, language } = scene;
      let readings = 0;
      await arrive(scene, "map", {
        before: async () => {
          await page.route(`**${anyLevel}`, async (route) => {
            readings += 1;
            await (readings === 1 ? route.fulfill({ status: 500 }) : route.fallback());
          });
        },
      });
      await levels(page).first().click();
      const again = control(page, "tryAgain", language);
      await expect(again).toBeVisible();
      return heldCall(scene, ["GET", firstLevel], again, false, () =>
        expect(board(page, language)).toBeVisible(),
      );
    },
  },
  {
    name: "another reading of the level, after a run of an older version (replaced answer)",
    resting: 0,
    async begin(scene) {
      const { page, language } = scene;
      await openFirstLevel(scene, "explorer");
      await answerRuns(page, 409, { error: { code: "level_version_outdated" } });
      await runControl(page, "run", language).click();
      const again = control(page, "tryAgain", language);
      await expect(again).toBeVisible();
      return heldCall(scene, ["GET", firstLevel], again, false, () =>
        expect(board(page, language)).toBeVisible(),
      );
    },
  },
  {
    name: "a creation that waits for the add lock",
    resting: 1,
    async begin(scene) {
      await startWith(scene, 0);
      const running = await heldLock(
        scene,
        addLockName,
        control(scene.page, "play", scene.language),
        () => movedTo(scene, "pathway"),
      );
      const before = creations(scene);
      return {
        ...running,
        count: () => creations(scene) - before,
        done: async () => {
          await movedTo(scene, "pathway");
          expect(creations(scene) - before).toBe(1);
        },
      };
    },
  },
  {
    name: "a recovery that waits for the add lock",
    resting: 1,
    async begin(scene) {
      const parts = await arrive(scene, "code-entry");
      await typeCode(scene.page, (parts.made.at(-1) as MadeProfile).code);
      const running = await heldLock(
        scene,
        addLockName,
        control(scene.page, "send", scene.language),
        async () => {},
      );
      const before = recoveries(scene);
      return {
        ...running,
        count: () => recoveries(scene) - before,
        done: async () => {
          await movedTo(scene, "pathway");
          expect(recoveries(scene) - before).toBe(1);
        },
      };
    },
  },
  {
    name: "the removal of a card, which waits for the write lock",
    resting: 1,
    async begin(scene) {
      await arrive(scene, "card-removal");
      return heldLock(
        scene,
        writeLockName,
        control(scene.page, "confirm", scene.language),
        async () => {
          await movedTo(scene, "start");
          await expect(cards(scene.page)).toHaveCount(1);
        },
      );
    },
  },
  {
    name: "going on with a newer list, which waits for the write lock",
    resting: 2,
    async begin(scene) {
      const { page, language } = scene;
      await arrive(scene, "newer-data");
      await page.evaluate(() => Reflect.set(window, "isSame", true));
      return heldLock(scene, writeLockName, control(page, "goOn", language), async () => {
        await movedTo(scene, "start");
        expect(await page.evaluate(() => Reflect.get(window, "isSame"))).toBe(true);
      });
    },
  },
  {
    name: "another try to save, which waits for the write lock",
    resting: 1,
    async begin(scene) {
      const { page, language } = scene;
      await arrive(scene, "not-saved");
      await refuseLists(page, false);
      return heldLock(scene, writeLockName, control(page, "tryAgain", language), () =>
        movedTo(scene, "pathway"),
      );
    },
  },
];

// Another try beside a card. The card itself and its other try rest, and no sign stands in the frame.
const besideCard: Wait = {
  name: "another try to take a card away, which waits for the write lock",
  resting: 2,
  async begin(scene) {
    const { page, language } = scene;
    await arrive(scene, "card-removal");
    await failRemoval(page, language);
    const again = againControl(page, language);
    const running = await heldLock(scene, writeLockName, again, async () => {
      await expect(cards(page)).toHaveCount(1);
    });
    return { ...running, sign: hourglassIn(again) };
  },
};

// The control of a player that is not saved rests while a creation runs.
const beforeSaving: Wait = {
  name: "a creation while a player is not saved",
  resting: 2,
  async begin(scene) {
    const { page, language } = scene;
    await arrive(scene, "not-saved");
    await control(page, "back", language).click();
    await refuseLists(page, false);
    return heldCall(scene, ["POST", players], control(page, "newPlayer", language), true, () =>
      movedTo(scene, "pathway"),
    );
  },
};

// The control waits for the limit of the server. Nothing runs, and the hourglass is on it.
const limitWait: Wait = {
  name: "a creation that waits for the limit (replaced answer)",
  resting: 1,
  async begin(scene) {
    const { page, language } = scene;
    await openStored(page, language);
    await page.route(`**${players}`, (route) =>
      route.fulfill({
        status: 429,
        headers: { "Retry-After": "600" },
        json: { error: { code: "rate_limited", limit: "profile_create_ip" } },
      }),
    );
    const target = control(page, "play", language);
    const at = await middleOf(target);
    await target.click();
    return {
      target,
      at,
      stays: true,
      sign: hourglassIn(target),
      count: () => 0,
      sent: 0,
      release: async () => {},
      done: async () => {},
    };
  },
};

// Run waits for the limit of runs, for which the page has a time of its own. The three other controls
// of a run and the two that move the place in an empty program rest without an hourglass.
const runLimitWait: Wait = {
  name: "Run after the limit of runs (replaced answer)",
  resting: 1,
  off: 5,
  isTappedAtEachSize: true,
  async begin(scene) {
    const { page, language } = scene;
    await page.clock.install();
    await openFirstLevel(scene, "explorer");
    await answerRuns(
      page,
      429,
      { error: { code: "rate_limited", limit: "run_player" } },
      { "Retry-After": "600" },
    );
    const target = runControl(page, "run", language);
    const at = await middleOf(target);
    const before = sent(scene, "POST", anyRun);
    const count = () => sent(scene, "POST", anyRun) - before;
    await target.click();
    await expect(hourglassIn(target)).toHaveCount(1);
    return {
      target,
      at,
      stays: true,
      sign: hourglassIn(target),
      count,
      sent: 1,
      release: () => page.clock.fastForward(601_000),
      done: async () => {
        await expect(target).toHaveAttribute("aria-disabled", "false");
        await expect(hourglassIn(target)).toHaveCount(0);
        expect(count()).toBe(1);
      },
    };
  },
};

// Where on the page the control is, to tap there again after it has gone.
async function middleOf(target: Locator): Promise<readonly [number, number]> {
  const box = await target.boundingBox();
  if (box === null) {
    throw new Error("It is not on the page.");
  }
  return [box.x + box.width / 2, box.y + box.height / 2];
}

// The controls that lie, in part or whole, where a box was.
const controlsOn = (page: Page, box: { x: number; y: number; width: number; height: number }) =>
  page.evaluate(
    ({ x, y, width, height }) =>
      [...document.querySelectorAll("button")]
        .filter((one) => {
          const { left, right, top, bottom } = one.getBoundingClientRect();
          return left < x + width && right > x && top < y + height && bottom > y;
        })
        .map((one) => one.getAttribute("aria-label")),
    box,
  );

// The name of the control that a tap at a point reaches, or null.
const controlAt = (page: Page, point: readonly [number, number]) =>
  page.evaluate(
    ([x, y]) =>
      document.elementFromPoint(x, y)?.closest("button")?.getAttribute("aria-label") ?? null,
    point,
  );

// More taps of every kind, while the action runs.
async function tapAgain(page: Page, running: Running) {
  if (running.stays) {
    // Playwright itself would wait until the control rests no more.
    for (let taps = 0; taps < 3; taps += 1) {
      await running.target.click({ force: true });
      await running.target.tap({ force: true });
    }
    await running.target.focus();
    await page.keyboard.press("Enter");
    await page.keyboard.press("Space");
    return;
  }
  // The control is gone. Its place reaches no other one.
  expect(await controlAt(page, running.at)).toBeNull();
  for (let taps = 0; taps < 3; taps += 1) {
    await page.mouse.click(...running.at);
    await page.touchscreen.tap(...running.at);
  }
}

test.describe(() => {
  test.use({ hasTouch: true });

  for (const wait of [...waits, besideCard, beforeSaving, runLimitWait]) {
    test(`every screen: waiting, ${wait.name}: a sign shows that it runs, more taps send nothing more, and the sign goes afterwards`, async ({
      context,
      server,
      recorder,
    }) => {
      await onNewPage(context, recorder, async (page) => {
        await page.setViewportSize(laptop);
        const running = await wait.begin({ page, server, recorder, language: "id" });
        await expect(running.sign.first()).toBeVisible();
        const dashed = wait.resting + (wait.off ?? 0);
        await expect(page.locator("button[aria-disabled='true']")).toHaveCount(dashed);
        if (running.stays && wait.resting > 0) {
          await expect(running.target).toHaveAttribute("aria-disabled", "true");
          await expect(hourglassIn(running.target)).toHaveCount(1);
        }
        expect(await running.count()).toBe(running.sent);
        await tapAgain(page, running);
        await recorder.findings();
        expect(await running.count()).toBe(running.sent);
        await running.release();
        await running.done();
        await expect(waitingSign(page, "id")).toHaveCount(0);
      });
    });
  }
});

// The language switch does not rest (WR-L6): a tap during a save changes the language at once,
// and the last choice is sent when the save has ended.
test("every screen: waiting, a language save: a sign shows that it runs, further taps on the switch send nothing, the last choice alone is sent afterwards, and the sign goes", async ({
  context,
  server,
  recorder,
}) => {
  await onNewPage(context, recorder, async (page) => {
    const scene = { page, server, recorder, language: "id" as const };
    await arrive(scene, "settings");
    const held = await holdAnswers(page, me, "PATCH");
    const before = sent(scene, "PATCH", me);
    const sentLanguages = () => recorder.sent("PATCH", me).slice(before);
    await languageControl(page, "en", "id").click();
    await expect.poll(() => held.count()).toBe(1);
    await expect(waitingSign(page, "en")).toBeVisible();
    await languageControl(page, "id", "en").click();
    await languageControl(page, "en", "id").click();
    await languageControl(page, "id", "en").click();
    await expect(page.locator("html")).toHaveAttribute("lang", "id");
    await expect(waitingSign(page, "id")).toBeVisible();
    await recorder.findings();
    expect(sentLanguages()).toEqual(['{"language":"en"}']);
    await held.release();
    await expect.poll(() => held.count()).toBe(1);
    await expect(waitingSign(page, "id")).toBeVisible();
    await held.release();
    await expect(waitingSign(page, "id")).toHaveCount(0);
    await recorder.findings();
    expect(sentLanguages()).toEqual(['{"language":"en"}', '{"language":"id"}']);
  });
});

test("every screen: waiting, another try to save the language (replaced failure): a sign shows that it runs, taps where the control was send nothing, and the sign goes", async ({
  context,
  server,
  recorder,
}) => {
  await onNewPage(context, recorder, async (page) => {
    const scene = { page, server, recorder, language: "id" as const };
    await page.setViewportSize(laptop);
    await failLanguage(scene, "explorer");
    const again = control(page, "tryAgain", "id");
    await expect(again).toBeVisible();
    await page.unrouteAll({ behavior: "ignoreErrors" });
    const held = await holdAnswers(page, me, "PATCH");
    const before = sent(scene, "PATCH", me);
    const at = await middleOf(again);
    await again.click();
    await expect.poll(() => held.count()).toBe(1);
    await expect(waitingSign(page, "id")).toBeVisible();
    await expect(again).toHaveCount(0);
    expect(await controlAt(page, at)).toBeNull();
    for (let taps = 0; taps < 3; taps += 1) {
      await page.mouse.click(...at);
    }
    await recorder.findings();
    expect(sent(scene, "PATCH", me) - before).toBe(1);
    await held.release();
    await expect(waitingSign(page, "id")).toHaveCount(0);
    await expect(again).toHaveCount(0);
  });
});

// What the hourglass of a resting control lies on: a word or a picture of that control.
const underHourglass = (page: Page) =>
  page.evaluate(() => {
    const faults: string[] = [];
    let resting = 0;
    for (const button of document.querySelectorAll("button[aria-disabled='true']")) {
      const sign = button.querySelector(":scope > span > img[src*='/waiting-']");
      if (sign === null) {
        continue;
      }
      resting += 1;
      const badge = (sign.parentElement as Element).getBoundingClientRect();
      const lies = ({ left, right, top, bottom, width }: DOMRect) =>
        width > 0 &&
        left < badge.right &&
        right > badge.left &&
        top < badge.bottom &&
        bottom > badge.top;
      const name = button.getAttribute("aria-label");
      const words = document.createRange();
      const walker = document.createTreeWalker(button, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
        words.selectNodeContents(node);
        if ([...words.getClientRects()].some(lies)) {
          faults.push(`${name}: on the word ${node.textContent}`);
        }
      }
      for (const one of button.querySelectorAll("img")) {
        if (one !== sign && lies(one.getBoundingClientRect())) {
          faults.push(`${name}: on a picture`);
        }
      }
    }
    return { resting, faults };
  });

for (const language of languages) {
  test(`every screen: the hourglass of a resting control covers no word and no picture of it, at three sizes, in ${language}`, async ({
    context,
    server,
    recorder,
  }) => {
    test.slow();
    const faults: string[] = [];
    // The last one gives the pages of this test a clock, which the others do not have.
    for (const wait of [...waits, besideCard, beforeSaving, limitWait, runLimitWait]) {
      if (wait.resting === 0) {
        continue;
      }
      await onNewPage(context, recorder, async (page) => {
        await page.setViewportSize(laptop);
        const running = await wait.begin({ page, server, recorder, language });
        const dashed = wait.resting + (wait.off ?? 0);
        await expect(page.locator("button[aria-disabled='true']")).toHaveCount(dashed);
        for (const { size, width, height } of sizes) {
          await page.setViewportSize({ width, height });
          const found = await underHourglass(page);
          expect(found.resting, `${wait.name}, ${size}`).toBe(wait.resting);
          faults.push(...found.faults.map((fault) => `${wait.name}, ${size}, ${fault}`));
          if (wait.isTappedAtEachSize) {
            await running.target.click({ force: true });
            await running.target.press("Enter");
            await recorder.findings();
            expect(await running.count(), `${wait.name}, ${size}`).toBe(running.sent);
          }
        }
        await running.release();
      });
    }
    expect(faults).toEqual([]);
  });
}

for (const language of languages) {
  test(`every screen: after the question about a card that the server does not know, a second quick tap where it was confirmed reaches no control, at three sizes and with one to four cards, in ${language}`, async ({
    context,
    server,
    recorder,
  }) => {
    for (const count of [1, 2, 3, 4]) {
      const own = await made(server, language, count);
      for (const profile of own) {
        await deleteOnServer(server, profile);
      }
      for (const { size, width, height } of sizes) {
        await onNewPage(context, recorder, async (page) => {
          await page.setViewportSize({ width, height });
          await openStored(page, language, listFor(own));
          // Every card is marked before one is tapped, so that the start screen stays as it is.
          for (let at = 0; at < count; at += 1) {
            await expect(card(page, at)).toHaveAccessibleName(
              unreadCard("unknown", at + 1, language),
            );
          }
          await card(page, 0).click();
          const confirm = control(page, "confirm", language);
          const box = (await confirm.boundingBox()) as NonNullable<
            Awaited<ReturnType<Locator["boundingBox"]>>
          >;
          await confirm.click();
          const creation = control(page, count === 1 ? "play" : "newPlayer", language);
          await expect(creation).toBeVisible();
          await expect(cards(page)).toHaveCount(count - 1);
          expect(await controlsOn(page, box), `${size}, ${count} cards`).toEqual([]);
          // A second tap where the word was, and one at the middle.
          await page.mouse.click(box.x + box.width / 2, box.y + 8);
          await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
          await expect(page.locator("html")).toHaveAttribute("lang", language);
          await expect(creation).toBeVisible();
          await expect(cards(page)).toHaveCount(count - 1);
          expect(await storedCount(page)).toBe(count - 1);
        });
      }
    }
  });
}

// What a part of the page draws, without its words and without any colour: the elements, their
// lines, their shadows and pale parts, and the drawings of its pictures. Two states with the
// same drawing differ only by colour, or only by words.
const drawingOf = (target: Locator, { words = false } = {}) =>
  target.evaluate(async (element, withWords) => {
    const parts: string[] = [];
    for (const one of [element, ...element.querySelectorAll("*")]) {
      const style = getComputedStyle(one);
      const lines = (["Top", "Right", "Bottom", "Left"] as const).map((side) =>
        style[`border${side}Style`] === "none"
          ? "none"
          : `${style[`border${side}Style`]} ${style[`border${side}Width`]}`,
      );
      let drawing = "";
      if (one instanceof HTMLImageElement) {
        const answer = await fetch(one.src);
        drawing = (await answer.text()).replace(/#[0-9a-fA-F]{3,8}\b/g, "#");
      }
      const own = withWords && one.childElementCount === 0 ? (one.textContent ?? "") : "";
      parts.push(
        [one.tagName, ...lines, style.boxShadow !== "none", style.opacity, drawing, own].join("|"),
      );
    }
    return parts.join("\n");
  }, words);

// Each of them differs from every other one, in what it draws and in a picture of it without
// colour.
async function differ(
  what: string,
  parts: readonly { readonly name: string; readonly drawing: string; readonly grey: Buffer }[],
): Promise<void> {
  const same: string[] = [];
  for (const [at, one] of parts.entries()) {
    for (const other of parts.slice(at + 1)) {
      if (one.drawing === other.drawing) {
        same.push(`${what}: ${one.name} and ${other.name} draw the same`);
      }
      if (one.grey.equals(other.grey)) {
        same.push(`${what}: ${one.name} and ${other.name} look the same without colour`);
      }
    }
  }
  expect(same).toEqual([]);
}

async function seen(name: string, target: Locator, options?: { words: boolean }) {
  await expect(target).toBeVisible();
  return { name, drawing: await drawingOf(target, options), grey: await target.screenshot() };
}

async function withoutColour(page: Page): Promise<void> {
  const session = await page.context().newCDPSession(page);
  await session.send("Emulation.setEmulatedVisionDeficiency", { type: "achromatopsia" });
}

test.describe(() => {
  test.use({ plan: levelPlan });

  test("every screen: the chosen block of a program and a control of the editor that rests differ from the others in what they draw and in pictures without colour", async ({
    context,
    server,
    recorder,
  }) => {
    const language = "id";
    await onNewPage(context, recorder, async (page) => {
      await page.setViewportSize(laptop);
      await withoutColour(page);
      const scene: Scene = { page, server, recorder, language };
      await openLevelAt(scene, "explorer", 9);
      await addBlocks(scene, "move", "move");
      const controlOf = (name: "moveEarlier" | "moveLater" | "fewer" | "more") =>
        page.getByRole("button", {
          name: translations.editorPictures[name][language],
          exact: true,
        });
      // Without the line of the keyboard and away from the pointer.
      const still = async (part: Locator, name: string) => {
        await part.blur();
        await page.mouse.move(0, 0);
        return seen(name, part);
      };

      const [first, second] = [programBlocks(page).first(), programBlocks(page).nth(1)];
      const before = await still(first, "not chosen");
      await first.click();
      await expect(first).toHaveAttribute("aria-pressed", "true");
      await differ("blocks", [before, await still(first, "chosen")]);

      // At the first place "earlier" rests, and behind it no longer.
      const resting = await still(controlOf("moveEarlier"), "resting");
      await second.click();
      await differ("earlier", [resting, await still(controlOf("moveEarlier"), "not resting")]);

      // At a count of 2 "fewer" rests, and at 3 no longer.
      await addBlocks(scene, "repeat");
      await programBlocks(page).nth(2).click();
      const atTwo = await still(controlOf("fewer"), "resting");
      await controlOf("more").click();
      await differ("fewer", [atTwo, await still(controlOf("fewer"), "not resting")]);
    });
  });

  test("every screen: the running block of a program differs from the chosen one and from the others, and a control of a run that rests from a ready one, in pictures without colour (replaced answer)", async ({
    context,
    server,
    recorder,
  }) => {
    const language = "id";
    await onNewPage(context, recorder, async (page) => {
      await page.setViewportSize(laptop);
      await withoutColour(page);
      const scene: Scene = { page, server, recorder, language };
      await openLevelAt(scene, "explorer", 1);
      await addBlocks(scene, "move", "move", "move");
      // The blocks and what stands around them, which the pointer of the running one does.
      const around = async (at: number) => {
        const part = programBlocks(page).nth(at);
        await part.blur();
        await page.mouse.move(0, 0);
        const box = await part.boundingBox();
        expect(box).not.toBeNull();
        const { x, y, width, height } = box as NonNullable<typeof box>;
        const clip = { x: x - 20, y: y - 8, width: width + 28, height: height + 16 };
        const pointer = await part.evaluate(
          (element) => getComputedStyle(element, "::before").content !== "none",
        );
        return { pointer, grey: await page.screenshot({ clip }) };
      };
      const plain = await around(1);
      await programBlocks(page).nth(1).click();
      const chosen = await around(1);
      // Another block is chosen, so the second one is plain again.
      await programBlocks(page).nth(2).click();
      await expect(programBlocks(page).nth(1)).toHaveAttribute("aria-pressed", "false");

      const ready = await seen("ready", runControl(page, "run", language));
      const rests = await seen("resting", runControl(page, "pause", language));
      // The trace names the second block, and the playback is held on its first step.
      const { x, y, direction } = testLevels.wallsAndTurns.contents[0].start;
      await answerRuns(page, 200, {
        outcome: "step_limit",
        star: false,
        block_count: 3,
        steps: Array.from({ length: 200 }, (_, at) => ({
          ...{ step: at + 1, block: [1], event: "turned_left" },
          ...{ position: { x, y }, direction },
        })),
      });
      await runControl(page, "run", language).click();
      await expect(page.locator("li[aria-current='step']")).toHaveCount(1);
      await runControl(page, "pause", language).click();
      const running = await around(1);
      const other = await around(0);
      expect([plain.pointer, chosen.pointer, running.pointer, other.pointer]).toEqual([
        false,
        false,
        true,
        false,
      ]);
      expect(running.grey.equals(plain.grey)).toBe(false);
      expect(running.grey.equals(chosen.grey)).toBe(false);
      expect(chosen.grey.equals(plain.grey)).toBe(false);
      const resting = await seen("resting", runControl(page, "run", language));
      await runControl(page, "goOn", language).blur();
      await differ("run", [ready, resting]);
      await differ("pause", [rests, await seen("ready", runControl(page, "goOn", language))]);
    });
  });
});

test.describe(() => {
  test.use({ plan: mapPlan });

  test("every screen: the states of the levels, the cards, the send control, the choices, the cues of seven players and two players of the same looks differ from each other in what they draw and in pictures without colour, with some answers replaced", async ({
    context,
    server,
    recorder,
  }) => {
    const language = "id";
    const on = (work: (scene: Scene) => Promise<void>) =>
      onNewPage(context, recorder, async (page) => {
        await page.setViewportSize(laptop);
        await withoutColour(page);
        await work({ page, server, recorder, language });
      });

    // The emulation takes the colour away: the same picture differs with and without it.
    await onNewPage(context, recorder, async (page) => {
      await page.setViewportSize(laptop);
      await openStored(page, language);
      const play = control(page, "play", language);
      const colour = await play.screenshot();
      await withoutColour(page);
      expect((await play.screenshot()).equals(colour)).toBe(false);
    });

    await on(async (scene) => {
      await arrive(scene, "map", {
        before: ({ made: own }) => fillMap(scene, own[0] as MadeProfile),
      });
      const parts = [];
      for (const [at, name] of ["solved with a star", "solved", "open", "locked"].entries()) {
        parts.push(await seen(name, levels(scene.page).nth(at)));
      }
      await differ("levels", parts);
    });

    await on(async (scene) => {
      const { page } = scene;
      await arrive(scene, "pathway");
      const unmarked = [
        await seen("explorer", choice(page, language, "explorer")),
        await seen("builder", choice(page, language, "builder")),
      ];
      await choice(page, language, "builder").click();
      await control(page, "back", language).click();
      await differ("pathways", [
        ...unmarked,
        await seen("builder, marked", choice(page, language, "builder")),
      ]);
    });

    await on(async (scene) => {
      const { page } = scene;
      await openStored(page, language);
      await differ("languages", [
        await seen("the current one", languageControl(page, "id", language)),
        await seen("the other one", languageControl(page, "en", language)),
      ]);
    });

    await on(async (scene) => {
      const { page } = scene;
      const own = await made(server, language, 3);
      await deleteOnServer(server, own[1] as MadeProfile);
      await page.route(`**${me}`, async (route) => {
        const authorization = await route.request().headerValue("authorization");
        const isThird = authorization === `Bearer ${(own[2] as MadeProfile).id()}`;
        await (isThird ? route.fulfill({ status: 500 }) : route.fallback());
      });
      await openStored(page, language, listFor(own));
      await expect(card(page, 1)).toHaveAccessibleName(unreadCard("unknown", 2, language));
      await expect(card(page, 2)).toHaveAccessibleName(unreadCard("not-readable", 3, language));
      const parts = [
        await seen("a player", card(page, 0)),
        await seen("not known to the server", card(page, 1)),
        await seen("not readable", card(page, 2)),
      ];
      await card(page, 1).click();
      await failRemoval(page, language);
      await differ("cards", [...parts, await seen("not taken away", card(page, 1))]);
    });

    await on(async (scene) => {
      const { page } = scene;
      const parts = await arrive(scene, "code-entry");
      const send = control(page, "send", language);
      const off = await seen("nothing to send", send);
      await typeCode(page, (parts.made.at(-1) as MadeProfile).code);
      // Six entered: the control can send. No picture of the characters is taken.
      const ready = await seen("ready", send);
      const held = await holdAnswers(page, recoverPath, "POST");
      await send.click();
      await expect.poll(() => held.count()).toBe(1);
      await differ("send", [off, ready, await seen("sending", send)]);
      await held.release();
      await movedTo(scene, "pathway");
    });

    await on(async (scene) => {
      const { page } = scene;
      const marks = [1, 2, 3, 4, 5, 6, 12];
      const own = await made(server, language, marks.length);
      await openStored(
        page,
        language,
        listOf(own.map((profile, at) => ({ profile, mark: marks[at] as number }))),
      );
      const parts = [];
      for (const [at, mark] of marks.entries()) {
        const cue = cards(page)
          .nth(at)
          .getByRole("img", {
            name: cueSign(mark).name[language],
            exact: true,
            includeHidden: true,
          });
        parts.push(await seen(`${mark}`, cue.locator("xpath=.."), { words: true }));
      }
      await differ("cues", parts);
    });

    // The same avatar and nickname: the cue alone tells the two apart (WR-P2).
    await on(async (scene) => {
      const { page } = scene;
      const own = await made(server, language, 2);
      await page.route(`**${me}`, (route) =>
        route.fulfill({ status: 200, json: { nickname: "curious", avatar: "dolphin", language } }),
      );
      await openStored(page, language, listFor(own));
      const looks = { nickname: "curious", avatar: "dolphin" };
      const parts = [];
      for (const at of [0, 1]) {
        await expect(card(page, at)).toHaveAccessibleName(
          cardName(looksFace(looks), at + 1, language),
        );
        parts.push(await seen(`player ${at + 1}`, card(page, at), { words: true }));
      }
      await differ("the same looks", parts);
    });
  });
});
