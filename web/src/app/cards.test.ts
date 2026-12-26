import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";
import { inspect } from "node:util";
import type { Outcome, Profile } from "../api/outcome.ts";
import type { Language } from "../keys.ts";
import { FakeClock, FakeStorage } from "../storage/fakes.ts";
import { guardedList, type StorageEvents } from "../storage/guards.ts";
import { languageKey } from "../storage/language.ts";
import {
  handleOfId,
  type ProfileHandle,
  type ProfileList,
  profileList,
} from "../storage/profiles.ts";
import { type AddingAction, type ProfileAdding, profileAdding } from "./adding.ts";
import { type CardState, type Looks, type ProfileCards, profileCards } from "./cards.ts";
import { FakeClient } from "./fakes.ts";
import {
  type LanguageAction,
  type LanguageSaving,
  languageSaving,
  type PageLanguage,
  pageLanguage,
} from "./language-saving.ts";
import { type ScreenNavigation, screenNavigation } from "./navigation.ts";
import { runningActions } from "./ownership.ts";

const ids = ["a", "b", "c", "d"].map((one) => one.repeat(32));
const [a, b, c, d] = ids.map(handleOfId) as [
  ProfileHandle,
  ProfileHandle,
  ProfileHandle,
  ProfileHandle,
];
const nameOf = (profile: unknown) =>
  ["a", "b", "c", "d"][[a, b, c, d].indexOf(profile as ProfileHandle)] ?? "nobody";

const listKey = "stepwise.profiles";
const listOf = (some: readonly string[]) =>
  `{"version":1,"profiles":[${some.map((id, at) => `{"id":"${id}","mark":${at + 1}}`).join(",")}]}`;

interface App {
  readonly storage: FakeStorage;
  readonly list: ProfileList;
  readonly screens: ScreenNavigation;
  readonly fake: FakeClient;
  readonly page: PageLanguage;
  readonly cards: ProfileCards;
  readonly languages: LanguageSaving;
  readonly adding: ProfileAdding;
}

// The real modules together, as one page has them.
function openApp({ count = 2, language }: { count?: number; language?: Language } = {}): App {
  const storage = new FakeStorage({ [listKey]: listOf(ids.slice(0, count)) });
  if (language !== undefined) {
    storage.values.set(languageKey, language);
  }
  const clock = new FakeClock();
  const access = { storage: () => storage, locking: { locks: undefined, clock } };
  const list = profileList(access);
  const events = new EventTarget() as unknown as StorageEvents;
  const guarded = guardedList({ list, events, clock, persistence: undefined });
  const screens = screenNavigation();
  const actions = runningActions<AddingAction | LanguageAction>();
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
  const adding = profileAdding({
    ...{ client, list, guarded, access, screens, actions },
    shownLanguage: page.shown,
    openProfile: cards.openProfile,
    saveLanguage: languages.chooseFor,
    markUnknown: cards.markUnknown,
  });
  return { storage, list, screens, fake, page, cards, languages, adding };
}

const profile = (language: Language = "id", nickname = "sunny"): Profile => ({
  ...{ nickname, avatar: "fox", language },
});
const looks = (nickname = "sunny"): Looks => ({ nickname, avatar: "fox" });
const given = (data: Profile): Outcome<Profile> => ({ kind: "success", data });
const lost = { kind: "lost" } as const;
const notKnown = { kind: "not-known" } as const;
const failures = [
  lost,
  { kind: "refused", code: "unknown" },
  { kind: "refused", code: "rate_limited", waitSeconds: 5 },
] as const;

const unread: CardState = { kind: "reading" };
const known = (nickname?: string): CardState => ({ kind: "known", looks: looks(nickname) });
const notReadable: CardState = { kind: "not-readable" };
const unknown: CardState = { kind: "unknown" };

const states = ({ cards }: App, ...some: readonly ProfileHandle[]) =>
  some.map((one) => cards.stateOf(one));
// Which profiles were read, in order.
const readings = ({ fake }: App) =>
  fake.calls.filter(({ name }) => name === "readProfile").map(({ given: [whom] }) => nameOf(whom));
const place = ({ screens }: App) =>
  `${screens.shown().screen} of ${nameOf(screens.shown().profile)}`;
const stored = ({ storage }: App) => storage.content()[listKey];
const device = ({ storage }: App) => storage.content()[languageKey];

