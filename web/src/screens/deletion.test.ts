import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import type { Outcome } from "../api/outcome.ts";
import { FakeClient } from "../app/fakes.ts";
import { appState, type PageWindow } from "../app/state.ts";
import { pictures } from "../art/index.ts";
import { languages } from "../keys.ts";
import { FakeClock, FakeLocks, FakeStorage } from "../storage/fakes.ts";
import { handleOfId, type ProfileHandle } from "../storage/profiles.ts";
import { translations } from "../translations.ts";
import { deleteShownPlayer, question } from "./deletion.ts";
import { isRemoving } from "./picker.ts";
import type { SettingsVisit } from "./settings.ts";

const ids = ["a", "b"].map((one) => one.repeat(32)) as [string, string];
const [a, b] = ids.map(handleOfId) as [ProfileHandle, ProfileHandle];
const nameOf = (profile: ProfileHandle | undefined) =>
  profile === a ? "a" : profile === b ? "b" : "nobody";

const listKey = "stepwise.profiles";
const listOf = (...some: readonly string[]) =>
  `{"version":1,"profiles":[${some.map((id) => `{"id":"${id}","mark":${ids.indexOf(id) + 1}}`).join(",")}]}`;

// The whole app with a replaced browser, and the question for the first player.
function openQuestion(list: string = listOf(...ids)) {
  const clock = new FakeClock();
  const storage = new FakeStorage({ [listKey]: list, "stepwise.language": "en" });
  const browser = Object.assign(new EventTarget(), {
    localStorage: storage,
    navigator: { locks: new FakeLocks(), storage: undefined },
    document: { documentElement: { lang: "" } },
    setTimeout: clock.setTimeout.bind(clock),
    clearTimeout: clock.clearTimeout.bind(clock),
  });
  const fake = new FakeClient();
  const app = appState(browser as unknown as PageWindow, fake.client);
  app.screens.open("deletion", a);
  return {
    app,
    fake,
    storage,
    visit: app.screens.shown() as SettingsVisit,
    async answer(outcome: Outcome<"deleted">) {
      fake.answer("deleteProfile", outcome);
      await nextTurn();
    },
  };
}

type Question = ReturnType<typeof openQuestion>;

const deleted = { kind: "success", data: "deleted" } as const;
const notKnown = { kind: "not-known" } as const;
const lost = { kind: "lost" } as const;
const refusals = [
  { kind: "refused", code: "unknown" },
  { kind: "refused", code: "invalid_request" },
  { kind: "refused", code: "rate_limited", waitSeconds: 60 },
] as const;

const { deletion: words } = translations;

const shown = ({ app }: Question) =>
  `${app.screens.shown().screen} of ${nameOf(app.screens.shown().profile)}`;
const stored = ({ storage }: Question) => storage.values.get(listKey);
const message = ({ app }: Question) => {
  const said = app.messages.shown();
  return said && { picture: said.sign.picture, text: said.text };
};
const notKnownMessage = { picture: pictures.notKnown, text: words.notKnown };
const notDeletedMessage = { picture: pictures.notDeleted, text: words.notDeleted };

test("delete question: the confirming tap sends one delete call for its player, and more taps in the same moment send no other", async () => {
  const q = openQuestion();
  const ends = [1, 2, 3].map(() => deleteShownPlayer(q.app, q.visit));
  await nextTurn();
  assert.deepEqual(q.fake.names(), ["deleteProfile"]);
  assert.deepEqual(q.fake.calls[0]?.given, [a]);
  assert.equal(isRemoving(q.app, a), true);
  assert.equal(isRemoving(q.app, b), false);
  assert.equal(q.app.waiting.isShown(), true);
  // And one more while the first one is at work.
  await deleteShownPlayer(q.app, q.visit);
  assert.deepEqual(q.fake.names(), ["deleteProfile"]);
  await q.answer(deleted);
  await Promise.all(ends);
  assert.equal(isRemoving(q.app, a), false);
  assert.equal(shown(q), "start of nobody");
});

