import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";
import { inspect } from "node:util";
import type { Outcome, Profile } from "../api/outcome.ts";
import { FakeClock, FakeLocks, FakeStorage } from "../storage/fakes.ts";
import { guardedList, type StorageEvents } from "../storage/guards.ts";
import { languageKey } from "../storage/language.ts";
import { writeLockName } from "../storage/locks.ts";
import {
  handleOfId,
  type ProfileHandle,
  type ProfileList,
  profileList,
} from "../storage/profiles.ts";
import { type AddingAction, type ProfileAdding, profileAdding } from "./adding.ts";
import { type CardState, type ProfileCards, profileCards } from "./cards.ts";
import { FakeClient } from "./fakes.ts";
import {
  type LanguageAction,
  type LanguageSaving,
  languageSaving,
  type PageLanguage,
  pageLanguage,
} from "./language-saving.ts";
import { type ScreenNavigation, screenNames, screenNavigation } from "./navigation.ts";
import { type RunningActions, runningActions } from "./ownership.ts";
import { type CodeAction, type RecoveryCodes, recoveryCodes } from "./recovery-code.ts";
import {
  type ProfileRemoving,
  profileRemoving,
  type RemovingAction,
  type RemovingEnd,
} from "./removing.ts";

const ids = ["a", "b", "c", "d"].map((one) => one.repeat(32)) as [string, string, string, string];
const [idA, idB] = ids;
const zeros = "0".repeat(32);
const all = ids.map(handleOfId) as [ProfileHandle, ProfileHandle, ProfileHandle, ProfileHandle];
const [a, b] = all;
const nameOf = (profile: unknown) =>
  ["a", "b", "c", "d"][all.indexOf(profile as ProfileHandle)] ?? "nobody";

const listKey = "stepwise.profiles";
const copyKey = "stepwise.profiles.backup.1";
const entryOf = (id: string) => `{"id":"${id}","mark":${ids.indexOf(id) + 1}}`;
const listOf = (...some: readonly string[]) =>
  `{"version":1,"profiles":[${some.map(entryOf).join(",")}]}`;
// An older damaged text that holds two of the IDs.
const copyOf = (first: string, second: string) => `{"profiles":[["${first}"],["${second}"`;

type Action = AddingAction | LanguageAction | CodeAction | RemovingAction;

interface App {
  readonly storage: FakeStorage;
  readonly locks: FakeLocks;
  readonly clock: FakeClock;
  readonly list: ProfileList;
  readonly screens: ScreenNavigation;
  readonly actions: RunningActions<Action>;
  readonly fake: FakeClient;
  readonly page: PageLanguage;
  readonly cards: ProfileCards;
  readonly languages: LanguageSaving;
  readonly codes: RecoveryCodes;
  readonly adding: ProfileAdding;
  readonly removing: ProfileRemoving;
}

// The real modules together, as one page has them, with a copy of an older text.
function openApp(text: string = listOf(...ids.slice(0, 3))): App {
  const storage = new FakeStorage({
    [listKey]: text,
    [copyKey]: copyOf(idA, idB),
    [languageKey]: "en",
  });
  const clock = new FakeClock();
  const locks = new FakeLocks();
  const access = { storage: () => storage, locking: { locks, clock } };
  const list = profileList(access);
  const events = new EventTarget() as unknown as StorageEvents;
  const guarded = guardedList({ list, events, clock, persistence: undefined });
  const screens = screenNavigation();
  const actions = runningActions<Action>();
  const fake = new FakeClient();
  const { client } = fake;
  const page = pageLanguage(() => storage);
  const cards: ProfileCards = profileCards({
    ...{ client, list, screens },
    languages: {
      chosenFor: (profile) => languages.chosenFor(profile),
      showFor: (profile, one) => languages.showFor(profile, one),
    },
  });
  const languages: LanguageSaving = languageSaving({ client, screens, actions, page, cards });
  const codes = recoveryCodes({ client, screens, actions, cards });
  const adding = profileAdding({
    ...{ client, list, guarded, access, screens, actions },
    shownLanguage: page.shown,
    openProfile: cards.openProfile,
    saveLanguage: languages.chooseFor,
    markUnknown: cards.markUnknown,
  });
  const removing = profileRemoving({ client, list, screens, actions, cards, languages, codes });
  return {
    ...{ storage, locks, clock, list, screens, actions, fake, page, cards, languages, codes },
    ...{ adding, removing },
  };
}

