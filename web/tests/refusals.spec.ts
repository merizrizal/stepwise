// Why nothing was sent or saved, on the screens of the build in Chrome, with a real Stepwise
// server: a full browser, no storage, a newer list, unreadable data, and a new player that
// the browser could not store.
//
// The IDs here are real ones of temporary databases. No test gives one, or a stored text,
// to expect(), which would print it. Where an answer is not the server's own, the name of
// the test says "replaced".

import type { Locator, Page } from "@playwright/test";
import { type Language, languages } from "../src/keys.ts";
import { avatarName, nicknameWord } from "../src/text.ts";
import { type ExplanationText, type PictureName, translations } from "../src/translations.ts";
import {
  listOf,
  makeProfiles,
  openWithList,
  type StoredEntry,
  storedList,
} from "./support/profiles.ts";
import { countRows } from "./support/rows.ts";
import { expect, type StepwiseServer, test } from "./support/server.ts";
import { blockStorage, refuseLists, refuseWrites } from "./support/storage.ts";
import type { Recorder } from "./support/test.ts";

const players = "/api/v1/players";
const me = `${players}/me`;
const { explanations: words, pictures: names } = translations;

const control = (page: Page, name: PictureName, language: Language = "id") =>
  page.getByRole("button", { name: names[name][language], exact: true });
const message = (page: Page) => page.getByRole("status").nth(1);
const waiting = (page: Page) =>
  page.getByRole("status").getByRole("img", { name: names.waiting.id, exact: true });
const cards = (page: Page) => page.getByRole("listitem");
// The card of a player that is not saved says so in a control of its own.
const notSavedCards = (page: Page) =>
  cards(page).getByRole("button", { name: new RegExp(`^${names.notSaved.id}, `) });
const removalText = (page: Page) =>
  page.getByText(translations.cards.removeUnknown.id, { exact: true });

const countCreations = (recorder: Recorder) => recorder.sent("POST", players).length;
const countChanging = ({ requests }: Recorder) =>
  requests.filter(({ method }) => method !== "GET").length;
const storedKeys = (page: Page) => page.evaluate(() => Object.keys(window.localStorage).sort());

// Only yes or no, because the text holds the IDs.
const isStored = async (page: Page, list: string) => (await storedList(page)) === list;
const isCopied = (page: Page, list: string) =>
  page.evaluate((text) => localStorage.getItem("stepwise.profiles.backup.1") === text, list);
// Written by this page itself. A page is not told about that, so its screen stays as it is.
const writeList = (page: Page, list: string) =>
  page.evaluate((text) => localStorage.setItem("stepwise.profiles", text), list);

async function made(server: StepwiseServer, count: number): Promise<StoredEntry[]> {
  const profiles = await makeProfiles(
    server,
    ...Array.from({ length: count }, () => "id" as const),
  );
  return profiles.map((profile, at) => ({ profile, mark: at + 1 }));
}

async function deleteOnServer({ origin }: StepwiseServer, { profile }: StoredEntry) {
  const headers = { Authorization: `Bearer ${profile.id()}` };
  const { status } = await fetch(`${origin}${me}`, { method: "DELETE", headers });
  if (status !== 204) {
    throw new Error(`Not deleted: ${status}`);
  }
}

type Explained = readonly [ExplanationText, readonly string[], readonly PictureName[]];

async function looksOf(
  { origin }: StepwiseServer,
  profile: StoredEntry["profile"],
): Promise<{ nickname: string; avatar: string }> {
  const headers = { Authorization: `Bearer ${profile.id()}` };
  const response = await fetch(`${origin}${me}`, { headers });
  if (response.status !== 200) {
    throw new Error(`Not read: ${response.status}`);
  }
  return await response.json();
}

