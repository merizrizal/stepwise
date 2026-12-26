// Answers that come after the child has gone on, and waits for a lock that another tab holds, on
// the build in Chrome with a real Stepwise server (WR-C8, WR-P5, WR-K4).
//
// Every answer here is the server's own; none is replaced. It is kept back after the server has
// done the work, and let go when another player is open, or the same one on another screen. A test
// waits until the app has read it before it looks at the screen, so that it cannot pass because the
// answer had not come yet.
//
// The IDs and codes here are real ones of temporary databases. A failed assertion prints both
// sides, and Playwright writes the page of a failed test into a file. So a test gives only numbers,
// names of what differs and yes or no to expect(), a real code is typed without a locator, and
// every page is emptied before a test ends.
//
// Not proven here: other browsers and devices.

import type { BrowserContext, Page } from "@playwright/test";
import type { Language } from "../src/keys.ts";
import { addLockName, writeLockName } from "../src/storage/locks.ts";
import { avatarName, nicknameWord } from "../src/text.ts";
import { type PictureName, translations } from "../src/translations.ts";
import { placesHold, typeCode, useCode } from "./support/codes.ts";
import {
  type Held,
  holdAnswers,
  holdElsewhere,
  silenceReadings,
  untilRead,
  watchAnswers,
} from "./support/held.ts";
import { numberedLevels, writeTree } from "./support/levels.ts";
import {
  listOf,
  type MadeProfile,
  makeProfiles,
  openWithList,
  storedList,
} from "./support/profiles.ts";
import { countRows } from "./support/rows.ts";
import { test as base, expect, type StepwiseServer, startServer } from "./support/server.ts";
import type { Recorder } from "./support/test.ts";
import { afterWrites, lockState, storedIds } from "./support/two-pages.ts";

const players = "/api/v1/players";
const me = `${players}/me`;
const levelList = "/api/v1/pathways/explorer/levels";
const newCode = `${me}/recovery-code`;
const recoverPath = `${players}/recover`;
const {
  pictures: names,
  pathways: words,
  languages: ownNames,
  errors,
  explanations,
  map: mapWords,
  settings: settingsWords,
  codes: codeWords,
} = translations;
const ages = { explorer: "6–9", builder: "9–12" } as const;

// A map with a locked level, whose tap leaves a message on the screen.
const test = base.extend({
  server: async ({ place }, use) => {
    const levels = writeTree({ explorer: numberedLevels("explorer", 3) });
    const server = await startServer(place, { levels });
    await use(server);
    await server.stop();
  },
});

// The pages whose time was stopped. It has to run again for a page to answer at the end.
const stopped = new WeakSet<BrowserContext>();

test.afterEach(async ({ context, recorder }) => {
  if (stopped.has(context)) {
    await context.clock.resume();
  }
  // What the pages have to report comes first.
  await recorder.findings();
  await Promise.all(context.pages().map((page) => page.goto("about:blank")));
});

const control = (page: Page, name: PictureName, language: Language = "id") =>
  page.getByRole("button", { name: names[name][language], exact: true });
const choice = (page: Page, language: Language = "id") =>
  page.getByRole("button", { name: `${words.explorer[language]}, ${ages.explorer}`, exact: true });
const switchTo = (page: Page, language: Language) =>
  page.getByRole("button", { name: ownNames[language].id, exact: true });
// Only for the start screen: the places of code entry are list items too.
const cards = (page: Page) => page.getByRole("listitem");
const card = (page: Page, at: number) => cards(page).nth(at).getByRole("button").first();
// Only the map has a numbered list of controls.
const levels = (page: Page) => page.locator("ol").getByRole("button");
const message = (page: Page) => page.getByRole("status").nth(1);
const waiting = (page: Page, language: Language = "id") =>
  page.getByRole("status").getByRole("img", { name: names.waiting[language], exact: true });

const count = (recorder: Recorder, method: string, path: string) =>
  recorder.sent(method, path).length;
const countChanging = ({ requests }: Recorder) =>
  requests.filter(({ method }) => method !== "GET").length;
