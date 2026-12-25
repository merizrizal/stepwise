// The storage rules in two tabs of one browser, on the build in Chrome with a real Stepwise server
// (WR-K1 to WR-K6, WR-F4, WR-T6, INV-3, INV-4): what is stored after each flow, two tabs that add,
// delete and switch at the same time, the two locks, the check after storing, entries that another
// tab removes, copies, and a list of a newer version.
//
// A test that ends in "with locks" or "without locks" runs as its name says. Without them means that
// they are taken away before the page loads, as a browser without a secure context has none.
//
// Two tabs that write in the same instant can lose one change, also with locks (WR-K2). A tab that
// gets a lock does not always read at once what the other one has just written. These tests cannot
// exclude that window, and no passing run shows that it is closed. The rounds let the answers for
// both tabs come in one moment, and there a last pathway or a removal is now and then lost, with
// locks too. So they ask that no ID is lost, and only count the other changes.
//
// What one tab writes, the other one writes through the app. A test writes a stored text itself only
// for what no tab of this app writes: an old list, a damaged one and one of a newer version.
//
// The IDs and codes here are real ones of temporary databases. So a test compares them and gives only
// numbers and yes or no to expect(), a real code is typed without a locator, and every page is emptied
// before a test ends. Where an answer is delayed it is the server's own; none is replaced.
//
// Not proven here: other browsers and devices, and a page that is closed while it writes.

import type { BrowserContext, Locator, Page } from "@playwright/test";
import type { Language, Pathway } from "../src/keys.ts";
import { profilesKey } from "../src/storage/format.ts";
import { languageKey } from "../src/storage/language.ts";
import { addLockName, writeLockName } from "../src/storage/locks.ts";
import { type ExplanationText, type PictureName, translations } from "../src/translations.ts";
import { type Code, typeCode, useCode } from "./support/codes.ts";
import { listOf, type MadeProfile, makeProfiles, type StoredEntry } from "./support/profiles.ts";
import { countRows } from "./support/rows.ts";
import { expect, type StepwiseServer, test } from "./support/server.ts";
import { blockStorage, refuseLists, refuseWrites } from "./support/storage.ts";
import type { Recorder } from "./support/test.ts";
import {
  afterWrites,
  differences,
  holdLock,
  type LockMode,
  lockModes,
  lockState,
  openTwoPages,
  type Stored,
  storedEntries,
  storedIds,
  type TwoPages,
  watchServer,
} from "./support/two-pages.ts";

const {
  pictures: names,
  pathways: words,
  languages: ownNames,
  cards: cardTexts,
  explanations,
} = translations;
const ages = { explorer: "6–9", builder: "9–12" } as const;
const players = "/api/v1/players";
const me = `${players}/me`;
const recoverPath = `${players}/recover`;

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

// From now on time passes only when the test says so: no check after storing ends, and no wait.
// The clock has to be replaced before the pages were opened.
async function stopClock(page: Page): Promise<void> {
  await page.clock.pauseAt(Date.now() + 10_000);
  stopped.add(page.context());
}