// The text with its pictures, and these controls and no other, the way back first.
async function expectExplained(
  page: Page,
  text: ExplanationText,
  pictures: readonly string[],
  controls: readonly PictureName[],
  language: Language = "id",
): Promise<void> {
  const shown = page.getByText(words[text][language], { exact: true });
  await expect(shown).toBeVisible();
  const drawn = shown.locator("xpath=preceding-sibling::*").locator("img");
  await expect(drawn).toHaveCount(pictures.length);
  for (const [at, file] of pictures.entries()) {
    await expect(drawn.nth(at)).toHaveAttribute("src", new RegExp(`/${file}-`));
    await expect(drawn.nth(at)).toBeVisible();
  }
  const buttons = page.getByRole("button");
  await expect(buttons).toHaveCount(1 + controls.length);
  for (const [at, name] of (["back", ...controls] as const).entries()) {
    await expect(buttons.nth(at)).toHaveAccessibleName(names[name][language]);
    await expect(buttons.nth(at).locator("img")).not.toHaveCount(0);
  }
}
const full = ["full", ["full", "settings", "delete-player"], []] as const;
const noStorage = ["noStorage", ["no-storage"], []] as const;
const newer = ["newer", ["reload"], ["reload", "goOn"]] as const;
const newerAndNotSaved = ["newerAndNotSaved", ["not-saved"], ["goOn"]] as const;
const damaged = ["damaged", ["damaged-data"], []] as const;
const notSaved = ["notSaved", ["not-saved"], ["tryAgain"]] as const;
const notSavedForNewer = ["notSavedForNewer", ["not-saved"], ["goOn"]] as const;

async function expectDidNotWork(page: Page): Promise<void> {
  await expect(message(page)).toHaveText(translations.errors.general.id);
  await expect(message(page).locator("img")).toHaveAttribute("src", /general-error/);
}

// The screen after a player was opened: no card and none of the explanations.
async function expectOpened(page: Page, mark: number): Promise<void> {
  await expect(
    page.getByRole("img", { name: `${names.cue.id} ${mark}`, exact: true }),
  ).toBeVisible();
  await expect(cards(page)).toHaveCount(0);
  for (const text of Object.values(words)) {
    await expect(page.getByText(text.id, { exact: true })).toHaveCount(0);
  }
}

// Lets the server answer a creation, and changes the page before the answer reaches it. So
// everything that is asked before the call has passed. The result gives the ID.
async function changeDuringCreation(
  page: Page,
  change: () => Promise<unknown>,
): Promise<StoredEntry["profile"]> {
  let id = "";
  await page.route(
    `**${players}`,
    async (route) => {
      const response = await route.fetch();
      const body = await response.json().catch(() => undefined);
      id = String(body?.player_id);
      await change();
      await route.fulfill({ response });
    },
    { times: 1 },
  );
  return {
    id() {
      if (!/^[0-9a-f]{32}$/.test(id)) {
        throw new Error("There is no new player.");
      }
      return id;
    },
  };
}

// Holds the lock for every write, as another tab would. The result gives it back.
async function holdWriteLock(page: Page): Promise<() => Promise<void>> {
  await page.evaluate(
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
  return () => page.evaluate(() => Reflect.get(window, "release")());
}

// Until then the time of the wait has not begun, and a replaced clock would move past it.
async function expectWaitForLock(page: Page): Promise<void> {
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const { pending = [] } = await navigator.locks.query();
        return pending.map(({ name }) => name);
      }),
    )
    .toContain("stepwise.profiles.write");
  await expect(waiting(page)).toBeVisible();
}

test("refusals: with 4 stored players and more 'new player' sends nothing, says with a picture that all places are taken, leads back and changes nothing", async ({
  page,
  server,
  recorder,
}) => {
  const five = await made(server, 5);
  for (const count of [4, 5]) {
    const list = listOf(five.slice(0, count));
    await openWithList(page, list);
    for (const _ of [1, 2]) {
      await control(page, "newPlayer").click();
      await expectExplained(page, ...full);
      await expect(message(page)).toBeEmpty();
      await control(page, "back").click();
      await expect(cards(page)).toHaveCount(count);
      await expect(control(page, "newPlayer")).toHaveAttribute("aria-disabled", "false");
      expect(await isStored(page, list)).toBe(true);
    }
    expect(await storedKeys(page)).toEqual(["stepwise.profiles"]);
  }
  expect(countChanging(recorder)).toBe(0);
  expect(countRows(server).players).toBe(5);
});

