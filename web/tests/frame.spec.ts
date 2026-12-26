// The frame of every screen in Chrome, under the content policy: ways back, focus, the
// language of the page, the waiting sign, messages, sizes and a fault while drawing.
//
// Most tests open a page with the real app and frame and a few made-up screens
// (support/frame), so that they do not depend on what a real screen holds. The first
// tests open the build itself.
//
// Not proven here: a real return from the browser's page cache, other browsers, and that
// a child understands the pictures.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Locator, Page } from "@playwright/test";
import { build } from "vite";
import { codeKeys } from "../src/app/code-input.ts";
import { type ScreenName, screenNames, screens } from "../src/app/navigation.ts";
import { type Language, languages } from "../src/keys.ts";
import { translations } from "../src/translations.ts";
import type { bench } from "./support/frame/bench.ts";
import { test as base, expect } from "./support/test.ts";

type Bench = typeof bench;

const web = fileURLToPath(new URL("..", import.meta.url));
const pictureNames = translations.pictures;

// Made-up IDs. The last mark is one that only a damaged list can have.
const ids = ["a", "b", "c", "d"].map((one) => one.repeat(32)) as [string, string, string, string];
const marks = [1, 2, 12, Number.MAX_SAFE_INTEGER];
const profiles = ids.map((id, at) => `{"id":"${id}","mark":${marks[at]}}`);
const looks = [
  { nickname: "sunny", avatar: "fox", language: "id" },
  { nickname: "calm", avatar: "owl", language: "en" },
  // The longest words of each language.
  { nickname: "curious", avatar: "hedgehog", language: "id" },
  { nickname: "cheerful", avatar: "otter", language: "id" },
] as const;
const last = ids.length - 1;

const sizes = [
  { name: "tablet upright", width: 800, height: 1280 },
  { name: "tablet across", width: 1280, height: 800 },
  { name: "laptop", width: 1366, height: 768 },
];

interface FrameOptions {
  react: "production" | "development";
}

// The page of support/frame in place of the build.
const test = base.extend<object, FrameOptions>({
  react: ["production", { option: true, scope: "worker" }],
  servedDirectory: [
    async ({ react }, use) => {
      const directory = await mkdtemp(join(tmpdir(), "stepwise-frame-"));
      try {
        await build({
          configFile: join(web, "vite.config.ts"),
          root: join(web, "tests/support/frame"),
          logLevel: "error",
          define: { "process.env.NODE_ENV": JSON.stringify(react) },
          build: { outDir: directory, emptyOutDir: true },
        });
        await use(directory);
      } finally {
        await rm(directory, { recursive: true, force: true });
      }
    },
    { scope: "worker" },
  ],
});

// This React runs each effect twice and says to the console what it finds wrong.
const developmentTest = test.extend<object, FrameOptions>({
  react: ["development", { scope: "worker" }],
});

async function store(page: Page, values: Record<string, string>): Promise<void> {
  await page.addInitScript((all) => {
    for (const [key, value] of Object.entries(all)) {
      window.localStorage.setItem(key, value);
    }
  }, values);
}

const listOf = (count: number) =>
  `{"version":1,"profiles":[${profiles.slice(0, count).join(",")}]}`;

// Opens the page with stored profiles whose cards have been read.
async function start(page: Page, count: number = ids.length): Promise<void> {
  await store(page, count === 0 ? {} : { "stepwise.profiles": listOf(count) });
  await page.goto("/");
  await page.waitForFunction(() => "bench" in window);
  await page.evaluate(
    (all) => {
      for (const data of all) {
        window.bench.fake.answer("readProfile", { kind: "success", data });
      }
    },
    looks.slice(0, count),
  );
  await expect(control(page, "play")).toBeVisible();
}

async function open(page: Page, screen: ScreenName, at?: number): Promise<void> {
  await page.evaluate(([name, place]) => window.bench.open(name, place), [screen, at] as const);
  await expect.poll(() => shown(page)).toBe(screen);
}

const shown = (page: Page) => page.evaluate(() => window.bench.app.screens.shown().screen);
const calls = (page: Page) => page.evaluate(() => window.bench.fake.names());
const changingCalls = async (page: Page) =>
  (await calls(page)).filter((name) => name !== "readProfile");
