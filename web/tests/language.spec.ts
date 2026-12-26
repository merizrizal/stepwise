// The settings of a player on the build in Chrome, with a real Stepwise server: the four
// actions, and the language that is saved with the player.
//
// What is saved is always asked from the server by the test itself. Where an answer is not
// the server's own, the name of the test says "replaced"; a delayed one is its own.
//
// The IDs here are real ones of temporary databases. No test gives one, or a stored text,
// to expect(), which would print it.

import type { Locator, Page, Route } from "@playwright/test";
import { type Language, languages, type Pathway, pathways } from "../src/keys.ts";
import { avatarName, nicknameWord } from "../src/text.ts";
import { type PictureName, translations } from "../src/translations.ts";
import {
  listOf,
  type MadeProfile,
  makeProfiles,
  openWithList,
  storedList,
} from "./support/profiles.ts";
import { countRows } from "./support/rows.ts";
import { expect, type StepwiseServer, test } from "./support/server.ts";
import { type Recorder, withoutOrigin } from "./support/test.ts";

const me = "/api/v1/players/me";
const { pictures: names, pathways: words, languages: ownNames, settings: texts } = translations;
const ages = { explorer: "6–9", builder: "9–12" } as const;
const actions = ["showCode", "enterCode", "deletePlayer"] as const;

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

type Entry = { readonly profile: MadeProfile };

async function made(server: StepwiseServer, ...wanted: Language[]): Promise<Entry[]> {
  return (await makeProfiles(server, ...wanted)).map((profile) => ({ profile }));
}

const onlyOne = async (server: StepwiseServer, language: Language) =>
  (await made(server, language))[0] as Entry;

const bearer = ({ profile }: Entry) => ({ Authorization: `Bearer ${profile.id()}` });

// The language that the server has for a player now.
async function savedLanguage({ origin }: StepwiseServer, entry: Entry): Promise<unknown> {
  const response = await fetch(`${origin}${me}`, { headers: bearer(entry) });
  if (response.status !== 200) {
    throw new Error(`Not read: ${response.status}`);
  }
  return ((await response.json()) as { language: unknown }).language;
}

const inLanguage = (language: Language) => JSON.stringify({ language });
// The languages of all saves in the order of sending. Another body is not shown, because
// nobody knows what it holds.
const saves = (recorder: Recorder) =>
  recorder
    .sent("PATCH", me)
    .map((body) => languages.find((one) => inLanguage(one) === body) ?? "another body");
const countChanging = ({ requests }: Recorder) =>
  requests.filter(({ method }) => method !== "GET").length;

// Only yes or no, because the text holds the IDs.
const isStored = async (page: Page, list: string) => (await storedList(page)) === list;
const deviceLanguage = (page: Page) =>
  page.evaluate(() => window.localStorage.getItem("stepwise.language"));

// From the start screen to the settings.
async function openSettings(
  page: Page,
  at: number,
  language: Language,
  pathway: Pathway = "explorer",
): Promise<void> {
  await card(page, at).click();
  await choice(page, pathway, language).click();
  await control(page, "settings", language).click();
  await expect(control(page, "showCode", language)).toBeVisible();
}

// The settings are shown in this language everywhere, and say or do not say that it is not
// saved. Nothing else is there to tap.
async function expectSettings(
  page: Page,
  language: Language,
  { isNotSaved = false } = {},
): Promise<void> {
  await expect(page.locator("html")).toHaveAttribute("lang", language);
  for (const one of languages) {
    await expect(switchTo(page, one)).toHaveAttribute("aria-pressed", String(one === language));
    // Never at rest, whatever is being saved (WR-C6).
    await expect(switchTo(page, one)).toHaveAttribute("aria-disabled", "false");
  }
  for (const name of ["back", "home", ...actions] as const) {
    await expect(control(page, name, language)).toBeVisible();
  }
  const text = page.getByRole("status").getByText(texts.languageNotSaved[language], {
    exact: true,
  });
  await expect(text).toHaveCount(isNotSaved ? 1 : 0);
  await expect(control(page, "tryAgain", language)).toHaveCount(isNotSaved ? 1 : 0);
  await expect(page.getByRole("button")).toHaveCount(isNotSaved ? 8 : 7);
  if (isNotSaved) {
    await expect(text).toBeVisible();
    const drawn = text.locator("xpath=..").locator("img");
    await expect(drawn).toHaveCount(2);
    await expect(drawn.nth(0)).toHaveAttribute("src", /\/languages-/);
    await expect(drawn.nth(1)).toHaveAttribute("src", /\/not-saved-/);
  }
}

