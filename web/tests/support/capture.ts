// What a browser session lets anybody see who looks at its traffic, its console, its pages and its
// storage, and the one search through all of it (WR-C2, WR-A7 to WR-A9, INV-2, INV-4, INV-5).
//
// The IDs and codes of a session are real ones of temporary databases. Everything stays in memory,
// and nothing here prints or saves any of it. A finding names the kind of value and the place,
// never the value: every word of it is a word of this file or of the test.
//
// Not seen: what Chrome sends by itself and a request for /favicon.ico, which Playwright hides;
// text that a style, a picture or a canvas draws, and the inside of a shadow tree; the clipboard;
// and a value that is encoded, turned round or cut into pieces. Marks and spaces between the
// characters of a value are seen through, except in the raw page source.
//
// Beside the IDs and codes it looks at the form of what is sent, answered and kept: a run has the
// members of a run and no other, the answers of a level and of a run have those of the API, the
// stored list has those of its format, the page keeps one address and no state in the history, and
// it writes to no other key of the storage, also not for a moment.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import type { BrowserContext, ConsoleMessage, Page, Request } from "@playwright/test";
import type { ScreenName } from "../../src/app/navigation.ts";
import { profilesKey } from "../../src/storage/format.ts";
import { languageKey } from "../../src/storage/language.ts";

// "made-up" is a page that a test has put together.
export type Screen = ScreenName | "made-up";

// Where an ID or a code may be (ADR 0004 §3.8). An ID: in the header of the calls of its own player,
// in the answer of the creation or recovery that gave it, and in the stored list. A code: in the
// answer of the creation or new code that gave it, in the request of a recovery, and on the two
// screens that show it.
export type AllowedPlace =
  | "header"
  | "answer of the creation"
  | "answer of the recovery"
  | "answer of the new code"
  | "request of the recovery"
  | "stored list"
  | "code screen"
  | "code entry";

type Kind = "id" | "code";

type Value = () => string;

export interface Searched {
  // One line for each kind of value and place, sorted.
  readonly findings: readonly string[];
  // Whether the value was found in this place, where it may be.
  isFound(kind: Kind, value: Value, place: AllowedPlace): boolean;
  // The screens of which a page was taken.
  readonly screens: readonly Screen[];
  readonly numbers: Readonly<Record<string, number>>;
  // Chrome's own lines for requests that failed, with how often each one came. They hold no address.
  readonly browserLines: Readonly<Record<string, number>>;
}

export interface Capture {
  // Listens to everything that the pages of a context do from now on. Call it before the first page.
  watch(context: BrowserContext): Promise<void>;
  // A value that the search looks for everywhere, also when the browser never got it. A code can
  // have the player whose it is.
  secret(kind: Kind, value: Value, owner?: Value): void;
  // Who is open now, on the device of this context, and whose players it has stored. A call for
  // another player than the open one is a finding. A card may be read for each stored player, and
  // for each one that an earlier creation or recovery on this device gave.
  player(context: BrowserContext, open: Value | undefined, stored?: readonly Value[]): void;
  // A stored list that a test itself puts into the storage in another form on purpose, as a damaged
  // or a newer one. This very text is no finding where the list or a copy of it stands.
  storedByTest(text: string): void;
  // Looks at the page as it is now. held: a call that the test holds on purpose, which this picture
  // does not wait for. The search waits for it all the same.
  snapshot(page: Page, screen: Screen, state: string, held?: HeldCall): Promise<void>;
  // Waits until what the pages have written and sent has arrived here, for 5 s at most for each
  // part. Call it before a page is closed.
  settle(): Promise<void>;
  // The built files, which are searched as well.
  readBuild(directory: string): void;
  // Searches everything that was recorded for every value, and reports what may not be there.
  search(): Promise<Searched>;
  // How many requests of a context were recorded.
  countRequests(context: BrowserContext): number;
}

const bindingName = "captureWrite";
const backupKey = new RegExp(`^${profilesKey.replace(".", "\\.")}\\.backup\\.[1-9][0-9]*$`);
const listKey = (key: string) => key === profilesKey || backupKey.test(key);
const idForm = /Bearer ([0-9a-f]{32})/;
const forbiddenWord = /solution/i;
// Features of a browser for voice, camera, sharing, tracking and places, none of which the app uses.
const forbiddenFeatures =
  /getUserMedia|SpeechRecognition|mediaDevices|geolocation|sendBeacon|navigator\.share/;
// What Chrome itself writes for a request that failed. It has no address in its text.
const browserLine =
  /^Failed to load resource: (the server responded with a status of \d{3}(?: \([A-Za-z ]+\))?|net::ERR_[A-Z_]+)$/;
