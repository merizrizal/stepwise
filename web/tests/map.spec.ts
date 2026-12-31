// The level map of the build in Chrome, with a real Stepwise server: what it shows for the
// list of the server, when it reads it, and what the taps on it do.
//
// What the page has to show always comes from the server's own list, asked for by the test
// at that moment. Its levels are changed by real imports and real runs. Where an answer is
// not the server's own, the name of the test says "replaced"; a delayed one is its own.
//
// The IDs here are real ones of temporary databases. No test gives one, or a stored text,
// to expect(), which would print it.

import type { Locator, Page, Route } from "@playwright/test";
import { type Language, languages, type Pathway, pathways } from "../src/keys.ts";
import { type PictureName, translations } from "../src/translations.ts";
import {
  importLevels,
  type ListedLevel,
  listLevels,
  numberedLevels,
  solveLevel,
  type TreePlan,
  writeTree,
} from "./support/levels.ts";
import {
  listOf,
  makeProfiles,
  openWithList,
  type StoredEntry,
  storedList,
} from "./support/profiles.ts";
import { countRows } from "./support/rows.ts";
import { test as base, expect, type StepwiseServer, startServer } from "./support/server.ts";
import { refuseLists } from "./support/storage.ts";
import { type Recorder, withoutOrigin } from "./support/test.ts";
import { buttonNames, runNames } from "./support/visit-screens.ts";

const players = "/api/v1/players";
const me = `${players}/me`;
const listAddress = "**/api/v1/pathways/*/levels";
const listPath = (pathway: Pathway) => `/api/v1/pathways/${pathway}/levels`;
const levelPath = (id: string) => `/api/v1/levels/${id}`;
const { pictures: names, pathways: words, blockNames, editorPictures } = translations;
const ages = { explorer: "6–9", builder: "9–12" } as const;

const fifteen = { explorer: numberedLevels("explorer", 15) };

// Each test says which levels its server has.
const test = base.extend<{ plan: TreePlan }>({
  plan: [
    { explorer: numberedLevels("explorer", 5), builder: numberedLevels("builder", 3) },
    { option: true },
  ],
  server: async ({ place, plan }, use) => {
    const server = await startServer(place, { levels: writeTree(plan) });
    await use(server);
    await server.stop();
  },
});

const control = (page: Page, name: PictureName, language: Language = "id") =>
  page.getByRole("button", { name: names[name][language], exact: true });
const choice = (page: Page, pathway: Pathway, language: Language = "id") =>
  page.getByRole("button", { name: `${words[pathway][language]}, ${ages[pathway]}`, exact: true });
const cards = (page: Page) => page.getByRole("listitem");
const card = (page: Page, at: number) => cards(page).nth(at).getByRole("button").first();
// Only the map has a numbered list.
const levels = (page: Page) => page.locator("ol").getByRole("button");
const message = (page: Page) => page.getByRole("status").nth(1);
const waiting = (page: Page, language: Language = "id") =>
  page.getByRole("img", { name: names.waiting[language], exact: true });
// The board of the play screen, which a level that was opened and read shows.
const board = (page: Page, language: Language = "id") =>
  page.getByRole("img", { name: translations.board.name[language], exact: true });

interface ShownLevel {
  readonly name: string | null | undefined;
  readonly text: string | null;
  readonly pictures: readonly string[];
}

// Everything that stands on the map, level by level.
const shownLevels = (page: Page): Promise<ShownLevel[]> =>
  page.locator("ol > li").evaluateAll((all) =>
    all.map((one) => ({
      name: one.querySelector("button")?.getAttribute("aria-label"),
      text: one.textContent,
      pictures: [...one.querySelectorAll("img")].map(
        ({ src }) => /\/assets\/(.+)-.{8}\.svg$/.exec(src)?.[1] ?? "no picture",
      ),
    })),
  );

const signOf: Readonly<Record<string, readonly [PictureName, string]>> = {
  solved: ["levelSolved", "level-solved"],
  current: ["levelCurrent", "level-current"],
  locked: ["levelLocked", "level-locked"],
};

// One entry of the server in the words and pictures of the app. It knows nothing of the
// other entries.
function drawn({ state, star, position }: ListedLevel, language: Language): ShownLevel {
  const [name, picture] = signOf[state] ?? ["levelLocked", "level-locked"];
  return {
    name: [names[name][language], position, ...(star ? [names.star[language]] : [])].join(", "),
    text: String(position),
    pictures: [picture, ...(star ? ["star"] : [])],
  };
}

