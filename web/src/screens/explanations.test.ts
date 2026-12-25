import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";
import type { Profile } from "../api/outcome.ts";
import { FakeClient } from "../app/fakes.ts";
import { type ScreenName, screenNames } from "../app/navigation.ts";
import { type AppState, appState, type PageWindow } from "../app/state.ts";
import { signs } from "../art/index.ts";
import { languages } from "../keys.ts";
import { FakeClock, FakeLocks, FakeStorage } from "../storage/fakes.ts";
import { writeLockName } from "../storage/locks.ts";
import { handleOfId, type ListReading, type ProfileHandle } from "../storage/profiles.ts";
import { translations } from "../translations.ts";
import {
  type ExplanationControl,
  explanationOf,
  hasUnreadableData,
  notSavedName,
  offersSaving,
  openNotSaved,
  openUnreadableData,
} from "./explanations.ts";
import { cardFace } from "./picker.ts";
import { isCreating } from "./start.ts";

const { explanations: words } = translations;
const listKey = "stepwise.profiles";
const copyKey = `${listKey}.backup.1`;
const ids = ["a", "b", "c", "d"].map((one) => one.repeat(32)) as [string, string, string, string];
const [a, b, c] = ids.map(handleOfId) as [ProfileHandle, ProfileHandle, ProfileHandle];
const listOf = (some: readonly string[], version = 1) =>
  JSON.stringify({ version, profiles: some.map((id, at) => ({ id, mark: at + 1 })) });
const data: Profile = { nickname: "calm", avatar: "owl", language: "id" };
const didNotWork = { sign: signs.generalError, text: translations.errors.general };

interface Opened {
  readonly app: AppState;
  readonly fake: FakeClient;
  readonly storage: FakeStorage;
  readonly locks: FakeLocks;
  readonly clock: FakeClock;
  reloads(): number;
  // The controls that the screen offers now, by their pictures.
  offered(): string[];
  // Taps the one with this sign, which must be offered, and waits for what follows at once.
  tap(control: "reload" | "goOn" | "tryAgain"): Promise<void>;
  stored(): string | null;
}

// The whole app with a replaced browser.
function open(text?: string): Opened {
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
  let reloads = 0;
  const page = {
    reload() {
      reloads += 1;
    },
  };
  const controls = (): readonly ExplanationControl[] =>
    explanationOf(app.screens.shown(), app.shownList.read(), isCreating(app))?.controls ?? [];
  return {
    ...{ app, fake, storage, locks, clock },
    reloads: () => reloads,
    offered: () => controls().map(({ sign }) => sign.picture),
    async tap(name) {
      const control = controls().find(({ sign }) => sign === signs[name]);
      assert.ok(control, `no control ${name}`);
      control.onTap(app, app.screens.shown(), page);
      await nextTurn();
    },
    stored: () => storage.values.get(listKey) ?? null,
  };
}

const place = ({ app }: Opened) => app.screens.shown().screen;
const unsaved = ({ app }: Opened) => app.list.read().profiles.filter(({ saved }) => !saved).length;
const changing = ({ fake }: Opened) => fake.names().filter((name) => name !== "readProfile");

// A player that the server has made and that could not be stored, on its screen.
async function openWithNew(text: string | undefined, fault: "refused" | "newer") {
  const one = open(text);
  const before = one.stored();
  if (fault === "refused") {
    one.storage.refusedKeys.add(listKey);
  } else {
    one.storage.values.set(listKey, listOf([ids[1]], 2));
  }
  assert.equal(await one.app.guarded.add(a), fault === "newer" ? "newer-data" : "failed");
  openNotSaved(one.app, a);
  if (fault === "refused") {
    assert.equal(one.stored(), before);
  }
  return one;
}