test("refusals: a fourth player that is stored just before the tap counts, by another tab and unseen by the screen", async ({
  page,
  context,
  server,
  recorder,
}) => {
  const four = await made(server, 4);
  const [three, all] = [listOf(four.slice(0, 3)), listOf(four)];
  const other = await context.newPage();
  await other.goto("/");
  await page.bringToFront();
  for (const from of [page, other]) {
    await openWithList(page, three);
    await expect(cards(page)).toHaveCount(3);
    await writeList(from, all);
    if (from === page) {
      // The screen does not know it, so the count comes from the storage at the tap.
      await expect(cards(page)).toHaveCount(3);
    }
    await control(page, "newPlayer").click();
    await expectExplained(page, ...full);
    await control(page, "back").click();
    await expect(cards(page)).toHaveCount(4);
    expect(await isStored(page, all)).toBe(true);
  }
  expect(countChanging(recorder)).toBe(0);
  expect(countRows(server).players).toBe(4);
});

test("refusals: a marked card counts, and after it was taken away 'new player' creates one", async ({
  page,
  server,
  recorder,
}) => {
  const four = await made(server, 4);
  const [first, gone, ...others] = four as [StoredEntry, StoredEntry, ...StoredEntry[]];
  await deleteOnServer(server, gone);
  await openWithList(page, listOf(four));
  const marked = cards(page).getByRole("button", { name: new RegExp(names.notFound.id) });
  await expect(marked).toHaveCount(1);
  await control(page, "newPlayer").click();
  await expectExplained(page, ...full);
  await control(page, "back").click();
  expect(countChanging(recorder)).toBe(0);
  expect(await isStored(page, listOf(four))).toBe(true);

  await marked.click();
  await control(page, "confirm").click();
  await expect(cards(page)).toHaveCount(3);
  expect(await isStored(page, listOf([first, ...others]))).toBe(true);
  await control(page, "newPlayer").click();
  // The mark of the card that is gone is free again.
  await expectOpened(page, 2);
  await control(page, "back").click();
  await expect(cards(page)).toHaveCount(4);
  expect(countCreations(recorder)).toBe(1);
  expect(countRows(server).players).toBe(4);
});

test("refusals: with a blocked storage, where even reading fails, Play sends nothing, and a picture says that no player can be remembered", async ({
  page,
  server,
  recorder,
}) => {
  await blockStorage(page);
  await page.goto("/");
  expect(
    await page.evaluate(() => {
      try {
        return window.localStorage.length;
      } catch {
        return "blocked";
      }
    }),
  ).toBe("blocked");
  for (const _ of [1, 2]) {
    await control(page, "play").click();
    await expectExplained(page, ...noStorage);
    await control(page, "back").click();
    await expect(control(page, "play")).toBeVisible();
  }
  expect(recorder.requests.filter(({ url }) => url.includes("/api/"))).toEqual([]);
  expect(countRows(server).players).toBe(0);
});

test("refusals: a storage that takes no test value, no due copy or gives no lock stops a creation before the call", async ({
  page,
  server,
  recorder,
}) => {
  await page.clock.install();
  const [one] = (await made(server, 1)) as [StoredEntry];
  const fine = listOf([one]);
  const unreadable = fine.replace("]}", ',{"id":"zz"}]}');
  const cases: [string, string, () => Promise<unknown>][] = [
    ["no test value", fine, () => refuseWrites(page, /^stepwise\.test$/)],
    ["no value at all", fine, () => refuseWrites(page, /./)],
    ["no copy", unreadable, () => refuseWrites(page, /\.backup\./)],
    ["no lock", fine, () => holdWriteLock(page)],
  ];
  for (const [name, list, fault] of cases) {
    await openWithList(page, list);
    await fault();
    await control(page, "newPlayer").click();
    if (name === "no lock") {
      await expectWaitForLock(page);
      await page.clock.fastForward(5_000);
    }
    await expectExplained(page, ...noStorage);
    expect(await isStored(page, list), name).toBe(true);
    expect(await storedKeys(page), name).toEqual(["stepwise.profiles"]);
  }
  expect(countChanging(recorder)).toBe(0);
  expect(countRows(server).players).toBe(1);
});