// The page shows the list that the server gives now, all of it and nothing else. The result
// is that list, so that a test can say which case it has made.
async function expectMap(
  page: Page,
  server: StepwiseServer,
  { profile }: StoredEntry,
  pathway: Pathway,
  language: Language = "id",
): Promise<ListedLevel[]> {
  const listed = await listLevels(server, profile.id(), pathway);
  await expect.poll(() => shownLevels(page)).toEqual(listed.map((one) => drawn(one, language)));
  await expect(waiting(page, language)).toHaveCount(0);
  await expect(page.getByText(names.noLevels[language], { exact: true })).toHaveCount(
    listed.length === 0 ? 1 : 0,
  );
  // The levels, the two ways out and the settings.
  await expect(page.getByRole("button")).toHaveCount(listed.length + 3);
  return listed;
}

const states = (listed: readonly ListedLevel[]) =>
  listed.map(({ state, star }) => (star ? `${state} star` : state));

// The map is there and does not know its levels yet.
async function expectWaiting(page: Page, language: Language = "id"): Promise<void> {
  await expect(waiting(page, language)).toBeVisible();
  await expect(levels(page)).toHaveCount(0);
  await expect(control(page, "settings", language)).toBeVisible();
}

async function expectFailed(page: Page, language: Language = "id"): Promise<void> {
  const text = page.getByText(translations.errors.general[language], { exact: true });
  await expect(text).toBeVisible();
  await expect(page.locator("main img[src*='/general-error-']")).toBeVisible();
  await expect(control(page, "tryAgain", language)).toBeVisible();
  await expect(waiting(page, language)).toHaveCount(0);
  await expect(levels(page)).toHaveCount(0);
}

const countLists = ({ requests }: Recorder) =>
  requests.filter(({ url }) => url.includes("/pathways/")).length;

// Each reading of one level, in the order of sending, so that they are counted.
const levelReads = ({ requests }: Recorder) =>
  requests
    .map(({ method, url }) => `${method} ${new URL(url).pathname}`)
    .filter((one) => one.includes(" /api/v1/levels"));
const readingsOf = (...ids: string[]) => ids.map((id) => `GET ${levelPath(id)}`);

// What the app has asked the server for, once each. An address that is not known here is not
// shown, because nobody knows what it holds. The reading of one level is known only for the
// levels that the test has opened.
function asked({ requests }: Recorder, ...opened: string[]): string[] {
  const known = [`GET ${me}`, `POST ${players}`, ...pathways.map((one) => `GET ${listPath(one)}`)];
  known.push(...readingsOf(...opened));
  const all = requests
    .filter(({ url }) => !/^\/(?:assets\/.*)?$/.test(new URL(url).pathname))
    .map(({ method, url }) => `${method} ${new URL(url).pathname}`);
  return [...new Set(all.map((one) => (known.includes(one) ? one : "another request")))].sort();
}

// Only yes or no, because the text holds the IDs.
const isStored = async (page: Page, list: string) => (await storedList(page)) === list;

async function made(server: StepwiseServer, ...wanted: Language[]): Promise<StoredEntry[]> {
  const profiles = await makeProfiles(server, ...wanted);
  return profiles.map((profile, at) => ({ profile, mark: at + 1 }));
}

async function deleteOnServer({ origin }: StepwiseServer, { profile }: StoredEntry) {
  const headers = { Authorization: `Bearer ${profile.id()}` };
  const { status } = await fetch(`${origin}${me}`, { method: "DELETE", headers });
  if (status !== 204) {
    throw new Error(`Not deleted: ${status}`);
  }
}

// From the start screen to the map.
async function openMap(
  page: Page,
  at: number,
  pathway: Pathway,
  language: Language = "id",
): Promise<void> {
  await card(page, at).click();
  await choice(page, pathway, language).click();
}

// Lets the server answer each list at once and keeps the answer back until the test gives
// it to the page, by its place in the order of asking.
async function holdLists(page: Page): Promise<(() => Promise<void>)[]> {
  const held: (() => Promise<void>)[] = [];
  await page.route(listAddress, async (route) => {
    const response = await route.fetch();
    held.push(() => route.fulfill({ response }));
  });
  return held;
}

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