const answer = (page: Page, ...given: Parameters<Bench["fake"]["answer"]>) =>
  page.evaluate(([name, outcome]) => window.bench.fake.answer(name, outcome), given);
const control = (page: Page, name: keyof typeof pictureNames, language: Language = "id") =>
  page.getByRole("button", { name: pictureNames[name][language], exact: true });
const waiting = (page: Page, language: Language = "id") =>
  page.getByRole("status").getByRole("img", { name: pictureNames.waiting[language], exact: true });
const hasFocus = (locator: Locator) =>
  locator.evaluate((element) => element === document.activeElement);

// The width of the line around the element that has the focus, when it is seen.
const focusLine = (locator: Locator) =>
  locator.evaluate((element) => {
    const { outlineStyle, outlineWidth } = getComputedStyle(element);
    return outlineStyle === "none" ? 0 : Number.parseFloat(outlineWidth);
  });

// What is wrong with the page at its size, one line for each finding.
const layoutFaults = (page: Page) =>
  page.evaluate(() => {
    const faults: string[] = [];
    const { scrollWidth, clientWidth, clientHeight } = document.documentElement;
    if (scrollWidth > clientWidth) {
      faults.push(`the page is ${scrollWidth} wide`);
    }
    // The frame fills the window, so that a screen can use all of it.
    const { height: frameHeight = 0 } =
      document.querySelector("main")?.getBoundingClientRect() ?? {};
    if (frameHeight < clientHeight) {
      faults.push(`the frame is ${frameHeight} high`);
    }
    for (const element of document.querySelectorAll("#root *")) {
      const { left, right } = element.getBoundingClientRect();
      if (left < -0.5 || right > clientWidth + 0.5) {
        faults.push(`${element.tagName} from ${left} to ${right}`);
      }
    }
    for (const button of document.querySelectorAll("button")) {
      const { left, top, width, height } = button.getBoundingClientRect();
      const name = button.getAttribute("aria-label");
      // What reacts to a tap at the edges of 48 by 48 around the middle.
      const [x, y] = [left + width / 2, top + height / 2];
      for (const [dx, dy] of [
        [0, 0],
        [-23.5, 0],
        [23.5, 0],
        [0, -23.5],
        [0, 23.5],
      ] as const) {
        if (document.elementFromPoint(x + dx, y + dy)?.closest("button") !== button) {
          faults.push(`${name}: no control at ${dx}, ${dy}`);
        }
      }
      if (width < 48 || height < 48) {
        faults.push(`${name}: ${width} by ${height}`);
      }
    }
    for (const picture of document.querySelectorAll("img")) {
      if (!picture.complete || picture.naturalWidth === 0) {
        faults.push(`a picture that is not there: ${picture.src}`);
      }
    }
    return faults;
  });

base(
  "frame: the build shows the start screen, and nothing is created, stored or asked for",
  async ({ page, recorder }) => {
    await page.goto("/");
    await expect(control(page, "play")).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("lang", "id");
    // The controls of the start screen and no other word, message or way out.
    await expect(page.getByRole("button")).toHaveText([
      "Main",
      "Masukkan kode",
      "Bahasa Indonesia",
      "English",
    ]);
    await expect(page.getByRole("main")).toHaveText("MainMasukkan kodeBahasa IndonesiaEnglish");
    // Nobody has moved here, so nothing takes the focus.
    expect(await hasFocus(page.locator("body"))).toBe(true);
    expect(await layoutFaults(page)).toEqual([]);
    expect(await page.evaluate(() => window.localStorage.length)).toBe(0);
    expect(recorder.requests.map(({ method }) => method)).not.toContain("POST");
    expect(recorder.requests.filter(({ url }) => url.includes("/api/"))).toEqual([]);
    expect(recorder.consoleLines).toEqual([]);
  },
);

base("frame: the build begins in the language of the device", async ({ page }) => {
  await store(page, { "stepwise.language": "en" });
  await page.goto("/");
  await expect(control(page, "play", "en")).toHaveText("Play");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
});