test("refusals: a new player that the browser cannot store can play, is called not saved, and is stored by the next try that works", async ({
  page,
  server,
  recorder,
}) => {
  const [first] = (await made(server, 1)) as [StoredEntry];
  const before = listOf([first]);
  await openWithList(page, before);
  const profile = await changeDuringCreation(page, () => refuseLists(page, true));
  await control(page, "newPlayer").click();
  await expectExplained(page, ...notSaved);
  // Whose screen it is: the signs of the new player and not the neutral ones.
  await expect(page.getByRole("img", { name: `${names.cue.id} 2`, exact: true })).toBeVisible();
  const { nickname, avatar } = await looksOf(server, profile);
  await expect(page.getByText(nicknameWord(nickname, "id"), { exact: true })).toBeVisible();
  await expect(
    page.getByRole("img", { name: avatarName(avatar, "id"), exact: true }),
  ).toBeVisible();
  expect(countRows(server).players).toBe(2);

  await control(page, "tryAgain").click();
  await expectDidNotWork(page);
  await expectExplained(page, ...notSaved);
  expect(await isStored(page, before)).toBe(true);

  // It plays like any other one, and its card alone says what is the matter.
  await control(page, "back").click();
  await expect(cards(page)).toHaveCount(2);
  await expect(notSavedCards(page)).toHaveCount(1);
  await expect(cards(page).nth(1)).toContainText(names.notSaved.id);
  await cards(page).nth(1).getByRole("button").first().click();
  await expectOpened(page, 2);
  await control(page, "back").click();
  await notSavedCards(page).click();
  await expectExplained(page, ...notSaved);

  await refuseLists(page, false);
  await control(page, "tryAgain").click();
  await expectOpened(page, 2);
  await expect(message(page)).toBeEmpty();
  expect(await isStored(page, listOf([first, { profile, mark: 2 }]))).toBe(true);
  for (const again of [() => control(page, "back").click(), () => page.reload()]) {
    await again();
    await expect(cards(page)).toHaveCount(2);
    await expect(notSavedCards(page)).toHaveCount(0);
  }
  await cards(page).nth(1).getByRole("button").first().click();
  await expectOpened(page, 2);
  // Storing it needed no other creation.
  expect(countCreations(recorder)).toBe(1);
  expect(countChanging(recorder)).toBe(1);
  expect(countRows(server).players).toBe(2);
});

test("refusals: a stored player that cannot be read then, with a replaced answer, leads to its card, which has another try", async ({
  page,
  recorder,
}) => {
  await page.goto("/");
  const profile = await changeDuringCreation(page, () => refuseLists(page, true));
  let isBroken = true;
  await page.route(`**${me}`, (route) =>
    isBroken ? route.fulfill({ status: 500, body: "" }) : route.continue(),
  );
  await control(page, "play").click();
  await expectExplained(page, ...notSaved);
  await refuseLists(page, false);
  await control(page, "tryAgain").click();
  const card = cards(page).getByRole("button");
  await expect(card).toHaveCount(1);
  await expect(card).toHaveAccessibleName(new RegExp(`${names.tryAgain.id}$`));
  expect(await isStored(page, listOf([{ profile }]))).toBe(true);
  isBroken = false;
  await card.click();
  await expect(card).not.toHaveAccessibleName(new RegExp(names.tryAgain.id));
  await card.click();
  await expectOpened(page, 1);
  expect(countCreations(recorder)).toBe(1);
});

