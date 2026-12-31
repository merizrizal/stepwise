// What a test holds back to make an answer come late or a call wait: an answer of the real server,
// a call that has not reached it yet, a lock of the app in another tab, and the time of the page. And
// how it learns that the app has read such an answer, or has been told that there is none.

import { type BrowserContext, expect, type Page, type Route } from "@playwright/test";
import type { MadeProfile } from "./profiles.ts";
import { holdLock } from "./two-pages.ts";

export interface Held {
  // How many answers are kept back now.
  count(): number;
  // The bodies that the server gave. They can hold an ID or a code.
  readonly bodies: Record<string, unknown>[];
  release(): Promise<void>;
  // In place of release(): the answers never reach the page, whose calls end without one. What the
  // server has done for them stays done.
  lose(): Promise<void>;
}

// Which calls of this path are taken: those with this method, with an owner only those of that
// player, and with a number of times only so many.
interface Which {
  readonly owner?: MadeProfile | undefined;
  readonly times?: number;
}

// The number is counted here, and the route stays. Playwright's own "times" takes the route away,
// and when the last answer of the page is then given, it stops intercepting: every call that is
// still held would go on by itself.
async function takeCalls(
  page: Page,
  path: string,
  method: string,
  { owner, times = Number.POSITIVE_INFINITY }: Which,
  take: (route: Route) => Promise<void> | void,
): Promise<void> {
  let taken = 0;
  await page.route(`**${path}`, async (route) => {
    const request = route.request();
    const isOwn =
      owner === undefined ||
      (await request.headerValue("authorization")) === `Bearer ${owner.id()}`;
    if (request.method() !== method || !isOwn || taken >= times) {
      return route.fallback();
    }
    taken += 1;
    await take(route);
  });
}

// The server answers this call at once, and the page gets the answer when the test says so.
export async function holdAnswers(
  page: Page,
  path: string,
  method: string,
  owner?: MadeProfile,
  times = Number.POSITIVE_INFINITY,
): Promise<Held> {
  let kept: { readonly give: () => Promise<void>; readonly drop: () => Promise<void> }[] = [];
  const bodies: Held["bodies"] = [];
  await takeCalls(page, path, method, { owner, times }, async (route) => {
    const response = await route.fetch();
    // The error of a body that is no JSON would show the beginning of it.
    bodies.push(await response.json().catch(() => ({})));
    kept.push({
      give: () => route.fulfill({ response }),
      drop: () => route.abort("connectionreset"),
    });
  });
  const letGo = async (end: "give" | "drop") => {
    const now = kept;
    kept = [];
    await Promise.all(now.map((one) => one[end]()));
  };
  return {
    count: () => kept.length,
    bodies,
    release: () => letGo("give"),
    lose: () => letGo("drop"),
  };
}

// The call waits before it reaches the server, which does its work only when the test lets it go. So
// the server answers by what is true then, and nothing has happened before.
export async function holdCalls(
  page: Page,
  path: string,
  method: string,
  which: Which = {},
): Promise<Pick<Held, "count" | "release">> {
  let kept: Route[] = [];
  await takeCalls(page, path, method, which, (route) => {
    kept.push(route);
  });
  return {
    count: () => kept.length,
    async release() {
      const now = kept;
      kept = [];
      await Promise.all(now.map(async (route) => route.fulfill({ response: await route.fetch() })));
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

// Notes in the page each answer that the app has read to its end, by method, path and status, and
// each call that ended without one, by method, path and "lost". It is noted in a task of its own, so
// everything that the app does with it at once is done by then. To be called before the page is
// opened.
export async function watchAnswers(page: Page | BrowserContext): Promise<void> {
  await page.addInitScript(() => {
    const read: string[] = [];
    Reflect.set(window, "answersRead", read);
    const send = window.fetch;
    window.fetch = async (address, options) => {
      let response: Response;
      try {
        response = await send(address, options);
      } catch (error) {
        const asked = address instanceof Request ? address.url : address;
        const { pathname } = new URL(asked, window.location.href);
        // The task of a message, which also comes while a test holds the clock of the page. The
        // app is told of the failure before it.
        const task = new MessageChannel();
        task.port1.onmessage = () => read.push(`${options?.method ?? "GET"} ${pathname} lost`);
        task.port2.postMessage(null);
        throw error;
      }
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

// How many such answers the app has read by now.
export const answersRead = (page: Page, answer: string): Promise<number> =>
  page.evaluate(
    (wanted) =>
      (Reflect.get(window, "answersRead") as string[]).filter((one) => one === wanted).length,
    answer,
  );

// Ends when the app has read this many such answers, and no more of them.
export const untilRead = (page: Page, answer: string, times = 1): Promise<void> =>
  expect.poll(() => answersRead(page, answer)).toBe(times);