const profile: Profile = { nickname: "sunny", avatar: "fox", language: "en" };
const given: Outcome<Profile> = { kind: "success", data: profile };
const deleted = { kind: "success", data: "deleted" } as const;
const notKnown = { kind: "not-known" } as const;
const lost = { kind: "lost" } as const;
const refused = { kind: "refused", code: "unknown" } as const;
const unread: CardState = { kind: "reading" };
const known: CardState = { kind: "known", looks: { nickname: "sunny", avatar: "fox" } };

const place = ({ screens }: App) =>
  `${screens.shown().screen} of ${nameOf(screens.shown().profile)}`;
const text = ({ storage }: App) => storage.content()[listKey];
const names = ({ list }: App) => list.read().profiles.map(({ handle }) => nameOf(handle));
const deletions = ({ fake }: App) =>
  fake.calls.filter(({ name }) => name === "deleteProfile").map(({ given: [one] }) => nameOf(one));
const kindOf = async (end: Promise<RemovingEnd>) => (await end).result;
// What another tab writes.
const setText = ({ storage }: App, next: string) => void storage.values.set(listKey, next);

// Opens a profile and the question about its deletion.
function askDeletion(app: App, whom: ProfileHandle = a): void {
  app.cards.openProfile(whom, profile);
  app.screens.open("settings", whom);
  app.screens.open("deletion", whom);
}

// The question about a card that the server does not know.
function askRemoval(app: App, whom: ProfileHandle = a): void {
  app.cards.markUnknown(whom);
  app.screens.open("card-removal", whom);
}

async function answer(app: App, outcome: Outcome<"deleted">): Promise<void> {
  // Steps before and after the call can wait for a lock.
  await nextTurn();
  app.fake.answer("deleteProfile", outcome);
  await nextTurn();
}

// The storage without the first profile, copies included.
const withoutA = (...others: readonly string[]) => ({
  [listKey]: listOf(...others),
  [copyKey]: copyOf(zeros, idB),
  [languageKey]: "en",
});

test("removing: the questions send nothing and change nothing, also when they are left", async () => {
  const app = openApp();
  const before = app.storage.content();
  askDeletion(app);
  app.screens.goBack("settings");
  askRemoval(app, b);
  app.screens.goBack("start");
  await nextTurn();
  assert.deepEqual(app.fake.calls, []);
  assert.deepEqual(app.storage.content(), before);
});

test("removing: a confirmation without its question on the screen does nothing", async () => {
  for (const screen of screenNames) {
    const app = openApp();
    const before = app.storage.content();
    app.cards.markUnknown(a);
    app.screens.open(screen as "map", a);
    const nothing = { result: { kind: "not-begun", reason: "no-question" }, here: false };
    if (screen !== "deletion") {
      assert.deepEqual(await app.removing.confirmDeletion(), nothing, screen);
    }
    if (screen !== "card-removal") {
      assert.deepEqual(await app.removing.confirmCardRemoval(), nothing, screen);
    }
    assert.deepEqual(app.fake.calls, []);
    assert.deepEqual(app.storage.content(), before);
  }
});

test("removing: a confirmed deletion with 204 or 401 takes the ID out of the list and every copy, and leads to the start screen", async () => {
  for (const outcome of [deleted, notKnown]) {
    const app = openApp();
    const before = app.storage.content();
    askDeletion(app);
    const end = app.removing.confirmDeletion();
    await nextTurn();
    assert.equal(app.actions.isRunning("removing", a), true);
    // Nothing goes before the answer.
    assert.deepEqual(app.storage.content(), before);
    await answer(app, outcome);
    assert.deepEqual(await end, { result: { kind: "removed" }, here: false });
    assert.deepEqual(app.storage.content(), withoutA(ids[1], ids[2]));
    assert.deepEqual(names(app), ["b", "c"]);
    assert.equal(place(app), "start of nobody");
    assert.deepEqual(app.fake.names(), ["deleteProfile"]);
    // No mark is left behind.
    assert.deepEqual(app.cards.stateOf(a), unread);
    assert.equal(app.cards.looksOf(a), undefined);
  }
});

