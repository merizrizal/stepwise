// The start screen of the build in Chrome, with a real Stepwise server: the first visit,
// a creation with all its ends, and the language switch.
//
// The IDs and codes here are real ones of temporary databases. No test gives one to
// expect(), which would print it. Where an answer is not the server's own, the name of
// the test says "replaced".

import type { Page, Response, Route } from "@playwright/test";
import { type Language, languages } from "../src/keys.ts";
import { nicknameWord } from "../src/text.ts";
import { type PictureName, type Text, translations } from "../src/translations.ts";
import { holdAnswers } from "./support/held.ts";
import { listOf, makeProfiles, openWithList, storedList } from "./support/profiles.ts";
import { countRows } from "./support/rows.ts";
import { expect, test } from "./support/server.ts";
import { type Recorder, withoutOrigin } from "./support/test.ts";

const players = "/api/v1/players";
const me = `${players}/me`;
const inLanguage = (language: Language) => JSON.stringify({ language });

const control = (page: Page, name: PictureName, language: Language = "id") =>
  page.getByRole("button", { name: translations.pictures[name][language], exact: true });
const choice = (page: Page, language: Language) =>
  page.getByRole("button", { name: translations.languages[language].id, exact: true });
const message = (page: Page) => page.getByRole("status").nth(1);
// The bodies of all creations that were sent. Another body than these two is not shown,
// because nobody knows what it holds.
const creations = (recorder: Recorder) =>
  recorder
    .sent("POST", players)
    .map((body) => (languages.map(inLanguage).includes(body) ? body : "another body"));
// Only how many, because an address or a console line could hold what must not be there.
const countCalls = ({ requests }: Recorder, isChanging = false) =>
  requests.filter(({ url, method }) => url.includes("/api/") && !(isChanging && method === "GET"))
    .length;
const countLines = ({ consoleLines }: Recorder) => consoleLines.length;

async function expectMessage(page: Page, text: Text, picture: RegExp, language: Language = "id") {
  await expect(message(page)).toHaveText(text[language]);
  await expect(message(page).locator("img")).toHaveAttribute("src", picture);
}

const didNotWork = [translations.errors.general, /general-error/] as const;
const tryLater = [translations.errors.rateLimited, /later/] as const;

// The pathway choice, by the signs of its profile and its way back.
async function expectOpened(page: Page, nickname: string, language: Language): Promise<void> {
  await expect(page.getByText(nicknameWord(nickname, language), { exact: true })).toBeVisible();
  await expect(control(page, "back", language)).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", language);
}

// Every creation holds this lock from the tap to the store. So whatever has begun by now,
// for whatever reason, has ended or is seen as a request afterwards.
async function waitForCreations(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await navigator.locks.request("stepwise.profiles.add", () => {});
  });
}

const storedKeys = (page: Page) => page.evaluate(() => Object.keys(window.localStorage).sort());

// Whether a text stands in anything that the page has stored or shows. Only yes or no.
const isInStorage = (page: Page, text: string) =>
  page.evaluate(async (wanted) => {
    const all = JSON.stringify([
      Object.entries(window.localStorage),
      Object.entries(window.sessionStorage),
      document.cookie,
      window.history.state,
      await window.indexedDB.databases(),
      await window.caches.keys(),
    ]);
    return all.toLowerCase().includes(wanted.toLowerCase());
  }, text);
const isInPage = async (page: Page, text: string) =>
  withoutOrigin(
    page,
    [await page.content(), await page.title(), page.url(), await page.innerText("body")].join("\n"),
  )
    .toLowerCase()
    .includes(text.toLowerCase());

const creationAnswer = (page: Page) =>
  page.waitForResponse(
    (one) => one.request().method() === "POST" && new URL(one.url()).pathname === players,
  );

async function dataOf(answer: Response) {
  expect(answer.status()).toBe(201);
  // The error of a body that is no JSON would show the beginning of it.
  const body = await answer.json().catch(() => undefined);
  const { player_id: id, recovery_code: code, nickname } = body ?? {};
  if (typeof id !== "string" || typeof code !== "string" || code.length !== 6) {
    throw new Error("The answer has no ID or no code.");
  }
  return { id, code, nickname: String(nickname) };
}

