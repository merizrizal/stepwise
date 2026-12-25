// Deleting a player on the build in Chrome, with a real Stepwise server: the question, the one
// call, what each end shows, what is left in the browser and in the database, and the refused
// actions of a full browser that work again after it.
//
// Whether a player is gone is always asked from the real server and its database by the test
// itself. Where an answer is not the server's own, the name of the test says "replaced"; a
// delayed one is its own.
//
// The IDs and codes here are real ones of temporary databases. A failed assertion prints both
// sides, and Playwright writes the page of a failed test into a file. So no test gives an ID,
// a code or a stored text with an ID to expect(), a real code is typed without a locator, and
// every page is emptied before a test ends.
//
// Not proven here: other browsers and devices, a real return from the browser's page cache,
// two tabs, a storage that fails, and that a child understands the question.

import type { Locator, Page, Route } from "@playwright/test";
import { type Language, languages, type Pathway, pathways } from "../src/keys.ts";
import { avatarName, nicknameWord } from "../src/text.ts";
import { type PictureName, type Text, translations } from "../src/translations.ts";
import { recoverPath, typeCode, useCode } from "./support/codes.ts";
import { listLevels, numberedLevels, solveLevel, writeTree } from "./support/levels.ts";
import {
  listOf,
  type MadeProfile,
  makeProfiles,
  openWithList,
  storedList,
} from "./support/profiles.ts";
import { countRows, isIdInRows } from "./support/rows.ts";
import { expect, type StepwiseServer, startServer, test } from "./support/server.ts";
import type { Recorder } from "./support/test.ts";

const players = "/api/v1/players";
const me = `${players}/me`;
const {
  pictures: names,
  pathways: words,
  languages: ownNames,
  cards: cardTexts,
  deletion: texts,
  explanations,
} = translations;
const ages = { explorer: "6–9", builder: "9–12" } as const;
const sizes = [
  ["tablet upright", 800, 1280],
  ["tablet across", 1280, 800],
  ["laptop", 1366, 768],
] as const;

test.afterEach(async ({ context, recorder }) => {
  // What the pages have to report comes first.
  await recorder.findings();
  await Promise.all(context.pages().map((page) => page.goto("about:blank")));
});

const control = (page: Page, name: PictureName, language: Language = "id") =>
  page.getByRole("button", { name: names[name][language], exact: true });
const choice = (page: Page, pathway: Pathway, language: Language = "id") =>
  page.getByRole("button", { name: `${words[pathway][language]}, ${ages[pathway]}`, exact: true });
const switchTo = (page: Page, language: Language) =>
  page.getByRole("button", { name: ownNames[language].id, exact: true });
// Only for the start screen: the places of code entry are list items too.
const cards = (page: Page) => page.getByRole("listitem");
const card = (page: Page, at: number) => cards(page).nth(at).getByRole("button").first();
const waiting = (page: Page, language: Language = "id") =>
  page.getByRole("status").getByRole("img", { name: names.waiting[language], exact: true });
const message = (page: Page) => page.getByRole("status").nth(1);
const drawing = (page: Page, file: string) => page.locator(`main img[src*='/${file}-']`);
const full = (page: Page) => page.getByText(explanations.full.id, { exact: true });

type Entry = { readonly profile: MadeProfile };

async function made(server: StepwiseServer, ...wanted: Language[]): Promise<Entry[]> {
  return (await makeProfiles(server, ...wanted)).map((profile) => ({ profile }));
}

const onlyOne = async (server: StepwiseServer, language: Language = "id") =>
  (await made(server, language))[0] as Entry;

// The calls that delete. Each has no body.
const deletions = (recorder: Recorder) => recorder.sent("DELETE", me).length;
const changing = ({ requests }: Recorder) =>
  requests.filter(({ method }) => method !== "GET").length;

const isStored = async (page: Page, profile: Pick<MadeProfile, "id">) =>
  (await storedList(page))?.includes(profile.id()) ?? false;
// In any value of the storage, a copy included. Yes or no.
const isKept = (page: Page, profile: Pick<MadeProfile, "id">) =>
  page.evaluate(
    (id) => Object.values(window.localStorage).some((value) => value.includes(id)),
    profile.id(),
  );
const deviceLanguage = (page: Page) =>
  page.evaluate(() => window.localStorage.getItem("stepwise.language"));