test.describe(() => {
  test.use({ plan: fifteen });

  test("map: 15 levels, none and one are shown exactly as the server lists them, and a pathway without a level says so with a picture", async ({
    page,
    server,
    recorder,
  }) => {
    const [one, other] = (await made(server, "id", "en")) as [StoredEntry, StoredEntry];
    for (const [at, star] of [true, false, true].entries()) {
      const id = `explorer-${at + 1}`;
      await solveLevel(server, one.profile.id(), { pathway: "explorer", id, star });
    }
    await openWithList(page, listOf([one, other]));
    await openMap(page, 0, "explorer");
    expect(states(await expectMap(page, server, one, "explorer"))).toEqual([
      "solved star",
      "solved",
      "solved star",
      "current",
      ...Array.from({ length: 11 }, () => "locked"),
    ]);
    await control(page, "back").click();
    await choice(page, "builder").click();
    expect(await expectMap(page, server, one, "builder")).toEqual([]);
    await expect(page.locator("main img[src*='/no-levels-']")).toBeVisible();
    await expect(message(page)).toBeEmpty();

    // The other player, in another language, and a first level that has come meanwhile.
    await control(page, "home").click();
    await openMap(page, 1, "builder", "en");
    expect(await expectMap(page, server, other, "builder", "en")).toEqual([]);
    await importLevels(server, { ...fifteen, builder: numberedLevels("builder", 1) });
    await control(page, "back", "en").click();
    await choice(page, "builder", "en").click();
    expect(states(await expectMap(page, server, other, "builder", "en"))).toEqual(["current"]);
    await control(page, "back", "en").click();
    await choice(page, "explorer", "en").click();
    expect(await expectMap(page, server, other, "explorer", "en")).toHaveLength(15);

    expect(asked(recorder)).toEqual(
      [`GET ${me}`, ...pathways.map((pathway) => `GET ${listPath(pathway)}`)].sort(),
    );
    expect(recorder.consoleLines).toHaveLength(0);
  });
});

test.describe(() => {
  const [one, two, three, four] = ["one", "two", "three", "four"].map((id) => ({ id })) as [
    { id: string },
    { id: string },
    { id: string },
    { id: string },
  ];
  const between = { id: "between" };
  test.use({ plan: { explorer: [one, two, three, four] } });

  test("map: an import that locks an open level again, several open levels, none, and a new version of a solved level are shown as the server lists them", async ({
    page,
    server,
    recorder,
  }) => {
    const [player] = (await made(server, "id")) as [StoredEntry];
    const solve = (id: string, star: boolean, version = 1) =>
      solveLevel(server, player.profile.id(), { pathway: "explorer", id, star, version });
    await solve("one", true);
    await solve("two", false);
    await openWithList(page, listOf([player]));
    await openMap(page, 0, "explorer");
    const next = async () => {
      await control(page, "back").click();
      await choice(page, "explorer").click();
      return states(await expectMap(page, server, player, "explorer"));
    };
    expect(await next()).toEqual(["solved star", "solved", "current", "locked"]);

    await importLevels(server, { explorer: [one, two, between, three, four] });
    expect(await next()).toEqual(["solved star", "solved", "current", "locked", "locked"]);

    // Unsolved levels before solved ones, and one that is no longer there.
    const retired = { explorer: [four] };
    await importLevels(server, { explorer: [three, between, two, one], retired });
    expect(await next()).toEqual(["current", "current", "solved", "solved star"]);

    // The level "one" is solved in its first version only. Nothing tells of the second.
    const newOne = { ...one, version: 2 };
    await importLevels(server, { explorer: [newOne, two, between, three], retired });
    expect(await next()).toEqual(["solved star", "solved", "current", "locked"]);
    expect((await listLevels(server, player.profile.id(), "explorer"))[0]?.version).toBe(2);
    await expect(page.locator("ol")).toHaveText("1234");

    // All are solved, so none is open.
    await solve("between", true);
    await solve("three", false);
    expect(await next()).toEqual(["solved star", "solved", "solved star", "solved"]);
    // A solved one opens as well.
    await levels(page).first().click();
    await expect(levels(page)).toHaveCount(0);
    await expect(board(page)).toBeVisible();
    await expect(page.getByRole("main").getByText("1", { exact: true })).toBeVisible();
    // The map has read no level by itself, and the one that was opened is read once.
    expect(levelReads(recorder)).toEqual(readingsOf("one"));
    expect(asked(recorder, "one")).toEqual(
      [...readingsOf("one"), `GET ${listPath("explorer")}`, `GET ${me}`].sort(),
    );
  });
});

test("map: a star is shown exactly where the server has one, and nothing stands in its place elsewhere", async ({
  page,
  server,
}) => {
  await importLevels(server, {
    explorer: numberedLevels("explorer", 5),
    builder: [...numberedLevels("builder", 3), { id: "plain", hasStarTarget: false }],
  });
  const [player] = (await made(server, "id")) as [StoredEntry];
  for (const [id, star] of [
    ["builder-1", false],
    ["builder-2", true],
    ["builder-3", false],
    ["plain", false],
  ] as const) {
    await solveLevel(server, player.profile.id(), { pathway: "builder", id, star });
  }
  await openWithList(page, listOf([player]));
  await openMap(page, 0, "builder");
  const listed = await expectMap(page, server, player, "builder");
  expect(states(listed)).toEqual(["solved", "solved star", "solved", "solved"]);
  await expect(page.locator("ol img[src*='/star-']")).toHaveCount(1);
  await expect(levels(page).nth(1).locator("img[src*='/star-']")).toBeVisible();
  // A better run later changes that, and only for its own level.
  await solveLevel(server, player.profile.id(), {
    pathway: "builder",
    id: "builder-1",
    star: true,
  });
  await control(page, "back").click();
  await choice(page, "builder").click();
  expect(states(await expectMap(page, server, player, "builder"))).toEqual([
    "solved star",
    "solved star",
    "solved",
    "solved",
  ]);
});

