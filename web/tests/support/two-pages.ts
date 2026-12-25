// Two pages of one browser context, as two tabs of one browser: they share the storage and the
// Web Locks, each is told by the "storage" event what the other one wrote, and a replaced clock
// moves both at once. With this a test also sees what the server gave these tabs, keeps its
// answers back, and holds a lock as another tab would.
//
// The IDs that pass here are real ones of temporary databases. Nothing here prints one. A test
// asks for a number or for yes or no.

import type { BrowserContext, Page, Route } from "@playwright/test";
import type { Pathway } from "../../src/keys.ts";
import { profilesKey } from "../../src/storage/format.ts";
import { writeLockName } from "../../src/storage/locks.ts";
import { openWithList, storedList } from "./profiles.ts";
import { expect } from "./server.ts";

export const lockModes = ["with locks", "without locks"] as const;
export type LockMode = (typeof lockModes)[number];

// Takes Web Locks away from every page of the context before it loads, as a browser without a
// secure context does (DA-19).
export async function hideLocks(context: BrowserContext): Promise<void> {
  await context.addInitScript(() => {
    Reflect.deleteProperty(Navigator.prototype, "locks");
  });
}

// Whether the page has anything of Web Locks.
export const hasLocks = (page: Page): Promise<boolean> =>
  page.evaluate(
    () => Reflect.has(navigator, "locks") || Reflect.get(navigator, "locks") !== undefined,
  );

export interface TwoPages {
  readonly one: Page;
  readonly other: Page;
}

export interface Opening {
  // The stored list with which both begin. Without one the storage is as it is.
  readonly list?: string;
  // Runs for each of the two before it is opened.
  readonly prepare?: (page: Page) => Promise<unknown>;
}

export async function openTwoPages(
  one: Page,
  mode: LockMode,
  { list, prepare }: Opening = {},
): Promise<TwoPages> {
  const context = one.context();
  if (mode === "without locks") {
    await hideLocks(context);
  }
  const other = await context.newPage();
  for (const page of [one, other]) {
    await prepare?.(page);
  }
  await (list === undefined ? one.goto("/") : openWithList(one, list));
  await other.goto("/");
  // Otherwise a test without locks could be one with them.
  for (const page of [one, other]) {
    expect(await hasLocks(page), "whether the page has Web Locks").toBe(mode === "with locks");
  }
  await one.bringToFront();
  return { one, other };
}

const players = "/api/v1/players";

// The calls that add, read and delete a player.
export type Call = "creation" | "recovery" | "reading" | "deletion";

function callOf(method: string, path: string): Call | undefined {
  if (method === "POST") {
    return path === players ? "creation" : path === `${players}/recover` ? "recovery" : undefined;
  }
  if (path !== `${players}/me`) {
    return undefined;
  }
  return method === "GET" ? "reading" : method === "DELETE" ? "deletion" : undefined;
}

export interface Only {
  // Only the answers for this page, and only those for this player.
  readonly page?: Page;
  readonly id?: () => string;
}

export interface ServerWatch {
  // The IDs that the server gave these pages, by a creation or a recovery, each once.
  returned(): string[];
  // The IDs whose deletion the server has confirmed to these pages.
  deleted(): string[];
  // From now on the answers to these calls are kept back, after the server has done the work.
  hold(calls: readonly Call[], only?: Only): void;
  // How many answers are kept back.
  held(): number;
  // Lets them all go to their pages in the same moment, and keeps no further one.
  release(): void;
}