async function openSettings(
  page: Page,
  at: number,
  language: Language = "id",
  pathway: Pathway = "explorer",
): Promise<void> {
  await card(page, at).click();
  await choice(page, pathway, language).click();
  await control(page, "settings", language).click();
  await expect(control(page, "deletePlayer", language)).toBeVisible();
}

// The two pictures, the control that confirms and the way back, and no other control. For
// Explorer the pictures say it to a screen reader, for Builder the words stand below them.
async function expectQuestion(
  page: Page,
  language: Language = "id",
  pathway: Pathway = "explorer",
): Promise<void> {
  const hasWords = pathway === "builder";
  for (const [file, name] of [
    ["delete-player", "deletePlayer"],
    ["progress-lost", "progressLost"],
  ] as const) {
    await expect(drawing(page, file)).toBeVisible();
    await expect(drawing(page, file)).toHaveAttribute("alt", hasWords ? "" : names[name][language]);
  }
  const question = page.getByText(texts.question[language], { exact: true });
  await expect(question).toHaveCount(hasWords ? 1 : 0);
  const confirm = control(page, "confirm", language);
  await expect(confirm).toHaveText(hasWords ? names.confirm[language] : "");
  await expect(confirm.locator("img")).toHaveCount(1);
  await expect(confirm).toHaveAttribute("aria-disabled", "false");
  await expect(page.getByRole("button")).toHaveCount(2);
}

async function openQuestion(
  page: Page,
  at: number,
  language: Language = "id",
  pathway: Pathway = "explorer",
): Promise<void> {
  await openSettings(page, at, language, pathway);
  await control(page, "deletePlayer", language).click();
  await expectQuestion(page, language, pathway);
}

async function expectMessage(
  page: Page,
  text: Text,
  picture: string,
  language: Language = "id",
): Promise<void> {
  await expect(message(page)).toHaveText(text[language]);
  await expect(message(page).locator("img")).toHaveAttribute("src", new RegExp(`/${picture}-`));
}

// Every delete goes to the handler; the other calls of this address go on.
const onDelete = (page: Page, handler: (route: Route) => unknown) =>
  page.route(`**${me}`, (route) =>
    route.request().method() === "DELETE" ? handler(route) : route.fallback(),
  );
const answerToDelete = (page: Page) =>
  page.waitForResponse(
    (one) => one.request().method() === "DELETE" && new URL(one.url()).pathname === me,
  );

async function deleteOnServer({ origin }: StepwiseServer, profile: MadeProfile): Promise<void> {
  const answer = await fetch(`${origin}${me}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${profile.id()}` },
  });
  expect(answer.status).toBe(204);
}

// What the server says to a reading of this player.
async function statusOf({ origin }: StepwiseServer, profile: MadeProfile): Promise<number> {
  const answer = await fetch(`${origin}${me}`, {
    headers: { Authorization: `Bearer ${profile.id()}` },
  });
  await answer.arrayBuffer();
  return answer.status;
}

// A return as from the page cache of the browser.
const leaveAndReturn = (page: Page) =>
  page.evaluate(() => {
    window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
  });

const boxOf = async (locator: Locator) => {
  const box = await locator.boundingBox();
  if (box === null) {
    throw new Error("It is not on the page.");
  }
  return box;
};
type Box = Awaited<ReturnType<typeof boxOf>>;
const isApart = (one: Box, other: Box) =>
  one.x + one.width <= other.x ||
  other.x + other.width <= one.x ||
  one.y + one.height <= other.y ||
  other.y + other.height <= one.y;
const middleOf = ({ x, y, width, height }: Box) => [x + width / 2, y + height / 2] as const;

