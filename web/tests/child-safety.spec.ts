// Child safety and secrecy (WR-C2, WR-A7 to WR-A9, INV-2, INV-4, INV-5): one session through every
// screen of the app, on the build in Chrome with a real Stepwise server, in which every request,
// answer, console line, page, history entry and storage value is searched by support/capture.ts for
// what may not be there. Other tests here plant faults on made-up pages, so that the same search is
// seen to find them.
//
// The screens come from navigation.ts and the ways to them from support/visit-screens.ts, so a
// screen that has no way here fails the session.
//
// The IDs and codes of the session are real ones of temporary databases. Nothing here prints one: a
// finding names kinds and places, and a test waits for a screen without a locator assertion, because
// a failed one writes the page, and so perhaps a code, into a file.
//
// Where an answer is not the server's own, a comment beside it says "replaced" or "lost".
//
// Not proven here: other browsers and devices, and what capture.ts says that it does not see.

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Browser, BrowserContext, Page } from "@playwright/test";
import { screenNames } from "../src/app/navigation.ts";
import { translations } from "../src/translations.ts";
import { type Capture, type Screen, type Searched, startCapture } from "./support/capture.ts";
import { recoverPath, typeCode } from "./support/codes.ts";
import { numberedLevels, writeTree } from "./support/levels.ts";
import type { MadeProfile } from "./support/profiles.ts";
import { test as base, expect, type StepwiseServer, startServer } from "./support/server.ts";
import { test as pageTest, type Recorder, record } from "./support/test.ts";
import {
  board,
  choice,
  control,
  marksIn,
  me,
  newCode,
  openStored,
  prepare,
  recipes,
  text,
} from "./support/visit-screens.ts";

const dist = fileURLToPath(new URL("../dist", import.meta.url));
const players = "/api/v1/players";
const { errors, cards: cardWords, codes, deletion, languages: ownNames } = translations;

type Value = () => string;

// As the shared recorder, which runs for each test without being named, but it tells the kind of a
// finding only: an address or the text of an error could hold an ID here.
// The first server of a session has a tree with several levels, so that the map shows a level that
// is locked.
const sessionTree = {
  explorer: numberedLevels("explorer", 3),
  builder: numberedLevels("builder", 1),
};

const test = base.extend({
  server: async ({ place }, use) => {
    const server = await startServer(place, { levels: writeTree(sessionTree) });
    await use(server);
    await server.stop();
  },
  recorder: async ({ context, origin }, use) => {
    const recorder = await record(context, origin);
    await use(recorder);
    const kinds = (await recorder.findings()).map((one) => one.split(":")[0]);
    expect(kinds, "what no page may do").toEqual([]);
  },
});

const answerTo = (page: Page, method: string, path: string) =>
  page.waitForResponse(
    (answer) => answer.request().method() === method && new URL(answer.url()).pathname === path,
  );

// A failed test writes a page into a file, and a page can show a code. So every page is left before
// its context closes, after what it has to report has come.
async function empty(pages: readonly Page[]): Promise<void> {
  for (const page of pages) {
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve)));
    await page.goto("about:blank");
  }
}

// This runs also when a test has run out of time, and reaches the pages of every context.
test.afterEach(async ({ browser }) => {
  await empty(browser.contexts().flatMap((context) => context.pages()));
});

interface Lived {
  // The player whom the first device created and the second one recovered and deleted.
  readonly first: Value;
  readonly creationCode: Value;
  // The code of "show code", which the second device typed.
  readonly shownCode: Value;
}

// A code that no player has, typed wrong on purpose.
const wrongCode = () => "Z9Y8X7";

