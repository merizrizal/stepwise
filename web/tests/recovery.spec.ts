// Code entry on the build in Chrome, with a real Stepwise server: the keypad, the one request of
// "send", what each answer shows, and the browsers and lists in which no code may be used.
//
// Where an answer is not the server's own, the name of the test says "replaced". A delayed one
// is its own.
//
// The IDs and codes here are real ones of temporary databases, except a code that a test
// writes out. A failed assertion prints both sides, and Playwright writes the page of a failed
// test into a file. So no test gives a real code, an ID or an element that holds one to
// expect(), a real code is typed without a locator, and every page is emptied before a test
// ends.
//
// Not proven here: other browsers and devices, a real return from the browser's page cache, a
// translation service, and that a child finds the characters.

import type { Browser, BrowserContext, Page, Route } from "@playwright/test";
import { codeKeys } from "../src/app/code-input.ts";
import { type Language, type Pathway, pathways } from "../src/keys.ts";
import { avatarName, nicknameWord } from "../src/text.ts";
import { type PictureName, type Text, translations } from "../src/translations.ts";
import {
  placesHold,
  recoverPath,
  replaceCode,
  shownCode,
  typeCode,
  useCode,
  useUpTries,
} from "./support/codes.ts";
import { numberedLevels, solveLevel, writeTree } from "./support/levels.ts";
import {
  listOf,
  type MadeProfile,
  makeProfiles,
  openWithList,
  storedList,
} from "./support/profiles.ts";
import { countRows } from "./support/rows.ts";
import { expect, type StepwiseServer, startServer, test } from "./support/server.ts";
import { blockStorage, refuseLists, refuseWrites } from "./support/storage.ts";
import { type Recorder, record } from "./support/test.ts";

const players = "/api/v1/players";
const me = `${players}/me`;
const {
  pictures: names,
  pathways: words,
  languages: ownNames,
  errors,
  explanations,
  cards: cardTexts,
  codes: codeTexts,
} = translations;
const ages = { explorer: "6–9", builder: "9–12" } as const;
const sizes = [
  ["tablet upright", 800, 1280],
  ["tablet across", 1280, 800],
  ["laptop", 1366, 768],
] as const;

// The other browsers of a test.
const others: { readonly context: BrowserContext; readonly recorder: Recorder }[] = [];

test.afterEach(async ({ context, recorder }) => {
  // What the pages have to report comes first.
  const opened = others.splice(0);
  const found = await Promise.all(
    [recorder, ...opened.map((one) => one.recorder)].map((one) => one.findings()),
  );
  const pages = [context, ...opened.map((one) => one.context)].flatMap((one) => one.pages());
  await Promise.all(pages.map((page) => page.goto("about:blank")));
  await Promise.all(opened.map((one) => one.context.close()));
  expect(found.flat(), "what no page may do").toEqual([]);
});

// Another browser, empty or with a stored list.
async function openElsewhere(browser: Browser, { origin }: StepwiseServer, list?: string) {
  const context = await browser.newContext({ baseURL: origin });
  const recorder = await record(context, origin);
  others.push({ context, recorder });
  const page = await context.newPage();
  await (list === undefined ? page.goto("/") : openWithList(page, list));
  return { page, recorder };
}

const control = (page: Page, name: PictureName, language: Language = "id") =>
  page.getByRole("button", { name: names[name][language], exact: true });
const choice = (page: Page, pathway: Pathway, language: Language = "id") =>
  page.getByRole("button", { name: `${words[pathway][language]}, ${ages[pathway]}`, exact: true });
const switchTo = (page: Page, language: Language) =>
  page.getByRole("button", { name: ownNames[language].id, exact: true });
// Only for the start screen: the places of code entry are list items too.
const cards = (page: Page) => page.getByRole("listitem");
const card = (page: Page, at: number) => cards(page).nth(at).getByRole("button").first();
const message = (page: Page) => page.getByRole("status").nth(1);
const waiting = (page: Page) =>
  page.getByRole("status").getByRole("img", { name: names.waiting.id, exact: true });
const places = (page: Page) => page.locator("main ol > li");
// For made-up characters only: a failed tap prints the name of the key.
const keyOf = (page: Page, character: string) =>
  page.getByRole("button", {
    name: codeKeys.find((key) => key.character === character)?.name ?? "",
    exact: true,
  });

async function tapKeys(page: Page, madeUp: string): Promise<void> {
  for (const character of madeUp) {
    await keyOf(page, character).click();
  }
}

type Entry = { readonly profile: MadeProfile };

async function made(server: StepwiseServer, ...wanted: Language[]): Promise<Entry[]> {
  return (await makeProfiles(server, ...wanted)).map((profile) => ({ profile }));
}

const onlyOne = async (server: StepwiseServer, language: Language = "id") =>
  (await made(server, language))[0] as Entry;

// The requests of "send". Their bodies hold codes, so only their number leaves this function.
const sent = (recorder: Recorder) => recorder.sent("POST", recoverPath).length;
const changing = ({ requests }: Recorder) =>
  requests.filter(({ method }) => method !== "GET").length;

const isStored = async (page: Page, profile: Pick<MadeProfile, "id">) =>
  (await storedList(page))?.includes(profile.id()) ?? false;
const countStored = async (page: Page): Promise<number> =>
  JSON.parse((await storedList(page)) ?? '{"profiles":[]}').profiles.length;
const isEmpty = (page: Page) => placesHold(page, () => "");