// The player is there with its signs, in the frame.
async function expectPlayer(page: Page, { profile }: Entry, language: Language): Promise<void> {
  const { nickname, avatar } = profile;
  await expect(page.getByText(nicknameWord(nickname, language), { exact: true })).toBeVisible();
  await expect(
    page.getByRole("img", { name: avatarName(avatar, language), exact: true }),
  ).toBeVisible();
}

type SaveHandler = (route: Route) => Promise<void> | undefined;

// Decides what becomes of each save. The readings go on to the server.
const onSave = (page: Page, handler: SaveHandler) =>
  page.route(`**${me}`, (route) =>
    route.request().method() === "PATCH" ? handler(route) : route.fallback(),
  );

// Holds every save back before it reaches the server. The test lets each one go on or end
// without an answer, by its place in the order of sending.
async function holdSaves(page: Page): Promise<Route[]> {
  const held: Route[] = [];
  await onSave(page, (route) => {
    held.push(route);
    return undefined;
  });
  return held;
}

// Taps in one moment, before the screen can be drawn again.
const tapAll = (page: Page, chosen: readonly Language[]) =>
  page.evaluate(
    (wanted) => {
      for (const name of wanted) {
        document.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`)?.click();
      }
    },
    chosen.map((language) => ownNames[language].id),
  );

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

for (const way of ["mouse", "touch", "keyboard"] as const) {
  test.describe(() => {
    test.use({ hasTouch: way === "touch" });

    test(`language: the settings have the four actions, as pictures for Explorer and with words for Builder, and three of them open a screen that sends nothing and leads back: by ${way}`, async ({
      page,
      server,
      recorder,
    }) => {
      const entry = await onlyOne(server, "id");
      await openWithList(page, listOf([entry]));
      const tap = (target: Locator) =>
        way === "mouse" ? target.click() : way === "touch" ? target.tap() : target.press("Enter");
      for (const pathway of pathways) {
        await openSettings(page, 0, "id", pathway);
        await expectSettings(page, "id");
        await expectPlayer(page, entry, "id");
        const files = { showCode: "show-code", enterCode: "enter-code", deletePlayer: "delete" };
        for (const name of actions) {
          const action = control(page, name);
          await expect(action).toHaveText(pathway === "builder" ? names[name].id : "");
          await expect(action.locator("img")).toHaveCount(1);
          await expect(action.locator("img")).toHaveAttribute(
            "src",
            new RegExp(`/${files[name]}-`),
          );
          await tap(action);
          // The settings are gone, and the player is still the same.
          await expect(page.getByRole("main")).toBeFocused();
          await expect(switchTo(page, "en")).toHaveCount(0);
          await expectPlayer(page, entry, "id");
          await tap(control(page, "back"));
          await expectSettings(page, "id");
        }
        // Back to the map of the same pathway, and from there to the choice.
        await tap(control(page, "back"));
        await expect(control(page, "settings")).toBeVisible();
        await expect(page.locator("ol").getByRole("button")).toHaveCount(1);
        await tap(control(page, "back"));
        await expect(choice(page, pathway)).toHaveAttribute("aria-pressed", "true");
        await tap(control(page, "back"));
        await expect(cards(page)).toHaveCount(1);
      }
      expect(countChanging(recorder)).toBe(0);
      expect(countRows(server)).toEqual({ players: 1, progress: 0 });
      expect(recorder.consoleLines).toHaveLength(0);
    });
  });
}

test("language: a switch in the settings changes the text at once, sends one save, and the server, the next opening and the next start have it", async ({
  page,
  server,
  recorder,
}) => {
  const entry = await onlyOne(server, "id");
  await openWithList(page, listOf([entry]));
  const sent: Language[] = [];
  let shown: Language = "id";
  for (const language of ["en", "id", "en"] as const) {
    await openSettings(page, 0, shown);
    const saved = page.waitForResponse((one) => one.request().method() === "PATCH");
    await switchTo(page, language).click();
    await expectSettings(page, language);
    sent.push(language);
    await (await saved).finished();
    await expect(waiting(page, language)).toHaveCount(0);
    expect(saves(recorder)).toEqual(sent);
    expect(await savedLanguage(server, entry)).toBe(language);
    expect(await deviceLanguage(page)).toBe(language);
    // It is chosen already.
    await switchTo(page, language).click();
    await expectSettings(page, language);
    await control(page, "home", language).click();
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("lang", language);
    await expect(control(page, "newPlayer", language)).toBeVisible();
    shown = language;
  }
  await card(page, 0).click();
  await expect(choice(page, "explorer", "en")).toBeVisible();
  expect(saves(recorder)).toEqual(sent);
  expect(countChanging(recorder)).toBe(sent.length);
  expect(countRows(server)).toEqual({ players: 1, progress: 0 });
  expect(recorder.consoleLines).toHaveLength(0);
});

test("language: quick switches while the first save is delayed stay possible, and only the last one is sent, after the first has ended", async ({
  page,
  server,
  recorder,
}) => {
  const entry = await onlyOne(server, "id");
  await openWithList(page, listOf([entry]));
  await openSettings(page, 0, "id");
  const held = await holdSaves(page);
  const sent: Language[] = [];
  let count = 0;
  // Each begins with the language that the one before has left.
  for (const [how, chosen] of [
    ["one by one", ["en", "id"]],
    ["in one moment", ["en", "id"]],
    ["one by one", ["en", "id", "en"]],
    ["in one moment", ["id", "en", "id"]],
    ["in one moment", ["en", "id", "en", "id", "en"]],
  ] as const) {
    const [first] = chosen;
    const last = chosen.at(-1) as Language;
    if (how === "in one moment") {
      await tapAll(page, chosen);
    } else {
      for (const language of chosen) {
        await switchTo(page, language).click();
        await expectSettings(page, language);
        await expect(waiting(page, language)).toBeVisible();
      }
    }
    await expectSettings(page, last);
    await expect.poll(() => held.length).toBe(count + 1);
    sent.push(first);
    expect(saves(recorder)).toEqual(sent);
    await held[count]?.continue();
    await expect.poll(() => held.length).toBe(count + 2);
    sent.push(last);
    expect(saves(recorder)).toEqual(sent);
    // The first one has arrived, and the last one has not.
    expect(await savedLanguage(server, entry)).toBe(first);
    await expectSettings(page, last);
    await expect(waiting(page, last)).toBeVisible();
    await held[count + 1]?.continue();
    await expect(waiting(page, last)).toHaveCount(0);
    count += 2;
    await expectSettings(page, last);
    expect(await savedLanguage(server, entry)).toBe(last);
    expect(await deviceLanguage(page)).toBe(last);
    expect(saves(recorder)).toEqual(sent);
  }
});

test("language: a second switch while the first save fails is sent after it, and only its own end decides whether the settings say that it is not saved", async ({
  page,
  server,
  recorder,
}) => {
  const entry = await onlyOne(server, "id");
  await openWithList(page, listOf([entry]));
  await openSettings(page, 0, "id");
  const held = await holdSaves(page);
  // The last one works.
  await switchTo(page, "en").click();
  await switchTo(page, "id").click();
  await expect.poll(() => held.length).toBe(1);
  expect(saves(recorder)).toEqual(["en"]);
  await held[0]?.abort("connectionreset");
  await expect.poll(() => held.length).toBe(2);
  expect(saves(recorder)).toEqual(["en", "id"]);
  await expectSettings(page, "id");
  await expect(waiting(page)).toBeVisible();
  await held[1]?.continue();
  await expect(waiting(page)).toHaveCount(0);
  await expectSettings(page, "id");
  expect(await savedLanguage(server, entry)).toBe("id");

  // It fails as well.
  await tapAll(page, ["en", "id", "en"]);
  await expect.poll(() => held.length).toBe(3);
  await held[2]?.abort("connectionreset");
  await expect.poll(() => held.length).toBe(4);
  await expectSettings(page, "en");
  await held[3]?.abort("connectionreset");
  await expectSettings(page, "en", { isNotSaved: true });
  expect(await savedLanguage(server, entry)).toBe("id");
  // Another choice is another try, and the notice goes with it.
  await switchTo(page, "id").click();
  await expect.poll(() => held.length).toBe(5);
  await expectSettings(page, "id");
  await held[4]?.continue();
  await expect(waiting(page)).toHaveCount(0);
  await expectSettings(page, "id");
  expect(saves(recorder)).toEqual(["en", "id", "en", "en", "id"]);
  expect(await savedLanguage(server, entry)).toBe("id");
});

test("language: after replaced answers that are no success and without an answer the new language stays, the settings say that it is not saved, nothing is repeated, and the next try of the child saves it", async ({
  page,
  server,
  recorder,
}) => {
  await page.clock.install();
  const entry = await onlyOne(server, "id");
  await openWithList(page, listOf([entry]));
  await openSettings(page, 0, "id");
  const html = "<!doctype html><title>Login</title><p>502 Bad Gateway</p>";
  const code = (one: string) => ({ json: { error: { code: one } } });
  const faults: Record<string, SaveHandler> = {
    "no network": (route) => route.abort("internetdisconnected"),
    "a 500 of the server": (route) => route.fulfill({ status: 500, ...code("internal_error") }),
    "a page with a 200": (route) =>
      route.fulfill({ status: 200, contentType: "text/html", body: html }),
    "a refusal": (route) => route.fulfill({ status: 400, ...code("invalid_language") }),
    "no answer": () => undefined,
  };
  let fault: SaveHandler | undefined;
  await onSave(page, (route) => (fault ? fault(route) : route.continue()));
  const sent: Language[] = [];
  const expectFault = async (name: string, language: Language) => {
    sent.push(language);
    if (name === "no answer") {
      await expect.poll(() => saves(recorder).length).toBe(sent.length);
      await expect(waiting(page, language)).toBeVisible();
      await expectSettings(page, language);
      await page.clock.fastForward(26_000);
    }
    await expectSettings(page, language, { isNotSaved: true });
    await expect(waiting(page, language)).toHaveCount(0);
    expect(saves(recorder), name).toEqual(sent);
  };
  let before: Language = "id";
  for (const [name, one] of Object.entries(faults)) {
    const language: Language = before === "id" ? "en" : "id";
    fault = one;
    await switchTo(page, language).click();
    await expectFault(name, language);
    expect(await savedLanguage(server, entry), name).toBe(before);
    // The player is not lost, and the device begins with the new language.
    await expectPlayer(page, entry, language);
    expect(await deviceLanguage(page)).toBe(language);
    // Waiting, and a return as from the page cache of the browser, send nothing.
    await page.clock.fastForward("30:00");
    await page.evaluate(() => {
      window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
      window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
    });
    await expectSettings(page, language, { isNotSaved: true });
    // On the way to the map and back the notice is still there.
    await control(page, "back", language).click();
    await control(page, "settings", language).click();
    await expectSettings(page, language, { isNotSaved: true });
    // Neither does a tap on the language that is shown already.
    await switchTo(page, language).click();
    await expectSettings(page, language, { isNotSaved: true });
    expect(saves(recorder), name).toEqual(sent);
    // Another try that does not work either.
    await control(page, "tryAgain", language).click();
    await expectFault(name, language);
    fault = undefined;
    await control(page, "tryAgain", language).click();
    sent.push(language);
    await expectSettings(page, language);
    await expect(waiting(page, language)).toHaveCount(0);
    expect(saves(recorder), name).toEqual(sent);
    expect(await savedLanguage(server, entry), name).toBe(language);
    before = language;
  }
  expect(withoutOrigin(page, await page.content())).not.toContain("502");
  expect(countRows(server)).toEqual({ players: 1, progress: 0 });
});

test("language: a switch without a connection shows the new language and says that it is not saved, and another try with a connection saves it", async ({
  page,
  context,
  server,
  recorder,
}) => {
  const entry = await onlyOne(server, "id");
  await openWithList(page, listOf([entry]));
  await openSettings(page, 0, "id", "builder");
  await context.setOffline(true);
  await switchTo(page, "en").click();
  await expectSettings(page, "en", { isNotSaved: true });
  await expect(control(page, "tryAgain", "en")).toHaveText(names.tryAgain.en);
  expect(saves(recorder)).toEqual(["en"]);
  expect(await savedLanguage(server, entry)).toBe("id");
  await context.setOffline(false);
  // The connection alone sends nothing.
  await expectSettings(page, "en", { isNotSaved: true });
  expect(saves(recorder)).toEqual(["en"]);
  await control(page, "tryAgain", "en").click();
  await expectSettings(page, "en");
  await expect(waiting(page, "en")).toHaveCount(0);
  expect(saves(recorder)).toEqual(["en", "en"]);
  expect(await savedLanguage(server, entry)).toBe("en");
});

test("language: a player that is opened again after a failed save has the language of the server, and the notice is gone", async ({
  page,
  server,
  recorder,
}) => {
  const entry = await onlyOne(server, "id");
  await openWithList(page, listOf([entry]));
  let isTaken = false;
  // Once the server never gets it, and once it has it and only the answer is lost.
  await onSave(page, async (route) => {
    if (isTaken) {
      await route.fetch();
    }
    await route.abort("connectionreset");
  });
  for (const now of ["id", "en"] as const) {
    isTaken = now === "en";
    await openSettings(page, 0, "id");
    await switchTo(page, "en").click();
    await expectSettings(page, "en", { isNotSaved: true });
    expect(await savedLanguage(server, entry)).toBe(now);
    await control(page, "home", "en").click();
    // The start screen goes on in the language that the child has chosen.
    await expect(control(page, "newPlayer", "en")).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await openSettings(page, 0, now);
    await expectSettings(page, now);
    expect(await deviceLanguage(page)).toBe(now);
    await control(page, "home", now).click();
  }
  expect(saves(recorder)).toEqual(["en", "en"]);
});

test("language: the notice stands on the settings of its own player only, and the language of another one stays as it is", async ({
  page,
  server,
  recorder,
}) => {
  const entries = await made(server, "id", "id");
  const [first, second] = entries as [Entry, Entry];
  await openWithList(page, listOf(entries));
  const held = await holdSaves(page);
  await openSettings(page, 0, "id");
  await switchTo(page, "en").click();
  await expect.poll(() => held.length).toBe(1);
  // The first save fails only once the other player is open.
  await control(page, "home", "en").click();
  await openSettings(page, 1, "id");
  await expectSettings(page, "id");
  await expect(waiting(page)).toHaveCount(0);
  const failed = page.waitForEvent("requestfailed", (one) => one.method() === "PATCH");
  await held[0]?.abort("connectionreset");
  await failed;
  await expectSettings(page, "id");
  await expectPlayer(page, second, "id");
  expect(saves(recorder)).toEqual(["en"]);
  // A save of this one is its own.
  await switchTo(page, "en").click();
  await expect.poll(() => held.length).toBe(2);
  await held[1]?.continue();
  await expect(waiting(page, "en")).toHaveCount(0);
  await expectSettings(page, "en");
  expect(await savedLanguage(server, first)).toBe("id");
  expect(await savedLanguage(server, second)).toBe("en");
});

test("language: from the settings one tap leads to the start screen, where another player opens in its own language, also while a choice is still being saved", async ({
  page,
  server,
  recorder,
}) => {
  const entries = await made(server, "id", "en");
  const [first, second] = entries as [Entry, Entry];
  await openWithList(page, listOf(entries));
  for (const [at, language] of [
    [0, "id"],
    [1, "en"],
    [0, "id"],
  ] as const) {
    await openSettings(page, at, language);
    await expectSettings(page, language);
    await expectPlayer(page, entries[at] as Entry, language);
    await control(page, "home", language).click();
    await expect(cards(page)).toHaveCount(2);
  }
  expect(countChanging(recorder)).toBe(0);

  // Two choices of the second player, of which the last one still waits when it is left.
  const held = await holdSaves(page);
  await openSettings(page, 1, "en");
  await switchTo(page, "id").click();
  await switchTo(page, "en").click();
  await switchTo(page, "id").click();
  await expect.poll(() => held.length).toBe(1);
  await control(page, "home", "id").click();
  await openSettings(page, 0, "id");
  await expect(waiting(page)).toHaveCount(0);
  await switchTo(page, "en").click();
  await expect.poll(() => held.length).toBe(2);
  await held[1]?.continue();
  await expect(waiting(page, "en")).toHaveCount(0);
  // The late answer and the save after it move nobody and change no language here.
  await held[0]?.continue();
  await expect.poll(() => held.length).toBe(3);
  await held[2]?.continue();
  await expect.poll(() => savedLanguage(server, second)).toBe("id");
  await expectSettings(page, "en");
  await expectPlayer(page, first, "en");
  expect(await deviceLanguage(page)).toBe("en");
  expect(await savedLanguage(server, first)).toBe("en");
  expect(saves(recorder)).toEqual(["id", "en", "id"]);
});

test("language: a switch for a player that the server no longer knows leads to the start screen with a marked card, sends no kept choice and removes nothing", async ({
  page,
  server,
  recorder,
}) => {
  const entries = await made(server, "id", "id");
  const [gone] = entries as [Entry, Entry];
  await openWithList(page, listOf(entries));
  await openSettings(page, 0, "id");
  const held = await holdSaves(page);
  const list = (await storedList(page)) ?? "";
  const { status } = await fetch(`${server.origin}${me}`, {
    method: "DELETE",
    headers: bearer(gone),
  });
  expect(status).toBe(204);
  await tapAll(page, ["en", "id", "en"]);
  await expect.poll(() => held.length).toBe(1);
  await held[0]?.continue();
  await expect(control(page, "newPlayer", "en")).toBeVisible();
  await expect(cards(page)).toHaveCount(2);
  const marked = new RegExp(`${names.notFound.en}, ${names.removeCard.en}$`);
  await expect(card(page, 0)).toHaveAccessibleName(marked);
  await expect(card(page, 1)).not.toHaveAccessibleName(marked);
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  expect(await isStored(page, list)).toBe(true);
  // The other one plays on, in its own language.
  await card(page, 1).click();
  await expect(choice(page, "explorer")).toBeVisible();
  expect(saves(recorder)).toEqual(["en"]);
  expect(await isStored(page, list)).toBe(true);
  expect(countRows(server)).toEqual({ players: 1, progress: 0 });
});

test("language: another try by the keyboard keeps the focus at the notice, from where the next step leads to the next try", async ({
  page,
  server,
}) => {
  const entry = await onlyOne(server, "id");
  await openWithList(page, listOf([entry]));
  await openSettings(page, 0, "id");
  const held = await holdSaves(page);
  await switchTo(page, "en").press("Enter");
  await expect.poll(() => held.length).toBe(1);
  await held[0]?.abort("connectionreset");
  await expectSettings(page, "en", { isNotSaved: true });
  const again = control(page, "tryAgain", "en");
  await page.keyboard.press("Tab");
  await expect(again).toBeFocused();
  await page.keyboard.press("Enter");
  await expect.poll(() => held.length).toBe(2);
  await expectSettings(page, "en");
  // The place of the notice has it, and it is seen there.
  const focused = page.locator(":focus");
  await expect(focused).toHaveCount(1);
  expect(
    await focused.evaluate((element) => {
      const { outlineStyle, outlineWidth } = getComputedStyle(element);
      const isPlace = element.matches("main *") && element.querySelector("output") !== null;
      return isPlace && outlineStyle !== "none" && Number.parseFloat(outlineWidth) >= 3;
    }),
  ).toBe(true);
  await held[1]?.abort("connectionreset");
  await expectSettings(page, "en", { isNotSaved: true });
  await page.keyboard.press("Tab");
  await expect(again).toBeFocused();
});

for (const [size, width, height] of [
  ["tablet upright", 800, 1280],
  ["tablet across", 1280, 800],
  ["laptop", 1366, 768],
] as const) {
  test.describe(() => {
    test.use({ viewport: { width, height } });

    test(`language: the settings fit the window as they open, while saving and when it is not saved, for both pathways, with 'show code' as the largest action, and the notice moves nothing: ${size}`, async ({
      page,
      server,
    }) => {
      const entry = await onlyOne(server, "id");
      await openWithList(page, listOf([entry]));
      const held = await holdSaves(page);
      let count = 0;
      const check = async (language: Language) => {
        await page.waitForFunction(() => [...document.images].every((one) => one.complete));
        const ownWords = languages.map((one) => ownNames[one].id);
        for (const button of await page.getByRole("button").all()) {
          const box = await boxOf(button);
          expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(48);
          await expect(button).toBeInViewport({ ratio: 1 });
          const name = (await button.getAttribute("aria-label")) ?? "";
          expect(name).not.toBe("");
          // A language is marked by its own name, everything else by a picture.
          await expect(button.locator("img")).toHaveCount(ownWords.includes(name) ? 0 : 1);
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
        const group = page.getByRole("group", { name: names.languages[language], exact: true });
        await expect(group.locator("img[src*='/languages-']")).toBeVisible();
        // The one that saves a player, and no other, is the largest: as a whole and as a picture.
        const all = await Promise.all(
          (await page.getByRole("button").all()).map(async (one) => {
            const { width: wide, height: high } = await boxOf(one);
            const drawn = await one.locator("img").all();
            const picture = drawn[0] === undefined ? 0 : (await boxOf(drawn[0])).width;
            return { name: await one.getAttribute("aria-label"), area: wide * high, picture };
          }),
        );
        for (const by of ["area", "picture"] as const) {
          const [largest, next] = [...all].sort((one, other) => other[by] - one[by]);
          expect(largest?.name).toBe(names.showCode[language]);
          expect(largest?.[by]).toBeGreaterThan(1.3 * (next?.[by] ?? 0));
        }
        expect(
          await page.evaluate(() => {
            const { scrollWidth, clientWidth, scrollHeight, clientHeight } =
              document.documentElement;
            return [scrollWidth - clientWidth, scrollHeight - clientHeight];
          }),
        ).toEqual([0, 0]);
        expect((await page.content()).includes(entry.profile.id())).toBe(false);
      };
      // The controls that are always there, by their places.
      const places = async () =>
        Promise.all((await page.getByRole("button").all()).slice(0, 7).map(boxOf));

      for (const pathway of pathways) {
        await openSettings(page, 0, "id", pathway);
        await expectSettings(page, "id");
        await check("id");
        for (const language of ["en", "id"] as const) {
          const switches = () => Promise.all(languages.map((one) => boxOf(switchTo(page, one))));
          const stood = await switches();
          await switchTo(page, language).click();
          count += 1;
          await expect(waiting(page, language)).toBeVisible();
          await expectSettings(page, language);
          // The other words move neither of the two, so a quick second tap hits the same one.
          expect(await switches()).toEqual(stood);
          await check(language);
          const before = await places();
          await expect.poll(() => held.length).toBe(count);
          await held[count - 1]?.abort("connectionreset");
          await expectSettings(page, language, { isNotSaved: true });
          expect(await places()).toEqual(before);
          await check(language);
          // The notice covers no control.
          const notice = await boxOf(
            page.getByRole("status").filter({ hasText: texts.languageNotSaved[language] }),
          );
          expect((await places()).every((place) => isApart(notice, place))).toBe(true);
        }
        await control(page, "home").click();
      }
    });

    test(`language: the second one of two quick taps on the way to the settings hits nothing there: ${size}`, async ({
      page,
      server,
      recorder,
    }) => {
      const entry = await onlyOne(server, "id");
      await openWithList(page, listOf([entry]));
      await onSave(page, (route) => route.abort("connectionreset"));
      for (const pathway of pathways) {
        await card(page, 0).click();
        await choice(page, pathway).click();
        // Plain, and with the notice and its other try.
        for (const isNotSaved of [false, true]) {
          const language = isNotSaved ? "en" : "id";
          const way = control(page, "settings", language);
          await expect(page.locator("ol").getByRole("button")).toHaveCount(1);
          const tapped = await boxOf(way);
          await page.mouse.dblclick(tapped.x + tapped.width / 2, tapped.y + tapped.height / 2);
          await expectSettings(page, language, { isNotSaved });
          for (const button of await page.getByRole("button").all()) {
            expect(isApart(tapped, await boxOf(button))).toBe(true);
          }
          if (!isNotSaved) {
            await switchTo(page, "en").click();
            await expectSettings(page, "en", { isNotSaved: true });
            await control(page, "back", "en").click();
          }
        }
        await control(page, "home", "en").click();
      }
      expect(saves(recorder)).toEqual(["en", "en"]);
    });
  });
}