// A tap in either tab. Its tab comes to the front first: Chrome draws a tab that is not in front only
// now and then, and a tap waits for a frame, so there it would take seconds.
async function press(target: Locator): Promise<void> {
  await target.page().bringToFront();
  await target.click();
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
const explained = (page: Page, text: ExplanationText) =>
  page.getByText(explanations[text].id, { exact: true });

const sent = (recorder: Recorder, method: string, path: string) =>
  recorder.sent(method, path).length;
const countChanging = ({ requests }: Recorder) =>
  requests.filter(({ method }) => method !== "GET").length;

async function made(server: StepwiseServer, count: number): Promise<MadeProfile[]> {
  return makeProfiles(server, ...Array.from({ length: count }, () => "id" as const));
}

// An entry of the stored list, from a player or from an ID that the server gave.
function entry(who: MadeProfile | string, mark: number, pathway?: Pathway): StoredEntry {
  const profile = typeof who === "string" ? { id: () => who } : who;
  return pathway === undefined ? { profile, mark } : { profile, mark, pathway };
}

// The stored text with each of these IDs blanked, as a copy is after a removal (WR-K6).
const blanked = (text: string, ...gone: MadeProfile[]) =>
  gone.reduce((left, one) => left.replaceAll(one.id(), "0".repeat(32)), text);

// Another entry that this version of the app cannot use, so that the text is damaged.
const damaged = (list: string, bad = "zz") => list.replace("]}", `,{"id":"${bad}"}]}`);

// A list of a newer version, with more than this version knows and one entry that it cannot use.
const newerList = (entries: StoredEntry[]) =>
  damaged(listOf(entries, 2).replace('"mark":1', '"mark":1,"colour":"blue"'));

const copy = (number: number) => `${profilesKey}.backup.${number}`;

// A text that no tab of this app writes: an old list, a damaged one or a newer one. A page is not
// told about its own write, so it is written in the tab that is not meant to be told.
const writeByHand = (page: Page, list: string) =>
  page.evaluate(([key, value]) => localStorage.setItem(key, value), [profilesKey, list] as const);

const isInAnyValue = (page: Page, who: MadeProfile) =>
  page.evaluate(
    (id) => Object.values(window.localStorage).some((value) => value.includes(id)),
    who.id(),
  );

async function deleteOnServer({ origin }: StepwiseServer, who: MadeProfile): Promise<void> {
  const headers = { Authorization: `Bearer ${who.id()}` };
  const { status } = await fetch(`${origin}${me}`, { method: "DELETE", headers });
  if (status !== 204) {
    throw new Error(`Not deleted: ${status}`);
  }
}

// The start screen with this many cards.
async function expectStart(page: Page, count: number, language: Language = "id"): Promise<void> {
  await expect(control(page, count === 0 ? "play" : "newPlayer", language)).toBeVisible();
  await expect(cards(page)).toHaveCount(count);
}

async function openSettings(
  page: Page,
  at: number,
  pathway: Pathway = "explorer",
  language: Language = "id",
): Promise<void> {
  await press(card(page, at));
  await press(choice(page, pathway, language));
  await press(control(page, "settings", language));
  await expect(control(page, "deletePlayer", language)).toBeVisible();
}

async function openQuestion(
  page: Page,
  at: number,
  pathway: Pathway = "explorer",
  language: Language = "id",
): Promise<void> {
  await openSettings(page, at, pathway, language);
  await press(control(page, "deletePlayer", language));
  await expect(control(page, "confirm", language)).toBeVisible();
}

// The question before a marked card is taken away.
async function openRemovalQuestion(page: Page, at: number): Promise<void> {
  await expect(cards(page).nth(at)).toContainText(names.notFound.id);
  await press(card(page, at));
  await expect(control(page, "confirm")).toBeVisible();
}

async function openEntry(page: Page): Promise<void> {
  await press(control(page, "enterCode"));
  await expect(control(page, "send")).toBeVisible();
}

// The choice of a pathway on the start screen, and back to it. It writes the list when the
// pathway is not the stored one.
async function choose(page: Page, at: number, pathway: Pathway): Promise<void> {
  await press(card(page, at));
  await press(choice(page, pathway));
  await press(control(page, "home"));
}

// A creation or a recovery that did not fail ends on the choice of a pathway.
async function addByCode(page: Page, code: Code): Promise<void> {
  await openEntry(page);
  await typeCode(page, code);
  await press(control(page, "send"));
}

for (const mode of lockModes) {
  test(`storage: after every flow the browser holds the list, the language of the device and nothing else: ${mode}`, async ({
    page,
    server,
    recorder,
  }) => {
    // A player from another device, whose code is entered here.
    const [away] = (await made(server, 1)) as [MadeProfile];
    const watch = await watchServer(page.context());
    const { one, other } = await openTwoPages(page, mode);
    const keeps = (entries: StoredEntry[] | undefined, language?: Language) =>
      expect
        .poll(() =>
          differences(one, {
            ...(entries && { [profilesKey]: listOf(entries) }),
            ...(language && { [languageKey]: language }),
          }),
        )
        .toEqual([]);

    await test.step("a first visit, and the switch on the start screen", async () => {
      await expectStart(one, 0);
      await keeps(undefined);
      await press(switchTo(one, "en"));
      await keeps(undefined, "en");
      await press(switchTo(one, "id"));
      await keeps(undefined, "id");
    });

    await press(control(one, "play"));
    await expect(choice(one, "explorer")).toBeVisible();
    const [first] = watch.returned() as [string];
    await test.step("Play, then a pathway", async () => {
      await keeps([entry(first, 1)], "id");
      await press(choice(one, "explorer"));
      await keeps([entry(first, 1, "explorer")], "id");
    });

    await press(control(one, "home"));
    await press(control(one, "newPlayer"));
    await press(choice(one, "builder"));
    const second = watch.returned()[1] as string;
    const firstTwo = [entry(first, 1, "explorer"), entry(second, 2, "builder")];
    await test.step("'new player', the settings, their switch and a shown code", async () => {
      await keeps(firstTwo, "id");
      await press(control(one, "settings"));
      await press(switchTo(one, "en"));
      await keeps(firstTwo, "en");
      await press(control(one, "showCode", "en"));
      await press(control(one, "confirm", "en"));
      await expect(one.locator("main ol > li")).toHaveCount(6);
      await keeps(firstTwo, "en");
      await press(control(one, "back", "en"));
      await press(control(one, "home", "en"));
      await press(switchTo(one, "id"));
      await keeps(firstTwo, "id");
    });

    await test.step("a recovery", async () => {
      await addByCode(one, away.code);
      await press(choice(one, "explorer"));
      await keeps([...firstTwo, entry(away, 3, "explorer")], "id");
      await press(control(one, "home"));
    });

    await test.step("a delete", async () => {
      // The second player speaks English now, and opening it switches the device.
      await openQuestion(one, 1, "builder", "en");
      await press(control(one, "confirm", "en"));
      await expectStart(one, 2, "en");
      await keeps([entry(first, 1, "explorer"), entry(away, 3, "explorer")], "en");
      await press(switchTo(one, "id"));
    });

    await test.step("the removal of a card, then the delete of the last player", async () => {
      await deleteOnServer(server, { id: () => first } as MadeProfile);
      await one.reload();
      await openRemovalQuestion(one, 0);
      await press(control(one, "confirm"));
      await expectStart(one, 1);
      await keeps([entry(away, 3, "explorer")], "id");
      await openQuestion(one, 0);
      await press(control(one, "confirm"));
      await expectStart(one, 0);
      await keeps([], "id");
      await expectStart(other, 0);
    });

    expect([sent(recorder, "POST", players), sent(recorder, "POST", recoverPath)]).toEqual([2, 1]);
    expect(sent(recorder, "DELETE", me)).toBe(2);
    expect(countRows(server).players).toBe(0);
  });

  test(`storage: with a storage that is blocked in both tabs, neither Play in one nor 'send' in the other makes a call, and the code stays good: ${mode}`, async ({
    page,
    server,
    recorder,
  }) => {
    const [away] = (await made(server, 1)) as [MadeProfile];
    const { one, other } = await openTwoPages(page, mode, { prepare: blockStorage });
    await press(control(one, "play"));
    await expect(explained(one, "noStorage")).toBeVisible();
    await addByCode(other, away.code);
    await expect(explained(other, "noStorage")).toBeVisible();
    // Their number only: the body of a request can hold the code.
    expect(recorder.requests.filter(({ url }) => url.includes("/api/")).length).toBe(0);
    expect(countRows(server).players).toBe(1);
    expect((await useCode(server, away.code)).isFor(away)).toBe(true);
  });

  test(`storage: a new player and a recovered one whose write fails after the call stay usable in their tab and out of the storage, and another try stores them: ${mode}`, async ({
    page,
    server,
    recorder,
  }) => {
    const [first, away] = (await made(server, 2)) as [MadeProfile, MadeProfile];
    const before = listOf([entry(first, 1, "explorer")]);
    const watch = await watchServer(page.context());
    const { one, other } = await openTwoPages(page, mode, { list: before });
    const added: StoredEntry[] = [entry(first, 1, "explorer")];

    for (const [at, way] of (["creation", "recovery"] as const).entries()) {
      const unchanged = listOf(added);
      await expectStart(one, at + 1);
      if (way === "recovery") {
        await openEntry(one);
        await typeCode(one, away.code);
      }
      // The write fails that comes after the answer, and no other one.
      watch.hold([way]);
      await press(control(one, way === "creation" ? "newPlayer" : "send"));
      await expect.poll(() => watch.held()).toBe(1);
      await refuseLists(one, true);
      watch.release();
      await expect(explained(one, "notSaved")).toBeVisible();
      // Nothing has set the language of the device before the first player was opened.
      const language: Record<string, string> = at === 0 ? {} : { [languageKey]: "id" };
      expect(await differences(one, { [profilesKey]: unchanged, ...language })).toEqual([]);
      await expectStart(other, at + 1);

      await refuseLists(one, false);
      await press(control(one, "tryAgain"));
      await expect(choice(one, "explorer")).toBeVisible();
      added.push(entry(watch.returned()[at] as string, at + 2));
      await expect
        .poll(() => differences(one, { [profilesKey]: listOf(added), [languageKey]: "id" }))
        .toEqual([]);
      await expectStart(other, at + 2);
      await press(control(one, "back"));
    }
    expect(watch.returned()[1] === away.id()).toBe(true);
    expect([sent(recorder, "POST", players), sent(recorder, "POST", recoverPath)]).toEqual([1, 1]);
    expect(countRows(server).players).toBe(3);
  });

  test(`storage: damaged, partly damaged and newer data stay as they are in both tabs until a write, which keeps the exact text in a copy and every usable player in the list: ${mode}`, async ({
    page,
    server,
  }) => {
    const [a, b] = (await made(server, 2)) as [MadeProfile, MadeProfile];
    const both = [entry(a, 1, "explorer"), entry(b, 2, "explorer")];
    const watch = await watchServer(page.context());
    const { one, other } = await openTwoPages(page, mode);
    const load = async (text: string, shown: number) => {
      await one.evaluate(() => window.localStorage.clear());
      await writeByHand(one, text);
      await one.reload();
      await other.reload();
      for (const tab of [one, other]) {
        await expectStart(tab, shown);
      }
      expect(await differences(one, { [profilesKey]: text })).toEqual([]);
    };
    const keeps = (entries: StoredEntry[], text: string) =>
      expect
        .poll(() =>
          differences(one, {
            [profilesKey]: listOf(entries),
            [copy(1)]: text,
            [languageKey]: "id",
          }),
        )
        .toEqual([]);

    await test.step("damaged: nothing can be read", async () => {
      const text = listOf(both).slice(0, 40);
      await load(text, 0);
      for (const tab of [one, other]) {
        await expect(control(tab, "damagedData")).toBeVisible();
      }
      await press(control(one, "play"));
      await expect(choice(one, "explorer")).toBeVisible();
      await keeps([entry(watch.returned()[0] as string, 1)], text);
      await expectStart(other, 1);
    });

    await test.step("partly damaged: one entry cannot be read", async () => {
      const text = damaged(listOf(both));
      await load(text, 2);
      for (const tab of [one, other]) {
        await expect(control(tab, "damagedData")).toBeVisible();
      }
      await choose(other, 1, "builder");
      await keeps([entry(a, 1, "explorer"), entry(b, 2, "builder")], text);
      await expect(control(one, "damagedData")).toHaveCount(0);
      await expectStart(one, 2);
    });

    await test.step("a newer version: the players open, and going on writes", async () => {
      const text = listOf(both, 2).replace('"mark":1', '"mark":1,"colour":"blue"');
      await load(text, 2);
      await choose(other, 0, "builder");
      await afterWrites(other);
      expect(await differences(one, { [profilesKey]: text, [languageKey]: "id" })).toEqual([]);
      await press(control(one, "newPlayer"));
      await expect(explained(one, "newer")).toBeVisible();
      await press(control(one, "goOn"));
      await expectStart(one, 2);
      await keeps(both, text);
    });
    expect(countRows(server).players).toBe(3);
  });

  test(`storage: a second damaged value, met in the other tab, gets a second copy and leaves the first one unchanged: ${mode}`, async ({
    page,
    server,
  }) => {
    const [a, b] = (await made(server, 2)) as [MadeProfile, MadeProfile];
    const first = damaged(listOf([entry(a, 1, "explorer"), entry(b, 2, "explorer")]));
    const { one, other } = await openTwoPages(page, mode, { list: first });
    await choose(one, 0, "builder");
    const fine = listOf([entry(a, 1, "builder"), entry(b, 2, "explorer")]);
    await expect
      .poll(() => differences(one, { [profilesKey]: fine, [copy(1)]: first, [languageKey]: "id" }))
      .toEqual([]);

    const second = damaged(fine, "yy");
    await writeByHand(one, second);
    await expect(control(other, "damagedData")).toBeVisible();
    await choose(other, 1, "builder");
    await expect
      .poll(() =>
        differences(one, {
          [profilesKey]: listOf([entry(a, 1, "builder"), entry(b, 2, "builder")]),
          [copy(1)]: first,
          [copy(2)]: second,
          [languageKey]: "id",
        }),
      )
      .toEqual([]);
  });

  test(`storage: a copy that cannot be written stops the list write, and a creation and a recovery before their call: ${mode}`, async ({
    page,
    server,
    recorder,
  }) => {
    const [a, away] = (await made(server, 2)) as [MadeProfile, MadeProfile];
    const list = damaged(listOf([entry(a, 1, "explorer")]));
    const watch = await watchServer(page.context());
    const { one } = await openTwoPages(page, mode, { list });
    const unchanged = { [profilesKey]: list, [languageKey]: "id" };
    await refuseWrites(one, /\.backup\./);

    await test.step("the list write of a pathway", async () => {
      await press(card(one, 0));
      await press(choice(one, "builder"));
      await expect(control(one, "settings")).toBeVisible();
      await afterWrites(one);
      expect(await differences(one, unchanged)).toEqual([]);
      await press(control(one, "home"));
    });
    await test.step("a creation", async () => {
      await press(control(one, "newPlayer"));
      await expect(explained(one, "noStorage")).toBeVisible();
      expect(await differences(one, unchanged)).toEqual([]);
      await press(control(one, "back"));
    });
    await test.step("a recovery", async () => {
      await addByCode(one, away.code);
      await expect(explained(one, "noStorage")).toBeVisible();
      expect(await differences(one, unchanged)).toEqual([]);
      await press(control(one, "back"));
    });
    expect(countChanging(recorder)).toBe(0);
    expect(countRows(server).players).toBe(2);

    // With the copy it works, and it was the copy alone that was refused.
    await refuseWrites(one);
    await press(control(one, "newPlayer"));
    await expect(choice(one, "explorer")).toBeVisible();
    const added = [entry(a, 1, "explorer"), entry(watch.returned()[0] as string, 2)];
    expect(
      await differences(one, {
        [profilesKey]: listOf(added),
        [copy(1)]: list,
        [languageKey]: "id",
      }),
    ).toEqual([]);
    expect((await useCode(server, away.code)).isFor(away)).toBe(true);
  });

  test(`storage: a confirmed delete in one tab and a confirmed card removal in the other blank that ID in every copy and leave the other IDs there: ${mode}`, async ({
    page,
    server,
  }) => {
    const [a, b, c] = (await made(server, 3)) as [MadeProfile, MadeProfile, MadeProfile];
    const first = damaged(
      listOf([entry(a, 1, "explorer"), entry(b, 2, "explorer"), entry(c, 3, "explorer")]),
    );
    const { one, other } = await openTwoPages(page, mode, { list: first });
    await choose(one, 0, "builder");
    await afterWrites(one);
    await expectStart(other, 3);
    const second = damaged(
      listOf([entry(a, 1, "builder"), entry(b, 2, "explorer"), entry(c, 3, "explorer")]),
      "yy",
    );
    await writeByHand(one, second);
    await choose(other, 1, "builder");
    const copies = { [copy(1)]: first, [copy(2)]: second, [languageKey]: "id" };
    const three = listOf([entry(a, 1, "builder"), entry(b, 2, "builder"), entry(c, 3, "explorer")]);
    await expect.poll(() => differences(one, { [profilesKey]: three, ...copies })).toEqual([]);

    await test.step("the delete, in the other tab", async () => {
      await openQuestion(other, 0, "builder");
      await press(control(other, "confirm"));
      await expectStart(other, 2);
      await expectStart(one, 2);
      expect(
        await differences(one, {
          [profilesKey]: listOf([entry(b, 2, "builder"), entry(c, 3, "explorer")]),
          [copy(1)]: blanked(first, a),
          [copy(2)]: blanked(second, a),
          [languageKey]: "id",
        }),
      ).toEqual([]);
    });
    await test.step("the removal of a card, in this tab", async () => {
      await deleteOnServer(server, b);
      await one.reload();
      await openRemovalQuestion(one, 0);
      await press(control(one, "confirm"));
      await expectStart(one, 1);
      await expectStart(other, 1);
      expect(
        await differences(one, {
          [profilesKey]: listOf([entry(c, 3, "explorer")]),
          [copy(1)]: blanked(first, a, b),
          [copy(2)]: blanked(second, a, b),
          [languageKey]: "id",
        }),
      ).toEqual([]);
    });
    // The ID that stays is still in both copies.
    expect([await isInAnyValue(one, a), await isInAnyValue(one, b)]).toEqual([false, false]);
    expect(countRows(server).players).toBe(1);
  });

  test(`storage: five stored players are shown in both tabs and block 'new player' and code entry: ${mode}`, async ({
    page,
    server,
    recorder,
  }) => {
    const all = await made(server, 6);
    const [away] = all.splice(5) as [MadeProfile];
    const list = listOf(all.map((one, at) => entry(one, at + 1, "explorer")));
    const { one, other } = await openTwoPages(page, mode, { list });
    for (const tab of [one, other]) {
      await expectStart(tab, 5);
    }
    await press(control(one, "newPlayer"));
    await expect(explained(one, "full")).toBeVisible();
    await press(control(other, "enterCode"));
    await expect(explained(other, "full")).toBeVisible();
    expect(await differences(one, { [profilesKey]: list })).toEqual([]);
    expect(countChanging(recorder)).toBe(0);
    expect((await useCode(server, away.code)).isFor(away)).toBe(true);
  });
}

// The one that waits can still read the old list in the moment in which it gets the add lock. So
// the app looks for space once more before it sends, after its work under the write lock.
test("storage: three players in both tabs and one more added in each, with locks: one is added, and the other one waits for it and is then refused without a request", async ({
  page,
  server,
  recorder,
}) => {
  const three = await made(server, 3);
  const entries = three.map((one, at) => entry(one, at + 1, "explorer"));
  const watch = await watchServer(page.context());
  const { one, other } = await openTwoPages(page, "with locks", { list: listOf(entries) });
  for (const tab of [one, other]) {
    await expectStart(tab, 3);
  }

  watch.hold(["creation"]);
  await press(control(one, "newPlayer"));
  await expect.poll(() => watch.held()).toBe(1);
  await press(control(other, "newPlayer"));
  await expect.poll(() => lockState(one, addLockName)).toEqual({ held: 1, pending: 1 });
  await expect(waiting(other)).toBeVisible();
  watch.release();
  await expect(choice(one, "explorer")).toBeVisible();
  await expect(explained(other, "full")).toBeVisible();

  const [fourth] = watch.returned() as [string];
  expect(
    await differences(one, {
      [profilesKey]: listOf([...entries, entry(fourth, 4)]),
      [languageKey]: "id",
    }),
  ).toEqual([]);
  await press(control(other, "back"));
  await expectStart(other, 4);
  expect(sent(recorder, "POST", players)).toBe(1);
  expect(countRows(server).players).toBe(4);
});

test("storage: three players in both tabs and one more added in each, without locks: both are kept, five cards stand in both tabs, and no more can be added", async ({
  page,
  server,
  recorder,
}) => {
  const all = await made(server, 4);
  const [away] = all.splice(3) as [MadeProfile];
  const list = listOf(all.map((one, at) => entry(one, at + 1, "explorer")));
  const watch = await watchServer(page.context());
  const { one, other } = await openTwoPages(page, "without locks", { list });
  for (const tab of [one, other]) {
    await expectStart(tab, 3);
  }

  // Both have passed the check for space when both answers are kept back.
  watch.hold(["creation"]);
  await Promise.all([control(one, "newPlayer").click(), control(other, "newPlayer").click()]);
  await expect.poll(() => watch.held()).toBe(2);
  watch.release();
  for (const tab of [one, other]) {
    await expect(choice(tab, "explorer")).toBeVisible();
    await press(control(tab, "back"));
    await expectStart(tab, 5);
  }
  const wanted = [...all.map((profile) => profile.id()), ...watch.returned()].sort();
  expect(wanted.length).toBe(5);
  expect((await storedIds(one)).sort().join() === wanted.join()).toBe(true);
  for (const tab of [one, other]) {
    await tab.reload();
    await expectStart(tab, 5);
  }

  await press(control(one, "newPlayer"));
  await expect(explained(one, "full")).toBeVisible();
  await press(control(other, "enterCode"));
  await expect(explained(other, "full")).toBeVisible();
  expect([sent(recorder, "POST", players), sent(recorder, "POST", recoverPath)]).toEqual([2, 0]);
  expect(countRows(server).players).toBe(6);
  expect((await useCode(server, away.code)).isFor(away)).toBe(true);
});

for (const mode of lockModes) {
  test(`storage: while a creation in one tab waits for its answer, a delete in the other tab finishes: ${mode}`, async ({
    page,
    server,
    recorder,
  }) => {
    const [a, b] = (await made(server, 2)) as [MadeProfile, MadeProfile];
    const watch = await watchServer(page.context());
    const list = listOf([entry(a, 1, "explorer"), entry(b, 2, "explorer")]);
    const { one, other } = await openTwoPages(page, mode, { list });
    await expectStart(one, 2);

    watch.hold(["creation"], { page: one });
    await press(control(one, "newPlayer"));
    await expect.poll(() => watch.held()).toBe(1);
    if (mode === "with locks") {
      expect(await lockState(one, addLockName)).toEqual({ held: 1, pending: 0 });
    }
    await openQuestion(other, 0);
    await press(control(other, "confirm"));
    await expectStart(other, 1);
    const left = listOf([entry(b, 2, "explorer")]);
    expect(await differences(one, { [profilesKey]: left, [languageKey]: "id" })).toEqual([]);
    await expect(waiting(one)).toBeVisible();
    expect(watch.held()).toBe(1);
    expect(sent(recorder, "DELETE", me)).toBe(1);

    watch.release();
    await expect(choice(one, "explorer")).toBeVisible();
    const added = [entry(b, 2, "explorer"), entry(watch.returned()[0] as string, 1)];
    expect(await differences(one, { [profilesKey]: listOf(added), [languageKey]: "id" })).toEqual(
      [],
    );
    await expectStart(other, 2);
    expect(countRows(server).players).toBe(2);
  });

  for (const way of ["a creation", "a recovery"] as const) {
    test(`storage: an old list that the other tab writes right after ${way} was stored does not keep the new ID out: it comes back: ${mode}`, async ({
      page,
      server,
    }) => {
      await page.clock.install();
      const [a, c, away] = (await made(server, 3)) as [MadeProfile, MadeProfile, MadeProfile];
      const old = listOf([entry(a, 1, "explorer")]);
      const watch = await watchServer(page.context());
      const { one, other } = await openTwoPages(page, mode, { list: old });
      await expectStart(one, 1);
      // So the time of the check does not run out by itself.
      await stopClock(one);
      if (way === "a creation") {
        await press(control(one, "newPlayer"));
      } else {
        await addByCode(one, away.code);
      }
      await expect(choice(one, "explorer")).toBeVisible();
      const [added] = watch.returned() as [string];
      const whole = listOf([entry(a, 1, "explorer"), entry(added, 2)]);
      const keeps = (list: string) =>
        expect
          .poll(() => differences(one, { [profilesKey]: list, [languageKey]: "id" }))
          .toEqual([]);
      await keeps(whole);

      await writeByHand(other, old);
      await keeps(whole);
      await expectStart(other, 2);

      // The check is for a short time. Afterwards this tab writes nothing back.
      await one.clock.runFor(5_000);
      await afterWrites(one);
      const later = listOf([entry(a, 1, "explorer"), entry(c, 3, "explorer")]);
      await writeByHand(other, later);
      await press(control(one, "back"));
      await expectStart(one, 2);
      await expect(one.getByRole("img", { name: `${names.cue.id} 3`, exact: true })).toBeVisible();
      await keeps(later);
    });
  }

  test(`storage: a player that is deleted in the same tab right after it was stored does not come back: ${mode}`, async ({
    page,
    server,
    recorder,
  }) => {
    await page.clock.install();
    const [a, c] = (await made(server, 2)) as [MadeProfile, MadeProfile];
    const old = listOf([entry(a, 1, "explorer")]);
    const watch = await watchServer(page.context());
    const { one, other } = await openTwoPages(page, mode, { list: old });
    await expectStart(one, 1);
    // So the time of the check does not run out by itself.
    await stopClock(one);
    await press(control(one, "newPlayer"));
    await press(choice(one, "explorer"));
    await press(control(one, "settings"));
    await press(control(one, "deletePlayer"));
    await press(control(one, "confirm"));
    await expectStart(one, 1);
    const [added] = watch.returned() as [string];
    expect(watch.deleted()[0] === added).toBe(true);
    expect(await differences(one, { [profilesKey]: old, [languageKey]: "id" })).toEqual([]);

    // A write of the other tab makes this one look for the ID it has stored. The other tab
    // adds a player by its code.
    await addByCode(other, c.code);
    await press(choice(other, "explorer"));
    await press(control(other, "home"));
    await expectStart(one, 2);
    const next = listOf([entry(a, 1, "explorer"), entry(c, 2, "explorer")]);
    const unchanged = { [profilesKey]: next, [languageKey]: "id" };
    await afterWrites(one);
    expect(await differences(one, unchanged)).toEqual([]);
    // And once more at the end of the time of the check.
    await one.clock.runFor(5_000);
    await afterWrites(one);
    expect(await differences(one, unchanged)).toEqual([]);
    await expectStart(one, 2);
    await expectStart(other, 2);
    expect(sent(recorder, "DELETE", me)).toBe(1);
    expect(countRows(server).players).toBe(2);
  });
}

// While another tab holds the write lock: one test for each reason for which this app writes the
// list. Only the repair of a mark has no test here, for no screen of the app asks for it. The
// waiting ends by the replaced clock, after the time that the app gives the lock.

// Lets the write lock be waited for and lets the wait end, with a waiting sign or without one.
async function waitOut(page: Page, sign: "with a sign" | "without a sign"): Promise<void> {
  await expect.poll(() => lockState(page, writeLockName)).toEqual({ held: 1, pending: 1 });
  await expect(waiting(page)).toHaveCount(sign === "with a sign" ? 1 : 0);
  await page.clock.fastForward(5_000);
  await expect.poll(() => lockState(page, writeLockName)).toEqual({ held: 1, pending: 0 });
}

test("storage: while another tab holds the write lock, 'new player' and 'send' make no call, no copy and no change of the list, also with damaged data, and the code stays good: with locks", async ({
  page,
  server,
  recorder,
}) => {
  await page.clock.install();
  const [a, away] = (await made(server, 2)) as [MadeProfile, MadeProfile];
  const list = damaged(listOf([entry(a, 1, "explorer")]));
  const watch = await watchServer(page.context());
  const { one, other } = await openTwoPages(page, "with locks", { list });
  await expectStart(one, 1);
  const release = await holdLock(other, writeLockName);

  await press(control(one, "newPlayer"));
  await waitOut(one, "with a sign");
  await expect(explained(one, "noStorage")).toBeVisible();
  expect(await differences(one, { [profilesKey]: list })).toEqual([]);
  await press(control(one, "back"));

  await addByCode(one, away.code);
  await waitOut(one, "with a sign");
  await expect(explained(one, "noStorage")).toBeVisible();
  expect(await differences(one, { [profilesKey]: list })).toEqual([]);
  expect(countChanging(recorder)).toBe(0);
  expect(countRows(server).players).toBe(2);
  await press(control(one, "back"));

  // It was the lock alone. Now the text that cannot all be used is copied first.
  await release();
  await press(control(one, "newPlayer"));
  await expect(choice(one, "explorer")).toBeVisible();
  const added = entry(watch.returned()[0] as string, 2);
  expect(
    await differences(one, {
      [profilesKey]: listOf([entry(a, 1, "explorer"), added]),
      [copy(1)]: list,
      [languageKey]: "id",
    }),
  ).toEqual([]);
  expect((await useCode(server, away.code)).isFor(away)).toBe(true);
});

for (const way of ["a creation", "a recovery"] as const) {
  test(`storage: while another tab holds the write lock, the write after the answer of ${way} and another try change nothing, the player is called not saved, and a try without the lock stores it: with locks`, async ({
    page,
    server,
    recorder,
  }) => {
    await page.clock.install();
    const [a, away] = (await made(server, 2)) as [MadeProfile, MadeProfile];
    const list = listOf([entry(a, 1, "explorer")]);
    const watch = await watchServer(page.context());
    const { one, other } = await openTwoPages(page, "with locks", { list });
    await expectStart(one, 1);
    if (way === "a recovery") {
      await openEntry(one);
      await typeCode(one, away.code);
    }
    watch.hold(["creation", "recovery"]);
    await press(control(one, way === "a creation" ? "newPlayer" : "send"));
    await expect.poll(() => watch.held()).toBe(1);
    const release = await holdLock(other, writeLockName);
    watch.release();
    await waitOut(one, "with a sign");
    await expect(explained(one, "notSaved")).toBeVisible();
    expect(await differences(one, { [profilesKey]: list })).toEqual([]);

    await press(control(one, "tryAgain"));
    await waitOut(one, "with a sign");
    await expect(message(one)).toHaveText(translations.errors.general.id);
    expect(await differences(one, { [profilesKey]: list })).toEqual([]);
    await expectStart(other, 1);

    await release();
    await press(control(one, "tryAgain"));
    await expect(choice(one, "explorer")).toBeVisible();
    const added = entry(watch.returned()[0] as string, 2);
    await expect
      .poll(() =>
        differences(one, {
          [profilesKey]: listOf([entry(a, 1, "explorer"), added]),
          [languageKey]: "id",
        }),
      )
      .toEqual([]);
    await expectStart(other, 2);
    expect(sent(recorder, "POST", way === "a creation" ? players : recoverPath)).toBe(1);
  });
}

for (const removal of ["a delete", "the removal of a card"] as const) {
  test(`storage: while another tab holds the write lock, ${removal} changes neither the list nor a copy and leaves the marked card, and a second try without the lock takes it away: with locks`, async ({
    page,
    server,
    recorder,
  }) => {
    await page.clock.install();
    const [x, y] = (await made(server, 2)) as [MadeProfile, MadeProfile];
    const first = damaged(listOf([entry(x, 1, "explorer"), entry(y, 2, "explorer")]));
    const isCard = removal === "the removal of a card";
    if (isCard) {
      await deleteOnServer(server, x);
    }
    const { one, other } = await openTwoPages(page, "with locks", { list: first });
    // The write of a pathway makes a copy, which then holds both IDs.
    await choose(one, 1, "builder");
    const kept = listOf([entry(x, 1, "explorer"), entry(y, 2, "builder")]);
    const whole = { [profilesKey]: kept, [copy(1)]: first, [languageKey]: "id" };
    await expect.poll(() => differences(one, whole)).toEqual([]);
    await (isCard ? openRemovalQuestion(one, 0) : openQuestion(one, 0));

    const release = await holdLock(other, writeLockName);
    await press(control(one, "confirm"));
    await waitOut(one, "with a sign");
    await expectStart(one, 2);
    await expect(cards(one).first()).toContainText(cardTexts.notRemoved.id);
    expect(await differences(one, whole)).toEqual([]);

    await release();
    await press(
      cards(one)
        .first()
        .getByRole("button", { name: new RegExp(`^${names.tryAgain.id}, `) }),
    );
    await expectStart(one, 1);
    await expectStart(other, 1);
    expect(
      await differences(one, {
        [profilesKey]: listOf([entry(y, 2, "builder")]),
        [copy(1)]: blanked(first, x),
        [languageKey]: "id",
      }),
    ).toEqual([]);
    expect(sent(recorder, "DELETE", me)).toBe(isCard ? 0 : 1);
  });
}

test("storage: while another tab holds the write lock, the choice of a pathway changes nothing, the map opens without a waiting sign, and it is not written later: with locks", async ({
  page,
  server,
}) => {
  await page.clock.install();
  const [a] = (await made(server, 1)) as [MadeProfile];
  const list = listOf([entry(a, 1, "explorer")]);
  const { one, other } = await openTwoPages(page, "with locks", { list });
  await press(card(one, 0));
  await expect(choice(one, "builder")).toBeVisible();
  const release = await holdLock(other, writeLockName);
  await press(choice(one, "builder"));
  await expect(control(one, "settings")).toBeVisible();
  await waitOut(one, "without a sign");
  await release();
  await afterWrites(one);
  expect(await differences(one, { [profilesKey]: list, [languageKey]: "id" })).toEqual([]);
});

test("storage: while another tab holds the write lock, the check after storing does not change an old list, and it brings the ID back when the lock is given back: with locks", async ({
  page,
  server,
}) => {
  await page.clock.install();
  const [a] = (await made(server, 1)) as [MadeProfile];
  const old = listOf([entry(a, 1, "explorer")]);
  const watch = await watchServer(page.context());
  const { one, other } = await openTwoPages(page, "with locks", { list: old });
  await expectStart(one, 1);
  await stopClock(one);
  await press(control(one, "newPlayer"));
  await expect(choice(one, "explorer")).toBeVisible();
  const whole = listOf([entry(a, 1, "explorer"), entry(watch.returned()[0] as string, 2)]);
  const keeps = (list: string) =>
    expect.poll(() => differences(one, { [profilesKey]: list, [languageKey]: "id" })).toEqual([]);
  await keeps(whole);

  const release = await holdLock(other, writeLockName);
  await writeByHand(other, old);
  await expect.poll(() => lockState(one, writeLockName)).toEqual({ held: 1, pending: 1 });
  await keeps(old);
  await release();
  await keeps(whole);
});

test("storage: while another tab holds the write lock, going on with a newer list writes neither a copy nor the list, and works when the lock is free: with locks", async ({
  page,
  server,
  recorder,
}) => {
  await page.clock.install();
  const [a] = (await made(server, 1)) as [MadeProfile];
  const usable = [entry(a, 1, "explorer")];
  const newer = newerList(usable);
  const { one, other } = await openTwoPages(page, "with locks", { list: newer });
  await expectStart(one, 1);
  await press(control(one, "newPlayer"));
  await expect(explained(one, "newer")).toBeVisible();
  const release = await holdLock(other, writeLockName);
  await press(control(one, "goOn"));
  await waitOut(one, "with a sign");
  await expect(message(one)).toHaveText(translations.errors.general.id);
  expect(await differences(one, { [profilesKey]: newer })).toEqual([]);

  await release();
  await press(control(one, "goOn"));
  await expectStart(one, 1);
  expect(await differences(one, { [profilesKey]: listOf(usable), [copy(1)]: newer })).toEqual([]);
  expect(countChanging(recorder)).toBe(0);
});

// Another tab removes an earlier entry, so every later one moves up a place.
async function removeEarlier(other: Page): Promise<void> {
  await openQuestion(other, 0);
  await press(control(other, "confirm"));
}

interface Three extends TwoPages {
  readonly a: MadeProfile;
  readonly b: MadeProfile;
  readonly c: MadeProfile;
}

async function three(page: Page, server: StepwiseServer, mode: LockMode): Promise<Three> {
  const [a, b, c] = (await made(server, 3)) as [MadeProfile, MadeProfile, MadeProfile];
  const list = listOf([a, b, c].map((one, at) => entry(one, at + 1, "explorer")));
  const tabs = await openTwoPages(page, mode, { list });
  await expectStart(tabs.one, 3);
  return { ...tabs, a, b, c };
}

// Only the second one of three is left, in both tabs. Without a language no player was opened.
async function expectOnlyMiddle({ one, other, b }: Three, language?: Language): Promise<void> {
  const left = listOf([entry(b, 2, "explorer")]);
  await expect
    .poll(() =>
      differences(one, { [profilesKey]: left, ...(language && { [languageKey]: language }) }),
    )
    .toEqual([]);
  await expectStart(other, 1);
}

for (const mode of lockModes) {
  test(`storage: another tab removes an earlier entry while a delete waits for its answer: only the confirmed player goes: ${mode}`, async ({
    page,
    server,
    recorder,
  }) => {
    const watch = await watchServer(page.context());
    const tabs = await three(page, server, mode);
    const { one, other } = tabs;
    await openQuestion(one, 2);
    watch.hold(["deletion"], { page: one });
    await press(control(one, "confirm"));
    await expect.poll(() => watch.held()).toBe(1);
    await removeEarlier(other);
    await expectStart(other, 2);
    watch.release();
    await expectStart(one, 1);
    await expectOnlyMiddle(tabs, "id");
    expect(sent(recorder, "DELETE", me)).toBe(2);
    expect(countRows(server).players).toBe(1);
  });

  test(`storage: another tab removes an earlier entry while a late delete answer is on its way to a child who has gone on: only the confirmed player goes, and the open screen stays: ${mode}`, async ({
    page,
    server,
  }) => {
    const watch = await watchServer(page.context());
    const tabs = await three(page, server, mode);
    const { one, other, b } = tabs;
    await openQuestion(one, 2);
    watch.hold(["deletion"], { page: one });
    await press(control(one, "confirm"));
    await expect.poll(() => watch.held()).toBe(1);
    await press(control(one, "back"));
    await press(control(one, "home"));
    await press(card(one, 1));
    await expect(choice(one, "explorer")).toBeVisible();
    await removeEarlier(other);
    await expectStart(other, 2);
    watch.release();
    await expect
      .poll(async () => (await storedIds(one)).map((id) => id === b.id()).join())
      .toBe("true");
    // Still on the choice of the second player.
    await expect(one.getByRole("img", { name: `${names.cue.id} 2`, exact: true })).toBeVisible();
    await expect(choice(one, "explorer")).toBeVisible();
    await press(control(one, "back"));
    await expectStart(one, 1);
    await expectOnlyMiddle(tabs, "id");
  });

  test(`storage: another tab removes an earlier entry while the question to take a card away is open: only that card goes: ${mode}`, async ({
    page,
    server,
  }) => {
    const tabs = await three(page, server, mode);
    const { one, other, c } = tabs;
    await deleteOnServer(server, c);
    await one.reload();
    await openRemovalQuestion(one, 2);
    await removeEarlier(other);
    await expectStart(other, 2);
    await press(control(one, "confirm"));
    await expectStart(one, 1);
    await expectOnlyMiddle(tabs, "id");
  });

  test(`storage: another tab removes an earlier entry while the late 401 of a card is on its way: only that card is marked: ${mode}`, async ({
    page,
    server,
  }) => {
    const watch = await watchServer(page.context());
    const tabs = await three(page, server, mode);
    const { one, other, b, c } = tabs;
    await deleteOnServer(server, c);
    watch.hold(["reading"], { page: one, id: c.id });
    await one.reload();
    await expect.poll(() => watch.held()).toBe(1);
    await removeEarlier(other);
    await expectStart(one, 2);
    watch.release();
    await expect(cards(one).nth(1)).toContainText(names.notFound.id);
    await expect(cards(one).nth(0)).not.toContainText(names.notFound.id);
    const two = listOf([entry(b, 2, "explorer"), entry(c, 3, "explorer")]);
    expect(await differences(one, { [profilesKey]: two, [languageKey]: "id" })).toEqual([]);
    // And the card that is marked is the one that goes.
    await openRemovalQuestion(one, 1);
    await press(control(one, "confirm"));
    await expectStart(one, 1);
    await expectOnlyMiddle(tabs, "id");
  });

  test(`storage: another tab removes an earlier entry while a creation waits for its answer: the new player is added, and only the removed one is gone: ${mode}`, async ({
    page,
    server,
  }) => {
    const watch = await watchServer(page.context());
    const { one, other, b, c } = await three(page, server, mode);
    watch.hold(["creation"]);
    await press(control(one, "newPlayer"));
    await expect.poll(() => watch.held()).toBe(1);
    await removeEarlier(other);
    await expectStart(other, 2);
    watch.release();
    await expect(choice(one, "explorer")).toBeVisible();
    const wanted = listOf([
      entry(b, 2, "explorer"),
      entry(c, 3, "explorer"),
      entry(watch.returned()[0] as string, 1),
    ]);
    expect(await differences(one, { [profilesKey]: wanted, [languageKey]: "id" })).toEqual([]);
    await expectStart(other, 3);
    expect(countRows(server).players).toBe(3);
  });
}

test("storage: another tab removes an earlier entry while the removal of a card waits for the write lock, with locks: each tab takes away its own card only", async ({
  page,
  server,
}) => {
  const tabs = await three(page, server, "with locks");
  const { one, other, a, c } = tabs;
  await deleteOnServer(server, a);
  await deleteOnServer(server, c);
  await one.reload();
  await other.reload();
  await openRemovalQuestion(one, 2);
  await openRemovalQuestion(other, 0);
  const release = await holdLock(other, writeLockName);
  // The earlier one is asked for first, so it goes first.
  await press(control(other, "confirm"));
  await expect.poll(() => lockState(one, writeLockName)).toEqual({ held: 1, pending: 1 });
  await press(control(one, "confirm"));
  await expect.poll(() => lockState(one, writeLockName)).toEqual({ held: 1, pending: 2 });
  await release();
  await expectStart(one, 1);
  await expectOnlyMiddle(tabs);
});

for (const mode of lockModes) {
  const removals = [
    "a delete that the server answers with 204",
    "a delete that the server answers with 401",
    "the removal of a card",
  ] as const;
  const faults = [
    ["the list", /^stepwise\.profiles$/],
    ["a copy", /\.backup\./],
  ] as const;
  for (const removal of removals) {
    for (const [fault, refused] of faults) {
      test(`storage: ${removal}, when ${fault} cannot be written, leaves the marked card with its words, and a second try that works takes it away: ${mode}`, async ({
        page,
        server,
        recorder,
      }) => {
        const [x, y] = (await made(server, 2)) as [MadeProfile, MadeProfile];
        const first = damaged(listOf([entry(x, 1, "explorer"), entry(y, 2, "explorer")]));
        const { one, other } = await openTwoPages(page, mode, { list: first });
        // The write of a pathway makes a copy, which then holds both IDs.
        await choose(one, 1, "builder");
        const kept = listOf([entry(x, 1, "explorer"), entry(y, 2, "builder")]);
        await expect
          .poll(() =>
            differences(one, { [profilesKey]: kept, [copy(1)]: first, [languageKey]: "id" }),
          )
          .toEqual([]);

        if (removal === "the removal of a card") {
          await deleteOnServer(server, x);
          await one.reload();
          await openRemovalQuestion(one, 0);
        } else {
          await openQuestion(one, 0);
          if (removal === "a delete that the server answers with 401") {
            await deleteOnServer(server, x);
          }
        }
        await refuseWrites(one, refused);
        await press(control(one, "confirm"));
        // The card stays, marked, and says what is the matter with it.
        await expectStart(one, 2);
        await expect(cards(one).first()).toContainText(cardTexts.notRemoved.id);
        // The copies are blanked first, so only a list that cannot be written finds them so.
        const failed = {
          [profilesKey]: kept,
          [copy(1)]: fault === "the list" ? blanked(first, x) : first,
          [languageKey]: "id",
        };
        expect(await differences(one, failed)).toEqual([]);

        // A second try that fails too says so again.
        const again = cards(one)
          .first()
          .getByRole("button", { name: new RegExp(`^${names.tryAgain.id}, `) });
        await press(again);
        await expect(message(one)).toHaveText(cardTexts.notRemoved.id);
        await expectStart(one, 2);
        expect(await differences(one, failed)).toEqual([]);

        await refuseWrites(one);
        if (fault === "the list") {
          await press(again);
        } else {
          // The other way: the question again.
          await press(card(one, 0));
          await expect(one.getByText(cardTexts.removeDeleted.id, { exact: true })).toBeVisible();
          await press(control(one, "confirm"));
        }
        await expectStart(one, 1);
        expect(
          await differences(one, {
            [profilesKey]: listOf([entry(y, 2, "builder")]),
            [copy(1)]: blanked(first, x),
            [languageKey]: "id",
          }),
        ).toEqual([]);
        await expectStart(other, 1);
        expect(sent(recorder, "DELETE", me)).toBe(removal === "the removal of a card" ? 0 : 1);
        expect(countRows(server).players).toBe(1);
      });
    }
  }
}

for (const mode of lockModes) {
  for (const action of [
    "Play",
    "'new player'",
    "code entry",
    "delete",
    "the removal of a card",
  ] as const) {
    test(`storage: a newer list: ${action} sends no request before the child goes on, then a copy has the text, the list every usable player, and it works: ${mode}`, async ({
      page,
      server,
      recorder,
    }) => {
      const [a, b, away] = (await made(server, 3)) as [MadeProfile, MadeProfile, MadeProfile];
      // Play is offered when the newer list has no player that can be used.
      const usable = action === "Play" ? [] : [entry(a, 1, "explorer"), entry(b, 2, "explorer")];
      const newer =
        action === "Play"
          ? '{"version":2,"profiles":[{"id":"zz","mark":1}],"theme":"dark"}'
          : newerList(usable);
      if (action === "the removal of a card") {
        await deleteOnServer(server, a);
      }
      const watch = await watchServer(page.context());
      const { one, other } = await openTwoPages(page, mode, { list: newer });
      await expectStart(one, usable.length);
      // Opening a player sets the language of the device. The text of the list stays.
      let language: Record<string, string> = {};
      if (action !== "Play") {
        await choose(other, 1, "builder");
        language = { [languageKey]: "id" };
        await afterWrites(other);
      }

      const act = async () => {
        if (action === "Play") {
          await press(control(one, "play"));
        } else if (action === "'new player'") {
          await press(control(one, "newPlayer"));
        } else if (action === "code entry") {
          await addByCode(one, away.code);
        } else if (action === "delete") {
          await openQuestion(one, 0);
          language = { [languageKey]: "id" };
          await press(control(one, "confirm"));
        } else {
          await openRemovalQuestion(one, 0);
          await press(control(one, "confirm"));
        }
      };
      await act();
      await expect(explained(one, "newer")).toBeVisible();
      expect(countChanging(recorder)).toBe(0);
      expect(await differences(one, { [profilesKey]: newer, ...language })).toEqual([]);

      await press(control(one, "goOn"));
      await expectStart(one, usable.length);
      await expectStart(other, usable.length);
      const written = { [profilesKey]: listOf(usable), [copy(1)]: newer, ...language };
      expect(await differences(one, written)).toEqual([]);
      expect(countChanging(recorder)).toBe(0);

      await act();
      if (action === "delete" || action === "the removal of a card") {
        await expectStart(one, 1);
        expect(
          await differences(one, {
            [profilesKey]: listOf([entry(b, 2, "explorer")]),
            [copy(1)]: blanked(newer, a),
            ...language,
          }),
        ).toEqual([]);
      } else {
        await expect(choice(one, "explorer")).toBeVisible();
        const added = entry(watch.returned()[0] as string, usable.length + 1);
        expect(
          await differences(one, {
            [profilesKey]: listOf([...usable, added]),
            [copy(1)]: newer,
            [languageKey]: "id",
          }),
        ).toEqual([]);
      }
      expect([
        sent(recorder, "POST", players),
        sent(recorder, "POST", recoverPath),
        sent(recorder, "DELETE", me),
      ]).toEqual(
        action === "code entry"
          ? [0, 1, 0]
          : action === "delete"
            ? [0, 0, 1]
            : action === "the removal of a card"
              ? [0, 0, 0]
              : [1, 0, 0],
      );
    });
  }

  test(`storage: a list that becomes a newer one in the other tab while a creation waits for its answer: nothing is written over it, and the player is stored after going on: ${mode}`, async ({
    page,
    server,
    recorder,
  }) => {
    const [a] = (await made(server, 1)) as [MadeProfile];
    const usable = [entry(a, 1, "explorer")];
    const watch = await watchServer(page.context());
    const { one, other } = await openTwoPages(page, mode, { list: listOf(usable) });
    await expectStart(one, 1);
    watch.hold(["creation"]);
    await press(control(one, "newPlayer"));
    await expect.poll(() => watch.held()).toBe(1);
    const newer = newerList(usable);
    await writeByHand(other, newer);
    watch.release();
    await expect(explained(one, "notSavedForNewer")).toBeVisible();
    await afterWrites(one);
    expect(await differences(one, { [profilesKey]: newer })).toEqual([]);

    await press(control(one, "goOn"));
    await expect(choice(one, "explorer")).toBeVisible();
    const added = entry(watch.returned()[0] as string, 2);
    await expect
      .poll(() =>
        differences(one, {
          [profilesKey]: listOf([...usable, added]),
          [copy(1)]: newer,
          [languageKey]: "id",
        }),
      )
      .toEqual([]);
    await expectStart(other, 2);
    expect(sent(recorder, "POST", players)).toBe(1);
    expect(countRows(server).players).toBe(2);
  });

  test(`storage: a list that becomes a newer one in the other tab while a delete waits for its answer: nothing is written over it, the card stays marked, and it goes after going on: ${mode}`, async ({
    page,
    server,
    recorder,
  }) => {
    const [a, b] = (await made(server, 2)) as [MadeProfile, MadeProfile];
    const usable = [entry(a, 1, "explorer"), entry(b, 2, "explorer")];
    const watch = await watchServer(page.context());
    const { one, other } = await openTwoPages(page, mode, { list: listOf(usable) });
    await expectStart(one, 2);
    await openQuestion(one, 0);
    watch.hold(["deletion"]);
    await press(control(one, "confirm"));
    await expect.poll(() => watch.held()).toBe(1);
    const newer = newerList(usable);
    await writeByHand(other, newer);
    watch.release();
    await expectStart(one, 2);
    await expect(cards(one).first()).toContainText(cardTexts.notRemoved.id);
    await afterWrites(one);
    const unchanged = { [profilesKey]: newer, [languageKey]: "id" };
    expect(await differences(one, unchanged)).toEqual([]);

    // Another try makes no call and writes nothing before the child goes on.
    const again = () =>
      cards(one)
        .first()
        .getByRole("button", { name: new RegExp(`^${names.tryAgain.id}, `) });
    await press(again());
    await expect(explained(one, "newer")).toBeVisible();
    expect(await differences(one, unchanged)).toEqual([]);
    await press(control(one, "goOn"));
    await expectStart(one, 2);
    await press(again());
    await expectStart(one, 1);
    await expectStart(other, 1);
    expect(
      await differences(one, {
        [profilesKey]: listOf([entry(b, 2, "explorer")]),
        [copy(1)]: blanked(newer, a),
        [languageKey]: "id",
      }),
    ).toEqual([]);
    expect(sent(recorder, "DELETE", me)).toBe(1);
    expect(countRows(server).players).toBe(1);
  });

  for (const question of [
    "the question before a delete",
    "the question before a card is taken away",
  ] as const) {
    test(`storage: a list that becomes a newer one in the other tab while ${question} is open: the confirming tap sends and writes nothing, and works after going on: ${mode}`, async ({
      page,
      server,
      recorder,
    }) => {
      const isCard = question === "the question before a card is taken away";
      const [a, b] = (await made(server, 2)) as [MadeProfile, MadeProfile];
      const usable = [entry(a, 1, "explorer"), entry(b, 2, "explorer")];
      if (isCard) {
        await deleteOnServer(server, a);
      }
      const { one, other } = await openTwoPages(page, mode, { list: listOf(usable) });
      await expectStart(one, 2);
      const ask = () => (isCard ? openRemovalQuestion(one, 0) : openQuestion(one, 0));
      await ask();
      const newer = newerList(usable);
      await writeByHand(other, newer);
      await press(control(one, "confirm"));
      await expect(explained(one, "newer")).toBeVisible();
      expect(countChanging(recorder)).toBe(0);
      // Only a player that was opened has set the language of the device.
      const language: Record<string, string> = isCard ? {} : { [languageKey]: "id" };
      expect(await differences(one, { [profilesKey]: newer, ...language })).toEqual([]);

      await press(control(one, "goOn"));
      await expectStart(one, 2);
      expect(
        await differences(one, { [profilesKey]: listOf(usable), [copy(1)]: newer, ...language }),
      ).toEqual([]);
      await ask();
      await press(control(one, "confirm"));
      await expectStart(one, 1);
      await expectStart(other, 1);
      expect(
        await differences(one, {
          [profilesKey]: listOf([entry(b, 2, "explorer")]),
          [copy(1)]: blanked(newer, a),
          ...language,
        }),
      ).toEqual([]);
      expect(sent(recorder, "DELETE", me)).toBe(isCard ? 0 : 1);
      expect(countRows(server).players).toBe(1);
    });
  }
}

// One thing that a tab does, brought to the tap that does it. The taps of both tabs, which are to
// come in one moment, are given to the controls directly, for they cannot both be in front.
interface Move {
  // Whether the tap sends a request whose answer the test keeps back.
  readonly isSent: boolean;
  readonly tap: () => Promise<void>;
  // Waits for the end of it, and goes back to the start screen.
  readonly finish: () => Promise<void>;
}

// A new player, by a creation or, with a code, by a recovery.
async function readyToAdd(page: Page, code: Code | undefined): Promise<Move> {
  if (code !== undefined) {
    await openEntry(page);
    await typeCode(page, code);
  }
  return {
    isSent: true,
    tap: () => control(page, code === undefined ? "newPlayer" : "send").dispatchEvent("click"),
    finish: async () => {
      await expect(choice(page, "explorer")).toBeVisible();
      await press(control(page, "back"));
    },
  };
}

async function readyToDelete(page: Page, at: number, pathway: Pathway): Promise<Move> {
  await openQuestion(page, at, pathway);
  return {
    isSent: true,
    tap: () => control(page, "confirm").dispatchEvent("click"),
    // The start screen opens by itself.
    finish: () => expect(control(page, "newPlayer").or(control(page, "play"))).toBeVisible(),
  };
}

// Another player, and in it the other pathway than the stored one, which writes the list.
async function readyToSwitch(page: Page, at: number, to: Pathway): Promise<Move> {
  await press(card(page, at));
  await expect(choice(page, to)).toBeVisible();
  return {
    isSent: false,
    tap: () => choice(page, to).dispatchEvent("click"),
    finish: async () => {
      await expect(control(page, "settings")).toBeVisible();
      await press(control(page, "home"));
    },
  };
}

type Kind = "add" | "delete" | "switch";

// What the first tab and the other one do in one round. Each pair of them comes in both orders,
// and two players are in the list again after the last one.
const cycle: readonly (readonly [Kind, Kind])[] = [
  ["add", "delete"],
  ["delete", "add"],
  ["add", "switch"],
  ["delete", "switch"],
  ["switch", "add"],
  ["switch", "delete"],
  ["add", "add"],
  ["delete", "delete"],
  ["switch", "switch"],
];
const roundCount = 2 * cycle.length;

for (const mode of lockModes) {
  test(`storage: two tabs that add, delete and switch at the same time, in ${roundCount} rounds, lose no ID: ${mode}`, async ({
    page,
    server,
  }) => {
    test.setTimeout(60_000);
    await page.clock.install();
    const start = (await made(server, 2)) as [MadeProfile, MadeProfile];
    const list = listOf(start.map((one, at) => entry(one, at + 1, "explorer")));
    const watch = await watchServer(page.context());
    const { one, other } = await openTwoPages(page, mode, { list });
    await expectStart(one, 2);
    // Every ID that the server has given, and every one that was removed on purpose.
    const given = new Set(start.map((profile) => profile.id()));
    const removed = new Set<string>();
    const counts = { adds: 0, recoveries: 0, switches: 0, cameBack: 0, switchesNotStored: 0 };

    for (let round = 0; round < roundCount; round += 1) {
      const kinds = cycle[round % cycle.length] as readonly [Kind, Kind];
      const present = await storedEntries(one);
      const targets = [...present];
      const switched: { readonly id: string; readonly to: Pathway }[] = [];
      const moves: Move[] = [];
      for (const [at, tab] of [one, other].entries()) {
        await expectStart(tab, present.length);
        const kind = kinds[at] as Kind;
        if (kind === "add") {
          counts.adds += 1;
          // Every third player that is added comes from another device, by its code.
          let code: Code | undefined;
          if (counts.adds % 3 === 0) {
            counts.recoveries += 1;
            code = ((await made(server, 1))[0] as MadeProfile).code;
          }
          moves.push(await readyToAdd(tab, code));
          continue;
        }
        // The oldest one is deleted, and the newest one switches.
        const target = (kind === "delete" ? targets.shift() : targets.pop()) as Stored;
        const index = present.findIndex(({ id }) => id === target.id);
        if (kind === "delete") {
          moves.push(await readyToDelete(tab, index, target.pathway ?? "explorer"));
        } else {
          const to = target.pathway === "explorer" ? "builder" : "explorer";
          counts.switches += 1;
          switched.push({ id: target.id, to });
          moves.push(await readyToSwitch(tab, index, to));
        }
      }

      // Every request is sent and answered by the server, and the answers are kept back. Then
      // they all come in the same moment, together with the taps that send nothing.
      const sending = moves.filter(({ isSent }) => isSent);
      watch.hold(["creation", "recovery", "deletion"]);
      await Promise.all(sending.map((move) => move.tap()));
      if (mode === "with locks" && kinds[0] === "add" && kinds[1] === "add") {
        // The second one waits for the add lock and sends when the first one has stored.
        await expect.poll(() => watch.held()).toBe(1);
        await expect.poll(() => lockState(one, addLockName)).toEqual({ held: 1, pending: 1 });
      } else {
        await expect.poll(() => watch.held()).toBe(sending.length);
      }
      await Promise.all([
        Promise.resolve(watch.release()),
        ...moves.filter(({ isSent }) => !isSent).map((move) => move.tap()),
      ]);
      for (const move of moves) {
        await move.finish();
      }
      // Time runs as usual, so both tabs check after storing while the other one writes. Then
      // the time of these checks is made to end, before the next round may remove such an ID.
      await one.clock.runFor(5_000);
      await afterWrites(one);
      await afterWrites(other);

      for (const id of watch.returned()) {
        given.add(id);
      }
      for (const id of watch.deleted()) {
        removed.add(id);
      }
      // Both tabs see the same list, with every ID that is not removed and no other one.
      await expect
        .poll(
          async () => {
            const [mine, theirs] = [await storedIds(one), await storedIds(other)];
            return {
              lost: [...given].filter((id) => !removed.has(id) && !mine.includes(id)).length,
              unknown: mine.filter((id) => !given.has(id)).length,
              twice: mine.length - new Set(mine).size,
              isSame: mine.join() === theirs.join(),
            };
          },
          { message: `round ${round + 1} of ${roundCount}, ${mode}` },
        )
        .toEqual({ lost: 0, unknown: 0, twice: 0, isSame: true });

      const after = await storedEntries(one);
      counts.switchesNotStored += switched.filter(
        ({ id, to }) => after.find((one) => one.id === id)?.pathway !== to,
      ).length;
      const back = after.filter(({ id }) => removed.has(id));
      counts.cameBack += back.length;
      // A removed ID that another tab wrote back has a card that the server does not know.
      for (let left = back.length; left > 0; left -= 1) {
        await one.reload();
        await openRemovalQuestion(
          one,
          (await storedIds(one)).findIndex((id) => removed.has(id)),
        );
        await press(control(one, "confirm"));
        await expect(control(one, "newPlayer").or(control(one, "play"))).toBeVisible();
      }
    }

    const stored = await storedIds(one);
    console.log(
      `storage rounds, ${mode}: rounds ${roundCount}, IDs at the start ${start.length}, ` +
        `returned by the server ${watch.returned().length}, stored at the end ${stored.length}, ` +
        `removed on purpose ${removed.size}, lost 0, removals that another tab undid ` +
        `${counts.cameBack}, adds ${counts.adds} (${counts.recoveries} by a code), ` +
        `switches ${counts.switches}, switches not stored ${counts.switchesNotStored}`,
    );
    // Every ID that the server has returned is stored or was removed on purpose.
    expect(watch.returned().length + start.length).toBe(stored.length + removed.size);
    expect(given.size).toBe(stored.length + removed.size);
    expect(countRows(server).players).toBe(given.size - removed.size);
  });
}