// From the start screen, and from the settings of the player at this place.
async function openEntry(page: Page, language: Language = "id"): Promise<void> {
  await control(page, "enterCode", language).click();
  await expect(control(page, "send", language)).toBeVisible();
}

async function openSettings(
  page: Page,
  at: number,
  language: Language = "id",
  pathway: Pathway = "explorer",
): Promise<void> {
  await card(page, at).click();
  await choice(page, pathway, language).click();
  await control(page, "settings", language).click();
  await expect(control(page, "enterCode", language)).toBeVisible();
}

// After this, what a creation or a recovery was going to send is sent: both hold this lock
// from their checks to their write.
async function waitForAdding(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await navigator.locks.request("stepwise.profiles.add", () => {});
  });
}

async function expectMessage(page: Page, text: Text, picture: string): Promise<void> {
  await expect(message(page)).toHaveText(text.id);
  await expect(message(page).locator("img")).toHaveAttribute("src", new RegExp(`/${picture}-`));
}

// A return as from the page cache of the browser.
const leaveAndReturn = (page: Page) =>
  page.evaluate(() => {
    window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
  });

async function deleteOnServer({ origin }: StepwiseServer, profile: MadeProfile): Promise<void> {
  const answer = await fetch(`${origin}${me}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${profile.id()}` },
  });
  expect(answer.status).toBe(204);
}

// Holds every request of "send" until the test lets it go to the server.
async function holdSending(page: Page): Promise<() => void> {
  let release = () => {};
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(`**${recoverPath}`, async (route) => {
    await released;
    await route.continue();
  });
  return release;
}

const testWithLevels = test.extend({
  server: async ({ place }, use) => {
    const levels = writeTree({ explorer: numberedLevels("explorer", 3) });
    const server = await startServer(place, { levels });
    await use(server);
    await server.stop();
  },
});

// Every level with its name, as the map shows it.
const shownMap = (page: Page) =>
  page
    .locator("ol")
    .getByRole("button")
    .evaluateAll((all) => all.map((one) => one.getAttribute("aria-label")));

testWithLevels(
  "code entry: the code that one browser shows opens the same player with the same map in another, on a first visit, with one row and no second player, and that browser takes the player's language",
  async ({ page, browser, server }) => {
    const entry = await onlyOne(server, "en");
    const { profile } = entry;
    await solveLevel(server, profile.id(), { pathway: "explorer", id: "explorer-1", star: true });
    await openWithList(page, listOf([entry]));
    await openSettings(page, 0, "en");
    await control(page, "showCode", "en").click();
    await control(page, "confirm", "en").click();
    await expect(places(page)).toHaveCount(6);
    const code = await shownCode(page);
    await control(page, "back", "en").click();
    await control(page, "back", "en").click();
    await expect.poll(async () => (await shownMap(page)).length).toBe(3);

    const other = await openElsewhere(browser, server);
    await expect(other.page.locator("html")).toHaveAttribute("lang", "id");
    await openEntry(other.page);
    await typeCode(other.page, code);
    await control(other.page, "send").click();
    await choice(other.page, "explorer", "en").click();
    await expect.poll(async () => (await shownMap(other.page)).length).toBe(3);
    expect(await shownMap(other.page)).toEqual(await shownMap(page));
    await expect(
      other.page.getByText(nicknameWord(profile.nickname, "en"), { exact: true }),
    ).toBeVisible();
    await expect(other.page.locator("html")).toHaveAttribute("lang", "en");
    expect(await other.page.evaluate(() => window.localStorage.getItem("stepwise.language"))).toBe(
      "en",
    );
    expect(await isStored(other.page, profile)).toBe(true);
    expect(await countStored(other.page)).toBe(1);
    expect(sent(other.recorder)).toBe(1);
    expect(countRows(server)).toEqual({ players: 1, progress: 1 });
    // It worked once.
    expect((await useCode(server, code)).status).toBe(404);
  },
);

testWithLevels(
  "code entry: from the settings of another player the recovered one is opened with its own map, in its own language, which becomes that of the device",
  async ({ page, browser, server, recorder }) => {
    const mine = await onlyOne(server, "id");
    const theirs = await onlyOne(server, "en");
    const solved = { pathway: "explorer", id: "explorer-1", star: true } as const;
    await solveLevel(server, theirs.profile.id(), solved);
    await openWithList(page, listOf([mine]));
    await openSettings(page, 0);
    await openEntry(page);
    await typeCode(page, theirs.profile.code);
    await control(page, "send").click();
    await expect(choice(page, "explorer", "en")).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    // The frame shows whose screen it is now: the second player of this browser.
    const { avatar, nickname } = theirs.profile;
    for (const name of [avatarName(avatar, "en"), `${names.cue.en} 2`]) {
      await expect(page.getByRole("img", { name, exact: true })).toBeVisible();
    }
    await expect(page.getByText(nicknameWord(nickname, "en"), { exact: true })).toBeVisible();
    expect(await isStored(page, mine.profile)).toBe(true);
    expect(await isStored(page, theirs.profile)).toBe(true);

    // The map is the one that the player has in the browser in which it was stored.
    const other = await openElsewhere(browser, server, listOf([theirs]));
    await card(other.page, 0).click();
    await choice(other.page, "explorer", "en").click();
    await expect.poll(async () => (await shownMap(other.page)).length).toBe(3);
    await choice(page, "explorer", "en").click();
    await expect.poll(async () => (await shownMap(page)).length).toBe(3);
    expect(await shownMap(page)).toEqual(await shownMap(other.page));
    await control(page, "back", "en").click();

    await control(page, "back", "en").click();
    await expect(cards(page)).toHaveCount(2);
    await expect(control(page, "newPlayer", "en")).toBeVisible();
    await page.reload();
    await expect(control(page, "newPlayer", "en")).toBeVisible();
    expect(sent(recorder)).toBe(1);
    expect(countRows(server).players).toBe(2);
  },
);