for (const way of ["mouse", "touch", "keyboard"] as const) {
  test.describe(() => {
    test.use({ hasTouch: way === "touch" });

    test(`delete: nothing is sent before the confirming tap, not by the question, its way back, a long wait, a return or a reload; then one tap deletes, after a question with two pictures, which have names for Explorer and words as well for Builder: by ${way}`, async ({
      page,
      server,
      recorder,
    }) => {
      await page.clock.install();
      const entries = await made(server, "id", "en");
      await openWithList(page, listOf(entries));
      const tap = (target: Locator) =>
        way === "mouse" ? target.click() : way === "touch" ? target.tap() : target.press("Enter");
      const expectNothingSent = async () => {
        expect(changing(recorder)).toBe(0);
        expect(countRows(server)).toEqual({ players: 2, progress: 0 });
      };

      await openSettings(page, 0);
      await tap(control(page, "deletePlayer"));
      await expectQuestion(page);
      await tap(control(page, "back"));
      await expect(control(page, "deletePlayer")).toBeVisible();
      await tap(control(page, "deletePlayer"));
      await expectQuestion(page);
      if (way === "keyboard") {
        // From the new screen the way back comes first, then the control that confirms.
        for (const next of [control(page, "back"), control(page, "confirm")]) {
          await page.keyboard.press("Tab");
          await expect(next).toBeFocused();
        }
      }
      await page.clock.fastForward("10:00");
      await leaveAndReturn(page);
      await expectQuestion(page);
      await expectNothingSent();
      await page.reload();
      await expect(cards(page)).toHaveCount(2);
      await expectNothingSent();

      // The player of the other language, as Builder.
      await openSettings(page, 1, "en", "builder");
      await tap(control(page, "deletePlayer", "en"));
      await expectQuestion(page, "en", "builder");
      await expectNothingSent();
      await tap(control(page, "confirm", "en"));
      await expect(cards(page)).toHaveCount(1);
      await expect(message(page)).toBeEmpty();
      expect(deletions(recorder)).toBe(1);
      expect(countRows(server)).toEqual({ players: 1, progress: 0 });
      expect(await isKept(page, (entries[1] as Entry).profile)).toBe(false);
      expect(await isStored(page, (entries[0] as Entry).profile)).toBe(true);

      await openSettings(page, 0);
      await tap(control(page, "deletePlayer"));
      await expectQuestion(page);
      await tap(control(page, "confirm"));
      await expect(control(page, "play")).toBeVisible();
      expect(deletions(recorder)).toBe(2);
      expect(changing(recorder)).toBe(2);
      expect(countRows(server)).toEqual({ players: 0, progress: 0 });
    });
  });
}

// Two players whom only the nickname and the cue can tell apart. The server has 16 pictures, so
// by the 17th player at the latest one has the picture of an earlier one.
async function twoWithOnePicture(server: StepwiseServer): Promise<[MadeProfile, MadeProfile]> {
  const earlier: MadeProfile[] = [];
  while (earlier.length < 17) {
    const [next] = (await makeProfiles(server, "id")) as [MadeProfile];
    const same = earlier.find((one) => one.avatar === next.avatar);
    if (same !== undefined) {
      return [same, next];
    }
    earlier.push(next);
  }
  throw new Error("The server gave 17 players 17 different pictures.");
}

test("delete: the question shows the avatar, the nickname and the cue of the open player, also when two players have the same avatar", async ({
  page,
  server,
  recorder,
}) => {
  const pair = await twoWithOnePicture(server);
  expect(pair[0].avatar).toBe(pair[1].avatar);
  await openWithList(page, listOf(pair.map((profile) => ({ profile }))));
  const named = (name: string) => page.getByRole("img", { name, exact: true });
  for (const [at, { avatar, nickname }] of pair.entries()) {
    await openQuestion(page, at);
    await expect(named(avatarName(avatar, "id"))).toBeVisible();
    await expect(page.getByText(nicknameWord(nickname, "id"), { exact: true })).toBeVisible();
    await expect(named(`${names.cue.id} ${at + 1}`)).toBeVisible();
    // Not the cue of the other one, which is all that tells them apart for sure.
    await expect(named(`${names.cue.id} ${2 - at}`)).toHaveCount(0);
    await control(page, "back").click();
    await control(page, "home").click();
  }
  expect(deletions(recorder)).toBe(0);
});

const testWithLevels = test.extend({
  server: async ({ place }, use) => {
    const levels = writeTree({ explorer: numberedLevels("explorer", 3) });
    const server = await startServer(place, { levels });
    await use(server);
    await server.stop();
  },
});

