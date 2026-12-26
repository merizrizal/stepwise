// A new recovery code on the build in Chrome, with a real Stepwise server: the warning, the
// one call, the code on its screen, and what the settings say when it was not seen.
//
// Whether a code works is always asked from the real server by the test itself. Where an
// answer is not the server's own, the name of the test says "replaced"; a delayed one is its
// own.
//
// The codes and IDs here are real ones of temporary databases, unless a test says that its
// code is made up. A failed assertion prints both sides, a waiting one also the element that
// it looks at, and Playwright writes the text of the page of a failed test into a file. So no
// test gives a code, an ID or an element that holds a code to expect(), and every page is
// emptied before a test ends.

import type { Browser, Locator, Page, Route } from "@playwright/test";
import { type Language, languages, type Pathway, pathways } from "../src/keys.ts";
import { avatarName, nicknameWord } from "../src/text.ts";
import { type PictureName, translations } from "../src/translations.ts";
import { listLevels, numberedLevels, solveLevel, writeTree } from "./support/levels.ts";
import {
  listOf,
  type MadeProfile,
  makeProfiles,
  openWithList,
  storedList,
} from "./support/profiles.ts";
import { countRows } from "./support/rows.ts";
import { expect, type StepwiseServer, startServer, test } from "./support/server.ts";
import { type Recorder, record } from "./support/test.ts";

const players = "/api/v1/players";
const me = `${players}/me`;
const newCode = `${me}/recovery-code`;
const { pictures: names, pathways: words, languages: ownNames, codes: texts } = translations;
const general = translations.errors.general;
const ages = { explorer: "6–9", builder: "9–12" } as const;
// The 32 characters without I, L, O and U.
const codeForm = /^[0-9A-HJKMNP-TV-Z]{6}$/;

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
const cards = (page: Page) => page.getByRole("listitem");
const card = (page: Page, at: number) => cards(page).nth(at).getByRole("button").first();
const waiting = (page: Page, language: Language = "id") =>
  page.getByRole("status").getByRole("img", { name: names.waiting[language], exact: true });
const message = (page: Page) => page.getByRole("status").nth(1);
const drawing = (page: Page, file: string) => page.locator(`main img[src*='/${file}-']`);

type Entry = { readonly profile: MadeProfile };

async function made(server: StepwiseServer, ...wanted: Language[]): Promise<Entry[]> {
  return (await makeProfiles(server, ...wanted)).map((profile) => ({ profile }));
}

const onlyOne = async (server: StepwiseServer, language: Language = "id") =>
  (await made(server, language))[0] as Entry;

// The codes that were asked for. The call has no body.
const countCalls = (recorder: Recorder) => recorder.sent("POST", newCode).length;
const countChanging = ({ requests }: Recorder) =>
  requests.filter(({ method }) => method !== "GET").length;

interface Recovery {
  readonly status: number;
  readonly error: unknown;
  isFor(entry: Entry): boolean;
}

// Uses a code up, as another device would. It asks the server directly.
async function recover({ origin }: StepwiseServer, code: () => string): Promise<Recovery> {
  const answer = await fetch(`${origin}${players}/recover`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code: code() }),
  });
  const body = await answer.json().catch(() => undefined);
  return {
    status: answer.status,
    error: body?.error?.code,
    isFor: ({ profile }) => body?.player_id === profile.id(),
  };
}

async function expectNotWorking(server: StepwiseServer, code: () => string): Promise<void> {
  const { status, error } = await recover(server, code);
  expect([status, error]).toEqual([404, "recovery_failed"]);
}

async function expectWorking(server: StepwiseServer, code: () => string, whose: Entry) {
  const recovery = await recover(server, code);
  expect(recovery.status).toBe(200);
  expect(recovery.isFor(whose)).toBe(true);
}

// From the start screen to the settings.
async function openSettings(
  page: Page,
  at: number,
  language: Language = "id",
  pathway: Pathway = "explorer",
): Promise<void> {
  await card(page, at).click();
  await choice(page, pathway, language).click();
  await control(page, "settings", language).click();
  await expect(control(page, "showCode", language)).toBeVisible();
}

async function openWarning(page: Page, at = 0, language: Language = "id", pathway?: Pathway) {
  await openSettings(page, at, language, pathway);
  await control(page, "showCode", language).click();
  await expectWarning(page, language, pathway);
}