test("explanations: each screen has its pictures, its text and its controls, and no other screen has any", () => {
  const list = (state: ListReading["state"], ...saved: boolean[]): ListReading => ({
    state,
    profiles: saved.map((one, at) => ({
      handle: [a, b, c][at] as ProfileHandle,
      mark: at + 1,
      saved: one,
    })),
  });
  const { full, settings, deletePlayer, noStorage, damagedData, reload, notSaved } = signs;
  const { goOn, tryAgain } = signs;
  type Wanted = [ScreenName, ListReading, unknown[], object, unknown[]];
  const wanted: Wanted[] = [
    ["full-browser", list("fine", true), [full, settings, deletePlayer], words.full, []],
    ["no-storage", list("unreachable"), [noStorage], words.noStorage, []],
    ["damaged-data", list("damaged"), [damagedData], words.damaged, []],
    ["newer-data", list("newer", true), [reload], words.newer, [reload, goOn]],
    ["newer-data", list("newer", true, false), [notSaved], words.newerAndNotSaved, [goOn]],
    ["not-saved", list("fine", false), [notSaved], words.notSaved, [tryAgain]],
    ["not-saved", list("damaged", false), [notSaved], words.notSaved, [tryAgain]],
    ["not-saved", list("unreachable", false), [notSaved], words.notSaved, [tryAgain]],
    ["not-saved", list("newer", false, true), [notSaved], words.notSavedForNewer, [goOn]],
  ];
  for (const [screen, reading, pictures, text, controls] of wanted) {
    const found = explanationOf({ screen, profile: a }, reading, false);
    assert.deepEqual(found?.pictures, pictures, screen);
    assert.equal(found?.text, text, screen);
    assert.deepEqual(
      found?.controls.map(({ sign }) => sign),
      controls,
      screen,
    );
  }
  // Stored by now, or not in the list: then nothing is claimed about it.
  for (const reading of [list("fine", true), list("fine", true, false), list("nothing")]) {
    assert.equal(explanationOf({ screen: "not-saved", profile: a }, reading, false), undefined);
  }
  // While it is stored and opened the explanation stays.
  const during = explanationOf({ screen: "not-saved", profile: a }, list("fine", true), true);
  assert.equal(during?.text, words.notSaved);
  const others = screenNames.filter((name) => !wanted.some(([screen]) => screen === name));
  assert.equal(others.length, screenNames.length - 5);
  for (const screen of others) {
    assert.equal(explanationOf({ screen, profile: a }, list("newer", false), false), undefined);
  }
});

test("explanations: 'go on' has a place that no other control has", () => {
  const placesOf = (picture: string) => {
    const readings: ListReading[] = [true, false].flatMap((saved) =>
      (["fine", "newer"] as const).map((state) => ({
        state,
        profiles: [{ handle: a, mark: 1, saved }],
      })),
    );
    return new Set(
      readings
        .flatMap((reading) =>
          (["newer-data", "not-saved"] as const).flatMap(
            (screen) => explanationOf({ screen, profile: a }, reading, false)?.controls ?? [],
          ),
        )
        .filter(({ sign }) => sign.picture === picture)
        .map((one) => one.place),
    );
  };
  assert.deepEqual([...placesOf(signs.goOn.picture)], ["right"]);
  assert.deepEqual([...placesOf(signs.reload.picture)], ["left"]);
  assert.deepEqual([...placesOf(signs.tryAgain.picture)], ["middle"]);
});

test("explanations: no text has a technical word, sounds like a lock or offers to take a player's place", () => {
  const forbidden =
    /server|browser|peramban|\bdata\b|storage|penyimpanan|versi|error|galat|kunci|sandi|lock|password|ganti|replace|\bID\b/i;
  for (const [name, text] of Object.entries(words)) {
    for (const language of languages) {
      assert.doesNotMatch(text[language], forbidden, name);
    }
  }
  assert.match("Versi baru", forbidden);
  // Only what leads to a reload speaks of it, and never where a player could be lost.
  const reload = /buka lagi|again first/i;
  assert.deepEqual(
    Object.entries(words)
      .filter(([, text]) => languages.some((language) => reload.test(text[language])))
      .map(([name]) => name),
    ["newer"],
  );
});

test("explanations: a player that is not saved is read once for its signs, and one that is known is not", async () => {
  const one = await openWithNew(undefined, "refused");
  assert.deepEqual([place(one), one.app.screens.shown().profile === a], ["not-saved", true]);
  assert.deepEqual(one.fake.names(), ["readProfile"]);
  one.fake.answer("readProfile", { kind: "success", data });
  await nextTurn();
  assert.deepEqual(one.app.cards.looksOf(a), { nickname: "calm", avatar: "owl" });
  assert.equal(place(one), "not-saved");
  openNotSaved(one.app, a);
  assert.deepEqual(one.fake.names(), ["readProfile"]);
});

