// The choice between the two pathways, on the build in Chrome with a real Stepwise server:
// both choices, the mark of the last one, and the ways to another player.
//
// The IDs here are real ones of temporary databases. No test gives one, or a stored text,
// to expect(), which would print it. All answers are the server's own. A storage that
// refuses and a list of a newer version are made by the test in the page.
//
// Not proven here: what the map shows. Only that it is open is looked at.

import type { Locator, Page } from "@playwright/test";
import { type Language, languages, type Pathway, pathways } from "../src/keys.ts";
import { type PictureName, translations } from "../src/translations.ts";
import {
  listOf,
  makeProfiles,
  openWithList,
  type StoredEntry,
  storedList,
} from "./support/profiles.ts";
import { countRows } from "./support/rows.ts";
import { expect, type StepwiseServer, test } from "./support/server.ts";
import { refuseLists, refuseWrites } from "./support/storage.ts";
import type { Recorder } from "./support/test.ts";

const players = "/api/v1/players";
const { pictures: names, pathways: words } = translations;
const ages = { explorer: "6–9", builder: "9–12" } as const;

const control = (page: Page, name: PictureName, language: Language = "id") =>
  page.getByRole("button", { name: names[name][language], exact: true });
const choice = (page: Page, pathway: Pathway, language: Language = "id") =>
  page.getByRole("button", { name: `${words[pathway][language]}, ${ages[pathway]}`, exact: true });
const message = (page: Page) => page.getByRole("status").nth(1);
const waiting = (page: Page) => page.getByRole("status").getByRole("img");
const cards = (page: Page) => page.getByRole("listitem");
const card = (page: Page, at: number) => cards(page).nth(at).getByRole("button").first();
const otherOf = (pathway: Pathway): Pathway => (pathway === "explorer" ? "builder" : "explorer");

const countChanging = ({ requests }: Recorder) =>
  requests.filter(({ method }) => method !== "GET").length;
const countLines = ({ consoleLines }: Recorder) => consoleLines.length;
const storedKeys = (page: Page) => page.evaluate(() => Object.keys(window.localStorage).sort());
// Only yes or no, because the text holds the IDs.
const isStored = async (page: Page, list: string) => (await storedList(page)) === list;

async function made(server: StepwiseServer, ...wanted: Language[]): Promise<StoredEntry[]> {
  const profiles = await makeProfiles(server, ...wanted);
  return profiles.map((profile, at) => ({ profile, mark: at + 1 }));
}

// The choice is shown with both pathways, and exactly this one is marked.
async function expectChoice(
  page: Page,
  marked: Pathway | undefined,
  language: Language = "id",
): Promise<void> {
  for (const pathway of pathways) {
    await expect(choice(page, pathway, language)).toHaveAttribute(
      "aria-pressed",
      String(pathway === marked),
    );
  }
  // The way back, the two and nothing else to tap.
  await expect(page.getByRole("button")).toHaveCount(3);
  await expect(page.locator("html")).toHaveAttribute("lang", language);
}

// Of the map only its ways out are looked at: back to the choice, and to the start screen.
async function expectMap(page: Page, language: Language = "id"): Promise<void> {
  await expect(control(page, "home", language)).toBeVisible();
  await expect(control(page, "back", language)).toBeVisible();
  for (const pathway of pathways) {
    await expect(choice(page, pathway, language)).toHaveCount(0);
  }
}

// Every write of the list holds this lock. So whatever a tap has begun has ended by then.
async function waitForWrites(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await navigator.locks.request("stepwise.profiles.write", () => {});
  });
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
const isWaitingForLock = (page: Page) =>
  page.evaluate(async () => {
    const { pending = [] } = await navigator.locks.query();
    return pending.some(({ name }) => name === "stepwise.profiles.write");
  });

