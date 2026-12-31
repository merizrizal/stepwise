// A browser that keeps its page cache, the browser's Back button from the app to the page that was
// open before it, and whether a page came back out of that cache.
//
// Playwright starts Chrome without its page cache. A test that takes "cached" from here gets a page
// of a browser that is started with it. The test has to ask what the browser did: whether the page
// came back from the cache, told by the event that it got and by a value of its window that is still
// there or gone.

import type { Browser, Page } from "@playwright/test";
import { test as base, expect } from "./server.ts";
import { record } from "./test.ts";
import type { Visitor } from "./visit-screens.ts";

export const test = base.extend<{ cached: Visitor }, { cachingBrowser: Browser }>({
  // The browser of the configuration, but with its page cache.
  cachingBrowser: [
    async ({ playwright, launchOptions, channel }, use) => {
      const browser = await playwright.chromium.launch({
        ...launchOptions,
        ...(channel === undefined ? {} : { channel }),
        ignoreDefaultArgs: ["--disable-back-forward-cache"],
      });
      await use(browser);
      await browser.close();
    },
    { scope: "worker" },
  ],
  cached: async ({ cachingBrowser, server }, use) => {
    const context = await cachingBrowser.newContext({ baseURL: server.origin });
    const recorder = await record(context, server.origin);
    const page = await context.newPage();
    await use({ page, recorder });
    // What the pages have to report comes first.
    const findings = await recorder.findings();
    await Promise.all(context.pages().map((one) => one.goto("about:blank")));
    await context.close();
    expect(findings, "what no page may do").toEqual([]);
  },
});

// What the browser said at the last showing of the page: whether it came out of the page cache. To
// be called before the page is opened.
export async function watchShowing(page: Page): Promise<void> {
  await page.addInitScript(() => {
    window.addEventListener("pageshow", (event) =>
      Reflect.set(window, "persisted", event.persisted),
    );
  });
}

// The browser's Back button, from the app to the page that was open before it. The calls of
// Playwright for going back and forth do not end for a page that comes out of the cache, so the
// page is asked to move. It does so in a task of its own, so that the call ends before it is gone.
// The task is that of a message, which also comes while a test holds the clock of the page.
export async function leaveByBack(page: Page): Promise<void> {
  await page.evaluate(() => {
    Reflect.set(window, "kept", true);
    const task = new MessageChannel();
    task.port1.onmessage = () => window.history.back();
    task.port2.postMessage(null);
  });
  await page.waitForFunction(() => window.location.pathname === "/healthz");
}

export async function comeBack(page: Page): Promise<void> {
  await page.evaluate(() => {
    const task = new MessageChannel();
    task.port1.onmessage = () => window.history.forward();
    task.port2.postMessage(null);
  });
  await page.waitForFunction(() => window.location.pathname === "/");
}

// Whether the page came out of the cache, by both witnesses.
export const shownAgain = (page: Page) =>
  page.evaluate(() => ({
    persisted: Reflect.get(window, "persisted"),
    windowKept: Reflect.get(window, "kept") === true,
  }));