testWithLevels(
  "delete: after the server's 204 no row of the player is left, its ID is in no list and no copy, it gets a 401, and the other player keeps its rows, its card and its cue",
  async ({ page, server, recorder }) => {
    const entries = await made(server, "id", "id");
    const [mine, theirs] = entries as [Entry, Entry];
    for (const [entry, id, star] of [
      [mine, "explorer-1", true],
      [mine, "explorer-2", false],
      [theirs, "explorer-1", true],
    ] as const) {
      await solveLevel(server, entry.profile.id(), { pathway: "explorer", id, star });
    }
    await openWithList(page, listOf(entries));
    // An older copy of a damaged list, which holds both.
    const copy = (first: string, second: string) => `{"profiles":[["${first}"],["${second}"`;
    await page.evaluate(
      (text) => window.localStorage.setItem("stepwise.profiles.backup.1", text),
      copy(mine.profile.id(), theirs.profile.id()),
    );
    expect(countRows(server)).toEqual({ players: 2, progress: 3 });
    expect(isIdInRows(server, mine.profile.id())).toBe(true);
    const theirLevels = await listLevels(server, theirs.profile.id(), "explorer");

    await openQuestion(page, 0);
    const answer = answerToDelete(page);
    await control(page, "confirm").click();
    expect((await answer).status()).toBe(204);
    await expect(cards(page)).toHaveCount(1);
    await expect(message(page)).toBeEmpty();
    const { avatar, nickname } = theirs.profile;
    await expect(card(page, 0)).toHaveAccessibleName(
      `${avatarName(avatar, "id")}, ${nicknameWord(nickname, "id")}, ${names.cue.id} 2`,
    );

    expect(countRows(server)).toEqual({ players: 1, progress: 1 });
    expect(isIdInRows(server, mine.profile.id())).toBe(false);
    expect(isIdInRows(server, theirs.profile.id())).toBe(true);
    expect(await isKept(page, mine.profile)).toBe(false);
    expect(await isStored(page, theirs.profile)).toBe(true);
    const isBlanked = await page.evaluate(
      (text) => window.localStorage.getItem("stepwise.profiles.backup.1") === text,
      copy("0".repeat(32), theirs.profile.id()),
    );
    expect(isBlanked).toBe(true);
    expect(await statusOf(server, mine.profile)).toBe(401);
    expect(await statusOf(server, theirs.profile)).toBe(200);
    expect(await listLevels(server, theirs.profile.id(), "explorer")).toEqual(theirLevels);
    // The ID went into the header alone: one call without a body, and in no address.
    expect(recorder.sent("DELETE", me)).toEqual([""]);
    expect(recorder.requests.some(({ url }) => url.includes(mine.profile.id()))).toBe(false);
  },
);

test("delete: a player that was deleted elsewhere while the question is shown goes all the same, by the server's own 401", async ({
  page,
  server,
  recorder,
}) => {
  const entries = await made(server, "id", "id");
  const [gone, kept] = entries as [Entry, Entry];
  await openWithList(page, listOf(entries));
  await openQuestion(page, 0);
  await deleteOnServer(server, gone.profile);
  const answer = answerToDelete(page);
  await control(page, "confirm").click();
  expect((await answer).status()).toBe(401);
  await expect(cards(page)).toHaveCount(1);
  await expect(message(page)).toBeEmpty();
  expect(await isKept(page, gone.profile)).toBe(false);
  expect(await isStored(page, kept.profile)).toBe(true);
  expect(deletions(recorder)).toBe(1);
  expect(countRows(server).players).toBe(1);
});

interface Lost {
  readonly what: string;
  readonly fault: (route: Route) => unknown;
  // What the server answers to the next tap: it had deleted the player, or not.
  readonly next: 204 | 401;
}

const lostAnswers: readonly Lost[] = [
  { what: "a server error", fault: (route) => route.fulfill({ status: 500, body: "" }), next: 204 },
  {
    what: "a server error after the server had deleted",
    async fault(route) {
      await route.fetch();
      await route.fulfill({ status: 500, body: "" });
    },
    next: 401,
  },
  {
    what: "a broken connection after the server had deleted",
    async fault(route) {
      await route.fetch();
      await route.abort("connectionreset");
    },
    next: 401,
  },
  {
    what: "a page of HTML",
    fault: (route) =>
      route.fulfill({ status: 200, contentType: "text/html", body: "<!DOCTYPE html><p>x</p>" }),
    next: 204,
  },
  { what: "no answer at all", fault: () => undefined, next: 204 },
];

