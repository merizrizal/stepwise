import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";
import type { Outcome, Profile } from "../api/outcome.ts";
import type { Language } from "../keys.ts";
import { FakeStorage } from "../storage/fakes.ts";
import { languageKey } from "../storage/language.ts";
import { handleOfId, type ProfileHandle } from "../storage/profiles.ts";
import { FakeClient } from "./fakes.ts";
import {
  type LanguageAction,
  type LanguageSaving,
  languageSaving,
  type PageLanguage,
  pageLanguage,
} from "./language-saving.ts";
import { type ScreenNavigation, screenNavigation } from "./navigation.ts";
import { type RunningActions, runningActions } from "./ownership.ts";

const [a, b] = ["a", "b"].map((one) => handleOfId(one.repeat(32))) as [
  ProfileHandle,
  ProfileHandle,
];
const nameOf = (profile: unknown) => (profile === a ? "a" : profile === b ? "b" : "nobody");

interface App {
  readonly storage: FakeStorage;
  readonly screens: ScreenNavigation;
  readonly actions: RunningActions<LanguageAction>;
  readonly fake: FakeClient;
  readonly page: PageLanguage;
  readonly languages: LanguageSaving;
  // What the cards were told.
  readonly told: string[];
}

// Without a profile the start screen is shown.
function openApp(open?: ProfileHandle, stored: Language = "id"): App {
  const storage = new FakeStorage({ [languageKey]: stored });
  const screens = screenNavigation();
  if (open !== undefined) {
    screens.open("settings", open);
  }
  const actions = runningActions<LanguageAction>();
  const fake = new FakeClient();
  const page = pageLanguage(() => storage);
  const told: string[] = [];
  const languages = languageSaving({
    ...{ client: fake.client, screens, actions, page },
    cards: {
      languageSaved: (profile, { language }) => told.push(`${nameOf(profile)} has ${language}`),
      languageLost: (profile) => told.push(`${nameOf(profile)} is lost`),
      markUnknown: (profile) => told.push(`${nameOf(profile)} is unknown`),
    },
  });
  return { storage, screens, actions, fake, page, languages, told };
}

const saved = (language: Language): Outcome<Profile> => ({
  kind: "success",
  data: { nickname: "sunny", avatar: "fox", language },
});
const lost = { kind: "lost" } as const;
const refused = { kind: "refused", code: "invalid_language" } as const;

// The languages that were sent, each with its profile, in order.
const sent = ({ fake }: App) =>
  fake.calls.map(({ name, given: [profile, language] }) => {
    assert.equal(name, "saveLanguage");
    return `${nameOf(profile)} ${language}`;
  });
const device = ({ storage }: App) => storage.content()[languageKey];
const isRunning = ({ actions }: App, profile: ProfileHandle) =>
  actions.isRunning("language", profile);

async function answer(app: App, outcome: Outcome<Profile>): Promise<void> {
  app.fake.answer("saveLanguage", outcome);
  await nextTurn();
}

function choose(app: App, ...choices: readonly Language[]): void {
  for (const language of choices) {
    app.languages.choose(language);
  }
}

test("language saving: the page begins with the stored language, and in Indonesian without a usable one", () => {
  for (const [stored, shown] of [
    ["en", "en"],
    ["id", "id"],
    ["fr", "id"],
    [undefined, "id"],
  ] as const) {
    const storage = new FakeStorage(stored === undefined ? {} : { [languageKey]: stored });
    assert.equal(pageLanguage(() => storage).shown(), shown);
    // Beginning is no choice, so nothing is stored.
    assert.deepEqual(storage.written, []);
  }
});

test("language saving: a storage that does not work is silent, and the language is shown all the same", () => {
  const reaching = () => {
    throw new Error("no access");
  };
  const refusing = new FakeStorage();
  refusing.refusedKeys.add(languageKey);
  refusing.throwing.add("getItem");
  for (const storage of [reaching, () => refusing]) {
    const page = pageLanguage(storage);
    assert.equal(page.shown(), "id");
    page.show("en");
    assert.equal(page.shown(), "en");
  }
});

test("language saving: showing a language stores it, also when it is shown already", () => {
  const storage = new FakeStorage({ [languageKey]: "en" });
  const page = pageLanguage(() => storage);
  const told: Language[] = [];
  const stop = page.onChange(() => told.push(page.shown()));
  // Another tab has chosen the other one.
  storage.values.set(languageKey, "id");
  page.show("en");
  assert.equal(storage.content()[languageKey], "en");
  assert.deepEqual(told, []);
  page.show("id");
  assert.deepEqual(told, ["id"]);
  stop();
  page.show("en");
  assert.deepEqual(told, ["id"]);
});

