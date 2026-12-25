// The stored profiles on the start screen of the build in Chrome, with a real Stepwise
// server: their cards in every state, opening one, and taking a card away.
//
// The IDs here are real ones of temporary databases. No test gives one, or a stored text,
// to expect(), which would print it. Where an answer is not the server's own, the name of
// the test says "replaced".

import type { BrowserContext, Locator, Page, Route } from "@playwright/test";
import { type Language, languages } from "../src/keys.ts";
import { avatarName, nicknameWord } from "../src/text.ts";
import { type PictureName, translations } from "../src/translations.ts";
import {
  listOf,
  type MadeProfile,
  makeProfiles,
  openWithList,
  type StoredEntry,
  storedList,
} from "./support/profiles.ts";
import { countRows } from "./support/rows.ts";
import { expect, type StepwiseServer, test } from "./support/server.ts";
import type { Recorder } from "./support/test.ts";

const players = "/api/v1/players";
const me = `${players}/me`;
const { cards: words, pictures: names } = translations;

const control = (page: Page, name: PictureName, language: Language = "id") =>
  page.getByRole("button", { name: names[name][language], exact: true });
const message = (page: Page) => page.getByRole("status").nth(1);
const cards = (page: Page) => page.getByRole("listitem");
const removalText = (page: Page, language: Language = "id") =>
  page.getByText(words.removeUnknown[language], { exact: true });

type Looks = Pick<MadeProfile, "nickname" | "avatar">;
const neutral: Looks = { nickname: "", avatar: "" };

// The name of a card: whose it is, and what is the matter with it.
const nameOf = (
  { nickname, avatar }: Looks,
  mark: number,
  language: Language = "id",
  ...more: string[]
) =>
  [
    avatarName(avatar, language),
    nicknameWord(nickname, language),
    `${names.cue[language]} ${mark}`,
    ...more,
  ].join(", ");
const notReadable = (mark: number) =>
  nameOf(neutral, mark, "id", words.notReadable.id, names.tryAgain.id);
const notFound = (mark: number, looks: Looks = neutral) =>
  nameOf(looks, mark, "id", names.notFound.id, names.removeCard.id);
const notRemoved = (mark: number) =>
  nameOf(neutral, mark, "id", words.notRemoved.id, names.removeCard.id);

const cardOf = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

// These and no other controls are in the cards, in this order. Whatever is the matter with
// a card, the cue that its name tells is also drawn on it.
async function expectCards(page: Page, ...wanted: string[]): Promise<void> {
  const buttons = cards(page).getByRole("button");
  await expect(buttons).toHaveCount(wanted.length);
  for (const [at, name] of wanted.entries()) {
    await expect(buttons.nth(at)).toHaveAccessibleName(name);
    const mark = Number(/ (\d+)(?:,|$)/.exec(name)?.[1]);
    if (!languages.some((one) => name.startsWith(names.tryAgain[one]))) {
      // From 7 on the mark is a number on an empty tile.
      const file = mark <= 6 ? mark : "cue";
      await expect(buttons.nth(at).locator(`img[src*="/assets/${file}-"]`)).toBeVisible();
    }
  }
}

// Waits for the start screen itself, because other screens have no cards either.
async function expectCount(page: Page, count: number): Promise<void> {
  await expect(control(page, count === 0 ? "play" : "newPlayer")).toBeVisible();
  await expect(cards(page)).toHaveCount(count);
}

// Only yes or no, because the text holds the IDs.
const isStored = async (page: Page, list: string) => (await storedList(page)) === list;
const isAnyIn = (text: string, ids: readonly StoredEntry[]) =>
  ids.some(({ profile }) => text.includes(profile.id()));
const countChanging = ({ requests }: Recorder) =>
  requests.filter(({ method }) => method !== "GET").length;
const countReadings = (recorder: Recorder) => recorder.sent("GET", me).length;

// Exactly as many as the test wants.
async function made(server: StepwiseServer, ...wanted: Language[]): Promise<StoredEntry[]> {
  const profiles = await makeProfiles(server, ...wanted);
  return profiles.map((profile, at) => ({ profile, mark: at + 1 }));
}
const looksOf = ({ profile }: StoredEntry) => profile as MadeProfile;

async function deleteOnServer({ origin }: StepwiseServer, { profile }: StoredEntry) {
  const headers = { Authorization: `Bearer ${profile.id()}` };
  const { status } = await fetch(`${origin}${me}`, { method: "DELETE", headers });
  if (status !== 204) {
    throw new Error(`Not deleted: ${status}`);
  }
}