test("pathway: a new player gets both pathways with a picture, a word and ages in numerals, none is marked, and the choice is stored with the player", async ({
  page,
  server,
  recorder,
}) => {
  await page.goto("/");
  await control(page, "play").click();
  await expectChoice(page, undefined);
  for (const pathway of pathways) {
    await expect(choice(page, pathway)).toHaveText(`${words[pathway].id}${ages[pathway]}`);
    await expect(choice(page, pathway).locator("img")).toHaveCount(1);
    await expect(choice(page, pathway).locator("img")).toHaveAttribute(
      "src",
      new RegExp(`/${pathway}-`),
    );
  }
  // The avatar, the nickname and the cue stand once on the page, in the frame.
  await expect(page.getByRole("img", { name: `${names.cue.id} 1`, exact: true })).toHaveCount(1);
  const before = (await storedList(page)) ?? "";
  await choice(page, "builder").click();
  await expectMap(page);
  await waitForWrites(page);
  // The same text with the pathway, and nothing else besides.
  expect(await isStored(page, before.replace('"mark":1}', '"mark":1,"pathway":"builder"}'))).toBe(
    true,
  );
  expect(await storedKeys(page)).toEqual(["stepwise.language", "stepwise.profiles"]);
  await page.reload();
  await card(page, 0).click();
  await expectChoice(page, "builder");
  // The creation, and nothing that changes something for the choice.
  expect(recorder.sent("POST", players)).toHaveLength(1);
  expect(countChanging(recorder)).toBe(1);
  expect(countRows(server)).toEqual({ players: 1, progress: 0 });
});

test("pathway: each choice opens the map and is stored, and after a reload it is marked while the choice is still shown", async ({
  page,
  server,
  recorder,
}) => {
  const [one] = (await made(server, "id")) as [StoredEntry];
  await openWithList(page, listOf([one]));
  let last: Pathway | undefined;
  for (const [pathway, way] of [
    ["explorer", "mouse"],
    ["builder", "keyboard"],
    ["builder", "mouse"],
    ["explorer", "keyboard"],
  ] as const) {
    await card(page, 0).click();
    await expectChoice(page, last);
    await (way === "mouse" ? choice(page, pathway).click() : choice(page, pathway).press("Enter"));
    await expectMap(page);
    await waitForWrites(page);
    expect(await isStored(page, listOf([{ ...one, pathway }]))).toBe(true);
    await control(page, "back").click();
    await expectChoice(page, pathway);
    await page.reload();
    last = pathway;
  }
  expect(countChanging(recorder)).toBe(0);
  expect(countRows(server)).toEqual({ players: 1, progress: 0 });
  expect(countLines(recorder)).toBe(0);
});

test("pathway: each player has a mark of its own, and a choice changes neither the order nor the entry of another one", async ({
  page,
  server,
  recorder,
}) => {
  const [a, b, c] = (await made(server, "id", "id", "id")) as [
    StoredEntry,
    StoredEntry,
    StoredEntry,
  ];
  // Not in the order of their making, and with marks that do not follow the order.
  const entries: StoredEntry[] = [{ ...c, pathway: "explorer" }, a, { ...b, pathway: "builder" }];
  await openWithList(page, listOf(entries));
  const expectMarks = async () => {
    for (const [at, { pathway }] of entries.entries()) {
      await card(page, at).click();
      await expectChoice(page, pathway);
      await control(page, "back").click();
    }
  };
  await expectMarks();
  for (const [at, pathway] of [
    [2, "explorer"],
    [1, "builder"],
    [0, "builder"],
  ] as const) {
    await card(page, at).click();
    await choice(page, pathway).click();
    await expectMap(page);
    await waitForWrites(page);
    entries[at] = { ...(entries[at] as StoredEntry), pathway };
    expect(await isStored(page, listOf(entries))).toBe(true);
    await control(page, "home").click();
    await expectMarks();
  }
  await page.reload();
  await expectMarks();
  expect(countChanging(recorder)).toBe(0);
  expect(countRows(server)).toEqual({ players: 3, progress: 0 });
});