test("language saving: on the start screen a choice changes the device default and sends nothing", async () => {
  const app = openApp();
  choose(app, "en");
  assert.equal(app.page.shown(), "en");
  assert.equal(device(app), "en");
  app.languages.saveAgain();
  await nextTurn();
  assert.deepEqual(app.fake.calls, []);
});

test("language saving: with a profile open a choice changes the text at once, the device default and the profile", async () => {
  const app = openApp(a);
  choose(app, "en");
  assert.equal(app.page.shown(), "en");
  assert.equal(device(app), "en");
  assert.deepEqual(sent(app), ["a en"]);
  assert.equal(isRunning(app, a), true);
  assert.equal(app.languages.chosenFor(a), "en");
  await answer(app, saved("en"));
  assert.equal(isRunning(app, a), false);
  assert.equal(app.languages.chosenFor(a), undefined);
  assert.equal(app.languages.isNotSaved(a), false);
  assert.deepEqual(app.told, ["a has en"]);
  assert.deepEqual(sent(app), ["a en"]);
});

test("language saving: a choice for a profile that is about to open leaves the screen as it is, and is saved like any other", async () => {
  for (const end of [saved("en"), lost, refused]) {
    const app = openApp();
    choose(app, "en");
    app.languages.chooseFor(a, "en");
    // The opening asks for this, so it does not show the language that the server has.
    assert.equal(app.languages.chosenFor(a), "en");
    assert.equal(app.page.shown(), "en");
    app.languages.showFor(a, "en");
    app.screens.open("settings", a);
    // The next choice waits for the end of the first one.
    choose(app, "id", "en");
    assert.deepEqual(sent(app), ["a en"]);
    await answer(app, end);
    assert.deepEqual(sent(app), ["a en", "a en"]);
    await answer(app, end);
    assert.equal(app.languages.isNotSaved(a), end.kind !== "success");
    assert.equal(app.page.shown(), "en");
  }
});

test("language saving: a tap on the language that is shown already sends nothing", async () => {
  const app = openApp(a);
  choose(app, "id");
  assert.deepEqual(sent(app), []);
  choose(app, "en", "en");
  await answer(app, saved("en"));
  assert.deepEqual(sent(app), ["a en"]);
});

test("language saving: en, id, en during one slow save sends the first and then only the last", async () => {
  for (const end of [saved("en"), lost, refused]) {
    const app = openApp(a);
    choose(app, "en", "id", "en");
    await nextTurn();
    // Never two at a time.
    assert.deepEqual(sent(app), ["a en"]);
    await answer(app, end);
    assert.deepEqual(sent(app), ["a en", "a en"]);
    await answer(app, saved("en"));
    assert.deepEqual(sent(app), ["a en", "a en"]);
    assert.equal(app.page.shown(), "en");
    assert.equal(app.languages.isNotSaved(a), false);
  }
});

test("language saving: of many choices during one save there is only one that waits", async () => {
  const app = openApp(a);
  for (let round = 0; round < 50; round += 1) {
    choose(app, "en", "id");
  }
  assert.deepEqual(sent(app), ["a en"]);
  assert.equal(app.languages.chosenFor(a), "id");
  await answer(app, saved("en"));
  await answer(app, saved("id"));
  await nextTurn();
  assert.deepEqual(sent(app), ["a en", "a id"]);
  assert.equal(isRunning(app, a), false);
  assert.deepEqual(app.told, ["a has en", "a has id"]);
});

test("language saving: a choice during the second save waits for its end as well", async () => {
  const app = openApp(a);
  choose(app, "en", "id");
  await answer(app, saved("en"));
  choose(app, "en");
  assert.deepEqual(sent(app), ["a en", "a id"]);
  await answer(app, lost);
  assert.deepEqual(sent(app), ["a en", "a id", "a en"]);
  await answer(app, saved("en"));
  assert.equal(app.languages.isNotSaved(a), false);
});

test("language saving: a choice that comes in the moment in which a save begins or ends is not forgotten", async () => {
  for (const atTheBeginning of [true, false]) {
    const app = openApp(a);
    let chosen = false;
    app.actions.onChange(() => {
      if (isRunning(app, a) === atTheBeginning && !chosen) {
        chosen = true;
        choose(app, "id");
      }
    });
    choose(app, "en");
    if (!atTheBeginning) {
      await answer(app, saved("en"));
    }
    await answer(app, saved("id"));
    assert.deepEqual(sent(app), atTheBeginning ? ["a id"] : ["a en", "a id"]);
  }
});