// Decides for each entry, by its place, what happens to its readings. The header with the
// ID is compared here and shown to nobody.
async function onReading(
  target: Page | BrowserContext,
  entries: readonly StoredEntry[],
  decide: (route: Route, at: number) => Promise<unknown>,
): Promise<void> {
  await target.route(`**${me}`, async (route) => {
    const { authorization } = await route.request().allHeaders();
    const at = entries.findIndex(({ profile }) => authorization === `Bearer ${profile.id()}`);
    await decide(route, at);
  });
}
const answer = (looks: Looks, language: Language = "id") => ({
  status: 200,
  json: { ...looks, language },
});

// The storage takes everything but a new list, or everything again.
const refuseLists = (page: Page, isRefused: boolean) =>
  page.evaluate((refused) => {
    const kept = Reflect.get(window, "keptSetItem") ?? Storage.prototype.setItem;
    Reflect.set(window, "keptSetItem", kept);
    Storage.prototype.setItem = refused
      ? function (this: Storage, key: string, value: string) {
          if (key === "stepwise.profiles") {
            throw new DOMException("", "QuotaExceededError");
          }
          kept.call(this, key, value);
        }
      : kept;
  }, isRefused);

// The pathway choice is not built yet: it has the signs of its profile and a way back.
async function expectOpened(page: Page, looks: Looks, mark: number, language: Language) {
  await expect(control(page, "back", language)).toBeVisible();
  await expect(cards(page)).toHaveCount(0);
  const signs = page.getByRole("main");
  for (const name of [avatarName(looks.avatar, language), `${names.cue[language]} ${mark}`]) {
    await expect(signs.getByRole("img", { name, exact: true }).first()).toBeVisible();
  }
  await expect(
    signs.getByText(nicknameWord(looks.nickname, language), { exact: true }),
  ).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", language);
}

test("picker: 1 to 4 profiles have one card each in stored order, read once each, and a reload keeps them", async ({
  page,
  server,
  recorder,
}) => {
  const four = await made(server, "id", "en", "id", "en");
  let readings = 0;
  for (const count of [1, 2, 3, 4]) {
    // Not in the order of their making, and with marks that do not follow the order.
    const entries = four.slice(0, count).reverse();
    const list = listOf(entries);
    await openWithList(page, list);
    for (const _ of [1, 2]) {
      const wanted = entries.map((one) => nameOf(looksOf(one), one.mark ?? 0));
      await expectCards(page, ...wanted);
      for (const [at, one] of entries.entries()) {
        await expect(cards(page).nth(at)).toHaveText(nicknameWord(looksOf(one).nickname, "id"));
        await expect(cards(page).nth(at).locator("img").first()).toHaveAttribute(
          "src",
          new RegExp(`/${looksOf(one).avatar}-`),
        );
      }
      await expect(control(page, "newPlayer")).toBeVisible();
      await expect(control(page, "play")).toHaveCount(0);
      readings += count;
      expect(countReadings(recorder)).toBe(readings);
      expect(await isStored(page, list)).toBe(true);
      await page.reload();
    }
    await expectCards(page, ...entries.map((one) => nameOf(looksOf(one), one.mark ?? 0)));
    readings += count;
    await page.evaluate(() => window.localStorage.clear());
  }
  expect(countRows(server).players).toBe(4);
});

test("picker: one tap on a card opens its own profile in its language, which the device keeps, and sends nothing that changes", async ({
  page,
  server,
  recorder,
}) => {
  const entries = await made(server, "id", "en", "en", "id");
  const list = listOf(entries);
  await openWithList(page, list);
  let shown: Language = "id";
  for (const at of [1, 0, 2, 3, 1]) {
    const one = entries[at] as StoredEntry;
    const { language } = looksOf(one);
    const card = cardOf(page, nameOf(looksOf(one), at + 1, shown));
    // By the keyboard as well.
    await (at === 2 ? card.press("Enter") : card.click());
    await expectOpened(page, looksOf(one), at + 1, language);
    expect(await page.evaluate(() => window.localStorage.getItem("stepwise.language"))).toBe(
      language,
    );
    await control(page, "back", language).click();
    // The start screen goes on in the language of the last profile.
    shown = language;
    await expect(control(page, "newPlayer", shown)).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("lang", shown);
  }
  await page.reload();
  await expect(control(page, "newPlayer", "en")).toBeVisible();
  expect(countChanging(recorder)).toBe(0);
  expect(await isStored(page, list)).toBe(true);
});

