import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";
import { inspect } from "node:util";
import { type ApiClient, apiClient, type Send } from "../api/client.ts";
import type { CreatedProfile, Outcome, Profile, RecoveredProfile } from "../api/outcome.ts";
import type { Language } from "../keys.ts";
import { FakeClock, FakeLocks, FakeStorage } from "../storage/fakes.ts";
import { type GuardedStorage, guardedList, type StorageEvents } from "../storage/guards.ts";
import { addLockName, type LockManager, writeLockName } from "../storage/locks.ts";
import {
  handleOfId,
  idOfHandle,
  type ProfileHandle,
  type ProfileList,
  profileList,
} from "../storage/profiles.ts";
import { type AddingEnd, type AddingResult, type ProfileAdding, profileAdding } from "./adding.ts";
import { type CallName, FakeClient } from "./fakes.ts";
import { type ScreenNavigation, screenNavigation } from "./navigation.ts";
import { type RunningActions, runningActions } from "./ownership.ts";

const [idA, idB, idC, idD, idE] = ["a", "b", "c", "d", "e"].map((one) => one.repeat(32)) as [
  string,
  string,
  string,
  string,
  string,
];
const code = "7K3MPQ";

const listKey = "stepwise.profiles";
const testKey = "stepwise.test";
const copyKey = "stepwise.profiles.backup.1";

const entryText = (id: string, mark: number) => `{"id":"${id}","mark":${mark}}`;
const listOf = (ids: readonly string[], version = 1) =>
  `{"version":${version},"profiles":[${ids.map((id, at) => entryText(id, at + 1)).join(",")}]}`;
const damaged = `{"version":1,"profiles":[${entryText(idA, 1)},{"id":"unreadable","mark":2}]}`;

interface App {
  readonly storage: FakeStorage;
  readonly locks: FakeLocks;
  readonly clock: FakeClock;
  readonly events: EventTarget;
  readonly list: ProfileList;
  readonly guarded: ReturnType<typeof guardedList>;
  readonly screens: ScreenNavigation;
  readonly actions: RunningActions<"adding">;
  readonly fake: FakeClient;
  readonly adding: ProfileAdding;
  readonly opened: { readonly profile: ProfileHandle; readonly data: Profile }[];
  // The languages that were to be saved with a new profile.
  readonly chosen: { readonly profile: ProfileHandle; readonly language: Language }[];
  readonly marked: ProfileHandle[];
  // What the action did, each step with the locks that were held.
  readonly steps: string[];
  language: Language;
}

interface Options {
  readonly ids?: readonly string[];
  readonly text?: string;
  readonly locks?: LockManager | undefined;
  readonly client?: (clock: FakeClock) => ApiClient;
}

function openApp({ ids, text, ...options }: Options = {}): App {
  const stored = text ?? (ids === undefined ? undefined : listOf(ids));
  const storage = new FakeStorage(stored === undefined ? {} : { [listKey]: stored });
  const locks = new FakeLocks();
  const clock = new FakeClock();
  const events = new EventTarget();
  const locking = { locks: "locks" in options ? options.locks : locks, clock };
  const access = { storage: () => storage, locking };
  const list = profileList(access);
  const guarded = guardedList({
    list,
    events: events as unknown as StorageEvents,
    clock,
    persistence: undefined,
  });
  const screens = screenNavigation();
  const actions = runningActions<"adding">();
  const fake = new FakeClient();

  const steps: string[] = [];
  const step = (name: string) => {
    const held = [addLockName, writeLockName].filter((lock) => locks.held.has(lock));
    steps.push([name, ...held.map((lock) => lock.replace("stepwise.profiles.", "+"))].join(" "));
  };
  storage.watch = (member) => {
    if (member === "setItem") {
      step("write");
    }
  };
  fake.watch = step;

  const app: App = {
    ...{ storage, locks, clock, events, list, guarded, screens, actions, fake, steps },
    opened: [],
    chosen: [],
    marked: [],
    language: "id",
    adding: profileAdding({
      client: options.client?.(clock) ?? fake.client,
      list: {
        read() {
          step("read the list");
          return list.read();
        },
      },
      guarded: {
        add(handle) {
          step("add");
          return guarded.add(handle);
        },
      },
      access,
      screens,
      actions,
      shownLanguage: () => app.language,
      openProfile(profile, data) {
        step("open");
        app.opened.push({ profile, data });
        screens.open("pathway", profile);
      },
      saveLanguage(profile, language) {
        step("save the language");
        app.chosen.push({ profile, language });
      },
      markUnknown(profile) {
        step("mark");
        app.marked.push(profile);
      },
    }),
  };
  return app;
}

type Kind = "creation" | "recovery";
const kinds: readonly Kind[] = ["creation", "recovery"];
const callOf = { creation: "createProfile", recovery: "recoverProfile" } as const;

// A tap on Play, or on the send key of the code entry.
function tap(app: App, kind: Kind): Promise<AddingEnd> {
  return kind === "creation" ? app.adding.create() : app.adding.recover(code);
}

type Added = Outcome<CreatedProfile<ProfileHandle>> & Outcome<RecoveredProfile<ProfileHandle>>;

const returned = (id: string): Added => ({
  kind: "success",
  data: { profile: handleOfId(id), nickname: "sunny", avatar: "fox" },
});
const profileData: Profile = { nickname: "brave", avatar: "owl", language: "en" };
const reading: Outcome<Profile> = { kind: "success", data: profileData };