test("code entry: nothing is sent with fewer than six characters, at the sixth, or by a long wait, a return or a reload; then one tap sends one request, and more taps send no other while it runs", async ({
  page,
  server,
  recorder,
}) => {
  await page.clock.install();
  await page.goto("/");
  await openEntry(page);
  const send = control(page, "send");
  for (const character of "ABCDEF") {
    await expect(send).toHaveAttribute("aria-disabled", "true");
    // The dashed line of a control that has nothing to do yet, and no hourglass.
    await expect(send.locator("img")).toHaveCount(1);
    await send.click({ force: true });
    await send.press("Enter");
    await waitForAdding(page);
    expect(sent(recorder)).toBe(0);
    await tapKeys(page, character);
  }
  await expect(send).toHaveAttribute("aria-disabled", "false");
  // A seventh does nothing.
  await tapKeys(page, "G");
  await expect(places(page)).toHaveText([..."ABCDEF"]);
  for (const again of [
    () => page.clock.fastForward("30:00"),
    () => leaveAndReturn(page),
    () => page.reload(),
  ]) {
    await again();
    await waitForAdding(page);
    expect(sent(recorder)).toBe(0);
  }
  expect(changing(recorder)).toBe(0);
  expect(countRows(server)).toEqual({ players: 0, progress: 0 });

  await openEntry(page);
  await tapKeys(page, "ABCDEF");
  const release = await holdSending(page);
  // Three taps in one moment, and more while the request runs, also by the keyboard.
  await send.evaluate((button) => {
    for (const _ of [1, 2, 3]) {
      (button as HTMLButtonElement).click();
    }
  });
  await expect(send).toHaveAttribute("aria-disabled", "true");
  // Now with the hourglass.
  await expect(send.locator("img")).toHaveCount(2);
  await expect(waiting(page)).toBeVisible();
  for (const _ of [1, 2]) {
    await send.click({ force: true });
    await send.press("Enter");
    await send.press("Space");
  }
  release();
  await expectMessage(page, errors.recoveryFailed, "code-not-working");
  await waitForAdding(page);
  expect(sent(recorder)).toBe(1);
  expect(changing(recorder)).toBe(1);
});

test("code entry: a used code, a replaced code and a wrong one get the server's one answer: the code did not work, without a reason, and the characters stay to be corrected", async ({
  page,
  server,
  recorder,
}) => {
  const [used, replaced] = (await made(server, "id", "id")) as [Entry, Entry];
  expect((await useCode(server, used.profile.code)).status).toBe(200);
  await replaceCode(server, replaced.profile);
  await page.goto("/");
  await openEntry(page);
  const send = control(page, "send");
  let count = 0;
  for (const code of [used.profile.code, replaced.profile.code, () => "ZZZZZZ"]) {
    await typeCode(page, code);
    const answer = page.waitForResponse((one) => new URL(one.url()).pathname === recoverPath);
    await send.click();
    expect((await answer).status()).toBe(404);
    // This text and no more: no reason.
    await expectMessage(page, errors.recoveryFailed, "code-not-working");
    expect(await placesHold(page, code)).toBe(true);
    await expect(send).toHaveAttribute("aria-disabled", "false");
    count += 1;
    expect(sent(recorder)).toBe(count);
    // "Erase" takes away the last one only.
    await control(page, "erase").click();
    expect(await placesHold(page, () => code().slice(0, 5))).toBe(true);
    await expect(send).toHaveAttribute("aria-disabled", "true");
    for (const _ of [1, 2, 3, 4, 5]) {
      await control(page, "erase").click();
    }
    expect(await isEmpty(page)).toBe(true);
  }
  expect(await countStored(page)).toBe(0);
  expect(countRows(server).players).toBe(2);
});

test("code entry: the code of a player that is stored already opens that player, adds no card and is used up", async ({
  page,
  server,
  recorder,
}) => {
  const entry = await onlyOne(server);
  await openWithList(page, listOf([entry]));
  await openEntry(page);
  await typeCode(page, entry.profile.code);
  await control(page, "send").click();
  await expect(choice(page, "explorer")).toBeVisible();
  await control(page, "back").click();
  await expect(cards(page)).toHaveCount(1);
  expect(await countStored(page)).toBe(1);
  expect(await isStored(page, entry.profile)).toBe(true);
  expect(sent(recorder)).toBe(1);
  expect(countRows(server).players).toBe(1);
  expect((await useCode(server, entry.profile.code)).status).toBe(404);
});