test("removing: a deletion that is lost or refused keeps the ID, says so, and only the child tries again", async () => {
  for (const outcome of [lost, refused]) {
    const app = openApp();
    const before = app.storage.content();
    askDeletion(app);
    const visit = app.screens.shown();
    const end = app.removing.confirmDeletion();
    await answer(app, outcome);
    assert.deepEqual(await end, { result: outcome, here: true });
    assert.deepEqual(app.storage.content(), before);
    assert.equal(app.screens.shown(), visit);
    assert.deepEqual(app.cards.stateOf(a), known);
    await nextTurn();
    assert.deepEqual(deletions(app), ["a"]);

    // The server had deleted it after all.
    const again = app.removing.confirmDeletion();
    await answer(app, notKnown);
    assert.deepEqual(await kindOf(again), { kind: "removed" });
    assert.deepEqual(deletions(app), ["a", "a"]);
    assert.deepEqual(app.storage.content(), withoutA(ids[1], ids[2]));
  }
});

test("removing: a late answer settles the storage and moves only a child who still has this profile open", async () => {
  const leavings: readonly (readonly [(app: App) => void, "stays" | "moves"])[] = [
    [({ cards }) => cards.openProfile(b, { ...profile, language: "id" }), "stays"],
    [({ screens }) => screens.open("start"), "stays"],
    [({ screens }) => screens.open("card-removal", b), "stays"],
    [({ screens }) => screens.goBack("settings"), "moves"],
    [({ screens }) => screens.open("code-entry"), "moves"],
    [({ screens }) => screens.open("deletion", a), "moves"],
    [
      ({ screens, cards }) => {
        screens.open("start");
        cards.openProfile(a, profile);
      },
      "moves",
    ],
  ];
  for (const [leave, move] of leavings) {
    for (const outcome of [deleted, notKnown, lost, refused]) {
      const app = openApp();
      askDeletion(app);
      const end = app.removing.confirmDeletion();
      await nextTurn();
      leave(app);
      const visit = app.screens.shown();
      const language = app.page.shown();
      await answer(app, outcome);
      const { here } = await end;
      assert.equal(here, false);
      assert.equal(app.page.shown(), language);
      const isGone = outcome === deleted || outcome === notKnown;
      assert.deepEqual(names(app), isGone ? ["b", "c"] : ["a", "b", "c"]);
      if (isGone && move === "moves") {
        assert.equal(place(app), "start of nobody");
      } else {
        assert.equal(app.screens.shown(), visit);
      }
    }
  }
});

test("removing: only the confirmed profile goes when another tab has changed the list meanwhile", async () => {
  const [, second, third, fourth] = ids;
  // Entries before it went, others came, the order is another one, or it is gone.
  for (const [now, left] of [
    [
      [second, idA, third],
      [second, third],
    ],
    [[third, idA], [third]],
    [[idA, fourth], [fourth]],
    [
      [fourth, third, second, idA],
      [fourth, third, second],
    ],
    [
      [second, third],
      [second, third],
    ],
    [[], []],
  ] as const) {
    const byDeletion = openApp(listOf(idA, second, third));
    askDeletion(byDeletion);
    const deletion = byDeletion.removing.confirmDeletion();
    await nextTurn();
    setText(byDeletion, listOf(...now));
    await answer(byDeletion, deleted);
    assert.deepEqual(await kindOf(deletion), { kind: "removed" });
    assert.deepEqual(byDeletion.storage.content(), withoutA(...left));

    const byRemoval = openApp(listOf(idA, second, third));
    askRemoval(byRemoval);
    setText(byRemoval, listOf(...now));
    assert.deepEqual(await kindOf(byRemoval.removing.confirmCardRemoval()), { kind: "removed" });
    assert.deepEqual(byRemoval.storage.content(), withoutA(...left));
  }
});

test("removing: after the last profile the list is empty and the device language stays", async () => {
  for (const isDeletion of [true, false]) {
    const app = openApp(listOf(idA));
    let end: Promise<RemovingEnd>;
    if (isDeletion) {
      askDeletion(app);
      end = app.removing.confirmDeletion();
      await answer(app, deleted);
    } else {
      askRemoval(app);
      end = app.removing.confirmCardRemoval();
    }
    assert.deepEqual(await kindOf(end), { kind: "removed" });
    assert.deepEqual(app.storage.content(), withoutA());
    assert.deepEqual(names(app), []);
    assert.equal(place(app), "start of nobody");
    assert.equal(app.page.shown(), "en");
  }
});