test("explanations: another try that works stores the player and opens it, and one that fails says so and loses nothing", async () => {
  const one = await openWithNew(listOf([ids[1]]), "refused");
  one.fake.answer("readProfile", { kind: "success", data });
  await nextTurn();
  const visit = one.app.screens.shown();
  for (const _ of [1, 2]) {
    await one.tap("tryAgain");
    assert.equal(one.app.messages.shown()?.text, didNotWork.text);
    assert.equal(one.app.screens.shown(), visit);
    assert.equal(unsaved(one), 1);
    assert.equal(one.stored(), listOf([ids[1]]));
  }
  one.storage.refusedKeys.clear();
  await one.tap("tryAgain");
  assert.equal(one.app.messages.shown(), undefined);
  assert.equal(place(one), "pathway");
  assert.equal(one.app.screens.shown().profile, a);
  assert.equal(one.stored(), listOf([ids[1], ids[0]]));
  assert.deepEqual(changing(one), []);
});

test("explanations: 'try again' never writes over a newer list, and then 'go on' is offered in its place", async () => {
  const one = await openWithNew(undefined, "refused");
  one.storage.refusedKeys.clear();
  const newer = listOf([ids[1]], 2);
  // The screen still shows "try again" when the list becomes a newer one.
  const visit = one.app.screens.shown();
  const [again] = explanationOf(visit, one.app.shownList.read(), false)?.controls ?? [];
  one.storage.values.set(listKey, newer);
  again?.onTap(one.app, visit, { reload: () => assert.fail("a reload") });
  await nextTurn();
  assert.equal(one.stored(), newer);
  assert.equal(one.storage.values.has(copyKey), false);
  assert.equal(place(one), "not-saved");
  assert.notEqual(one.app.screens.shown(), visit);
  assert.deepEqual(one.offered(), [signs.goOn.picture]);
  assert.equal(one.app.messages.shown()?.text, didNotWork.text);
});

test("explanations: 'go on' on both screens copies the newer list, writes it and stores every player that is not saved", async () => {
  for (const screen of ["not-saved", "newer-data"] as const) {
    const one = await openWithNew(undefined, "newer");
    const newer = one.stored() ?? "";
    // A second one, and a third that has the list already.
    assert.equal(await one.app.guarded.add(c), "newer-data");
    assert.equal(await one.app.guarded.add(b), "already-there");
    one.fake.answer("readProfile", { kind: "success", data });
    await nextTurn();
    if (screen === "newer-data") {
      one.app.screens.open("newer-data");
    }
    assert.deepEqual(one.offered(), [signs.goOn.picture], screen);
    await one.tap("goOn");
    assert.equal(one.stored(), listOf([ids[1], ids[0], ids[2]]), screen);
    assert.equal(one.storage.values.get(copyKey), newer, screen);
    assert.equal(unsaved(one), 0, screen);
    assert.equal(place(one), screen === "not-saved" ? "pathway" : "start");
    assert.deepEqual(changing(one), []);
    assert.equal(one.reloads(), 0);
  }
});

test("explanations: 'go on' that cannot write says so and changes nothing, and one that stores no player leads to it", async () => {
  for (const screen of ["not-saved", "newer-data"] as const) {
    const one = await openWithNew(undefined, "newer");
    const newer = one.stored();
    if (screen === "newer-data") {
      one.app.screens.open("newer-data");
    }
    one.storage.refusedKeys.add(copyKey);
    await one.tap("goOn");
    assert.equal(one.app.messages.shown()?.text, didNotWork.text, screen);
    assert.equal(place(one), screen);
    assert.equal(one.stored(), newer);
    assert.equal(unsaved(one), 1);

    // The list is written once, and then the storage takes no more.
    one.storage.refusedKeys.clear();
    one.storage.watch = (member) => {
      if (member === "setItem" && one.storage.written.at(-1) === listKey) {
        one.storage.refusedKeys.add(listKey);
      }
    };
    await one.tap("goOn");
    assert.equal(one.stored(), listOf([ids[1]]), screen);
    assert.equal(unsaved(one), 1);
    assert.equal(place(one), "not-saved");
    assert.equal(one.app.screens.shown().profile, a);
    assert.deepEqual(one.offered(), [signs.tryAgain.picture]);
  }
});

test("explanations: a reload is offered and done only when no player is in memory only and none is on its way", async () => {
  const one = open(listOf([ids[1]], 2));
  one.app.screens.open("newer-data");
  const visit = one.app.screens.shown();
  const [reload] = explanationOf(visit, one.app.shownList.read(), false)?.controls ?? [];
  assert.equal(reload?.sign, signs.reload);
  await one.tap("reload");
  assert.equal(one.reloads(), 1);
  assert.equal(one.stored(), listOf([ids[1]], 2));

  const never = { reload: () => assert.fail("a reload") };
  // A creation runs: its answer would be lost with the page.
  one.storage.values.set(listKey, listOf([ids[1]]));
  one.app.screens.open("start");
  const end = one.app.adding.create();
  await nextTurn();
  one.storage.values.set(listKey, listOf([ids[1]], 2));
  one.app.screens.open("newer-data");
  assert.equal(isCreating(one.app), true);
  reload?.onTap(one.app, one.app.screens.shown(), never);
  one.fake.answer("createProfile", {
    kind: "success",
    data: { profile: a, nickname: "calm", avatar: "owl" },
  });
  assert.equal((await end).result.kind, "not-saved");
  assert.equal(place(one), "newer-data");
  // Now it is there, in memory only.
  assert.deepEqual(one.offered(), [signs.goOn.picture]);
  reload?.onTap(one.app, one.app.screens.shown(), never);
  assert.equal(unsaved(one), 1);
});

