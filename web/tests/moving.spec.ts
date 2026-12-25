// Going about the app, on the build in Chrome with a real Stepwise server: the way back from every
// screen, the address and the history, and the browser's Back button, with the page cache of the
// browser on and off (WR-W5, WR-W6, WR-K4).
//
// The list of the screens is that of navigation.ts, so a screen that this file has no way to fails.
//
// Playwright starts Chrome without its page cache. One browser of this file is started with it, and
// each test of a return asks what the browser did: whether the page came back from the cache, told
// by the event that it got and by a value of its window that is still there or gone.
//
// The IDs and codes here are real ones of temporary databases. A failed assertion prints both
// sides, and Playwright writes the page of a failed test into a file. So a test gives only numbers
// and yes or no to expect(), a real code is typed without a locator, and every page is emptied
// before a test ends.
//
// Not proven here: other browsers and devices.

import type { Browser, Locator, Page } from "@playwright/test";
import { type ScreenName, screenNames, waysBack } from "../src/app/navigation.ts";
import type { Language } from "../src/keys.ts";
import { writeLockName } from "../src/storage/locks.ts";
import type { ProfileHandle } from "../src/storage/profiles.ts";
import { type PictureName, translations } from "../src/translations.ts";
import { placesHold, shownCode, typeCode } from "./support/codes.ts";
import {
  holdAnswers,
  holdElsewhere,
  silenceReadings,
  untilRead,
  watchAnswers,
} from "./support/held.ts";
import {
  listOf,
  type MadeProfile,
  makeProfiles,
  openWithList,
  storedList,
} from "./support/profiles.ts";
import { test as base, expect, type StepwiseServer } from "./support/server.ts";
import { refuseLists, refuseWrites } from "./support/storage.ts";
import { type Recorder, record } from "./support/test.ts";
import { afterWrites, lockState, storedIds } from "./support/two-pages.ts";

const me = "/api/v1/players/me";
const newCode = `${me}/recovery-code`;
const recoverPath = "/api/v1/players/recover";
const levelList = "/api/v1/pathways/explorer/levels";
const {
  pictures: names,
  pathways: words,
  languages: ownNames,
  explanations,
  cards: cardWords,
} = translations;
const ages = { explorer: "6–9", builder: "9–12" } as const;

interface Visitor {
  readonly page: Page;
  readonly recorder: Recorder;
}

const test = base.extend<{ cached: Visitor }, { cachingBrowser: Browser }>({
  // The browser of the configuration, but with its page cache.
  cachingBrowser: [
    async ({ playwright, launchOptions, channel }, use) => {
      const browser = await playwright.chromium.launch({
        ...launchOptions,
        ...(channel === undefined ? {} : { channel }),
        ignoreDefaultArgs: ["--disable-back-forward-cache"],
      });
      await use(browser);
      await browser.close();
    },
    { scope: "worker" },
  ],
  cached: async ({ cachingBrowser, server }, use) => {
    const context = await cachingBrowser.newContext({ baseURL: server.origin });
    const recorder = await record(context, server.origin);
    const page = await context.newPage();
    await use({ page, recorder });
    // What the pages have to report comes first.
    const findings = await recorder.findings();
    await Promise.all(context.pages().map((one) => one.goto("about:blank")));
    await context.close();
    expect(findings, "what no page may do").toEqual([]);
  },
});

test.afterEach(async ({ context, recorder }) => {
  // What the pages have to report comes first.
  await recorder.findings();
  await Promise.all(context.pages().map((page) => page.goto("about:blank")));
});

const control = (page: Page, name: PictureName, language: Language = "id") =>
  page.getByRole("button", { name: names[name][language], exact: true });
const choice = (page: Page) =>
  page.getByRole("button", { name: `${words.explorer.id}, ${ages.explorer}`, exact: true });
// Only for the start screen: the places of code entry are list items too.
const cards = (page: Page) => page.getByRole("listitem");
const card = (page: Page, at: number) => cards(page).nth(at).getByRole("button").first();
const text = (page: Page, words: string) => page.getByText(words, { exact: true });
// The youngest pathway, which the tests here take, has pictures with names where others have words.
const picture = (page: Page, name: PictureName) =>
  page.getByRole("img", { name: names[name].id, exact: true });