// Ways in which the browser does not take the change, each with its end.
const faults: readonly (readonly [string, (app: App) => () => void])[] = [
  [
    "the list cannot be written",
    ({ storage }) => {
      storage.refusedKeys.add(listKey);
      return () => storage.refusedKeys.clear();
    },
  ],
  [
    "a copy cannot be written",
    ({ storage }) => {
      storage.refusedKeys.add(copyKey);
      return () => storage.refusedKeys.clear();
    },
  ],
  [
    "a write is ignored",
    ({ storage }) => {
      storage.ignoresWrites = true;
      return () => {
        storage.ignoresWrites = false;
      };
    },
  ],
  [
    "the storage cannot be reached",
    ({ storage }) => {
      storage.throwing.add("getItem");
      return () => storage.throwing.clear();
    },
  ],
];

test("removing: when the browser cannot write, the card stays, is marked, and another try sends nothing", async () => {
  for (const [name, begin] of faults) {
    for (const outcome of [deleted, notKnown, undefined]) {
      const app = openApp();
      if (outcome === undefined) {
        askRemoval(app);
      } else {
        askDeletion(app);
      }
      const states: CardState[] = [];
      const stop = app.screens.onChange(() => states.push(app.cards.stateOf(a)));
      const repair = begin(app);
      const end =
        outcome === undefined ? app.removing.confirmCardRemoval() : app.removing.confirmDeletion();
      if (outcome !== undefined) {
        await answer(app, outcome);
      }
      const failed = { kind: "not-removed", reason: "failed" };
      assert.deepEqual(await end, { result: failed, here: false }, name);
      stop();
      // The start screen finds the mark when it opens.
      assert.deepEqual(states, [{ kind: "not-removed" }], name);
      assert.equal(place(app), "start of nobody");
      assert.equal(text(app), listOf(...ids.slice(0, 3)));

      // Another try that fails too changes nothing for the child.
      const visit = app.screens.shown();
      assert.deepEqual(await app.removing.removeAgain(a), { result: failed, here: true }, name);
      assert.equal(app.screens.shown(), visit);
      assert.deepEqual(app.cards.stateOf(a), { kind: "not-removed" });
      repair();
      assert.deepEqual(names(app), ["a", "b", "c"]);
      const again = await app.removing.removeAgain(a);
      assert.deepEqual(again, { result: { kind: "removed" }, here: true }, name);
      assert.equal(app.screens.shown(), visit);
      assert.deepEqual(app.storage.content(), withoutA(ids[1], ids[2]), name);
      assert.deepEqual(deletions(app), outcome === undefined ? [] : ["a"]);
    }
  }
});

test("removing: a write lock that does not come leaves the marked card, and the wait never writes later", async () => {
  for (const isDeletion of [true, false]) {
    const app = openApp();
    const before = app.storage.content();
    (isDeletion ? askDeletion : askRemoval)(app);
    const release = app.locks.hold(writeLockName);
    const end = isDeletion ? app.removing.confirmDeletion() : app.removing.confirmCardRemoval();
    if (isDeletion) {
      await answer(app, deleted);
    }
    await nextTurn();
    assert.equal(app.actions.isRunning("removing", a), true);
    app.clock.pass(5_000);
    assert.deepEqual(await kindOf(end), { kind: "not-removed", reason: "failed" });
    release();
    await nextTurn();
    assert.deepEqual(app.storage.content(), before);
    assert.deepEqual(app.cards.stateOf(a), { kind: "not-removed" });
    assert.deepEqual(await kindOf(app.removing.removeAgain(a)), { kind: "removed" });
    assert.deepEqual(app.storage.content(), withoutA(ids[1], ids[2]));
  }
});

const newer = (...some: readonly string[]) => listOf(...some).replace('"version":1', '"version":2');

