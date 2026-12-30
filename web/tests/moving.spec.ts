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

import type { Browser, Page } from "@playwright/test";
import { type ScreenName, screenNames, waysBack } from "../src/app/navigation.ts";
import type { Language } from "../src/keys.ts";
import type { ProfileHandle } from "../src/storage/profiles.ts";
import { type PictureName, translations } from "../src/translations.ts";
import { placesHold, recoverPath, shownCode, typeCode } from "./support/codes.ts";
import { holdAnswers, silenceReadings, untilRead, watchAnswers } from "./support/held.ts";
import {
  listOf,
  type MadeProfile,
  makeProfiles,
  openWithList,
  storedList,
} from "./support/profiles.ts";
import { test as base, expect } from "./support/server.ts";
import { refuseLists, refuseWrites } from "./support/storage.ts";
import { type Recorder, record } from "./support/test.ts";
import { afterWrites, storedIds } from "./support/two-pages.ts";
import {
  ages,
  board,
  breakPathwayChoice,
  card,
  cards,
  choice,
  control,
  deleteOnServer,
  marksIn,
  prepare,
  type Recipe,
  recipes,
  type Visitor,
} from "./support/visit-screens.ts";

const { pictures: names, pathways: words } = translations;
// Every test of this file has players and a device in Indonesian.
const marks = marksIn("id");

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

const countChanging = ({ requests }: Recorder) =>
  requests.filter(({ method }) => method !== "GET").length;
const where = (page: Page) =>
  page.evaluate(() => [window.location.href, window.history.length] as const);
const holds = (page: Page, code: () => string) =>
  page.evaluate((words) => document.documentElement.outerHTML.includes(words), code());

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
  await expect(board(page)).toBeVisible();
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