// Answers the open reading of one profile.
async function answer(app: App, whom: ProfileHandle, outcome: Outcome<Profile>): Promise<void> {
  const call = app.fake.calls.find(
    (one) => one.name === "readProfile" && one.given[0] === whom && !one.answered,
  );
  assert.ok(call, `no reading of ${nameOf(whom)}`);
  call.answer(outcome);
  await nextTurn();
}

async function answerSave(app: App, outcome: Outcome<Profile>): Promise<void> {
  app.fake.answer("saveLanguage", outcome);
  await nextTurn();
}

// The start screen with every card read, in Indonesian.
async function openWithCards(count = 2): Promise<App> {
  const app = openApp({ count });
  app.cards.readCards();
  for (const one of [a, b, c, d].slice(0, count)) {
    await answer(app, one, given(profile()));
  }
  return app;
}

test("cards: four readings that end in another order each fill their own card", async () => {
  const app = openApp({ count: 4 });
  const all = [a, b, c, d];
  assert.deepEqual(states(app, ...all), [unread, unread, unread, unread]);
  app.cards.readCards();
  assert.deepEqual(readings(app), ["a", "b", "c", "d"]);
  await answer(app, c, given(profile("id", "calm")));
  assert.deepEqual(states(app, ...all), [unread, unread, known("calm"), unread]);
  await answer(app, a, given(profile("en", "bold")));
  await answer(app, d, notKnown);
  await answer(app, b, lost);
  assert.deepEqual(states(app, ...all), [known("bold"), notReadable, known("calm"), unknown]);
  // One call for each card, and nobody was moved.
  assert.deepEqual(readings(app), ["a", "b", "c", "d"]);
  assert.equal(app.screens.shown().number, 1);
  assert.equal(app.page.shown(), "id");
});

test("cards: each card is read once for each stay on the start screen, however often it is asked", async () => {
  const app = openApp();
  app.cards.readCards();
  app.cards.readCards();
  await answer(app, a, lost);
  await answer(app, b, given(profile()));
  app.cards.readCards();
  assert.deepEqual(readings(app), ["a", "b"]);

  // Another tab adds a profile: only the new card is read.
  app.storage.values.set(listKey, listOf(ids.slice(0, 3)));
  app.cards.readCards();
  assert.deepEqual(readings(app), ["a", "b", "c"]);

  app.screens.open("code-entry");
  app.cards.readCards();
  assert.deepEqual(readings(app), ["a", "b", "c"]);
  app.screens.open("start");
  app.cards.readCards();
  // The reading of c still runs, so it is not asked twice.
  assert.deepEqual(readings(app), ["a", "b", "c", "a", "b"]);
});

test("cards: a second try during a reading gives no second call", async () => {
  const app = openApp({ count: 1 });
  app.cards.readCards();
  app.cards.readAgain(a);
  void app.cards.open(a);
  assert.deepEqual(readings(app), ["a"]);
  await answer(app, a, lost);
  app.cards.readAgain(a);
  app.cards.readAgain(a);
  assert.deepEqual(readings(app), ["a", "a"]);
});

test("cards: every failed reading keeps the entry, gives the neutral picture and allows another try", async () => {
  for (const failure of failures) {
    const app = openApp();
    const before = stored(app);
    app.cards.readCards();
    await answer(app, a, failure);
    await answer(app, b, given(profile()));
    assert.deepEqual(states(app, a, b), [notReadable, known()]);
    assert.equal(stored(app), before);
    assert.equal(app.list.read().profiles.length, 2);
    // Nothing is read again by itself.
    await nextTurn();
    assert.deepEqual(readings(app), ["a", "b"]);
    app.cards.readAgain(a);
    assert.deepEqual(states(app, a), [unread]);
    await answer(app, a, given(profile()));
    assert.deepEqual(states(app, a), [known()]);
  }
});

test("cards: a card keeps its picture during another reading, and loses it when that fails", async () => {
  for (const failure of failures) {
    const app = await openWithCards(1);
    app.screens.open("start");
    app.cards.readCards();
    assert.deepEqual(states(app, a), [{ kind: "reading", looks: looks() }]);
    await answer(app, a, failure);
    assert.deepEqual(states(app, a), [notReadable]);
    // The other screens of the profile still know who it is.
    assert.deepEqual(app.cards.looksOf(a), looks());
  }
});