test("removing: newer data stops every way before the call and before the write", async () => {
  const [, second, third] = ids;
  const stopped = { kind: "not-begun", reason: "newer-data" };
  const ways: ((app: App) => Promise<RemovingEnd>)[] = [
    (app) => {
      askDeletion(app);
      return app.removing.confirmDeletion();
    },
    (app) => {
      askRemoval(app);
      return app.removing.confirmCardRemoval();
    },
    (app) => {
      app.cards.markNotRemoved(a);
      return app.removing.removeAgain(a);
    },
  ];
  for (const confirm of ways) {
    const app = openApp(newer(idA, second, third));
    const before = app.storage.content();
    assert.deepEqual(await confirm(app), { result: stopped, here: true });
    assert.deepEqual(app.fake.calls, []);
    assert.deepEqual(app.storage.content(), before);

    // The child goes on without a reload and confirms again.
    assert.equal(await app.list.goOnWithNewerData(), "written");
    const end = confirm(app);
    await nextTurn();
    if (app.fake.calls.length > 0) {
      await answer(app, deleted);
    }
    assert.deepEqual(await kindOf(end), { kind: "removed" });
    assert.deepEqual(app.storage.content(), {
      ...withoutA(second, third),
      // The copy of the newer text has the ID no more, and still the other ones.
      "stepwise.profiles.backup.2": newer(idA, second, third).replace(idA, zeros),
    });
  }
});

test("removing: newer data that comes during the call is not touched, and the card is marked", async () => {
  const app = openApp();
  askDeletion(app);
  const end = app.removing.confirmDeletion();
  await nextTurn();
  setText(app, newer(...ids));
  const before = app.storage.content();
  await answer(app, deleted);
  assert.deepEqual(await kindOf(end), { kind: "not-removed", reason: "newer-data" });
  assert.deepEqual(app.storage.content(), before);
  assert.deepEqual(app.cards.stateOf(a), { kind: "not-removed" });
  assert.equal(await app.list.goOnWithNewerData(), "written");
  assert.deepEqual(await kindOf(app.removing.removeAgain(a)), { kind: "removed" });
  assert.ok(!JSON.stringify(app.storage.content()).includes(idA));
  assert.deepEqual(names(app), ["b", "c", "d"]);
  assert.deepEqual(deletions(app), ["a"]);
});

test("removing: a copy that is made during the removal has the ID no more", async () => {
  const [, second] = ids;
  const damaged = `{"version":1,"profiles":[${entryOf(idA)},${entryOf(second)},{"id":"X"}]}`;
  const app = openApp(damaged);
  askDeletion(app);
  const end = app.removing.confirmDeletion();
  await answer(app, deleted);
  assert.deepEqual(await kindOf(end), { kind: "removed" });
  assert.deepEqual(app.storage.content(), {
    ...withoutA(second),
    "stepwise.profiles.backup.2": damaged.replace(idA, zeros),
  });
});

test("removing: a confirmed removal takes a marked card out, sends nothing and leads to the start screen", async () => {
  for (const mark of ["markUnknown", "markNotRemoved"] as const) {
    const app = openApp();
    app.cards[mark](a);
    app.screens.open("card-removal", a);
    assert.deepEqual(await app.removing.confirmCardRemoval(), {
      result: { kind: "removed" },
      here: false,
    });
    assert.deepEqual(app.storage.content(), withoutA(ids[1], ids[2]));
    assert.equal(place(app), "start of nobody");
    assert.deepEqual(app.cards.stateOf(a), unread);
    assert.deepEqual(app.fake.calls, []);
  }
});

test("removing: a card without a mark is never taken out", async () => {
  const unmarked: ((app: App) => void)[] = [
    () => {},
    ({ cards }) => cards.openProfile(a, profile),
    // The server knew the profile again while the question was on the screen.
    ({ cards }) => {
      cards.markUnknown(a);
      cards.openProfile(a, profile);
    },
    // Another card is marked.
    ({ cards }) => cards.markUnknown(b),
  ];
  const nothing = { kind: "not-begun", reason: "not-marked" };
  for (const prepare of unmarked) {
    const app = openApp();
    const before = app.storage.content();
    prepare(app);
    app.screens.open("card-removal", a);
    const visit = app.screens.shown();
    assert.deepEqual(await app.removing.confirmCardRemoval(), { result: nothing, here: true });
    assert.deepEqual(await kindOf(app.removing.removeAgain(a)), nothing);
    assert.deepEqual(app.storage.content(), before);
    assert.equal(app.screens.shown(), visit);
  }
});

test("removing: another try without a question is only for a card whose removal was confirmed", async () => {
  const app = openApp();
  const before = app.storage.content();
  app.cards.markUnknown(a);
  assert.deepEqual(await app.removing.removeAgain(a), {
    result: { kind: "not-begun", reason: "not-marked" },
    here: true,
  });
  assert.deepEqual(app.storage.content(), before);
});