// A creation, a language save, a new code, a wrong code, a recovery on a second device, failed calls
// and a delete, as a child would do them, on two devices.
async function liveThrough(
  capture: Capture,
  one: BrowserContext,
  other: BrowserContext,
): Promise<Lived> {
  // The first device.
  const page = await one.newPage();
  const taken = (screen: Screen, state: string) => capture.snapshot(page, screen, state);
  await page.goto("/");
  await control(page, "play").waitFor();
  await taken("start", "first visit");

  // A creation whose answer is lost: the server makes the player, and the page never hears of it.
  await page.route(`**${players}`, async (route) => {
    const answer = await (await route.fetch()).json();
    capture.secret("id", () => answer.player_id);
    capture.secret(
      "code",
      () => answer.recovery_code,
      () => answer.player_id,
    );
    await route.abort("failed");
  });
  await control(page, "play").click();
  await text(page, errors.general.id).waitFor();
  await taken("start", "after a lost creation");
  await page.unroute(`**${players}`);

  const creation = answerTo(page, "POST", players);
  await control(page, "play").click();
  const created = await (await creation).json();
  const first = () => created.player_id as string;
  capture.player(one, first);
  await choice(page).waitFor();
  await taken("pathway", "after the creation");

  await choice(page).click();
  const levels = page.locator("ol").getByRole("button");
  await levels.nth(2).waitFor();
  await taken("map", "levels");
  await levels.nth(0).click();
  await board(page).waitFor();
  await taken("level", "the board");
  await control(page, "back").click();
  await levels.nth(2).click();
  await text(page, translations.map.locked.id).waitFor();
  await taken("map", "a locked level");

  await control(page, "settings").click();
  await control(page, "showCode").waitFor();
  await taken("settings", "opened");
  for (const [shown, chosen] of [
    ["id", "en"],
    ["en", "id"],
  ] as const) {
    const saved = answerTo(page, "PATCH", me);
    await page.getByRole("button", { name: ownNames[chosen][shown], exact: true }).click();
    await saved;
  }

  await control(page, "showCode").click();
  await control(page, "confirm").waitFor();
  await taken("show-code", "the warning");
  const making = answerTo(page, "POST", newCode);
  await control(page, "confirm").click();
  const made = await (await making).json();
  const shownCode = () => made.recovery_code as string;
  await marksIn("id").code(page).waitFor();
  await taken("code", "the new code");
  await control(page, "back").click();
  await control(page, "showCode").waitFor();
  await taken("settings", "after the code was left");

  await control(page, "enterCode").click();
  await control(page, "send").waitFor();
  await taken("code-entry", "empty, from the settings");
  await typeCode(page, wrongCode);
  await taken("code-entry", "a wrong code typed");
  // The server's own refusal, 404.
  const refused = answerTo(page, "POST", recoverPath);
  await control(page, "send").click();
  expect((await refused).status()).toBe(404);
  await text(page, errors.recoveryFailed.id).waitFor();
  await taken("code-entry", "a code that did not work");
  capture.player(one, undefined, [first]);
  await control(page, "home").click();
  await control(page, "newPlayer").waitFor();
  await taken("start", "one player");

  // The second device, on which the code is typed.
  const second = await other.newPage();
  const seen = (screen: Screen, state: string) => capture.snapshot(second, screen, state);
  await second.goto("/");
  await control(second, "play").waitFor();
  await seen("start", "first visit on the second device");
  await control(second, "enterCode").click();
  await control(second, "send").waitFor();
  await seen("code-entry", "empty, on the second device");
  capture.player(other, first);
  await typeCode(second, shownCode);
  await seen("code-entry", "the new code typed");
  await control(second, "send").click();
  await choice(second).waitFor();
  await seen("pathway", "after the recovery");

  // A replaced 500.
  const levelLists = "**/api/v1/pathways/*/levels";
  await second.route(levelLists, (route) => route.fulfill({ status: 500 }));
  await choice(second).click();
  await control(second, "tryAgain").waitFor();
  await seen("map", "the levels not read");
  await second.unroute(levelLists);
  await control(second, "tryAgain").click();
  await second.locator("ol").getByRole("button").first().waitFor();

  // A new code whose answer is lost: it is made, and no screen may show it.
  await control(second, "settings").click();
  await control(second, "showCode").click();
  await second.route(`**${newCode}`, async (route) => {
    const answer = await (await route.fetch()).json();
    capture.secret("code", () => answer.recovery_code, first);
    await route.abort("failed");
  });
  await control(second, "confirm").click();
  await text(second, codes.lost.id).waitFor();
  await seen("show-code", "after a lost answer");
  await second.unroute(`**${newCode}`);
  await control(second, "back").click();

  // A replaced 500 for the delete, and then the delete itself.
  await control(second, "deletePlayer").click();
  await control(second, "confirm").waitFor();
  await seen("deletion", "the question");
  await second.route(`**${me}`, (route) =>
    route.request().method() === "DELETE" ? route.fulfill({ status: 500 }) : route.fallback(),
  );
  await control(second, "confirm").click();
  await text(second, deletion.notKnown.id).waitFor();
  await seen("deletion", "not known whether deleted");
  await second.unroute(`**${me}`);
  await control(second, "confirm").click();
  await control(second, "play").waitFor();
  await seen("start", "after the last player was deleted");

  // Back on the first device: the server's own 401 for the card.
  await page.reload();
  const marked = page.getByRole("button", {
    name: new RegExp(translations.pictures.removeCard.id),
  });
  await marked.waitFor();
  await taken("start", "a card of a deleted player");
  await marked.click();
  await text(page, cardWords.removeUnknown.id).waitFor();
  await taken("card-removal", "the question");
  await control(page, "confirm").click();
  await control(page, "play").waitFor();
  await taken("start", "after the card was taken away");

  return { first, creationCode: () => created.recovery_code as string, shownCode };
}