test("cards: opening a card switches the language and the device default, and leads to the pathway choice", async () => {
  const app = openApp();
  app.cards.readCards();
  await answer(app, a, given(profile("en")));
  await answer(app, b, given(profile("id")));
  for (const [whom, language] of [
    [a, "en"],
    [b, "id"],
    [a, "en"],
  ] as const) {
    const languageAtTheChange: Language[] = [];
    const stop = app.screens.onChange(() => languageAtTheChange.push(app.page.shown()));
    // At once, in the tap itself.
    void app.cards.open(whom);
    stop();
    assert.equal(place(app), `pathway of ${nameOf(whom)}`);
    assert.deepEqual(languageAtTheChange, [language]);
    assert.equal(app.page.shown(), language);
    assert.equal(device(app), language);
    app.screens.open("start");
  }
  assert.deepEqual(readings(app), ["a", "b"]);
});

test("cards: a card without data is read first, and opens with the answer", async () => {
  const app = openApp();
  const opening = app.cards.open(a);
  assert.equal(place(app), "start of nobody");
  await answer(app, a, given(profile("en")));
  await opening;
  assert.equal(place(app), "pathway of a");
  assert.equal(device(app), "en");
  assert.deepEqual(readings(app), ["a"]);
  assert.deepEqual(app.cards.looksOf(a), looks());
});

test("cards: a card that cannot be read does not open, and the next tap reads again", async () => {
  for (const failure of failures) {
    const app = openApp({ language: "en" });
    const opening = app.cards.open(a);
    await answer(app, a, failure);
    await opening;
    assert.equal(app.screens.shown().number, 1);
    assert.equal(app.page.shown(), "en");
    assert.deepEqual(states(app, a), [notReadable]);
    const again = app.cards.open(a);
    await answer(app, a, given(profile("id")));
    await again;
    assert.equal(place(app), "pathway of a");
    assert.deepEqual(readings(app), ["a", "a"]);
  }
});

test("cards: a late reading opens nothing after the child has left", async () => {
  const leavings: ((app: App) => void)[] = [
    ({ screens }) => screens.open("code-entry"),
    ({ screens }) => screens.open("start"),
    ({ cards }) => cards.openProfile(b, profile("en", "calm")),
  ];
  for (const leave of leavings) {
    const app = openApp();
    const opening = app.cards.open(a);
    leave(app);
    const visit = app.screens.shown();
    const language = app.page.shown();
    await answer(app, a, given(profile(language === "en" ? "id" : "en")));
    await opening;
    assert.equal(app.screens.shown(), visit);
    assert.equal(app.page.shown(), language);
    // The card has the answer all the same.
    assert.deepEqual(states(app, a), [known()]);
  }
});

test("cards: of two cards that are tapped only the last one opens", async () => {
  for (const order of [
    [a, b],
    [b, a],
  ]) {
    const app = openApp();
    const taps = [app.cards.open(a), app.cards.open(b)];
    for (const one of order) {
      await answer(app, one, given(profile()));
    }
    await Promise.all(taps);
    assert.equal(place(app), "pathway of b");
    assert.equal(app.screens.shown().number, 2);
  }
});

test("cards: five taps on one card open it once with one reading", async () => {
  const app = openApp();
  const taps = Array.from({ length: 5 }, () => app.cards.open(a));
  await answer(app, a, given(profile()));
  await Promise.all(taps);
  assert.deepEqual(readings(app), ["a"]);
  assert.equal(app.screens.shown().number, 2);
});

test("cards: one unknown profile among good ones marks its own card only and stays in the list", async () => {
  const app = openApp({ count: 3 });
  const before = stored(app);
  app.cards.readCards();
  await answer(app, b, notKnown);
  await answer(app, a, given(profile()));
  await answer(app, c, given(profile()));
  assert.deepEqual(states(app, a, b, c), [known(), unknown, known()]);
  assert.equal(stored(app), before);
  assert.deepEqual(
    app.list.read().profiles.map(({ handle }) => nameOf(handle)),
    ["a", "b", "c"],
  );
  assert.equal(app.screens.shown().number, 1);
});

test("cards: a marked card does not open and is not read again", async () => {
  for (const mark of ["markUnknown", "markNotRemoved"] as const) {
    const app = await openWithCards();
    app.cards[mark](a);
    const [state] = states(app, a);
    await app.cards.open(a);
    app.cards.readAgain(a);
    app.screens.open("start");
    app.cards.readCards();
    assert.equal(place(app), "start of nobody");
    assert.deepEqual(states(app, a), [state]);
    assert.deepEqual(readings(app), ["a", "b", "b"]);
  }
});