test("pathway: a choice that the browser cannot store opens the map all the same, says nothing and changes nothing", async ({
  page,
  server,
  recorder,
}) => {
  const [one, other] = (await made(server, "id", "id")) as [StoredEntry, StoredEntry];
  const list = listOf([{ ...one, pathway: "explorer" }, other]);
  for (const refuse of [() => refuseLists(page, true), () => refuseWrites(page, /./)]) {
    await openWithList(page, list);
    await card(page, 0).click();
    await refuse();
    await choice(page, "builder").click();
    await expectMap(page);
    await waitForWrites(page);
    await expect(message(page)).toBeEmpty();
    await expect(waiting(page)).toHaveCount(0);
    expect(await isStored(page, list)).toBe(true);
    // What is stored is still what is marked.
    await control(page, "back").click();
    await expectChoice(page, "explorer");
    await expect(message(page)).toBeEmpty();
  }
  expect(countChanging(recorder)).toBe(0);
  expect(countLines(recorder)).toBe(0);
});

test("pathway: while another tab holds the lock the map opens at once and shows no waiting, and the choice is stored when the lock comes in time", async ({
  page,
  server,
}) => {
  await page.clock.install();
  const [one] = (await made(server, "id")) as [StoredEntry];
  const before = listOf([{ ...one, pathway: "explorer" }]);
  for (const isInTime of [true, false]) {
    await openWithList(page, before);
    await card(page, 0).click();
    const release = await holdWriteLock(page);
    await choice(page, "builder").click();
    await expectMap(page);
    await expect.poll(() => isWaitingForLock(page)).toBe(true);
    await expect(waiting(page)).toHaveCount(0);
    expect(await isStored(page, before)).toBe(true);
    if (!isInTime) {
      await page.clock.fastForward(5_000);
      await expect.poll(() => isWaitingForLock(page)).toBe(false);
    }
    await release();
    await waitForWrites(page);
    expect(await isStored(page, isInTime ? listOf([{ ...one, pathway: "builder" }]) : before)).toBe(
      true,
    );
    await expectMap(page);
    await expect(message(page)).toBeEmpty();
  }
});

test("pathway: with a newer list both choices work, and nothing is written, copied or marked anew", async ({
  page,
  server,
  recorder,
}) => {
  const [one, other] = (await made(server, "id", "id")) as [StoredEntry, StoredEntry];
  // The newer app knows something that this one does not.
  const list = listOf([one, { ...other, pathway: "explorer" }], 2).replace(
    '"mark":1',
    '"mark":1,"colour":"blue"',
  );
  await openWithList(page, list);
  for (const pathway of pathways) {
    for (const [at, marked] of [undefined, "explorer"].entries()) {
      await card(page, at).click();
      await choice(page, pathway).click();
      await expectMap(page);
      await waitForWrites(page);
      await expect(message(page)).toBeEmpty();
      expect(await isStored(page, list)).toBe(true);
      await page.reload();
      await card(page, at).click();
      await expectChoice(page, marked as Pathway | undefined);
      await control(page, "back").click();
    }
  }
  expect(await storedKeys(page)).toEqual(["stepwise.language", "stepwise.profiles"]);
  expect(countChanging(recorder)).toBe(0);
});

test("pathway: with unreadable data the choice keeps a copy of it, and is stored with the players that can be read", async ({
  page,
  server,
}) => {
  const [one] = (await made(server, "id")) as [StoredEntry];
  const list = listOf([one]).replace("]}", ',{"id":"zz","mark":2}]}');
  await openWithList(page, list);
  await expect(control(page, "damagedData")).toBeVisible();
  await card(page, 0).click();
  await choice(page, "explorer").click();
  await expectMap(page);
  await waitForWrites(page);
  expect(await isStored(page, listOf([{ ...one, pathway: "explorer" }]))).toBe(true);
  expect(
    await page.evaluate(
      (text) => window.localStorage.getItem("stepwise.profiles.backup.1") === text,
      list,
    ),
  ).toBe(true);
});