test("removing: a removal that ends after the child has left moves nobody", async () => {
  const app = openApp();
  askRemoval(app);
  const release = app.locks.hold(writeLockName);
  const end = app.removing.confirmCardRemoval();
  app.cards.openProfile(b, { ...profile, language: "id" });
  const visit = app.screens.shown();
  release();
  assert.deepEqual(await end, { result: { kind: "removed" }, here: false });
  assert.equal(app.screens.shown(), visit);
  assert.equal(app.page.shown(), "id");
  assert.deepEqual(names(app), ["b", "c"]);
});

test("removing: five taps send one request, and nothing else is removed during it", async () => {
  const app = openApp();
  askDeletion(app);
  const taps = Array.from({ length: 5 }, () => app.removing.confirmDeletion());
  await nextTurn();
  assert.deepEqual(deletions(app), ["a"]);
  // The child leaves, and a 401 marks the card meanwhile.
  app.cards.markUnknown(a);
  app.screens.open("card-removal", a);
  const running = { kind: "not-begun", reason: "running" };
  assert.deepEqual(await kindOf(app.removing.confirmCardRemoval()), running);
  app.screens.open("deletion", a);
  assert.deepEqual(await kindOf(app.removing.confirmDeletion()), running);
  // Another profile can be removed at the same time.
  askRemoval(app, b);
  assert.deepEqual(await kindOf(app.removing.confirmCardRemoval()), { kind: "removed" });
  await answer(app, deleted);
  const results = (await Promise.all(taps)).map(({ result }) => result);
  assert.deepEqual(results, [{ kind: "removed" }, running, running, running, running]);
  assert.deepEqual(deletions(app), ["a"]);
  assert.deepEqual(names(app), ["c"]);
});

test("removing: the deletion is never given the signal of the screen", async () => {
  const app = openApp();
  askDeletion(app);
  void app.removing.confirmDeletion();
  await nextTurn();
  app.screens.open("start");
  await nextTurn();
  // The fake client would have ended the call.
  assert.equal(app.fake.calls[0]?.answered, false);
});

test("removing: a waiting language choice is not sent for a deleted profile, and its running save changes nothing", async () => {
  for (const outcome of [given, lost, refused, notKnown]) {
    const app = openApp();
    askDeletion(app);
    app.languages.choose("id");
    app.languages.choose("en");
    const end = app.removing.confirmDeletion();
    await answer(app, deleted);
    assert.deepEqual(await kindOf(end), { kind: "removed" });
    assert.equal(app.languages.chosenFor(a), undefined);
    const visit = app.screens.shown();
    app.fake.answer("saveLanguage", outcome);
    await nextTurn();
    assert.deepEqual(app.fake.names(), ["saveLanguage", "deleteProfile"]);
    assert.deepEqual(app.cards.stateOf(a), unread);
    assert.equal(app.languages.isNotSaved(a), false);
    assert.equal(app.screens.shown(), visit);
  }
});

test("removing: after a deletion that did not work a waiting language choice is still sent", async () => {
  for (const outcome of [lost, refused]) {
    const app = openApp();
    askDeletion(app);
    app.languages.choose("id");
    app.languages.choose("en");
    void app.removing.confirmDeletion();
    await answer(app, outcome);
    app.fake.answer("saveLanguage", given);
    await nextTurn();
    assert.deepEqual(app.fake.names(), ["saveLanguage", "deleteProfile", "saveLanguage"]);
  }
});

test("removing: the notice about a code goes with its profile, and a late code changes nothing", async () => {
  const code = { kind: "success", data: { recoveryCode: "7K3MPQ" } } as const;
  for (const outcome of [code, lost, notKnown]) {
    for (const isLate of [false, true]) {
      const app = openApp();
      app.cards.openProfile(a, profile);
      app.screens.open("show-code", a);
      void app.codes.make();
      askDeletion(app);
      if (!isLate) {
        app.fake.answer("makeNewCode", outcome === notKnown ? lost : outcome);
        await nextTurn();
        assert.notEqual(app.codes.noticeFor(a), undefined);
      }
      const end = app.removing.confirmDeletion();
      await answer(app, deleted);
      assert.deepEqual(await kindOf(end), { kind: "removed" });
      if (isLate) {
        app.fake.answer("makeNewCode", outcome);
        await nextTurn();
      }
      assert.equal(app.codes.noticeFor(a), undefined);
      assert.equal(app.codes.shownCode(), undefined);
      assert.deepEqual(app.cards.stateOf(a), unread);
      assert.equal(place(app), "start of nobody");
    }
  }
});