test("code entry: at the real limit of the server it says to try later, not that the code is wrong, keeps the characters, and 'send' rests until the time has passed; nothing is sent by itself", async ({
  page,
  server,
  recorder,
}) => {
  await page.clock.install();
  const entry = await onlyOne(server);
  const { code } = entry.profile;
  await page.goto("/");
  await openEntry(page);
  const wait = await useUpTries(server);
  expect(wait).toBeGreaterThan(0);
  await typeCode(page, code);
  const send = control(page, "send");
  const answer = page.waitForResponse((one) => new URL(one.url()).pathname === recoverPath);
  await send.click();
  expect((await answer).status()).toBe(429);
  await expectMessage(page, errors.rateLimited, "later");
  await expect(send).toHaveAttribute("aria-disabled", "true");
  await expect(send.locator("img")).toHaveCount(2);
  await send.click({ force: true });
  await send.press("Enter");
  await waitForAdding(page);
  expect(sent(recorder)).toBe(1);

  await page.clock.fastForward(wait * 500);
  await expect(send).toHaveAttribute("aria-disabled", "true");
  await expectMessage(page, errors.rateLimited, "later");
  await page.clock.fastForward(wait * 500 + 1_000);
  await expect(send).toHaveAttribute("aria-disabled", "false");
  await expect(message(page)).toBeEmpty();
  expect(await placesHold(page, code)).toBe(true);
  await page.clock.fastForward("10:00");
  await waitForAdding(page);
  expect(sent(recorder)).toBe(1);

  // Only the clock of the page was moved, so the server refuses again, and the wait begins anew.
  await send.click();
  await expectMessage(page, errors.rateLimited, "later");
  await expect(send).toHaveAttribute("aria-disabled", "true");
  expect(sent(recorder)).toBe(2);
  expect(await countStored(page)).toBe(0);
});

test("code entry: with a replaced answer that codes cannot be checked it says so, not that the code is wrong; after the wait the same code is sent and works", async ({
  page,
  server,
  recorder,
}) => {
  await page.clock.install();
  const entry = await onlyOne(server);
  const { code } = entry.profile;
  await page.goto("/");
  await openEntry(page);
  await page.route(
    `**${recoverPath}`,
    (route) =>
      route.fulfill({
        status: 429,
        headers: { "Retry-After": "600" },
        json: { error: { code: "recovery_blocked" } },
      }),
    { times: 1 },
  );
  await typeCode(page, code);
  const send = control(page, "send");
  await send.click();
  await expectMessage(page, errors.recoveryBlocked, "later");
  await expect(send).toHaveAttribute("aria-disabled", "true");
  await page.clock.fastForward("09:59");
  await expect(send).toHaveAttribute("aria-disabled", "true");
  await page.clock.fastForward("00:02");
  await expect(send).toHaveAttribute("aria-disabled", "false");
  await expect(message(page)).toBeEmpty();
  expect(await placesHold(page, code)).toBe(true);
  expect(sent(recorder)).toBe(1);

  await send.click();
  await expect(choice(page, "explorer")).toBeVisible();
  expect(await isStored(page, entry.profile)).toBe(true);
  expect(sent(recorder)).toBe(2);
});

test("code entry: with replaced answers of no answer, a server error and a page of HTML it says that it is not known whether the code was used, and the same code is sent again, also when it was used", async ({
  page,
  server,
  recorder,
}) => {
  const entry = await onlyOne(server);
  const { code } = entry.profile;
  await page.goto("/");
  await openEntry(page);
  await typeCode(page, code);
  const send = control(page, "send");
  let count = 0;
  const trySending = async () => {
    await send.click();
    count += 1;
    await expect.poll(() => sent(recorder)).toBe(count);
    await waitForAdding(page);
  };
  for (const answer of [
    undefined,
    { status: 500, body: "" },
    { status: 200, contentType: "text/html", body: "<!DOCTYPE html><title>a proxy</title>" },
  ]) {
    await page.route(
      `**${recoverPath}`,
      (route) => (answer === undefined ? route.abort("connectionreset") : route.fulfill(answer)),
      { times: 1 },
    );
    await trySending();
    await expectMessage(page, codeTexts.maybeUsed, "not-known");
    expect(await placesHold(page, code)).toBe(true);
    await expect(send).toHaveAttribute("aria-disabled", "false");
  }
  // Every one of them was the same code.
  expect(new Set(recorder.sent("POST", recoverPath)).size).toBe(1);

  // The server uses the code, and its answer is lost: the next try learns that it did not work.
  await page.route(
    `**${recoverPath}`,
    async (route) => {
      await route.fetch();
      await route.abort("connectionreset");
    },
    { times: 1 },
  );
  await trySending();
  await expectMessage(page, codeTexts.maybeUsed, "not-known");
  await trySending();
  await expectMessage(page, errors.recoveryFailed, "code-not-working");
  expect(await placesHold(page, code)).toBe(true);
  expect(await countStored(page)).toBe(0);
  expect(countRows(server).players).toBe(1);
});

test("code entry: when the reading after a recovery fails by a replaced answer, the ID is stored, and the start screen shows the card with another try", async ({
  page,
  server,
  recorder,
}) => {
  const entry = await onlyOne(server);
  const { avatar, nickname } = entry.profile;
  await page.goto("/");
  await openEntry(page);
  await typeCode(page, entry.profile.code);
  // Every reading fails: the one after the recovery, and the one of the start screen.
  await page.route(`**${me}`, (route) => route.fulfill({ status: 500, body: "" }));
  await control(page, "send").click();
  await expect(cards(page)).toHaveCount(1);
  const failed = [avatarName("", "id"), nicknameWord("", "id"), `${names.cue.id} 1`];
  await expect(card(page, 0)).toHaveAccessibleName(
    [...failed, cardTexts.notReadable.id, names.tryAgain.id].join(", "),
  );
  expect(await isStored(page, entry.profile)).toBe(true);
  await page.unroute(`**${me}`);
  await card(page, 0).click();
  await expect(card(page, 0)).toHaveAccessibleName(
    [avatarName(avatar, "id"), nicknameWord(nickname, "id"), `${names.cue.id} 1`].join(", "),
  );
  expect(sent(recorder)).toBe(1);
});