test("frame: a new screen receives the focus and is shown from its top, also the same screen again", async ({
  page,
}) => {
  await page.setViewportSize({ width: 800, height: 320 });
  await start(page, 2);
  const main = page.getByRole("main");
  expect(await hasFocus(page.locator("body"))).toBe(true);
  for (const screen of ["settings", "map", "map", "start"] as const) {
    // The focus is on a control, and the page was moved down.
    await page.evaluate(() => {
      document.body.style.setProperty("min-height", "2000px");
      document.querySelector("button")?.focus({ preventScroll: true });
      window.scrollTo(0, 500);
    });
    expect(await hasFocus(main)).toBe(false);
    const before = await main.elementHandle();
    await page.evaluate(([name, at]) => window.bench.open(name, at), [
      screen,
      screen === "start" ? undefined : 0,
    ] as const);
    await expect(main).toBeFocused();
    expect(await before?.evaluate((element) => element.isConnected)).toBe(false);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  }
});

test("frame: the page has the language that is shown, after each switch and each opening", async ({
  page,
}) => {
  await start(page);
  const html = page.locator("html");
  await expect(html).toHaveAttribute("lang", "id");
  for (const language of ["en", "id", "en"] as const) {
    await page.evaluate((one) => window.bench.app.languages.choose(one), language);
    await expect(control(page, "play", language)).toHaveText(pictureNames.play[language]);
    await expect(html).toHaveAttribute("lang", language);
  }
  for (const [at, { language }] of looks.entries()) {
    await page.evaluate((place) => {
      const profile = window.bench.app.shownList.read().profiles[place]?.handle;
      return profile && window.bench.app.cards.open(profile);
    }, at);
    await expect(control(page, "back", language)).toBeVisible();
    await expect(html).toHaveAttribute("lang", language);
    await control(page, "back", language).click();
  }
});

for (const way of ["mouse", "touch", "keyboard"] as const) {
  test.describe(() => {
    test.use({ hasTouch: way === "touch" });

    test(`frame: the way back works by ${way}`, async ({ page }) => {
      await start(page, 1);
      for (const [from, to] of [
        ["settings", "map"],
        ["map", "pathway"],
        ["pathway", "start"],
        ["code", "settings"],
        ["code-entry", "settings"],
        ["general-error", "start"],
      ] as const) {
        await open(page, from, 0);
        const back = control(page, "back");
        if (way === "mouse") {
          await back.click();
        } else if (way === "touch") {
          await back.tap();
        } else {
          // From the new screen the first step leads to the first control.
          await page.keyboard.press("Tab");
          await expect(back).toBeFocused();
          await page.keyboard.press(from === "map" ? "Space" : "Enter");
        }
        await expect.poll(() => shown(page), from).toBe(to);
      }
      expect(await changingCalls(page)).toEqual([]);
    });
  });
}

test("frame: one tap leads to the start screen, where no profile is open", async ({ page }) => {
  await start(page, 1);
  for (const [from, name] of [
    ["pathway", "back"],
    ["map", "home"],
    ["settings", "home"],
    ["code-entry", "home"],
  ] as const) {
    await open(page, from, 0);
    await control(page, name).click();
    await expect.poll(() => shown(page), from).toBe("start");
    await expect(page.getByText("Cerah")).toHaveCount(0);
    await expect(page.getByRole("button")).toHaveCount(1);
  }
  expect(await changingCalls(page)).toEqual([]);
});