test("delete question: after a 204 or a 401 the player is gone from the list and the start screen is shown without a message, after the last one as on a first visit, with the language of the device kept", async () => {
  for (const outcome of [deleted, notKnown]) {
    for (const [list, left] of [
      [listOf(...ids), listOf(ids[1])],
      [listOf(ids[0]), listOf()],
    ] as const) {
      const q = openQuestion(list);
      const end = deleteShownPlayer(q.app, q.visit);
      await q.answer(outcome);
      await end;
      assert.equal(shown(q), "start of nobody");
      assert.equal(stored(q), left);
      assert.equal(message(q), undefined);
      assert.equal(q.storage.values.get("stepwise.language"), "en");
    }
  }
});

test("delete question: after a lost answer it says that it is not known whether the player is deleted, the ID stays, and another tap tries again", async () => {
  const q = openQuestion();
  const before = stored(q);
  for (const count of [1, 2]) {
    const end = deleteShownPlayer(q.app, q.visit);
    await q.answer(lost);
    await end;
    assert.equal(shown(q), "deletion of a");
    assert.equal(stored(q), before);
    assert.deepEqual(message(q), notKnownMessage);
    assert.equal(q.fake.calls.length, count);
  }
  const end = deleteShownPlayer(q.app, q.visit);
  await q.answer(notKnown);
  await end;
  assert.equal(stored(q), listOf(ids[1]));
});

test("delete question: after a refusal of any kind it says that the player is not deleted yet, the ID stays, and another tap tries again at once", async () => {
  for (const refusal of refusals) {
    const q = openQuestion();
    const before = stored(q);
    const end = deleteShownPlayer(q.app, q.visit);
    await q.answer(refusal);
    await end;
    assert.equal(shown(q), "deletion of a");
    assert.equal(stored(q), before);
    assert.deepEqual(message(q), notDeletedMessage);
    void deleteShownPlayer(q.app, q.visit);
    await nextTurn();
    assert.equal(q.fake.calls.length, 2);
  }
});

test("delete question: another try takes the message away before its answer comes, so that the same one is announced again", async () => {
  const q = openQuestion();
  for (const [outcome, said] of [
    [lost, notKnownMessage],
    [lost, notKnownMessage],
    [refusals[0], notDeletedMessage],
    [refusals[0], notDeletedMessage],
  ] as const) {
    const end = deleteShownPlayer(q.app, q.visit);
    assert.equal(message(q), undefined);
    await q.answer(outcome);
    await end;
    assert.deepEqual(message(q), said);
  }
});

test("delete question: with a list of a newer version nothing is sent, and the screen that explains it is shown for the same player", async () => {
  const list = listOf(...ids).replace('"version":1', '"version":2');
  const q = openQuestion(list);
  await deleteShownPlayer(q.app, q.visit);
  assert.deepEqual(q.fake.names(), []);
  assert.equal(shown(q), "newer-data of a");
  assert.equal(stored(q), list);
});

test("delete question: a tap from a question that is gone sends nothing, also when another question is shown", async () => {
  const q = openQuestion();
  for (const open of [
    () => q.app.screens.open("settings", a),
    () => q.app.screens.open("deletion", a),
    () => q.app.screens.open("deletion", b),
    () => q.app.screens.open("start"),
  ]) {
    open();
    const now = q.app.screens.shown();
    await deleteShownPlayer(q.app, q.visit);
    assert.equal(q.app.screens.shown(), now);
  }
  assert.deepEqual(q.fake.names(), []);
});