interface Toured {
  // How many ways to screens were taken.
  readonly ways: number;
  // The players whose IDs the browser stored.
  readonly stored: readonly Value[];
  // The codes that code entry showed, and those that the code screen showed.
  readonly typed: readonly Value[];
  readonly shown: readonly Value[];
}

// Every way of visit-screens.ts to every screen of the list, each with players of its own.
async function tourScreens(
  capture: Capture,
  context: BrowserContext,
  server: StepwiseServer,
  recorder: Recorder,
): Promise<Toured> {
  let ways = 0;
  const stored: Value[] = [];
  const typed: Value[] = [];
  const shown: Value[] = [];
  for (const screen of screenNames) {
    for (const recipe of recipes[screen]) {
      ways += 1;
      const page = await context.newPage();
      const parts = await prepare(recipe, { page, recorder }, server);
      for (const made of parts.made) {
        capture.secret("id", () => made.id());
        capture.secret(
          "code",
          () => made.code(),
          () => made.id(),
        );
      }
      const own = parts.made.slice(0, recipe.stored).map((made) => () => made.id());
      // On these two screens no player is open.
      const isOpen = recipe.hasPlayer && screen !== "card-removal" && screen !== "not-saved";
      capture.player(context, isOpen ? own[0] : undefined, own);
      stored.push(...own);

      await openStored(page, "id", parts.list);
      const making = screen === "code" ? answerTo(page, "POST", newCode) : undefined;
      await recipe.reach(parts);
      await marksIn("id")[screen](page).waitFor();
      const from = recipe.from === undefined ? "tour" : `tour, from ${recipe.from}`;
      await capture.snapshot(page, screen, from);

      if (making !== undefined) {
        const made = await (await making).json();
        shown.push(() => made.recovery_code as string);
        await control(page, "back").click();
        await control(page, "showCode").waitFor();
        await capture.snapshot(page, "settings", `${from}, after the code was left`);
      }
      if (screen === "code-entry") {
        const last = parts.made.at(-1) as MadeProfile;
        await typeCode(page, last.code);
        typed.push(() => last.code());
        await capture.snapshot(page, screen, `${from}, a code typed`);
        await control(page, "back").click();
        const to = recipe.hasPlayer ? "settings" : "start";
        await marksIn("id")[to](page).waitFor();
        await capture.snapshot(page, to, `${from}, after code entry was left`);
      }
      await capture.settle();
      // The next page must not read the players of this one.
      await page.evaluate(() => window.localStorage.clear());
      await page.close();
    }
  }
  return { ways, stored, typed, shown };
}

