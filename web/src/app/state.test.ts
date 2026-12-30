import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";
import type { Profile } from "../api/outcome.ts";
import { cueOf, cueSign, signs } from "../art/index.ts";
import type { Language } from "../keys.ts";
import { FakeClock, FakeLocks, FakeStorage } from "../storage/fakes.ts";
import { languageKey } from "../storage/language.ts";
import { addLockName, writeLockName } from "../storage/locks.ts";
import { handleOfId, type ProfileHandle } from "../storage/profiles.ts";
import { type Text, translations } from "../translations.ts";
import { FakeClient } from "./fakes.ts";
import { type ScreenName, screenNames, screens as screenRules } from "./navigation.ts";
import {
  type AppAction,
  type AppState,
  appState,
  type OpenLevel,
  type PageWindow,
  shownProfile,
  waysOut,
} from "./state.ts";

const ids = ["a", "b", "c", "d"].map((one) => one.repeat(32)) as [string, string, string, string];
const [a, b, c] = ids.map(handleOfId) as [ProfileHandle, ProfileHandle, ProfileHandle];
const listKey = "stepwise.profiles";
const listOf = (count: number) =>
  `{"version":1,"profiles":[${ids
    .slice(0, count)
    .map((id, at) => `{"id":"${id}","mark":${at + 1}}`)
    .join(",")}]}`;

// The parts of a window that the app uses. It knows what is listened to.
class FakeWindow extends EventTarget {
  readonly storage: FakeStorage;
  readonly clock = new FakeClock();
  readonly locks = new FakeLocks();
  readonly document = { documentElement: { lang: "" } };
  readonly navigator: PageWindow["navigator"];
  readonly #listening = new Map<string, Set<unknown>>();
  // Whether even reaching for the storage throws.
  isBlocked = false;

  constructor(values: Record<string, string>, isSecure: boolean) {
    super();
    this.storage = new FakeStorage(values);
    this.navigator = {
      locks: isSecure ? this.locks : undefined,
      storage: isSecure ? { persist: async () => true } : undefined,
    };
  }

  get localStorage(): FakeStorage {
    if (this.isBlocked) {
      throw new Error("no access");
    }
    return this.storage;
  }

  setTimeout(action: () => void, milliseconds: number): unknown {
    return this.clock.setTimeout(action, milliseconds);
  }

  clearTimeout(timer: unknown): void {
    this.clock.clearTimeout(timer);
  }

  override addEventListener(...given: Parameters<EventTarget["addEventListener"]>): void {
    const [type, listener] = given;
    this.#listening.set(type, (this.#listening.get(type) ?? new Set()).add(listener));
    super.addEventListener(...given);
  }

  override removeEventListener(...given: Parameters<EventTarget["removeEventListener"]>): void {
    const [type, listener] = given;
    this.#listening.get(type)?.delete(listener);
    super.removeEventListener(...given);
  }