// In any value of the storage, a copy included. Yes or no.
const isKept = (page: Page, profile: Pick<MadeProfile, "id">) =>
  page.evaluate(
    (id) => Object.values(window.localStorage).some((value) => value.includes(id)),
    profile.id(),
  );
const holds = (page: Page, code: () => string) =>
  page.evaluate((text) => document.documentElement.outerHTML.includes(text), code());

async function marked(page: Page, at: number, language: Language = "id"): Promise<void> {
  const end = new RegExp(`${names.notFound[language]}, ${names.removeCard[language]}$`);
  await expect(card(page, at)).toHaveAccessibleName(end);
}

// The card at this place shows this avatar and nickname.
async function expectCard(
  page: Page,
  at: number,
  { avatar, nickname }: Pick<MadeProfile, "avatar" | "nickname">,
  language: Language,
): Promise<void> {
  const whose = `${avatarName(avatar, language)}, ${nicknameWord(nickname, language)}, `;
  await expect(card(page, at)).toHaveAccessibleName(new RegExp(`^${whose}`));
}

async function deleteOnServer({ origin }: StepwiseServer, profile: MadeProfile): Promise<void> {
  const { status } = await fetch(`${origin}${me}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${profile.id()}` },
  });
  expect(status).toBe(204);
}

async function savedLanguage({ origin }: StepwiseServer, profile: MadeProfile): Promise<unknown> {
  const answer = await fetch(`${origin}${me}`, {
    headers: { Authorization: `Bearer ${profile.id()}` },
  });
  return (await answer.json()).language;
}

// From the start screen to the settings of the player at this place.
async function openSettings(page: Page, at: number, language: Language): Promise<void> {
  await card(page, at).click();
  await choice(page, language).click();
  await control(page, "settings", language).click();
  await expect(control(page, "showCode", language)).toBeVisible();
}

// The map of the player at this place, with the message of a locked level on it.
async function openMapWithMessage(page: Page, at: number, language: Language): Promise<void> {
  await card(page, at).click();
  await choice(page, language).click();
  await levels(page).nth(1).click();
  await expect(message(page)).toHaveText(mapWords.locked[language]);
}

// What the open screen shows, without the sign of a running call: its words, its controls and
// pictures, its message, the language and the address. The frame of a screen is made anew for every
// visit, so a mark on it tells whether the visit is still the same one. The first call remembers;
// each later one gives the names of what differs, and no value.
function look(page: Page, isFirst: boolean): Promise<string[]> {
  return page.evaluate((first) => {
    const main = document.querySelector("main") as HTMLElement;
    const all = (selector: string) => [...main.querySelectorAll(selector)];
    const now: Record<string, unknown> = {
      words: main.textContent,
      controls: all("button")
        .map((one) => `${one.getAttribute("aria-label")} ${one.getAttribute("aria-pressed")}`)
        .join("; "),
      pictures: all("img:not([src*='/waiting-'])")
        .map((one) => `${one.getAttribute("src")} ${one.getAttribute("alt")}`)
        .join("; "),
      message: document.querySelectorAll("output")[1]?.textContent,
      language: document.documentElement.lang,
      "language of the device": window.localStorage.getItem("stepwise.language"),
      address: window.location.href,
      history: window.history.length,
    };
    if (first) {
      Reflect.set(window, "screenSeen", now);
      Reflect.set(main, "isSeen", true);
      return [];
    }
    const before = Reflect.get(window, "screenSeen");
    return [
      ...(Reflect.get(main, "isSeen") === true ? [] : ["another visit"]),
      ...Object.keys(now).filter((key) => now[key] !== before[key]),
    ];
  }, isFirst);
}

interface Parts {
  readonly page: Page;
  readonly server: StepwiseServer;
  readonly recorder: Recorder;
  readonly made: readonly MadeProfile[];
}