test("child safety: a session through every screen, with a creation, a recovery, a new code, failed calls and a delete, has no ID and no code outside their places, no field, link, cookie or other origin, and no solution, some answers replaced or lost", async ({
  browser,
  context,
  place,
  server,
  recorder,
}) => {
  test.setTimeout(120_000);
  const capture = startCapture(server.origin);
  await capture.watch(context);
  const other = await browser.newContext({ baseURL: server.origin });
  let tour: StepwiseServer | undefined;
  try {
    await capture.watch(other);
    const lived = await liveThrough(capture, context, other);

    // A server of its own for the tour, so that the limit of creations is full again.
    await server.stop();
    tour = await startServer(place);
    const toured = await tourScreens(capture, context, tour, recorder);
    expect(toured.ways).toBe(screenNames.flatMap((screen) => recipes[screen]).length);

    capture.readBuild(dist);
    const searched = await capture.search();
    expect(searched.findings, "what may not be there").toEqual([]);

    // The search would find nothing in a capture that is empty.
    expect(searched.screens).toEqual([...screenNames].sort());
    for (const [name, number] of Object.entries(searched.numbers)) {
      expect(number, name).toBeGreaterThan(0);
    }
    expect(capture.countRequests(context)).toBe(recorder.requests.length);
    expect(capture.countRequests(other)).toBeGreaterThan(0);
    test.info().annotations.push({
      type: "searched",
      description: JSON.stringify({ ...searched.numbers, ...searched.browserLines }),
    });
    // The errors of the session really came: the server's own 401 and 404, a replaced 500 and a lost
    // answer each made Chrome write its line, and no other line was written.
    const written = Object.keys(searched.browserLines).join("\n");
    for (const cause of ["status of 401", "status of 404", "status of 500", "net::ERR_FAILED"]) {
      expect(written).toContain(cause);
    }

    // And each value was found where it may be.
    const { first, creationCode, shownCode } = lived;
    const all = (values: readonly Value[], wanted: (value: Value) => boolean) =>
      values.length > 0 && values.every(wanted);
    const found = searched.isFound;
    expect({
      "the ID in the header of its calls": found("id", first, "header"),
      "the ID in the answer of the creation": found("id", first, "answer of the creation"),
      "the ID in the answer of the recovery": found("id", first, "answer of the recovery"),
      "the ID in the stored list": found("id", first, "stored list"),
      "the code of the creation in its answer": found(
        "code",
        creationCode,
        "answer of the creation",
      ),
      "the new code in its answer": found("code", shownCode, "answer of the new code"),
      "the new code on the code screen": found("code", shownCode, "code screen"),
      "the new code on code entry": found("code", shownCode, "code entry"),
      "the new code in the request of the recovery": found(
        "code",
        shownCode,
        "request of the recovery",
      ),
      "the wrong code on code entry": found("code", wrongCode, "code entry"),
      "the wrong code in the request of the recovery": found(
        "code",
        wrongCode,
        "request of the recovery",
      ),
      "each stored ID of the tour in a header": all(toured.stored, (id) =>
        found("id", id, "header"),
      ),
      "each stored ID of the tour in the stored list": all(toured.stored, (id) =>
        found("id", id, "stored list"),
      ),
      "each new code of the tour on the code screen": all(toured.shown, (code) =>
        found("code", code, "code screen"),
      ),
      "each typed code of the tour on code entry": all(toured.typed, (code) =>
        found("code", code, "code entry"),
      ),
    }).toEqual({
      "the ID in the header of its calls": true,
      "the ID in the answer of the creation": true,
      "the ID in the answer of the recovery": true,
      "the ID in the stored list": true,
      "the code of the creation in its answer": true,
      "the new code in its answer": true,
      "the new code on the code screen": true,
      "the new code on code entry": true,
      "the new code in the request of the recovery": true,
      "the wrong code on code entry": true,
      "the wrong code in the request of the recovery": true,
      "each stored ID of the tour in a header": true,
      "each stored ID of the tour in the stored list": true,
      "each new code of the tour on the code screen": true,
      "each typed code of the tour on code entry": true,
    });
  } finally {
    await empty(other.pages());
    await other.close();
    await tour?.stop();
  }
});

// Values that no server made.
const madeId = () => "5f0c1e9a7b2d4c6e8a1f3b5d7c9e0a2b";
const otherId = () => "c4e8a2f61b3d5970e1c3a5f7b9d20486";
const madeCode = () => "7Q2M9X";
const briefCode = () => "M4K8QZ";

const emptyPage =
  '<!doctype html><html lang="en"><head><title>Stepwise</title></head><body><main></main></body></html>';

// A page of the origin that a test puts together, watched by the capture and searched like the
// session. The context is its own, so that the shared recorder does not see the faults.
async function searchMadeUp(
  browser: Browser,
  origin: string,
  work: (page: Page, capture: Capture, context: BrowserContext) => Promise<void>,
): Promise<Searched> {
  const context = await browser.newContext();
  try {
    const capture = startCapture(origin);
    await capture.watch(context);
    capture.secret("id", madeId);
    capture.secret("code", madeCode, madeId);
    capture.secret("code", briefCode, madeId);
    await context.route(
      (url) => url.origin === origin && url.pathname === "/",
      (route) => route.fulfill({ contentType: "text/html", body: emptyPage }),
    );
    const page = await context.newPage();
    await work(page, capture, context);
    return await capture.search();
  } finally {
    await context.close();
  }
}