test("frame: a screen of a profile shows its avatar, nickname and cue, and no other screen does", async ({
  page,
}) => {
  await start(page);
  const named = (name: string) => page.getByRole("img", { name, exact: true });
  for (const screen of screenNames.filter((name) => screens[name].profile !== "none")) {
    await open(page, screen, 0);
    const count = screen === "general-error" ? 0 : 1;
    for (const part of [named("Rubah"), page.getByText("Cerah"), named("Tanda 1")]) {
      await expect(part, screen).toHaveCount(count);
    }
  }
  await open(page, "map", last);
  await expect(named(`Tanda ${marks[last]}`)).toBeVisible();
  const numeral = page.getByText(String(marks[last]), { exact: true });
  await expect(numeral).toBeVisible();
  // The whole number is on its tile.
  expect(
    await numeral.evaluate((tile) => {
      const text = document.createRange();
      text.selectNodeContents(tile);
      const [inner, outer] = [text.getBoundingClientRect(), tile.getBoundingClientRect()];
      const isInside = inner.left >= outer.left && inner.right <= outer.right;
      return isInside && inner.top >= outer.top && inner.bottom <= outer.bottom;
    }),
  ).toBe(true);
  // A profile that nobody could read has the neutral signs, and still its cue.
  await page.evaluate((id) => {
    const profile = window.bench.app.shownList.read().profiles[id]?.handle;
    return profile && window.bench.app.cards.forget(profile);
  }, 1);
  await open(page, "map", 1);
  for (const part of [named("Gambar").first(), page.getByText("Pemain"), named("Tanda 2")]) {
    await expect(part).toBeVisible();
  }
});