test("language saving: a waiting choice is sent after a failure and after the child has left", async () => {
  for (const end of [saved("en"), lost, refused]) {
    for (const leave of [
      ({ screens }: App) => screens.open("start"),
      ({ screens }: App) => screens.open("map", b),
      ({ screens }: App) => screens.open("map", a),
    ]) {
      const app = openApp(a);
      choose(app, "en", "id");
      leave(app);
      const visit = app.screens.shown();
      await answer(app, end);
      assert.deepEqual(sent(app), ["a en", "a id"]);
      await answer(app, saved("id"));
      assert.equal(app.screens.shown(), visit);
    }
  }
});

test("language saving: a failed save keeps the language on the screen, says so, and another try sends it", async () => {
  for (const end of [lost, refused]) {
    const app = openApp(a);
    choose(app, "en");
    await answer(app, end);
    assert.equal(app.page.shown(), "en");
    assert.equal(device(app), "en");
    assert.equal(app.languages.isNotSaved(a), true);
    assert.deepEqual(app.told, end === lost ? ["a is lost"] : []);
    // Nothing is sent by itself.
    await nextTurn();
    assert.deepEqual(sent(app), ["a en"]);

    app.languages.saveAgain();
    app.languages.saveAgain();
    assert.equal(app.languages.isNotSaved(a), false);
    await answer(app, saved("en"));
    assert.deepEqual(sent(app), ["a en", "a en"]);
    assert.equal(app.languages.isNotSaved(a), false);
    app.languages.saveAgain();
    assert.deepEqual(sent(app), ["a en", "a en"]);
  }
});

test("language saving: whether it is saved is decided by the last choice", async () => {
  for (const [first, second, notSaved] of [
    [lost, saved("id"), false],
    [saved("en"), lost, true],
    [lost, lost, true],
  ] as const) {
    const app = openApp(a);
    const told: boolean[] = [];
    app.languages.onChange(() => told.push(app.languages.isNotSaved(a)));
    choose(app, "en", "id");
    await answer(app, first);
    assert.equal(app.languages.isNotSaved(a), false);
    await answer(app, second);
    assert.equal(app.languages.isNotSaved(a), notSaved);
    // No message in between that would go away again.
    assert.deepEqual(told, notSaved ? [true] : []);
  }
});

test("language saving: what is not saved belongs to its own profile", async () => {
  const app = openApp(a);
  choose(app, "en");
  await answer(app, lost);
  app.screens.open("settings", b);
  assert.equal(app.languages.isNotSaved(b), false);
  assert.equal(app.languages.isNotSaved(a), true);
  app.languages.saveAgain();
  await nextTurn();
  assert.deepEqual(sent(app), ["a en"]);
});

test("language saving: opening a profile shows its language and ends a choice that was not saved", async () => {
  const app = openApp(a);
  choose(app, "en");
  await answer(app, lost);
  app.languages.showFor(a, "id");
  assert.equal(app.page.shown(), "id");
  assert.equal(device(app), "id");
  assert.equal(app.languages.isNotSaved(a), false);
  assert.deepEqual(sent(app), ["a en"]);
});

test("language saving: a late answer changes neither the language of another profile nor the device default", async () => {
  for (const end of [saved("en"), lost, refused, { kind: "not-known" }] as const) {
    const app = openApp(a);
    choose(app, "en");
    app.languages.showFor(b, "id");
    app.screens.open("map", b);
    const visit = app.screens.shown();
    const { written } = app.storage;
    const before = written.length;
    await answer(app, end);
    assert.equal(app.page.shown(), "id");
    assert.equal(device(app), "id");
    assert.equal(written.length, before);
    assert.equal(app.screens.shown(), visit);
    assert.equal(app.languages.isNotSaved(b), false);
  }
});

test("language saving: a kept choice that is sent later changes the language of nobody", async () => {
  const app = openApp(a);
  choose(app, "en", "id", "en");
  app.languages.showFor(b, "id");
  app.screens.open("map", b);
  await answer(app, saved("en"));
  assert.deepEqual(sent(app), ["a en", "a en"]);
  assert.equal(app.page.shown(), "id");
  await answer(app, saved("en"));
  assert.equal(app.page.shown(), "id");
  assert.equal(device(app), "id");
});

test("language saving: two profiles save at the same time without waiting for each other", async () => {
  const app = openApp(a);
  choose(app, "en");
  app.screens.open("settings", b);
  choose(app, "id", "en");
  assert.deepEqual(sent(app), ["a en", "b id"]);
  assert.equal(app.languages.chosenFor(a), "en");
  assert.equal(app.languages.chosenFor(b), "en");
  // The second one ends first.
  app.fake.calls[1]?.answer(saved("id"));
  await nextTurn();
  assert.deepEqual(sent(app), ["a en", "b id", "b en"]);
});