test("map: a replaced list with an unknown state shows that level as locked, and an order, numbers and stars that follow no rule are shown as they came", async ({
  page,
  server,
  recorder,
}) => {
  const [player] = (await made(server, "id")) as [StoredEntry];
  const entry = (position: number, state: string, star = false): ListedLevel => ({
    ...{ id: `level-${position}`, version: 1, position, state, star, best_blocks: null },
  });
  const listed = [
    entry(9, "paused"),
    entry(4, "current"),
    entry(12, "solved"),
    entry(2, "locked", true),
    entry(1, "locked"),
    entry(7, "Solved", true),
    entry(3, "solved", true),
  ];
  await page.route(listAddress, (route) =>
    route.fulfill({ status: 200, json: { pathway: "explorer", levels: listed } }),
  );
  await openWithList(page, listOf([player]));
  await openMap(page, 0, "explorer");
  await expect
    .poll(() => shownLevels(page))
    .toEqual(
      listed.map((one, at) =>
        drawn({ ...one, state: at === 0 || at === 5 ? "locked" : one.state }, "id"),
      ),
    );
  // It is no open level for a tap either.
  for (const at of [0, 5]) {
    await levels(page).nth(at).click();
    await expect(message(page)).toHaveText(translations.map.locked.id);
    await expect(levels(page)).toHaveCount(listed.length);
  }
  expect(levelReads(recorder)).toEqual([]);
  await levels(page).nth(1).click();
  await expect(page.getByRole("main").getByText("4", { exact: true })).toBeVisible();
  // The server has no level of that ID, which the screen says of the one level that it has read.
  await expect(page.getByText(translations.levelRefusals.levelGone.id)).toBeVisible();
  expect(levelReads(recorder)).toEqual(readingsOf("level-4"));
});

test("map: progress that was made between two visits is there on every way back, and a delayed reading shows that it waits and no old level", async ({
  page,
  server,
  recorder,
}) => {
  const [player] = (await made(server, "id")) as [StoredEntry];
  await openWithList(page, listOf([player]));
  const held = await holdLists(page);
  await openMap(page, 0, "explorer");
  let count = 1;
  const answer = async () => {
    await expect.poll(() => held.length).toBe(count);
    await expectWaiting(page);
    await held[count - 1]?.();
    count += 1;
    return states(await expectMap(page, server, player, "explorer"));
  };
  expect(await answer()).toEqual(["current", "locked", "locked", "locked", "locked"]);
  const back = () => control(page, "back").click();
  const ways: [string, () => Promise<void>, () => Promise<void>, string[]][] = [
    [
      "a level",
      async () => {
        await levels(page).first().click();
        await expect(board(page)).toBeVisible();
      },
      back,
      ["solved", "current", "locked", "locked", "locked"],
    ],
    [
      "the settings",
      () => control(page, "settings").click(),
      back,
      ["solved", "solved star", "current", "locked", "locked"],
    ],
    [
      "the choice",
      back,
      () => choice(page, "explorer").click(),
      ["solved", "solved star", "solved", "current", "locked"],
    ],
    [
      "the start screen",
      () => control(page, "home").click(),
      () => openMap(page, 0, "explorer"),
      ["solved", "solved star", "solved", "solved", "current"],
    ],
  ];
  for (const [at, [name, leave, comeBack, wanted]] of ways.entries()) {
    await leave();
    await expect(levels(page), name).toHaveCount(0);
    const id = `explorer-${at + 1}`;
    await solveLevel(server, player.profile.id(), { pathway: "explorer", id, star: at === 1 });
    await comeBack();
    expect(await answer(), name).toEqual(wanted);
  }
  // One reading for each visit, of the list and of the one level that was opened.
  expect(countLists(recorder)).toBe(1 + ways.length);
  expect(levelReads(recorder)).toEqual(readingsOf("explorer-1"));
});