test("picker: 'new player' with 1, 2 and 3 stored profiles creates one more, which has its card at the end", async ({
  page,
  server,
  recorder,
}) => {
  const [first] = await made(server, "id");
  await openWithList(page, listOf([first as StoredEntry]));
  for (const count of [1, 2, 3]) {
    await expect(cards(page)).toHaveCount(count);
    const before = await cards(page).getByRole("button").first().getAttribute("aria-label");
    await control(page, "newPlayer").click();
    await expect(control(page, "back")).toBeVisible();
    await control(page, "back").click();
    await expect(cards(page)).toHaveCount(count + 1);
    const buttons = cards(page).getByRole("button");
    expect(await buttons.first().getAttribute("aria-label")).toBe(before);
    await expect(buttons.last()).toHaveAccessibleName(new RegExp(`, Tanda ${count + 1}$`));
    expect(countRows(server).players).toBe(count + 1);
    expect(recorder.sent("POST", players)).toHaveLength(count);
  }
});

test("picker: replaced profiles with the same avatar and nickname differ by their cue, which stays when another card is taken away", async ({
  page,
  server,
}) => {
  const entries = await made(server, "id", "id", "id", "id");
  const [gone, ...others] = entries as [StoredEntry, ...StoredEntry[]];
  await deleteOnServer(server, gone);
  const same = { nickname: "sunny", avatar: "fox" };
  // The same avatar only, and the same avatar and nickname. The first one is real.
  await onReading(page, entries, (route, at) =>
    at === 0
      ? route.continue()
      : route.fulfill(answer(at === 1 ? { ...same, nickname: "calm" } : same)),
  );
  await openWithList(page, listOf(entries));
  const wanted = [nameOf({ ...same, nickname: "calm" }, 2), nameOf(same, 3), nameOf(same, 4)];
  await expectCards(page, notFound(1), ...wanted);
  // What is drawn on each card, without a word or a colour: the pictures by their files.
  const drawnOn = () =>
    cards(page).evaluateAll((all) =>
      all.map((card) => [...card.querySelectorAll("img")].map(({ src }) => src).join()),
    );
  const before = (await drawnOn()).slice(1);
  expect(new Set(before).size).toBe(3);

  await cardOf(page, notFound(1)).click();
  await control(page, "confirm").click();
  for (const again of [async () => {}, () => page.reload()]) {
    await again();
    await expectCards(page, ...wanted);
    expect(await drawnOn()).toEqual(before);
    expect(await isStored(page, listOf(others))).toBe(true);
  }
  // Each still opens its own.
  await cardOf(page, nameOf(same, 4)).click();
  await expectOpened(page, same, 4, "id");
});

test("picker: with a server that was stopped before the start every card stays with a neutral picture, its cue and another try", async ({
  page,
  server,
  recorder,
}) => {
  const entries = await made(server, "id", "en", "id");
  const list = listOf(entries);
  await page.goto("/");
  await server.stop();
  await openWithList(page, list);
  const wanted = [1, 2, 3].map(notReadable);
  for (const _ of [1, 2]) {
    await expectCards(page, ...wanted);
    for (const at of [0, 1, 2]) {
      const pictures = cards(page).nth(at).locator("img");
      await expect(pictures.first()).toHaveAttribute("src", /\/neutral-/);
      await expect(pictures.last()).toHaveAttribute("src", /\/try-again-/);
      await expect(cards(page).nth(at)).toContainText(words.notReadable.id);
    }
    await page.reload();
  }
  await expectCards(page, ...wanted);
  const before = countReadings(recorder);
  await cardOf(page, notReadable(2)).click();
  await expect.poll(() => countReadings(recorder)).toBe(before + 1);
  await expectCards(page, ...wanted);
  expect(await isStored(page, list)).toBe(true);
  expect(countChanging(recorder)).toBe(0);
});

