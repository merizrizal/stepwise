// What a test holds back to make an answer come late or a call wait: an answer of the real server,
// a lock of the app in another tab, and the time of the page. And how it learns that the app has
// read such an answer.

import { type BrowserContext, expect, type Page } from "@playwright/test";
import type { MadeProfile } from "./profiles.ts";
import { holdLock } from "./two-pages.ts";

export interface Held {
  // How many answers are kept back now.
  count(): number;
  // The bodies that the server gave. They can hold an ID or a code.
  readonly bodies: Record<string, unknown>[];
  release(): Promise<void>;
}

// The server answers this call at once, and the page gets the answer when the test says so. With an
// owner only the calls of that player are kept back.
export async function holdAnswers(
  page: Page,
  path: string,
  method: string,
  owner?: MadeProfile,
): Promise<Held> {
  let kept: (() => Promise<void>)[] = [];
  const bodies: Held["bodies"] = [];
  await page.route(`**${path}`, async (route) => {
    const request = route.request();
    const isOwn =
      owner === undefined ||
      (await request.headerValue("authorization")) === `Bearer ${owner.id()}`;
    if (request.method() !== method || !isOwn) {
      return route.fallback();
    }
    const response = await route.fetch();
    // The error of a body that is no JSON would show the beginning of it.
    bodies.push(await response.json().catch(() => ({})));
    kept.push(() => route.fulfill({ response }));
  });
  return {
    count: () => kept.length,
    bodies,
    async release() {
      const now = kept;
      kept = [];
      await Promise.all(now.map((go) => go()));
    },
  };
}

// From now on the card of this player gets no answer: a reading that runs as long as the test does,
// and that tells the app nothing about that player. The result tells how many readings wait so.
export async function silenceReadings(page: Page, owner: MadeProfile): Promise<() => number> {
  let waiting = 0;
  await page.route("**/api/v1/players/me", async (route) => {
    const request = route.request();
    const isOwn = (await request.headerValue("authorization")) === `Bearer ${owner.id()}`;
    if (request.method() !== "GET" || !isOwn) {
      await route.fallback();
    } else {
      waiting += 1;
    }
  });
  return () => waiting;
}

// Another tab of the same browser, which holds a lock as one that adds or writes would. It shows
// no app. The result gives the lock back.
export async function holdElsewhere(page: Page, name: string): Promise<() => Promise<void>> {
  const other = await page.context().newPage();
  await other.goto("/healthz");
  const release = await holdLock(other, name);
  await page.bringToFront();
  return release;
}

// Notes in the page each answer that the app has read to its end, by method, path and status. It is
// noted in a task of its own, so everything that the app does with it at once is done by then. To be
// called before the page is opened.
export async function watchAnswers(page: Page | BrowserContext): Promise<void> {
  await page.addInitScript(() => {
    const read: string[] = [];
    Reflect.set(window, "answersRead", read);
    const send = window.fetch;
    window.fetch = async (address, options) => {
      const response = await send(address, options);
      const text = response.text.bind(response);
      response.text = async () => {
        const body = await text();
        const { pathname } = new URL(response.url);
        setTimeout(() => read.push(`${options?.method ?? "GET"} ${pathname} ${response.status}`));
        return body;
      };
      return response;
    };
  });
}

// Ends when the app has read this many such answers, and no more of them.
export const untilRead = (page: Page, answer: string, times = 1): Promise<void> =>
  expect
    .poll(() =>
      page.evaluate(
        (wanted) =>
          (Reflect.get(window, "answersRead") as string[]).filter((one) => one === wanted).length,
        answer,
      ),
    )
    .toBe(times);