pageTest(
  "child safety: the search finds a made-up ID in the address, the text and a console line of a made-up page, its first 8 characters alone, and a made-up code in an attribute",
  async ({ browser, origin }) => {
    const inAll = await searchMadeUp(browser, origin, async (page, capture) => {
      await page.goto(`${origin}/?player=${madeId()}`);
      await page.evaluate((id) => {
        const paragraph = document.createElement("p");
        paragraph.textContent = id;
        document.querySelector("main")?.append(paragraph);
        console.log(id);
      }, madeId());
      await capture.snapshot(page, "made-up", "an ID");
    });
    expect(inAll.findings).toEqual([
      "a console line of the app, log",
      "a query or a fragment in an address, page",
      "an ID, address of a page",
      "an ID, console line: text",
      "an ID, console line: values",
      "an ID, page write, markup",
      "an ID, page: address",
      "an ID, screen made-up (an ID): address",
      "an ID, screen made-up (an ID): navigation history",
      "an ID, screen made-up (an ID): page source",
      "an ID, screen made-up (an ID): page text",
    ]);

    const inPart = await searchMadeUp(browser, origin, async (page, capture) => {
      await page.goto(origin);
      await page.evaluate(
        (start) => {
          document.querySelector("main")?.append(start);
          console.log(start);
        },
        madeId().slice(0, 8),
      );
      await capture.snapshot(page, "made-up", "a part");
    });
    expect(inPart.findings).toEqual([
      "a console line of the app, log",
      "the first 8 characters of an ID, console line: text",
      "the first 8 characters of an ID, console line: values",
      "the first 8 characters of an ID, page write, text",
      "the first 8 characters of an ID, screen made-up (a part): page source",
      "the first 8 characters of an ID, screen made-up (a part): page text",
    ]);

    const inAttribute = await searchMadeUp(browser, origin, async (page, capture) => {
      await page.goto(origin);
      await page.evaluate(
        ([code, apart]) => {
          const main = document.querySelector("main");
          main?.setAttribute("data-note", code);
          main?.setAttribute("aria-label", apart);
        },
        [madeCode(), [...madeCode()].join(", ")] as const,
      );
      await capture.snapshot(page, "made-up", "an attribute");
    });
    expect(inAttribute.findings).toEqual([
      "a recovery code, page write, attribute",
      "a recovery code, screen made-up (an attribute): attribute",
      "a recovery code, screen made-up (an attribute): page source",
    ]);
  },
);

