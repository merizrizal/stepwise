import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";
import { FakeClient } from "../app/fakes.ts";
import type { Visit } from "../app/navigation.ts";
import { type AppState, appState, type PageWindow } from "../app/state.ts";
import { pathwayPictures } from "../art/index.ts";
import type { Language, Pathway } from "../keys.ts";
import { FakeClock, FakeLocks, FakeStorage } from "../storage/fakes.ts";
import { writeLockName } from "../storage/locks.ts";
import { handleOfId, type ProfileHandle } from "../storage/profiles.ts";
import { choosePathway, pathwayChoices } from "./pathway-choice.ts";

const listKey = "stepwise.profiles";
const ids = ["a", "b", "c"].map((one) => one.repeat(32)) as [string, string, string];
const [a, b, c] = ids.map(handleOfId) as [ProfileHandle, ProfileHandle, ProfileHandle];
// One entry for each given pathway, in the order of the IDs.
const listOf = (some: readonly (Pathway | undefined)[], version = 1) =>
  JSON.stringify({
    version,
    profiles: some.map((pathway, at) => ({
      id: ids[at],
      mark: at + 1,
      ...(pathway === undefined ? {} : { pathway }),
    })),
  });

type ChoiceVisit = Visit & { readonly profile: ProfileHandle };

interface Opened {
  readonly app: AppState;
  readonly fake: FakeClient;
  readonly storage: FakeStorage;
  readonly locks: FakeLocks;
  readonly clock: FakeClock;
  // Opens the choice for a profile.
  open(profile: ProfileHandle): ChoiceVisit;
  // The pathways that are marked for a profile.
  marked(profile: ProfileHandle): Pathway[];
  stored(): string | undefined;
  // The screen, whose it is, and the pathway of the map.
  place(): unknown[];
}

// The whole app with a replaced browser.
function openApp(text?: string): Opened {
  const storage = new FakeStorage(text === undefined ? {} : { [listKey]: text });
  const locks = new FakeLocks();
  const clock = new FakeClock();
  const browser = Object.assign(new EventTarget(), {
    localStorage: storage,
    navigator: { locks, storage: undefined },
    document: { documentElement: { lang: "" } },
    setTimeout: clock.setTimeout.bind(clock),
    clearTimeout: clock.clearTimeout.bind(clock),
  });
  const fake = new FakeClient();
  const app = appState(browser as unknown as PageWindow, fake.client);
  return {
    ...{ app, fake, storage, locks, clock },
    open(profile) {
      app.screens.open("pathway", profile);
      return app.screens.shown() as ChoiceVisit;
    },
    marked: (profile) =>
      pathwayChoices(profile, app.shownList.read(), "id")
        .filter(({ isLast }) => isLast)
        .map(({ pathway }) => pathway),
    stored: () => storage.values.get(listKey),
    place() {
      const { screen, profile } = app.screens.shown();
      return [screen, ids[[a, b, c].indexOf(profile as ProfileHandle)], app.place.pathway()];
    },
  };
}

test("pathway choice: both pathways have a picture, a word, ages in numerals and one name, in both languages", () => {
  const wanted: Record<Language, [string, string][]> = {
    id: [
      ["Penjelajah", "Penjelajah, 6–9"],
      ["Pembangun", "Pembangun, 9–12"],
    ],
    en: [
      ["Explorer", "Explorer, 6–9"],
      ["Builder", "Builder, 9–12"],
    ],
  };
  const { app } = openApp(listOf([undefined]));
  for (const language of ["id", "en"] as const) {
    const [first, second] = wanted[language];
    assert.deepEqual(pathwayChoices(a, app.shownList.read(), language), [
      {
        pathway: "explorer",
        picture: pathwayPictures.explorer,
        word: first?.[0],
        ages: "6–9",
        name: first?.[1],
        isLast: false,
      },
      {
        pathway: "builder",
        picture: pathwayPictures.builder,
        word: second?.[0],
        ages: "9–12",
        name: second?.[1],
        isLast: false,
      },
    ]);
  }
});

test("pathway choice: the mark is the last pathway of this very profile, and without one there is none", () => {
  const one = openApp(listOf(["builder", undefined, "explorer"]));
  assert.deepEqual([a, b, c].map(one.marked), [["builder"], [], ["explorer"]]);
  // The entries change their places, and one has a pathway that nobody knows.
  one.storage.values.set(
    listKey,
    `{"version":1,"profiles":[{"id":"${ids[2]}","mark":1,"pathway":"pilot"},{"id":"${ids[0]}","mark":2,"pathway":"explorer"}]}`,
  );
  assert.deepEqual([a, b, c].map(one.marked), [["explorer"], [], []]);
  one.storage.throwing.add("getItem");
  assert.deepEqual(one.marked(a), []);
});