for (const way of ["at once", "from its card", "after another refusal"] as const) {
  test(`refusals: a new player and a newer list: ${way} the app offers to go on and no reload, and that tap keeps a copy and stores the player`, async ({
    page,
    server,
    recorder,
  }) => {
    const [first, second] = (await made(server, 2)) as [StoredEntry, StoredEntry];
    await openWithList(page, listOf([first]));
    // The newer app has added one more, and knows something that this one does not.
    const list = listOf([first, second], 2).replace('"mark":2', '"mark":2,"colour":"blue"');
    const profile = await changeDuringCreation(page, () => writeList(page, list));
    await control(page, "newPlayer").click();
    await expectExplained(page, ...notSavedForNewer);
    if (way !== "at once") {
      await control(page, "back").click();
      await expect(cards(page)).toHaveCount(3);
      if (way === "from its card") {
        await notSavedCards(page).click();
        await expectExplained(page, ...notSavedForNewer);
      } else {
        // Fewer than four, so that the newer list is the reason.
        await writeList(page, listOf([first], 2));
        await control(page, "newPlayer").click();
        await expectExplained(page, ...newerAndNotSaved);
      }
    }
    const before = (await storedList(page)) ?? "";
    await expect(control(page, "reload")).toHaveCount(0);
    expect(await storedKeys(page)).not.toContain("stepwise.profiles.backup.1");

    await control(page, "goOn").click();
    const isLate = way === "after another refusal";
    const wanted = listOf([
      first,
      ...(isLate ? [] : [second]),
      // The mark that it had on the screen.
      { profile, mark: 3 },
    ]);
    if (isLate) {
      await expect(control(page, "newPlayer")).toBeVisible();
    } else {
      await expectOpened(page, 3);
      await control(page, "back").click();
    }
    const count = isLate ? 2 : 3;
    expect(await isStored(page, wanted)).toBe(true);
    expect(await isCopied(page, before)).toBe(true);
    for (const again of [async () => {}, () => page.reload()]) {
      await again();
      await expect(cards(page)).toHaveCount(count);
      await expect(notSavedCards(page)).toHaveCount(0);
      expect(await isStored(page, wanted)).toBe(true);
    }
    await cards(page).last().getByRole("button").click();
    await expectOpened(page, 3);
    expect(countCreations(recorder)).toBe(1);
    expect(countRows(server).players).toBe(3);
  });
}

test("refusals: with a newer list nothing is sent or written before the child goes on, a reload keeps it, and afterwards 'new player' works", async ({
  page,
  server,
  recorder,
}) => {
  const entries = await made(server, 2);
  const list = listOf(entries, 2);
  await openWithList(page, list);
  await control(page, "newPlayer").click();
  await expectExplained(page, ...newer);
  await page.evaluate(() => Reflect.set(window, "isOld", true));
  await control(page, "reload").click();
  await expect(cards(page)).toHaveCount(2);
  expect(await page.evaluate(() => "isOld" in window)).toBe(false);
  expect(await storedKeys(page)).toEqual(["stepwise.profiles"]);

  await control(page, "newPlayer").click();
  await control(page, "back").click();
  await expect(cards(page)).toHaveCount(2);
  await control(page, "newPlayer").click();
  // One that cannot be written says so.
  await refuseWrites(page, /\.backup\./);
  await control(page, "goOn").click();
  await expectDidNotWork(page);
  await expectExplained(page, ...newer);
  expect(await isStored(page, list)).toBe(true);
  await refuseWrites(page);
  expect(countChanging(recorder)).toBe(0);

  await control(page, "goOn").click();
  await expect(cards(page)).toHaveCount(2);
  expect(await isStored(page, listOf(entries))).toBe(true);
  expect(await isCopied(page, list)).toBe(true);
  // Going on is not the tap that creates.
  expect(countChanging(recorder)).toBe(0);
  await control(page, "newPlayer").click();
  await expectOpened(page, 3);
  expect(countCreations(recorder)).toBe(1);
  expect(countRows(server).players).toBe(3);
});