const content = ({ storage }: App) => storage.content()[listKey];
const cards = ({ list }: App) =>
  list.read().profiles.map(({ handle, saved }) => ({ id: idOfHandle(handle), saved }));
const sent = (app: App): CallName[] => app.fake.names();

function assertNotSent({ result }: AddingEnd, reason: string, message?: string): void {
  assert.deepEqual(result, { kind: "not-sent", reason }, message);
}

function assertAdded({ result }: AddingEnd, kind: "stored" | "already-there", id: string): void {
  assert.equal(result.kind, kind);
  assert.ok("profile" in result && result.profile === handleOfId(id));
}

// Another page writes the list, and the browser tells about it.
function writeElsewhere(app: App, text: string): void {
  app.storage.values.set(listKey, text);
  app.events.dispatchEvent(Object.assign(new Event("storage"), { key: listKey }));
}

test("adding: a creation takes its steps in order, and the lock is given back before the profile opens", async () => {
  const app = openApp({ ids: [idA] });
  const running = tap(app, "creation");
  await nextTurn();
  assert.deepEqual(app.steps, [
    "read the list +add",
    "write +add +write",
    "read the list +add",
    "createProfile +add",
  ]);
  // Nothing is stored before the answer.
  assert.equal(content(app), listOf([idA]));
  app.fake.answer("createProfile", returned(idB));
  const end = await running;
  assertAdded(end, "stored", idB);
  assert.equal(end.here, false);
  assert.deepEqual(app.steps.slice(4), ["add +add", "write +add +write", "open"]);
  assert.deepEqual(app.storage.written, [testKey, listKey]);
  assert.equal(content(app), listOf([idA, idB]));
  assert.equal(app.screens.shown().profile, handleOfId(idB));
  assert.deepEqual(app.opened[0]?.data, { nickname: "sunny", avatar: "fox", language: "id" });
  // A new profile needs no reading.
  assert.deepEqual(sent(app), ["createProfile"]);
});

test("adding: a recovery stores the ID first, and then reads and opens the profile without the lock", async () => {
  const app = openApp({ ids: [idA] });
  app.screens.open("code-entry");
  const running = tap(app, "recovery");
  await nextTurn();
  assert.deepEqual(app.steps, [
    "read the list +add",
    "write +add +write",
    "read the list +add",
    "recoverProfile +add",
  ]);
  assert.deepEqual(app.fake.calls[0]?.given, [code]);
  app.fake.answer("recoverProfile", returned(idB));
  await nextTurn();
  assert.deepEqual(app.steps.slice(4), ["add +add", "write +add +write", "readProfile"]);
  assert.equal(content(app), listOf([idA, idB]));
  assert.equal(app.screens.shown().screen, "code-entry");
  assert.equal(app.opened.length, 0);
  app.fake.answer("readProfile", reading);
  assertAdded(await running, "stored", idB);
  assert.equal(app.steps.at(-1), "open");
  assert.equal(app.screens.shown().profile, handleOfId(idB));
  assert.deepEqual(app.opened[0]?.data, profileData);
  assert.deepEqual(sent(app), ["recoverProfile", "readProfile"]);
});

test("adding: five taps at once give one call, and a tap during the call gives none", async () => {
  for (const kind of kinds) {
    const app = openApp();
    const taps = Array.from({ length: 5 }, () => tap(app, kind));
    await nextTurn();
    taps.push(tap(app, kind));
    await nextTurn();
    assert.deepEqual(sent(app), [callOf[kind]]);
    app.fake.answer(callOf[kind], returned(idA));
    await nextTurn();
    if (kind === "recovery") {
      assertNotSent(await tap(app, kind), "running");
      app.fake.answer("readProfile", reading);
    }
    const [first, ...others] = await Promise.all(taps);
    assert.equal(first?.result.kind, "stored");
    assert.equal(others.length, 5);
    for (const end of others) {
      assertNotSent(end, "running");
    }
    assert.equal(content(app), listOf([idA]));
  }
});

test("adding: a creation and a recovery do not take the last place together, also without locks", async () => {
  for (const options of [{}, { locks: undefined }]) {
    for (const [first, second] of [kinds, [...kinds].reverse()] as [Kind, Kind][]) {
      const app = openApp({ ids: [idA, idB, idC], ...options });
      const running = tap(app, first);
      assertNotSent(await tap(app, second), "running");
      await nextTurn();
      app.screens.open("code-entry");
      assertNotSent(await tap(app, second), "running");
      app.fake.calls[0]?.answer(returned(idD));
      await running;
      assert.equal(content(app), listOf([idA, idB, idC, idD]));
      assertNotSent(await tap(app, second), "full");
      assert.deepEqual(sent(app), [callOf[first]]);
    }
  }
});

test("adding: a creation sends the language shown at the tap, also when it changes during the wait", async () => {
  for (const [atTheTap, later] of [
    ["id", "en"],
    ["en", "id"],
  ] as const) {
    const app = openApp();
    const release = app.locks.hold(addLockName);
    app.language = atTheTap;
    const running = tap(app, "creation");
    app.language = later;
    release();
    await nextTurn();
    assert.deepEqual(app.fake.calls[0]?.given, [atTheTap]);
    app.fake.answer("createProfile", returned(idA));
    await running;
    // The profile opens with what the server has, and the later choice is to be saved.
    assert.equal(app.opened[0]?.data.language, atTheTap);
    assert.deepEqual(app.chosen, [{ profile: handleOfId(idA), language: later }]);
  }
});