interface LateAnswer {
  readonly what: string;
  readonly result: string;
  // The languages of the players that the server has. The first two are stored in the browser.
  readonly languages: readonly Language[];
  // Makes the call, and keeps its answer back after the server has done the work.
  ask(parts: Parts): Promise<Held>;
  // Goes to the other player, the second stored one, and gives its language.
  open(parts: Parts): Promise<Language>;
  // Lets the answer go and ends when the app has handled it.
  letGo(parts: Parts, held: Held): Promise<void>;
  // What WR-C8 says has happened by now.
  check(parts: Parts, held: Held): Promise<void>;
}

const lateAnswers: readonly LateAnswer[] = [
  {
    what: "a 401 for the levels of a player",
    result: "marks the card of that player only",
    languages: ["id", "en"],
    async ask({ page, server, made }) {
      const [gone] = made as [MadeProfile];
      await card(page, 0).click();
      await expect(choice(page)).toBeVisible();
      await deleteOnServer(server, gone);
      const held = await holdAnswers(page, levelList, "GET", gone);
      await silenceReadings(page, gone);
      await choice(page).click();
      await expect.poll(() => held.count()).toBe(1);
      await control(page, "home").click();
      return held;
    },
    async open({ page }) {
      await openMapWithMessage(page, 1, "en");
      return "en";
    },
    async letGo({ page }, held) {
      await held.release();
      await untilRead(page, `GET ${levelList} 401`);
    },
    async check({ page, server, recorder, made }) {
      const [gone, other] = made as [MadeProfile, MadeProfile];
      await control(page, "home", "en").click();
      await marked(page, 0, "en");
      await expect(card(page, 1)).not.toHaveAccessibleName(new RegExp(names.notFound.en));
      await expect(cards(page)).toHaveCount(2);
      // A card that the server does not know stays until the child takes it away (WR-P5).
      const wanted = listOf([
        { profile: gone, pathway: "explorer" },
        { profile: other, pathway: "explorer" },
      ]);
      expect((await storedList(page)) === wanted).toBe(true);
      expect(countChanging(recorder)).toBe(0);
      expect(countRows(server).players).toBe(1);
    },
  },
  {
    what: "the answer of a creation",
    result: "the new player is stored and has its card",
    languages: ["id", "en"],
    async ask({ page }) {
      const held = await holdAnswers(page, players, "POST");
      await control(page, "newPlayer").click();
      await expect.poll(() => held.count()).toBe(1);
      return held;
    },
    async open({ page }) {
      await openMapWithMessage(page, 1, "en");
      return "en";
    },
    async letGo({ page }, held) {
      await held.release();
      await untilRead(page, `POST ${players} 201`);
      await expect.poll(async () => (await storedIds(page)).length).toBe(3);
      await afterWrites(page);
    },
    async check({ page, server, recorder }, held) {
      const [made] = held.bodies as [
        { player_id: string; nickname: MadeProfile["nickname"]; avatar: MadeProfile["avatar"] },
      ];
      expect((await storedIds(page))[2] === made.player_id).toBe(true);
      await control(page, "home", "en").click();
      await expect(cards(page)).toHaveCount(3);
      await expectCard(page, 2, made, "en");
      expect(count(recorder, "POST", players)).toBe(1);
      expect(countChanging(recorder)).toBe(1);
      // Two that the test made, and the one of this creation.
      expect(countRows(server).players).toBe(3);
    },
  },
  {
    what: "the answer of a recovery",
    result: "the recovered player is stored and has its card",
    languages: ["id", "en", "en"],
    async ask({ page, made }) {
      const [, , away] = made as [MadeProfile, MadeProfile, MadeProfile];
      await control(page, "enterCode").click();
      await typeCode(page, away.code);
      const held = await holdAnswers(page, recoverPath, "POST");
      await control(page, "send").click();
      await expect.poll(() => held.count()).toBe(1);
      await control(page, "back").click();
      return held;
    },
    // Code entry, from the settings of the other player, with two characters of its own.
    async open({ page }) {
      await openSettings(page, 1, "en");
      await control(page, "enterCode", "en").click();
      await typeCode(page, () => "AB");
      await expect(waiting(page, "en")).toBeVisible();
      return "en";
    },
    async letGo({ page }, held) {
      await held.release();
      await untilRead(page, `POST ${recoverPath} 200`);
      await expect.poll(async () => (await storedIds(page)).length).toBe(3);
      await afterWrites(page);
      // The call has ended, and the sign of it is gone.
      await expect(waiting(page, "en")).toHaveCount(0);
    },
    async check({ page, server, recorder, made }) {
      const [, , away] = made as [MadeProfile, MadeProfile, MadeProfile];
      expect(await placesHold(page, () => "AB")).toBe(true);
      expect((await storedIds(page))[2] === away.id()).toBe(true);
      await control(page, "back", "en").click();
      await control(page, "home", "en").click();
      await expect(cards(page)).toHaveCount(3);
      await expectCard(page, 2, away, "en");
      expect(count(recorder, "POST", recoverPath)).toBe(1);
      expect(countChanging(recorder)).toBe(1);
      expect(countRows(server).players).toBe(3);
      expect((await useCode(server, away.code)).status).toBe(404);
    },
  },
  {
    what: "a new recovery code",
    result: "the code is dropped, and only the settings of its own player say so",
    languages: ["id", "en"],
    async ask({ page, made }) {
      const [first] = made as [MadeProfile];
      await openSettings(page, 0, "id");
      await control(page, "showCode").click();
      const held = await holdAnswers(page, newCode, "POST", first);
      await control(page, "confirm").click();
      await expect.poll(() => held.count()).toBe(1);
      await control(page, "back").click();
      await control(page, "home").click();
      return held;
    },
    // The same screen as the one that asked, of the other player.
    async open({ page }) {
      await openSettings(page, 1, "en");
      await control(page, "showCode", "en").click();
      await expect(control(page, "confirm", "en")).toBeVisible();
      return "en";
    },
    async letGo({ page }, held) {
      await held.release();
      await untilRead(page, `POST ${newCode} 200`);
    },
    async check({ page, server, recorder, made }, held) {
      const [first] = made as [MadeProfile];
      const code = () => String(held.bodies[0]?.recovery_code);
      expect(await holds(page, code)).toBe(false);
      await control(page, "back", "en").click();
      await expect(control(page, "showCode", "en")).toBeVisible();
      for (const text of [codeWords.notShown.en, codeWords.lost.en]) {
        await expect(page.getByText(text, { exact: true })).toHaveCount(0);
      }
      await control(page, "home", "en").click();
      await openSettings(page, 0, "id");
      await expect(page.getByText(codeWords.notShown.id, { exact: true })).toBeVisible();
      expect(await holds(page, code)).toBe(false);
      expect(count(recorder, "POST", newCode)).toBe(1);
      expect(countChanging(recorder)).toBe(1);
      // The server has made it, so the notice says what is so.
      expect((await useCode(server, code)).isFor(first)).toBe(true);
    },
  },
  {
    what: "the answer of a deletion",
    result: "the ID of that player is taken out",
    languages: ["id", "en"],
    async ask({ page, made }) {
      const [gone] = made as [MadeProfile];
      await openSettings(page, 0, "id");
      await control(page, "deletePlayer").click();
      const held = await holdAnswers(page, me, "DELETE", gone);
      await silenceReadings(page, gone);
      await control(page, "confirm").click();
      await expect.poll(() => held.count()).toBe(1);
      await control(page, "back").click();
      await control(page, "home").click();
      return held;
    },
    // The same question as the one that was confirmed, about the other player.
    async open({ page }) {
      await openSettings(page, 1, "en");
      await control(page, "deletePlayer", "en").click();
      await expect(control(page, "confirm", "en")).toBeVisible();
      return "en";
    },
    async letGo({ page, made }, held) {
      const [gone] = made as [MadeProfile];
      await held.release();
      await untilRead(page, `DELETE ${me} 204`);
      await expect.poll(() => isKept(page, gone)).toBe(false);
      await afterWrites(page);
    },
    async check({ page, server, recorder, made }) {
      const [gone, other] = made as [MadeProfile, MadeProfile];
      expect(await isKept(page, gone)).toBe(false);
      const wanted = listOf([{ profile: other, mark: 2, pathway: "explorer" }]);
      expect((await storedList(page)) === wanted).toBe(true);
      await control(page, "back", "en").click();
      await control(page, "home", "en").click();
      await expect(cards(page)).toHaveCount(1);
      await expectCard(page, 0, other, "en");
      expect(count(recorder, "DELETE", me)).toBe(1);
      expect(countChanging(recorder)).toBe(1);
      expect(countRows(server).players).toBe(1);
    },
  },
  {
    what: "the answer of a language save",
    result: "the choice that was kept meanwhile is sent for its own player",
    // Both in Indonesian, so that the English of the late answer would be seen here.
    languages: ["id", "id"],
    async ask({ page, made }) {
      const [first] = made as [MadeProfile];
      await openSettings(page, 0, "id");
      const held = await holdAnswers(page, me, "PATCH", first);
      await switchTo(page, "en").click();
      await expect.poll(() => held.count()).toBe(1);
      // Kept, and sent only when the save before it has ended (WR-L6).
      await switchTo(page, "id").click();
      await control(page, "home").click();
      return held;
    },
    async open({ page }) {
      await openSettings(page, 1, "id");
      return "id";
    },
    async letGo({ page }, held) {
      await held.release();
      await untilRead(page, `PATCH ${me} 200`);
      // The kept choice is on its way for the first player, and its answer is kept back too.
      await expect.poll(() => held.count()).toBe(1);
      // Before the second answer, which could undo what the first one had done.
      expect(await look(page, false)).toEqual([]);
      await held.release();
      await untilRead(page, `PATCH ${me} 200`, 2);
    },
    async check({ page, server, recorder, made }) {
      const [first, other] = made as [MadeProfile, MadeProfile];
      expect(recorder.sent("PATCH", me)).toEqual(['{"language":"en"}', '{"language":"id"}']);
      expect(countChanging(recorder)).toBe(2);
      expect(await savedLanguage(server, first)).toBe("id");
      expect(await savedLanguage(server, other)).toBe("id");
      await expect(page.getByText(settingsWords.languageNotSaved.id)).toHaveCount(0);
      await control(page, "home").click();
      await expect(cards(page)).toHaveCount(2);
    },
  },
];

