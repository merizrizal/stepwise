import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";
import { inspect } from "node:util";
import type { NewCode, Outcome } from "../api/outcome.ts";
import { handleOfId, type ProfileHandle } from "../storage/profiles.ts";
import { FakeClient } from "./fakes.ts";
import { type ScreenNavigation, screenNames, screenNavigation } from "./navigation.ts";
import { type RunningActions, runningActions } from "./ownership.ts";
import {
  type CodeAction,
  type NewCodeEnd,
  type RecoveryCodes,
  recoveryCodes,
} from "./recovery-code.ts";

const [a, b] = ["a", "b"].map((one) => handleOfId(one.repeat(32))) as [
  ProfileHandle,
  ProfileHandle,
];
const nameOf = (profile: unknown) => (profile === a ? "a" : profile === b ? "b" : "nobody");

interface App {
  readonly screens: ScreenNavigation;
  readonly actions: RunningActions<CodeAction>;
  readonly fake: FakeClient;
  readonly codes: RecoveryCodes;
  // The profiles that were marked as unknown.
  readonly marked: string[];
}

// With the warning on the screen, for the first profile.
function openApp(): App {
  const screens = screenNavigation();
  screens.open("show-code", a);
  const actions = runningActions<CodeAction>();
  const fake = new FakeClient();
  const marked: string[] = [];
  const codes = recoveryCodes({
    ...{ client: fake.client, screens, actions },
    cards: { markUnknown: (profile) => marked.push(nameOf(profile)) },
  });
  return { screens, actions, fake, codes, marked };
}

const made = (recoveryCode = "7K3MPQ"): Outcome<NewCode> => ({
  kind: "success",
  data: { recoveryCode },
});
const lost = { kind: "lost" } as const;
const notKnown = { kind: "not-known" } as const;
const refused = { kind: "refused", code: "unknown" } as const;

const place = ({ screens }: App) =>
  `${screens.shown().screen} of ${nameOf(screens.shown().profile)}`;
const notices = ({ codes }: App) => [codes.noticeFor(a), codes.noticeFor(b)];
const sent = ({ fake }: App) => fake.calls.map(({ name, given }) => `${name} ${nameOf(given[0])}`);

async function answer(app: App, outcome: Outcome<NewCode>): Promise<void> {
  app.fake.answer("makeNewCode", outcome);
  await nextTurn();
}

// One whole attempt from the warning, during which something can happen.
async function attempt(
  app: App,
  outcome: Outcome<NewCode>,
  during: (app: App) => void = () => {},
): Promise<NewCodeEnd> {
  const end = app.codes.make();
  during(app);
  await answer(app, outcome);
  return end;
}

const leavings: ((app: App) => void)[] = [
  ({ screens }) => screens.goBack("settings"),
  ({ screens }) => screens.open("start"),
  ({ screens }) => screens.open("map", b),
  // The same screen again is another visit.
  ({ screens }) => screens.open("show-code", a),
  ({ screens }) => screens.open("show-code", b),
];

test("recovery code: one confirmed tap makes one code and opens the screen that shows it", async () => {
  const app = openApp();
  const found: unknown[] = [];
  app.screens.onChange(() => found.push([place(app), app.codes.shownCode()]));
  const end = app.codes.make();
  assert.deepEqual(sent(app), ["makeNewCode a"]);
  assert.equal(app.actions.isRunning("new-code", a), true);
  assert.equal(app.codes.shownCode(), undefined);
  await answer(app, made());
  assert.deepEqual(await end, { result: { kind: "shown" }, here: false });
  assert.equal(place(app), "code of a");
  assert.equal(app.codes.shownCode(), "7K3MPQ");
  // Whoever was told about the new screen has found the code already.
  assert.deepEqual(found, [["code of a", "7K3MPQ"]]);
  assert.deepEqual(notices(app), [undefined, undefined]);
  assert.equal(app.actions.isRunning("new-code", a), false);
});

test("recovery code: a shown code is dropped when its screen is left, whichever way", async () => {
  const ways: ((app: App) => void)[] = [
    ({ screens }) => screens.goBack("settings"),
    ({ screens }) => screens.open("start"),
    ({ screens }) => screens.open("code", a),
    ({ screens }) => screens.open("code", b),
  ];
  for (const leave of ways) {
    const app = openApp();
    await attempt(app, made());
    const found: unknown[] = [];
    app.screens.onChange(() => found.push(app.codes.shownCode()));
    leave(app);
    assert.deepEqual(found, [undefined]);
    // And it does not come back with its screen.
    app.screens.open("code", a);
    assert.equal(app.codes.shownCode(), undefined);
    assert.deepEqual(notices(app), [undefined, undefined]);
  }
});