test("refusals: while a creation still runs neither a reload nor going on is possible, and afterwards only going on is offered", async ({
  page,
  server,
}) => {
  const entries = await made(server, 2);
  const [gone, other] = entries as [StoredEntry, StoredEntry];
  await deleteOnServer(server, gone);
  await openWithList(page, listOf(entries));
  let release = () => {};
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  let isSent = false;
  const profile = await changeDuringCreation(page, () => {
    isSent = true;
    return released;
  });
  await control(page, "newPlayer").click();
  // The hourglass is there before the call, and a newer list would still prevent that one.
  await expect.poll(() => isSent).toBe(true);
  await expect(waiting(page)).toBeVisible();
  const list = listOf(entries, 2);
  await writeList(page, list);
  await cards(page).first().getByRole("button").click();
  await control(page, "confirm").click();
  await expectExplained(page, ...newer);
  await page.evaluate(() => Reflect.set(window, "isSame", true));
  for (const name of ["reload", "goOn"] as const) {
    await expect(control(page, name)).toHaveAttribute("aria-disabled", "true");
    await control(page, name).click({ force: true });
  }
  await expect(waiting(page)).toBeVisible();
  expect(await isStored(page, list)).toBe(true);
  release();
  await expectExplained(page, ...newerAndNotSaved);
  expect(await page.evaluate(() => Reflect.get(window, "isSame"))).toBe(true);
  await control(page, "goOn").click();
  await expect(cards(page)).toHaveCount(3);
  expect(await isStored(page, listOf([gone, other, { profile, mark: 3 }]))).toBe(true);
});

test("refusals: another try that waits for another tab shows it, does no more at a second tap, ends by itself, and works when the tab is done", async ({
  page,
  recorder,
}) => {
  await page.clock.install();
  await page.goto("/");
  const profile = await changeDuringCreation(page, () => refuseLists(page, true));
  await control(page, "play").click();
  await expectExplained(page, ...notSaved);
  await refuseLists(page, false);
  const again = control(page, "tryAgain");
  let release = await holdWriteLock(page);
  await again.click();
  await expectWaitForLock(page);
  await expect(again).toHaveAttribute("aria-disabled", "true");
  await again.click({ force: true });
  await page.clock.fastForward(5_000);
  await expectDidNotWork(page);
  await expect(waiting(page)).toHaveCount(0);
  await expect(again).toHaveAttribute("aria-disabled", "false");
  await release();
  expect((await storedList(page)) === null).toBe(true);

  // The way back works meanwhile, and the player is stored all the same.
  release = await holdWriteLock(page);
  await again.click();
  await expect(message(page)).toBeEmpty();
  await control(page, "back").click();
  await expect(notSavedCards(page)).toHaveAttribute("aria-disabled", "true");
  await release();
  await expect(notSavedCards(page)).toHaveCount(0);
  await expect(cards(page)).toHaveCount(1);
  expect(await isStored(page, listOf([{ profile }]))).toBe(true);
  expect(countCreations(recorder)).toBe(1);
});