// What each screen shows and no other one does, in Indonesian.
const marks: Readonly<Record<ScreenName, (page: Page) => Locator>> = {
  start: (page) => control(page, "newPlayer"),
  "card-removal": (page) => text(page, cardWords.removeUnknown.id),
  "full-browser": (page) => text(page, explanations.full.id),
  "no-storage": (page) => text(page, explanations.noStorage.id),
  "newer-data": (page) => text(page, explanations.newer.id),
  "damaged-data": (page) => text(page, explanations.damaged.id),
  "not-saved": (page) => text(page, explanations.notSaved.id),
  pathway: choice,
  map: (page) => control(page, "settings"),
  level: (page) => page.locator("main p", { hasText: /^1$/ }),
  settings: (page) => control(page, "showCode"),
  "show-code": (page) => picture(page, "oldCodeEnds"),
  code: (page) => picture(page, "writeDown"),
  deletion: (page) => picture(page, "progressLost"),
  "code-entry": (page) => control(page, "send"),
  "general-error": (page) => page.locator("main img[src*='/general-error-']"),
};

const countChanging = ({ requests }: Recorder) =>
  requests.filter(({ method }) => method !== "GET").length;
const where = (page: Page) =>
  page.evaluate(() => [window.location.href, window.history.length] as const);
const holds = (page: Page, code: () => string) =>
  page.evaluate((words) => document.documentElement.outerHTML.includes(words), code());

async function deleteOnServer({ origin }: StepwiseServer, profile: MadeProfile): Promise<void> {
  const { status } = await fetch(`${origin}${me}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${profile.id()}` },
  });
  expect(status).toBe(204);
}