test("delete: with replaced answers of a server error, of a page of HTML, of a broken connection and of nothing at all it says that it is not known whether the player is deleted; the ID and the card stay and nothing is sent again, and another tap deletes, also when the server had done it already", async ({
  page,
  server,
  recorder,
}) => {
  await page.clock.install();
  const [bystander, ...wanted] = await made(server, "id", "id", "id", "id", "id", "id");
  const other = bystander as Entry;
  for (const [at, { what, fault, next }] of lostAnswers.entries()) {
    const entry = wanted[at] as Entry;
    await openWithList(page, listOf([entry, other]));
    await openQuestion(page, 0);
    await onDelete(page, fault);
    const before = deletions(recorder);
    await control(page, "confirm").click();
    if (what === "no answer at all") {
      await expect(waiting(page)).toBeVisible();
      await page.clock.fastForward(25_000);
    }
    await expectMessage(page, texts.notKnown, "not-known");
    // Still the question, with its two controls and no hourglass.
    await expectQuestion(page);
    await expect(waiting(page)).toHaveCount(0);
    expect(await isStored(page, entry.profile), what).toBe(true);
    await page.clock.fastForward("10:00");
    expect(deletions(recorder), what).toBe(before + 1);

    await page.unroute(`**${me}`);
    await control(page, "back").click();
    if (next === 204) {
      // The card is there. Where the server had deleted the player, a reading of the card
      // would say that it cannot be found, so the next tap comes from the settings.
      await control(page, "home").click();
      await expect(cards(page)).toHaveCount(2);
      await openSettings(page, 0);
    }
    await control(page, "deletePlayer").click();
    const answer = answerToDelete(page);
    await control(page, "confirm").click();
    expect((await answer).status(), what).toBe(next);
    await expect(cards(page)).toHaveCount(1);
    await expect(message(page)).toBeEmpty();
    expect(await isKept(page, entry.profile), what).toBe(false);
    expect(await isStored(page, other.profile), what).toBe(true);
    expect(deletions(recorder), what).toBe(before + 2);
  }
  expect(countRows(server).players).toBe(1);
});

test("delete: after replaced refusals it says that the player is not deleted yet, keeps the ID, sends nothing again by itself, and another tap tries again at once", async ({
  page,
  server,
  recorder,
}) => {
  await page.clock.install();
  const entry = await onlyOne(server);
  await openWithList(page, listOf([entry]));
  await openQuestion(page, 0);
  const refusals = [
    {
      status: 429,
      headers: { "Retry-After": "600" },
      json: { error: { code: "rate_limited" } },
    },
    { status: 400, json: { error: { code: "invalid_request" } } },
    { status: 403, json: { error: { code: "a_code_of_tomorrow" } } },
  ];
  let count = 0;
  await onDelete(page, (route) => route.fulfill(refusals[count - 1] ?? {}));
  for (const _ of refusals) {
    count += 1;
    await control(page, "confirm").click();
    await expectMessage(page, texts.notDeleted, "not-deleted");
    await expectQuestion(page);
    expect(await isStored(page, entry.profile)).toBe(true);
    await page.clock.fastForward("10:00");
    expect(deletions(recorder)).toBe(count);
  }
  await page.unroute(`**${me}`);
  await control(page, "confirm").click();
  await expect(control(page, "play")).toBeVisible();
  expect(deletions(recorder)).toBe(count + 1);
  expect(countRows(server).players).toBe(0);
});

test("delete: taps in one moment send one request; while it runs the waiting sign is shown and more taps do nothing, also on the question shown again, and the way back works; its answer then leads to the start screen, because the same player is still open", async ({
  page,
  server,
  recorder,
}) => {
  const entries = await made(server, "id", "id");
  const [gone] = entries as [Entry];
  await openWithList(page, listOf(entries));
  await openQuestion(page, 0);
  let release = () => {};
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  await onDelete(page, async (route) => {
    await released;
    await route.continue();
  });
  const confirm = control(page, "confirm");
  await confirm.evaluate((button) => {
    for (const _ of [1, 2, 3]) {
      (button as HTMLButtonElement).click();
    }
  });
  await expect(confirm).toHaveAttribute("aria-disabled", "true");
  await expect(confirm.locator("img")).toHaveCount(2);
  await expect(waiting(page)).toBeVisible();
  for (const _ of [1, 2]) {
    await confirm.click({ force: true });
    await confirm.press("Enter");
    await confirm.press("Space");
  }
  await expect.poll(() => deletions(recorder)).toBe(1);

  await control(page, "back").click();
  await expect(control(page, "deletePlayer")).toBeVisible();
  await expect(waiting(page)).toHaveCount(0);
  await control(page, "deletePlayer").click();
  await expect(waiting(page)).toBeVisible();
  await expect(confirm).toHaveAttribute("aria-disabled", "true");
  await confirm.click({ force: true });
  await control(page, "back").click();
  release();
  await expect(cards(page)).toHaveCount(1);
  await expect(message(page)).toBeEmpty();
  expect(deletions(recorder)).toBe(1);
  expect(await isKept(page, gone.profile)).toBe(false);
  expect(countRows(server).players).toBe(1);
});