// The warning, its way back and the control that confirms, and no other control.
async function expectWarning(
  page: Page,
  language: Language = "id",
  pathway: Pathway = "explorer",
): Promise<void> {
  const hasWords = pathway === "builder";
  await expect(drawing(page, "old-code-ends")).toBeVisible();
  // Where no words stand beside it, the picture says it to a screen reader.
  await expect(drawing(page, "old-code-ends")).toHaveAttribute(
    "alt",
    hasWords ? "" : names.oldCodeEnds[language],
  );
  await expect(page.getByText(texts.warning[language], { exact: true })).toHaveCount(
    hasWords ? 1 : 0,
  );
  await expect(control(page, "confirm", language)).toHaveText(
    hasWords ? names.confirm[language] : "",
  );
  await expect(control(page, "back", language)).toBeVisible();
  await expect(page.getByRole("button")).toHaveCount(2);
}

// The screen of a code, by everything on it but the code.
async function expectCodeScreen(
  page: Page,
  language: Language = "id",
  pathway: Pathway = "explorer",
): Promise<void> {
  const hasWords = pathway === "builder";
  for (const [file, name] of [
    ["write-down", names.writeDown[language]],
    ["works-once", names.worksOnce[language]],
  ] as const) {
    await expect(drawing(page, file)).toBeVisible();
    await expect(drawing(page, file)).toHaveAttribute("alt", hasWords ? "" : name);
    await expect(page.getByText(name, { exact: true })).toHaveCount(hasWords ? 1 : 0);
  }
  // Nothing that copies, and nothing to write in.
  await expect(control(page, "back", language)).toBeVisible();
  await expect(page.getByRole("button")).toHaveCount(1);
  await expect(page.locator("a, input, textarea, select, [contenteditable]")).toHaveCount(0);
}

// The code of the page, as a function, so that printing it by mistake shows nothing.
async function readCode(page: Page): Promise<() => string> {
  const shown = await page.locator("main ol > li").allTextContents();
  const code = shown.join("");
  expect(shown.length).toBe(6);
  expect(shown.every((one) => one.length === 1)).toBe(true);
  expect(codeForm.test(code)).toBe(true);
  return () => code;
}