pageTest(
  "child safety: the search finds, on made-up pages, what else may not be on a page, in the storage, in a request, an answer or a built file",
  async ({ browser, origin }) => {
    const folder = mkdtempSync(join(tmpdir(), "stepwise-build-"));
    // A server of its own, which sets a cookie.
    const server = createServer((_request, response) => {
      response.setHeader("Set-Cookie", "made=up");
      response.end();
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const standIn = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
    try {
      writeFileSync(join(folder, "made-up.js"), "const Solution = 1; navigator.share();");
      const searched = await searchMadeUp(browser, origin, async (page, capture, context) => {
        capture.secret("id", otherId);
        await context.route(`**${players}`, (route) =>
          route.fulfill({
            status: 201,
            json: { player_id: madeId(), recovery_code: madeCode(), again: madeId() },
          }),
        );
        await context.route("**/api/v1/pathways/explorer/levels", (route) =>
          route.fulfill({ json: { pathway: "explorer", levels: [], solution: [] } }),
        );
        await context.route("http://elsewhere.test/**", (route) =>
          route.fulfill({ contentType: "image/svg+xml", body: "<svg/>" }),
        );
        // A page with a policy of its own, which stops a picture from elsewhere.
        await context.route(`${origin}/strict`, (route) =>
          route.fulfill({
            contentType: "text/html",
            headers: { "Content-Security-Policy": "img-src 'none'" },
            body: emptyPage.replace("<main></main>", '<img src="http://elsewhere.test/b.svg">'),
          }),
        );
        // Only an answer that a server gave shows its cookie header.
        await page.goto(standIn);
        await page.goto(`${origin}/strict`);
        await page.goto(origin);
        await page.evaluate(
          async ([id, other, code, brief]) => {
            const main = document.querySelector("main") as HTMLElement;
            document.title = id;
            window.history.replaceState({ note: id }, "");
            window.localStorage.setItem("note", id.slice(0, 8));
            window.sessionStorage.setItem("note", id);
            window.localStorage.setItem("brief", brief);
            window.localStorage.removeItem("brief");
            main.title = other;
            main.removeAttribute("title");
            Reflect.set(document, "cookie", "a=b");
            window.indexedDB.open("made-up");
            main.innerHTML =
              "<form><input><textarea></textarea></form><div contenteditable>x</div>" +
              '<a href="https://elsewhere.test/">x</a><iframe></iframe>' +
              '<img src="http://elsewhere.test/a.svg">';
            await (await fetch("/api/v1/players/me", { headers: { "X-Player": id } })).text();
            await (await fetch(`/api/v1/players/me?${id}`)).text();
            const changed = { "Content-Type": "application/json" };
            await (
              await fetch("/api/v1/players/me", {
                method: "PATCH",
                headers: changed,
                body: JSON.stringify({ language: "id", player: id }),
              })
            ).text();
            await (await fetch("/api/v1/players", { method: "POST", body: code })).text();
            await (await fetch("/api/v1/pathways/explorer/levels")).text();
            await new Promise((resolve) => {
              new WebSocket(`ws://${window.location.host}/made-up`).onerror = resolve;
            });
            console.warn("made up");
            setTimeout(() => {
              throw new Error(id);
            });
          },
          [madeId(), otherId(), madeCode(), briefCode()] as const,
        );
        await capture.snapshot(page, "made-up", "faults");
        capture.readBuild(folder);
      });
      const screen = "screen made-up (faults)";
      expect(searched.findings).toEqual(
        expect.arrayContaining([
          `a cookie, ${screen}`,
          "a cookie, page: answer header set-cookie",
          `a database, a cache or a service worker, ${screen}`,
          `a field or an editable element, ${screen}`,
          `a form, ${screen}`,
          `a frame or an embedded thing, ${screen}`,
          `a link, ${screen}`,
          `an address to another origin, ${screen}`,
          "another origin, another call",
          `another storage key, ${screen}`,
          `something in the session storage, ${screen}`,
          "a body that the call may not have, creation",
          "a body that the call may not have, language save",
          "a query or a fragment in an address, reading",
          "a request that the policy blocked, img-src",
          "a console line of the app, warning",
          "an uncaught error, page",
          "a websocket, page",
          "a feature of the browser that the app may not use, built file",
          "the word solution, built file",
          "the word solution, levels: answer",
          "an ID, a call of the history",
          "an ID, creation: answer",
          "an ID, language save: request body",
          "an ID, page write, attribute",
          "an ID, reading: address",
          "an ID, reading: header another header",
          `an ID, ${screen}: history state`,
          `an ID, ${screen}: session storage, a value`,
          `an ID, ${screen}: title`,
          "an ID, uncaught error",
          "a recovery code, creation: request body",
          "a recovery code, storage write (local), a value",
          `the first 8 characters of an ID, ${screen}: local storage, a value`,
        ]),
      );
    } finally {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
      rmSync(folder, { recursive: true, force: true });
    }
  },
);

// The calls, pages and storage of the app with made-up values, for one player who is open. With
// "open" another player is open, and then the same ID and code are not where they may be.
async function useInTheirPlaces(
  page: Page,
  capture: Capture,
  context: BrowserContext,
  origin: string,
  open: Value,
): Promise<void> {
  await context.route(`**${players}`, (route) =>
    route.fulfill({
      status: 201,
      json: { player_id: madeId(), recovery_code: madeCode() },
    }),
  );
  await context.route(`**${me}`, (route) => route.fulfill({ json: {} }));
  await context.route(`**${recoverPath}`, (route) =>
    route.fulfill({ json: { player_id: madeId() } }),
  );
  await context.route(`**${newCode}`, (route) =>
    route.fulfill({ json: { recovery_code: madeCode() } }),
  );
  await context.route("**/api/v1/pathways/explorer/levels", (route) =>
    route.fulfill({ json: { pathway: "explorer", levels: [] } }),
  );
  await context.route("**/api/v1/levels/made-up-1", (route) => route.fulfill({ json: {} }));
  await page.goto(origin);
  capture.player(context, open);
  await page.evaluate(
    async ([id, code]) => {
      const post = (path: string, body: object, headers: Record<string, string> = {}) =>
        fetch(path, {
          method: "POST",
          headers: { "Content-Type": "application/json", ...headers },
          body: JSON.stringify(body),
        }).then((answer) => answer.text());
      const bearer = { Authorization: `Bearer ${id}` };
      // Before the creation and recovery, after which this device has been given the ID.
      await (await fetch("/api/v1/players/me", { headers: bearer })).text();
      await post("/api/v1/players", { language: "id" });
      await post("/api/v1/players/recover", { code });
      await (
        await fetch("/api/v1/players/me/recovery-code", { method: "POST", headers: bearer })
      ).text();
      await (await fetch("/api/v1/pathways/explorer/levels", { headers: bearer })).text();
      await (await fetch("/api/v1/levels/made-up-1", { headers: bearer })).text();
      window.localStorage.setItem("stepwise.profiles", JSON.stringify({ profiles: [{ id }] }));
      const places = [...code].map((character) => `<li>${character}</li>`).join("");
      (document.querySelector("main") as HTMLElement).innerHTML =
        `<ol translate="no">${places}</ol>`;
    },
    [madeId(), madeCode()] as const,
  );
  await capture.snapshot(page, "code-entry", "typed");
  await capture.snapshot(page, "code", "shown");
}

pageTest(
  "child safety: the search leaves a made-up ID and code alone in their own places, and finds them there for another player",
  async ({ browser, origin: own }) => {
    const theirs = await searchMadeUp(browser, own, (page, capture, context) =>
      useInTheirPlaces(page, capture, context, own, madeId),
    );
    expect(theirs.findings).toEqual([]);
    const places = [
      ["id", madeId, "header"],
      ["id", madeId, "answer of the creation"],
      ["id", madeId, "answer of the recovery"],
      ["id", madeId, "stored list"],
      ["code", madeCode, "answer of the creation"],
      ["code", madeCode, "answer of the new code"],
      ["code", madeCode, "request of the recovery"],
      ["code", madeCode, "code entry"],
      ["code", madeCode, "code screen"],
    ] as const;
    expect(places.filter(([kind, value, at]) => !theirs.isFound(kind, value, at))).toEqual([]);

    const notTheirs = await searchMadeUp(browser, own, (page, capture, context) =>
      useInTheirPlaces(page, capture, context, own, otherId),
    );
    expect(notTheirs.findings).toEqual(
      expect.arrayContaining([
        "a recovery code, screen code (shown): the places of a code",
        "an ID, level: header authorization",
        "an ID, levels: header authorization",
        "an ID, new code: header authorization",
        "an ID, reading: header authorization",
      ]),
    );
  },
);

pageTest(
  "child safety: the search takes the reading of one level for a call of the open player, finds a forbidden member in its answer, and takes a run and every other address of a level for another call",
  async ({ browser, origin }) => {
    const searched = await searchMadeUp(browser, origin, async (page, capture, context) => {
      await context.route("**/api/v1/levels/made-up-1", (route) =>
        route.fulfill({ json: { schema_version: 1, id: "made-up-1", solution: { blocks: [] } } }),
      );
      await context.route(/\/api\/v1\/(runs|levels|levels\/made-up-1\/more)$/, (route) =>
        route.fulfill({ json: {} }),
      );
      await page.goto(origin);
      capture.player(context, madeId);
      await page.evaluate(async (id) => {
        const bearer = { Authorization: `Bearer ${id}` };
        await (await fetch("/api/v1/levels/made-up-1", { headers: bearer })).text();
        await (await fetch("/api/v1/runs", { method: "POST", headers: bearer, body: "{}" })).text();
        await (await fetch("/api/v1/levels")).text();
        await (await fetch("/api/v1/levels/made-up-1/more")).text();
      }, madeId());
      await capture.snapshot(page, "made-up", "a level and a run");
    });
    expect(searched.findings).toEqual([
      "a body that the call may not have, another call",
      "an ID, another call: header authorization",
      "another call, changing",
      "another call, reading",
      "the word solution, level: answer",
    ]);
    // The reading of the level itself is a known call, which may carry the ID.
    expect(searched.isFound("id", madeId, "header")).toBe(true);
  },
);