// Headers whose names may be written into a finding.
const knownHeaders = new Set([
  "accept",
  "accept-encoding",
  "accept-language",
  "authorization",
  "cache-control",
  "connection",
  "content-encoding",
  "content-length",
  "content-security-policy",
  "content-type",
  "cookie",
  "date",
  "etag",
  "host",
  "if-modified-since",
  "if-none-match",
  "keep-alive",
  "last-modified",
  "origin",
  "pragma",
  "referer",
  "retry-after",
  "sec-ch-ua",
  "sec-ch-ua-mobile",
  "sec-ch-ua-platform",
  "sec-fetch-dest",
  "sec-fetch-mode",
  "sec-fetch-site",
  "sec-fetch-user",
  "set-cookie",
  "transfer-encoding",
  "upgrade-insecure-requests",
  "user-agent",
  "vary",
  "x-content-type-options",
]);

// The calls of the API and the files of the app, as ADR 0004 §3.9 and task §2 list them.
const calls = [
  ["GET", /^\/$/, "page"],
  ["GET", /^\/assets\/[A-Za-z0-9._-]+$/, "asset"],
  ["GET", /^\/healthz$/, "health"],
  ["POST", /^\/api\/v1\/players$/, "creation"],
  ["POST", /^\/api\/v1\/players\/recover$/, "recovery"],
  ["GET", /^\/api\/v1\/players\/me$/, "reading"],
  ["PATCH", /^\/api\/v1\/players\/me$/, "language save"],
  ["DELETE", /^\/api\/v1\/players\/me$/, "deletion"],
  ["POST", /^\/api\/v1\/players\/me\/recovery-code$/, "new code"],
  ["GET", /^\/api\/v1\/pathways\/(explorer|builder)\/levels$/, "levels"],
  // One level, by an ID of the form that the import allows.
  ["GET", /^\/api\/v1\/levels\/[a-z0-9]+(-[a-z0-9]+)*$/, "level"],
  ["POST", /^\/api\/v1\/runs$/, "run"],
] as const;
type Call = (typeof calls)[number][2] | "another call";
// Those that carry the ID of a player, the reading of a card apart.
const openCalls: readonly Call[] = [
  "language save",
  "deletion",
  "new code",
  "levels",
  "level",
  "run",
];
const apiCalls: readonly Call[] = ["creation", "recovery", "reading", "health", ...openCalls];
// The calls that a test may hold while it takes a picture.
export type HeldCall = "level" | "levels" | "run";

// What an answer may hold: a value of a kind, a list, or an object with these members and no other.
// A member may be missing, because the reader of the app judges that.
type Shape =
  "number" | "string" | "boolean" | readonly [Shape] | { readonly [member: string]: Shape };

