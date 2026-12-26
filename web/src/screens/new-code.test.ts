import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";
import type { NewCode, Outcome } from "../api/outcome.ts";
import { FakeClient } from "../app/fakes.ts";
import { appState, type PageWindow } from "../app/state.ts";
import { pictures } from "../art/index.ts";
import { type Language, languages } from "../keys.ts";
import { FakeClock, FakeLocks, FakeStorage } from "../storage/fakes.ts";
import { handleOfId, type ProfileHandle } from "../storage/profiles.ts";
import { translations } from "../translations.ts";
import { codeNotice, isMakingCode, makeCode, placesOf, warning } from "./new-code.ts";
import type { SettingsVisit } from "./settings.ts";

const ids = ["a", "b"].map((one) => one.repeat(32)) as [string, string];
const [a, b] = ids.map(handleOfId) as [ProfileHandle, ProfileHandle];

// The whole app with a replaced browser, and the warning for the first player.
function openWarning() {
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
  app.screens.open("show-code", a);
  return {
    app,
    fake,
    visit: app.screens.shown() as SettingsVisit,
    async answer(outcome: Outcome<NewCode>) {
      fake.answer("makeNewCode", outcome);
      await nextTurn();
    },
  };
}

const made: Outcome<NewCode> = { kind: "success", data: { recoveryCode: "7K3MPQ" } };
const lost = { kind: "lost" } as const;
const refused = { kind: "refused", code: "unknown" } as const;
const notKnown = { kind: "not-known" } as const;

const { codes: words } = translations;

// The three statements of WR-T4.
const statements: Readonly<Record<Language, readonly RegExp[]>> = {
  id: [
    /^Kode tidak bisa ditampilkan\./,
    /\bKode lama mungkin tidak berlaku lagi\./,
    /\bKamu bisa membuat kode baru\.$/,
  ],
  en: [
    /^No code can be shown\./,
    /\bThe old code may no longer work\./,
    /\bYou can make a new one\.$/,
  ],
};

test("new code: after a lost answer the text says that no code can be shown, that the old one may no longer work and that a new one can be made", () => {
  for (const language of languages) {
    for (const statement of statements[language]) {
      assert.match(words.lost[language], statement);
    }
    // Nobody knows whether one was made.
    assert.doesNotMatch(words.lost[language], /dibuat|not made|was made|no new code/i);
  }
});

test("new code: the warning and the notice about a code that was made say that the old one ends, and no text sounds as if a player were lost", () => {
  assert.equal(warning.sign.picture, pictures.oldCodeEnds);
  assert.match(warning.text.id, /kode lama tidak berlaku lagi/);
  assert.match(warning.text.en, /the old code stops working/);
  assert.match(words.notShown.id, /sudah dibuat.* Kode lama tidak berlaku lagi/);
  assert.match(words.notShown.en, /was made.* The old code no longer works/);
  for (const text of Object.values(words)) {
    for (const language of languages) {
      assert.doesNotMatch(text[language], /pemain|player|hilang|lost|gone/i);
    }
  }
});

test("new code: the confirming tap sends one call, and only a lost answer and a refusal are told on the warning", async () => {
  for (const [outcome, screen, message] of [
    [made, "code", undefined],
    [lost, "show-code", { picture: pictures.noCode, text: words.lost }],
    [refused, "show-code", { picture: pictures.generalError, text: translations.errors.general }],
    [notKnown, "start", undefined],
  ] as const) {
    const { app, fake, visit, answer } = openWarning();
    const end = makeCode(app, visit);
    assert.equal(isMakingCode(app, a), true);
    assert.equal(isMakingCode(app, b), false);
    // Two more in the same moment.
    await Promise.all([makeCode(app, visit), makeCode(app, visit)]);
    await answer(outcome);
    await end;
    assert.equal(isMakingCode(app, a), false);
    assert.equal(app.screens.shown().screen, screen);
    const shown = app.messages.shown();
    assert.deepEqual(shown && { picture: shown.sign.picture, text: shown.text }, message);
    assert.deepEqual(
      fake.names().filter((name) => name !== "readProfile"),
      ["makeNewCode"],
    );
  }
});

test("new code: another try takes the message away before its answer comes, so that the same one is announced again", async () => {
  const { app, fake, visit, answer } = openWarning();
  for (const count of [1, 2, 3]) {
    const end = makeCode(app, visit);
    assert.equal(app.messages.shown(), undefined);
    await answer(lost);
    await end;
    assert.equal(app.messages.shown()?.text, words.lost);
    assert.equal(fake.calls.length, count);
  }
});

test("new code: a tap from a warning that is gone sends nothing, also when another warning is shown", async () => {
  const { app, fake, visit } = openWarning();
  for (const open of [
    () => app.screens.open("settings", a),
    () => app.screens.open("show-code", a),
    () => app.screens.open("show-code", b),
    () => app.screens.open("code", a),
  ]) {
    open();
    const now = app.screens.shown();
    await makeCode(app, visit);
    assert.equal(app.screens.shown(), now);
  }
  assert.deepEqual(fake.names(), []);
});

test("new code: what comes after leaving is told by the notice of its own player only, until the next try begins", async () => {
  for (const [outcome, text] of [
    [made, words.notShown],
    [lost, words.lost],
    [refused, undefined],
  ] as const) {
    const { app, visit, answer } = openWarning();
    assert.equal(codeNotice(app, a), undefined);
    const end = makeCode(app, visit);
    app.screens.goBack("settings");
    await answer(outcome);
    await end;
    assert.equal(app.messages.shown(), undefined);
    const notice = codeNotice(app, a);
    assert.equal(notice?.text, text);
    // The same object, so that a component does not draw for ever.
    assert.equal(codeNotice(app, a), notice);
    if (notice !== undefined) {
      assert.deepEqual(
        notice.signs.map(({ picture }) => picture),
        [pictures.noCode, pictures.oldCodeEnds],
      );
    }
    assert.equal(codeNotice(app, b), undefined);
    app.screens.open("show-code", a);
    void makeCode(app, app.screens.shown() as SettingsVisit);
    assert.equal(codeNotice(app, a), undefined);
  }
});

test("new code: a code is taken apart into its characters in their order", () => {
  assert.deepEqual(placesOf("7K0077"), [
    { place: 1, character: "7" },
    { place: 2, character: "K" },
    { place: 3, character: "0" },
    { place: 4, character: "0" },
    { place: 5, character: "7" },
    { place: 6, character: "7" },
  ]);
});