for (const one of lateAnswers) {
  test(`late answers: ${one.what} that comes when another player is open leaves that screen, its language and its message as they are, and ${one.result}`, async ({
    page,
    server,
    recorder,
  }) => {
    const made = await makeProfiles(server, ...one.languages);
    const parts: Parts = { page, server, recorder, made };
    await watchAnswers(page);
    const [first, second] = made as [MadeProfile, MadeProfile];
    await openWithList(page, listOf([{ profile: first }, { profile: second }]));

    const held = await one.ask(parts);
    const language = await one.open(parts);
    await expect(page.locator("html")).toHaveAttribute("lang", language);
    await look(page, true);
    await one.letGo(parts, held);
    expect(await look(page, false)).toEqual([]);
    await one.check(parts, held);
    // The same look tells another screen.
    expect(await look(page, false)).not.toEqual([]);
  });
}

test("late answers: a 401 for the levels that comes when the same player is open on another screen leads to the start screen, with the card marked and nothing taken away", async ({
  page,
  server,
  recorder,
}) => {
  const made = await makeProfiles(server, "id", "en");
  const [gone, other] = made as [MadeProfile, MadeProfile];
  await watchAnswers(page);
  const list = listOf([{ profile: gone }, { profile: other }]);
  await openWithList(page, list);
  await card(page, 0).click();
  await expect(choice(page)).toBeVisible();
  await deleteOnServer(server, gone);
  const held = await holdAnswers(page, levelList, "GET", gone);
  await silenceReadings(page, gone);
  await choice(page).click();
  await expect.poll(() => held.count()).toBe(1);
  await control(page, "settings").click();
  await expect(control(page, "showCode")).toBeVisible();

  await held.release();
  await untilRead(page, `GET ${levelList} 401`);
  await expect(control(page, "newPlayer")).toBeVisible();
  await expect(cards(page)).toHaveCount(2);
  await marked(page, 0);
  await expect(card(page, 1)).not.toHaveAccessibleName(new RegExp(names.notFound.id));
  const wanted = listOf([{ profile: gone, pathway: "explorer" }, { profile: other }]);
  expect((await storedList(page)) === wanted).toBe(true);
  expect(countChanging(recorder)).toBe(0);
});