test("cards: a card that is marked while its opening waits does not open", async () => {
  const app = openApp();
  const opening = app.cards.open(a);
  app.cards.markUnknown(a);
  await answer(app, a, given(profile()));
  await opening;
  assert.equal(app.screens.shown().number, 1);
});

test("cards: no reading that ends after the mark takes it away", async () => {
  for (const mark of ["markUnknown", "markNotRemoved"] as const) {
    for (const outcome of [given(profile()), ...failures, notKnown]) {
      const app = openApp();
      app.cards.readCards();
      app.cards[mark](a);
      const [state] = states(app, a);
      await answer(app, a, outcome);
      assert.deepEqual(states(app, a), [state]);
    }
  }
});

test("cards: a late 401 for one profile marks its card and leaves the open screen of another one", async () => {
  const app = openApp();
  app.cards.readCards();
  await answer(app, b, given(profile("en")));
  void app.cards.open(b);
  const visit = app.screens.shown();
  await answer(app, a, notKnown);
  assert.deepEqual(states(app, a, b), [unknown, known()]);
  assert.equal(app.screens.shown(), visit);
  assert.equal(app.page.shown(), "en");
  assert.equal(device(app), "en");
});

test("cards: a 401 leads to the start screen from every screen of its own open profile", async () => {
  for (const screen of ["pathway", "map", "level", "settings", "show-code", "deletion"] as const) {
    const app = await openWithCards();
    void app.cards.open(a);
    app.screens.open(screen, a);
    const stateAtTheChange: CardState[] = [];
    app.screens.onChange(() => stateAtTheChange.push(app.cards.stateOf(a)));
    app.cards.markUnknown(a);
    assert.equal(place(app), "start of nobody");
    assert.deepEqual(stateAtTheChange, [unknown]);
    assert.deepEqual(states(app, b), [known()]);
  }
  // Also from a screen that keeps the profile open.
  const app = await openWithCards();
  void app.cards.open(a);
  app.screens.open("code-entry");
  app.cards.markUnknown(a);
  assert.equal(place(app), "start of nobody");
});

test("cards: a second 401 moves nobody on the start screen or away from the question about the card", async () => {
  const app = await openWithCards();
  app.cards.markUnknown(a);
  assert.equal(app.screens.shown().number, 1);
  app.screens.open("card-removal", a);
  const visit = app.screens.shown();
  app.cards.markUnknown(a);
  assert.equal(app.screens.shown(), visit);
});

test("cards: a mark for a profile that is no longer in the list changes nothing there", async () => {
  const app = await openWithCards();
  assert.equal(await app.list.remove(a), "written");
  const before = app.storage.content();
  app.cards.markUnknown(a);
  await nextTurn();
  assert.deepEqual(app.storage.content(), before);
  assert.deepEqual(
    app.list.read().profiles.map(({ handle }) => nameOf(handle)),
    ["b"],
  );
  assert.deepEqual(states(app, b), [known()]);
  assert.equal(app.screens.shown().number, 1);
});

test("cards: a card that could not be removed keeps that state after a 401", async () => {
  const app = await openWithCards();
  app.cards.markUnknown(a);
  app.cards.markNotRemoved(a);
  app.cards.markUnknown(a);
  assert.deepEqual(states(app, a), [{ kind: "not-removed" }]);
});

test("cards: a reading that began before a language save does not bring the old language back", async () => {
  const app = await openWithCards();
  app.screens.open("start");
  app.cards.readCards();
  // The card has data from before, so it opens during the reading.
  void app.cards.open(a);
  app.languages.choose("en");
  await answerSave(app, given(profile("en")));
  await answer(app, a, given(profile("id")));
  app.screens.open("start");
  void app.cards.open(a);
  assert.equal(place(app), "pathway of a");
  assert.equal(app.page.shown(), "en");
  assert.equal(device(app), "en");
  assert.deepEqual(readings(app), ["a", "b", "a", "b"]);
});

test("cards: a reading that began before the server gave newer data does not overwrite it", async () => {
  const app = openApp();
  app.cards.readCards();
  app.cards.openProfile(a, profile("en"));
  await answer(app, a, given(profile("id")));
  app.screens.open("start");
  void app.cards.open(a);
  assert.equal(app.page.shown(), "en");
});