// Where the page holds the code, whole or taken apart into its characters: the names of the
// places and never the code.
function placesWith(page: Page, code: () => string): Promise<string[]> {
  return page.evaluate(async (wanted) => {
    const holds = (text: unknown) =>
      String(text ?? "")
        .replace(/[\s,;|"'[\]{}:-]/g, "")
        .toUpperCase()
        .includes(wanted);
    const every = [...document.querySelectorAll("*")];
    const attributes = every.flatMap((one) => [...one.attributes]);
    const stored = (storage: Storage) =>
      Object.keys(storage).flatMap((key) => [key, storage.getItem(key)]);
    const places: Record<string, unknown[]> = {
      text: [document.documentElement.textContent],
      source: [document.documentElement.outerHTML],
      attribute: [
        ...attributes.map(({ value }) => value),
        // One character in each of several attributes of one kind.
        ...[...new Set(attributes.map(({ name }) => name))].map((name) =>
          every.map((one) => one.getAttribute(name) ?? "").join(""),
        ),
      ],
      storage: [...stored(window.localStorage), ...stored(window.sessionStorage)],
      database: (await indexedDB.databases()).map(({ name }) => name),
      cookie: [document.cookie],
      address: [window.location.href, window.name],
      title: [document.title],
      history: [JSON.stringify(window.history.state)],
    };
    return Object.entries(places)
      .filter(([, values]) => values.some(holds))
      .map(([place]) => place);
  }, code());
}

type CodeHandler = (route: Route) => Promise<void> | undefined;

// Decides what becomes of each request for a new code.
const onNewCode = (page: Page, handler: CodeHandler) => page.route(`**${newCode}`, handler);

interface HeldCall {
  // The server has made the code. Without the network its answer never comes to the page.
  readonly code: () => string;
  pass(): Promise<void>;
  lose(): Promise<void>;
}

// The server answers at once, and the page gets the answer when the test says so.
async function holdAnswers(page: Page): Promise<HeldCall[]> {
  const held: HeldCall[] = [];
  await onNewCode(page, async (route) => {
    const response = await route.fetch();
    const { recovery_code: code } = await response.json();
    held.push({
      code: () => String(code),
      pass: () => route.fulfill({ response }),
      lose: () => route.abort("connectionreset"),
    });
  });
  return held;
}

const heldAt = async (held: readonly HeldCall[], at: number): Promise<HeldCall> => {
  await expect.poll(() => held.length).toBe(at + 1);
  return held[at] as HeldCall;
};

// The settings say this about a code and nothing else, or nothing at all.
async function expectNotice(
  page: Page,
  notice: "lost" | "notShown" | undefined,
  language: Language = "id",
): Promise<void> {
  await expect(control(page, "showCode", language)).toBeVisible();
  for (const one of ["lost", "notShown"] as const) {
    await expect(
      page.getByRole("status").getByText(texts[one][language], { exact: true }),
    ).toHaveCount(one === notice ? 1 : 0);
  }
  // A closed eye, and the old code that is crossed out.
  await expect(drawing(page, "no-code")).toHaveCount(notice === undefined ? 0 : 1);
  await expect(drawing(page, "old-code-ends")).toHaveCount(notice === undefined ? 0 : 1);
  await expect(message(page)).toBeEmpty();
}

// The warning says that no code can be shown, and it can be confirmed again.
async function expectLost(page: Page, language: Language = "id", pathway?: Pathway) {
  await expect(message(page)).toHaveText(texts.lost[language]);
  await expect(message(page).locator("img")).toHaveAttribute("src", /\/no-code-/);
  await expect(waiting(page, language)).toHaveCount(0);
  await expectWarning(page, language, pathway);
  await expect(control(page, "confirm", language)).toHaveAttribute("aria-disabled", "false");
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

    test(`show code: nothing is sent before the second tap, the warning has a picture for Explorer and words as well for Builder, and then one call shows six characters: by ${way}`, async ({
      page,
      server,
      recorder,
    }) => {
      const entry = await onlyOne(server);
      await openWithList(page, listOf([entry]));
      const tap = (target: Locator) =>
        way === "mouse" ? target.click() : way === "touch" ? target.tap() : target.press("Enter");
      let count = 0;
      for (const pathway of pathways) {
        await openSettings(page, 0, "id", pathway);
        // The first tap, the way back, the first tap again, and a return to the page.
        await tap(control(page, "showCode"));
        await expect(page.getByRole("main")).toBeFocused();
        await expectWarning(page, "id", pathway);
        await tap(control(page, "back"));
        await expectNotice(page, undefined);
        await tap(control(page, "showCode"));
        await leaveAndReturn(page);
        await expectWarning(page, "id", pathway);
        expect(countChanging(recorder)).toBe(count);

        await tap(control(page, "confirm"));
        await expectCodeScreen(page, "id", pathway);
        await expect(page.getByRole("main")).toBeFocused();
        count += 1;
        expect(recorder.sent("POST", newCode)).toEqual(Array(count).fill(""));
        const code = await readCode(page);
        // The player is still the same.
        const { nickname, avatar } = entry.profile;
        await expect(page.getByText(nicknameWord(nickname, "id"), { exact: true })).toBeVisible();
        await expect(
          page.getByRole("img", { name: avatarName(avatar, "id"), exact: true }),
        ).toBeVisible();
        await tap(control(page, "back"));
        await expectNotice(page, undefined);
        await expectWorking(server, code, entry);
        await tap(control(page, "home"));
        await expect(cards(page)).toHaveCount(1);
      }
      expect(countChanging(recorder)).toBe(count);
      expect(countRows(server)).toEqual({ players: 1, progress: 0 });
      expect(recorder.consoleLines).toHaveLength(0);
    });
  });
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

// Another browser with nothing in it but the player of a recovery.
async function openElsewhere(browser: Browser, server: StepwiseServer, entry: Entry) {
  const context = await browser.newContext({ baseURL: server.origin });
  const recorder = await record(context, server.origin);
  const page = await context.newPage();
  await openWithList(page, listOf([entry]));
  return { page, recorder, close: () => context.close() };
}

testWithLevels(
  "show code: the shown code opens the same player with the same map in another browser, once, and every code before it no longer works",
  async ({ page, browser, server, recorder }) => {
    const entry = await onlyOne(server);
    const { profile } = entry;
    const solved = { pathway: "explorer", id: "explorer-1", star: true } as const;
    await solveLevel(server, profile.id(), solved);
    await openWithList(page, listOf([entry]));

    await openWarning(page);
    await control(page, "confirm").click();
    await expectCodeScreen(page);
    const first = await readCode(page);
    await expectNotWorking(server, profile.code);
    await control(page, "back").click();
    await control(page, "showCode").click();
    await control(page, "confirm").click();
    await expectCodeScreen(page);
    const second = await readCode(page);
    expect(first() === second()).toBe(false);
    await expectNotWorking(server, first);
    await expectWorking(server, second, entry);
    await expectNotWorking(server, second);
    expect(countCalls(recorder)).toBe(2);

    await control(page, "back").click();
    await control(page, "back").click();
    await expect.poll(async () => (await shownMap(page)).length).toBe(3);
    const elsewhere = await openElsewhere(browser, server, entry);
    await card(elsewhere.page, 0).click();
    await choice(elsewhere.page, "explorer").click();
    await expect.poll(async () => (await shownMap(elsewhere.page)).length).toBe(3);
    expect(await shownMap(elsewhere.page)).toEqual(await shownMap(page));
    const [level] = await listLevels(server, profile.id(), "explorer");
    expect([level?.state, level?.star]).toEqual(["solved", true]);
    await expect(
      elsewhere.page.getByText(nicknameWord(profile.nickname, "id"), { exact: true }),
    ).toBeVisible();
    expect(await elsewhere.recorder.findings()).toEqual([]);
    await elsewhere.close();
    expect(countRows(server)).toEqual({ players: 1, progress: 1 });
  },
);

test("show code: the code is in the text of its screen only, in no storage value, attribute, address or title, and it is gone after every way out", async ({
  page,
  context,
  server,
  recorder,
}) => {
  const entry = await onlyOne(server);
  const list = listOf([entry]);
  await openWithList(page, list);
  const ways: Record<string, () => Promise<unknown>> = {
    "the way back": () => control(page, "back").click(),
    "the way back by the keyboard": () => control(page, "back").press("Enter"),
    "leaving the page and coming back": () => leaveAndReturn(page),
    "a new load": () => page.reload(),
    "another page and the Back button of the browser": async () => {
      await page.goto("about:blank");
      await page.goBack();
    },
  };
  const outside = () => page.evaluate(() => window.location.href);
  const before = await outside();
  let count = 0;
  for (const [name, leave] of Object.entries(ways)) {
    await openWarning(page);
    const stored = await context.storageState();
    await control(page, "confirm").click();
    count += 1;
    await expectCodeScreen(page);
    const code = await readCode(page);
    // The search finds it where it has to be, taken apart into its characters.
    expect(await placesWith(page, code), name).toEqual(["text"]);
    expect(JSON.stringify(await context.storageState()) === JSON.stringify(stored)).toBe(true);
    expect((await outside()) === before).toBe(true);
    await leave();
    await expect(drawing(page, "write-down"), name).toHaveCount(0);
    await expect(page.getByRole("button").first()).toBeVisible();
    expect(await placesWith(page, code), name).toEqual([]);
    // It does not come back with its screen, and nothing asks for another one.
    if (await control(page, "showCode").isVisible()) {
      await expectNotice(page, undefined);
      await control(page, "showCode").click();
      await expectWarning(page);
      expect(await placesWith(page, code), name).toEqual([]);
      await control(page, "back").click();
      await control(page, "home").click();
    }
    await expect(cards(page)).toHaveCount(1);
    expect(countCalls(recorder), name).toBe(count);
    await expectWorking(server, code, entry);
  }
  // Nothing beyond the list with the last pathway, and the language.
  const keys = await page.evaluate(() => Object.keys(window.localStorage).sort());
  expect(keys).toEqual(["stepwise.language", "stepwise.profiles"]);
  const wanted = listOf([{ ...entry, pathway: "explorer" }]);
  expect((await storedList(page)) === wanted).toBe(true);
  expect(countChanging(recorder)).toBe(count);
  expect(recorder.consoleLines).toHaveLength(0);
});

test("show code: a page that is left holds no code in the same moment, and a call that still runs then shows nothing after the return", async ({
  page,
  server,
  recorder,
}) => {
  const entry = await onlyOne(server);
  await openWithList(page, listOf([entry]));
  await openWarning(page);
  await control(page, "confirm").click();
  await expectCodeScreen(page);
  // Asked before anything else can run, because the browser may keep the page as it is.
  const left = await page.evaluate(() => {
    const count = () => document.querySelectorAll("main ol > li").length;
    const before = count();
    window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
    return [before, count()];
  });
  expect(left).toEqual([6, 0]);
  await expectNotice(page, undefined);

  const held = await holdAnswers(page);
  await control(page, "showCode").click();
  await control(page, "confirm").click();
  const call = await heldAt(held, 0);
  await leaveAndReturn(page);
  await expectWarning(page);
  await call.pass();
  await expect(control(page, "confirm")).toHaveAttribute("aria-disabled", "false");
  await expectWarning(page);
  expect(await placesWith(page, call.code)).toEqual([]);
  await control(page, "back").click();
  await expectNotice(page, "notShown");
  expect(countCalls(recorder)).toBe(2);
});

test("show code: after a replaced answer that is no success, without a network and without an answer the warning says all that is known, nothing is sent again, and the next tap shows a code", async ({
  page,
  server,
  recorder,
}) => {
  await page.clock.install();
  const entry = await onlyOne(server);
  await openWithList(page, listOf([entry]));
  const html = "<!doctype html><title>Login</title><p>502 Bad Gateway</p>";
  const error = (code: string) => ({ json: { error: { code } } });
  const faults: Record<string, CodeHandler> = {
    "a 500 of the server": (route) => route.fulfill({ status: 500, ...error("internal_error") }),
    "a page with a 200": (route) =>
      route.fulfill({ status: 200, contentType: "text/html", body: html }),
    // No code of the keypad.
    "a code that nobody could enter": (route) =>
      route.fulfill({ status: 200, json: { recovery_code: "OIL-U0" } }),
    "no network": (route) => route.abort("internetdisconnected"),
    // The server has made the code, and only the answer is lost.
    "a lost answer": async (route) => {
      await route.fetch();
      await route.abort("connectionreset");
    },
    "no answer": () => undefined,
  };
  let fault: CodeHandler | undefined;
  await onNewCode(page, (route) => (fault ? fault(route) : route.continue()));
  let count = 0;
  let last = entry.profile.code;
  for (const [at, [name, one]] of Object.entries(faults).entries()) {
    const pathway = at % 2 === 0 ? "explorer" : "builder";
    await openWarning(page, 0, "id", pathway);
    const expectFault = async () => {
      await control(page, "confirm").click();
      count += 1;
      if (name === "no answer") {
        await expect.poll(() => countCalls(recorder)).toBe(count);
        await expect(waiting(page)).toBeVisible();
        await expect(message(page)).toBeEmpty();
        await page.clock.fastForward(26_000);
      }
      await expectLost(page, "id", pathway);
      expect(countCalls(recorder), name).toBe(count);
    };
    fault = one;
    await expectFault();
    // Time alone sends nothing, and the message stays.
    await page.clock.fastForward("30:00");
    await expectLost(page, "id", pathway);
    // Another try that does not work either.
    await expectFault();
    // Neither a return nor the way to the settings and back sends anything.
    await leaveAndReturn(page);
    await expectWarning(page, "id", pathway);
    await control(page, "back").click();
    await expectNotice(page, undefined);
    await control(page, "showCode").click();
    await expectWarning(page, "id", pathway);
    await expect(message(page)).toBeEmpty();
    expect(countCalls(recorder), name).toBe(count);
    if (name === "a lost answer") {
      // So "may no longer work" is true.
      await expectNotWorking(server, last);
    }

    fault = undefined;
    await control(page, "confirm").click();
    count += 1;
    await expectCodeScreen(page, "id", pathway);
    last = await readCode(page);
    expect(countCalls(recorder), name).toBe(count);
    await control(page, "back").click();
    await control(page, "home").click();
  }
  await expectWorking(server, last, entry);
  expect(countChanging(recorder)).toBe(count);
  expect(countRows(server)).toEqual({ players: 1, progress: 0 });
});

test("show code: after a replaced refusal the general message is shown, and nothing is sent again", async ({
  page,
  server,
  recorder,
}) => {
  await page.clock.install();
  await openWithList(page, listOf([await onlyOne(server, "en")]));
  await onNewCode(page, (route) =>
    route.fulfill({ status: 400, json: { error: { code: "invalid_request" } } }),
  );
  await openWarning(page, 0, "en", "builder");
  await control(page, "confirm", "en").click();
  await expect(message(page)).toHaveText(general.en);
  await expect(message(page).locator("img")).toHaveAttribute("src", /\/general-error-/);
  await expectWarning(page, "en", "builder");
  await page.clock.fastForward("30:00");
  await expect(message(page)).toHaveText(general.en);
  expect(countCalls(recorder)).toBe(1);
  // Nothing is left of it on the settings.
  await control(page, "back", "en").click();
  await expectNotice(page, undefined, "en");
});

test("show code: while the call runs the waiting sign is shown, more taps send nothing, and the way back works", async ({
  page,
  server,
  recorder,
}) => {
  const entry = await onlyOne(server);
  await openWithList(page, listOf([entry]));
  const held = await holdAnswers(page);
  await openWarning(page);
  const confirm = control(page, "confirm");
  // Five in one moment.
  await confirm.evaluate((button) => {
    for (const _ of [1, 2, 3, 4, 5]) {
      (button as HTMLButtonElement).click();
    }
  });
  const call = await heldAt(held, 0);
  await expect(waiting(page)).toBeVisible();
  await expect(confirm).toHaveAttribute("aria-disabled", "true");
  await confirm.click({ force: true });
  await confirm.press("Enter");
  // Also after leaving and coming back, because the first call still runs.
  await control(page, "back").click();
  await expectNotice(page, undefined);
  await control(page, "showCode").click();
  await expect(confirm).toHaveAttribute("aria-disabled", "true");
  await confirm.click({ force: true });
  await call.pass();
  await expect(confirm).toHaveAttribute("aria-disabled", "false");
  await expectWarning(page);
  expect(await placesWith(page, call.code)).toEqual([]);
  expect(countCalls(recorder)).toBe(1);
  // The next one is a try of its own.
  await confirm.click();
  await (await heldAt(held, 1)).pass();
  await expectCodeScreen(page);
  await expectNotWorking(server, call.code);
  await expectWorking(server, await readCode(page), entry);
  expect(countCalls(recorder)).toBe(2);
});

test("show code: a code or a lost answer that comes after leaving is told on the settings of its own player, on no others, until the next try", async ({
  page,
  server,
  recorder,
}) => {
  const entries = await made(server, "id", "en");
  const [first] = entries as [Entry, Entry];
  await openWithList(page, listOf(entries));
  const held = await holdAnswers(page);
  let count = 0;
  let before = first.profile.code;
  for (const notice of ["notShown", "lost", "notShown"] as const) {
    await openWarning(page, 0);
    await control(page, "confirm").click();
    const call = await heldAt(held, count);
    count += 1;
    // The answer comes while the other player is open, on the same screen.
    await control(page, "back").click();
    await expectNotice(page, undefined);
    await control(page, "home").click();
    await openWarning(page, 1, "en");
    await expect(waiting(page, "en")).toHaveCount(0);
    const ended =
      notice === "lost"
        ? page.waitForEvent("requestfailed", (one) => one.url().endsWith(newCode))
        : page.waitForEvent("requestfinished", (one) => one.url().endsWith(newCode));
    await (notice === "lost" ? call.lose() : call.pass());
    await ended;
    await expectWarning(page, "en");
    await expect(message(page)).toBeEmpty();
    await control(page, "back", "en").click();
    await expectNotice(page, undefined, "en");
    expect(await placesWith(page, call.code)).toEqual([]);
    await control(page, "home", "en").click();

    // On its own settings, in both languages, also after the way to the map and back.
    await openSettings(page, 0);
    await expectNotice(page, notice);
    await switchTo(page, "en").click();
    await expectNotice(page, notice, "en");
    await switchTo(page, "id").click();
    await control(page, "back").click();
    await control(page, "settings").click();
    await expectNotice(page, notice);
    expect(await placesWith(page, call.code)).toEqual([]);
    // What it says about the old code is true.
    await expectNotWorking(server, before);
    // The warning alone does not end it, and the next try does.
    await control(page, "showCode").click();
    await control(page, "back").click();
    await expectNotice(page, notice);
    await control(page, "showCode").click();
    expect(countCalls(recorder)).toBe(count);
    await control(page, "confirm").click();
    await (await heldAt(held, count)).pass();
    count += 1;
    await expectCodeScreen(page);
    before = await readCode(page);
    await control(page, "back").click();
    await expectNotice(page, undefined);
    await control(page, "home").click();
  }
  expect(countCalls(recorder)).toBe(count);
  // A new load knows nothing of a notice.
  await openWarning(page, 0);
  await control(page, "confirm").click();
  const call = await heldAt(held, count);
  await control(page, "back").click();
  await call.lose();
  await expectNotice(page, "lost");
  await page.reload();
  await openSettings(page, 0);
  await expectNotice(page, undefined);
});

test("show code: for a player that the server no longer knows it leads to the start screen with a marked card and removes nothing", async ({
  page,
  server,
  recorder,
}) => {
  const entries = await made(server, "id", "id");
  const [gone] = entries as [Entry, Entry];
  await openWithList(page, listOf(entries));
  await openWarning(page, 0);
  const list = await storedList(page);
  const { status } = await fetch(`${server.origin}${me}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${gone.profile.id()}` },
  });
  expect(status).toBe(204);
  await control(page, "confirm").click();
  await expect(control(page, "newPlayer")).toBeVisible();
  await expect(cards(page)).toHaveCount(2);
  const marked = new RegExp(`${names.notFound.id}, ${names.removeCard.id}$`);
  await expect(card(page, 0)).toHaveAccessibleName(marked);
  await expect(card(page, 1)).not.toHaveAccessibleName(marked);
  expect((await storedList(page)) === list).toBe(true);
  // The other one gets its code.
  await openWarning(page, 1);
  await control(page, "confirm").click();
  await expectCodeScreen(page);
  await expectWorking(server, await readCode(page), entries[1] as Entry);
  expect(countCalls(recorder)).toBe(2);
  expect(countRows(server)).toEqual({ players: 1, progress: 0 });
});