test("pathway: a new player that is not saved yet can choose, and the next try stores it with its pathway", async ({
  page,
  server,
  recorder,
}) => {
  const [first] = (await made(server, "id")) as [StoredEntry];
  const before = listOf([first]);
  await openWithList(page, before);
  // The storage refuses the list only once the server has answered.
  await page.route(
    `**${players}`,
    async (route) => {
      const response = await route.fetch();
      await refuseLists(page, true);
      await route.fulfill({ response });
    },
    { times: 1 },
  );
  await control(page, "newPlayer").click();
  await expect(control(page, "tryAgain")).toBeVisible();
  await control(page, "back").click();
  await card(page, 1).click();
  await expectChoice(page, undefined);
  await choice(page, "builder").click();
  await expectMap(page);
  await waitForWrites(page);
  expect(await isStored(page, before)).toBe(true);
  await control(page, "back").click();
  await expectChoice(page, "builder");

  await refuseLists(page, false);
  await control(page, "back").click();
  await cards(page).nth(1).getByRole("button").last().click();
  await control(page, "tryAgain").click();
  await expectChoice(page, "builder");
  await page.reload();
  await expect(cards(page)).toHaveCount(2);
  await card(page, 1).click();
  await expectChoice(page, "builder");
  await control(page, "back").click();
  await card(page, 0).click();
  await expectChoice(page, undefined);
  expect(recorder.sent("POST", players)).toHaveLength(1);
  expect(countRows(server)).toEqual({ players: 2, progress: 0 });
});

test("pathway: from the choice and from the map one tap leads to the start screen, where another player opens in its own language", async ({
  page,
  server,
  recorder,
}) => {
  const entries = await made(server, "id", "en");
  await openWithList(page, listOf(entries));
  let shown: Language = "id";
  for (const from of ["choice", "map"] as const) {
    for (const [at, language] of [
      [0, "id"],
      [1, "en"],
      [0, "id"],
    ] as const) {
      await card(page, at).click();
      await expect(page.locator("html")).toHaveAttribute("lang", language);
      if (from === "choice") {
        await expect(choice(page, "explorer", language)).toBeVisible();
        await control(page, "back", language).click();
      } else {
        await choice(page, at === 0 ? "explorer" : "builder", language).click();
        await expectMap(page, language);
        await control(page, "home", language).click();
      }
      shown = language;
      await expect(cards(page)).toHaveCount(2);
      await expect(control(page, "newPlayer", shown)).toBeVisible();
    }
  }
  await card(page, 1).click();
  await expectChoice(page, "builder", "en");
  expect(countChanging(recorder)).toBe(0);
});

test("pathway: the marked pathway differs from the other one also without colour, by what is drawn inside", async ({
  page,
  server,
}) => {
  const [one] = (await made(server, "id")) as [StoredEntry];
  // Each empty part as it is drawn, its lines included. The colours are left out.
  const drawnIn = (pathway: Pathway) =>
    choice(page, pathway).evaluate((button) =>
      [...button.querySelectorAll("span")]
        .filter(({ textContent }) => textContent === "")
        .map((part) => {
          const { width, height } = part.getBoundingClientRect();
          const { borderTopWidth, borderRightWidth, visibility, opacity } = getComputedStyle(part);
          return [Math.round(width), Math.round(height), borderTopWidth, borderRightWidth].concat(
            visibility === "visible" && opacity === "1" ? [] : ["unseen"],
          );
        }),
    );
  const lineOf = (pathway: Pathway) =>
    choice(page, pathway).evaluate((button) => getComputedStyle(button).boxShadow);
  for (const pathway of pathways) {
    await openWithList(page, listOf([{ ...one, pathway }]));
    await card(page, 0).click();
    await expectChoice(page, pathway);
    const mark = await drawnIn(pathway);
    expect(await drawnIn(otherOf(pathway))).toEqual([]);
    // The ring and the tick in it.
    expect(mark).toHaveLength(2);
    for (const [width, height, , line, ...more] of mark) {
      expect(Math.min(Number(width), Number(height))).toBeGreaterThanOrEqual(20);
      expect(Number.parseFloat(String(line))).toBeGreaterThanOrEqual(3);
      expect(more).toEqual([]);
    }
    // And a thicker line around it.
    expect(await lineOf(pathway)).toMatch(/inset/);
    expect(await lineOf(otherOf(pathway))).toBe("none");
  }
});