test("delete: after the last player is deleted the first visit is shown, with no card, and the language of the device stays as it was, also after a reload", async ({
  page,
  server,
}) => {
  const entry = await onlyOne(server, "en");
  await openWithList(page, listOf([entry]));
  await openQuestion(page, 0, "en");
  expect(await deviceLanguage(page)).toBe("en");
  await control(page, "confirm", "en").click();
  const expectFirstVisit = async () => {
    await expect(control(page, "play", "en")).toBeVisible();
    await expect(cards(page)).toHaveCount(0);
    // Play, code entry and the two languages.
    await expect(page.getByRole("button")).toHaveCount(4);
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    expect(await deviceLanguage(page)).toBe("en");
    expect((await storedList(page)) === '{"version":1,"profiles":[]}').toBe(true);
  };
  await expectFirstVisit();
  await page.reload();
  await expectFirstVisit();
  expect(countRows(server)).toEqual({ players: 0, progress: 0 });
});

test("delete: with four players 'new player' is refused without a request; after one is deleted, 'new player' makes one", async ({
  page,
  server,
  recorder,
}) => {
  const entries = await made(server, "id", "id", "id", "id");
  await openWithList(page, listOf(entries));
  await control(page, "newPlayer").click();
  await expect(full(page)).toBeVisible();
  expect(changing(recorder)).toBe(0);
  await control(page, "back").click();

  await openQuestion(page, 0);
  await control(page, "confirm").click();
  await expect(cards(page)).toHaveCount(3);
  await control(page, "newPlayer").click();
  await expect(choice(page, "explorer")).toBeVisible();
  await control(page, "back").click();
  await expect(cards(page)).toHaveCount(4);
  expect(recorder.sent("POST", players)).toEqual(['{"language":"id"}']);
  expect(countRows(server).players).toBe(4);
});

test("delete: with four players the code of a stored one is refused at the tap that would open code entry, from the start screen and from settings; after another player is deleted, the same code opens that player and is used up", async ({
  page,
  server,
  recorder,
}) => {
  const entries = await made(server, "id", "id", "id", "id");
  const [, stored] = entries as [Entry, Entry];
  await openWithList(page, listOf(entries));

  await test.step("refused at the tap, from the start screen and from settings", async () => {
    await control(page, "enterCode").click();
    await expect(full(page)).toBeVisible();
    await control(page, "back").click();
    await openSettings(page, 1);
    await control(page, "enterCode").click();
    await expect(full(page)).toBeVisible();
    await control(page, "back").click();
    await expect(cards(page)).toHaveCount(4);
    expect(changing(recorder)).toBe(0);
  });
  await test.step("one player is deleted", async () => {
    await openQuestion(page, 3);
    await control(page, "confirm").click();
    await expect(cards(page)).toHaveCount(3);
  });
  await test.step("the same code works", async () => {
    await control(page, "enterCode").click();
    await typeCode(page, stored.profile.code);
    await control(page, "send").click();
    await expect(choice(page, "explorer")).toBeVisible();
    await control(page, "back").click();
    // No second card.
    await expect(cards(page)).toHaveCount(3);
    expect(await isStored(page, stored.profile)).toBe(true);
    expect(recorder.sent("POST", recoverPath).length).toBe(1);
    expect(countRows(server).players).toBe(3);
    expect((await useCode(server, stored.profile.code)).status).toBe(404);
  });
});

test("delete: six characters that are refused at 'send', because another tab has stored a fourth player, work after one player is deleted", async ({
  page,
  server,
  recorder,
}) => {
  const entries = await made(server, "id", "id", "id", "id");
  const fifth = await onlyOne(server);
  const store = (list: string) =>
    page.evaluate((text) => window.localStorage.setItem("stepwise.profiles", text), list);
  await openWithList(page, listOf(entries.slice(0, 3)));

  await test.step("refused at 'send', from the settings", async () => {
    await openSettings(page, 0);
    await control(page, "enterCode").click();
    await typeCode(page, fifth.profile.code);
    // As another tab would.
    await store(listOf(entries));
    await control(page, "send").click();
    await expect(full(page)).toBeVisible();
    await control(page, "back").click();
    await expect(cards(page)).toHaveCount(4);
    expect(changing(recorder)).toBe(0);
  });
  await test.step("one player is deleted", async () => {
    await openQuestion(page, 3);
    await control(page, "confirm").click();
    await expect(cards(page)).toHaveCount(3);
  });
  await test.step("the same code works", async () => {
    await openSettings(page, 0);
    await control(page, "enterCode").click();
    await typeCode(page, fifth.profile.code);
    await control(page, "send").click();
    await expect(choice(page, "explorer")).toBeVisible();
    await control(page, "back").click();
    await expect(cards(page)).toHaveCount(4);
    expect(await isStored(page, fifth.profile)).toBe(true);
    expect(recorder.sent("POST", recoverPath).length).toBe(1);
    // The five that were made, less the deleted one.
    expect(countRows(server).players).toBe(4);
    expect((await useCode(server, fifth.profile.code)).status).toBe(404);
  });
});