test("start: opening, reloading, coming back and waiting create nothing, ask nothing and store nothing", async ({
  page,
  server,
  recorder,
}) => {
  await page.clock.install();
  await page.goto("/");
  await expect(control(page, "play")).toBeVisible();
  for (const again of [
    () => page.reload(),
    () => page.reload(),
    async () => {
      await control(page, "enterCode").click();
      await control(page, "back").click();
    },
    // As a return from the page cache of the browser, and a look at another tab.
    () =>
      page.evaluate(() => {
        window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
        window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
        document.dispatchEvent(new Event("visibilitychange"));
        window.dispatchEvent(new Event("focus"));
        window.dispatchEvent(new StorageEvent("storage", { key: null }));
      }),
    () => page.clock.fastForward("30:00"),
  ]) {
    await again();
    await expect(control(page, "play")).toBeVisible();
    await waitForCreations(page);
  }
  expect(countCalls(recorder)).toBe(0);
  expect(recorder.requests.filter(({ method }) => method !== "GET")).toEqual([]);
  expect(await storedKeys(page)).toEqual([]);
  expect(countRows(server)).toEqual({ players: 0, progress: 0 });
  expect(countLines(recorder)).toBe(0);
});

test("start: one tap on Play creates one profile, stores it and leads to the pathway choice, and a reload creates no other", async ({
  page,
  server,
  recorder,
}) => {
  await page.goto("/");
  const answer = creationAnswer(page);
  await control(page, "play").click();
  const { id, nickname } = await dataOf(await answer);
  await expectOpened(page, nickname, "id");
  await expect(message(page)).toBeEmpty();
  expect(creations(recorder)).toEqual([inLanguage("id")]);
  expect(countRows(server)).toEqual({ players: 1, progress: 0 });
  expect((await storedList(page)) === listOf([{ profile: { id: () => id } }])).toBe(true);
  expect(await storedKeys(page)).toEqual(["stepwise.language", "stepwise.profiles"]);

  for (const again of [() => control(page, "back").click(), () => page.reload()]) {
    await again();
    // There is a player now, so the control is the one for another.
    await expect(control(page, "newPlayer")).toBeVisible();
    await expect(control(page, "play")).toHaveCount(0);
    await waitForCreations(page);
  }
  expect(creations(recorder)).toHaveLength(1);
  expect(countRows(server).players).toBe(1);
  expect((await storedList(page)) === listOf([{ profile: { id: () => id } }])).toBe(true);
  expect(countLines(recorder)).toBe(0);
});