test("adding: the language shown when the new profile opens is saved before that, and only when it is another one than at the tap", async () => {
  for (const [atTheTap, other] of [
    ["id", "en"],
    ["en", "id"],
  ] as const) {
    for (const choices of [[], [other], [other, atTheTap], [other, atTheTap, other]] as const) {
      for (const isWhileStoring of [false, true]) {
        const app = openApp();
        app.language = atTheTap;
        const running = tap(app, "creation");
        await nextTurn();
        const release = isWhileStoring ? app.locks.hold(writeLockName) : () => {};
        if (isWhileStoring) {
          app.fake.answer("createProfile", returned(idA));
          await nextTurn();
        }
        for (const language of choices) {
          app.language = language;
        }
        if (!isWhileStoring) {
          app.fake.answer("createProfile", returned(idA));
        }
        release();
        assertAdded(await running, "stored", idA);
        const isSaved = app.language !== atTheTap;
        // After the ID is stored, and with no lock.
        assert.deepEqual(app.steps.slice(5), [
          "write +add +write",
          ...(isSaved ? ["save the language", "open"] : ["open"]),
        ]);
        assert.deepEqual(
          app.chosen,
          isSaved ? [{ profile: handleOfId(idA), language: other }] : [],
        );
        assert.deepEqual(app.fake.calls[0]?.given, [atTheTap]);
      }
    }
  }
});

test("adding: a later choice is saved with a creation whose screen is still shown, and neither after the child has left nor with a recovery", async () => {
  for (const { kind, leaves, isSaved } of [
    { kind: "creation", leaves: false, isSaved: true },
    { kind: "creation", leaves: true, isSaved: false },
    { kind: "recovery", leaves: false, isSaved: false },
  ] as const) {
    const app = openApp({ ids: [idA] });
    const running = tap(app, kind);
    await nextTurn();
    app.language = "en";
    if (leaves) {
      app.screens.open("map", handleOfId(idA));
    }
    app.fake.answer(callOf[kind], returned(idB));
    await nextTurn();
    if (kind === "recovery") {
      app.fake.answer("readProfile", { kind: "success", data: { ...profileData, language: "id" } });
    }
    assertAdded(await running, "stored", idB);
    assert.equal(app.opened.length, leaves ? 0 : 1);
    assert.equal(app.chosen.length, isSaved ? 1 : 0, kind);
  }
});

test("adding: with 4 or 5 profiles stored nothing is sent, checked or written", async () => {
  for (const kind of kinds) {
    for (const ids of [
      [idA, idB, idC, idD],
      [idA, idB, idC, idD, idE],
    ]) {
      const app = openApp({ ids });
      const end = await tap(app, kind);
      assertNotSent(end, "full");
      assert.equal(end.here, true);
      assert.deepEqual(app.steps, ["read the list +add"]);
      assert.deepEqual(app.storage.content(), { [listKey]: listOf(ids) });
    }
  }
});

test("adding: a profile that is not saved counts as well", async () => {
  for (const kind of kinds) {
    const app = openApp({ ids: [idA, idB, idC] });
    app.storage.refusedKeys.add(listKey);
    assert.equal(await app.guarded.add(handleOfId(idD)), "failed");
    app.storage.refusedKeys.clear();
    assertNotSent(await tap(app, kind), "full");
    assert.deepEqual(sent(app), []);
  }
});

test("adding: a list that fills while the action waits for its lock refuses it", async () => {
  for (const kind of kinds) {
    const app = openApp({ ids: [idA, idB, idC] });
    const release = app.locks.hold(addLockName);
    const running = tap(app, kind);
    await nextTurn();
    writeElsewhere(app, listOf([idA, idB, idC, idD]));
    release();
    assertNotSent(await running, "full");
    assert.deepEqual(sent(app), []);
    assert.equal(content(app), listOf([idA, idB, idC, idD]));
  }
});

test("adding: a list that is read as full only after the first look is refused before the call", async () => {
  for (const kind of kinds) {
    const app = openApp({ ids: [idA, idB, idC] });
    const full = listOf([idA, idB, idC, idD]);
    const { watch } = app.storage;
    // What another tab has stored arrives during the work under the write lock, at its test value.
    app.storage.watch = (member) => {
      watch(member);
      if (member === "setItem") {
        app.storage.values.set(listKey, full);
      }
    };
    const running = tap(app, kind);
    await nextTurn();
    assert.deepEqual(sent(app), []);
    assertNotSent(await running, "full");
    assert.equal(content(app), full);
  }
});

const failing = (member: keyof GuardedStorage) => (app: App) => {
  app.storage.throwing.add(member);
};
const storageFaults: readonly { name: string; text?: string; begin: (app: App) => void }[] = [
  { name: "a storage that cannot be read", begin: failing("getItem") },
  { name: "a storage that cannot be written", begin: failing("setItem") },
  { name: "a storage that keeps the test value", begin: failing("removeItem") },
  {
    name: "a storage that silently stores nothing",
    begin: ({ storage }) => {
      storage.ignoresWrites = true;
    },
  },
  {
    name: "a storage without space",
    begin: ({ storage }) => {
      storage.space = 100;
    },
  },
  {
    name: "a due copy that cannot be written",
    text: damaged,
    begin: ({ storage }) => storage.refusedKeys.add(copyKey),
  },
];