test("cards: a reading that fails after the server gave newer data does not take the picture away", async () => {
  const app = openApp();
  app.cards.readCards();
  app.cards.openProfile(a, profile("en"));
  await answer(app, a, lost);
  assert.deepEqual(states(app, a), [known()]);
});

test("cards: after a lost save the next opening reads the language that the server has", async () => {
  for (const language of ["id", "en"] as const) {
    const app = await openWithCards();
    void app.cards.open(a);
    app.languages.choose("en");
    await answerSave(app, lost);
    app.screens.open("start");
    const opening = app.cards.open(a);
    assert.equal(place(app), "start of nobody");
    await answer(app, a, given(profile(language)));
    await opening;
    assert.equal(place(app), "pathway of a");
    assert.equal(app.page.shown(), language);
    assert.equal(device(app), language);
    assert.deepEqual(readings(app), ["a", "b", "a"]);
  }
});

test("cards: a reading that is older than the end of a lost save is not enough for the opening", async () => {
  const app = await openWithCards();
  void app.cards.open(a);
  app.languages.choose("en");
  app.screens.open("start");
  app.cards.readCards();
  await answerSave(app, lost);
  const opening = app.cards.open(a);
  await answer(app, a, given(profile("id")));
  assert.equal(place(app), "start of nobody");
  assert.deepEqual(readings(app), ["a", "b", "a", "b", "a"]);
  await answer(app, a, given(profile("en")));
  await opening;
  assert.equal(place(app), "pathway of a");
  assert.equal(app.page.shown(), "en");
});

test("cards: a failed reading after a lost save gives the neutral picture", async () => {
  const app = await openWithCards(1);
  void app.cards.open(a);
  app.languages.choose("en");
  app.screens.open("start");
  app.cards.readCards();
  await answerSave(app, lost);
  await answer(app, a, lost);
  assert.deepEqual(states(app, a), [notReadable]);
});

test("cards: a refused save leaves the language that the server had", async () => {
  const app = await openWithCards();
  void app.cards.open(a);
  app.languages.choose("en");
  await answerSave(app, { kind: "refused", code: "invalid_language" });
  app.screens.open("start");
  await app.cards.open(a);
  assert.equal(place(app), "pathway of a");
  assert.equal(app.page.shown(), "id");
  assert.deepEqual(readings(app), ["a", "b"]);
});

test("cards: a profile that is opened while its choice is being saved shows that choice", async () => {
  const app = await openWithCards();
  void app.cards.open(a);
  app.languages.choose("en");
  app.screens.open("start");
  // A reading during the save still finds the old language.
  app.cards.readCards();
  await answer(app, a, given(profile("id")));
  void app.cards.open(b);
  assert.equal(app.page.shown(), "id");
  app.screens.open("start");
  void app.cards.open(a);
  assert.equal(place(app), "pathway of a");
  assert.equal(app.page.shown(), "en");
  assert.equal(device(app), "en");
});

test("cards: a language save that ends well fills a card that could not be read", async () => {
  const app = await openWithCards();
  void app.cards.open(a);
  app.cards.readAgain(a);
  await answer(app, a, lost);
  assert.deepEqual(states(app, a), [notReadable]);
  app.languages.choose("en");
  await answerSave(app, given(profile("en")));
  assert.deepEqual(states(app, a), [known()]);
});

test("cards: whoever listens is told about every change of a state, and the state is the same object until then", async () => {
  const app = openApp({ count: 1 });
  const told: string[] = [];
  const stop = app.cards.onChange(() => told.push(app.cards.stateOf(a).kind));
  app.cards.readCards();
  await answer(app, a, given(profile()));
  const state = app.cards.stateOf(a);
  assert.equal(app.cards.stateOf(a), state);
  app.cards.markUnknown(a);
  app.cards.markUnknown(a);
  assert.deepEqual(told, ["reading", "known", "unknown"]);
  stop();
  app.cards.markNotRemoved(a);
  assert.equal(told.length, 3);
});

test("cards: making the cards, listening and asking for a state read nothing", async () => {
  const app = openApp();
  app.cards.onChange(() => {});
  app.cards.stateOf(a);
  app.cards.looksOf(a);
  await nextTurn();
  assert.deepEqual(app.fake.calls, []);
});