// Draws of the screen where a player picks a pathway fail until the result is called, as a fault of
// this app would make them.
async function breakPathwayChoice(page: Page): Promise<() => Promise<void>> {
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

interface Parts extends Visitor {
  readonly server: StepwiseServer;
  // The stored players come first. One more is known to the server only.
  readonly made: readonly MadeProfile[];
}

interface Recipe {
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

const toPathway = async ({ page }: Parts) => {
  await card(page, 0).click();
};
const toMap = async (parts: Parts) => {
  await toPathway(parts);
  await choice(parts.page).click();
};
const toSettings = async (parts: Parts) => {
  await toMap(parts);
  await control(parts.page, "settings").click();
};
const toShowCode = async (parts: Parts) => {
  await toSettings(parts);
  await control(parts.page, "showCode").click();
};

// The tap asks for the write lock while another tab holds it.
async function waitForWriting(page: Page, tap: Locator): Promise<void> {
  await holdElsewhere(page, writeLockName);
  await tap.click();
  await expect.poll(async () => (await lockState(page, writeLockName)).pending).toBe(1);
}

// The server does the work, and the answer does not come.
async function waitForAnswer(
  page: Page,
  [method, path]: readonly [string, string],
  act: () => Promise<void>,
): Promise<void> {
  const held = await holdAnswers(page, path, method);
  await act();
  await expect.poll(() => held.count()).toBe(1);
}

const players = { hasPlayer: true, stored: 2 } as const;

// A name of the list without an entry here is a type error, and a test fails for it.
const recipes: Readonly<Record<ScreenName, readonly Recipe[]>> = {
  start: [{ hasPlayer: false, stored: 2, reach: async () => {} }],
  "card-removal": [
    {
      ...players,
      before: ({ server, made }) => deleteOnServer(server, made[0] as MadeProfile),
      async reach({ page }) {
        await expect(card(page, 0)).toHaveAccessibleName(new RegExp(names.removeCard.id));
        await card(page, 0).click();
      },
      call: {
        what: "the removal of the card",
        start: ({ page }) => waitForWriting(page, control(page, "confirm")),
      },
    },
  ],
  "full-browser": [
    {
      from: "the start screen",
      hasPlayer: false,
      stored: 4,
      reach: ({ page }) => control(page, "newPlayer").click(),
    },
    {
      from: "settings",
      hasPlayer: true,
      stored: 4,
      async reach(parts) {
        await toSettings(parts);
        await control(parts.page, "enterCode").click();
      },
    },
  ],
  "no-storage": [
    {
      hasPlayer: false,
      stored: 2,
      async reach({ page }) {
        await refuseWrites(page, /./);
        await control(page, "newPlayer").click();
      },
    },
  ],
  "newer-data": [
    {
      hasPlayer: false,
      stored: 2,
      list: (plain) => plain.replace('"version":1', '"version":2'),
      reach: ({ page }) => control(page, "newPlayer").click(),
      call: {
        what: "the going on",
        start: ({ page }) => waitForWriting(page, control(page, "goOn")),
      },
    },
  ],
  "damaged-data": [
    {
      hasPlayer: false,
      stored: 2,
      // One more entry, which this version of the app cannot use.
      list: (plain) => plain.replace("]}", ',{"id":"zz"}]}'),
      reach: ({ page }) => control(page, "damagedData").click(),
    },
  ],
  "not-saved": [
    {
      ...players,
      async reach({ page }) {
        await refuseLists(page, true);
        await control(page, "newPlayer").click();
      },
      call: {
        what: "another try to save",
        start: ({ page }) => waitForWriting(page, control(page, "tryAgain")),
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
        start: ({ page }) =>
          waitForAnswer(page, ["GET", levelList], async () => {
            await control(page, "back").click();
            await choice(page).click();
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
      },
    },
  ],
  settings: [
    {
      ...players,
      reach: toSettings,
      call: {
        what: "a language save",
        // Back to Indonesian at once, which is kept and not sent yet (WR-L6).
        start: ({ page }) =>
          waitForAnswer(page, ["PATCH", me], async () => {
            await page.getByRole("button", { name: ownNames.en.id, exact: true }).click();
            await page.getByRole("button", { name: ownNames.id.id, exact: true }).click();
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
        start: ({ page }) =>
          waitForAnswer(page, ["POST", newCode], () => control(page, "confirm").click()),
      },
    },
  ],
  code: [
    {
      ...players,
      async reach(parts) {
        await toShowCode(parts);
        await control(parts.page, "confirm").click();
      },
    },
  ],
  deletion: [
    {
      ...players,
      async reach(parts) {
        await toSettings(parts);
        await control(parts.page, "deletePlayer").click();
      },
      call: {
        what: "the deletion",
        start: ({ page }) =>
          waitForAnswer(page, ["DELETE", me], () => control(page, "confirm").click()),
      },
    },
  ],
  "code-entry": [
    {
      from: "the start screen",
      hasPlayer: false,
      stored: 2,
      reach: ({ page }) => control(page, "enterCode").click(),
      call: {
        what: "a recovery",
        start: ({ page, made }) =>
          waitForAnswer(page, ["POST", recoverPath], async () => {
            await typeCode(page, (made.at(-1) as MadeProfile).code);
            await control(page, "send").click();
          }),
      },
    },
    {
      from: "settings",
      ...players,
      async reach(parts) {
        await toSettings(parts);
        await control(parts.page, "enterCode").click();
      },
      call: {
        what: "a recovery",
        start: ({ page, made }) =>
          waitForAnswer(page, ["POST", recoverPath], async () => {
            await typeCode(page, (made.at(-1) as MadeProfile).code);
            await control(page, "send").click();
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
        await expect(marks["general-error"](parts.page)).toBeVisible();
        await mend();
      },
    },
  ],
};

async function prepare(
  recipe: Recipe,
  visitor: Visitor,
  server: StepwiseServer,
): Promise<Parts & { readonly list: string }> {
  const languages = Array<Language>(recipe.stored + 1).fill("id");
  const made = await makeProfiles(server, ...languages);
  const parts = { ...visitor, server, made };
  await recipe.before?.(parts);
  const plain = listOf(made.slice(0, recipe.stored).map((profile) => ({ profile })));
  return { ...parts, list: recipe.list?.(plain) ?? plain };
}

for (const screen of screenNames) {
  const own: readonly Recipe[] = recipes[screen] ?? [];
  if (own.length === 0) {
    test(`moving: this test has a way to the screen ${screen}`, () => {
      expect(own.length).toBeGreaterThan(0);
    });
  }

  for (const recipe of own) {
    const label = recipe.from === undefined ? screen : `${screen}, opened from ${recipe.from},`;
    // Only whether there is a player counts for the ways back, not which one.
    const player = recipe.hasPlayer ? ({} as ProfileHandle) : undefined;
    const ways = waysBack({ screen, profile: player });
    const running = recipe.call?.what ?? "a reading";

    if (ways.length === 0) {
      test(`moving: ${label} has no way back, also while ${running} runs`, async ({
        page,
        server,
        recorder,
      }) => {
        const parts = await prepare(recipe, { page, recorder }, server);
        const waiting = await silenceReadings(page, parts.made[recipe.stored - 1] as MadeProfile);
        await openWithList(page, parts.list);
        await recipe.reach(parts);
        await expect(marks[screen](page)).toBeVisible();
        await expect.poll(waiting).toBeGreaterThan(0);
        await expect(control(page, "back")).toHaveCount(0);
        await expect(control(page, "home")).toHaveCount(0);
      });
    }

    for (const [at, to] of ways.entries()) {
      // As the frame has it: the first way is one step back, and a second one leads home.
      const sign = at === 0 ? "back" : "home";
      test(`moving: from ${label} one tap leads to ${to}, also while ${running} runs, and sends no call that changes something`, async ({
        page,
        server,
        recorder,
      }) => {
        const parts = await prepare(recipe, { page, recorder }, server);
        // The card of the last stored player gets no answer, so a reading runs all along.
        const waiting = await silenceReadings(page, parts.made[recipe.stored - 1] as MadeProfile);
        await openWithList(page, parts.list);
        await recipe.reach(parts);
        await expect(marks[screen](page)).toBeVisible();
        await expect.poll(waiting).toBeGreaterThan(0);
        await recipe.call?.start(parts);
        await expect(marks[screen](page)).toBeVisible();
        await expect(control(page, "back")).toHaveCount(1);
        await expect(control(page, "home")).toHaveCount(ways.length - 1);
        await recorder.findings();
        const before = countChanging(recorder);
        const list = await storedList(page);
        const address = await where(page);

        await control(page, sign).click();
        await expect(marks[to](page)).toBeVisible();
        // What the page had sent by now has been told.
        await recorder.findings();
        expect(countChanging(recorder)).toBe(before);
        expect((await storedList(page)) === list).toBe(true);
        expect(await where(page)).toEqual(address);
      });
    }
  }
}

// What the browser said at the last showing of the page: whether it came out of the page cache. To
// be called before the page is opened.
async function watchShowing(page: Page): Promise<void> {
  await page.addInitScript(() => {
    window.addEventListener("pageshow", (event) =>
      Reflect.set(window, "persisted", event.persisted),
    );
  });
}

// The browser's Back button, from the app to the page that was open before it. The calls of
// Playwright for going back and forth do not end for a page that comes out of the cache, so the
// page is asked to move. It does so in a task of its own, so that the call ends before it is gone.
async function leaveByBack(page: Page): Promise<void> {
  await page.evaluate(() => {
    Reflect.set(window, "kept", true);
    setTimeout(() => window.history.back());
  });
  await page.waitForFunction(() => window.location.pathname === "/healthz");
}

async function comeBack(page: Page): Promise<void> {
  await page.evaluate(() => {
    setTimeout(() => window.history.forward());
  });
  await page.waitForFunction(() => window.location.pathname === "/");
}

// Whether the page came out of the cache, by both witnesses.
const shownAgain = (page: Page) =>
  page.evaluate(() => ({
    persisted: Reflect.get(window, "persisted"),
    windowKept: Reflect.get(window, "kept") === true,
  }));

// One tap on a way back after the other, until the start screen is there.
async function walkToStart(page: Page): Promise<void> {
  for (let steps = 0; steps < 3 && !(await marks.start(page).isVisible()); steps += 1) {
    const home = control(page, "home");
    await ((await home.count()) > 0 ? home : control(page, "back")).click();
  }
  await expect(marks.start(page)).toBeVisible();
}

for (const screen of screenNames) {
  for (const recipe of recipes[screen] ?? []) {
    const label = recipe.from === undefined ? screen : `${screen}, opened from ${recipe.from},`;
    for (const isCached of [true, false]) {
      // With the cache the same screen is opened anew, and a code is not shown a second time.
      const anew = screen === "code" ? "settings" : screen;
      const after = isCached ? anew : "start";
      const how = isCached ? "from the page cache" : "without the page cache";
      test(`moving: Back leaves the app from ${label} and coming back ${how} shows ${after}, with the stored players, no code and no call that changes something`, async ({
        page: plain,
        recorder: plainRecorder,
        cached,
        server,
      }) => {
        const visitor = isCached ? cached : { page: plain, recorder: plainRecorder };
        const { page, recorder } = visitor;
        const parts = await prepare(recipe, visitor, server);
        await watchShowing(page);
        await page.goto("/healthz");
        await openWithList(page, parts.list);
        await recipe.reach(parts);
        await expect(marks[screen](page)).toBeVisible();
        if (screen === "code-entry") {
          await typeCode(page, () => "AB");
          expect(await placesHold(page, () => "AB")).toBe(true);
        }
        const code = screen === "code" ? await shownCode(page) : undefined;
        await recorder.findings();
        const before = countChanging(recorder);
        const list = await storedList(page);
        const address = await where(page);

        await leaveByBack(page);
        await comeBack(page);
        await expect(marks[after](page)).toBeVisible();
        expect(await shownAgain(page)).toEqual({ persisted: isCached, windowKept: isCached });
        await recorder.findings();
        expect(countChanging(recorder)).toBe(before);
        expect((await storedList(page)) === list).toBe(true);
        expect(await where(page)).toEqual(address);
        if (code !== undefined) {
          expect(await holds(page, code)).toBe(false);
        }
        if (after === "code-entry") {
          expect(await placesHold(page, () => "")).toBe(true);
        }

        await walkToStart(page);
        // A player that is in memory only lives as long as the page does.
        const unsaved = isCached && screen === "not-saved" ? 1 : 0;
        await expect(cards(page)).toHaveCount(recipe.stored + unsaved);
        if (code !== undefined) {
          expect(await holds(page, code)).toBe(false);
        }
        await recorder.findings();
        expect(countChanging(recorder)).toBe(before);
      });
    }
  }
}

const returns = [
  {
    isCached: true,
    isLetGoAway: true,
    how: "from the page cache after an answer that came while the app was left",
  },
  {
    isCached: true,
    isLetGoAway: false,
    how: "from the page cache before an answer that comes then",
  },
  {
    isCached: false,
    isLetGoAway: false,
    how: "without the page cache before an answer that is let go then",
  },
] as const;

for (const { isCached, isLetGoAway, how } of returns) {
  const result = isCached
    ? "the ID that still arrives is stored and nobody is moved"
    : "nothing is stored";
  test(`moving: Back during a running recovery leaves the app, and after coming back ${how}, ${result}, no code is shown and no call is made again`, async ({
    page: plain,
    recorder: plainRecorder,
    cached,
    server,
  }) => {
    const { page, recorder } = isCached ? cached : { page: plain, recorder: plainRecorder };
    const made = await makeProfiles(server, "id", "id", "id");
    const [first, second, away] = made as [MadeProfile, MadeProfile, MadeProfile];
    await watchShowing(page);
    await watchAnswers(page);
    await page.goto("/healthz");
    const list = listOf([{ profile: first }, { profile: second }]);
    await openWithList(page, list);
    await control(page, "enterCode").click();
    await typeCode(page, away.code);
    const held = await holdAnswers(page, recoverPath, "POST");
    await control(page, "send").click();
    await expect.poll(() => held.count()).toBe(1);
    const address = await where(page);

    await leaveByBack(page);
    if (isLetGoAway) {
      await held.release();
    }
    await comeBack(page);
    const after = isCached ? "code-entry" : "start";
    await expect(marks[after](page)).toBeVisible();
    expect(await shownAgain(page)).toEqual({ persisted: isCached, windowKept: isCached });
    if (!isLetGoAway) {
      await held.release();
    }

    if (isCached) {
      await untilRead(page, `POST ${recoverPath} 200`);
      await expect.poll(async () => (await storedIds(page)).length).toBe(3);
      await afterWrites(page);
      expect((await storedIds(page))[2] === away.id()).toBe(true);
      // Still on code entry, with empty places: nobody was taken to the player.
      await expect(marks["code-entry"](page)).toBeVisible();
      expect(await placesHold(page, () => "")).toBe(true);
    } else {
      // The page that asked is gone, so its answer reaches nobody.
      expect((await storedList(page)) === list).toBe(true);
    }
    expect(await holds(page, away.code)).toBe(false);
    expect(await where(page)).toEqual(address);
    await walkToStart(page);
    await expect(cards(page)).toHaveCount(isCached ? 3 : 2);
    await recorder.findings();
    expect(countChanging(recorder)).toBe(1);
  });
}

test("moving: over a whole session through every screen the address and the length of the history stay as they are, and one Back leaves the app", async ({
  page,
  server,
}) => {
  const made = await makeProfiles(server, "id", "en", "id");
  const [first, second, gone] = made as [MadeProfile, MadeProfile, MadeProfile];
  await deleteOnServer(server, gone);
  await page.goto("/healthz");
  // With one entry that cannot be used, so that the notice of it is there.
  const list = listOf([{ profile: first }, { profile: second }, { profile: gone }]);
  await openWithList(page, list.replace("]}", ',{"id":"zz"}]}'));
  await expect(marks.start(page)).toBeVisible();
  const address = await where(page);
  const seen = new Set<ScreenName>();
  const see = async (screen: ScreenName) => {
    await expect(marks[screen](page)).toBeVisible();
    expect(await where(page), screen).toEqual(address);
    seen.add(screen);
  };
  const tap = (name: PictureName) => control(page, name).click();
  const rewrite = (from: string, to: string) =>
    page.evaluate(
      ([old, next]) => {
        const stored = window.localStorage.getItem("stepwise.profiles") as string;
        window.localStorage.setItem("stepwise.profiles", stored.replace(old, next));
      },
      [from, to] as const,
    );

  // Both pathways of one player, under the pathway choice that the control names in its language.
  const bothPathways = async (at: number, language: Language) => {
    await card(page, at).click();
    for (const pathway of ["explorer", "builder"] as const) {
      const name = `${words[pathway][language]}, ${ages[pathway]}`;
      await page.getByRole("button", { name, exact: true }).click();
      await expect(control(page, "settings", language)).toBeVisible();
      expect(await where(page), `map, ${language}`).toEqual(address);
      // From the map back to the choice.
      await control(page, "back", language).click();
    }
    await control(page, "back", language).click();
    expect(await where(page), `start, ${language}`).toEqual(address);
  };

  await see("start");
  await tap("damagedData");
  await see("damaged-data");
  await tap("back");
  await expect(card(page, 2)).toHaveAccessibleName(new RegExp(names.removeCard.id));
  await card(page, 2).click();
  await see("card-removal");
  await tap("back");
  await bothPathways(1, "en");
  await bothPathways(0, "id");
  await card(page, 0).click();
  await see("pathway");
  await choice(page).click();
  await see("map");
  await page.locator("ol").getByRole("button").first().click();
  await see("level");
  await tap("back");
  await tap("settings");
  await see("settings");
  await tap("showCode");
  await see("show-code");
  await tap("confirm");
  await see("code");
  await tap("back");
  await tap("deletePlayer");
  await see("deletion");
  await tap("back");
  await tap("enterCode");
  await see("code-entry");
  await tap("home");
  await see("start");

  await rewrite('"version":1', '"version":2');
  await tap("newPlayer");
  await see("newer-data");
  await tap("back");
  await rewrite('"version":2', '"version":1');
  await refuseWrites(page, /./);
  await tap("newPlayer");
  await see("no-storage");
  await tap("back");
  await refuseLists(page, true);
  await tap("newPlayer");
  await see("not-saved");
  await refuseLists(page, false);
  await tap("tryAgain");
  await see("pathway");
  await tap("back");
  // With the new one all places are taken.
  await tap("newPlayer");
  await see("full-browser");
  await tap("back");
  const mend = await breakPathwayChoice(page);
  await card(page, 0).click();
  await see("general-error");
  await mend();
  await tap("back");
  await see("start");
  expect([...seen].sort()).toEqual([...screenNames].sort());

  // However far the child has gone, one Back is enough to leave.
  await leaveByBack(page);
});