for (const { name, text = listOf([idA]), begin } of storageFaults) {
  test(`adding: ${name} means that nothing is sent`, async () => {
    for (const kind of kinds) {
      const app = openApp({ text });
      begin(app);
      const end = await tap(app, kind);
      assertNotSent(end, "no-storage");
      assert.equal(end.here, true);
      assert.deepEqual(sent(app), []);
      assert.equal(content(app), text);
      assert.deepEqual(app.opened, []);
    }
  });
}

test("adding: damaged data and a held write lock give no copy, no list change and no request", async () => {
  for (const kind of kinds) {
    for (const text of [damaged, listOf([idA])]) {
      const app = openApp({ text });
      const release = app.locks.hold(writeLockName);
      const running = tap(app, kind);
      await nextTurn();
      app.clock.pass(5_000);
      assertNotSent(await running, "no-storage");
      release();
      await nextTurn();
      app.clock.pass(60_000);
      await nextTurn();
      assert.deepEqual(sent(app), []);
      assert.deepEqual(app.storage.written, []);
      assert.deepEqual(app.storage.content(), { [listKey]: text });
    }
  }
});

test("adding: damaged data gets its copy before the call", async () => {
  for (const kind of kinds) {
    const app = openApp({ text: damaged });
    const running = tap(app, kind);
    await nextTurn();
    assert.deepEqual(app.storage.written, [copyKey, testKey]);
    assert.deepEqual(sent(app), [callOf[kind]]);
    app.fake.answer(callOf[kind], returned(idB));
    await nextTurn();
    assert.deepEqual(app.storage.content(), { [copyKey]: damaged, [listKey]: listOf([idA, idB]) });
    app.screens.open("start");
    await running;
  }
});

test("adding: newer data sends nothing until the child goes on and taps again", async () => {
  for (const kind of kinds) {
    const newer = listOf([idA], 2);
    const app = openApp({ text: newer });
    assertNotSent(await tap(app, kind), "newer-data");
    assert.deepEqual(app.storage.content(), { [listKey]: newer });
    assert.equal(await app.list.goOnWithNewerData(), "written");
    await nextTurn();
    assert.deepEqual(sent(app), []);

    const running = tap(app, kind);
    await nextTurn();
    assert.deepEqual(sent(app), [callOf[kind]]);
    app.fake.answer(callOf[kind], returned(idB));
    app.screens.open("start");
    await running;
    assert.equal(content(app), listOf([idA, idB]));
  }
});

test("adding: a lock that does not come ends the wait, and nothing is ever sent", async () => {
  for (const kind of kinds) {
    const app = openApp({ ids: [idA] });
    const release = app.locks.hold(addLockName);
    const running = tap(app, kind);
    app.clock.pass(29_999);
    await nextTurn();
    assert.equal(app.actions.isRunning("adding", "new-profile"), true);
    app.clock.pass(1);
    const end = await running;
    assertNotSent(end, "no-lock");
    assert.equal(end.here, true);
    release();
    await nextTurn();
    assert.deepEqual(app.steps, []);

    const refusing: LockManager = { request: () => Promise.reject(new Error("no access")) };
    const other = openApp({ ids: [idA], locks: refusing });
    assertNotSent(await tap(other, kind), "no-lock");
    assert.deepEqual(other.steps, []);
  }
});

test("adding: a child who leaves before the lock comes has sent nothing", async () => {
  for (const kind of kinds) {
    const app = openApp({ ids: [idA] });
    const release = app.locks.hold(addLockName);
    const running = tap(app, kind);
    await nextTurn();
    app.screens.open("map", handleOfId(idA));
    const end = await running;
    assertNotSent(end, "left");
    assert.equal(end.here, false);
    release();
    await nextTurn();
    assert.deepEqual(app.steps, []);
    assert.equal(app.screens.shown().screen, "map");
  }
});

test("adding: a child who leaves during the check of the storage has sent nothing", async () => {
  for (const kind of kinds) {
    const app = openApp({ ids: [idA] });
    const release = app.locks.hold(writeLockName);
    const running = tap(app, kind);
    await nextTurn();
    app.screens.open("start");
    release();
    const end = await running;
    assertNotSent(end, "left");
    assert.equal(end.here, false);
    assert.deepEqual(sent(app), []);
    assert.equal(content(app), listOf([idA]));
  }
});

// Where the child can be when the answer comes.
const leavings: readonly { name: string; leave: (screens: ScreenNavigation) => void }[] = [
  { name: "another profile", leave: (screens) => screens.open("map", handleOfId(idA)) },
  { name: "the same screen again", leave: (screens) => screens.open("code-entry") },
  { name: "the start screen", leave: (screens) => screens.open("start") },
];