test("map: a list that comes late is never shown on the map of the other pathway or of another player", async ({
  page,
  server,
}) => {
  const entries = await made(server, "id", "id");
  const [a, b] = entries as [StoredEntry, StoredEntry];
  await solveLevel(server, a.profile.id(), { pathway: "explorer", id: "explorer-1", star: true });
  await openWithList(page, listOf(entries));
  for (const isOldFirst of [true, false]) {
    for (const from of ["the other pathway", "another player"]) {
      const held = await holdLists(page);
      await openMap(page, 0, "explorer");
      await expect.poll(() => held.length).toBe(1);
      let owner = a;
      if (from === "the other pathway") {
        await control(page, "back").click();
        await choice(page, "builder").click();
      } else {
        owner = b;
        await control(page, "home").click();
        await openMap(page, 1, "explorer");
      }
      const pathway = from === "the other pathway" ? "builder" : "explorer";
      await expect.poll(() => held.length).toBe(2);
      const [old, own] = held as [() => Promise<void>, () => Promise<void>];
      if (isOldFirst) {
        const arrived = page.waitForResponse(listAddress);
        await old();
        await (await arrived).finished();
        await expectWaiting(page);
        await own();
        await expectMap(page, server, owner, pathway);
      } else {
        await own();
        await expectMap(page, server, owner, pathway);
        const arrived = page.waitForResponse(listAddress);
        await old();
        await (await arrived).finished();
        await expectMap(page, server, owner, pathway);
      }
      await page.unroute(listAddress);
      await control(page, "home").click();
    }
  }
});

test("map: after replaced answers that are no list, without a network and without an answer the map says so, repeats nothing by itself, and the next try of the child shows the levels", async ({
  page,
  server,
  recorder,
}) => {
  await page.clock.install();
  const [player] = (await made(server, "id")) as [StoredEntry];
  await openWithList(page, listOf([player]));
  await card(page, 0).click();
  const html = "<!doctype html><title>Login</title><p>502 Bad Gateway</p>";
  const code = (one: string) => ({ json: { error: { code: one } } });
  const level = { id: "one", version: 1, position: 1, state: "current", star: false };
  const faults: Record<string, (route: Route) => Promise<void> | undefined> = {
    "no network": (route) => route.abort("internetdisconnected"),
    "a 500 of the server": (route) => route.fulfill({ status: 500, ...code("internal_error") }),
    "a page with a 200": (route) =>
      route.fulfill({ status: 200, contentType: "text/html", body: html }),
    "a 401 of somebody else": (route) =>
      route.fulfill({ status: 401, contentType: "text/html", body: html }),
    "a refusal": (route) => route.fulfill({ status: 404, ...code("unknown_pathway") }),
    "the list of the other pathway": (route) =>
      route.fulfill({ status: 200, json: { pathway: "builder", levels: [] } }),
    "a list with a broken level": (route) =>
      route.fulfill({ status: 200, json: { pathway: "explorer", levels: [level] } }),
    "no answer": () => undefined,
  };
  let fault: ((route: Route) => Promise<void> | undefined) | undefined;
  await page.route(listAddress, (route) => (fault ? fault(route) : route.continue()));
  let count = 0;
  const expectFault = async (name: string) => {
    count += 1;
    if (name === "no answer") {
      await expect.poll(() => countLists(recorder)).toBe(count);
      await expectWaiting(page);
      await page.clock.fastForward(16_000);
    }
    await expectFailed(page);
    expect(countLists(recorder), name).toBe(count);
  };
  for (const [name, one] of Object.entries(faults)) {
    fault = one;
    await choice(page, "explorer").click();
    await expectFault(name);
    await page.clock.fastForward("30:00");
    await expectFailed(page);
    expect(countLists(recorder), name).toBe(count);
    // Another try that does not work either.
    await control(page, "tryAgain").click();
    await expectFault(name);
    fault = undefined;
    await control(page, "tryAgain").click();
    count += 1;
    await expectMap(page, server, player, "explorer");
    await expect(page.getByRole("main")).toBeFocused();
    // A list that has come is not asked for again either.
    await page.clock.fastForward("30:00");
    await expectMap(page, server, player, "explorer");
    expect(countLists(recorder), name).toBe(count);
    await control(page, "back").click();
  }
  expect(asked(recorder)).toEqual([`GET ${listPath("explorer")}`, `GET ${me}`]);
  expect(withoutOrigin(page, await page.content())).not.toContain("502");
});