// Looks at the calls of all pages of the context. To be called once, before the first call.
export async function watchServer(context: BrowserContext): Promise<ServerWatch> {
  const returned = new Set<string>();
  const deleted = new Set<string>();
  let kept: { readonly calls: readonly Call[]; readonly only: Only } | undefined;
  let waiting: (() => void)[] = [];

  async function answer(route: Route): Promise<void> {
    const request = route.request();
    const call = callOf(request.method(), new URL(request.url()).pathname);
    if (call === undefined) {
      return route.fallback();
    }
    const authorization = (await request.headerValue("authorization")) ?? "";
    const response = await route.fetch();
    if ((call === "creation" || call === "recovery") && response.ok()) {
      // The error of a body that is no JSON would show the beginning of it.
      const body = await response.json().catch(() => undefined);
      if (/^[0-9a-f]{32}$/.test(body?.player_id)) {
        returned.add(body.player_id);
      }
    }
    if (call === "deletion" && response.status() === 204) {
      deleted.add(authorization.replace("Bearer ", ""));
    }
    const { calls, only } = kept ?? { calls: [], only: {} };
    if (
      calls.includes(call) &&
      (only.page === undefined || request.frame().page() === only.page) &&
      (only.id === undefined || authorization === `Bearer ${only.id()}`)
    ) {
      await new Promise<void>((go) => waiting.push(go));
    }
    await route.fulfill({ response });
  }

  await context.route((url) => url.pathname.startsWith(players), answer);
  return {
    returned: () => [...returned],
    deleted: () => [...deleted],
    hold: (calls, only = {}) => {
      kept = { calls, only };
    },
    held: () => waiting.length,
    release() {
      kept = undefined;
      const now = waiting;
      waiting = [];
      for (const go of now) {
        go();
      }
    },
  };
}

// Holds a lock in this page, as another tab that is writing or adding would. The result gives
// it back.
export async function holdLock(page: Page, name: string): Promise<() => Promise<void>> {
  await page.evaluate(
    (lock) =>
      new Promise<void>((held) => {
        void navigator.locks.request(lock, () => {
          held();
          return new Promise<void>((release) => {
            Reflect.set(window, `release ${lock}`, release);
          });
        });
      }),
    name,
  );
  return () => page.evaluate((lock) => Reflect.get(window, `release ${lock}`)(), name);
}

// How many hold a lock of this name, and how many wait for it, in all pages of the origin.
export function lockState(page: Page, name: string): Promise<{ held: number; pending: number }> {
  return page.evaluate(async (lock) => {
    const { held = [], pending = [] } = await navigator.locks.query();
    const count = (all: LockInfo[]) => all.filter((one) => one.name === lock).length;
    return { held: count(held), pending: count(pending) };
  }, name);
}

// Ends when every write that had asked for the write lock before has had it. Without locks a
// write is done in the moment in which it is begun, so there is nothing to wait for.
export function afterWrites(page: Page): Promise<void> {
  return page.evaluate(async (lock) => {
    await navigator.locks?.request(lock, () => {});
  }, writeLockName);
}

// What differs between everything that the origin of the page keeps and these values of its
// local storage, as the names of the keys and of the other kinds of storage. None of them holds
// an ID, so the result can be given to expect(), and the values cannot be.
export async function differences(
  page: Page,
  kept: Readonly<Record<string, string>>,
): Promise<string[]> {
  const found = await page.evaluate(async () => ({
    local: Object.fromEntries(Object.entries(window.localStorage)),
    others: [
      ...(window.sessionStorage.length > 0 ? ["something in sessionStorage"] : []),
      ...(document.cookie === "" ? [] : ["a cookie"]),
      ...((await window.indexedDB.databases()).length > 0 ? ["a database"] : []),
      ...((await window.caches.keys()).length > 0 ? ["a cache"] : []),
    ],
  }));
  const keys = new Set([...Object.keys(kept), ...Object.keys(found.local)]);
  return [...[...keys].filter((key) => found.local[key] !== kept[key]).sort(), ...found.others];
}

export interface Stored {
  readonly id: string;
  readonly pathway?: Pathway;
}

// The entries of the stored list, in stored order. They hold IDs.
export async function storedEntries(page: Page): Promise<Stored[]> {
  const text = await storedList(page);
  let list: { profiles: Stored[] };
  try {
    list = JSON.parse(text ?? '{"profiles":[]}');
  } catch {
    // The error of the parser would show a piece of the text.
    throw new Error(`The value of ${profilesKey} is no JSON.`);
  }
  return list.profiles;
}

export const storedIds = async (page: Page): Promise<string[]> =>
  (await storedEntries(page)).map(({ id }) => id);