test("recovery code: a code that comes after leaving is dropped, and only the settings of its profile say so", async () => {
  for (const leave of leavings) {
    const app = openApp();
    let visit = app.screens.shown();
    const end = await attempt(app, made(), () => {
      leave(app);
      visit = app.screens.shown();
    });
    assert.deepEqual(end, { result: { kind: "not-shown" }, here: false });
    assert.equal(app.screens.shown(), visit);
    assert.equal(app.codes.shownCode(), undefined);
    assert.deepEqual(notices(app), ["not-shown", undefined]);
    // The screen of the code alone does not bring it back.
    app.screens.open("code", a);
    assert.equal(app.codes.shownCode(), undefined);
  }
});

test("recovery code: a lost answer is told on the screen, leaves no notice, and nothing is sent again", async () => {
  const app = openApp();
  const visit = app.screens.shown();
  assert.deepEqual(await attempt(app, lost), { result: lost, here: true });
  await nextTurn();
  assert.deepEqual(sent(app), ["makeNewCode a"]);
  assert.equal(app.screens.shown(), visit);
  assert.equal(app.codes.shownCode(), undefined);
  assert.deepEqual(notices(app), [undefined, undefined]);
  // Only the child makes another try.
  await attempt(app, made());
  assert.deepEqual(sent(app), ["makeNewCode a", "makeNewCode a"]);
  assert.equal(app.codes.shownCode(), "7K3MPQ");
});

test("recovery code: an answer that is lost after leaving gives the notice for its own profile only", async () => {
  for (const leave of leavings) {
    const app = openApp();
    const end = await attempt(app, lost, leave);
    assert.deepEqual(end, { result: lost, here: false });
    assert.deepEqual(notices(app), ["lost", undefined]);
    assert.deepEqual(sent(app), ["makeNewCode a"]);
  }
});

test("recovery code: a notice ends as soon as a new attempt begins, however that ends", async () => {
  for (const first of [made(), lost]) {
    for (const second of [made(), lost, refused, notKnown]) {
      const app = openApp();
      await attempt(app, first, ({ screens }) => screens.open("settings", a));
      assert.notEqual(app.codes.noticeFor(a), undefined);
      app.screens.open("show-code", a);
      // The warning alone ends nothing.
      assert.notEqual(app.codes.noticeFor(a), undefined);
      const end = app.codes.make();
      assert.equal(app.codes.noticeFor(a), undefined);
      await answer(app, second);
      await end;
      assert.equal(app.codes.noticeFor(a), undefined);
    }
  }
});

test("recovery code: the attempt of another profile does not end a notice", async () => {
  const app = openApp();
  await attempt(app, lost, ({ screens }) => screens.open("show-code", b));
  await attempt(app, made("ABCDEF"));
  assert.deepEqual(sent(app), ["makeNewCode a", "makeNewCode b"]);
  assert.equal(place(app), "code of b");
  assert.equal(app.codes.shownCode(), "ABCDEF");
  assert.deepEqual(notices(app), ["lost", undefined]);
});

test("recovery code: a refused attempt made no code, so there is no notice", async () => {
  const app = openApp();
  assert.deepEqual(await attempt(app, refused), { result: refused, here: true });
  assert.deepEqual(notices(app), [undefined, undefined]);
  for (const leave of leavings) {
    const left = openApp();
    assert.deepEqual(await attempt(left, refused, leave), { result: refused, here: false });
    assert.deepEqual(notices(left), [undefined, undefined]);
  }
});

test("recovery code: an unknown profile is marked once and leaves no notice", async () => {
  for (const leave of [() => {}, ...leavings]) {
    const app = openApp();
    const { result } = await attempt(app, notKnown, leave);
    assert.deepEqual(result, notKnown);
    assert.deepEqual(app.marked, ["a"]);
    assert.deepEqual(notices(app), [undefined, undefined]);
    assert.equal(app.codes.shownCode(), undefined);
  }
});

test("recovery code: five taps at once send one request", async () => {
  const app = openApp();
  const taps = Array.from({ length: 5 }, () => app.codes.make());
  assert.deepEqual(sent(app), ["makeNewCode a"]);
  await answer(app, made());
  const kinds = (await Promise.all(taps)).map(({ result }) => result.kind);
  assert.deepEqual(kinds, ["shown", "not-sent", "not-sent", "not-sent", "not-sent"]);
  // Nor does a late tap end the code that is shown.
  assert.deepEqual(await app.codes.make(), { result: { kind: "not-sent" }, here: false });
  assert.deepEqual(sent(app), ["makeNewCode a"]);
  assert.equal(app.codes.shownCode(), "7K3MPQ");
});

test("recovery code: without the warning on the screen nothing is sent", async () => {
  for (const screen of screenNames.filter((one) => one !== "show-code")) {
    const app = openApp();
    app.screens.open(screen as "settings", a);
    assert.deepEqual(await app.codes.make(), { result: { kind: "not-sent" }, here: false });
    assert.deepEqual(sent(app), []);
  }
});