test("picker: without a network, and after replaced answers that are none, the card stays, and the next try fills it", async ({
  page,
  server,
  recorder,
}) => {
  const entries = await made(server, "id", "en");
  const [, second] = entries as [StoredEntry, StoredEntry];
  const list = listOf(entries);
  const faults: Record<string, (route: Route) => Promise<void>> = {
    "no network": (route) => route.abort("internetdisconnected"),
    "a 500 of the server": (route) =>
      route.fulfill({ status: 500, json: { error: { code: "internal_error" } } }),
    "a page with a 200": (route) =>
      route.fulfill({ status: 200, contentType: "text/html", body: "<p>Login</p>" }),
    "a 401 of somebody else": (route) =>
      route.fulfill({ status: 401, contentType: "text/html", body: "<p>Login</p>" }),
    "a 404": (route) => route.fulfill({ status: 404, json: { error: { code: "not_found" } } }),
  };
  let fault: ((route: Route) => Promise<void>) | undefined;
  await onReading(page, entries, (route, at) =>
    fault !== undefined && at === 1 ? fault(route) : route.continue(),
  );
  for (const [name, one] of Object.entries(faults)) {
    fault = one;
    await openWithList(page, list);
    const good = nameOf(looksOf(entries[0] as StoredEntry), 1);
    await expectCards(page, good, notReadable(2));
    // Another try that does not work either.
    const before = countReadings(recorder);
    await cardOf(page, notReadable(2)).click();
    await expect.poll(() => countReadings(recorder), name).toBe(before + 1);
    await expectCards(page, good, notReadable(2));
    expect(await isStored(page, list), name).toBe(true);

    fault = undefined;
    await cardOf(page, notReadable(2)).click();
    await expectCards(page, good, nameOf(looksOf(second), 2));
    // It was a try to read the card, and only the next tap opens it.
    await cardOf(page, nameOf(looksOf(second), 2)).click();
    await expectOpened(page, looksOf(second), 2, "en");
    expect(await isStored(page, list), name).toBe(true);
    await page.evaluate(() => window.localStorage.clear());
  }
  expect(countChanging(recorder)).toBe(0);
});

test("picker: one 401 among good answers marks its own card, which goes only after the confirmation", async ({
  page,
  server,
  recorder,
}) => {
  await page.clock.install();
  const entries = await made(server, "id", "en", "id");
  const [first, gone, third] = entries as [StoredEntry, StoredEntry, StoredEntry];
  const list = listOf(entries);
  await deleteOnServer(server, gone);
  await openWithList(page, list);
  const good = [nameOf(looksOf(first), 1), nameOf(looksOf(third), 3)] as const;
  const all = [good[0], notFound(2), good[1]];
  const question = async () => {
    await cardOf(page, notFound(2)).click();
    await expect(removalText(page)).toBeVisible();
    await expect(page.getByRole("img", { name: "Tanda 2", exact: true })).toBeVisible();
    // The way back and the confirmation, and nothing else to tap.
    await expect(page.getByRole("button")).toHaveCount(2);
  };
  // Looking, waiting, coming back and asking take nothing away.
  for (const again of [
    async () => {},
    () => page.reload(),
    () => page.clock.fastForward("30:00"),
    async () => {
      await control(page, "enterCode").click();
      await control(page, "back").click();
    },
    async () => {
      await question();
      await page.clock.fastForward("30:00");
      await expect(removalText(page)).toBeVisible();
      expect(await isStored(page, list)).toBe(true);
      await control(page, "back").click();
    },
    async () => {
      await question();
      await page.reload();
    },
    async () => {
      // As a return from the page cache of the browser.
      await question();
      await page.evaluate(() => {
        window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
        window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
      });
      await expect(removalText(page)).toBeVisible();
      await control(page, "back").click();
    },
  ]) {
    await again();
    await expectCards(page, ...all);
    expect(await isStored(page, list)).toBe(true);
  }
  // The others open while it is there.
  await cardOf(page, good[1]).click();
  await expectOpened(page, looksOf(third), 3, "id");
  await control(page, "back").click();

  await question();
  expect(isAnyIn(await page.content(), entries), "an ID is in the page").toBe(false);
  // The same search finds what is there.
  expect(isAnyIn(list, entries)).toBe(true);
  await control(page, "confirm").click();
  await expectCards(page, ...good);
  await expect(message(page)).toBeEmpty();
  expect(await isStored(page, listOf([first, third]))).toBe(true);
  await page.reload();
  await expectCards(page, ...good);
  // The removal itself sends nothing, and the other profiles are untouched.
  expect(countChanging(recorder)).toBe(0);
  expect(countRows(server).players).toBe(2);
});