test("refusals: unreadable data is announced on the start screen and explained, is no plain first visit, and stays as it is", async ({
  page,
  server,
  recorder,
}) => {
  const [one] = (await made(server, 1)) as [StoredEntry];
  const notice = control(page, "damagedData");
  for (const [name, list, count] of [
    ["one bad entry", listOf([one]).replace("]}", ',{"id":"zz","mark":2}]}'), 1],
    ["cut off", listOf([one]).slice(0, 40), 0],
    ["another kind of list", "[]", 0],
    ["empty", "", 0],
  ] as const) {
    await openWithList(page, list);
    await expect(cards(page), name).toHaveCount(count);
    await expect(notice, name).toHaveText(names.damagedData.id);
    await expect(notice.locator("img")).toHaveAttribute("src", /damaged-data/);
    await notice.click();
    await expectExplained(page, ...damaged);
    await control(page, "back").click();
    await page.reload();
    await expect(notice, name).toBeVisible();
    expect(await isStored(page, list), name).toBe(true);
    expect(await storedKeys(page), name).toEqual(["stepwise.profiles"]);
  }
  expect(countChanging(recorder)).toBe(0);

  // The first write keeps the text in a copy. Then there is nothing to announce any more.
  await control(page, "play").click();
  await expectOpened(page, 1);
  expect(await isCopied(page, "")).toBe(true);
  await control(page, "back").click();
  await expect(cards(page)).toHaveCount(1);
  await expect(notice).toHaveCount(0);
  // Neither is there on a first visit, nor with a fine or a newer list.
  for (const list of [null, listOf([one]), listOf([one], 2)]) {
    await page.evaluate(() => window.localStorage.clear());
    await (list === null ? page.reload() : openWithList(page, list));
    await expect(control(page, "enterCode")).toBeVisible();
    await expect(notice).toHaveCount(0);
  }
});

const boxOf = async (locator: Locator) => {
  const box = await locator.boundingBox();
  if (box === null) {
    throw new Error("It is not on the page.");
  }
  return box;
};

// Two taps at one place. The second one hits what is there when the explanation has opened,
// and none of its controls is where the control before was.
async function tapTwice(page: Page, target: Locator, wanted: Explained): Promise<void> {
  const tapped = await boxOf(target);
  const [x, y] = [tapped.x + tapped.width / 2, tapped.y + tapped.height / 2];
  await page.mouse.click(x, y);
  await expectExplained(page, ...wanted);
  for (const name of wanted[2]) {
    // The screen can be drawn once more while the first tap is still at work.
    await expect(control(page, name)).toHaveAttribute("aria-disabled", "false");
    const box = await boxOf(control(page, name));
    const isApart =
      tapped.x + tapped.width < box.x ||
      box.x + box.width < tapped.x ||
      tapped.y + tapped.height < box.y ||
      box.y + box.height < tapped.y;
    expect(isApart, name).toBe(true);
  }
  await page.mouse.click(x, y);
  await expectExplained(page, ...wanted);
}