test("code entry: a recovered player that cannot be stored is explained, and another try stores it without a second request", async ({
  page,
  server,
  recorder,
}) => {
  const entry = await onlyOne(server);
  await page.goto("/");
  await openEntry(page);
  await typeCode(page, entry.profile.code);
  await refuseLists(page, true);
  await control(page, "send").click();
  await expect(page.getByText(explanations.notSaved.id, { exact: true })).toBeVisible();
  expect(await isStored(page, entry.profile)).toBe(false);
  await refuseLists(page, false);
  await control(page, "tryAgain").click();
  await expect(choice(page, "explorer")).toBeVisible();
  expect(await isStored(page, entry.profile)).toBe(true);
  expect(sent(recorder)).toBe(1);
});

test("code entry: leaving it with one tap, by any way, sends nothing and uses no code, and the places are empty at the next opening", async ({
  page,
  server,
  recorder,
}) => {
  const [mine, theirs] = (await made(server, "id", "id")) as [Entry, Entry];
  const { code } = theirs.profile;
  await openWithList(page, listOf([mine]));
  const enterAndLeave = async (way: "back" | "home") => {
    await openEntry(page);
    expect(await isEmpty(page)).toBe(true);
    await expect(control(page, "send")).toHaveAttribute("aria-disabled", "true");
    await typeCode(page, code);
    expect(await placesHold(page, code)).toBe(true);
    await control(page, way).click();
    await expect(places(page)).toHaveCount(0);
  };
  // From the start screen and back to it.
  await enterAndLeave("back");
  await enterAndLeave("back");
  // From the settings, back to them and on to the start screen.
  await openSettings(page, 0);
  await enterAndLeave("back");
  await enterAndLeave("home");
  await openEntry(page);
  expect(await isEmpty(page)).toBe(true);
  await waitForAdding(page);
  expect(sent(recorder)).toBe(0);
  expect(changing(recorder)).toBe(0);
  expect((await useCode(server, code)).isFor(theirs.profile)).toBe(true);
});

test("code entry: a page that is left holds no entered character in the same moment, and comes back with empty places", async ({
  page,
  server,
  recorder,
}) => {
  const entry = await onlyOne(server);
  const { code } = entry.profile;
  await page.goto("/");
  await openEntry(page);
  await typeCode(page, code);
  expect(await placesHold(page, code)).toBe(true);
  // Looked at within the task that leaves the page, as the browser would keep it.
  const atLeaving = await page.evaluate(() => {
    window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
    const shown = [...document.querySelectorAll("main ol > li")];
    return [shown.length, shown.map((one) => one.textContent).join("").length];
  });
  expect(atLeaving).toEqual([6, 0]);
  await page.evaluate(() =>
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })),
  );
  await expect(control(page, "send")).toHaveAttribute("aria-disabled", "true");
  expect(await isEmpty(page)).toBe(true);
  await waitForAdding(page);
  expect(sent(recorder)).toBe(0);
  expect((await useCode(server, code)).status).toBe(200);
});

test("code entry: with four players, a marked one among them, it is refused at the tap that would open it, from the start screen and from settings: no request, and the codes still work", async ({
  page,
  server,
  recorder,
}) => {
  const entries = await made(server, "id", "id", "id", "id");
  const fifth = await onlyOne(server);
  await deleteOnServer(server, (entries[1] as Entry).profile);
  await openWithList(page, listOf(entries));
  await expect(cards(page)).toHaveCount(4);
  const expectRefused = async () => {
    await expect(page.getByText(explanations.full.id, { exact: true })).toBeVisible();
    await expect(places(page)).toHaveCount(0);
    // The way back alone.
    await expect(page.getByRole("button")).toHaveCount(1);
    await control(page, "back").click();
    await expect(cards(page)).toHaveCount(4);
  };
  await control(page, "enterCode").click();
  await expectRefused();
  await openSettings(page, 0);
  await control(page, "enterCode").click();
  await expectRefused();
  await waitForAdding(page);
  expect(sent(recorder)).toBe(0);
  expect(changing(recorder)).toBe(0);
  expect((await useCode(server, fifth.profile.code)).isFor(fifth.profile)).toBe(true);
  const stored = entries[0] as Entry;
  expect((await useCode(server, stored.profile.code)).isFor(stored.profile)).toBe(true);
});

test("code entry: a list that another tab fills after the screen was opened is seen at 'send', from the start screen and from settings: no request, also for the code of a stored player, and the codes still work", async ({
  page,
  server,
  recorder,
}) => {
  const entries = await made(server, "id", "id", "id", "id");
  const fifth = await onlyOne(server);
  const [first] = entries as [Entry];
  const three = listOf(entries.slice(0, 3));
  const store = (list: string) =>
    page.evaluate((text) => window.localStorage.setItem("stepwise.profiles", text), list);
  await openWithList(page, three);
  for (const [from, { profile }] of [
    ["start", fifth],
    ["settings", first],
  ] as const) {
    await store(three);
    await page.reload();
    if (from === "settings") {
      await openSettings(page, 0);
    }
    await openEntry(page);
    await typeCode(page, profile.code);
    await store(listOf(entries));
    await control(page, "send").click();
    await expect(page.getByText(explanations.full.id, { exact: true })).toBeVisible();
  }
  await waitForAdding(page);
  expect(sent(recorder)).toBe(0);
  expect(changing(recorder)).toBe(0);
  expect((await useCode(server, fifth.profile.code)).isFor(fifth.profile)).toBe(true);
  expect((await useCode(server, first.profile.code)).isFor(first.profile)).toBe(true);
});