for (const { name, width, height } of sizes) {
  test(`frame: every control is at least 48 by 48 and nothing is wider than the page: ${name}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await start(page);
    let measured = 0;
    for (const language of languages) {
      await page.evaluate((one) => window.bench.app.language.show(one), language);
      for (const screen of screenNames) {
        await open(page, screen, last);
        // The most that a frame can hold: the signs, the waiting sign and a message.
        await page.evaluate(() => window.bench.say());
        await expect(page.getByRole("status").nth(1)).not.toBeEmpty();
        await page.waitForFunction(() => [...document.images].every((one) => one.complete));
        expect(await layoutFaults(page), screen).toEqual([]);
        measured += await page.getByRole("button").count();
      }
    }
    // One or two ways on 15 screens, the two controls for a newer list, the two pathways, the
    // settings on the map, which has no pathway here and so no level, the three actions and the
    // two languages of the settings, the control that confirms a deletion, the 32 keys, "erase"
    // and "send" of code entry, and the made-up ones.
    expect(measured).toBe(2 * (15 + 3 + 2 + 2 + 1 + 3 + 2 + 1 + 32 + 2 + 2));
  });
}

test("frame: every control has one name, from the translation file, in both languages", async ({
  page,
}) => {
  await start(page, 1);
  // The keys of code entry are characters, the same in every language.
  const keyNames = codeKeys.map(({ name }) => name);
  for (const language of languages) {
    const { explorer, builder } = translations.pathways;
    const ownNames = Object.values(translations.languages).map((text) => text[language]);
    const known = new Set([
      ...ownNames,
      ...Object.values(pictureNames).map((text) => text[language]),
      `${explorer[language]}, 6–9`,
      `${builder[language]}, 9–12`,
      ...keyNames,
    ]);
    await page.evaluate((one) => window.bench.app.language.show(one), language);
    for (const screen of screenNames) {
      await open(page, screen, 0);
      for (const button of await page.getByRole("button").all()) {
        const name = (await button.getAttribute("aria-label")) ?? "";
        expect(known, `${screen}: ${name}`).toContain(name);
        await expect(button).toHaveAccessibleName(name);
        if (ownNames.includes(name)) {
          // A language is marked by its own name, and its picture stands beside both (WR-L8).
          await expect(button.locator("img")).toHaveCount(0);
          await expect(button).toHaveText(name);
        } else if (keyNames.includes(name)) {
          // A key has no picture. What is written on it is in its name.
          await expect(button.locator("img")).toHaveCount(0);
          await expect(button).toHaveText(name.replaceAll(", ", ""));
        } else {
          await expect(button.locator("img").first()).toHaveAttribute("alt", "");
        }
      }
    }
  }
});

test("frame: the focus is seen on every control when the keyboard moves it, and not after a tap", async ({
  page,
}) => {
  await start(page, 1);
  await page.keyboard.press("Tab");
  await expect(control(page, "play")).toBeFocused();
  expect(await focusLine(control(page, "play"))).toBeGreaterThanOrEqual(3);
  for (const screen of screenNames.filter((name) => name !== "start")) {
    await open(page, screen, 0);
    for (const button of await page.getByRole("button").all()) {
      await page.keyboard.press("Tab");
      await expect(button).toBeFocused();
      expect(await focusLine(button), screen).toBeGreaterThanOrEqual(3);
    }
  }
  // The new screen after a tap has the focus, but no line around it.
  await open(page, "map", 0);
  await control(page, "back").click();
  await expect(page.getByRole("main")).toBeFocused();
  expect(await focusLine(page.getByRole("main"))).toBe(0);
});

test("frame: a running call shows the waiting sign, a second tap sends nothing, and the way back works", async ({
  page,
}) => {
  await start(page, 2);
  await open(page, "show-code", 0);
  await expect(waiting(page)).toHaveCount(0);
  const confirm = control(page, "confirm");
  await expect(confirm).toHaveAttribute("aria-disabled", "false");
  await confirm.click();
  await expect(waiting(page)).toBeVisible();
  await expect(confirm).toHaveAttribute("aria-disabled", "true");
  await expect(confirm.locator("img")).toHaveCount(2);
  // Playwright itself would wait until the control is no longer busy.
  for (const _ of [1, 2, 3]) {
    await confirm.click({ force: true });
  }
  // It keeps the focus and does no more by the keyboard either.
  await expect(confirm).toBeFocused();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Space");
  expect(await changingCalls(page)).toEqual(["makeNewCode"]);
  expect(await page.evaluate(() => window.bench.taps)).toBe(1);

  await control(page, "back").click();
  await expect.poll(() => shown(page)).toBe("settings");
  await expect(waiting(page)).toHaveCount(0);
  await open(page, "settings", 1);
  const visit = await page.evaluate(() => window.bench.app.screens.shown().number);
  await answer(page, "makeNewCode", { kind: "success", data: { recoveryCode: "ABC123" } });
  // The late answer moves nobody and shows nothing.
  await open(page, "show-code", 0);
  await expect(confirm).toHaveAttribute("aria-disabled", "false");
  expect(await page.evaluate(() => window.bench.app.screens.shown().number)).toBe(visit + 1);
  await expect(page.getByText("ABC123")).toHaveCount(0);
  expect(await changingCalls(page)).toEqual(["makeNewCode"]);
});

test("frame: two taps in one moment send one call", async ({ page }) => {
  await start(page, 0);
  await control(page, "play").dblclick();
  await control(page, "play").evaluate((button) => {
    for (const _ of [1, 2, 3]) {
      (button as HTMLButtonElement).click();
    }
  });
  await expect.poll(() => changingCalls(page)).toEqual(["createProfile"]);
  await expect(waiting(page)).toBeVisible();
});

test("frame: the wait for a lock shows the waiting sign, and whoever leaves sends nothing", async ({
  page,
}) => {
  await start(page, 0);
  await page.evaluate(
    () =>
      new Promise<void>((held) => {
        void navigator.locks.request("stepwise.profiles.add", () => {
          held();
          return new Promise<void>((release) => {
            Reflect.set(window, "release", release);
          });
        });
      }),
  );
  await control(page, "play").click();
  await expect(waiting(page)).toBeVisible();
  await expect(control(page, "play")).toHaveAttribute("aria-disabled", "true");
  await open(page, "damaged-data");
  await expect(waiting(page)).toHaveCount(0);
  await page.evaluate(() => Reflect.get(window, "release")());
  await control(page, "back").click();
  await expect(control(page, "play")).toHaveAttribute("aria-disabled", "false");
  expect(await calls(page)).toEqual([]);
});

test("frame: a message has a picture and a text, comes into a place that is announced, follows the language and goes with its screen", async ({
  page,
}) => {
  await start(page, 1);
  await open(page, "show-code", 0);
  const area = page.getByRole("status").nth(1);
  await expect(area).toBeEmpty();
  const place = await area.elementHandle();
  await control(page, "confirm").click();
  await answer(page, "makeNewCode", { kind: "lost" });
  await expect(area).toHaveText(translations.errors.general.id);
  await expect(area.locator("img")).toHaveAttribute("src", /no-code/);
  expect(await place?.evaluate((element) => element.isConnected && element.textContent)).toBe(
    translations.errors.general.id,
  );
  await page.evaluate(() => window.bench.app.language.show("en"));
  await expect(area).toHaveText(translations.errors.general.en);
  await control(page, "back", "en").click();
  await expect.poll(() => shown(page)).toBe("settings");
  await expect(page.getByRole("status").nth(1)).toBeEmpty();
});

test("frame: a fault while a screen is drawn shows the general error, which leads to the start screen, and the console stays empty", async ({
  page,
  recorder,
}) => {
  await start(page, 2);
  await page.evaluate(() => {
    window.bench.hasFault = true;
    window.bench.app.language.show("en");
  });
  for (const _ of [1, 2]) {
    await page.evaluate(() => window.bench.open("level", 0));
    await expect(page.getByText(translations.errors.general.en)).toBeVisible();
    await expect(page.locator("main img[src*='general-error']")).toBeVisible();
    await expect(page.getByRole("main")).toBeFocused();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    expect(await layoutFaults(page)).toEqual([]);
    await control(page, "back", "en").click();
    await expect(control(page, "play", "en")).toBeVisible();
  }
  // The app goes on: another screen is drawn.
  await open(page, "map", 1);
  await expect(page.getByText("Calm")).toBeVisible();
  expect(await changingCalls(page)).toEqual([]);
  expect(recorder.consoleLines).toEqual([]);
});

test("frame: a page that is left holds no code any more, and a return reads again and sends nothing that changes", async ({
  page,
}) => {
  await start(page, 2);
  await open(page, "show-code", 0);
  await control(page, "confirm").click();
  await answer(page, "makeNewCode", { kind: "success", data: { recoveryCode: "ABC123" } });
  await expect(page.getByText("ABC123")).toBeVisible();
  const seen = await page.evaluate(() => {
    const holds = () => document.documentElement.outerHTML.includes("ABC123");
    const before = holds();
    window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
    // Asked in the same moment, because the browser may keep the page as it is now.
    return [before, holds(), window.bench.app.screens.shown().screen];
  });
  expect(seen).toEqual([true, false, "settings"]);

  await open(page, "start");
  await page.evaluate(() => {
    for (const _ of [1, 2]) {
      window.bench.fake.answer("readProfile", { kind: "lost" });
    }
  });
  const before = await calls(page);
  await page.evaluate(() => {
    window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
  });
  expect(await calls(page)).toEqual([...before, "readProfile", "readProfile"]);
  await expect(page.getByText("ABC123")).toHaveCount(0);
});

test("frame: the address and the length of the history stay the same, and no screen holds an ID", async ({
  page,
  recorder,
}) => {
  await start(page);
  const outside = () => page.evaluate(() => [window.location.href, window.history.length]);
  const before = await outside();
  for (const [at, id] of ids.entries()) {
    for (const screen of screenNames) {
      await open(page, screen, at);
      const html = await page.content();
      // Also not in part, and no handle that was made into a text.
      expect(html, screen).not.toContain(id.slice(0, 8));
      expect(html, screen).not.toContain("[object");
      expect(html, screen).not.toMatch(/ data-/);
      expect(await outside()).toEqual(before);
    }
  }
  await open(page, "settings", 0);
  for (const name of ["back", "back", "back"] as const) {
    await control(page, name).click();
  }
  await expect.poll(() => shown(page)).toBe("start");
  expect(await outside()).toEqual(before);
  expect(await page.title()).toBe("Stepwise");
  expect(await changingCalls(page)).toEqual([]);
  expect(recorder.consoleLines).toEqual([]);
});

developmentTest(
  "frame: with a React that runs each effect twice every screen sends nothing, and React finds nothing wrong",
  async ({ page, recorder }) => {
    await start(page, 2);
    // This React says that it is the one for development.
    expect(recorder.consoleLines.join()).toContain("React DevTools");
    const before = await calls(page);
    expect(before).toEqual(["readProfile", "readProfile"]);
    for (const screen of screenNames.filter((name) => name !== "start")) {
      await open(page, screen, 0);
      await expect(page.getByRole("main")).toBeFocused();
    }
    expect(await calls(page)).toEqual(before);
    expect(recorder.consoleLines.filter((line) => !line.includes("React DevTools"))).toEqual([]);
  },
);