for (const [size, width, height] of [
  ["tablet upright", 800, 1280],
  ["tablet across", 1280, 800],
  ["laptop", 1366, 768],
] as const) {
  test(`refusals: every explanation and the notices fit the page, with a name, a picture and 48 by 48 for every control: ${size}`, async ({
    page,
    server,
  }) => {
    await page.setViewportSize({ width, height });
    const entries = await made(server, 4);
    const check = async (fitsHeight = true) => {
      await page.waitForFunction(() => [...document.images].every((one) => one.complete));
      for (const button of await page.getByRole("button").all()) {
        const box = await boxOf(button);
        expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(48);
        await expect(button).not.toHaveAccessibleName("");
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
      const [wider, higher] = await page.evaluate(() => {
        const { scrollWidth, clientWidth, scrollHeight, clientHeight } = document.documentElement;
        return [scrollWidth - clientWidth, scrollHeight - clientHeight];
      });
      expect(wider).toBe(0);
      if (fitsHeight) {
        expect(higher).toBe(0);
      }
      const html = await page.content();
      expect(entries.some(({ profile }) => html.includes(profile.id()))).toBe(false);
    };
    const inBoth = async (work: (language: Language) => Promise<void>) => {
      for (const language of languages) {
        const name = translations.languages[language].id;
        await page.getByRole("button", { name, exact: true }).click();
        await work(language);
      }
    };
    const explain = async (language: Language, open: Locator, wanted: Explained) => {
      await open.click();
      await expectExplained(page, ...wanted, language);
      await check();
      await control(page, "back", language).click();
    };

    await openWithList(page, listOf(entries));
    await inBoth((language) => explain(language, control(page, "newPlayer", language), full));
    await openWithList(page, listOf(entries.slice(0, 1), 2));
    await inBoth((language) => explain(language, control(page, "newPlayer", language), newer));
    await openWithList(page, listOf(entries.slice(0, 1)).replace("]}", ",{}]}"));
    await inBoth(async (language) => {
      await check();
      await explain(language, control(page, "damagedData", language), damaged);
    });
    await openWithList(page, listOf(entries.slice(0, 1)));
    await refuseWrites(page, /^stepwise\.(?:test|profiles)/);
    await inBoth((language) => explain(language, control(page, "newPlayer", language), noStorage));

    // A player that is not saved, first alone the reason and then because of a newer list.
    await openWithList(page, listOf(entries.slice(0, 1)));
    await changeDuringCreation(page, () => refuseLists(page, true));
    await control(page, "newPlayer", "en").click();
    await expectExplained(page, ...notSaved, "en");
    await control(page, "back", "en").click();
    const card = (language: Language) =>
      cards(page).getByRole("button", { name: new RegExp(`^${names.notSaved[language]}, `) });
    await inBoth(async (language) => {
      await expect(card(language)).toBeVisible();
      await check();
      // It makes its card no wider than the others.
      const [first, second] = await Promise.all((await cards(page).all()).map(boxOf));
      expect(second?.width).toBe(first?.width);
      await explain(language, card(language), notSaved);
    });
    await refuseLists(page, false);
    await writeList(page, listOf(entries.slice(0, 1), 2));
    await inBoth(async (language) => {
      await explain(language, card(language), notSavedForNewer);
      await explain(language, control(page, "newPlayer", language), newerAndNotSaved);
    });
  });

  test(`refusals: the second one of two quick taps neither goes on with a newer list nor opens the page again: ${size}`, async ({
    page,
    server,
    recorder,
  }) => {
    await page.setViewportSize({ width, height });
    const entries = await made(server, 3);
    const [gone] = entries as [StoredEntry];
    await deleteOnServer(server, gone);
    for (const [count, from] of [
      [0, "play"],
      [1, "newPlayer"],
      [3, "newPlayer"],
      [1, "confirm"],
      [3, "confirm"],
    ] as const) {
      const list = listOf(entries.slice(0, count), 2);
      await openWithList(page, list);
      if (from === "confirm") {
        await cards(page).first().getByRole("button").click();
        await expect(removalText(page)).toBeVisible();
      } else if (count > 0) {
        await expect(cards(page).first()).toContainText(names.notFound.id);
      }
      await page.evaluate(() => Reflect.set(window, "isSame", true));
      await tapTwice(page, control(page, from), newer);
      expect(await page.evaluate(() => Reflect.get(window, "isSame"))).toBe(true);
      expect(await isStored(page, list)).toBe(true);
    }
    expect(countChanging(recorder)).toBe(0);

    // Another try beside a card, which the browser could not take away before.
    await openWithList(page, listOf(entries));
    await cards(page).first().getByRole("button").click();
    await refuseLists(page, true);
    await control(page, "confirm").click();
    const beside = cards(page).getByRole("button", { name: new RegExp(`^${names.tryAgain.id}, `) });
    await expect(beside).toBeVisible();
    await refuseLists(page, false);
    const list = listOf(entries, 2);
    await writeList(page, list);
    await tapTwice(page, beside, newer);
    expect(await isStored(page, list)).toBe(true);

    // Another try for a new player, when the list has become a newer one unseen.
    await openWithList(page, listOf(entries.slice(1)));
    await changeDuringCreation(page, () => refuseLists(page, true));
    await control(page, "newPlayer").click();
    await expectExplained(page, ...notSaved);
    await refuseLists(page, false);
    await writeList(page, list);
    await tapTwice(page, control(page, "tryAgain"), notSavedForNewer);
    expect(await isStored(page, list)).toBe(true);
  });
}