test("code entry: with a storage that is blocked or full, or a newer list, 'send' makes no call, explains why, and the code still works", async ({
  page,
  browser,
  server,
  recorder,
}) => {
  const [mine, theirs] = (await made(server, "id", "id")) as [Entry, Entry];
  const { code } = theirs.profile;
  const tries = async (one: Page, explanation: Text) => {
    await openEntry(one);
    await typeCode(one, code);
    await control(one, "send").click();
    await expect(one.getByText(explanation.id, { exact: true })).toBeVisible();
    await waitForAdding(one);
  };
  await blockStorage(page);
  await page.goto("/");
  await tries(page, explanations.noStorage);
  expect(sent(recorder)).toBe(0);

  const full = await openElsewhere(browser, server);
  // No write at all is taken, the test value of the check included.
  await refuseWrites(full.page, /./);
  await tries(full.page, explanations.noStorage);
  expect(sent(full.recorder)).toBe(0);

  const newer = await openElsewhere(browser, server, listOf([mine], 2));
  await tries(newer.page, explanations.newer);
  expect(sent(newer.recorder)).toBe(0);
  expect((await useCode(server, code)).isFor(theirs.profile)).toBe(true);
});

test("code entry: while a creation that the child has left runs, 'send' is at work and sends nothing", async ({
  page,
  server,
  recorder,
}) => {
  let release = () => {};
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(`**${players}`, async (route) => {
    await released;
    await route.continue();
  });
  await page.goto("/");
  await control(page, "play").click();
  await openEntry(page);
  await tapKeys(page, "ABCDEF");
  const send = control(page, "send");
  await expect(send).toHaveAttribute("aria-disabled", "true");
  await expect(send.locator("img")).toHaveCount(2);
  await expect(waiting(page)).toBeVisible();
  await send.click({ force: true });
  release();
  await expect(send).toHaveAttribute("aria-disabled", "false");
  await expect(waiting(page)).toHaveCount(0);
  // The player of the creation is stored, and nobody was moved.
  await expect.poll(() => countStored(page)).toBe(1);
  await expect(places(page)).toHaveText([..."ABCDEF"]);
  expect(sent(recorder)).toBe(0);
  expect(countRows(server).players).toBe(1);
});

test("code entry: the keys are reached and pressed as buttons, typed letters and a pasted text enter nothing, and there is no field to write in", async ({
  page,
  recorder,
}) => {
  await page.goto("/");
  await openEntry(page);
  await expect(page.getByRole("main")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(control(page, "back")).toBeFocused();
  for (const [character, press] of [
    ["0", "Enter"],
    ["1", "Space"],
    ["2", "Enter"],
  ] as const) {
    await page.keyboard.press("Tab");
    await expect(keyOf(page, character)).toBeFocused();
    await page.keyboard.press(press);
  }
  await expect(places(page)).toHaveText(["0", "1", "2", "", "", ""]);
  // With the focus on a key and on the screen itself.
  for (const target of [keyOf(page, "2"), page.getByRole("main")]) {
    await target.focus();
    await page.keyboard.type("AB34XY");
    await page.keyboard.insertText("CDEFGH");
    await page.keyboard.press("Backspace");
    await page.keyboard.press("Delete");
    await target.evaluate((element) => {
      const clipboardData = new DataTransfer();
      clipboardData.setData("text/plain", "JKMNPQ");
      for (const one of [element, document.body]) {
        one.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, clipboardData }));
      }
    });
    await expect(places(page)).toHaveText(["0", "1", "2", "", "", ""]);
  }
  await expect(page.locator("input, textarea, select, [contenteditable]")).toHaveCount(0);
  expect(await page.evaluate(() => document.designMode)).toBe("off");
  // The whole way to "send" by the keyboard.
  await control(page, "erase").press("Enter");
  await expect(places(page)).toHaveText(["0", "1", "", "", "", ""]);
  for (const character of "WXYZ") {
    await keyOf(page, character).press("Enter");
  }
  await control(page, "send").press("Space");
  await expect.poll(() => sent(recorder)).toBe(1);
});

test("code entry: the 32 keys stand in their order, the 0 key shows a small O and the 1 key a small I and L, in their names too, and they enter 0 and 1", async ({
  page,
}) => {
  await page.goto("/");
  await openEntry(page);
  const keys = page.locator("main button[aria-label]").filter({ has: page.locator("[translate]") });
  await expect(keys).toHaveCount(32);
  expect(await keys.evaluateAll((all) => all.map((one) => one.getAttribute("aria-label")))).toEqual(
    codeKeys.map(({ name }) => name),
  );
  await expect(keyOf(page, "0")).toHaveAccessibleName("0, O");
  await expect(keyOf(page, "1")).toHaveAccessibleName("1, I, L");
  await expect(keyOf(page, "0")).toHaveText("0O");
  await expect(keyOf(page, "1")).toHaveText("1IL");
  // The letters are smaller than the digit beside them.
  for (const character of "01") {
    const [digit, letters] = await keyOf(page, character)
      .locator("[translate] > span")
      .evaluateAll((all) => all.map((one) => Number.parseFloat(getComputedStyle(one).fontSize)));
    expect(letters).toBeLessThan((digit ?? 0) * 0.6);
  }
  // No key of its own for a letter that the code does not have.
  for (const letter of "OILU") {
    await expect(page.getByRole("button", { name: letter, exact: true })).toHaveCount(0);
  }
  await keyOf(page, "0").click();
  await keyOf(page, "1").click();
  await expect(places(page)).toHaveText(["0", "1", "", "", "", ""]);
});