// What does not fit the window or cannot be tapped, one line for each finding.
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

for (const [size, width, height] of [
  ["tablet upright", 800, 1280],
  ["tablet across", 1280, 800],
  ["laptop", 1366, 768],
] as const) {
  test.describe(() => {
    test.use({ viewport: { width, height } });

    test(`show code: the control that confirms stands apart from 'show code' wherever that is, and the second one of two quick taps sends nothing: ${size}`, async ({
      page,
      server,
      recorder,
    }) => {
      // Each kind of settings first gives its places, plain and with both notices, and then
      // every place is compared with every warning.
      const entries = await made(server, "id", "en");
      await openWithList(page, listOf(entries));
      await page.route(`**${me}`, (route) =>
        route.request().method() === "PATCH" ? route.abort("connectionreset") : route.fallback(),
      );
      const held = await holdAnswers(page);
      const opening: Box[] = [];
      const confirming: Box[] = [];
      let count = 0;
      for (const [at, language] of languages.entries()) {
        for (const pathway of pathways) {
          await openSettings(page, at, language, pathway);
          for (const isPlain of [true, false]) {
            if (!isPlain) {
              await control(page, "showCode", language).click();
              await control(page, "confirm", language).click();
              const call = await heldAt(held, count);
              count += 1;
              await control(page, "back", language).click();
              await call.pass();
              await expectNotice(page, "notShown", language);
              // Away and back again, so that the language is not saved and still this one.
              await switchTo(page, language === "id" ? "en" : "id").click();
              await switchTo(page, language).click();
              await expect(control(page, "tryAgain", language)).toBeVisible();
            }
            const box = await boxOf(control(page, "showCode", language));
            opening.push(box);
            await page.mouse.dblclick(...middleOf(box));
            await expectWarning(page, language, pathway);
            // Whatever the two taps have begun is there by now.
            await expect(control(page, "confirm", language)).toHaveAttribute(
              "aria-disabled",
              "false",
            );
            expect(countCalls(recorder)).toBe(count);
            confirming.push(await boxOf(control(page, "confirm", language)));
            await control(page, "back", language).click();
          }
          await control(page, "home", language).click();
        }
      }
      expect([opening.length, confirming.length]).toEqual([8, 8]);
      for (const one of opening) {
        for (const other of confirming) {
          expect(isApart(one, other)).toBe(true);
        }
      }
      expect(countCalls(recorder)).toBe(count);
    });

    test(`show code: with replaced answers and a made-up code every state fits the window, the code is the largest thing on its screen, and a notice moves no control: ${size}`, async ({
      page,
      server,
    }) => {
      const entries = await made(server, "id", "en");
      await openWithList(page, listOf(entries));
      let held: Route | undefined;
      await onNewCode(page, (route) => {
        held = route;
        return undefined;
      });
      const answer = async (options: Parameters<Route["fulfill"]>[0]) => {
        await expect.poll(() => held !== undefined).toBe(true);
        await held?.fulfill(options);
        held = undefined;
      };
      // The widest characters.
      const success = { status: 200, json: { recovery_code: "WMQW0M" } };
      const check = async () => {
        await page.waitForFunction(() => [...document.images].every((one) => one.complete));
        expect(await layoutFaults(page)).toEqual([]);
      };
      await page.route(`**${me}`, (route) =>
        route.request().method() === "PATCH" ? route.abort("connectionreset") : route.fallback(),
      );
      const places = async () =>
        Promise.all((await page.getByRole("button").all()).slice(0, 7).map(boxOf));

      for (const [at, language] of languages.entries()) {
        for (const pathway of pathways) {
          await openWarning(page, at, language, pathway);
          await check();
          const confirm = control(page, "confirm", language);
          const stood = await boxOf(confirm);
          await confirm.click();
          await expect(waiting(page, language)).toBeVisible();
          await check();
          await answer({ status: 500, body: "" });
          await expectLost(page, language, pathway);
          await check();
          // The message moves the control nowhere, so nobody hits something else.
          expect(await boxOf(confirm)).toEqual(stood);

          await confirm.click();
          await answer(success);
          await expectCodeScreen(page, language, pathway);
          await check();
          // The second one of two quick taps on the confirming control hits nothing here.
          for (const button of await page.getByRole("button").all()) {
            expect(isApart(stood, await boxOf(button))).toBe(true);
          }
          const drawn = await page.locator("main ol > li").evaluateAll((all) =>
            all.map((one) => {
              const text = document.createRange();
              text.selectNodeContents(one);
              const [inner, outer] = [text.getBoundingClientRect(), one.getBoundingClientRect()];
              const isInside = inner.left >= outer.left && inner.right <= outer.right;
              const style = getComputedStyle(one);
              return {
                isInside,
                isPlain: one.childElementCount === 0 && one.attributes.length === 1,
                cannotBeMarked: style.userSelect === "none",
                letters: Number.parseFloat(style.fontSize),
              };
            }),
          );
          expect(drawn).toHaveLength(6);
          for (const { letters, ...rest } of drawn) {
            expect(rest).toEqual({ isInside: true, isPlain: true, cannotBeMarked: true });
            // Four times the usual text of the app.
            expect(letters).toBeGreaterThanOrEqual(80);
          }

          // Both notices, one after the other, while the settings are shown.
          await control(page, "back", language).click();
          await control(page, "showCode", language).click();
          await confirm.click();
          await expect.poll(() => held !== undefined).toBe(true);
          await control(page, "back", language).click();
          await expectNotice(page, undefined, language);
          await check();
          const before = await places();
          await answer(at === 0 ? success : { status: 500, body: "" });
          const notice = at === 0 ? "notShown" : "lost";
          await expectNotice(page, notice, language);
          expect(await places()).toEqual(before);
          await check();
          // No control of its own.
          await expect(page.getByRole("button")).toHaveCount(7);
          await switchTo(page, language === "id" ? "en" : "id").click();
          await switchTo(page, language).click();
          await expect(control(page, "tryAgain", language)).toBeVisible();
          await expectNotice(page, notice, language);
          expect(await places()).toEqual(before);
          await expect(page.getByRole("button")).toHaveCount(8);
          await check();
          const said = page.getByRole("status").filter({ hasText: texts[notice][language] });
          const box = await boxOf(said.locator("span").first());
          for (const button of await page.getByRole("button").all()) {
            expect(isApart(box, await boxOf(button))).toBe(true);
          }
          await control(page, "home", language).click();
        }
      }
    });
  });
}