test("picker: when no profile is known to the server all cards are marked, and nothing is taken away by itself", async ({
  page,
  server,
  recorder,
}) => {
  await page.clock.install();
  const entries = await made(server, "id", "en", "id", "en");
  const list = listOf(entries);
  for (const one of entries) {
    await deleteOnServer(server, one);
  }
  await openWithList(page, list);
  for (const again of [
    async () => {},
    () => page.reload(),
    () => page.clock.fastForward("30:00"),
    () => page.reload(),
  ]) {
    await again();
    await expectCards(page, ...[1, 2, 3, 4].map((mark) => notFound(mark)));
    expect(await isStored(page, list)).toBe(true);
  }
  expect(countChanging(recorder)).toBe(0);
  // The last one leads back to the first visit.
  for (const count of [3, 2, 1, 0]) {
    await cards(page).getByRole("button").first().click();
    await control(page, "confirm").click();
    await expectCount(page, count);
    expect(await isStored(page, listOf(entries.slice(4 - count)))).toBe(true);
  }
});

test("picker: a profile that another tab adds, deletes or takes away changes the cards here", async ({
  page,
  context,
  server,
  recorder,
}) => {
  const entries = await made(server, "id", "id", "en");
  const [first, second, third] = entries as [StoredEntry, StoredEntry, StoredEntry];
  await openWithList(page, listOf([first, second]));
  const [one, two, three] = entries.map((entry, at) => nameOf(looksOf(entry), at + 1)) as [
    string,
    string,
    string,
  ];
  await expectCards(page, one, two);

  const other = await context.newPage();
  await other.goto("/");
  await expectCards(other, one, two);
  await other.evaluate(
    (text) => window.localStorage.setItem("stepwise.profiles", text),
    listOf(entries),
  );
  await expectCards(page, one, two, three);

  // Deleted while both tabs still show it. This one learns it at the next reading.
  await deleteOnServer(server, second);
  await page.bringToFront();
  await expectCards(page, one, two, three);
  await control(page, "enterCode").click();
  await control(page, "back").click();
  await expectCards(page, one, notFound(2, looksOf(second)), three);
  // The question is open here while the other tab takes the card away.
  await cardOf(page, notFound(2, looksOf(second))).click();
  await expect(removalText(page)).toBeVisible();
  await other.bringToFront();
  await other.reload();
  await cardOf(other, notFound(2)).click();
  await control(other, "confirm").click();
  await expectCards(other, one, three);
  const left = listOf([first, third]);
  expect(await isStored(page, left)).toBe(true);
  // Confirmed here as well, it takes no other one.
  await page.bringToFront();
  await control(page, "confirm").click();
  await expectCards(page, one, three);
  expect(await isStored(page, left)).toBe(true);
  // A card also goes while the start screen is shown.
  await other.evaluate(
    (text) => window.localStorage.setItem("stepwise.profiles", text),
    listOf([third]),
  );
  await expectCards(page, three);
  expect(countChanging(recorder)).toBe(0);
});

test("picker: a replaced profile with an unknown nickname and avatar has the neutral ones and still opens", async ({
  page,
  server,
}) => {
  const entries = await made(server, "id", "id");
  const strange = { nickname: "zebra", avatar: "constructor" };
  await onReading(page, entries, (route, at) =>
    at === 0 ? route.fulfill(answer(strange, "en")) : route.continue(),
  );
  await openWithList(page, listOf(entries));
  await expectCards(page, nameOf(neutral, 1), nameOf(looksOf(entries[1] as StoredEntry), 2));
  await expect(cards(page).first().locator("img").first()).toHaveAttribute("src", /\/neutral-/);
  await cardOf(page, nameOf(neutral, 1)).click();
  await expectOpened(page, strange, 1, "en");
});

test("picker: at the real creation limit a stored profile still opens", async ({
  page,
  server,
  recorder,
}) => {
  const entries = (await made(server, ...Array.from({ length: 60 }, () => "en" as const))).slice(
    0,
    2,
  );
  await openWithList(page, listOf(entries));
  await control(page, "newPlayer").click();
  await expect(message(page)).toHaveText(translations.errors.rateLimited.id);
  await expect(control(page, "newPlayer")).toHaveAttribute("aria-disabled", "true");
  await cardOf(page, nameOf(looksOf(entries[1] as StoredEntry), 2)).click();
  await expectOpened(page, looksOf(entries[1] as StoredEntry), 2, "en");
  expect(recorder.sent("POST", players)).toHaveLength(1);
  expect(countRows(server).players).toBe(60);
  expect(await isStored(page, listOf(entries))).toBe(true);
});

