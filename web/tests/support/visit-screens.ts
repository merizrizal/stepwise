// The one way to each screen of the app, on the build in Chrome with a real Stepwise server, in
// either language. The list of the screens is that of navigation.ts: a screen without a recipe here
// is a type error, and a test that goes through the list fails for it.
//
// The IDs and codes here are real ones of temporary databases. Nothing here prints one.

import type { Locator, Page } from "@playwright/test";
import type { ScreenName } from "../../src/app/navigation.ts";
import type { Language, Pathway } from "../../src/keys.ts";
import type { BlockType } from "../../src/play/program.ts";
import { languageKey } from "../../src/storage/language.ts";
import { writeLockName } from "../../src/storage/locks.ts";
import { type PictureName, translations } from "../../src/translations.ts";
import { recoverPath, typeCode } from "./codes.ts";
import { holdAnswers, holdElsewhere } from "./held.ts";
import { listOf, type MadeProfile, makeProfiles } from "./profiles.ts";
import { expect, type StepwiseServer } from "./server.ts";
import { refuseLists, refuseWrites } from "./storage.ts";
import type { Recorder } from "./test.ts";
import { lockState } from "./two-pages.ts";

export const me = "/api/v1/players/me";
export const newCode = `${me}/recovery-code`;
export const levelList = "/api/v1/pathways/explorer/levels";
// The reading of one level, whatever its ID.
export const anyLevel = "/api/v1/levels/*";
export const ages = { explorer: "6–9", builder: "9–12" } as const;

const {
  pictures: names,
  pathways: words,
  languages: ownNames,
  explanations,
  cards: cardWords,
  codes: codeWords,
  deletion: deletionWords,
} = translations;

export interface Visitor {
  readonly page: Page;
  readonly recorder: Recorder;
}

export const control = (page: Page, name: PictureName, language: Language = "id") =>
  page.getByRole("button", { name: names[name][language], exact: true });
export const choice = (page: Page, language: Language = "id", pathway: Pathway = "explorer") =>
  page.getByRole("button", { name: `${words[pathway][language]}, ${ages[pathway]}`, exact: true });
// Only for the start screen: the places of code entry are list items too.
export const cards = (page: Page) => page.getByRole("listitem");
export const card = (page: Page, at: number) => cards(page).nth(at).getByRole("button").first();
export const text = (page: Page, words: string) => page.getByText(words, { exact: true });
// The youngest pathway, which the recipes take, has pictures with names where others have words.
export const picture = (page: Page, name: PictureName, language: Language = "id") =>
  page.getByRole("img", { name: names[name][language], exact: true });
// The board of the play screen, which is one picture with one name.
export const board = (page: Page, language: Language = "id") =>
  page.getByRole("img", { name: translations.board.name[language], exact: true });

// The controls of a screen as a screen reader names them, in the order in which they stand.
export const buttonNames = (page: Page) =>
  page.getByRole("button").evaluateAll((all) => all.map((one) => one.getAttribute("aria-label")));
// A block of the palette of the play screen, which stands in no list, unlike one of the program.
export const paletteBlock = (page: Page, block: BlockType, language: Language = "id") =>
  page
    .getByRole("button", { name: translations.blockNames[block][language], exact: true })
    .and(page.locator(":not(ol button)"));
// The list of the program. The list of a recovery code is marked as not to be translated.
export const program = (page: Page) => page.locator("main ol:not([translate])").first();
export const programBlocks = (page: Page) => program(page).getByRole("button");
// The one place where the next block goes.
export const placeMark = (page: Page, language: Language = "id") =>
  page.getByRole("img", { name: translations.editorPictures.place[language], exact: true });
const { playbackPictures } = translations;

export type RunControlName = keyof typeof playbackPictures | "goOn";

// The name of one of the controls of a run. To go on has a name of the frame.
export const runName = (name: RunControlName, language: Language = "id") =>
  name === "goOn" ? names.goOn[language] : playbackPictures[name][language];