test("removing: a card that is tapped while its deletion runs does not open and is not read for ever", async () => {
  for (const outcome of [given, lost, notKnown]) {
    const app = openApp();
    // The language on the server is not known, so the card has to be read first.
    askDeletion(app);
    app.cards.languageLost(a);
    const end = app.removing.confirmDeletion();
    app.screens.open("start");
    const visit = app.screens.shown();
    const opening = app.cards.open(a);
    await answer(app, deleted);
    assert.deepEqual(await kindOf(end), { kind: "removed" });
    app.fake.answer("readProfile", outcome);
    await opening;
    await nextTurn();
    assert.equal(app.screens.shown(), visit);
    assert.deepEqual(app.cards.stateOf(a), unread);
    assert.deepEqual(app.fake.names(), ["deleteProfile", "readProfile"]);
  }
});

test("removing: a child on the start screen is told that there is a card less", async () => {
  const app = openApp();
  askDeletion(app);
  const end = app.removing.confirmDeletion();
  app.screens.open("start");
  const told: string[] = [];
  app.cards.onChange(() => told.push(names(app).join("")));
  await answer(app, deleted);
  await end;
  assert.deepEqual(told, ["bc"]);
});

test("removing: the looks of the profile are there as long as one of its screens is shown", async () => {
  const app = openApp();
  askDeletion(app);
  const looks: boolean[] = [];
  const look = () => {
    if (app.screens.shown().profile === a) {
      looks.push(app.cards.looksOf(a) !== undefined);
    }
  };
  for (const { onChange } of [app.cards, app.screens, app.codes, app.languages, app.actions]) {
    onChange(look);
  }
  const end = app.removing.confirmDeletion();
  await answer(app, deleted);
  await end;
  assert.ok(looks.length > 0 && !looks.includes(false));
});

test("removing: a profile that is deleted right after it was stored does not come back", async () => {
  const app = openApp(listOf(idB));
  const creation = app.adding.create();
  await nextTurn();
  const { nickname, avatar } = profile;
  app.fake.answer("createProfile", { kind: "success", data: { profile: a, nickname, avatar } });
  assert.equal((await creation).result.kind, "stored");
  app.screens.open("deletion", a);
  const end = app.removing.confirmDeletion();
  await answer(app, deleted);
  assert.deepEqual(await kindOf(end), { kind: "removed" });
  const after = app.storage.content();
  app.clock.pass(5_000);
  await nextTurn();
  assert.deepEqual(app.storage.content(), after);
  assert.deepEqual(names(app), ["b"]);
});

test("removing: a profile that is not saved can be deleted as well", async () => {
  const app = openApp(listOf(idB));
  app.storage.refusedKeys.add(listKey);
  assert.equal(await app.list.add(a), "failed");
  askDeletion(app);
  const end = app.removing.confirmDeletion();
  await answer(app, deleted);
  assert.deepEqual(await kindOf(end), { kind: "removed" });
  assert.deepEqual(app.storage.content(), {
    [listKey]: listOf(idB),
    [copyKey]: copyOf(zeros, idB),
    [languageKey]: "en",
  });
  assert.deepEqual(names(app), ["b"]);
});

test("removing: leaving the page during a creation or a deletion loses neither the new ID nor the removal", async () => {
  const app = openApp(listOf(idB));
  const creation = app.adding.create();
  await nextTurn();
  app.codes.leavePage();
  const { nickname, avatar } = profile;
  app.fake.answer("createProfile", { kind: "success", data: { profile: a, nickname, avatar } });
  assert.equal((await creation).result.kind, "stored");
  app.screens.open("deletion", a);
  const end = app.removing.confirmDeletion();
  await nextTurn();
  app.codes.leavePage();
  await answer(app, deleted);
  assert.deepEqual(await kindOf(end), { kind: "removed" });
  assert.deepEqual(names(app), ["b"]);
});

test("removing: making it and listening send nothing and change nothing", async () => {
  const app = openApp();
  const { written } = app.storage;
  app.actions.onChange(() => {});
  await nextTurn();
  assert.deepEqual(app.fake.calls, []);
  assert.deepEqual(written, []);
});