test("picker: cards keep their order whatever comes first, and a tap on a card that is still being read opens it once it is", async ({
  page,
  server,
  recorder,
}) => {
  const entries = await made(server, "id", "id", "en");
  const held: (() => Promise<void>)[] = [];
  await onReading(page, entries, async (route, at) => {
    held[at] = () => route.continue();
  });
  await openWithList(page, listOf(entries));
  await expect.poll(() => held.filter(Boolean).length).toBe(3);
  const reading = [1, 2, 3].map((mark) => nameOf(neutral, mark));
  const known = entries.map((one, at) => nameOf(looksOf(one), at + 1));
  await expectCards(page, ...reading);
  await expect(cards(page).first().locator("img").first()).toHaveAttribute("src", /\/waiting-/);
  await held[2]?.();
  await expectCards(page, reading[0] ?? "", reading[1] ?? "", known[2] ?? "");
  // The last tap counts.
  await cardOf(page, reading[0] ?? "").click();
  await cardOf(page, reading[1] ?? "").click();
  await cardOf(page, reading[1] ?? "").click();
  await held[0]?.();
  await expectCards(page, known[0] ?? "", reading[1] ?? "", known[2] ?? "");
  await held[1]?.();
  await expectOpened(page, looksOf(entries[1] as StoredEntry), 2, "id");
  expect(countReadings(recorder)).toBe(3);

  // On the way back they are read again, with their signs, and one of them opens at once.
  held.length = 0;
  await control(page, "back").click();
  await expect.poll(() => held.filter(Boolean).length).toBe(3);
  await expectCards(page, ...known);
  await expect(cards(page).first().locator("img").last()).toHaveAttribute("src", /\/waiting-/);
  await cardOf(page, known[2] ?? "").click();
  await expectOpened(page, looksOf(entries[2] as StoredEntry), 3, "en");
  for (const release of held) {
    await release();
  }
});

test("picker: a card that the browser cannot take away stays marked, says so, and goes at the next try that works", async ({
  page,
  server,
  recorder,
}) => {
  const entries = await made(server, "id", "id");
  const [gone, other] = entries as [StoredEntry, StoredEntry];
  const list = listOf(entries);
  await deleteOnServer(server, gone);
  const good = nameOf(looksOf(other), 2);
  const again = `${names.tryAgain.id}, ${nameOf(neutral, 1)}`;
  const confirm = async (card: string, isRefused: boolean) => {
    await cardOf(page, card).click();
    await refuseLists(page, isRefused);
    await control(page, "confirm").click();
  };
  // Both ways that are offered then: another try beside the card, and the question again.
  for (const way of ["another try", "the question"]) {
    await openWithList(page, list);
    await confirm(notFound(1), true);
    await expectCards(page, notRemoved(1), again, good);
    await expect(cards(page).first()).toContainText(words.notRemoved.id);
    expect(await isStored(page, list), way).toBe(true);

    await expect(message(page)).toBeEmpty();
    await cardOf(page, again).click();
    await expect(message(page)).toHaveText(words.notRemoved.id);
    await expect(message(page).locator("img")).toHaveAttribute("src", /\/not-removed-/);
    await expectCards(page, notRemoved(1), again, good);
    expect(await isStored(page, list), way).toBe(true);

    if (way === "another try") {
      await refuseLists(page, false);
      await cardOf(page, again).click();
    } else {
      await cardOf(page, notRemoved(1)).click();
      await expect(page.getByText(words.removeDeleted.id, { exact: true })).toBeVisible();
      await control(page, "back").click();
      expect(await isStored(page, list)).toBe(true);
      await confirm(notRemoved(1), false);
    }
    await expectCards(page, good);
    await expect(message(page)).toBeEmpty();
    expect(await isStored(page, listOf([other])), way).toBe(true);
  }
  expect(countChanging(recorder)).toBe(0);
});