export const runControl = (page: Page, name: RunControlName, language: Language = "id") =>
  page.getByRole("button", { name: runName(name, language), exact: true });
// The four of them before any run, in the order in which they stand.
export const runNames = (language: Language = "id") =>
  (["run", "pause", "backToStart", "skip"] as const).map((name) => runName(name, language));
// The place of the result of a run. It is the one part of a screen beside its frame that the app
// gives the focus to and that Tab does not stop at.
export const resultArea = (page: Page) => page.locator("main div[tabindex='-1']");

const { hintPictures, hintTexts, resultPictures, successTexts } = translations;

// The star beside a success: the drawing and the name of the earned one and of the empty one.
export type ShownStar = "earned" | "empty" | "none";
const starDrawings = {
  earned: ["star", names.star],
  empty: ["empty-star", resultPictures.emptyStar],
} as const;

// The result of a run is on the page, as its pathway shows it. For a success the star is demanded
// by name, also "none"; a failure has none.
export async function expectResult(
  page: Page,
  pathway: Pathway,
  outcome: keyof typeof hintTexts | "reached_goal",
  language: Language = "id",
  star?: ShownStar,
): Promise<void> {
  if ((outcome === "reached_goal") !== (star !== undefined)) {
    throw new Error(`The star of ${outcome} is ${star}: name it for a success, and only there.`);
  }
  const drawn = star === undefined || star === "none" ? undefined : starDrawings[star];
  const area = resultArea(page);
  const pictures = area.locator("img");
  await expect(pictures).toHaveCount(drawn === undefined ? 1 : 2);
  const picture = pictures.first();
  if (drawn !== undefined) {
    await expect(pictures.last()).toHaveAttribute("src", new RegExp(`/${drawn[0]}-`));
    await expect(pictures.last()).toHaveAttribute("alt", drawn[1][language]);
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

// The names and the words of every success and hint in both languages, of the stars and of the ways
// on, and their drawings, none of which may be in the document while no result is shown, also not
// where nothing is seen (GR-R3). The name of the earned star is a part of other words, so it is
// looked for as a whole name.
const resultWords = [
  ...Object.values(hintPictures),
  ...Object.values(hintTexts),
  ...Object.values(resultPictures),
  successTexts.reachedGoal,
  { id: `alt="${names.star.id}"`, en: `alt="${names.star.en}"` },
].flatMap(({ id, en }) => [id, en]);
const resultDrawings =
  /\/(success|star|empty-star|next-level|play-again|(explorer|builder)-(hit-wall|left-grid|ended-short|step-limit))-[^"]*\.svg/;

export async function expectNoResult(page: Page): Promise<void> {
  await expect(resultArea(page)).toBeEmpty();
  const all = await page.evaluate(() => document.documentElement.outerHTML);
  expect(resultWords.filter((words) => all.includes(words))).toEqual([]);
  expect(all).not.toMatch(resultDrawings);
}

// Where the character is drawn: the column and the row of the cell that its drawing covers, and the
// way it looks. While it is on its way from one cell to the next, it says so instead.
export const characterAt = (page: Page, language: Language = "id"): Promise<string> =>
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

// The number of blocks and the longest program, as numerals.
export const counter = (page: Page) => page.locator("main span[translate='no']", { hasText: "/" });

// The program as it stands on the page, from top to bottom: the name of each block with "*"
// for the chosen one, "|" for the place, and what a repeat holds in brackets.
export const programOnPage = (page: Page): Promise<string> =>
  program(page).evaluate((top) => {
    const read = (list: Element): string =>
      [...list.children]
        .map((entry) => {
          const block = entry.querySelector(":scope > button");
          if (block === null) {
            return "|";
          }
          const mark = block.getAttribute("aria-pressed") === "true" ? "*" : "";
          const inside = entry.querySelector(":scope > ol");
          const held = inside === null ? "" : `[${read(inside)}]`;
          return `${block.getAttribute("aria-label")}${mark}${held}`;
        })
        .join(" ");
    return read(top);
  });

// Where the older pathway has words, and the youngest one pictures with names.
const shown = (
  pathway: Pathway,
  name: PictureName,
  words: string,
): ((page: Page, language: Language) => Locator) =>
  pathway === "builder"
    ? (page) => text(page, words)
    : (page, language) => picture(page, name, language);

// What each screen shows and no other one does.
export const marksIn = (
  language: Language,
  pathway: Pathway = "explorer",
): Readonly<Record<ScreenName, (page: Page) => Locator>> => ({
  start: (page) => control(page, "newPlayer", language),
  "card-removal": (page) => text(page, cardWords.removeUnknown[language]),
  "full-browser": (page) => text(page, explanations.full[language]),
  "no-storage": (page) => text(page, explanations.noStorage[language]),
  "newer-data": (page) => text(page, explanations.newer[language]),
  "damaged-data": (page) => text(page, explanations.damaged[language]),
  "not-saved": (page) => text(page, explanations.notSaved[language]),
  pathway: (page) => choice(page, language),
  map: (page) => control(page, "settings", language),
  level: (page) => page.locator("main p", { hasText: /^1$/ }),
  settings: (page) => control(page, "showCode", language),
  "show-code": (page) => shown(pathway, "oldCodeEnds", codeWords.warning[language])(page, language),
  code: (page) => shown(pathway, "writeDown", names.writeDown[language])(page, language),
  deletion: (page) =>
    shown(pathway, "progressLost", deletionWords.question[language])(page, language),
  "code-entry": (page) => control(page, "send", language),
  "general-error": (page) => page.locator("main img[src*='/general-error-']"),
});

export async function deleteOnServer(
  { origin }: Pick<StepwiseServer, "origin">,
  profile: MadeProfile,
): Promise<void> {
  const { status } = await fetch(`${origin}${me}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${profile.id()}` },
  });
  expect(status).toBe(204);
}

// Draws of the screen where a player picks a pathway fail until the result is called, as a fault of
// this app would make them.
export async function breakPathwayChoice(page: Page): Promise<() => Promise<void>> {
  await page.evaluate(() => {
    const map = Array.prototype.map;
    Reflect.set(window, "keptMap", map);
    Array.prototype.map = function (this: unknown[], ...given) {
      if (this.length === 2 && this[0] === "explorer" && this[1] === "builder") {
        throw new Error("A fault made by the test.");
      }
      return Reflect.apply(map, this, given);
    };
  });
  return () =>
    page.evaluate(() => {
      Array.prototype.map = Reflect.get(window, "keptMap");
    });
}

export interface Parts extends Visitor {
  readonly server: StepwiseServer;
  // The stored players come first. One more is known to the server only.
  readonly made: readonly MadeProfile[];
  // The language of the players and of the device.
  readonly language: Language;
  // The pathway that a recipe takes. Without one it is the youngest.
  readonly pathway?: Pathway | undefined;
}

export interface Recipe {
  // How the screen was opened, where there are two ways to it.
  readonly from?: string;
  // Whether a player is open on it.
  readonly hasPlayer: boolean;
  // How many players the browser has stored.
  readonly stored: number;
  // The stored text, where it is not the plain list of them.
  readonly list?: (plain: string) => string;
  // Before the page is opened.
  readonly before?: (parts: Parts) => Promise<void>;
  // From the start screen to the screen.
  readonly reach: (parts: Parts) => Promise<void>;
  // A call of the screen itself, which then runs until the test ends.
  readonly call?: { readonly what: string; start(parts: Parts): Promise<void> };
}

export const toPathway = async ({ page }: Pick<Parts, "page">) => {
  await card(page, 0).click();
};
type Way = Pick<Parts, "page" | "language" | "pathway">;
export const toMap = async (parts: Way) => {
  await toPathway(parts);
  await choice(parts.page, parts.language, parts.pathway).click();
};
export const toSettings = async (parts: Way) => {
  await toMap(parts);
  await control(parts.page, "settings", parts.language).click();
};
export const toShowCode = async (parts: Way) => {
  await toSettings(parts);
  await control(parts.page, "showCode", parts.language).click();
};

// The tap asks for the write lock while another tab holds it.
export async function waitForWriting(page: Page, tap: Locator): Promise<void> {
  await holdElsewhere(page, writeLockName);
  await tap.click();
  await expect.poll(async () => (await lockState(page, writeLockName)).pending).toBe(1);
}

// The server does the work, and the answer does not come.
export async function waitForAnswer(
  page: Page,
  [method, path]: readonly [string, string],
  act: () => Promise<void>,
): Promise<void> {
  const held = await holdAnswers(page, path, method);
  await act();
  await expect.poll(() => held.count()).toBe(1);
}

const players = { hasPlayer: true, stored: 2 } as const;

// A name of the list without an entry here is a type error.
export const recipes: Readonly<Record<ScreenName, readonly Recipe[]>> = {
  start: [{ hasPlayer: false, stored: 2, reach: async () => {} }],
  "card-removal": [
    {
      ...players,
      before: ({ server, made }) => deleteOnServer(server, made[0] as MadeProfile),
      async reach({ page, language }) {
        await expect(card(page, 0)).toHaveAccessibleName(new RegExp(names.removeCard[language]));
        await card(page, 0).click();
      },
      call: {
        what: "the removal of the card",
        start: ({ page, language }) => waitForWriting(page, control(page, "confirm", language)),
      },
    },
  ],
  "full-browser": [
    {
      from: "the start screen",
      hasPlayer: false,
      stored: 4,
      reach: ({ page, language }) => control(page, "newPlayer", language).click(),
    },
    {
      from: "settings",
      hasPlayer: true,
      stored: 4,
      async reach(parts) {
        await toSettings(parts);
        await control(parts.page, "enterCode", parts.language).click();
      },
    },
  ],
  "no-storage": [
    {
      hasPlayer: false,
      stored: 2,
      async reach({ page, language }) {
        await refuseWrites(page, /./);
        await control(page, "newPlayer", language).click();
      },
    },
  ],
  "newer-data": [
    {
      hasPlayer: false,
      stored: 2,
      list: (plain) => plain.replace('"version":1', '"version":2'),
      reach: ({ page, language }) => control(page, "newPlayer", language).click(),
      call: {
        what: "the going on",
        start: ({ page, language }) => waitForWriting(page, control(page, "goOn", language)),
      },
    },
  ],
  "damaged-data": [
    {
      hasPlayer: false,
      stored: 2,
      // One more entry, which this version of the app cannot use.
      list: (plain) => plain.replace("]}", ',{"id":"zz"}]}'),
      reach: ({ page, language }) => control(page, "damagedData", language).click(),
    },
  ],
  "not-saved": [
    {
      ...players,
      async reach({ page, language }) {
        await refuseLists(page, true);
        await control(page, "newPlayer", language).click();
      },
      call: {
        what: "another try to save",
        start: ({ page, language }) => waitForWriting(page, control(page, "tryAgain", language)),
      },
    },
  ],
  pathway: [{ ...players, reach: toPathway }],
  map: [
    {
      ...players,
      reach: toMap,
      call: {
        what: "the reading of the levels",
        start: ({ page, language }) =>
          waitForAnswer(page, ["GET", levelList], async () => {
            await control(page, "back", language).click();
            await choice(page, language).click();
          }),
      },
    },
  ],
  level: [
    {
      ...players,
      async reach(parts) {
        await toMap(parts);
        await parts.page.locator("ol").getByRole("button").first().click();
        // The screen is reached when the level has been read.
        await expect(board(parts.page, parts.language)).toBeVisible();
      },
      call: {
        what: "the reading of the level",
        start: ({ page, language }) =>
          waitForAnswer(page, ["GET", anyLevel], async () => {
            await control(page, "back", language).click();
            await page.locator("ol").getByRole("button").first().click();
          }),
      },
    },
  ],
  settings: [
    {
      ...players,
      reach: toSettings,
      call: {
        what: "a language save",
        // Back to the language of the page at once, which is kept and not sent yet (WR-L6).
        start: ({ page, language }) =>
          waitForAnswer(page, ["PATCH", me], async () => {
            const other = language === "id" ? "en" : "id";
            await page
              .getByRole("button", { name: ownNames[other][language], exact: true })
              .click();
            await page
              .getByRole("button", { name: ownNames[language][other], exact: true })
              .click();
          }),
      },
    },
  ],
  "show-code": [
    {
      ...players,
      reach: toShowCode,
      call: {
        what: "the making of a new code",
        start: ({ page, language }) =>
          waitForAnswer(page, ["POST", newCode], () => control(page, "confirm", language).click()),
      },
    },
  ],
  code: [
    {
      ...players,
      async reach(parts) {
        await toShowCode(parts);
        await control(parts.page, "confirm", parts.language).click();
      },
    },
  ],
  deletion: [
    {
      ...players,
      async reach(parts) {
        await toSettings(parts);
        await control(parts.page, "deletePlayer", parts.language).click();
      },
      call: {
        what: "the deletion",
        start: ({ page, language }) =>
          waitForAnswer(page, ["DELETE", me], () => control(page, "confirm", language).click()),
      },
    },
  ],
  "code-entry": [
    {
      from: "the start screen",
      hasPlayer: false,
      stored: 2,
      reach: ({ page, language }) => control(page, "enterCode", language).click(),
      call: {
        what: "a recovery",
        start: ({ page, made, language }) =>
          waitForAnswer(page, ["POST", recoverPath], async () => {
            await typeCode(page, (made.at(-1) as MadeProfile).code);
            await control(page, "send", language).click();
          }),
      },
    },
    {
      from: "settings",
      ...players,
      async reach(parts) {
        await toSettings(parts);
        await control(parts.page, "enterCode", parts.language).click();
      },
      call: {
        what: "a recovery",
        start: ({ page, made, language }) =>
          waitForAnswer(page, ["POST", recoverPath], async () => {
            await typeCode(page, (made.at(-1) as MadeProfile).code);
            await control(page, "send", language).click();
          }),
      },
    },
  ],
  "general-error": [
    {
      ...players,
      async reach(parts) {
        const mend = await breakPathwayChoice(parts.page);
        await toPathway(parts);
        await expect(marksIn(parts.language)["general-error"](parts.page)).toBeVisible();
        await mend();
      },
    },
  ],
};

export async function prepare(
  recipe: Recipe,
  visitor: Visitor,
  server: StepwiseServer,
  language: Language = "id",
  pathway?: Pathway,
): Promise<Parts & { readonly list: string }> {
  const languages = Array<Language>(recipe.stored + 1).fill(language);
  const made = await makeProfiles(server, ...languages);
  const parts = { ...visitor, server, made, language, pathway };
  await recipe.before?.(parts);
  const plain = listOf(made.slice(0, recipe.stored).map((profile) => ({ profile })));
  return { ...parts, list: recipe.list?.(plain) ?? plain };
}

// Opens the page with the language of the device and a stored list, or none, which is a first visit.
// Both are stored once, so that a list that the app has changed is not hidden by a reload.
export async function openStored(page: Page, language: Language, list?: string): Promise<void> {
  await page.goto("/");
  await page.evaluate(
    ([key, device, stored]) => {
      window.localStorage.clear();
      window.localStorage.setItem(key, device);
      if (stored !== undefined) {
        window.localStorage.setItem("stepwise.profiles", stored);
      }
    },
    [languageKey, language, list] as const,
  );
  await page.reload();
}