for (const way of ["mouse", "touch", "keyboard"] as const) {
  test.describe(() => {
    test.use({ hasTouch: way === "touch" });

    test(`map: an open and a solved level open a screen with their number and board, which reads that level once and leads back, and a locked one says that it is locked and reads none: by ${way}`, async ({
      page,
      server,
      recorder,
    }) => {
      const [player] = (await made(server, "id")) as [StoredEntry];
      const solving = { pathway: "explorer", id: "explorer-1", star: true } as const;
      await solveLevel(server, player.profile.id(), solving);
      await openWithList(page, listOf([player]));
      await openMap(page, 0, "explorer");
      const tap = (target: Locator) =>
        way === "mouse" ? target.click() : way === "touch" ? target.tap() : target.press("Enter");
      const listed = await expectMap(page, server, player, "explorer");
      expect(states(listed)).toEqual(["solved star", "current", "locked", "locked", "locked"]);
      let lists = 1;
      const opened: string[] = [];
      for (const [at, { id, state, position }] of listed.entries()) {
        await tap(levels(page).nth(at));
        if (state === "locked") {
          await expect(message(page)).toHaveText(translations.map.locked.id);
          await expect(message(page).locator("img")).toHaveAttribute("src", /\/level-locked-/);
          await expectMap(page, server, player, "explorer");
        } else {
          await expect(levels(page)).toHaveCount(0);
          await expect(board(page)).toBeVisible();
          await expect(page.locator("main p")).toHaveText(String(position));
          await expect(message(page)).toBeEmpty();
          // The way back and the editor of an empty program, and nothing else to tap.
          await expect
            .poll(() => buttonNames(page))
            .toEqual([
              names.back.id,
              ...runNames("id"),
              ...[blockNames.move, blockNames.turn_left, blockNames.turn_right].map(({ id }) => id),
              editorPictures.placeBack.id,
              editorPictures.placeOn.id,
            ]);
          await tap(control(page, "back"));
          await expectMap(page, server, player, "explorer");
          lists += 1;
          opened.push(id);
        }
        expect(countLists(recorder)).toBe(lists);
        expect(levelReads(recorder)).toEqual(readingsOf(...opened));
      }
      // The answer goes with its screen.
      await tap(control(page, "back"));
      await expect(message(page)).toBeEmpty();
      expect(opened).toEqual(["explorer-1", "explorer-2"]);
      expect(asked(recorder, ...opened)).toEqual(
        [...readingsOf(...opened), `GET ${listPath("explorer")}`, `GET ${me}`].sort(),
      );
      expect(countRows(server)).toEqual({ players: 1, progress: 1 });
    });
  });
}

test("map: two players with two pathways each have their own progress, and going from one to the other sends nothing that changes", async ({
  page,
  server,
  recorder,
}) => {
  const entries = await made(server, "id", "en");
  const solved: [number, Pathway, number][] = [
    [0, "explorer", 3],
    [0, "builder", 1],
    [1, "explorer", 0],
    [1, "builder", 2],
  ];
  for (const [at, pathway, count] of solved) {
    for (const { id } of numberedLevels(pathway, count)) {
      const playerId = (entries[at] as StoredEntry).profile.id();
      await solveLevel(server, playerId, { pathway, id, star: at === 1 });
    }
  }
  const before = countRows(server);
  expect(before).toEqual({ players: 2, progress: 6 });
  await openWithList(page, listOf(entries));
  for (const _ of [1, 2]) {
    for (const [at, pathway, count] of solved) {
      const language = languages[at] ?? "id";
      // From one pathway to the other it is one tap to the choice.
      await (pathway === "explorer" ? card(page, at) : control(page, "back", language)).click();
      await choice(page, pathway, language).click();
      const listed = await expectMap(page, server, entries[at] as StoredEntry, pathway, language);
      expect(listed.filter(({ state }) => state === "solved")).toHaveLength(count);
      if (pathway === "builder") {
        await control(page, "home", language).click();
        await expect(cards(page)).toHaveCount(2);
      }
    }
  }
  expect(asked(recorder)).toEqual(
    [`GET ${me}`, ...pathways.map((pathway) => `GET ${listPath(pathway)}`)].sort(),
  );
  expect(countRows(server)).toEqual(before);
});

test("map: a new player reaches the map with two taps from the start screen, Play and a pathway", async ({
  page,
  server,
  recorder,
}) => {
  await page.goto("/");
  await page.evaluate(() => {
    Reflect.set(window, "taps", 0);
    window.addEventListener("click", () => {
      Reflect.set(window, "taps", Reflect.get(window, "taps") + 1);
    });
  });
  await control(page, "play").click();
  await choice(page, "explorer").click();
  await expect(levels(page)).toHaveCount(5);
  expect(await page.evaluate(() => Reflect.get(window, "taps"))).toBe(2);
  const id = (JSON.parse((await storedList(page)) ?? "") as { profiles: { id: string }[] })
    .profiles[0]?.id;
  await expectMap(page, server, { profile: { id: () => String(id) } }, "explorer");
  expect(recorder.sent("POST", players)).toHaveLength(1);
  expect(countRows(server)).toEqual({ players: 1, progress: 0 });
});