test("language saving: a profile that the server does not know is marked, and a waiting choice is dropped", async () => {
  const app = openApp(a);
  choose(app, "en", "id");
  await answer(app, { kind: "not-known" });
  assert.deepEqual(sent(app), ["a en"]);
  assert.deepEqual(app.told, ["a is unknown"]);
  assert.equal(app.languages.chosenFor(a), undefined);
  assert.equal(app.languages.isNotSaved(a), false);
  assert.equal(isRunning(app, a), false);
});

test("language saving: for a forgotten profile no choice is sent, and the end of its save changes nothing", async () => {
  for (const end of [saved("en"), lost, refused, { kind: "not-known" }] as const) {
    const app = openApp(a);
    choose(app, "en", "id");
    app.languages.forget(a);
    assert.equal(app.languages.chosenFor(a), undefined);
    await answer(app, end);
    assert.deepEqual(sent(app), ["a en"]);
    assert.deepEqual(app.told, []);
    assert.equal(app.languages.isNotSaved(a), false);
    assert.equal(isRunning(app, a), false);
  }
});

test("language saving: the message goes with its profile, and that of another one stays", async () => {
  const app = openApp(a);
  choose(app, "en");
  await answer(app, lost);
  app.screens.open("settings", b);
  choose(app, "id");
  await answer(app, lost);
  let told = 0;
  app.languages.onChange(() => {
    told += 1;
  });
  app.languages.forget(a);
  assert.equal(told, 1);
  assert.equal(app.languages.isNotSaved(a), false);
  assert.equal(app.languages.isNotSaved(b), true);
});

test("language saving: a save is never given the signal of the screen", async () => {
  const app = openApp(a);
  choose(app, "en");
  app.screens.open("start");
  await nextTurn();
  // The fake client would have ended the call.
  assert.equal(app.fake.calls[0]?.answered, false);
  assert.equal(app.languages.chosenFor(a), "en");
});

test("language saving: making it, listening and asking send nothing", async () => {
  const app = openApp(a);
  app.languages.onChange(() => {});
  app.languages.isNotSaved(a);
  app.languages.chosenFor(a);
  app.languages.saveAgain();
  await nextTurn();
  assert.deepEqual(app.fake.calls, []);
  assert.deepEqual(app.storage.written, []);
});

test("language saving: whoever listens is told until it goes", async () => {
  const app = openApp(a);
  let told = 0;
  const stop = app.languages.onChange(() => {
    told += 1;
  });
  choose(app, "en");
  await answer(app, lost);
  assert.equal(told, 1);
  app.languages.saveAgain();
  assert.equal(told, 2);
  stop();
  await answer(app, lost);
  assert.equal(app.languages.isNotSaved(a), true);
  assert.equal(told, 2);
});

test("language saving: over many mixed steps one save runs at a time and the last choice is the last one sent", async () => {
  // Always the same numbers, so that a failure can be repeated.
  let seed = 7;
  const pick = (count: number) => {
    seed = (seed * 48_271) % 2_147_483_647;
    return seed % count;
  };
  for (let round = 0; round < 300; round += 1) {
    const app = openApp(a);
    const last = new Map<ProfileHandle, string>();
    for (let step = 0; step < 16; step += 1) {
      const open = pick(2) === 0 ? a : b;
      const { profile, screen } = app.screens.shown();
      if (pick(4) === 0) {
        app.languages.showFor(open, app.languages.chosenFor(open) ?? "id");
        app.screens.open("settings", open);
      } else if (pick(2) === 0 && screen === "settings" && profile !== undefined) {
        const language = app.page.shown() === "id" ? "en" : "id";
        choose(app, language);
        last.set(profile, `${nameOf(profile)} ${language}`);
      } else {
        const waiting = app.fake.calls.find((call) => !call.answered);
        const language = waiting?.given[1] as Language;
        waiting?.answer(pick(2) === 0 ? lost : saved(language));
      }
      for (const one of [a, b]) {
        const open = app.fake.calls.filter((call) => call.given[0] === one && !call.answered);
        assert.ok(open.length <= 1);
      }
      if (pick(2) === 0) {
        await nextTurn();
      }
    }
    for (let turn = 0; turn < 4; turn += 1) {
      await nextTurn();
      for (const call of app.fake.calls.filter(({ answered }) => !answered)) {
        call.answer(lost);
      }
    }
    await nextTurn();
    for (const [profile, choice] of last) {
      assert.equal(
        sent(app)
          .filter((one) => one.startsWith(nameOf(profile)))
          .at(-1),
        choice,
      );
      assert.equal(app.languages.chosenFor(profile), undefined);
    }
  }
});