test("recovery code: a second attempt during the first one is not sent, and the first one stays left", async () => {
  const app = openApp();
  const first = app.codes.make();
  app.screens.open("settings", a);
  app.screens.open("show-code", a);
  assert.deepEqual(await app.codes.make(), { result: { kind: "not-sent" }, here: true });
  await answer(app, made());
  assert.deepEqual((await first).result, { kind: "not-shown" });
  assert.equal(place(app), "show-code of a");
  assert.equal(app.codes.noticeFor(a), "not-shown");
  assert.deepEqual(sent(app), ["makeNewCode a"]);
});

test("recovery code: the call is never given the signal of the screen", async () => {
  const app = openApp();
  void app.codes.make();
  app.screens.open("start");
  await nextTurn();
  // The fake client would have ended the call.
  assert.equal(app.fake.calls[0]?.answered, false);
});

test("recovery code: leaving the page drops a shown code and leads to the settings", async () => {
  const app = openApp();
  await attempt(app, made());
  app.codes.leavePage();
  assert.equal(place(app), "settings of a");
  assert.equal(app.codes.shownCode(), undefined);
  app.screens.open("code", a);
  assert.equal(app.codes.shownCode(), undefined);
  assert.deepEqual(notices(app), [undefined, undefined]);
  assert.deepEqual(sent(app), ["makeNewCode a"]);
});

test("recovery code: an answer that comes after the page was left shows nothing, also on the same screen", async () => {
  for (const [outcome, notice] of [
    [made(), "not-shown"],
    [lost, "lost"],
    [refused, undefined],
  ] as const) {
    const app = openApp();
    const visit = app.screens.shown();
    const { here } = await attempt(app, outcome, ({ codes }) => codes.leavePage());
    assert.equal(here, false);
    assert.equal(app.screens.shown(), visit);
    assert.equal(app.codes.shownCode(), undefined);
    assert.deepEqual(notices(app), [notice, undefined]);
    // An attempt after the return counts again.
    await attempt(app, made("ABCDEF"));
    assert.equal(place(app), "code of a");
    assert.equal(app.codes.shownCode(), "ABCDEF");
    assert.deepEqual(notices(app), [undefined, undefined]);
  }
});

test("recovery code: leaving the page changes no other screen and sends nothing", () => {
  for (const screen of screenNames.filter((one) => one !== "code")) {
    const app = openApp();
    app.screens.open(screen as "settings", a);
    const visit = app.screens.shown();
    app.codes.leavePage();
    assert.equal(app.screens.shown(), visit);
    assert.deepEqual(sent(app), []);
  }
});

test("recovery code: a forgotten profile has no notice, and a late answer gives none and marks nothing", async () => {
  const app = openApp();
  await attempt(app, made(), ({ screens }) => screens.open("start"));
  app.codes.forget(a);
  assert.deepEqual(notices(app), [undefined, undefined]);
  for (const outcome of [made(), lost, refused, notKnown]) {
    const late = openApp();
    await attempt(late, outcome, ({ screens, codes }) => {
      screens.open("start");
      codes.forget(a);
    });
    assert.deepEqual(notices(late), [undefined, undefined]);
    assert.deepEqual(late.marked, []);
    assert.equal(place(late), "start of nobody");
  }
});

test("recovery code: whoever listens is told about the code and the notice until it goes", async () => {
  const app = openApp();
  const told: unknown[] = [];
  const stop = app.codes.onChange(() => told.push([app.codes.shownCode(), app.codes.noticeFor(a)]));
  await attempt(app, made());
  app.screens.open("show-code", a);
  await attempt(app, lost, ({ screens }) => screens.open("start"));
  assert.deepEqual(told, [
    // The attempt begins, the code comes, and it goes.
    [undefined, undefined],
    ["7K3MPQ", undefined],
    [undefined, undefined],
    // The second attempt begins, and its notice comes.
    [undefined, undefined],
    [undefined, "lost"],
  ]);
  stop();
  app.codes.forget(a);
  assert.equal(told.length, 5);
});

test("recovery code: making it, listening and asking send nothing", async () => {
  const app = openApp();
  app.codes.onChange(() => {});
  app.codes.shownCode();
  app.codes.noticeFor(a);
  await nextTurn();
  assert.deepEqual(app.fake.calls, []);
});

test("recovery code: no result, no notice and no printed object shows the code or an ID", async () => {
  for (const leave of [() => {}, ...leavings]) {
    const app = openApp();
    const end = await attempt(app, made(), leave);
    const values = [end, app.codes, notices(app), app.screens.shown()];
    const text = inspect(values, { showHidden: true, depth: 9, getters: true });
    assert.ok(!text.includes("7K3MPQ"));
    assert.ok(!text.includes("aaaaaaaa"));
  }
});