test("picker: while another tab holds the lock a confirmed removal waits, shows it and does no more at a second tap, and it ends after the child has left", async ({
  page,
  server,
  recorder,
}) => {
  const entries = await made(server, "id", "id", "id");
  const [gone, late, other] = entries as [StoredEntry, StoredEntry, StoredEntry];
  await deleteOnServer(server, gone);
  await deleteOnServer(server, late);
  await openWithList(page, listOf(entries));
  const good = nameOf(looksOf(other), 3);
  const hold = () =>
    page.evaluate(
      () =>
        new Promise<void>((held) => {
          void navigator.locks.request("stepwise.profiles.write", () => {
            held();
            return new Promise<void>((release) => {
              Reflect.set(window, "release", release);
            });
          });
        }),
    );
  const release = () => page.evaluate(() => Reflect.get(window, "release")());
  const waiting = page.getByRole("status").getByRole("img", { name: names.waiting.id });

  await cardOf(page, notFound(1)).click();
  await hold();
  const yes = control(page, "confirm");
  await yes.click();
  await expect(yes).toHaveAttribute("aria-disabled", "true");
  await expect(waiting).toBeVisible();
  await yes.click({ force: true });
  expect(await isStored(page, listOf(entries))).toBe(true);
  await release();
  await expectCards(page, notFound(2), good);
  expect(await isStored(page, listOf([late, other]))).toBe(true);

  // The child has confirmed, so it is taken away also when nobody waits for it.
  await cardOf(page, notFound(2)).click();
  await hold();
  await yes.click();
  await control(page, "back").click();
  await expect(cardOf(page, notFound(2))).toHaveAttribute("aria-disabled", "true");
  await cardOf(page, notFound(2)).click({ force: true });
  await expectCards(page, notFound(2), good);
  await release();
  await expectCards(page, good);
  expect(await isStored(page, listOf([other]))).toBe(true);
  expect(countChanging(recorder)).toBe(0);
});

test("picker: with a list of a newer version the cards open, and a confirmed removal changes nothing and leads to its own screen", async ({
  page,
  server,
  recorder,
}) => {
  const entries = await made(server, "id", "en");
  const [gone, other] = entries as [StoredEntry, StoredEntry];
  const list = listOf(entries, 2);
  await deleteOnServer(server, gone);
  await openWithList(page, list);
  await cardOf(page, notFound(1)).click();
  await control(page, "confirm").click();
  // That screen is not built yet: it says nothing and has a way back.
  await expect(removalText(page)).toHaveCount(0);
  await expect(control(page, "confirm")).toHaveCount(0);
  await control(page, "back").click();
  await expectCards(page, notFound(1), nameOf(looksOf(other), 2));
  await cardOf(page, nameOf(looksOf(other), 2)).click();
  await expectOpened(page, looksOf(other), 2, "en");
  expect(await isStored(page, list)).toBe(true);
  expect(await page.evaluate(() => Object.keys(window.localStorage).sort())).toEqual([
    "stepwise.language",
    "stepwise.profiles",
  ]);
  expect(countChanging(recorder)).toBe(0);
});

test("picker: a fifth profile and more have their cards too", async ({ page, server }) => {
  const entries = await made(server, "id", "en", "id", "en", "id", "en", "id");
  const list = listOf(entries);
  await openWithList(page, list);
  await expectCards(page, ...entries.map((one, at) => nameOf(looksOf(one), at + 1)));
  await cardOf(page, nameOf(looksOf(entries[6] as StoredEntry), 7)).click();
  await expectOpened(page, looksOf(entries[6] as StoredEntry), 7, "id");
  expect(await isStored(page, list)).toBe(true);
});

const sizes = [
  ["tablet upright", 800, 1280],
  ["tablet across", 1280, 800],
  ["laptop", 1366, 768],
] as const;
const boxOf = async (locator: Locator) => {
  const box = await locator.boundingBox();
  if (box === null) {
    throw new Error("It is not on the page.");
  }
  return box;
};