test("late answers: the answer of a deletion that comes when the same player is open on another screen leads to the start screen, without that player", async ({
  page,
  server,
  recorder,
}) => {
  const made = await makeProfiles(server, "id", "en");
  const [gone, other] = made as [MadeProfile, MadeProfile];
  await watchAnswers(page);
  await openWithList(page, listOf([{ profile: gone }, { profile: other }]));
  await openSettings(page, 0, "id");
  await control(page, "deletePlayer").click();
  const held = await holdAnswers(page, me, "DELETE", gone);
  await control(page, "confirm").click();
  await expect.poll(() => held.count()).toBe(1);
  // A screen that asks the server nothing, so only the late answer can move the child.
  await control(page, "back").click();
  await control(page, "showCode").click();
  await expect(control(page, "confirm")).toBeVisible();
  expect(await isKept(page, gone)).toBe(true);

  await held.release();
  await untilRead(page, `DELETE ${me} 204`);
  await expect(control(page, "newPlayer")).toBeVisible();
  await expect(cards(page)).toHaveCount(1);
  await expectCard(page, 0, other, "id");
  expect(await isKept(page, gone)).toBe(false);
  expect(count(recorder, "DELETE", me)).toBe(1);
  expect(countChanging(recorder)).toBe(1);
  expect(countRows(server).players).toBe(1);
});