test("start: many quick taps while the answer is delayed send one request and create one profile", async ({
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
  const play = control(page, "play");
  // Five in one moment, before the screen could be drawn again.
  await play.evaluate((button) => {
    for (const _ of [1, 2, 3, 4, 5]) {
      (button as HTMLButtonElement).click();
    }
  });
  await expect(play).toHaveAttribute("aria-disabled", "true");
  await expect(
    page.getByRole("status").getByRole("img", { name: translations.pictures.waiting.id }),
  ).toBeVisible();
  // Playwright itself would wait until the control is no longer busy.
  for (const _ of [1, 2, 3, 4]) {
    await play.click({ force: true });
  }
  await play.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Space");
  await expect(play).toHaveAttribute("aria-disabled", "true");
  await expect.poll(() => creations(recorder)).toEqual([inLanguage("id")]);

  const answer = creationAnswer(page);
  release();
  await expectOpened(page, (await dataOf(await answer)).nickname, "id");
  await waitForCreations(page);
  expect(creations(recorder)).toHaveLength(1);
  expect(countRows(server).players).toBe(1);
});

test("start: a creation has the language that is shown at the tap", async ({
  page,
  server,
  recorder,
}) => {
  await page.goto("/");
  for (const [at, language] of (["id", "en", "id"] as const).entries()) {
    await choice(page, language).click();
    const answer = creationAnswer(page);
    await control(page, at === 0 ? "play" : "newPlayer", language).click();
    const { nickname } = await dataOf(await answer);
    await expectOpened(page, nickname, language);
    await control(page, "back", language).click();
  }
  expect(creations(recorder)).toEqual(["id", "en", "id"].map((one) => inLanguage(one as Language)));
  expect(countRows(server).players).toBe(3);
});

test("start: a language chosen while the answer of a creation is delayed stays, and is saved once with the new player", async ({
  page,
  server,
  recorder,
}) => {
  const held = await holdAnswers(page, players, "POST");
  await page.goto("/");
  await control(page, "play").click();
  await expect.poll(() => held.count()).toBe(1);
  await choice(page, "en").click();
  await expect(control(page, "play", "en")).toBeVisible();
  expect(countCalls(recorder)).toBe(1);
  // Each language that the page leaves from now on, also when it is there for a moment only.
  await page.evaluate(() => {
    const left: (string | null)[] = [];
    Reflect.set(window, "languagesLeft", left);
    new MutationObserver((records) => {
      left.push(...records.map(({ oldValue }) => oldValue));
    }).observe(document.documentElement, { attributeFilter: ["lang"], attributeOldValue: true });
  });

  await held.release();
  const { player_id: id, nickname } = held.bodies[0] ?? {};
  await expectOpened(page, String(nickname), "en");
  const savedLanguage = async () => {
    const answer = await fetch(`${server.origin}${me}`, {
      headers: { Authorization: `Bearer ${id}` },
    });
    return (await answer.json()).language;
  };
  await expect.poll(savedLanguage).toBe("en");
  await waitForCreations(page);
  await expectOpened(page, String(nickname), "en");
  expect(await page.evaluate(() => window.localStorage.getItem("stepwise.language"))).toBe("en");
  expect(await page.evaluate(() => Reflect.get(window, "languagesLeft"))).toEqual([]);
  expect(creations(recorder)).toEqual([inLanguage("id")]);
  expect(recorder.sent("PATCH", me)).toEqual([inLanguage("en")]);
  expect(countRows(server).players).toBe(1);

  // The next start and the next opening have it as well.
  await page.reload();
  await page.getByRole("listitem").getByRole("button").first().click();
  await expectOpened(page, String(nickname), "en");
  expect(recorder.sent("PATCH", me)).toHaveLength(1);
});

test("start: the recovery code of a creation is stored nowhere and shown nowhere", async ({
  page,
  recorder,
}) => {
  await page.goto("/");
  const answer = creationAnswer(page);
  await control(page, "play").click();
  const { id, code, nickname } = await dataOf(await answer);
  await expectOpened(page, nickname, "id");
  for (const again of [
    async () => {},
    () => control(page, "back").click(),
    () => control(page, "enterCode").click(),
    () => page.reload(),
  ]) {
    await again();
    await expect(page.getByRole("button").first()).toBeVisible();
    expect(await isInStorage(page, code), "the code is stored").toBe(false);
    expect(await isInPage(page, code), "the code is in the page").toBe(false);
    // The same search finds what is there.
    expect(await isInStorage(page, id), "the ID is stored").toBe(true);
    expect(await isInPage(page, id), "the ID is in the page").toBe(false);
  }
  const isCodeIn = (texts: readonly (string | undefined)[]) =>
    texts.some((text) => text?.toLowerCase().includes(code.toLowerCase()));
  expect(isCodeIn(recorder.consoleLines), "the code is in the console").toBe(false);
  expect(isCodeIn(recorder.requests.flatMap(({ url, body }) => [url, body]))).toBe(false);
  // Planted, so that a search that finds nothing at all is seen.
  await page.evaluate((text) => {
    window.sessionStorage.setItem("planted", text);
    document.body.append(text);
  }, code);
  expect(await isInStorage(page, code)).toBe(true);
  expect(await isInPage(page, code)).toBe(true);
});

test("start: after a lost answer nothing is sent until the next tap, which creates the one stored profile", async ({
  page,
  server,
  recorder,
}) => {
  await page.clock.install();
  let isCreated = () => {};
  const created = new Promise<void>((resolve) => {
    isCreated = resolve;
  });
  // The server creates a profile, and its answer never reaches the page.
  await page.route(
    `**${players}`,
    async (route) => {
      await route.fetch();
      isCreated();
    },
    { times: 1 },
  );
  await page.goto("/");
  const play = control(page, "play");
  await play.click();
  await created;
  expect(countRows(server).players).toBe(1);
  await expect(play).toHaveAttribute("aria-disabled", "true");
  await expect(message(page)).toBeEmpty();
  await page.clock.fastForward(26_000);
  await expectMessage(page, ...didNotWork);
  await expect(play).toHaveAttribute("aria-disabled", "false");

  await page.clock.fastForward("10:00");
  await waitForCreations(page);
  expect(creations(recorder)).toEqual([inLanguage("id")]);
  expect((await storedList(page)) === null).toBe(true);
  await expectMessage(page, ...didNotWork);

  const answer = creationAnswer(page);
  await play.click();
  const { id, nickname } = await dataOf(await answer);
  await expectOpened(page, nickname, "id");
  await expect(message(page)).toBeEmpty();
  expect(creations(recorder)).toEqual([inLanguage("id"), inLanguage("id")]);
  expect((await storedList(page)) === listOf([{ profile: { id: () => id } }])).toBe(true);
  // The first one has no owner. That is accepted (WR-S6).
  expect(countRows(server).players).toBe(2);
});

test("start: a replaced answer that is no success says so in both languages, stores nothing and offers Play again", async ({
  page,
  server,
  recorder,
}) => {
  const html = "<!doctype html><title>Login</title><p>502 Bad Gateway</p>";
  const answers: Record<string, Parameters<Route["fulfill"]>[0]> = {
    "a 500 of the server": { status: 500, json: { error: { code: "internal_error" } } },
    "a 502 with a page": { status: 502, contentType: "text/html", body: html },
    "a page with a 200": { status: 200, contentType: "text/html", body: html },
    "a page with a 201": { status: 201, contentType: "text/html", body: html },
    "a success without an ID": { status: 201, json: { nickname: "sunny", avatar: "fox" } },
    "a refusal": { status: 400, json: { error: { code: "invalid_language" } } },
    "an unknown refusal": { status: 418, json: { error: { code: "teapot" } } },
  };
  let next: (typeof answers)[string];
  await page.route(`**${players}`, (route) => (next ? route.fulfill(next) : route.abort()));
  await page.goto("/");
  let count = 0;
  for (const [name, one] of [...Object.entries(answers), ["no network", undefined] as const]) {
    next = one;
    count += 1;
    await control(page, "play").click();
    await waitForCreations(page);
    await expectMessage(page, ...didNotWork);
    await expect(control(page, "play"), name).toHaveAttribute("aria-disabled", "false");
    expect(creations(recorder), name).toHaveLength(count);
    expect(await storedKeys(page), name).toEqual([]);
  }
  await choice(page, "en").click();
  await expectMessage(page, ...didNotWork, "en");
  expect(await isInPage(page, "502")).toBe(false);
  expect(countRows(server).players).toBe(0);
});

test("start: at the real creation limit the control rests until the time has passed, nothing is sent by itself, and the rest of the screen works", async ({
  page,
  server,
  recorder,
}) => {
  await page.clock.install();
  await makeProfiles(server, ...Array.from({ length: 60 }, () => "id" as const));
  await page.goto("/");
  const play = control(page, "play");
  const refused = creationAnswer(page);
  await play.click();
  const wait = Number((await refused).headers()["retry-after"]);
  expect((await refused).status()).toBe(429);
  expect(wait).toBeGreaterThanOrEqual(30);
  await expectMessage(page, ...tryLater);
  await expect(play).toHaveAttribute("aria-disabled", "true");
  await play.click({ force: true });

  // Half of the time later. The screen was left and the language changed meanwhile.
  await page.clock.fastForward((wait * 1_000) / 2);
  await choice(page, "en").click();
  await expectMessage(page, ...tryLater, "en");
  await choice(page, "id").click();
  await control(page, "enterCode").click();
  await control(page, "back").click();
  await expect(play).toHaveAttribute("aria-disabled", "true");
  await play.click({ force: true });
  await waitForCreations(page);
  expect(creations(recorder)).toHaveLength(1);
  // The time is nowhere in the storage.
  expect(await storedKeys(page)).toEqual(["stepwise.language"]);

  await page.clock.fastForward((wait * 1_000) / 2 + 1_000);
  await expect(play).toHaveAttribute("aria-disabled", "false");
  await page.clock.fastForward("10:00");
  await waitForCreations(page);
  expect(creations(recorder)).toHaveLength(1);

  // The clock of the server was not moved, so it refuses again, and the wait begins anew.
  await play.click();
  await expectMessage(page, ...tryLater);
  await expect(play).toHaveAttribute("aria-disabled", "true");
  expect(creations(recorder)).toHaveLength(2);
  expect(countRows(server).players).toBe(60);
});

test("start: after a replaced limit the message goes with the wait, and the next tap creates a profile", async ({
  page,
  server,
  recorder,
}) => {
  await page.clock.install();
  await page.route(
    `**${players}`,
    (route) =>
      route.fulfill({
        status: 429,
        headers: { "Retry-After": "600" },
        json: { error: { code: "rate_limited", limit: "profile_create_ip" } },
      }),
    { times: 1 },
  );
  await page.goto("/");
  const play = control(page, "play");
  await play.click();
  await expectMessage(page, ...tryLater);
  await page.clock.fastForward(500_000);
  await expectMessage(page, ...tryLater);
  await expect(play).toHaveAttribute("aria-disabled", "true");
  await page.clock.fastForward(101_000);
  await expect(message(page)).toBeEmpty();
  await expect(play).toHaveAttribute("aria-disabled", "false");
  await waitForCreations(page);
  expect(creations(recorder)).toHaveLength(1);

  const answer = creationAnswer(page);
  await play.click();
  await expectOpened(page, (await dataOf(await answer)).nickname, "id");
  expect(creations(recorder)).toHaveLength(2);
  expect(countRows(server).players).toBe(1);
});

test("start: a creation that is refused before the call opens its own screen, which says why, and changes nothing", async ({
  page,
  server,
  recorder,
}) => {
  const [a, b, c, d] = await makeProfiles(server, "id", "id", "en", "en");
  if (!(a && b && c && d)) {
    throw new Error("There are not four profiles.");
  }
  const four = [a, b, c, d].map((profile) => ({ profile }));
  // Four are the most, and a list of a newer version is not written without asking.
  const { full, newer } = translations.explanations;
  for (const [list, text, controls] of [
    [listOf(four), full, ["back"]],
    [listOf(four.slice(0, 1), 2), newer, ["back", "reload", "goOn"]],
  ] as const) {
    await openWithList(page, list);
    await control(page, "newPlayer").click();
    // The text, these controls and no other.
    await expect(page.getByText(text.id, { exact: true })).toBeVisible();
    await expect(page.getByRole("button")).toHaveCount(controls.length);
    for (const name of controls) {
      await expect(control(page, name)).toBeVisible();
    }
    await expect(message(page)).toBeEmpty();
    await control(page, "back").click();
    await expect(control(page, "newPlayer")).toHaveAttribute("aria-disabled", "false");
    expect((await storedList(page)) === list).toBe(true);
  }
  expect(creations(recorder)).toEqual([]);
  expect(countRows(server).players).toBe(4);
});

test("start: code entry opens on a first visit, leads back and sends nothing", async ({
  page,
  server,
  recorder,
}) => {
  await page.goto("/");
  await control(page, "enterCode").click();
  await expect(control(page, "back")).toBeVisible();
  // The one way out, the 32 keys, "erase" and "send".
  await expect(page.getByRole("button")).toHaveCount(1 + 32 + 2);
  await expect(control(page, "home")).toHaveCount(0);
  await control(page, "back").click();
  await expect(control(page, "play")).toBeVisible();
  expect(countCalls(recorder)).toBe(0);
  expect(countRows(server).players).toBe(0);
});

test("start: the switch names each language in its own words and marks the current one, also without colour", async ({
  page,
}) => {
  await page.goto("/");
  // Ring and tick as they are drawn. The colours are left out.
  const shapeOf = (language: Language) =>
    choice(page, language).evaluate((button) => {
      const drawn = [...button.querySelectorAll("span:empty")].map((one) => {
        const { width, height } = one.getBoundingClientRect();
        const { borderBlockWidth, borderInlineWidth } = getComputedStyle(one);
        return [Math.round(width), Math.round(height), borderBlockWidth, borderInlineWidth];
      });
      return JSON.stringify([drawn, getComputedStyle(button).boxShadow === "none"]);
    });
  for (const shown of ["id", "en", "id"] as const) {
    const other = shown === "id" ? "en" : "id";
    await choice(page, shown).click();
    await expect(choice(page, "id")).toHaveText("Bahasa Indonesia");
    await expect(choice(page, "en")).toHaveText("English");
    for (const language of languages) {
      await expect(choice(page, language)).toHaveAttribute("lang", language);
    }
    await expect(choice(page, shown)).toHaveAttribute("aria-pressed", "true");
    await expect(choice(page, other)).toHaveAttribute("aria-pressed", "false");
    expect(await shapeOf(shown)).not.toBe(await shapeOf(other));
    const group = page.getByRole("group", { name: translations.pictures.languages[shown] });
    await expect(group.getByRole("button")).toHaveCount(2);
  }
});

test("start: a switch changes the words, the language of the page and of the device, and sends nothing", async ({
  page,
  server,
  recorder,
}) => {
  const [mine] = await makeProfiles(server, "id");
  if (!mine) {
    throw new Error("There is no profile.");
  }
  // Without a profile, and with a stored one whose language stays as it is.
  for (const open of [
    () => page.goto("/"),
    () => openWithList(page, listOf([{ profile: mine }])),
  ]) {
    await open();
    for (const language of ["en", "en", "id", "en"] as const) {
      await choice(page, language).click();
      await expect(page.locator("html")).toHaveAttribute("lang", language);
      await expect(control(page, "enterCode", language)).toHaveText(
        translations.pictures.enterCode[language],
      );
      expect(await page.evaluate(() => window.localStorage.getItem("stepwise.language"))).toBe(
        language,
      );
    }
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(choice(page, "en")).toHaveAttribute("aria-pressed", "true");
    await choice(page, "id").click();
  }
  expect(countCalls(recorder, true)).toBe(0);
  expect(countRows(server).players).toBe(1);
});

test.describe(() => {
  test.use({ locale: "en-US" });

  test("start: a browser set to English begins in Indonesian, and a reload keeps the language of a switch", async ({
    page,
    recorder,
  }) => {
    await page.goto("/");
    expect(await page.evaluate(() => [navigator.language, ...navigator.languages])).toEqual([
      "en-US",
      "en-US",
    ]);
    for (const _ of [1, 2]) {
      await expect(control(page, "play", "id")).toHaveText("Main");
      await expect(page.locator("html")).toHaveAttribute("lang", "id");
      // Looking alone does not make it the language of the device.
      expect(await storedKeys(page)).toEqual([]);
      await page.reload();
    }
    await choice(page, "en").click();
    for (const _ of [1, 2]) {
      await expect(control(page, "play", "en")).toHaveText("Play");
      await expect(page.locator("html")).toHaveAttribute("lang", "en");
      await page.reload();
    }
    expect(countCalls(recorder)).toBe(0);
  });
});

for (const [name, width, height] of [
  ["tablet upright", 800, 1280],
  ["tablet across", 1280, 800],
  ["laptop", 1366, 768],
] as const) {
  test(`start: every control has its name and its picture, is at least 48 by 48 and is on the page without scrolling: ${name}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.route(`**${players}`, (route) => route.abort(), { times: 1 });
    await page.goto("/");
    for (const language of languages) {
      await choice(page, language).click();
      const names = [
        translations.pictures.play[language],
        translations.pictures.enterCode[language],
        ...languages.map((one) => translations.languages[one][language]),
      ];
      // Plain, and later with the message of a creation that did not work.
      await expect(page.getByRole("button")).toHaveCount(names.length);
      for (const [at, button] of (await page.getByRole("button").all()).entries()) {
        await expect(button).toHaveAccessibleName(names[at] ?? "");
        await expect(button).toBeInViewport({ ratio: 1 });
        const box = await button.boundingBox();
        expect(Math.min(box?.width ?? 0, box?.height ?? 0), names[at]).toBeGreaterThanOrEqual(48);
      }
      for (const picture of ["play", "enterCode"] as const) {
        await expect(control(page, picture, language).locator("img")).toHaveCount(1);
      }
      expect(
        await page.evaluate(() => {
          const { scrollWidth, clientWidth, scrollHeight, clientHeight } = document.documentElement;
          return [scrollWidth - clientWidth, scrollHeight - clientHeight];
        }),
      ).toEqual([0, 0]);
      if (language === "id") {
        await control(page, "play").click();
        await expectMessage(page, ...didNotWork);
      }
    }
    await expectMessage(page, ...didNotWork, "en");
  });
}