test("pathway choice: a tap opens the map in the same moment, before the save has begun, and saves then", async () => {
  for (const pathway of ["explorer", "builder"] as const) {
    const one = openApp(listOf(["explorer", "builder", undefined]));
    const visit = one.open(c);
    const steps: string[] = [];
    one.app.screens.onChange(() => steps.push("map"));
    one.storage.watch = (member) => {
      if (member === "setItem") {
        steps.push("write");
      }
    };
    choosePathway(one.app, visit, pathway);
    assert.deepEqual(one.place(), ["map", ids[2], pathway]);
    assert.deepEqual(steps.slice(0, 1), ["map"]);
    await nextTurn();
    assert.deepEqual(steps, ["map", "write"]);
    assert.equal(one.stored(), listOf(["explorer", "builder", pathway]));
    assert.deepEqual([a, b, c].map(one.marked), [["explorer"], ["builder"], [pathway]]);
    assert.deepEqual(one.fake.names(), []);
  }
});

test("pathway choice: a save that waits for another tab delays nothing, also when it never comes to its turn", async () => {
  const before = listOf(["explorer"]);
  for (const isInTime of [true, false]) {
    const one = openApp(before);
    const release = one.locks.hold(writeLockName);
    choosePathway(one.app, one.open(a), "builder");
    assert.deepEqual(one.place(), ["map", ids[0], "builder"]);
    await nextTurn();
    assert.equal(one.app.waiting.isShown(), false);
    assert.equal(one.stored(), before);
    if (!isInTime) {
      one.clock.pass(5_000);
      await nextTurn();
    }
    release();
    await nextTurn();
    assert.equal(one.stored(), isInTime ? listOf(["builder"]) : before);
    assert.deepEqual(one.place(), ["map", ids[0], "builder"]);
    assert.equal(one.app.messages.shown(), undefined);
  }
});

test("pathway choice: a save that fails says nothing and changes nothing, and the map is open", async () => {
  const before = listOf(["explorer", undefined]);
  const faults: Record<string, (storage: FakeStorage) => void> = {
    "a refused list": (storage) => void storage.refusedKeys.add(listKey),
    "no space": (storage) => {
      storage.space = 0;
    },
    "writes that are ignored": (storage) => {
      storage.ignoresWrites = true;
    },
    "a storage that throws": (storage) => {
      storage.throwing.add("getItem").add("setItem");
    },
  };
  for (const [name, fault] of Object.entries(faults)) {
    const one = openApp(before);
    const visit = one.open(a);
    fault(one.storage);
    choosePathway(one.app, visit, "builder");
    await nextTurn();
    assert.deepEqual(one.place(), ["map", ids[0], "builder"], name);
    assert.equal(one.app.messages.shown(), undefined, name);
    assert.equal(one.app.waiting.isShown(), false, name);
    assert.deepEqual(one.storage.content(), { [listKey]: before }, name);
    one.storage.throwing.clear();
    assert.deepEqual([a, b].map(one.marked), [["explorer"], []], name);
  }
});

test("pathway choice: over a newer list the map opens, and neither the list nor a copy is written", async () => {
  const newer = listOf(["explorer"], 2);
  const one = openApp(newer);
  choosePathway(one.app, one.open(a), "builder");
  await nextTurn();
  assert.deepEqual(one.place(), ["map", ids[0], "builder"]);
  assert.deepEqual(one.storage.content(), { [listKey]: newer });
  assert.deepEqual(one.storage.written, []);
  assert.deepEqual(one.marked(a), ["explorer"]);
  assert.equal(one.app.messages.shown(), undefined);
});

test("pathway choice: a player that is in memory only has its mark, and the next try stores it with the player", async () => {
  const one = openApp(listOf([undefined]));
  one.storage.refusedKeys.add(listKey);
  assert.equal(await one.app.guarded.add(b), "failed");
  choosePathway(one.app, one.open(b), "builder");
  await nextTurn();
  assert.deepEqual(one.place(), ["map", ids[1], "builder"]);
  assert.equal(one.stored(), listOf([undefined]));
  assert.deepEqual([a, b].map(one.marked), [[], ["builder"]]);
  one.storage.refusedKeys.clear();
  assert.equal(await one.app.guarded.add(b), "written");
  assert.equal(one.stored(), listOf([undefined, "builder"]));
});

test("pathway choice: a second tap in the same moment chooses no other one, and one that comes late does nothing", async () => {
  const one = openApp(listOf([undefined, undefined]));
  const visit = one.open(a);
  choosePathway(one.app, visit, "explorer");
  const map = one.app.screens.shown();
  choosePathway(one.app, visit, "builder");
  await nextTurn();
  assert.equal(one.app.screens.shown(), map);
  assert.deepEqual(one.place(), ["map", ids[0], "explorer"]);
  // Another child has the choice now.
  one.open(b);
  choosePathway(one.app, visit, "builder");
  await nextTurn();
  assert.deepEqual(one.place(), ["pathway", ids[1], undefined]);
  assert.equal(one.stored(), listOf(["explorer", undefined]));
});