test("map: a player that the server no longer knows leads to the start screen with a marked card, and stays stored", async ({
  page,
  server,
  recorder,
}) => {
  const entries = await made(server, "id", "id");
  const [gone, other] = entries as [StoredEntry, StoredEntry];
  await openWithList(page, listOf(entries));
  await card(page, 0).click();
  await expect(choice(page, "explorer")).toBeVisible();
  await deleteOnServer(server, gone);
  await choice(page, "explorer").click();
  await expect(control(page, "newPlayer")).toBeVisible();
  await expect(cards(page)).toHaveCount(2);
  const marked = new RegExp(`${names.notFound.id}, ${names.removeCard.id}$`);
  await expect(card(page, 0)).toHaveAccessibleName(marked);
  await expect(card(page, 1)).not.toHaveAccessibleName(marked);
  // With the pathway of the last tap, and nothing else has changed.
  const wanted = listOf([{ ...gone, pathway: "explorer" }, other]);
  await expect.poll(() => isStored(page, wanted)).toBe(true);
  expect(countLists(recorder)).toBe(1);
  // The other one plays on.
  await openMap(page, 1, "explorer");
  await expectMap(page, server, other, "explorer");
  expect(asked(recorder)).toEqual([`GET ${listPath("explorer")}`, `GET ${me}`]);
});

test("map: when that is learned late, the map of another player stays as it is, and only the card is marked", async ({
  page,
  server,
}) => {
  const entries = await made(server, "id", "en");
  const [gone, other] = entries as [StoredEntry, StoredEntry];
  await openWithList(page, listOf(entries));
  await card(page, 0).click();
  await deleteOnServer(server, gone);
  const held = await holdLists(page);
  await choice(page, "explorer").click();
  await expect.poll(() => held.length).toBe(1);
  // The start screen learns it by itself, so its readings get no answer yet.
  await page.route(`**${me}`, async (route) => {
    const { authorization } = await route.request().allHeaders();
    if (authorization !== `Bearer ${gone.profile.id()}`) {
      await route.continue();
    }
  });
  await control(page, "home").click();
  await openMap(page, 1, "builder", "en");
  await expect.poll(() => held.length).toBe(2);
  await held[1]?.();
  await expectMap(page, server, other, "builder", "en");
  const arrived = page.waitForResponse(listAddress);
  await held[0]?.();
  expect((await arrived).status()).toBe(401);
  await (await arrived).finished();
  await expectMap(page, server, other, "builder", "en");
  await expect(message(page)).toBeEmpty();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await control(page, "home", "en").click();
  await expect(card(page, 0)).toHaveAccessibleName(new RegExp(names.notFound.en));
  await expect(cards(page)).toHaveCount(2);
});

test("map: the pathway is the one that was tapped, also when the browser could not store it, and stays on the way through the settings and a level", async ({
  page,
  server,
  recorder,
}) => {
  const [player] = (await made(server, "id")) as [StoredEntry];
  const list = listOf([{ ...player, pathway: "explorer" }]);
  await openWithList(page, list);
  await card(page, 0).click();
  await refuseLists(page, true);
  await choice(page, "builder").click();
  await expectMap(page, server, player, "builder");
  for (const leave of [control(page, "settings"), levels(page).first()]) {
    await leave.click();
    await expect(levels(page)).toHaveCount(0);
    await control(page, "back").click();
    await expectMap(page, server, player, "builder");
  }
  expect(await isStored(page, list)).toBe(true);
  expect(levelReads(recorder)).toEqual(readingsOf("builder-1"));
  expect(asked(recorder, "builder-1")).toEqual(
    [...readingsOf("builder-1"), `GET ${listPath("builder")}`, `GET ${me}`].sort(),
  );
});

test("map: a return as from the page cache of the browser reads the list again and shows no old one", async ({
  page,
  server,
  recorder,
}) => {
  const [player] = (await made(server, "id")) as [StoredEntry];
  await openWithList(page, listOf([player]));
  await openMap(page, 0, "explorer");
  await expectMap(page, server, player, "explorer");
  const solving = { pathway: "explorer", id: "explorer-1", star: true } as const;
  await solveLevel(server, player.profile.id(), solving);
  const held = await holdLists(page);
  await page.evaluate(() => {
    window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
  });
  await expectWaiting(page);
  await expect.poll(() => held.length).toBe(1);
  await held[0]?.();
  expect(states(await expectMap(page, server, player, "explorer"))[0]).toBe("solved star");
  expect(countLists(recorder)).toBe(2);
});