for (const { name, leave } of leavings) {
  test(`adding: an answer after the child has left for ${name} is stored and moves nothing`, async () => {
    for (const kind of kinds) {
      const app = openApp({ ids: [idA] });
      app.screens.open("code-entry");
      const running = tap(app, kind);
      await nextTurn();
      leave(app.screens);
      const visit = app.screens.shown();
      app.fake.answer(callOf[kind], returned(idB));
      const end = await running;
      assertAdded(end, "stored", idB);
      assert.equal(end.here, false);
      assert.equal(content(app), listOf([idA, idB]));
      assert.equal(app.screens.shown(), visit);
      assert.deepEqual(app.opened, []);
      assert.deepEqual(sent(app), [callOf[kind]]);
    }
  });
}

test("adding: a child who leaves while the ID is being stored is not moved, and the ID is stored", async () => {
  for (const kind of kinds) {
    const app = openApp({ ids: [idA] });
    const running = tap(app, kind);
    await nextTurn();
    const release = app.locks.hold(writeLockName);
    app.fake.answer(callOf[kind], returned(idB));
    await nextTurn();
    app.screens.open("map", handleOfId(idA));
    const visit = app.screens.shown();
    release();
    assertAdded(await running, "stored", idB);
    assert.equal(content(app), listOf([idA, idB]));
    assert.equal(app.screens.shown(), visit);
    assert.deepEqual(sent(app), [callOf[kind]]);
  }
});

test("adding: a child who leaves during the reading of a recovered profile is not moved", async () => {
  for (const { leave } of leavings) {
    const app = openApp({ ids: [idA] });
    const running = tap(app, "recovery");
    await nextTurn();
    app.fake.answer("recoverProfile", returned(idB));
    await nextTurn();
    assert.deepEqual(sent(app), ["recoverProfile", "readProfile"]);
    leave(app.screens);
    const visit = app.screens.shown();
    // The reading ends with the visit, so another action can begin at once.
    assertAdded(await running, "stored", idB);
    assert.equal(app.actions.isRunning("adding", "new-profile"), false);
    assert.equal(app.screens.shown(), visit);
    assert.deepEqual(app.opened, []);
    assert.equal(content(app), listOf([idA, idB]));
  }
});

test("adding: an answer of the reading that comes together with the leaving moves nobody", async () => {
  for (const outcome of [reading, { kind: "lost" }, { kind: "not-known" }] as const) {
    const app = openApp();
    const running = tap(app, "recovery");
    await nextTurn();
    app.fake.answer("recoverProfile", returned(idB));
    await nextTurn();
    app.fake.answer("readProfile", outcome);
    app.screens.open("map", handleOfId(idA));
    const visit = app.screens.shown();
    await running;
    assert.equal(app.screens.shown(), visit);
    assert.deepEqual(app.opened, []);
    // The mark belongs to the profile and not to the screen.
    assert.equal(app.marked.length, outcome.kind === "not-known" ? 1 : 0);
  }
});

test("adding: an ID that comes back when the list has filled is stored as the fifth, and then nothing more is sent", async () => {
  for (const kind of kinds) {
    const app = openApp({ ids: [idA, idB, idC] });
    const running = tap(app, kind);
    await nextTurn();
    writeElsewhere(app, listOf([idA, idB, idC, idD]));
    app.fake.answer(callOf[kind], returned(idE));
    await nextTurn();
    assert.equal(content(app), listOf([idA, idB, idC, idD, idE]));
    app.screens.open("start");
    assertAdded(await running, "stored", idE);
    const before = sent(app).length;
    assertNotSent(await tap(app, kind), "full");
    assert.equal(sent(app).length, before);
  }
});

const createdText = (id: string) =>
  JSON.stringify({ player_id: id, nickname: "sunny", avatar: "fox", recovery_code: "ABCDEF" });
const errorText = (one: string) => JSON.stringify({ error: { code: one, message: "made up" } });

// The kinds of an answer that is lost, as the real client meets them.
const lostAnswers: readonly { name: string; send: Send; late?: true }[] = [
  { name: "no answer in time", send: () => new Promise(() => {}), late: true },
  { name: "a network failure", send: () => Promise.reject(new TypeError("made up")) },
  { name: "a 500", send: async () => new Response(errorText("internal_error"), { status: 500 }) },
  { name: "a 503 without a body", send: async () => new Response(null, { status: 503 }) },
  { name: "a page in place of an answer", send: async () => new Response("<!doctype html>") },
  { name: "an answer of another shape", send: async () => new Response("{}", { status: 201 }) },
  {
    name: "a refusal by something else than the server",
    send: async () => new Response("<html></html>", { status: 429 }),
  },
];

