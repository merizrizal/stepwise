import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";
import { FakeClient } from "../app/fakes.ts";
import { waysBack } from "../app/navigation.ts";
import { appState, type PageWindow } from "../app/state.ts";
import { pictures } from "../art/index.ts";
import { type Language, languages, pathways } from "../keys.ts";
import { FakeClock, FakeLocks, FakeStorage } from "../storage/fakes.ts";
import { handleOfId, type ProfileHandle } from "../storage/profiles.ts";
import {
  hasWords,
  languageNotSaved,
  openCodeEntryFrom,
  openDeletion,
  openShowCode,
  type SettingsVisit,
  saveLanguageAgain,
} from "./settings.ts";

const ids = ["a", "b"].map((one) => one.repeat(32)) as [string, string];
const [a, b] = ids.map(handleOfId) as [ProfileHandle, ProfileHandle];

// The whole app with a replaced browser, and the settings of a player opened from its map.
function openSettings() {
  const clock = new FakeClock();
  const browser = Object.assign(new EventTarget(), {
    localStorage: new FakeStorage({
      "stepwise.profiles": `{"version":1,"profiles":[{"id":"${ids[0]}","mark":1},{"id":"${ids[1]}","mark":2}]}`,
    }),
    navigator: { locks: new FakeLocks(), storage: undefined },
    document: { documentElement: { lang: "" } },
    setTimeout: clock.setTimeout.bind(clock),
    clearTimeout: clock.clearTimeout.bind(clock),
  });
  const fake = new FakeClient();
  const app = appState(browser as unknown as PageWindow, fake.client);
  app.screens.open("pathway", a);
  app.place.openMap("builder");
  app.screens.open("settings", a);
  return {
    app,
    fake,
    visit: app.screens.shown() as SettingsVisit,
    saves: () =>
      fake.calls.filter(({ name }) => name === "saveLanguage").map(({ given }) => given[1]),
    // The player and its language are the same in every answer.
    async answer(kind: "success" | "lost", language: Language = "en") {
      const data = { nickname: "sunny", avatar: "fox", language };
      fake.answer("saveLanguage", kind === "success" ? { kind, data } : { kind });
      await nextTurn();
    },
  };
}

test("settings: only Builder has words beside the pictures, and nobody has without a known pathway", () => {
  assert.deepEqual(
    pathways.map((pathway) => [pathway, hasWords(pathway)]),
    [
      ["explorer", false],
      ["builder", true],
    ],
  );
  assert.equal(hasWords(undefined), false);
});

test("settings: the notice speaks of the language and not of the player, with a picture for the language and one for what is not saved", () => {
  const { signs, text } = languageNotSaved;
  assert.deepEqual(
    signs.map(({ picture }) => picture),
    [pictures.languages, pictures.notSaved],
  );
  assert.match(text.id, /bahasa/i);
  assert.match(text.en, /language/i);
  for (const language of languages) {
    assert.doesNotMatch(text[language], /pemain|player|hilang|lost|gone/i);
  }
});

test("settings: the three actions open their screens for the same player, lead back here and send nothing", () => {
  for (const [open, screen] of [
    [openShowCode, "show-code"],
    [openCodeEntryFrom, "code-entry"],
    [openDeletion, "deletion"],
  ] as const) {
    const { app, fake, visit } = openSettings();
    open(app, visit);
    const shown = app.screens.shown();
    assert.deepEqual([shown.screen, shown.profile === a], [screen, true]);
    assert.equal(waysBack(shown)[0], "settings");
    app.screens.goBack("settings");
    // The way on to the map still knows which one it was.
    assert.equal(app.place.pathway(), "builder");
    assert.deepEqual(fake.names(), []);
  }
});

test("settings: a tap from settings that are gone does nothing", async () => {
  const opened = openSettings();
  const { app, fake, visit } = opened;
  app.languages.choose("en");
  await opened.answer("lost");
  assert.equal(app.languages.isNotSaved(a), true);
  for (const profile of [a, b]) {
    // Another visit of the same settings, and the settings of another player.
    app.screens.open("settings", profile);
    const now = app.screens.shown();
    for (const tap of [openShowCode, openCodeEntryFrom, openDeletion, saveLanguageAgain]) {
      tap(app, visit);
      assert.equal(app.screens.shown(), now);
    }
  }
  assert.deepEqual(fake.names(), ["saveLanguage"]);
});

test("settings: another try sends the language on the screen once, and nothing when all is saved", async () => {
  const opened = openSettings();
  const { app, visit } = opened;
  saveLanguageAgain(app, visit);
  assert.deepEqual(opened.saves(), []);
  app.languages.choose("en");
  await opened.answer("lost");
  // Two in one moment.
  saveLanguageAgain(app, visit);
  saveLanguageAgain(app, visit);
  assert.deepEqual(opened.saves(), ["en", "en"]);
  assert.equal(app.languages.isNotSaved(a), false);
  await opened.answer("success");
  assert.equal(app.languages.isNotSaved(a), false);
  saveLanguageAgain(app, visit);
  assert.deepEqual(opened.saves(), ["en", "en"]);
});