// From now on time passes only when the test says so, so the limit of a wait is met to the
// millisecond. The clock has to be replaced before the page is opened.
async function stopClock(page: Page): Promise<void> {
  await page.clock.pauseAt(Date.now() + 10_000);
  stopped.add(page.context());
}

// The limit of the wait for the add lock (WR-C8).
const addLockLimit = 30_000;

for (const call of ["a creation", "a recovery"] as const) {
  const path = call === "a creation" ? players : recoverPath;

  // Makes the tap that asks for the lock, from the start screen.
  async function tap(page: Page, away: MadeProfile) {
    if (call === "a creation") {
      const button = control(page, "newPlayer");
      await button.click();
      return button;
    }
    await control(page, "enterCode").click();
    await typeCode(page, away.code);
    const button = control(page, "send");
    await button.click();
    return button;
  }

  test(`late answers: while another tab holds the add lock ${call} shows that it waits, gives up after 30 s with 'later' and no call, and the next tap works`, async ({
    page,
    server,
    recorder,
  }) => {
    await page.clock.install();
    const made = await makeProfiles(server, "id", "id");
    const [first, away] = made as [MadeProfile, MadeProfile];
    await openWithList(page, listOf([{ profile: first }]));
    await expect(cards(page)).toHaveCount(1);
    await stopClock(page);
    const release = await holdElsewhere(page, addLockName);

    const button = await tap(page, away);
    await expect.poll(async () => (await lockState(page, addLockName)).pending).toBe(1);
    await expect(waiting(page)).toBeVisible();
    await expect(button).toHaveAttribute("aria-disabled", "true");
    await page.clock.fastForward(addLockLimit - 1);
    expect((await lockState(page, addLockName)).pending).toBe(1);
    await expect(waiting(page)).toBeVisible();
    await expect(message(page)).toBeEmpty();

    await page.clock.fastForward(1);
    await expect(message(page)).toHaveText(errors.rateLimited.id);
    await expect(waiting(page)).toHaveCount(0);
    await expect(button).toHaveAttribute("aria-disabled", "false");
    expect((await lockState(page, addLockName)).pending).toBe(0);
    // The wait is over, so a lock that comes free starts nothing.
    await release();
    await page.clock.fastForward(addLockLimit);
    expect(count(recorder, "POST", path)).toBe(0);
    expect(countRows(server).players).toBe(2);
    if (call === "a recovery") {
      expect(await placesHold(page, away.code)).toBe(true);
    }

    await button.click();
    await expect(choice(page)).toBeVisible();
    expect(count(recorder, "POST", path)).toBe(1);
    expect((await storedIds(page)).length).toBe(2);
    expect(countRows(server).players).toBe(call === "a creation" ? 3 : 2);
  });

  test(`late answers: whoever leaves while ${call} waits for the add lock that another tab holds ends the wait, and no call is made`, async ({
    page,
    server,
    recorder,
  }) => {
    const made = await makeProfiles(server, "id", "id");
    const [first, away] = made as [MadeProfile, MadeProfile];
    const list = listOf([{ profile: first }]);
    await openWithList(page, list);
    const release = await holdElsewhere(page, addLockName);

    await tap(page, away);
    await expect.poll(async () => (await lockState(page, addLockName)).pending).toBe(1);
    await expect(waiting(page)).toBeVisible();
    // From code entry by its way back, and from the start screen by opening a player.
    const [leave, there] =
      call === "a recovery"
        ? [control(page, "back"), control(page, "newPlayer")]
        : [card(page, 0), choice(page)];
    await leave.click();
    await expect(there).toBeVisible();
    // Ended by leaving, long before the 30 s.
    await expect.poll(async () => (await lockState(page, addLockName)).pending).toBe(0);
    await expect(waiting(page)).toHaveCount(0);
    await release();
    await expect.poll(async () => (await lockState(page, addLockName)).held).toBe(0);
    await expect(message(page)).toBeEmpty();
    await expect(there).toBeVisible();
    expect(countChanging(recorder)).toBe(0);
    expect((await storedList(page)) === list).toBe(true);
    expect(countRows(server).players).toBe(2);
    if (call === "a recovery") {
      expect((await useCode(server, away.code)).isFor(away)).toBe(true);
    }
  });
}