for (const [size, width, height] of [
  ["tablet upright", 800, 1280],
  ["tablet across", 1280, 800],
  ["laptop", 1366, 768],
] as const) {
  test.describe(() => {
    test.use({ plan: fifteen, viewport: { width, height } });

    test(`map: 15 levels, none, the waiting, a replaced failure, the answer of a locked level and an opened level fit the window, with a name, a picture and 48 by 48 for every control: ${size}`, async ({
      page,
      server,
    }) => {
      const entries = await made(server, "id", "en");
      for (const { profile } of entries) {
        for (const [at, star] of [true, false, true].entries()) {
          const id = `explorer-${at + 1}`;
          await solveLevel(server, profile.id(), { pathway: "explorer", id, star });
        }
      }
      const check = async () => {
        await page.waitForFunction(() => [...document.images].every((one) => one.complete));
        for (const button of await page.getByRole("button").all()) {
          const box = await boxOf(button);
          expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(48);
          await expect(button).toBeInViewport({ ratio: 1 });
          await expect(button).not.toHaveAccessibleName("");
          for (const picture of await button.locator("img").all()) {
            const drawing = await boxOf(picture);
            expect(Math.min(drawing.width, drawing.height)).toBeGreaterThanOrEqual(40);
          }
          await expect(button.locator("img")).not.toHaveCount(0);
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
            const { scrollWidth, clientWidth, scrollHeight, clientHeight } =
              document.documentElement;
            return [scrollWidth - clientWidth, scrollHeight - clientHeight];
          }),
        ).toEqual([0, 0]);
        const html = await page.content();
        expect(entries.some(({ profile }) => html.includes(profile.id()))).toBe(false);
      };
      await openWithList(page, listOf(entries));
      for (const [at, player] of entries.entries()) {
        const language = languages[at] ?? "id";
        await openMap(page, at, "explorer", language);
        expect(await expectMap(page, server, player, "explorer", language)).toHaveLength(15);
        await check();
        // The star covers neither the number nor the picture of the state.
        const [picture, star] = await Promise.all(
          (await levels(page).first().locator("img").all()).map(boxOf),
        );
        const number = await boxOf(levels(page).nth(14).getByText("15", { exact: true }));
        const [first, last] = [
          await boxOf(levels(page).first()),
          await boxOf(levels(page).nth(14)),
        ];
        expect((star?.x ?? 0) - first.x).toBeGreaterThanOrEqual(number.x + number.width - last.x);
        expect(star?.y).toBeGreaterThan((picture?.y ?? 0) + (picture?.height ?? 0) / 2);

        // The answer of a locked level moves nothing, so a second tap hits the same one.
        const places = await Promise.all((await levels(page).all()).map(boxOf));
        await levels(page).nth(8).dblclick();
        await expect(message(page)).toHaveText(translations.map.locked[language]);
        expect(await Promise.all((await levels(page).all()).map(boxOf))).toEqual(places);
        const said = await boxOf(message(page));
        expect(places.every((place) => isApart(said, place))).toBe(true);
        await check();

        await levels(page).nth(3).click();
        await expect(board(page, language)).toBeVisible();
        await expect(page.locator("main p")).toHaveText("4");
        await check();
        await page.route(listAddress, () => {}, { times: 1 });
        await control(page, "back", language).click();
        await expectWaiting(page, language);
        await check();
        await page.route(listAddress, (route) => route.fulfill({ status: 500 }), { times: 1 });
        await control(page, "back", language).click();
        await choice(page, "builder", language).click();
        await expectFailed(page, language);
        await check();
        await control(page, "tryAgain", language).click();
        await expectMap(page, server, player, "builder", language);
        await check();
        await control(page, "home", language).click();
      }
    });

    test(`map: the second one of two quick taps on a pathway or on another try opens no level: ${size}`, async ({
      page,
      server,
      recorder,
    }) => {
      const [player] = (await made(server, "id")) as [StoredEntry];
      // Every level could be opened.
      for (const { id } of fifteen.explorer) {
        await solveLevel(server, player.profile.id(), { pathway: "explorer", id, star: true });
      }
      await openWithList(page, listOf([player]));
      await card(page, 0).click();
      const tapTwice = async (target: Locator, dx: number, dy: number): Promise<Box> => {
        const box = await boxOf(target);
        await page.mouse.dblclick(box.x + box.width * dx, box.y + box.height * dy);
        return box;
      };
      const expectApart = async (tapped: Box) => {
        await expectMap(page, server, player, "explorer");
        // Whenever the second tap comes, nothing of the map is there.
        for (const button of await page.getByRole("button").all()) {
          expect(isApart(tapped, await boxOf(button))).toBe(true);
        }
      };
      for (const [dx, dy] of [
        [0.5, 0.5],
        [0.05, 0.05],
        [0.95, 0.05],
      ] as const) {
        const before = await boxOf(choice(page, "builder"));
        const tapped = await tapTwice(choice(page, "explorer"), dx, dy);
        await expectApart(tapped);
        for (const button of await page.getByRole("button").all()) {
          expect(isApart(before, await boxOf(button))).toBe(true);
        }
        await control(page, "back").click();
      }
      await page.route(listAddress, (route) => route.fulfill({ status: 500 }), { times: 1 });
      await choice(page, "explorer").click();
      await expectFailed(page);
      const lists = countLists(recorder);
      await expectApart(await tapTwice(control(page, "tryAgain"), 0.5, 0.5));
      expect(countLists(recorder)).toBe(lists + 1);
      expect(levelReads(recorder)).toEqual([]);
    });
  });
}