for (const { name, send, late } of lostAnswers) {
  test(`adding: ${name} is lost, is not repeated, and allows another tap`, async () => {
    for (const kind of kinds) {
      const requests: string[] = [];
      let answer: Send = send;
      const app = openApp({
        ids: [idA],
        client: (clock) =>
          apiClient({
            clock,
            send: (address, options) => {
              requests.push(`${options.method} ${address} ${options.body ?? ""}`);
              return answer(address, options);
            },
          }),
      });
      const request =
        kind === "creation"
          ? 'POST /api/v1/players {"language":"id"}'
          : `POST /api/v1/players/recover {"code":"${code}"}`;
      const running = tap(app, kind);
      await nextTurn();
      if (late) {
        app.clock.pass(24_999);
        await nextTurn();
        assert.equal(app.actions.isRunning("adding", "new-profile"), true);
        app.clock.pass(1);
      }
      const { result, here } = await running;
      assert.deepEqual({ result, here }, { result: { kind: "lost" }, here: true });
      app.clock.pass(3_000_000);
      await nextTurn();
      assert.deepEqual(requests, [request]);
      assert.equal(content(app), listOf([idA]));
      assert.equal(app.screens.shown().number, 1);
      assert.equal(app.adding.waits[kind].isWaiting(), false);

      // The child taps again: one more request, and one more profile.
      answer = async (_, { method }) =>
        method === "GET"
          ? new Response(JSON.stringify(profileData))
          : new Response(createdText(idB), { status: kind === "creation" ? 201 : 200 });
      assertAdded(await tap(app, kind), "stored", idB);
      const expected = [request, request];
      if (kind === "recovery") {
        expected.push("GET /api/v1/players/me ");
      }
      assert.deepEqual(requests, expected);
      assert.equal(content(app), listOf([idA, idB]));
      assert.equal(app.opened.length, 1);
    }
  });
}

test("adding: a wrong code, a limit, a blocked recovery and a lost answer can be told apart", async () => {
  const outcomes = [
    { kind: "refused", code: "recovery_failed" },
    { kind: "refused", code: "rate_limited", waitSeconds: 20 },
    { kind: "refused", code: "recovery_blocked", waitSeconds: 300 },
    { kind: "lost" },
  ] as const;
  for (const outcome of outcomes) {
    const app = openApp({ ids: [idA] });
    app.screens.open("code-entry");
    const visit = app.screens.shown();
    const running = tap(app, "recovery");
    await nextTurn();
    app.fake.answer("recoverProfile", outcome);
    const { result, here } = await running;
    assert.deepEqual(result, outcome);
    assert.equal(here, true);
    assert.equal(app.screens.shown(), visit);
    assert.equal(app.adding.waits.recovery.isWaiting(), "waitSeconds" in outcome);
    assert.equal(content(app), listOf([idA]));
  }
});

test("adding: a refused code that is not limited can be sent again at once", async () => {
  const app = openApp();
  for (let time = 1; time <= 3; time += 1) {
    const running = tap(app, "recovery");
    await nextTurn();
    assert.equal(sent(app).length, time);
    app.fake.answer("recoverProfile", { kind: "refused", code: "recovery_failed" });
    await running;
  }
});

const limits = [
  { kind: "creation", code: "rate_limited" },
  { kind: "recovery", code: "rate_limited" },
  { kind: "recovery", code: "recovery_blocked" },
] as const;

for (const { kind, code: limit } of limits) {
  test(`adding: after ${limit} no ${kind} is sent before the time has passed, and none by itself`, async () => {
    const app = openApp({ ids: [idA] });
    const wait = app.adding.waits[kind];
    const told: boolean[] = [];
    wait.onChange(() => told.push(wait.isWaiting()));
    const running = tap(app, kind);
    await nextTurn();
    app.fake.answer(callOf[kind], { kind: "refused", code: limit, waitSeconds: 60 });
    await running;
    assertNotSent(await tap(app, kind), "waiting");
    // The wait does not belong to the screen.
    app.screens.open("map", handleOfId(idA));
    app.screens.open("code-entry");
    app.clock.pass(60_000);
    assertNotSent(await tap(app, kind), "waiting");
    assert.deepEqual(told, [true]);
    app.clock.pass(1_000);
    await nextTurn();
    assert.deepEqual(told, [true, false]);
    assert.deepEqual(sent(app), [callOf[kind]]);
    // Nothing about the wait is stored.
    assert.deepEqual(app.storage.content(), { [listKey]: listOf([idA]) });

    const again = tap(app, kind);
    await nextTurn();
    assert.equal(sent(app).length, 2);
    app.fake.answer(callOf[kind], { kind: "lost" });
    await again;
  });
}

test("adding: a limit on one action does not stop the other one", async () => {
  for (const kind of kinds) {
    const other = kind === "creation" ? "recovery" : "creation";
    const app = openApp();
    const running = tap(app, kind);
    await nextTurn();
    app.fake.answer(callOf[kind], { kind: "refused", code: "rate_limited", waitSeconds: 60 });
    await running;
    assert.equal(app.adding.waits[other].isWaiting(), false);
    const next = tap(app, other);
    await nextTurn();
    assert.deepEqual(sent(app), [callOf[kind], callOf[other]]);
    app.fake.answer(callOf[other], { kind: "lost" });
    await next;
  }
});

test("adding: a limit that is told after the child has left counts all the same", async () => {
  for (const kind of kinds) {
    const app = openApp({ ids: [idA] });
    const running = tap(app, kind);
    await nextTurn();
    app.screens.open("map", handleOfId(idA));
    app.fake.answer(callOf[kind], { kind: "refused", code: "rate_limited", waitSeconds: 60 });
    assert.equal((await running).here, false);
    app.screens.open("start");
    assertNotSent(await tap(app, kind), "waiting");
    assert.deepEqual(sent(app), [callOf[kind]]);
  }
});

test("adding: the wait has begun by the time the action has ended, so there is no moment for a tap", async () => {
  const app = openApp();
  const states: string[] = [];
  app.actions.onChange(() => {
    const running = app.actions.isRunning("adding", "new-profile");
    states.push(`${running ? "running" : "ended"}, ${app.adding.waits.creation.isWaiting()}`);
  });
  const action = tap(app, "creation");
  await nextTurn();
  app.fake.answer("createProfile", { kind: "refused", code: "rate_limited", waitSeconds: 1 });
  await action;
  assert.deepEqual(states, ["running, false", "ended, true"]);
});