test("explanations: a player that cannot be read after another try leads to its card", async () => {
  const one = await openWithNew(undefined, "refused");
  one.fake.answer("readProfile", { kind: "lost" });
  await nextTurn();
  one.storage.refusedKeys.clear();
  await one.tap("tryAgain");
  assert.equal(one.stored(), listOf([ids[0]]));
  // It is being read again, and the screen stays as it is so long.
  assert.equal(place(one), "not-saved");
  assert.equal(one.app.waiting.isShown(), true);
  assert.deepEqual(one.offered(), [signs.tryAgain.picture]);
  one.fake.answer("readProfile", { kind: "lost" });
  await nextTurn();
  assert.equal(place(one), "start");
  assert.equal(one.app.waiting.isShown(), false);
  assert.equal(one.stored(), listOf([ids[0]]));
});

test("explanations: another try that waits for the lock shows it, runs once, and stores the player also after the child has left", async () => {
  const one = await openWithNew(undefined, "refused");
  one.fake.answer("readProfile", { kind: "success", data });
  await nextTurn();
  one.storage.refusedKeys.clear();
  // Held for longer than the wait: nothing is written, also when it comes free.
  let release = one.locks.hold(writeLockName);
  await one.tap("tryAgain");
  assert.equal(one.app.waiting.isShown(), true);
  await one.tap("tryAgain");
  one.clock.pass(5_000);
  await nextTurn();
  assert.equal(one.app.waiting.isShown(), false);
  assert.equal(one.app.messages.shown()?.text, didNotWork.text);
  release();
  await nextTurn();
  assert.equal(one.stored(), null);
  assert.equal(unsaved(one), 1);

  release = one.locks.hold(writeLockName);
  await one.tap("tryAgain");
  // What the try before has said is gone as soon as the next one begins.
  assert.equal(one.app.messages.shown(), undefined);
  one.app.screens.goBack("start");
  one.app.screens.open("code-entry");
  release();
  await nextTurn();
  assert.equal(one.stored(), listOf([ids[0]]));
  assert.equal(place(one), "code-entry");
  assert.equal(one.app.messages.shown(), undefined);
});

test("explanations: the card of a player says that it is not saved, but not when the player does not exist", () => {
  const looks = { nickname: "calm", avatar: "owl" };
  for (const [saved, kind, wanted] of [
    [false, "reading", true],
    [false, "not-readable", true],
    [false, "unknown", false],
    [false, "not-removed", false],
    [true, "reading", false],
    [true, "unknown", false],
  ] as const) {
    assert.equal(offersSaving(saved, { kind }), wanted, `${kind}, ${saved}`);
  }
  assert.equal(offersSaving(false, { kind: "known", looks }), true);
  const face = cardFace({ kind: "known", looks }, looks);
  assert.equal(notSavedName(face, 2, "id"), "Belum tersimpan, Burung Hantu, Tenang, Tanda 2");
  assert.equal(notSavedName(face, 2, "en"), "Not saved yet, Owl, Calm, Sign 2");
});

test("explanations: only unreadable data has the notice, whatever is left of it, and the notice opens its screen", () => {
  const damaged = [
    "",
    "nothing",
    "{}",
    '{"version":1}',
    '{"version":0,"profiles":[]}',
    listOf([ids[0], "zz"]),
  ];
  for (const text of damaged) {
    const one = open(text);
    assert.equal(hasUnreadableData(one.app.shownList.read()), true, text);
    openUnreadableData(one.app);
    assert.equal(place(one), "damaged-data");
    assert.equal(one.stored(), text);
    assert.equal(one.storage.values.size, 1);
  }
  for (const text of [undefined, listOf([]), listOf([ids[0]]), listOf([ids[0]], 2)]) {
    assert.equal(hasUnreadableData(open(text).app.shownList.read()), false, text);
  }
});