test("cards: a profile that is not saved is read and opened like the others", async () => {
  const app = openApp({ count: 1 });
  app.storage.refusedKeys.add(listKey);
  assert.equal(await app.list.add(b), "failed");
  app.cards.readCards();
  assert.deepEqual(readings(app), ["a", "b"]);
  await answer(app, b, given(profile("en")));
  void app.cards.open(b);
  assert.equal(place(app), "pathway of b");
  assert.equal(app.page.shown(), "en");
});

test("cards: a storage that cannot be read gives no card and no error", () => {
  const app = openApp();
  app.storage.throwing.add("getItem");
  app.cards.readCards();
  assert.deepEqual(app.fake.calls, []);
});

test("cards: a recovery in the other language switches the shown language and the device default", async () => {
  const app = openApp({ count: 1, language: "id" });
  app.screens.open("code-entry");
  const recovery = app.adding.recover("7K3MPQ");
  await nextTurn();
  app.fake.answer("recoverProfile", { kind: "success", data: { profile: b } });
  await nextTurn();
  await answer(app, b, given(profile("en", "calm")));
  assert.equal((await recovery).result.kind, "stored");
  assert.equal(place(app), "pathway of b");
  assert.equal(app.page.shown(), "en");
  assert.equal(device(app), "en");
  // The card has the data of the reading, so it opens again without another one.
  app.screens.open("start");
  assert.deepEqual(states(app, b), [known("calm")]);
  void app.cards.open(b);
  assert.equal(place(app), "pathway of b");
  assert.deepEqual(readings(app), ["b"]);
});

test("cards: a recovered profile that the server does not know is marked on the start screen", async () => {
  // Once from the start screen, and once while the same profile is open.
  for (const open of [undefined, a]) {
    const app = await openWithCards(1);
    if (open !== undefined) {
      void app.cards.open(open);
    }
    app.screens.open("code-entry");
    const recovery = app.adding.recover("7K3MPQ");
    await nextTurn();
    app.fake.answer("recoverProfile", { kind: "success", data: { profile: a } });
    await nextTurn();
    await answer(app, a, notKnown);
    const { result, here } = await recovery;
    assert.equal(result.kind, "already-there");
    assert.equal(here, false);
    assert.equal(place(app), "start of nobody");
    assert.deepEqual(states(app, a), [unknown]);
  }
});

test("cards: a new profile opens in the language of the tap and needs no reading", async () => {
  const app = openApp({ count: 0 });
  const creation = app.adding.create();
  await nextTurn();
  app.fake.answer("createProfile", { kind: "success", data: { profile: a, ...looks() } });
  await creation;
  assert.equal(place(app), "pathway of a");
  assert.equal(app.page.shown(), "id");
  assert.deepEqual(states(app, a), [known()]);
  assert.deepEqual(app.fake.names(), ["createProfile"]);
});

test("cards: data that the server has just given takes a mark away", async () => {
  const app = await openWithCards();
  app.cards.markUnknown(a);
  app.cards.openProfile(a, profile("en"));
  assert.deepEqual(states(app, a), [known()]);
  assert.equal(place(app), "pathway of a");
});

test("cards: a forgotten profile has no state and no looks, and whoever listens is told", async () => {
  for (const mark of ["markUnknown", "markNotRemoved", undefined] as const) {
    const app = await openWithCards();
    if (mark !== undefined) {
      app.cards[mark](a);
    }
    let told = 0;
    app.cards.onChange(() => {
      told += 1;
    });
    app.cards.forget(a);
    assert.equal(told, 1);
    assert.deepEqual(states(app, a, b), [unread, known()]);
    assert.equal(app.cards.looksOf(a), undefined);
  }
});

test("cards: a reading that ends after its profile was forgotten brings no state back", async () => {
  for (const outcome of [given(profile()), ...failures, notKnown]) {
    const app = openApp();
    const opening = app.cards.open(a);
    app.cards.forget(a);
    await answer(app, a, outcome);
    await opening;
    assert.deepEqual(states(app, a), [unread]);
    assert.equal(app.cards.looksOf(a), undefined);
    assert.deepEqual(readings(app), ["a"]);
    assert.equal(app.screens.shown().number, 1);
  }
});

test("cards: no state and no printed object shows an ID", async () => {
  const app = await openWithCards();
  void app.cards.open(a);
  const values = [app.cards, states(app, a, b), app.cards.looksOf(a), app.languages, app.page];
  const text = inspect(values, { showHidden: true, depth: 9, getters: true });
  for (const id of ids) {
    assert.ok(!text.includes(id.slice(0, 8)));
  }
});