for (const [size, width, height] of sizes) {
  test(`picker: two quick taps on a marked card only ask, and two on the confirmation take one card away: ${size}`, async ({
    page,
    server,
  }) => {
    await page.setViewportSize({ width, height });
    const entries = await made(server, "id", "id", "id", "id", "id");
    for (const one of entries) {
      await deleteOnServer(server, one);
    }
    for (const count of [1, 4, 5]) {
      const list = listOf(entries.slice(0, count));
      await openWithList(page, list);
      await expectCards(page, ...entries.slice(0, count).map(({ mark = 0 }) => notFound(mark)));
      const places = await Promise.all((await cards(page).all()).map(boxOf));
      const {
        x,
        y,
        width: wide,
        height: high,
      } = places.at(-1) ?? { x: 0, y: 0, width: 0, height: 0 };
      await page.mouse.dblclick(x + wide / 2, y + high / 2);
      await expect(removalText(page)).toBeVisible();
      expect(await isStored(page, list)).toBe(true);
      // No card was where the confirmation is now.
      const yes = await boxOf(control(page, "confirm"));
      for (const card of places) {
        const isApart =
          card.x + card.width < yes.x ||
          yes.x + yes.width < card.x ||
          card.y + card.height < yes.y ||
          yes.y + yes.height < card.y;
        expect(isApart).toBe(true);
      }
      await page.mouse.dblclick(yes.x + yes.width / 2, yes.y + yes.height / 2);
      await expectCount(page, count - 1);
      expect(await isStored(page, listOf(entries.slice(0, count - 1)))).toBe(true);
    }
  });

  test(`picker: replaced cards in every state and the question fit the page, with a name, a picture and 48 by 48 for every control: ${size}`, async ({
    page,
    server,
  }) => {
    await page.setViewportSize({ width, height });
    const entries = await made(server, "id", "id", "id", "id", "id");
    // The longest words of both languages.
    const long = { nickname: "curious", avatar: "hedgehog" };
    let isFirst = true;
    await onReading(page, entries, async (route, at) => {
      if (at === 2 || (at === 3 && !isFirst)) {
        await route.fulfill({ status: 401, json: { error: { code: "unauthorized" } } });
      } else if (at === 1) {
        await route.fulfill({ status: 500, body: "" });
      } else if (at !== 4 || isFirst) {
        await route.fulfill(answer(long));
      }
    });
    await openWithList(page, listOf(entries));
    await cardOf(page, notFound(3)).click();
    await refuseLists(page, true);
    await control(page, "confirm").click();
    // All are read again: one becomes unknown, and one waits for its answer.
    isFirst = false;
    await control(page, "enterCode").click();
    await control(page, "back").click();
    const wanted = (language: Language) => [
      nameOf(long, 1, language),
      nameOf(neutral, 2, language, words.notReadable[language], names.tryAgain[language]),
      nameOf(neutral, 3, language, words.notRemoved[language], names.removeCard[language]),
      `${names.tryAgain[language]}, ${nameOf(neutral, 3, language)}`,
      nameOf(long, 4, language, names.notFound[language], names.removeCard[language]),
      nameOf(long, 5, language),
    ];
    const check = async () => {
      await page.waitForFunction(() => [...document.images].every((one) => one.complete));
      for (const button of await page.getByRole("button").all()) {
        const box = await boxOf(button);
        expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(48);
        // Nothing that belongs to a control is outside of it.
        expect(
          await button.evaluate((one) => {
            const outer = one.getBoundingClientRect();
            return [...one.querySelectorAll("*")].every((part) => {
              const { left, right, top, bottom } = part.getBoundingClientRect();
              return (
                left >= outer.left - 0.5 &&
                right <= outer.right + 0.5 &&
                top >= outer.top - 0.5 &&
                bottom <= outer.bottom + 0.5
              );
            });
          }),
        ).toBe(true);
      }
      expect(
        await page.evaluate(() => {
          const { scrollWidth, clientWidth } = document.documentElement;
          return scrollWidth - clientWidth;
        }),
      ).toBe(0);
      expect(isAnyIn(await page.content(), entries), "an ID is in the page").toBe(false);
    };
    for (const language of languages) {
      await page
        .getByRole("button", { name: translations.languages[language].id, exact: true })
        .click();
      await expectCards(page, ...wanted(language));
      for (const button of await cards(page).getByRole("button").all()) {
        expect(await button.locator("img").count()).toBeGreaterThan(0);
      }
      await check();
      for (const [card, text] of [
        [wanted(language)[2], words.removeDeleted[language]],
        [wanted(language)[4], words.removeUnknown[language]],
      ] as const) {
        await cardOf(page, card ?? "").click();
        await expect(page.getByText(text, { exact: true })).toBeVisible();
        const [back, yes] = await page.getByRole("button").all();
        await expect(back as Locator).toHaveAccessibleName(names.back[language]);
        await expect(yes as Locator).toHaveAccessibleName(names.confirm[language]);
        await expect(yes as Locator).toBeInViewport({ ratio: 1 });
        await check();
        await control(page, "back", language).click();
      }
    }
  });
}