// Every element that says something about being translated, and what stands in it.
const marked = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("[translate]")].map((one) => ({
      value: one.getAttribute("translate"),
      tag: one.tagName,
      characters: one.textContent?.length ?? 0,
      hasControl: one.querySelector("button, output, img") !== null,
    })),
  );

test("code entry: only the characters of a code ask a translation service to leave them, the six places and the keys of code entry and the six characters of a shown code, and nothing else does", async ({
  page,
  server,
}) => {
  const entry = await onlyOne(server);
  await openWithList(page, listOf([entry]));
  expect(await marked(page)).toEqual([]);
  await openSettings(page, 0, "id", "builder");
  expect(await marked(page)).toEqual([]);
  await openEntry(page);
  // With a message, the words of the two ends and the signs of the frame on the screen.
  await tapKeys(page, "ZZZZZZ");
  await control(page, "send").click();
  await expectMessage(page, errors.recoveryFailed, "code-not-working");
  const kept = (tag: string, characters: number) => ({
    value: "no",
    tag,
    characters,
    hasControl: false,
  });
  const characters = codeKeys.map(({ character, lookAlikes }) =>
    kept("SPAN", character.length + lookAlikes.length),
  );
  expect(await marked(page)).toEqual([kept("OL", 6), ...characters]);
  await control(page, "back").click();
  expect(await marked(page)).toEqual([]);
  await control(page, "showCode").click();
  expect(await marked(page)).toEqual([]);
  await control(page, "confirm").click();
  await expect(places(page)).toHaveCount(6);
  expect(await marked(page)).toEqual([kept("OL", 6)]);
});

// Every attribute of every element, as one text for each.
const attributes = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("*")].flatMap((one) =>
      [...one.attributes].map(({ name, value }) => `${one.tagName} ${name}=${value}`),
    ),
  );

test("code entry: an entered code stands in the text of its places and nowhere else in the page, and leaves it in the body of the request of 'send' only", async ({
  page,
  server,
  recorder,
}) => {
  const entry = await onlyOne(server);
  const { code } = entry.profile;
  await page.goto("/");
  await openEntry(page);
  // Whatever is entered, the attributes and names are the same.
  await tapKeys(page, "AAAAAA");
  const first = await attributes(page);
  for (const _ of "AAAAAA") {
    await control(page, "erase").click();
  }
  await tapKeys(page, "7K3MPQ");
  expect(await attributes(page)).toEqual(first);
  for (const _ of "7K3MPQ") {
    await control(page, "erase").click();
  }

  await typeCode(page, code);
  // Where the page holds it, by the names of the places and never the code.
  const held = () =>
    page.evaluate(async (wanted) => {
      const holds = (text: unknown) =>
        String(text ?? "")
          .toUpperCase()
          .includes(wanted);
      const stored = (storage: Storage) =>
        Object.keys(storage).flatMap((key) => [key, storage.getItem(key)]);
      const all: Record<string, unknown[]> = {
        places: [
          [...document.querySelectorAll("main ol > li")].map((one) => one.textContent).join(""),
        ],
        attribute: [...document.querySelectorAll("*")].flatMap((one) =>
          [...one.attributes].map(({ value }) => value),
        ),
        storage: [...stored(window.localStorage), ...stored(window.sessionStorage)],
        database: (await indexedDB.databases()).map(({ name }) => name),
        cookie: [document.cookie],
        address: [window.location.href, window.name],
        title: [document.title],
        history: [JSON.stringify(window.history.state)],
      };
      return Object.entries(all)
        .filter(([, values]) => values.some(holds))
        .map(([place]) => place);
    }, code());
  expect(await held()).toEqual(["places"]);
  await control(page, "send").click();
  await expect(choice(page, "explorer")).toBeVisible();
  expect(await held()).toEqual([]);
  const holding = recorder.requests.filter(({ url, body }) => `${url} ${body}`.includes(code()));
  expect(holding.length).toBe(1);
  expect(holding.every((one) => new URL(one.url).pathname === recoverPath)).toBe(true);
  expect(recorder.consoleLines.some((line) => line.includes(code()))).toBe(false);
});

// The page scrolls nowhere, everything is in the window, every control is large enough and
// every picture is there.
const layoutFaults = (page: Page) =>
  page.evaluate(() => {
    const faults: string[] = [];
    const { scrollWidth, scrollHeight, clientWidth, clientHeight } = document.documentElement;
    if (scrollWidth > clientWidth || scrollHeight > clientHeight) {
      faults.push(`the page is ${scrollWidth} by ${scrollHeight}`);
    }
    for (const one of document.querySelectorAll("button, img, li, output *")) {
      const { left, right, top, bottom, width, height } = one.getBoundingClientRect();
      if (left < 0 || top < 0 || right > clientWidth || bottom > clientHeight) {
        faults.push(`${one.tagName} is not in the window`);
      }
      if (one.matches("button") && Math.min(width, height) < 48) {
        faults.push(`a control is ${width} by ${height}`);
      }
      if (one.matches("img") && (one as HTMLImageElement).naturalWidth === 0) {
        faults.push("a picture is not there");
      }
    }
    return faults;
  });