test("delete question: an answer that comes after leaving shows nothing, and moves the child only while the same player is open", async () => {
  for (const outcome of [lost, refusals[0]]) {
    const q = openQuestion();
    const end = deleteShownPlayer(q.app, q.visit);
    q.app.screens.goBack("settings");
    await q.answer(outcome);
    await end;
    assert.equal(shown(q), "settings of a");
    assert.equal(message(q), undefined);
  }
  for (const [leave, after, isMoved] of [
    [(q: Question) => q.app.screens.goBack("settings"), "start of nobody", true],
    [(q: Question) => q.app.screens.open("deletion", b), "deletion of b", false],
    [(q: Question) => q.app.screens.open("start"), "start of nobody", false],
  ] as const) {
    const q = openQuestion();
    const end = deleteShownPlayer(q.app, q.visit);
    leave(q);
    const visit = q.app.screens.shown().number;
    await q.answer(deleted);
    await end;
    assert.equal(shown(q), after);
    assert.equal(q.app.screens.shown().number !== visit, isMoved);
    assert.equal(stored(q), listOf(ids[1]));
    assert.equal(message(q), undefined);
  }
});

test("delete question: when the browser cannot take the ID out, the start screen has the card marked and no message", async () => {
  const q = openQuestion();
  const before = stored(q);
  q.storage.refusedKeys.add(listKey);
  const end = deleteShownPlayer(q.app, q.visit);
  await q.answer(deleted);
  await end;
  assert.equal(shown(q), "start of nobody");
  assert.equal(q.app.cards.stateOf(a).kind, "not-removed");
  assert.equal(stored(q), before);
  assert.equal(message(q), undefined);
});

test("delete question: the pictures of deleting and of the lost progress stand for it, and no text says that a player is deleted when that is not known", () => {
  assert.deepEqual(
    question.signs.map(({ picture }) => picture),
    [pictures.deletePlayer, pictures.progressLost],
  );
  assert.equal(question.text, words.question);
  assert.match(words.question.id, /^Semua kemajuan pemain ini akan hilang .*Hapus pemain ini\?$/);
  assert.match(
    words.question.en,
    /^All progress of this player will be lost .*Delete this player\?$/,
  );
  assert.match(words.notDeleted.id, /^Pemain ini belum dihapus\./);
  assert.match(words.notDeleted.en, /^This player is not deleted yet\./);
  assert.match(words.notKnown.id, /^Belum tahu apakah pemain ini sudah dihapus\./);
  assert.match(words.notKnown.en, /^We do not know if this player has been deleted\./);
  // Before the answer nothing says that it has happened.
  for (const language of languages) {
    assert.doesNotMatch(words.question[language], /sudah dihapus|was deleted|is deleted/i);
    assert.doesNotMatch(question.signs.map(({ name }) => name[language]).join(), /sudah|deleted/i);
  }
});

// Every source file of the app, without the tests, as path and text.
function sources(): [string, string][] {
  const root = fileURLToPath(new URL("../", import.meta.url));
  return readdirSync(root, { recursive: true, encoding: "utf8" })
    .filter((path) => /\.tsx?$/.test(path) && !path.endsWith(".test.ts"))
    .map((path) => [path.replaceAll("\\", "/"), readFileSync(`${root}/${path}`, "utf8")]);
}

const occurrences = (pattern: RegExp) =>
  sources().flatMap(([path, text]) => (text.match(pattern) ?? []).map(() => path));

test("delete question: confirmDeletion() has one caller, and that one is the tap on the confirming control alone", () => {
  // removing.ts defines it and calls nothing of itself.
  assert.deepEqual(occurrences(/\.confirmDeletion\b/g), ["screens/deletion.ts"]);
  assert.deepEqual(occurrences(/\bdeleteShownPlayer\b/g).sort(), [
    "screens/DeleteScreen.tsx",
    "screens/DeleteScreen.tsx",
    "screens/deletion.ts",
    "screens/deletion.ts",
  ]);
  const screen = sources().find(([path]) => path === "screens/DeleteScreen.tsx")?.[1] ?? "";
  assert.match(screen, /onTap=\{\(\) => void deleteShownPlayer\(app, visit\)\}/);
  // Nothing on the screen runs by itself.
  assert.doesNotMatch(screen, /useEffect|useLayoutEffect|setTimeout|setInterval/);
});