test("removing: no result and no printed object shows an ID", async () => {
  const app = openApp();
  askDeletion(app);
  const confirmed = app.removing.confirmDeletion();
  await answer(app, deleted);
  askRemoval(app, b);
  app.storage.refusedKeys.add(listKey);
  const values = [await confirmed, await app.removing.confirmCardRemoval(), app.removing];
  const printed = inspect(values, { showHidden: true, depth: 9, getters: true });
  for (const id of ids) {
    assert.ok(!printed.includes(id.slice(0, 8)));
  }
});

test("removing: over many mixed steps an ID goes only on the two confirmed ways, and a code is shown only to its own profile", async () => {
  // Always the same numbers, so that a failure can be repeated.
  let seed = 11;
  const pick = (count: number) => {
    seed = (seed * 48_271) % 2_147_483_647;
    return seed % count;
  };
  const codeOf = (whom: unknown) => `CDE00${all.indexOf(whom as ProfileHandle)}`;
  const outcomeOf = (name: string, whom: unknown) => {
    const failure = [lost, refused, notKnown][pick(6)];
    if (failure !== undefined) {
      return failure;
    }
    if (name === "makeNewCode") {
      return { kind: "success", data: { recoveryCode: codeOf(whom) } };
    }
    return name === "deleteProfile" ? deleted : given;
  };
  let removed = 0;
  let shown = 0;
  for (let round = 0; round < 300; round += 1) {
    const app = openApp(listOf(...ids));
    const allowed = new Set<string>();
    for (let step = 0; step < 40; step += 1) {
      const whom = all[pick(4)] as ProfileHandle;
      const { screen, profile: open } = app.screens.shown();
      const steps: (() => void)[] = [
        () => app.screens.open("start"),
        () => void app.cards.open(whom),
        () => app.cards.readCards(),
        () => open && app.screens.open("show-code", open),
        () => open && app.screens.open("deletion", open),
        // As after a recovery, when the server has just given the data.
        () => app.cards.openProfile(whom, profile),
        () => screen === "start" && app.screens.open("card-removal", whom),
        () => app.languages.choose(pick(2) === 0 ? "id" : "en"),
        () => {
          if (open !== undefined && pick(2) === 0) {
            app.screens.open("show-code", open);
          }
          void app.codes.make();
        },
        () => app.codes.leavePage(),
        () => {
          if (open !== undefined && pick(2) === 0) {
            app.screens.open("deletion", open);
          }
          void app.removing.confirmDeletion();
        },
        () => {
          const { kind } = open === undefined ? unread : app.cards.stateOf(open);
          if (screen === "card-removal" && (kind === "unknown" || kind === "not-removed")) {
            allowed.add(nameOf(open));
          }
          void app.removing.confirmCardRemoval();
        },
        () => void app.removing.removeAgain(whom),
        () => {
          if (app.storage.refusedKeys.size === 0) {
            app.storage.refusedKeys.add(listKey);
          } else {
            app.storage.refusedKeys.clear();
          }
        },
      ];
      // Answers are as frequent as all other steps together.
      const waiting = app.fake.calls.filter(({ answered }) => !answered);
      const call = waiting[pick(waiting.length || 1)];
      if (call !== undefined && pick(2) === 0) {
        const [about] = call.given;
        const outcome = outcomeOf(call.name, about);
        if (call.name === "deleteProfile" && (outcome === deleted || outcome === notKnown)) {
          allowed.add(nameOf(about));
        }
        call.answer(outcome as Outcome<never>);
      } else {
        steps[pick(steps.length)]?.();
      }
      await nextTurn();
      const now = app.screens.shown();
      const code = app.codes.shownCode();
      if (code !== undefined) {
        shown += 1;
        assert.equal(now.screen, "code");
        assert.equal(code, codeOf(now.profile));
      }
      const stored = names(app);
      for (const one of ["a", "b", "c", "d"]) {
        assert.ok(stored.includes(one) || allowed.has(one), `round ${round}, step ${step}: ${one}`);
      }
    }
    removed += 4 - names(app).length;
  }
  // The steps did reach what they are for.
  assert.ok(removed > 50 && shown > 50, `${removed} removed, ${shown} times a code`);
});