const cellShape = { x: "number", y: "number" } as const;
// As internal/rules/client.go and result.go write a level and a run.
const answerShapes = {
  level: {
    schema_version: "number",
    id: "string",
    version: "number",
    pathway: "string",
    grid: { width: "number", height: "number" },
    walls: [cellShape],
    start: { x: "number", y: "number", direction: "string" },
    goal: cellShape,
    allowed_blocks: ["string"],
    nesting_allowed: "boolean",
    max_blocks: "number",
    star_target: "number",
  },
  run: {
    outcome: "string",
    star: "boolean",
    block_count: "number",
    steps: [
      {
        step: "number",
        block: ["number"],
        event: "string",
        position: cellShape,
        direction: "string",
      },
    ],
  },
} as const satisfies Record<string, Shape>;
// A refusal, as internal/api/respond.go writes it.
const refusalShape: Shape = {
  error: { code: "string", limit: "string", details: [{ code: "string", path: "string" }] },
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function fits(value: unknown, shape: Shape): boolean {
  if (typeof shape === "string") {
    return typeof value === shape;
  }
  if (Array.isArray(shape)) {
    return Array.isArray(value) && value.every((one) => fits(one, shape[0]));
  }
  const members = shape as Record<string, Shape>;
  return (
    isObject(value) &&
    Object.entries(value).every(
      ([name, one]) => Object.hasOwn(members, name) && fits(one, members[name] as Shape),
    )
  );
}

// The value of a text that is what the value gives when it is written again. So a member that
// stands twice, of which reading keeps one only, gives nothing.
function plainJson(text: string): unknown {
  try {
    const value: unknown = JSON.parse(text);
    return JSON.stringify(value) === text ? value : undefined;
  } catch {
    return undefined;
  }
}

// Whether the value is an object with just these members.
const hasJust = (value: unknown, ...names: readonly string[]): value is Record<string, unknown> =>
  isObject(value) &&
  Object.keys(value).length === names.length &&
  names.every((name) => Object.hasOwn(value, name));

const isWholeIn = (value: unknown, least: number, most: number) =>
  Number.isSafeInteger(value) && (value as number) >= least && (value as number) <= most;

// The blocks of a program, each with the members of its kind, at most two repeats inside each
// other (FR-07). repeats: how many stand around this list.
const isBlocks = (value: unknown, repeats: number): boolean =>
  Array.isArray(value) &&
  value.every((block) =>
    hasJust(block, "type")
      ? ["move", "turn_left", "turn_right"].includes(block.type as string)
      : hasJust(block, "type", "count", "body") &&
        block.type === "repeat" &&
        isWholeIn(block.count, 2, 9) &&
        repeats < 2 &&
        isBlocks(block.body, repeats + 1),
  );

// The body of a run, member by member.
function isRunBody(body: string): boolean {
  const run = plainJson(body);
  return (
    hasJust(run, "level_id", "level_version", "program") &&
    typeof run.level_id === "string" &&
    /^[a-z0-9]+(-[a-z0-9]+)*$/.test(run.level_id) &&
    isWholeIn(run.level_version, 1, Number.MAX_SAFE_INTEGER) &&
    hasJust(run.program, "blocks") &&
    isBlocks(run.program.blocks, 0)
  );
}

// The stored list with the members of its format and no other (ADR 0004 §3.7).
function isStoredList(text: string): boolean {
  const list = plainJson(text);
  const hasOnly = (value: unknown, names: readonly string[]): value is Record<string, unknown> =>
    isObject(value) && Object.keys(value).every((name) => names.includes(name));
  const isOr = (value: unknown, is: (value: unknown) => boolean) =>
    value === undefined || is(value);
  return (
    hasOnly(list, ["version", "profiles"]) &&
    isOr(list.version, (version) => version === 1) &&
    isOr(
      list.profiles,
      (profiles) =>
        Array.isArray(profiles) &&
        profiles.every(
          (entry) =>
            hasOnly(entry, ["id", "mark", "pathway"]) &&
            isOr(entry.id, (id) => typeof id === "string" && /^[0-9a-f]{32}$/.test(id)) &&
            isOr(entry.mark, (mark) => isWholeIn(mark, 1, Number.MAX_SAFE_INTEGER)) &&
            isOr(entry.pathway, (one) => one === "explorer" || one === "builder"),
        ),
    )
  );
}

// The value with which the app tries the storage before it adds a player (web/src/storage).
const isTestValue = (key: string, value: string) =>
  key === "stepwise.test" && value === "-".repeat(200);

interface Sent {
  readonly order: number;
  readonly origin: string;
  readonly method: string;
  readonly url: string;
  readonly body: string | undefined;
  readonly headers: Record<string, string>;
  // The player who was open and the players of the device when the request was made.
  readonly open: string | undefined;
  readonly stored: readonly string[];
  readonly context: BrowserContext;
  status?: number;
  answerHeaders: readonly { name: string; value: string }[];
  answer?: string;
  hasFailed?: boolean;
  // Comes to an end when the answer was read, or the request failed.
  readonly ended: Promise<void>;
  readonly end: () => void;
}

interface Line {
  readonly type: string;
  readonly text: string;
  readonly at: string;
  values: string;
}

interface Write {
  // "attribute", "text", "markup", "history", "storage" or "blocked".
  readonly kind: string;
  readonly values: readonly string[];
}

interface Seen {
  readonly address: string;
  readonly title: string;
  // The page source, with the characters of code entry and of the code screen taken out.
  readonly source: string;
  readonly text: string;
  // Those characters, one after the other.
  readonly held: string;
  readonly attributes: readonly string[];
  readonly historyState: string;
  readonly windowName: string;
  readonly referrer: string;
  readonly local: readonly (readonly [string, string])[];
  readonly session: readonly (readonly [string, string])[];
  readonly cookie: string;
  readonly fields: number;
  readonly links: number;
  readonly forms: number;
  readonly frames: number;
  readonly elsewhere: number;
  readonly stores: number;
}

interface Taken extends Seen {
  readonly order: number;
  readonly screen: Screen;
  readonly state: string;
  readonly open: string | undefined;
  readonly navigation: readonly string[];
  readonly cookies: number;
  // Whether the history of the page has more entries than at its first picture.
  readonly hasGrown: boolean;
}

// Runs in each page before its first script. It reports what is written into the document, the
// history and the storage, so that a value that is there for a moment only is seen as well, and
// what the content policy has stopped.
function observePage(name: string): void {
  const report = (kind: string, values: string[]) => {
    void Reflect.get(window, name)(kind, values);
  };
  new MutationObserver((records) => {
    for (const record of records) {
      // The value before counts too: one that is taken away at once shows only there.
      if (record.type === "attributes") {
        const element = record.target as Element;
        const now = element.getAttribute(record.attributeName as string);
        report("attribute", [now ?? "", record.oldValue ?? ""]);
      } else if (record.type === "characterData") {
        report("text", [(record.target as CharacterData).data, record.oldValue ?? ""]);
      }
      for (const node of record.addedNodes) {
        if (node instanceof Element) {
          report("markup", [node.outerHTML]);
        } else {
          report("text", [node.textContent ?? ""]);
        }
      }
    }
  }).observe(document, {
    subtree: true,
    childList: true,
    characterData: true,
    characterDataOldValue: true,
    attributes: true,
    attributeOldValue: true,
  });

  for (const method of ["pushState", "replaceState"] as const) {
    const kept = History.prototype[method];
    History.prototype[method] = function (this: History, ...given) {
      report("history", [JSON.stringify(given[0]) ?? "", String(given[2] ?? "")]);
      return Reflect.apply(kept, this, given);
    };
  }
  const keep = Storage.prototype.setItem;
  Storage.prototype.setItem = function (this: Storage, key: string, value: string) {
    keep.call(this, key, value);
    report("storage", [this === window.localStorage ? "local" : "session", key, String(value)]);
  };
  window.addEventListener(
    "securitypolicyviolation",
    (event) => report("blocked", [event.effectiveDirective]),
    true,
  );
}

// Reads what the page holds now. It runs in the page.
async function lookAtPage(): Promise<Seen> {
  const root = document.documentElement.cloneNode(true) as HTMLElement;
  const places = [...root.querySelectorAll('main ol[translate="no"] > li')];
  const held = places.map((one) => one.textContent ?? "").join("");
  for (const one of places) {
    one.textContent = "";
  }
  const elements = [...document.querySelectorAll("*")];
  const count = (selector: string) => document.querySelectorAll(selector).length;
  const addressAttributes = ["href", "src", "srcset", "action", "formaction", "poster", "data"];
  const isElsewhere = (address: string) => {
    try {
      return new URL(address, window.location.href).origin !== window.location.origin;
    } catch {
      return true;
    }
  };
  const elsewhere = elements.flatMap((element) =>
    [...element.attributes].flatMap(({ name, value }) => {
      if (name === "xmlns" || name.startsWith("xmlns:")) {
        return [];
      }
      const addresses = addressAttributes.includes(name)
        ? [value]
        : (value.match(/[a-z][a-z0-9+.-]*:\/\/[^\s"'()]*/gi) ?? []);
      return addresses.filter(isElsewhere);
    }),
  ).length;
  const isEditable = (element: Element) =>
    element instanceof HTMLElement && element.isContentEditable;
  return {
    address: window.location.href,
    title: document.title,
    source: root.outerHTML,
    text: root.textContent ?? "",
    held,
    attributes: elements.flatMap((element) => [...element.attributes].map(({ value }) => value)),
    historyState: JSON.stringify(window.history.state) ?? "",
    windowName: window.name,
    referrer: document.referrer,
    local: Object.entries(window.localStorage),
    session: Object.entries(window.sessionStorage),
    cookie: document.cookie,
    fields:
      count("input, textarea, select, [contenteditable]:not([contenteditable='false'])") +
      elements.filter(isEditable).length +
      (document.designMode === "on" ? 1 : 0),
    links: count("a[href], area[href]"),
    forms: count("form"),
    frames: count("iframe, frame, object, embed, portal, video, audio"),
    elsewhere,
    stores:
      (await window.indexedDB.databases()).length +
      (await window.caches.keys()).length +
      (await window.navigator.serviceWorker.getRegistrations()).length,
  };
}

// The work ends after a time also when it never comes to an end, and fails as no value.
const within = <T>(work: Promise<T>): Promise<T | undefined> =>
  Promise.race([work.catch(() => undefined), delay(5000, undefined, { ref: false })]);

// Waits for a turn of the page, after which what it reported before has arrived.
const turnOf = (page: Page) =>
  within(page.evaluate(() => new Promise<void>((resolve) => setTimeout(resolve))));

function jsonOf(text: string | undefined): Record<string, unknown> | undefined {
  try {
    const value: unknown = JSON.parse(text ?? "");
    return typeof value === "object" && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}

const loosened = (text: string) => text.toLowerCase().replace(/[^0-9a-z]/g, "");

interface Secret {
  readonly kind: Kind;
  readonly value: string;
  owner?: string;
}

// One text of the recorded session.
interface Spot {
  readonly name: string;
  readonly text: string;
  // Whether spaces and marks between the characters of a value are left out as well.
  readonly isLoose: boolean;
  // The allowed place, when this value may stand here.
  readonly allows?: (secret: Secret) => AllowedPlace | undefined;
}

export function startCapture(origin: string): Capture {
  let order = 0;
  let sockets = 0;
  const devices = new Map<BrowserContext, { open?: string; stored: string[] }>();
  const requests = new Map<Request, Sent>();
  const lines: Line[] = [];
  const errors: string[] = [];
  const writes: Write[] = [];
  const addresses: string[] = [];
  const screens: Taken[] = [];
  const built: { file: string; text: string }[] = [];
  const known: Secret[] = [];
  const byTest = new Set<string>();
  const firstEntries = new WeakMap<Page, number>();
  const pending: Promise<unknown>[] = [];

  const deviceOf = (context: BrowserContext) => {
    const device = devices.get(context);
    if (device === undefined) {
      throw new Error("The context is not watched.");
    }
    return device;
  };

  function note(request: Request, context: BrowserContext): void {
    const device = deviceOf(context);
    let end = () => {};
    const ended = new Promise<void>((resolve) => {
      end = resolve;
    });
    const one: Sent = {
      order: ++order,
      origin,
      method: request.method(),
      url: request.url(),
      body: request.postData() ?? undefined,
      headers: { ...request.headers() },
      open: device.open,
      stored: [...device.stored],
      context,
      answerHeaders: [],
      ended,
      end,
    };
    requests.set(request, one);
    // All headers, the ones that the browser adds itself included.
    pending.push(
      within(request.allHeaders()).then((all) => {
        Object.assign(one.headers, all);
      }),
    );
  }

  async function finish(request: Request): Promise<void> {
    const one = requests.get(request);
    const response = await request.response();
    if (one === undefined || response === null) {
      return;
    }
    one.status = response.status();
    one.answerHeaders = await response.headersArray();
    one.answer = (await response.body()).toString("utf8");
  }

  function hear(message: ConsoleMessage): void {
    const line: Line = {
      type: message.type(),
      text: message.text(),
      at: message.location().url,
      values: "",
    };
    lines.push(line);
    pending.push(
      within(Promise.all(message.args().map((arg) => arg.jsonValue()))).then((values) => {
        line.values = JSON.stringify(values) ?? "";
      }),
    );
  }

  function listenTo(page: Page): void {
    page.on("websocket", () => {
      sockets += 1;
    });
    page.on("framenavigated", (frame) => addresses.push(frame.url()));
  }

  function callOf(one: Sent): Call {
    const { pathname } = new URL(one.url);
    const found = calls.find(([method, path]) => method === one.method && path.test(pathname));
    return found?.[2] ?? "another call";
  }

  const bearerOf = (one: Sent) => idForm.exec(one.headers.authorization ?? "")?.[1];

  // Every ID and code of the session: those that the test names, and those that the traffic shows.
  function secretsOf(sent: readonly Sent[]): Secret[] {
    const all = new Map<string, Secret>();
    const add = (kind: Kind, value: unknown, owner?: unknown) => {
      if (typeof value !== "string" || value === "") {
        return;
      }
      const key = `${kind} ${value.toLowerCase()}`;
      const secret = all.get(key) ?? { kind, value };
      if (typeof owner === "string") {
        secret.owner = owner;
      }
      all.set(key, secret);
    };
    for (const one of known) {
      add(one.kind, one.value, one.owner);
    }
    for (const one of sent) {
      const call = callOf(one);
      const answer = jsonOf(one.answer);
      add("id", bearerOf(one));
      if (call === "creation" || call === "recovery") {
        add("id", answer?.player_id);
      }
      if (call === "creation") {
        add("code", answer?.recovery_code, answer?.player_id);
      } else if (call === "new code") {
        add("code", answer?.recovery_code, bearerOf(one));
      } else if (call === "recovery") {
        add("code", jsonOf(one.body)?.code);
      }
    }
    return [...all.values()];
  }

  // The answer holds the value once, as the member that gives it.
  function isMember(answer: string | undefined, member: string, value: string): boolean {
    const { [member]: found, ...rest } = jsonOf(answer) ?? {};
    return found === value && !loosened(JSON.stringify(rest)).includes(loosened(value));
  }

  // Whether an earlier creation or recovery on this device gave the ID. It can be in memory only.
  const wasGiven = (id: string, before: Sent, sent: readonly Sent[]) =>
    sent.some(
      (each) =>
        each.context === before.context &&
        each.order < before.order &&
        (callOf(each) === "creation" || callOf(each) === "recovery") &&
        jsonOf(each.answer)?.player_id === id,
    );

  function spotsOfRequest(one: Sent, secrets: readonly Secret[], sent: readonly Sent[]): Spot[] {
    const call = callOf(one);
    const spots: Spot[] = [{ name: `${call}: address`, text: one.url, isLoose: true }];
    for (const [header, value] of Object.entries(one.headers)) {
      const name = knownHeaders.has(header) ? header : "another header";
      spots.push({
        name: `${call}: header ${name}`,
        text: `${header}: ${value}`,
        isLoose: true,
        allows: (secret) => {
          const isOwn =
            call === "reading"
              ? one.stored.includes(secret.value) || wasGiven(secret.value, one, sent)
              : openCalls.includes(call) && one.open === secret.value;
          return secret.kind === "id" &&
            header === "authorization" &&
            value === `Bearer ${secret.value}` &&
            isOwn
            ? "header"
            : undefined;
        },
      });
    }
    if (one.body !== undefined) {
      spots.push({
        name: `${call}: request body`,
        text: one.body,
        isLoose: true,
        allows: (secret) =>
          secret.kind === "code" &&
          call === "recovery" &&
          one.body === JSON.stringify({ code: secret.value })
            ? "request of the recovery"
            : undefined,
      });
    }
    for (const { name, value } of one.answerHeaders) {
      const header = knownHeaders.has(name.toLowerCase()) ? name.toLowerCase() : "another header";
      spots.push({
        name: `${call}: answer header ${header}`,
        text: `${name}: ${value}`,
        isLoose: true,
      });
    }
    if (one.answer !== undefined) {
      const sentCode = jsonOf(one.body)?.code;
      const owner = secrets.find((secret) => secret.kind === "code" && secret.value === sentCode);
      spots.push({
        name: `${call}: answer`,
        text: one.answer,
        // The files of the app are long, and loosened they would hold words that they do not.
        isLoose: apiCalls.includes(call),
        allows: ({ kind, value }) => {
          if (one.status !== 200 && one.status !== 201) {
            return undefined;
          }
          const member = kind === "id" ? "player_id" : "recovery_code";
          if (!isMember(one.answer, member, value)) {
            return undefined;
          }
          if (call === "creation") {
            return "answer of the creation";
          }
          if (kind === "id") {
            // The ID of the player whose code was sent, as far as this is known.
            const isOwn = owner?.owner === undefined || owner.owner === value;
            return call === "recovery" && isOwn ? "answer of the recovery" : undefined;
          }
          return call === "new code" ? "answer of the new code" : undefined;
        },
      });
    }
    return spots;
  }

  function spotsOfScreen(one: Taken, sent: readonly Sent[]): Spot[] {
    const where = `screen ${one.screen} (${one.state})`;
    const loose = (name: string, texts: readonly string[]): Spot[] =>
      texts.map((text) => ({ name: `${where}: ${name}`, text, isLoose: true }));
    // The code of the newest answer before this page was taken, for the player who was open.
    const newest = sent
      .filter((each) => callOf(each) === "new code" && each.order < one.order)
      .filter((each) => bearerOf(each) === one.open)
      .map((each) => jsonOf(each.answer)?.recovery_code)
      .filter((code) => code !== undefined)
      .at(-1);
    const stored = (area: string, entries: Seen["local"]): Spot[] =>
      entries.flatMap(([key, value]) => [
        { name: `${where}: ${area} storage, a key`, text: key, isLoose: true },
        {
          name: `${where}: ${area} storage, a value`,
          text: value,
          isLoose: true,
          allows: (secret: Secret) =>
            area === "local" && listKey(key) && secret.kind === "id" ? "stored list" : undefined,
        },
      ]);
    return [
      ...loose("address", [one.address]),
      ...loose("title", [one.title]),
      { name: `${where}: page source`, text: one.source, isLoose: false },
      ...loose("page text", [one.text]),
      ...loose("attribute", one.attributes),
      ...loose("history state", [one.historyState]),
      ...loose("window name", [one.windowName]),
      ...loose("referrer", [one.referrer]),
      ...loose("navigation history", one.navigation),
      ...loose("cookie", [one.cookie]),
      {
        name: `${where}: the places of a code`,
        text: one.held,
        isLoose: true,
        allows: (secret) => {
          if (secret.kind !== "code") {
            return undefined;
          }
          if (one.screen === "code-entry") {
            return "code entry";
          }
          return one.screen === "code" && secret.value === newest ? "code screen" : undefined;
        },
      },
      ...stored("local", one.local),
      ...stored("session", one.session),
    ];
  }

  function spotsOfWrite({ kind, values }: Write): Spot[] {
    if (kind === "storage") {
      const [area = "", key = "", value = ""] = values;
      return [
        { name: `storage write (${area}), a key`, text: key, isLoose: true },
        {
          name: `storage write (${area}), a value`,
          text: value,
          isLoose: true,
          allows: (secret) =>
            area === "local" && listKey(key) && secret.kind === "id" ? "stored list" : undefined,
        },
      ];
    }
    const name = kind === "history" ? "a call of the history" : `page write, ${kind}`;
    // Markup has the characters of a code in elements of their own.
    return values.map((text) => ({ name, text, isLoose: kind !== "markup" }));
  }

  function spotsOf(secrets: readonly Secret[], sent: readonly Sent[]): Spot[] {
    return [
      ...sent.flatMap((one) => spotsOfRequest(one, secrets, sent)),
      ...lines.flatMap(({ text, at, values }) => [
        { name: "console line: text", text, isLoose: true },
        { name: "console line: place", text: at, isLoose: true },
        { name: "console line: values", text: values, isLoose: true },
      ]),
      ...errors.map((text) => ({ name: "uncaught error", text, isLoose: true })),
      ...addresses.map((text) => ({ name: "address of a page", text, isLoose: true })),
      ...writes.flatMap(spotsOfWrite),
      ...screens.flatMap((one) => spotsOfScreen(one, sent)),
      ...built.map(({ text }) => ({ name: "built file", text, isLoose: false })),
    ];
  }

  // What may not be anywhere, apart from IDs and codes.
  // Chrome's own line for a request that failed, and nothing else.
  const isBrowserLine = ({ type, text, at }: Line, failed: ReadonlySet<string>) =>
    type === "error" && browserLine.test(text) && failed.has(at);

  const failedAddresses = (sent: readonly Sent[]) =>
    new Set(sent.filter((one) => one.hasFailed || (one.status ?? 0) >= 400).map((one) => one.url));

  function otherFindings(sent: readonly Sent[], spots: readonly Spot[]): string[] {
    const found: string[] = [];
    const add = (kind: string, place: string) => found.push(`${kind}, ${place}`);
    for (const one of sent) {
      const call = callOf(one);
      const url = new URL(one.url);
      if (url.origin !== one.origin) {
        add("another origin", call);
      }
      if (call === "another call") {
        add("another call", one.method === "GET" ? "reading" : "changing");
      }
      if (url.search !== "" || url.hash !== "" || one.url.includes("?")) {
        add("a query or a fragment in an address", call);
      }
      if (one.headers.cookie !== undefined) {
        add("a cookie", `${call}: header cookie`);
      }
      if (one.answerHeaders.some(({ name }) => name.toLowerCase() === "set-cookie")) {
        add("a cookie", `${call}: answer header set-cookie`);
      }
      if ((call === "level" || call === "run") && one.answer) {
        const shape = one.status === 200 ? answerShapes[call] : refusalShape;
        // The server ends a refusal with a new line.
        const answer = plainJson(one.answer.trimEnd());
        if (answer === undefined || !fits(answer, shape)) {
          add("an answer that has not the form of the API", `${call}: answer`);
        }
      }
      const members = jsonOf(one.body) ?? {};
      const names = Object.keys(members);
      const onlyHas = (name: string, form: RegExp) =>
        names.length === 1 && names[0] === name && form.test(String(members[name]));
      const isLanguage = call === "creation" || call === "language save";
      const isAllowedBody = isLanguage
        ? onlyHas("language", /^(id|en)$/)
        : call === "recovery"
          ? onlyHas("code", /^[0-9A-HJKMNP-TV-Z]{6}$/)
          : call === "run"
            ? one.body !== undefined && isRunBody(one.body)
            : one.body === undefined;
      if (!isAllowedBody) {
        add("a body that the call may not have", call);
      }
      if (apiCalls.includes(call) && !one.hasFailed && one.answer === undefined) {
        add("an answer that was not read", call);
      }
    }
    const failed = failedAddresses(sent);
    for (const line of lines) {
      if (!isBrowserLine(line, failed)) {
        add("a console line of the app", line.type);
      }
    }
    if (errors.length > 0) {
      add("an uncaught error", "page");
    }
    if (sockets > 0) {
      add("a websocket", "page");
    }
    // What the storage holds, by a picture or by a write.
    const look = (area: string, key: string, value: string, where: string) => {
      if (area !== "local") {
        return;
      }
      if (listKey(key) && !byTest.has(value) && !isStoredList(value)) {
        add("another member or form in the stored list", where);
      }
      if (key === languageKey && value !== "id" && value !== "en") {
        add("another stored language", where);
      }
    };
    for (const { kind, values } of writes) {
      if (kind === "blocked") {
        add("a request that the policy blocked", values[0]?.replace(/[^a-z-]/g, "") ?? "");
      }
      if (kind === "history") {
        add("a call of the history", "page");
      }
      if (kind === "storage") {
        const [area = "", key = "", value = ""] = values;
        if (area !== "local") {
          add("a write to the session storage", "page");
        } else if (!listKey(key) && key !== languageKey && !isTestValue(key, value)) {
          add("a write to another storage key", "page");
        }
        look(area, key, value, "storage write");
      }
    }
    const isHome = (address: string) => address === `${origin}/`;
    if (addresses.some((address) => address !== "about:blank" && !isHome(address))) {
      add("another address", "page");
    }
    for (const one of screens) {
      const where = `screen ${one.screen} (${one.state})`;
      const counts = [
        ["a field or an editable element", one.fields],
        ["a link", one.links],
        ["a form", one.forms],
        ["a frame or an embedded thing", one.frames],
        ["an address to another origin", one.elsewhere],
        ["a database, a cache or a service worker", one.stores],
        ["a cookie", one.cookies + (one.cookie === "" ? 0 : 1)],
        ["something in the session storage", one.session.length],
        [
          "another storage key",
          one.local.filter(([key]) => !listKey(key) && key !== languageKey).length,
        ],
      ] as const;
      for (const [kind, number] of counts) {
        if (number > 0) {
          add(kind, where);
        }
      }
      for (const [key, value] of one.local) {
        look("local", key, value, where);
      }
      if (!isHome(one.address)) {
        add("another address", where);
      }
      if (one.historyState !== "null") {
        add("a state in the history", where);
      }
      if (one.hasGrown) {
        add("the history grew", where);
      }
    }
    for (const { name, text } of spots) {
      if (forbiddenWord.test(text)) {
        add("the word solution", name);
      }
    }
    for (const { text } of built) {
      if (forbiddenFeatures.test(text)) {
        add("a feature of the browser that the app may not use", "built file");
      }
    }
    return found;
  }

  async function settle(held?: HeldCall): Promise<void> {
    // The calls that still run first: their answers are lost when their page goes.
    const running = [...requests.values()].filter(
      (one) => apiCalls.includes(callOf(one)) && callOf(one) !== held,
    );
    await Promise.all(running.map((one) => within(one.ended)));
    for (const context of devices.keys()) {
      for (const page of context.pages()) {
        await turnOf(page);
      }
    }
    await Promise.all(pending);
  }

  return {
    async watch(context) {
      devices.set(context, { stored: [] });
      await context.exposeBinding(bindingName, (_source, kind: string, values: string[]) => {
        writes.push({ kind, values });
      });
      await context.addInitScript(observePage, bindingName);
      context.on("request", (request) => note(request, context));
      context.on("requestfinished", (request) => {
        pending.push(within(finish(request)).then(() => requests.get(request)?.end()));
      });
      context.on("requestfailed", (request) => {
        const one = requests.get(request);
        if (one !== undefined) {
          one.hasFailed = true;
          one.end();
        }
      });
      context.on("console", hear);
      context.on("weberror", (webError) => {
        const error = webError.error();
        errors.push(`${error.name}: ${error.message}\n${error.stack ?? ""}`);
      });
      context.pages().forEach(listenTo);
      context.on("page", listenTo);
    },

    secret(kind, value, owner) {
      known.push({ kind, value: value(), ...(owner === undefined ? {} : { owner: owner() }) });
    },

    player(context, open, stored = []) {
      const device = deviceOf(context);
      if (open === undefined) {
        delete device.open;
      } else {
        device.open = open();
      }
      device.stored = [...stored.map((one) => one()), ...(open === undefined ? [] : [open()])];
    },

    storedByTest(text) {
      byTest.add(text);
    },

    async snapshot(page, screen, state, held) {
      // After the answers have come, so that the page shows what they bring.
      await settle(held);
      const session = await page.context().newCDPSession(page);
      const { entries } = await session.send("Page.getNavigationHistory");
      await session.detach();
      const seen = await page.evaluate(lookAtPage);
      const first = firstEntries.get(page) ?? entries.length;
      firstEntries.set(page, first);
      screens.push({
        ...seen,
        order: ++order,
        screen,
        state,
        open: deviceOf(page.context()).open,
        navigation: entries.flatMap((one) => [one.url, one.userTypedURL, one.title]),
        cookies: (await page.context().cookies()).length,
        hasGrown: entries.length > first,
      });
    },

    settle: () => settle(),

    readBuild(directory) {
      for (const entry of readdirSync(directory, { recursive: true, withFileTypes: true })) {
        if (entry.isFile()) {
          const file = join(entry.parentPath, entry.name);
          built.push({ file, text: readFileSync(file, "utf8") });
        }
      }
    },

    async search() {
      await settle();
      const sent = [...requests.values()];
      const secrets = secretsOf(sent);
      const spots = spotsOf(secrets, sent);
      const findings = new Set<string>(otherFindings(sent, spots));
      const places = new Set<string>();
      const key = (kind: Kind, value: string, place: AllowedPlace) =>
        `${kind} ${value.toLowerCase()} ${place}`;
      for (const spot of spots) {
        if (spot.text === "") {
          continue;
        }
        const plain = spot.text.toLowerCase();
        const loose = spot.isLoose ? loosened(spot.text) : "";
        const holds = (part: string) => plain.includes(part) || loose.includes(part);
        for (const secret of secrets) {
          const value = secret.value.toLowerCase();
          const isWhole = holds(value);
          if (!isWhole && !(secret.kind === "id" && holds(value.slice(0, 8)))) {
            continue;
          }
          const place = isWhole ? spot.allows?.(secret) : undefined;
          if (place !== undefined) {
            places.add(key(secret.kind, value, place));
          } else if (secret.kind === "code") {
            findings.add(`a recovery code, ${spot.name}`);
          } else {
            const kind = isWhole ? "an ID" : "the first 8 characters of an ID";
            findings.add(`${kind}, ${spot.name}`);
          }
        }
      }
      const browserLines: Record<string, number> = {};
      const failed = failedAddresses(sent);
      for (const line of lines) {
        if (isBrowserLine(line, failed)) {
          browserLines[line.text] = (browserLines[line.text] ?? 0) + 1;
        }
      }
      return {
        browserLines,
        findings: [...findings].sort(),
        isFound: (kind, value, place) => places.has(key(kind, value(), place)),
        screens: [...new Set(screens.map(({ screen }) => screen))].sort(),
        numbers: {
          screens: new Set(screens.map(({ screen }) => screen)).size,
          pages: screens.length,
          requests: sent.length,
          "answers with a body": sent.filter((one) => one.answer !== undefined).length,
          "lines of the console": lines.length,
          writes: writes.length,
          "built files": built.length,
          IDs: secrets.filter(({ kind }) => kind === "id").length,
          codes: secrets.filter(({ kind }) => kind === "code").length,
          "texts searched": spots.length,
        },
      };
    },

    countRequests: (context) =>
      [...requests.values()].filter((one) => one.context === context).length,
  };
}