  // The kinds of events that somebody listens to.
  listenedTo(): string[] {
    return [...this.#listening].filter(([, all]) => all.size > 0).map(([type]) => type);
  }

  tell(type: string, members: object = {}): void {
    this.dispatchEvent(Object.assign(new Event(type), members));
  }
}

interface Opened {
  readonly page: FakeWindow;
  readonly app: AppState;
  readonly fake: FakeClient;
}

interface Start {
  count?: number;
  language?: Language;
  isSecure?: boolean;
}

function open({ count = 2, language, isSecure = true }: Start = {}): Opened {
  const page = new FakeWindow(
    {
      ...(count === 0 ? {} : { [listKey]: listOf(count) }),
      ...(language === undefined ? {} : { [languageKey]: language }),
    },
    isSecure,
  );
  const fake = new FakeClient();
  return { page, fake, app: appState(page as unknown as PageWindow, fake.client) };
}

const drawAtOnce = (change: () => void) => change();
const profile = (language: Language = "id"): Profile => ({
  ...{ nickname: "sunny", avatar: "fox", language },
});
const lost = { kind: "lost" } as const;
const message = { sign: signs.generalError, text: translations.errors.general };
const place = ({ app }: Opened) => app.screens.shown().screen;
const marks = ({ app }: Opened) => app.shownList.read().profiles.map(({ mark }) => mark);
const show = ({ app }: Opened, screen: ScreenName, whom?: ProfileHandle) =>
  whom === undefined
    ? app.screens.open(screen as "start")
    : app.screens.open(screen as "map", whom);

test("state: making the app, listening twice and stopping sends nothing on a first visit", async () => {
  const one = open({ count: 0 });
  const stops = [one.app.listen(drawAtOnce), one.app.listen(drawAtOnce)];
  assert.deepEqual(one.page.listenedTo(), ["storage", "pagehide", "pageshow"]);
  one.page.tell("storage", { key: null });
  await nextTurn();
  for (const stop of stops) {
    stop();
  }
  one.page.clock.pass(60_000);
  await nextTurn();
  assert.deepEqual(one.fake.names(), []);
  assert.deepEqual(one.page.storage.content(), {});
  assert.deepEqual(one.page.listenedTo(), []);
});

test("state: with stored profiles only their cards are read, once each, and only while it listens", async () => {
  const one = open({ count: 3 });
  const before = one.page.storage.content();
  await nextTurn();
  assert.deepEqual(one.fake.names(), []);
  const stops = [one.app.listen(drawAtOnce), one.app.listen(drawAtOnce)];
  assert.deepEqual(one.fake.names(), ["readProfile", "readProfile", "readProfile"]);
  assert.equal(one.fake.calls[0]?.given[0], a);
  assert.equal(one.fake.calls[2]?.given[0], c);
  for (const stop of stops) {
    stop();
  }
  show(one, "map", a);
  show(one, "start");
  one.page.tell("storage", { key: null });
  await nextTurn();
  assert.equal(one.fake.calls.length, 3);
  assert.deepEqual(one.page.storage.content(), before);
});

test("state: showing every screen sends nothing but readings of cards on the start screen", async () => {
  const one = open();
  one.app.listen(drawAtOnce);
  const readings = one.fake.calls.length;
  for (const screen of screenNames.filter((name) => name !== "start")) {
    show(one, screen, a);
    one.app.waiting.isShown();
    one.app.shownList.read();
    await nextTurn();
  }
  assert.equal(one.fake.calls.length, readings);
  show(one, "start");
  assert.deepEqual([...new Set(one.fake.names())], ["readProfile"]);
});

test("state: without locks and persistence, and with a blocked storage, the app is there", async () => {
  const plain = open({ isSecure: false });
  plain.app.listen(drawAtOnce);
  assert.deepEqual(marks(plain), [1, 2]);
  const end = plain.app.adding.create();
  await nextTurn();
  assert.equal(plain.fake.names().at(-1), "createProfile");
  plain.fake.answer("createProfile", lost);
  assert.deepEqual((await end).result, lost);

  const blocked = open();
  blocked.page.isBlocked = true;
  blocked.app.listen(drawAtOnce);
  assert.equal(blocked.app.shownList.read().state, "unreachable");
  const refused = await blocked.app.adding.create();
  assert.deepEqual(refused.result, { kind: "not-sent", reason: "no-storage" });
  assert.deepEqual(blocked.fake.names(), []);
});

test("state: a creation goes through all modules and opens the pathway choice", async () => {
  const one = open({ count: 1 });
  one.app.listen(drawAtOnce);
  one.app.languages.choose("en");
  const end = one.app.adding.create();
  await nextTurn();
  assert.deepEqual(one.fake.calls.at(-1)?.given, ["en"]);
  one.fake.answer("createProfile", {
    kind: "success",
    data: { profile: b, nickname: "calm", avatar: "owl" },
  });
  assert.equal((await end).result.kind, "stored");
  assert.equal(place(one), "pathway");
  assert.equal(one.app.screens.shown().profile, b);
  assert.deepEqual(one.app.cards.looksOf(b), { nickname: "calm", avatar: "owl" });
  assert.equal(one.page.storage.content()[listKey], listOf(2));
});

test("state: a language chosen during a creation stays from then on, and is saved with the new player like a choice in the settings", async () => {
  const known = { kind: "success", data: profile("en") } as const;
  const refused = { kind: "refused", code: "invalid_language" } as const;
  const notKnown = { kind: "not-known" } as const;
  for (const outcome of [known, refused, lost, notKnown]) {
    const one = open({ count: 1 });
    one.app.listen(drawAtOnce);
    const end = one.app.adding.create();
    await nextTurn();
    one.app.languages.choose("en");
    // Every language that is shown or stored from now on.
    const seen = new Set<unknown>();
    const look = () => {
      seen.add(one.app.language.shown());
      seen.add(one.page.document.documentElement.lang);
      seen.add(one.page.storage.values.get(languageKey));
    };
    for (const part of [one.app.language, one.app.screens, one.app.actions, one.app.cards]) {
      part.onChange(look);
    }
    one.fake.answer("createProfile", {
      kind: "success",
      data: { profile: b, nickname: "calm", avatar: "owl" },
    });
    assert.equal((await end).result.kind, "stored");
    look();
    assert.deepEqual([place(one), one.app.screens.shown().profile], ["pathway", b]);
    const saves = () => one.fake.calls.filter(({ name }) => name === "saveLanguage");
    assert.deepEqual(
      saves().map(({ given }) => given),
      [[b, "en"]],
      outcome.kind,
    );

    one.fake.answer("saveLanguage", outcome);
    await nextTurn();
    look();
    assert.deepEqual([...seen], ["en"], outcome.kind);
    assert.equal(saves().length, 1);
    assert.equal(place(one), outcome === notKnown ? "start" : "pathway");
    assert.equal(one.app.languages.isNotSaved(b), outcome === refused || outcome === lost);
    assert.equal(one.page.storage.content()[listKey], listOf(2));
    if (outcome === refused) {
      // The next opening has the language of the server (WR-L6).
      show(one, "start");
      await one.app.cards.open(b);
      assert.equal(one.app.language.shown(), "id");
    }
  }
});

test("state: the shown list is the same object until something in it differs", () => {
  const one = open();
  const first = one.app.shownList.read();
  assert.equal(one.app.shownList.read(), first);
  one.page.storage.values.set(listKey, `${listOf(2)} `);
  assert.equal(one.app.shownList.read(), first);
  for (const text of [
    listOf(1),
    listOf(3),
    listOf(3).replace('"mark":2', '"mark":7'),
    listOf(3).replace('"mark":2', '"mark":7,"pathway":"builder"'),
    listOf(3).replace('"version":1', '"version":2'),
  ]) {
    const before = one.app.shownList.read();
    one.page.storage.values.set(listKey, text);
    assert.notEqual(one.app.shownList.read(), before, text);
    assert.equal(one.app.shownList.read(), one.app.shownList.read());
  }
});

test("state: whoever follows the list is told by another tab, by an own removal and after an own creation that was left", async () => {
  const one = open();
  one.app.listen(drawAtOnce);
  const seen: number[][] = [];
  const stop = one.app.shownList.onChange(() => seen.push(marks(one)));

  one.page.storage.values.set(listKey, listOf(3));
  one.page.tell("storage", { key: listKey });
  assert.deepEqual(seen.at(-1), [1, 2, 3]);
  // The new card is read as well.
  assert.equal(one.fake.calls.filter(({ given }) => given[0] === c).length, 1);

  one.app.cards.markUnknown(a);
  show(one, "card-removal", a);
  assert.equal((await one.app.removing.confirmCardRemoval()).result.kind, "removed");
  assert.deepEqual(seen.at(-1), [2, 3]);

  // Two creations: one ends on another screen, one after the child has come back.
  for (const [letter, screen, after] of [
    ["e", "code-entry", [2, 3, 1]],
    ["f", "start", [2, 3, 1, 4]],
  ] as const) {
    show(one, "start");
    const end = one.app.adding.create();
    await nextTurn();
    show(one, "code-entry");
    show(one, screen);
    const added = handleOfId(letter.repeat(32));
    const readings = () => one.fake.calls.filter(({ given }) => given[0] === added).length;
    one.fake.answer("createProfile", {
      kind: "success",
      data: { profile: added, nickname: "calm", avatar: "owl" },
    });
    assert.equal((await end).here, false);
    assert.deepEqual(seen.at(-1), after);
    assert.equal(place(one), screen);
    assert.equal(readings(), screen === "start" ? 1 : 0);
  }

  const count = seen.length;
  stop();
  one.page.tell("storage", { key: listKey });
  assert.equal(seen.length, count);
});

test("state: the language of the page is that of the device first, and then follows each switch and each opening", () => {
  const lang = ({ page }: Opened) => page.document.documentElement.lang;
  for (const language of [undefined, "id", "en"] as const) {
    const one = open(language === undefined ? {} : { language });
    one.app.listen(drawAtOnce);
    assert.equal(lang(one), language ?? "id");
  }
  const one = open();
  one.app.listen(drawAtOnce);
  // The page has its language before the screen changes.
  const atChange: string[] = [];
  one.app.screens.onChange(() => atChange.push(`${place(one)} ${lang(one)}`));
  one.app.languages.choose("en");
  assert.equal(lang(one), "en");
  one.app.cards.openProfile(a, profile("id"));
  assert.equal(lang(one), "id");
  one.app.cards.openProfile(b, profile("en"));
  assert.equal(lang(one), "en");
  assert.deepEqual(atChange, ["pathway id", "pathway en"]);
});

test("state: a running action shows the waiting sign where it is begun, and for nobody else", async () => {
  const wanted: Record<AppAction, readonly ScreenName[]> = {
    adding: ["start", "code-entry", "newer-data", "not-saved"],
    language: ["settings"],
    "new-code": ["show-code"],
    removing: ["card-removal", "deletion"],
  };
  for (const [action, on] of Object.entries(wanted) as [AppAction, readonly ScreenName[]][]) {
    const one = open();
    let end: () => void = () => {};
    const work = () =>
      new Promise<void>((resolve) => {
        end = resolve;
      });
    const run = one.app.actions.run(action, action === "adding" ? "new-profile" : a, work);
    const shownOn = (whom: ProfileHandle) =>
      screenNames.filter((screen) => {
        show(one, screen, whom);
        return one.app.waiting.isShown();
      });
    assert.deepEqual([...shownOn(a)].sort(), [...on].sort(), action);
    assert.deepEqual([...shownOn(b)].sort(), action === "adding" ? [...on].sort() : [], action);
    let told = 0;
    one.app.waiting.onChange(() => {
      told += 1;
    });
    end();
    await run;
    assert.equal(told, 1);
    assert.deepEqual(shownOn(a), []);
  }
});

test("state: the wait for a lock shows the waiting sign, and leaving ends it without a call", async () => {
  const one = open({ count: 0 });
  const release = one.page.locks.hold(addLockName);
  const end = one.app.adding.create();
  assert.equal(one.app.waiting.isShown(), true);
  show(one, "code-entry");
  assert.deepEqual((await end).result, { kind: "not-sent", reason: "left" });
  assert.equal(one.app.waiting.isShown(), false);
  release();
  await nextTurn();
  assert.deepEqual(one.fake.names(), []);
});

test("state: a message is shown on its own visit only", () => {
  const one = open();
  const { messages, screens } = one.app;
  let told = 0;
  messages.onChange(() => {
    told += 1;
  });
  show(one, "settings", a);
  const first = screens.shown();
  messages.show(first, message);
  assert.equal(messages.shown(), message);
  assert.equal(told, 2);
  messages.hide();
  assert.equal(messages.shown(), undefined);
  messages.show(first, message);
  // Also the same screen again is another visit.
  show(one, "settings", a);
  assert.equal(messages.shown(), undefined);
  // A late result of the first visit.
  messages.show(first, message);
  assert.equal(messages.shown(), undefined);
  show(one, "settings", b);
  assert.equal(messages.shown(), undefined);
});

test("state: the open pathway and level belong to the profile that is open", () => {
  const one = open();
  const { place: held, screens } = one.app;
  const level: OpenLevel = { id: "first", version: 2, position: 1, pathway: "builder" };
  const now = () => [place(one), held.pathway(), held.level()];
  // The new screen finds its place.
  const seen: unknown[] = [];
  screens.onChange(() => seen.push(now()));

  held.openMap("explorer");
  held.openLevel(level);
  assert.deepEqual(now(), ["start", undefined, undefined]);

  show(one, "pathway", a);
  held.openMap("builder");
  assert.deepEqual(now(), ["map", "builder", undefined]);
  held.openLevel(level);
  assert.deepEqual(now(), ["level", "builder", level]);
  assert.deepEqual(seen, [
    ["pathway", undefined, undefined],
    ["map", "builder", undefined],
    ["level", "builder", level],
  ]);
  screens.goBack("map");
  assert.deepEqual(now(), ["map", "builder", undefined]);
  show(one, "settings", a);
  screens.goBack("map");
  assert.deepEqual(now(), ["map", "builder", undefined]);
  screens.goBack("pathway");
  assert.deepEqual(now(), ["pathway", undefined, undefined]);

  held.openMap("explorer");
  show(one, "pathway", b);
  assert.deepEqual(now(), ["pathway", undefined, undefined]);
  held.openMap("explorer");
  show(one, "settings", a);
  assert.equal(held.pathway(), undefined);
  show(one, "pathway", a);
  held.openMap("explorer");
  screens.goBack("start");
  assert.deepEqual(now(), ["start", undefined, undefined]);
});

test("state: each visit of the play screen reads its level once, also a return from the page cache, and no other screen reads one", async () => {
  const one = open();
  one.app.listen(drawAtOnce);
  const { place: held, screens } = one.app;
  const reads = () => one.fake.calls.filter(({ name }) => name === "readLevel");
  const tapped = (id: string): OpenLevel => ({ id, version: 2, position: 1, pathway: "explorer" });
  show(one, "pathway", a);
  held.openMap("explorer");
  assert.equal(reads().length, 0);

  held.openLevel(tapped("first"));
  assert.equal(reads().length, 1);
  assert.equal(reads()[0]?.given[0], a);
  assert.equal(reads()[0]?.given[1], "first");
  assert.deepEqual(one.app.level.state(), { kind: "reading" });
  // What changes on the same visit begins no other reading.
  one.page.tell("storage", { key: null });
  await nextTurn();
  assert.equal(reads().length, 1);

  const data = {
    ...{ id: "first", version: 3, pathway: "explorer" as const },
    ...{ grid: { width: 5, height: 5 }, walls: [], goal: { x: 1, y: 0 }, starTarget: null },
    ...{ start: { x: 0, y: 0, direction: "east" as const } },
    ...{ allowedBlocks: ["move" as const], nestingAllowed: false, maxBlocks: 12 },
  };
  reads()[0]?.answer({ kind: "success", data });
  await nextTurn();
  // With the program that the kept programs give for it.
  assert.deepEqual(one.app.level.state(), {
    ...{ kind: "level", level: data, program: { blocks: [] }, dropped: false },
  });

  screens.goBack("map");
  show(one, "settings", a);
  screens.goBack("map");
  assert.equal(reads().length, 1);
  assert.deepEqual(one.app.level.state(), { kind: "nothing" });
  held.openLevel(tapped("second"));
  assert.equal(reads().length, 2);
  assert.equal(reads()[1]?.given[1], "second");

  // A return is another visit, which begins without a level.
  one.page.tell("pagehide", { persisted: true });
  one.page.tell("pageshow", { persisted: true });
  assert.equal(place(one), "level");
  assert.equal(reads().length, 3);
  assert.equal(reads()[2]?.given[1], "second");
  assert.deepEqual(one.app.level.state(), { kind: "reading" });
  assert.equal(one.fake.names().filter((name) => name === "runProgram").length, 0);
});

// A level as it is read, and the reading of it that waits.
const readData = {
  ...{ id: "first", version: 3, pathway: "explorer" as const },
  ...{ grid: { width: 5, height: 5 }, walls: [], goal: { x: 1, y: 0 }, starTarget: null },
  ...{ start: { x: 0, y: 0, direction: "east" as const } },
  ...{ allowedBlocks: ["move" as const], nestingAllowed: false, maxBlocks: 12 },
};

// What the play session holds for the level that is shown.
function played(app: AppState) {
  const state = app.play.state();
  assert.ok(state.kind === "level", state.kind);
  return state;
}

test("state: what a child builds is there again when the same player opens the level again, and the reading says when it no longer fits", async () => {
  const one = open();
  one.app.listen(drawAtOnce);
  const { place: held, screens, play } = one.app;
  const reads = () => one.fake.calls.filter(({ name }) => name === "readLevel");
  // Opens the level of the first player or of another one, and answers its reading.
  async function openFirst(player: ProfileHandle, data = readData) {
    const before = reads().length;
    show(one, "pathway", player);
    held.openMap("explorer");
    held.openLevel({ id: "first", version: 3, position: 1, pathway: "explorer" });
    assert.equal(reads().length, before + 1);
    reads()[before]?.answer({ kind: "success", data });
    await nextTurn();
    return played(one.app);
  }

  assert.deepEqual((await openFirst(a)).editor.program, { blocks: [] });
  play.edit({ kind: "add", block: "move" });
  play.edit({ kind: "add", block: "move" });
  const built = { blocks: [{ type: "move" }, { type: "move" }] };
  assert.deepEqual(played(one.app).editor.program, built);

  screens.goBack("map");
  assert.deepEqual(play.state(), { kind: "nothing" });
  const again = await openFirst(a);
  assert.deepEqual([again.editor.program, again.dropped], [built, false]);

  // The page cache begins another visit, which reads once more and finds the program.
  one.page.tell("pagehide", { persisted: true });
  one.page.tell("pageshow", { persisted: true });
  assert.equal(reads().length, 3);
  reads()[2]?.answer({ kind: "success", data: readData });
  await nextTurn();
  assert.deepEqual(played(one.app).editor.program, built);

  // Another player has nothing of it, and neither has the first one after that.
  assert.deepEqual((await openFirst(b)).editor.program, { blocks: [] });
  assert.deepEqual((await openFirst(a)).editor.program, { blocks: [] });
  play.edit({ kind: "add", block: "move" });
  play.edit({ kind: "add", block: "move" });

  // A level that now takes one block only: the program goes, and that is said once.
  screens.goBack("map");
  const changed = await openFirst(a, { ...readData, version: 4, maxBlocks: 1 });
  assert.deepEqual([changed.editor.program, changed.dropped], [{ blocks: [] }, true]);
  screens.goBack("map");
  assert.equal((await openFirst(a, { ...readData, version: 4, maxBlocks: 1 })).dropped, false);
});

test("state: no way leads to a run, and a tap on Run would send nothing and leave the editor", async () => {
  const one = open();
  one.app.listen(drawAtOnce);
  const { place: held, play } = one.app;
  show(one, "pathway", a);
  held.openMap("explorer");
  held.openLevel({ id: "first", version: 3, position: 1, pathway: "explorer" });
  one.fake.answer("readLevel", { kind: "success", data: readData });
  await nextTurn();
  play.edit({ kind: "add", block: "move" });
  const before = one.fake.calls.length;

  play.run();
  await nextTurn();
  assert.equal(one.fake.calls.length, before);
  assert.equal(one.fake.names().filter((name) => name === "runProgram").length, 0);
  const after = played(one.app);
  assert.deepEqual(
    [after.controls.editor, after.result, after.notice],
    [true, undefined, undefined],
  );
  play.edit({ kind: "add", block: "move" });
  assert.equal(played(one.app).editor.program.blocks.length, 2);
});

test("state: a player whom the server does not know when a level is read gets a marked card and is led to the start screen", async () => {
  const one = open();
  one.app.listen(drawAtOnce);
  show(one, "pathway", a);
  one.app.place.openMap("explorer");
  one.app.place.openLevel({ id: "first", version: 1, position: 1, pathway: "explorer" });
  one.fake.answer("readLevel", { kind: "not-known" });
  await nextTurn();
  assert.equal(place(one), "start");
  assert.equal(one.app.cards.stateOf(a).kind, "unknown");
  assert.notEqual(one.app.cards.stateOf(b).kind, "unknown");
});

test("state: leaving the page drops a shown code and draws that before it ends", async () => {
  const one = open();
  let drawn = 0;
  one.app.listen((change) => {
    assert.equal(one.app.codes.shownCode(), "ABC123");
    change();
    assert.equal(one.app.codes.shownCode(), undefined);
    drawn += 1;
  });
  show(one, "show-code", a);
  const end = one.app.codes.make();
  one.fake.answer("makeNewCode", { kind: "success", data: { recoveryCode: "ABC123" } });
  await end;
  assert.equal(place(one), "code");
  const calls: number = one.fake.calls.length;
  one.page.tell("pagehide", { persisted: true });
  assert.equal(drawn, 1);
  assert.equal(place(one), "settings");
  one.page.tell("pageshow", { persisted: true });
  assert.equal(place(one), "settings");
  assert.equal(one.app.codes.shownCode(), undefined);
  assert.equal(one.fake.calls.length, calls);
});

test("state: leaving the page drops the entered characters and draws that before it ends", () => {
  const one = open();
  const drawn: [before: string, after: string][] = [];
  one.app.listen((change) => {
    const before = one.app.input.characters();
    change();
    drawn.push([before, one.app.input.characters()]);
  });
  one.app.screens.open("code-entry");
  for (const character of "ABC") {
    one.app.input.press(character);
  }
  const visit = one.app.screens.shown();
  one.page.tell("pagehide", { persisted: true });
  assert.deepEqual(drawn, [["ABC", ""]]);
  assert.equal(one.app.screens.shown(), visit);
  // A return begins another visit of code entry, with empty places.
  one.page.tell("pageshow", { persisted: true });
  assert.equal(place(one), "code-entry");
  assert.notEqual(one.app.screens.shown(), visit);
  assert.equal(one.app.input.characters(), "");
  // The cards are read, and nothing else is asked of the server.
  assert.deepEqual([...new Set(one.fake.names())], ["readProfile"]);
});

test("state: a page that comes back out of the cache reads again and sends nothing that changes", async () => {
  const one = open();
  one.app.listen(drawAtOnce);
  for (const _ of [a, b]) {
    one.fake.answer("readProfile", { kind: "success", data: profile() });
  }
  await nextTurn();
  // The first showing of a page is no return.
  one.page.tell("pageshow", { persisted: false });
  assert.equal(one.app.screens.shown().number, 1);
  assert.equal(one.fake.calls.length, 2);

  one.page.tell("pagehide", { persisted: true });
  one.page.storage.values.set(listKey, listOf(3));
  one.page.tell("pageshow", { persisted: true });
  // An action would send only after its checks.
  await nextTurn();
  assert.deepEqual(marks(one), [1, 2, 3]);
  assert.equal(one.fake.calls.length, 5);
  assert.deepEqual([...new Set(one.fake.names())], ["readProfile"]);

  // On every screen of a profile the same screen is shown again, for the same profile.
  for (const screen of screenNames.filter((name) => screenRules[name].profile !== "none")) {
    show(one, screen, a);
    const { number } = one.app.screens.shown();
    const before: number = one.fake.calls.length;
    one.page.tell("pagehide", { persisted: true });
    one.page.tell("pageshow", { persisted: true });
    await nextTurn();
    const after = one.app.screens.shown();
    assert.equal(after.screen, screen === "code" ? "settings" : screen);
    assert.equal(after.profile, a);
    assert.ok(after.number > number);
    assert.equal(one.fake.calls.length, before);
  }
});

test("state: a creation that ran when the page was left is stored after the return and moves nobody", async () => {
  const one = open({ count: 1 });
  one.app.listen(drawAtOnce);
  const end = one.app.adding.create();
  await nextTurn();
  one.page.tell("pagehide", { persisted: true });
  one.page.tell("pageshow", { persisted: true });
  assert.equal(one.app.waiting.isShown(), true);
  one.fake.answer("createProfile", {
    kind: "success",
    data: { profile: b, nickname: "calm", avatar: "owl" },
  });
  const { result, here } = await end;
  assert.equal(result.kind, "stored");
  assert.equal(here, false);
  assert.equal(place(one), "start");
  assert.equal(one.page.storage.content()[listKey], listOf(2));
  assert.equal(one.fake.names().filter((name) => name === "createProfile").length, 1);
});

test("state: a fault opens the general error once, which leads to the start screen", () => {
  const one = open();
  show(one, "level", a);
  one.app.showFault();
  const error = one.app.screens.shown();
  assert.equal(error.screen, "general-error");
  // A fault of the error screen itself does not begin a circle.
  one.app.showFault();
  assert.equal(one.app.screens.shown(), error);
  assert.equal(shownProfile(error), undefined);
  assert.deepEqual(waysOut(error), [{ to: "start", sign: signs.back }]);
  one.app.screens.goBack("start");
  assert.equal(place(one), "start");
});

test("state: every screen but the start screen has a way out, and the map, settings and the pathway choice lead to the start in one tap", () => {
  const one = open();
  for (const screen of screenNames) {
    show(one, screen, a);
    const visit = one.app.screens.shown();
    const ways = waysOut(visit);
    assert.equal(ways.length > 0, screen !== "start", screen);
    assert.equal(new Set(ways.map(({ to }) => to)).size, ways.length);
    assert.equal(new Set(ways.map(({ sign }) => sign)).size, ways.length);
    if (["pathway", "map", "settings"].includes(screen)) {
      assert.ok(ways.some(({ to }) => to === "start"));
    }
    for (const { to } of ways) {
      show(one, screen, a);
      one.app.screens.goBack(to);
      assert.equal(place(one), to);
    }
  }
  assert.deepEqual(one.fake.names(), []);
});

test("state: a held write lock is waited for with the sign, and a failed store is no loss", async () => {
  const one = open({ count: 1 });
  const end = one.app.adding.create();
  await nextTurn();
  const release = one.page.locks.hold(writeLockName);
  one.fake.answer("createProfile", {
    kind: "success",
    data: { profile: b, nickname: "calm", avatar: "owl" },
  });
  await nextTurn();
  assert.equal(one.app.waiting.isShown(), true);
  one.page.clock.pass(5_000);
  assert.deepEqual((await end).result, { kind: "not-saved", reason: "failed", profile: b });
  assert.equal(one.app.waiting.isShown(), false);
  assert.deepEqual(marks(one), [1, 2]);
  assert.equal(one.app.shownList.read().profiles[1]?.saved, false);
  release();
  await nextTurn();
  // The other try stores it, and whoever follows the list sees that.
  assert.equal(await one.app.guarded.add(b), "written");
  assert.equal(one.app.shownList.read().profiles[1]?.saved, true);
});

test("state: every sign has its picture and its words, and a cue ends with its mark", () => {
  const texts = (text: Text) => [text.id, text.en];
  assert.equal(Object.keys(signs).length, Object.keys(translations.pictures).length + 1);
  for (const [name, sign] of Object.entries(signs)) {
    assert.match(sign.picture, /\.svg$/, name);
    for (const text of texts(sign.name)) {
      assert.notEqual(text, "", name);
    }
  }
  assert.equal(signs.goOn.name, translations.pictures.goOn);

  assert.deepEqual(cueSign(3).name, { id: "Tanda 3", en: "Sign 3" });
  assert.equal(cueSign(3).picture, cueOf(3).picture);
  assert.equal(cueSign(3).numeral, undefined);
  assert.deepEqual(cueSign(1e21), {
    ...cueOf(1e21),
    name: { id: "Tanda 1e+21", en: "Sign 1e+21" },
  });
});