test("late answers: while another tab holds the write lock for more than 5 s after a creation the new player is called not saved, and the next try stores it without a second creation", async ({
  page,
  server,
  recorder,
}) => {
  await page.clock.install();
  const made = await makeProfiles(server, "id");
  const [first] = made as [MadeProfile];
  await openWithList(page, listOf([{ profile: first }]));
  await expect(cards(page)).toHaveCount(1);
  await stopClock(page);
  const held = await holdAnswers(page, players, "POST");
  await control(page, "newPlayer").click();
  await expect.poll(() => held.count()).toBe(1);
  // Only now, because the look at the storage before the call needs the lock as well.
  const release = await holdElsewhere(page, writeLockName);
  await held.release();
  await expect.poll(async () => (await lockState(page, writeLockName)).pending).toBe(1);
  await expect(waiting(page)).toBeVisible();
  await page.clock.fastForward(4_999);
  expect((await lockState(page, writeLockName)).pending).toBe(1);
  await expect(waiting(page)).toBeVisible();
  await expect(page.getByText(explanations.notSaved.id, { exact: true })).toHaveCount(0);

  await page.clock.fastForward(1);
  await expect(page.getByText(explanations.notSaved.id, { exact: true })).toBeVisible();
  const isNew = async () =>
    (await storedIds(page)).includes(String((held.bodies[0] as { player_id: string }).player_id));
  expect(await isNew()).toBe(false);
  expect(countRows(server).players).toBe(2);
  await release();
  await control(page, "tryAgain").click();
  await expect(choice(page)).toBeVisible();
  expect(await isNew()).toBe(true);
  expect((await storedIds(page)).length).toBe(2);
  expect(count(recorder, "POST", players)).toBe(1);
  expect(countChanging(recorder)).toBe(1);
  expect(countRows(server).players).toBe(2);
});