const lineOf = (page: Page, selector: string) =>
  page
    .locator(selector)
    .evaluateAll((all) => [...new Set(all.map((one) => getComputedStyle(one).borderStyle))]);

for (const [size, width, height] of sizes) {
  test.describe(() => {
    test.use({ viewport: { width, height } });

    test(`code entry: every state fits the window without scrolling, and what differs is told without colour: ${size}`, async ({
      page,
      server,
    }) => {
      const entries = await made(server, "id", "en");
      const fits = async (name: string) => {
        await page.waitForFunction(() => [...document.images].every((one) => one.complete));
        expect(await layoutFaults(page), name).toEqual([]);
      };
      const send = (language: Language = "id") => control(page, "send", language);
      const sendLine = (language: Language = "id") =>
        send(language).evaluate((one) => getComputedStyle(one).borderStyle);
      await page.goto("/");
      await openEntry(page);
      await fits("a first visit, nothing entered");
      expect(await lineOf(page, "main ol > li")).toEqual(["dashed"]);
      expect(await sendLine()).toBe("dashed");
      // The widest characters.
      await tapKeys(page, "WMWMWM");
      await fits("a first visit, six entered");
      expect(await lineOf(page, "main ol > li")).toEqual(["solid"]);
      expect(await sendLine()).toBe("solid");

      // The requests of "send", each until the test answers it.
      const held: Route[] = [];
      await page.route(`**${recoverPath}`, (route) => {
        held.push(route);
      });
      // From the settings of a Builder, with the words beside the pictures, in both languages.
      await openWithList(page, listOf(entries));
      for (const [at, language] of (["id", "en"] as const).entries()) {
        await openSettings(page, at, language, "builder");
        await openEntry(page, language);
        await fits(`settings ${language}, nothing entered`);
        await expect(send(language)).toHaveText(names.send[language]);
        await tapKeys(page, "WMWMWM");
        for (const [name, fault] of [
          ["at work, then lost", { status: 500, body: "" }],
          ["did not work", { status: 404, json: { error: { code: "recovery_failed" } } }],
          [
            "resting",
            {
              status: 429,
              headers: { "Retry-After": "600" },
              json: { error: { code: "recovery_blocked" } },
            },
          ],
        ] as const) {
          await send(language).click();
          await expect.poll(() => held.length).toBe(1);
          await expect(send(language).locator("img")).toHaveCount(2);
          expect(await sendLine(language)).toBe("dashed");
          await fits(`${language}, at work`);
          await held.pop()?.fulfill(fault);
          await expect(message(page)).not.toBeEmpty();
          await fits(`${language}, ${name}`);
        }
        await expect(send(language).locator("img")).toHaveCount(2);
        // Away to the start screen for the next player. The wait is still on.
        await control(page, "home", language).click();
        await page.reload();
      }
      // A switch is not part of code entry.
      await openEntry(page, "en");
      await expect(switchTo(page, "id")).toHaveCount(0);
    });
  });
}

for (const [size, width, height] of sizes) {
  test.describe(() => {
    test.use({ viewport: { width, height } });

    test(`code entry: the second one of two quick taps on 'enter code' or on 'send' sends nothing more: ${size}`, async ({
      page,
      server,
      recorder,
    }) => {
      const [mine, theirs] = (await made(server, "id", "id")) as [Entry, Entry];
      const middle = async (name: PictureName) => {
        const box = await control(page, name).boundingBox();
        if (box === null) {
          throw new Error("It is not on the page.");
        }
        return [box.x + box.width / 2, box.y + box.height / 2] as const;
      };
      const entered = () =>
        page.evaluate(
          () =>
            [...document.querySelectorAll("main ol > li")].filter((one) => one.textContent !== "")
              .length,
        );
      // From a first visit, from a start screen with a player, and from the settings.
      for (const from of ["first visit", "start", "settings"]) {
        if (from === "start") {
          await openWithList(page, listOf([mine]));
        } else if (from === "settings") {
          await openSettings(page, 0);
        } else {
          await page.goto("/");
        }
        await page.mouse.dblclick(...(await middle("enterCode")));
        await expect(control(page, "send")).toHaveAttribute("aria-disabled", "true");
        await waitForAdding(page);
        // At the worst the second tap has entered one character, which "erase" takes away.
        expect(await entered(), from).toBeLessThanOrEqual(1);
        expect(changing(recorder), from).toBe(0);
        await control(page, "back").click();
        if (from === "settings") {
          await control(page, "home").click();
        }
      }
      await openEntry(page);
      await typeCode(page, theirs.profile.code);
      const send = await middle("send");
      await page.mouse.dblclick(...send);
      for (const pathway of pathways) {
        await expect(choice(page, pathway)).toBeVisible();
      }
      // A second tap that comes only when the recovered player is open finds no control there.
      await page.mouse.click(...send);
      await waitForAdding(page);
      // Still the choice: the way back and the two pathways.
      await expect(page.getByRole("button")).toHaveCount(1 + pathways.length);
      expect(sent(recorder)).toBe(1);
      expect(await countStored(page)).toBe(2);
    });
  });
}