test("delete: with a list of a newer version nothing is sent and the question leads to the screen that explains it; after going on, the child confirms again and the player is deleted", async ({
  page,
  server,
  recorder,
}) => {
  const entries = await made(server, "id", "id");
  const [gone, kept] = entries as [Entry, Entry];
  const list = listOf(entries, 2);
  await openWithList(page, list);
  await openQuestion(page, 0);
  await control(page, "confirm").click();
  await expect(page.getByText(explanations.newer.id, { exact: true })).toBeVisible();
  expect((await storedList(page)) === list).toBe(true);
  expect(changing(recorder)).toBe(0);
  await control(page, "goOn").click();
  await expect(cards(page)).toHaveCount(2);
  expect(changing(recorder)).toBe(0);

  await openQuestion(page, 0);
  await control(page, "confirm").click();
  await expect(cards(page)).toHaveCount(1);
  expect(deletions(recorder)).toBe(1);
  // The copy that going on made holds it no more.
  expect(await isKept(page, gone.profile)).toBe(false);
  expect(await isStored(page, kept.profile)).toBe(true);
  expect(countRows(server).players).toBe(1);
});

for (const [size, width, height] of sizes) {
  test.describe(() => {
    test.use({ viewport: { width, height } });

    test(`delete: the control that confirms stands apart from 'delete' wherever that is, for both pathways and languages, also with a message, and the second one of two quick taps on 'delete' sends nothing: ${size}`, async ({
      page,
      server,
      recorder,
    }) => {
      const entries = await made(server, "id", "en");
      await openWithList(page, listOf(entries));
      // Saves of the language are lost, so that the settings also show their notice of that. A
      // deletion comes no further than a replaced error.
      await page.route(`**${me}`, (route) => {
        const method = route.request().method();
        if (method === "PATCH") {
          return route.abort("connectionreset");
        }
        return method === "DELETE" ? route.fulfill({ status: 500, body: "" }) : route.fallback();
      });
      const opening: Box[] = [];
      const confirming: Box[] = [];
      let count = 0;
      for (const [at, language] of languages.entries()) {
        for (const pathway of pathways) {
          await openSettings(page, at, language, pathway);
          for (const isPlain of [true, false]) {
            if (!isPlain) {
              // Away and back again, so that the language is not saved and still this one.
              await switchTo(page, language === "id" ? "en" : "id").click();
              await switchTo(page, language).click();
              await expect(control(page, "tryAgain", language)).toBeVisible();
            }
            const box = await boxOf(control(page, "deletePlayer", language));
            opening.push(box);
            await page.mouse.dblclick(...middleOf(box));
            await expectQuestion(page, language, pathway);
            await expect(waiting(page, language)).toHaveCount(0);
            expect(deletions(recorder)).toBe(count);
            confirming.push(await boxOf(control(page, "confirm", language)));
            await control(page, "back", language).click();
          }
          await control(page, "deletePlayer", language).click();
          await control(page, "confirm", language).click();
          count += 1;
          await expectMessage(page, texts.notKnown, "not-known", language);
          confirming.push(await boxOf(control(page, "confirm", language)));
          await control(page, "back", language).click();
          await control(page, "home", language).click();
        }
      }
      expect([opening.length, confirming.length]).toEqual([8, 12]);
      for (const one of opening) {
        for (const other of confirming) {
          expect(isApart(one, other)).toBe(true);
        }
      }
      expect(deletions(recorder)).toBe(count);
      expect(countRows(server)).toEqual({ players: 2, progress: 0 });
    });

    test(`delete: the second one of two quick taps on the control that confirms finds no control on the start screen that follows, with no, one and three other players, also with cards that cannot be read: ${size}`, async ({
      page,
      server,
      recorder,
    }) => {
      const others = await made(server, "id", "id", "id");
      let isReadable = true;
      await page.route(`**${me}`, (route) =>
        route.request().method() === "GET" && !isReadable
          ? route.fulfill({ status: 500, body: "" })
          : route.fallback(),
      );
      let count = 0;
      for (const language of languages) {
        for (const pathway of pathways) {
          for (const [kept, canBeRead] of [
            [0, true],
            [1, true],
            [3, true],
            [3, false],
          ] as const) {
            const what = `${language} ${pathway} ${kept} ${canBeRead}`;
            const entry = await onlyOne(server, language);
            isReadable = true;
            await openWithList(page, listOf([entry, ...others.slice(0, kept)]));
            await openQuestion(page, 0, language, pathway);
            const confirm = await boxOf(control(page, "confirm", language));
            isReadable = canBeRead;
            await page.mouse.dblclick(...middleOf(confirm));
            count += 1;
            await expect(control(page, kept === 0 ? "play" : "newPlayer", language)).toBeVisible();
            await expect(cards(page)).toHaveCount(kept);
            for (const [at, other] of others.slice(0, kept).entries()) {
              await expect(card(page, at)).toHaveAccessibleName(
                new RegExp(
                  canBeRead
                    ? nicknameWord(other.profile.nickname, language)
                    : cardTexts.notReadable[language],
                ),
              );
            }
            for (const button of await page.getByRole("button").all()) {
              expect(isApart(confirm, await boxOf(button)), what).toBe(true);
            }
            // A second tap that comes only now does nothing.
            const before = changing(recorder);
            await page.mouse.click(...middleOf(confirm));
            await expect(cards(page)).toHaveCount(kept);
            await expect(page.locator("html")).toHaveAttribute("lang", language);
            expect(await deviceLanguage(page), what).toBe(language);
            expect(changing(recorder), what).toBe(before);
            expect(deletions(recorder), what).toBe(count);
          }
        }
      }
      expect(countRows(server).players).toBe(others.length);
    });

    test(`delete: with replaced answers every state of the question fits the window without scrolling, and what differs is told without colour: ${size}`, async ({
      page,
      server,
    }) => {
      const entries = await made(server, "id", "en");
      await openWithList(page, listOf(entries));
      // Each delete until the test answers it.
      const held: Route[] = [];
      await onDelete(page, (route) => {
        held.push(route);
      });
      const fits = async (name: string) => {
        await page.waitForFunction(() => [...document.images].every((one) => one.complete));
        expect(await layoutFaults(page), name).toEqual([]);
      };
      for (const [at, language] of languages.entries()) {
        for (const pathway of pathways) {
          await openQuestion(page, at, language, pathway);
          const confirm = control(page, "confirm", language);
          const line = () => confirm.evaluate((one) => getComputedStyle(one).borderStyle);
          await fits(`${language} ${pathway}`);
          expect(await line()).toBe("solid");
          for (const [name, fault, text, picture] of [
            ["not known", { status: 500, body: "" }, texts.notKnown, "not-known"],
            [
              "not deleted",
              { status: 400, json: { error: { code: "invalid_request" } } },
              texts.notDeleted,
              "not-deleted",
            ],
          ] as const) {
            await confirm.click();
            await expect.poll(() => held.length).toBe(1);
            // At work: a dashed line and the hourglass, which leaves the word free.
            await expect(confirm.locator("img")).toHaveCount(2);
            expect(await line()).toBe("dashed");
            if (pathway === "builder") {
              const word = confirm.getByText(names.confirm[language], { exact: true });
              const hourglass = confirm.locator("img[src*='/waiting-']");
              expect(isApart(await boxOf(word), await boxOf(hourglass))).toBe(true);
            }
            await fits(`${language} ${pathway}, at work`);
            await held.pop()?.fulfill(fault);
            await expectMessage(page, text, picture, language);
            await fits(`${language} ${pathway}, ${name}`);
          }
          await control(page, "back", language).click();
          await control(page, "home", language).click();
        }
      }
    });
  });
}

// The page scrolls nowhere, everything is in the window, every control is large enough and
// every picture is there.
function layoutFaults(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const faults: string[] = [];
    const { scrollWidth, scrollHeight, clientWidth, clientHeight } = document.documentElement;
    if (scrollWidth > clientWidth || scrollHeight > clientHeight) {
      faults.push(`the page is ${scrollWidth} by ${scrollHeight}`);
    }
    for (const one of document.querySelectorAll("button, img, p, output *")) {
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
}