test("adding: a limit without a readable time waits for a minute", async () => {
  for (const header of [undefined, "soon"]) {
    let requests = 0;
    const app = openApp({
      client: (clock) =>
        apiClient({
          clock,
          send: async () => {
            requests += 1;
            const headers = new Headers(header === undefined ? {} : { "Retry-After": header });
            return new Response(errorText("rate_limited"), { status: 429, headers });
          },
        }),
    });
    await tap(app, "creation");
    app.clock.pass(60_000);
    assertNotSent(await tap(app, "creation"), "waiting");
    assert.equal(requests, 1);
    app.clock.pass(1_000);
    await tap(app, "creation");
    assert.equal(requests, 2);
  }
});

// The ways in which the ID cannot be stored after the call. Each gives its end.
const storingFaults: readonly {
  name: string;
  reason: "failed" | "newer-data";
  begin: (app: App) => () => unknown;
}[] = [
  {
    name: "no space for the list",
    reason: "failed",
    begin: ({ storage }) => {
      storage.refusedKeys.add(listKey);
      return () => storage.refusedKeys.clear();
    },
  },
  {
    name: "a write lock that does not come",
    reason: "failed",
    begin: ({ locks }) => locks.hold(writeLockName),
  },
  {
    name: "a newer list",
    reason: "newer-data",
    begin: (app) => {
      writeElsewhere(app, listOf([idA], 2));
      return () => app.list.goOnWithNewerData();
    },
  },
];

for (const { name, reason, begin } of storingFaults) {
  test(`adding: ${name} after the call keeps the profile in memory, and another try stores it without a call`, async () => {
    for (const kind of kinds) {
      const app = openApp({ ids: [idA] });
      const running = tap(app, kind);
      await nextTurn();
      const stop = begin(app);
      app.fake.answer(callOf[kind], returned(idB));
      await nextTurn();
      app.clock.pass(5_000);
      const { result, here } = await running;
      assert.equal(result.kind, "not-saved");
      assert.ok(result.kind === "not-saved" && result.reason === reason);
      assert.equal(result.profile, handleOfId(idB));
      // The screen of the tap says so, and nothing has moved.
      assert.equal(here, true);
      assert.deepEqual(app.opened, []);
      assert.deepEqual(cards(app).at(-1), { id: idB, saved: false });
      assert.ok(!content(app)?.includes(idB));

      await stop();
      await nextTurn();
      assert.equal(await app.guarded.add(result.profile), "written");
      assert.equal(content(app), listOf([idA, idB]));
      assert.deepEqual(cards(app).at(-1), { id: idB, saved: true });
      assert.deepEqual(sent(app), [callOf[kind]]);
    }
  });
}

test("adding: the code of a profile that is stored already opens it, with no second entry", async () => {
  const app = openApp({ ids: [idA, idB, idC] });
  const running = tap(app, "recovery");
  await nextTurn();
  app.fake.answer("recoverProfile", returned(idB));
  await nextTurn();
  app.fake.answer("readProfile", reading);
  assertAdded(await running, "already-there", idB);
  assert.equal(content(app), listOf([idA, idB, idC]));
  assert.deepEqual(app.storage.written, [testKey]);
  assert.equal(app.opened.length, 1);
  assert.equal(app.screens.shown().profile, handleOfId(idB));
});

test("adding: a recovered profile that cannot be read leads to the start screen, where its card stands", async () => {
  const failures = [
    { kind: "lost" },
    { kind: "refused", code: "unknown" },
    { kind: "not-known" },
  ] as const;
  for (const failure of failures) {
    for (const [id, kind] of [
      [idB, "stored"],
      [idA, "already-there"],
    ] as const) {
      const app = openApp({ ids: [idA] });
      // Another profile is open.
      app.screens.open("settings", handleOfId(idC));
      app.screens.open("code-entry");
      const running = tap(app, "recovery");
      await nextTurn();
      app.fake.answer("recoverProfile", returned(id));
      await nextTurn();
      app.fake.answer("readProfile", failure);
      const end = await running;
      assertAdded(end, kind, id);
      assert.equal(end.here, false);
      assert.equal(app.screens.shown().screen, "start");
      assert.deepEqual(app.opened, []);
      assert.ok(cards(app).some((card) => card.id === id && card.saved));
      const marked = failure.kind === "not-known" ? [id] : [];
      assert.deepEqual(app.marked.map(idOfHandle), marked);
      assert.deepEqual(sent(app), ["recoverProfile", "readProfile"]);
    }
  }
});

test("adding: a new ID is checked for some seconds, and comes back when another page has written over it", async () => {
  for (const kind of kinds) {
    const app = openApp({ ids: [idA] });
    const running = tap(app, kind);
    await nextTurn();
    app.fake.answer(callOf[kind], returned(idB));
    await nextTurn();
    app.screens.open("start");
    await running;
    writeElsewhere(app, listOf([idA]));
    await nextTurn();
    assert.equal(content(app), listOf([idA, idB]));
    app.storage.values.set(listKey, listOf([idA]));
    app.clock.pass(5_000);
    await nextTurn();
    assert.equal(content(app), listOf([idA, idB]));
  }
});