const boxOf = async (locator: Locator) => {
  const box = await locator.boundingBox();
  if (box === null) {
    throw new Error("It is not on the page.");
  }
  return box;
};

for (const [size, width, height] of [
  ["tablet upright", 800, 1280],
  ["tablet across", 1280, 800],
  ["laptop", 1366, 768],
] as const) {
  test(`pathway: the choice fits the window without scrolling, with a name, a picture and 48 by 48 for every control: ${size}`, async ({
    page,
    server,
  }) => {
    await page.setViewportSize({ width, height });
    const entries = await made(server, "id", "en", "id", "en");
    entries[2] = { ...(entries[2] as StoredEntry), pathway: "explorer" };
    entries[3] = { ...(entries[3] as StoredEntry), pathway: "builder" };
    await openWithList(page, listOf(entries));
    for (const [at, { pathway }] of entries.entries()) {
      const language = languages[at % 2] ?? "id";
      await card(page, at).click();
      await expectChoice(page, pathway, language);
      await page.waitForFunction(() => [...document.images].every((one) => one.complete));
      for (const button of await page.getByRole("button").all()) {
        const box = await boxOf(button);
        expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(48);
        await expect(button).toBeInViewport({ ratio: 1 });
        await expect(button).not.toHaveAccessibleName("");
        await expect(button.locator("img")).toHaveCount(1);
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
      // Beside each other, so that neither looks like the first one of a list.
      const [one, other] = [
        await boxOf(choice(page, "explorer", language)),
        await boxOf(choice(page, "builder", language)),
      ];
      expect([one.y, one.width, one.height]).toEqual([other.y, other.width, other.height]);
      expect(
        await page.evaluate(() => {
          const { scrollWidth, clientWidth, scrollHeight, clientHeight } = document.documentElement;
          return [scrollWidth - clientWidth, scrollHeight - clientHeight];
        }),
      ).toEqual([0, 0]);
      const html = await page.content();
      expect(entries.some(({ profile }) => html.includes(profile.id()))).toBe(false);
      await control(page, "back", language).click();
    }
  });

  test(`pathway: the second one of two quick taps on a card or on Play chooses no pathway: ${size}`, async ({
    page,
    server,
  }) => {
    await page.setViewportSize({ width, height });
    const entries = (await made(server, "id", "id", "id", "id")).map((one) => ({
      ...one,
      pathway: "explorer" as const,
    }));
    for (const count of [0, 1, 4]) {
      const list = listOf(entries.slice(0, count));
      await openWithList(page, list);
      const targets = count === 0 ? [control(page, "play")] : await cards(page).all();
      for (const at of targets.keys()) {
        const target = count === 0 ? control(page, "play") : card(page, at);
        // Once it has been read, it opens at the first tap.
        await expect(target.locator("img[src*='/waiting-']")).toHaveCount(0);
        const tapped = await boxOf(target);
        await page.mouse.dblclick(tapped.x + tapped.width / 2, tapped.y + tapped.height / 2);
        await expectChoice(page, count === 0 ? undefined : "explorer");
        for (const pathway of pathways) {
          const box = await boxOf(choice(page, pathway));
          const isApart =
            tapped.x + tapped.width < box.x ||
            box.x + box.width < tapped.x ||
            tapped.y + tapped.height < box.y ||
            box.y + box.height < tapped.y;
          expect(isApart, pathway).toBe(true);
        }
        await waitForWrites(page);
        await expectChoice(page, count === 0 ? undefined : "explorer");
        if (count > 0) {
          expect(await isStored(page, list)).toBe(true);
          await control(page, "back").click();
        }
      }
    }
  });
}