test("adding: works without locks", async () => {
  for (const kind of kinds) {
    const app = openApp({ text: damaged, locks: undefined });
    const running = tap(app, kind);
    await nextTurn();
    app.fake.answer(callOf[kind], returned(idB));
    await nextTurn();
    if (kind === "recovery") {
      app.fake.answer("readProfile", reading);
    }
    assertAdded(await running, "stored", idB);
    assert.deepEqual(app.storage.content(), { [copyKey]: damaged, [listKey]: listOf([idA, idB]) });
    assert.equal(app.opened.length, 1);
  }
});

test("adding: making the actions, listening and passing time start nothing", async () => {
  const app = openApp();
  for (const wait of Object.values(app.adding.waits)) {
    wait.onChange(() => {});
  }
  app.clock.pass(100_000);
  await nextTurn();
  assert.deepEqual(app.steps, []);
  assert.deepEqual(app.storage.content(), {});
});

test("adding: no result and no printed object shows an ID or the code", async () => {
  const outcomes: readonly Added[] = [
    returned(idB),
    { kind: "lost" },
    { kind: "refused", code: "recovery_failed" },
    { kind: "refused", code: "recovery_blocked", waitSeconds: 5 },
  ];
  const values: unknown[] = [];
  for (const outcome of outcomes) {
    const app = openApp({ ids: [idA] });
    const running = tap(app, "recovery");
    await nextTurn();
    app.fake.answer("recoverProfile", outcome);
    await nextTurn();
    if (outcome.kind === "success") {
      app.fake.answer("readProfile", reading);
    }
    values.push(await running, app.adding);
  }
  const texts = inspect(values, { showHidden: true, depth: 9, getters: true });
  for (const secret of [idA.slice(0, 8), idB.slice(0, 8), code]) {
    assert.ok(!texts.includes(secret));
  }
});

test("adding: over many mixed steps every returned ID is in the list or in memory, and no refusal sends anything", async (t) => {
  // Always the same numbers, so that a failure can be repeated.
  let seed = 11;
  const pick = (count: number) => {
    seed = (seed * 48_271) % 2_147_483_647;
    return seed % count;
  };
  const count: Record<string, number> = {};
  const note = (name: string) => {
    count[name] = (count[name] ?? 0) + 1;
  };

  for (let round = 0; round < 400; round += 1) {
    const app = openApp({
      ids: [idA, idB, idC, idD].slice(0, pick(5)),
      ...(pick(4) === 0 ? { locks: undefined } : {}),
    });
    const expected = new Set(cards(app).map(({ id }) => id));
    const ends: AddingResult[] = [];
    const running: Promise<unknown>[] = [];
    const releases: (() => void)[] = [];
    let next = 0;
    for (let step = 0; step < 14; step += 1) {
      const kind = kinds[pick(2)] as Kind;
      const waiting = app.fake.calls.find((call) => !call.answered);
      switch (pick(7)) {
        case 0:
        case 1:
          running.push(tap(app, kind).then(({ result }) => ends.push(result)));
          break;
        case 2:
        case 3:
          if (waiting?.name === "readProfile") {
            waiting.answer(pick(2) === 0 ? reading : { kind: "lost" });
          } else if (waiting !== undefined && pick(4) > 0) {
            next += 1;
            const id = `${next}`.repeat(32).slice(0, 32);
            waiting.answer(returned(id));
            expected.add(id);
          } else {
            waiting?.answer({ kind: "refused", code: "rate_limited", waitSeconds: 3 });
          }
          break;
        case 4:
          app.screens.open(pick(2) === 0 ? "start" : "code-entry");
          break;
        case 5: {
          const name = pick(2) === 0 ? addLockName : writeLockName;
          if (!app.locks.held.has(name)) {
            releases.push(app.locks.hold(name));
          } else {
            releases.pop()?.();
          }
          break;
        }
        default:
          if (pick(2) === 0) {
            app.storage.refusedKeys.add(listKey);
          } else {
            app.storage.refusedKeys.clear();
          }
          app.clock.pass(pick(4) * 1_500);
      }
      if (pick(3) > 0) {
        await nextTurn();
      }
    }
    for (const release of releases) {
      release();
    }
    // Every open call is lost, and every wait ends.
    for (let turn = 0; turn < 4; turn += 1) {
      await nextTurn();
      for (const call of app.fake.calls.filter(({ answered }) => !answered)) {
        call.answer({ kind: "lost" });
      }
      app.clock.pass(30_000);
    }
    await Promise.all(running);
    assert.deepEqual(new Set(cards(app).map(({ id }) => id)), expected, `round ${round}`);
    for (const result of ends) {
      note(result.kind === "not-sent" ? result.reason : result.kind);
    }
    // Each call belongs to one tap that was not refused.
    const adding = sent(app).filter((name) => name !== "readProfile").length;
    assert.equal(adding, ends.filter((result) => result.kind !== "not-sent").length);
  }
  t.diagnostic(JSON.stringify(count));
  for (const kind of ["stored", "not-saved", "refused", "full", "left", "running", "waiting"]) {
    assert.ok((count[kind] ?? 0) >= 20, `${kind}: ${count[kind]}`);
  }
});
