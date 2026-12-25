import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";
import type { AddingEnd, AddingResult, NotSentReason } from "../app/adding.ts";
import { codeInput } from "../app/code-input.ts";
import { FakeClient } from "../app/fakes.ts";
import { type OtherScreen, type ProfileScreen, screenNavigation } from "../app/navigation.ts";
import { type RetryWait, retryWait } from "../app/retry-wait.ts";
import { type AppState, appState, type Message, type PageWindow } from "../app/state.ts";
import { signs } from "../art/index.ts";
import { languages } from "../keys.ts";
import { FakeClock, FakeLocks, FakeStorage } from "../storage/fakes.ts";
import { handleOfId } from "../storage/profiles.ts";
import { translations } from "../translations.ts";
import { isComplete, sendCode } from "./code-entry.ts";
import { openCodeEntry } from "./start.ts";

const ids = ["a", "b", "c", "d", "e"].map((one) => one.repeat(32));
const playerId = "f".repeat(32);
const profile = handleOfId(playerId);
// Made up, as every code of these tests.
const entered = "7K3MPQ";

const { errors, codes: words } = translations;
const didNotCheckOut = { sign: signs.codeNotWorking, text: errors.recoveryFailed };
const tryLater = { sign: signs.later, text: errors.rateLimited };
const notCheckedNow = { sign: signs.later, text: errors.recoveryBlocked };
const maybeUsed = { sign: signs.notKnown, text: words.maybeUsed };
const didNotWork = { sign: signs.generalError, text: errors.general };

type SendingApp = Parameters<typeof sendCode>[0];

interface Opened {
  readonly app: SendingApp;
  // The messages in the order of showing, "none" for each time that one was taken away.
  readonly told: (Message | "none")[];
  // The codes that a recovery was begun with.
  readonly begun: string[];
  // The players that were read again.
  readonly read: unknown[];
  press(characters: string): void;
  end(result: AddingResult, here?: boolean): void;
  readonly wait: RetryWait;
  readonly clock: FakeClock;
}

// Code entry with the real screens, characters and wait. The recovery ends when the test says so.
function open(): Opened {
  const screens = screenNavigation();
  const input = codeInput(screens);
  screens.open("code-entry");
  const clock = new FakeClock();
  const wait = retryWait(clock);
  const told: Opened["told"] = [];
  const begun: string[] = [];
  const read: unknown[] = [];
  const ends: ((end: AddingEnd) => void)[] = [];
  let shown: Message | undefined;
  const never = () => assert.fail("not a part of code entry");
  return {
    app: {
      screens,
      input,
      messages: {
        show(visit, message) {
          if (visit === screens.shown()) {
            shown = message;
            told.push(message);
          }
        },
        hide() {
          shown = undefined;
          told.push("none");
        },
        shown: () => shown,
        onChange: never,
      },
      adding: {
        create: never,
        recover(code) {
          begun.push(code);
          return new Promise((resolve) => ends.push(resolve));
        },
        waits: { creation: retryWait(clock), recovery: wait },
      },
      cards: {
        looksOf: () => undefined,
        readAgain: (handle: unknown) => read.push(handle),
      } as unknown as AppState["cards"],
    },
    told,
    begun,
    read,
    press(characters) {
      for (const character of characters) {
        input.press(character);
      }
    },
    end(result, here = true) {
      ends.shift()?.({ result, here });
    },
    wait,
    clock,
  };
}

test("code entry: with fewer than six characters send sends nothing, the sixth sends nothing by itself, and then one tap begins one recovery", async () => {
  const one = open();
  for (const character of entered) {
    assert.equal(isComplete(one.app.input.characters()), false);
    await sendCode(one.app);
    one.press(character);
  }
  assert.equal(isComplete(one.app.input.characters()), true);
  assert.deepEqual(one.begun, []);
  assert.deepEqual(one.told, []);
  const done = sendCode(one.app);
  assert.deepEqual(one.begun, [entered]);
  one.end({ kind: "lost" });
  await done;
});

test("code entry: each end of a recovery shows its message, its screen or nothing", async () => {
  const notSent = (reason: NotSentReason): AddingResult => ({ kind: "not-sent", reason });
  const limited = { kind: "refused", waitSeconds: 60 } as const;
  const wanted: [AddingResult, { message?: Message; screen?: OtherScreen | ProfileScreen }][] = [
    [{ kind: "stored", profile }, {}],
    [{ kind: "already-there", profile }, {}],
    [{ kind: "lost" }, { message: maybeUsed }],
    [{ kind: "refused", code: "recovery_failed" }, { message: didNotCheckOut }],
    [{ ...limited, code: "rate_limited" }, { message: tryLater }],
    [{ ...limited, code: "recovery_blocked" }, { message: notCheckedNow }],
    [{ kind: "refused", code: "invalid_request" }, { message: didNotWork }],
    [{ kind: "refused", code: "unknown" }, { message: didNotWork }],
    [notSent("no-lock"), { message: tryLater }],
    [notSent("running"), {}],
    [notSent("waiting"), {}],
    [notSent("left"), {}],
    [notSent("full"), { screen: "full-browser" }],
    [notSent("no-storage"), { screen: "no-storage" }],
    [notSent("newer-data"), { screen: "newer-data" }],
    [{ kind: "not-saved", reason: "failed", profile }, { screen: "not-saved" }],
    [{ kind: "not-saved", reason: "newer-data", profile }, { screen: "not-saved" }],
  ];
  for (const [result, { message, screen }] of wanted) {
    const name = JSON.stringify(result);
    const one = open();
    one.press(entered);
    const done = sendCode(one.app);
    one.end(result);
    await done;
    assert.deepEqual(one.told, message === undefined ? ["none"] : ["none", message], name);
    const visit = one.app.screens.shown();
    assert.equal(visit.screen, screen ?? "code-entry", name);
    assert.equal(visit.profile, screen === "not-saved" ? profile : undefined, name);
    assert.deepEqual(one.read, screen === "not-saved" ? [profile] : [], name);
    // They stay for another try, and go with the screen.
    assert.equal(one.app.input.characters(), screen === undefined ? entered : "", name);
  }
});

test("code entry: the end of a recovery that the child has left shows and opens nothing", async () => {
  for (const result of [
    { kind: "lost" },
    { kind: "refused", code: "recovery_failed" },
    { kind: "not-sent", reason: "full" },
    { kind: "not-saved", reason: "failed", profile },
  ] as const) {
    const one = open();
    one.press(entered);
    const done = sendCode(one.app);
    one.app.screens.open("start");
    one.end(result, false);
    await done;
    assert.deepEqual(one.told, ["none"]);
    assert.equal(one.app.screens.shown().screen, "start");
  }
});

test("code entry: another try takes the message away before it begins, and sends the characters that are there then", async () => {
  const one = open();
  one.press(entered);
  const first = sendCode(one.app);
  one.end({ kind: "refused", code: "recovery_failed" });
  await first;
  one.app.input.erase();
  one.press("R");
  const second = sendCode(one.app);
  assert.deepEqual(one.begun, [entered, "7K3MPR"]);
  assert.deepEqual(one.told, ["none", didNotCheckOut, "none"]);
  one.end({ kind: "lost" });
  await second;
  assert.deepEqual(one.told.slice(2), ["none", maybeUsed]);
});

test("code entry: after a lost answer the text says that it is not known whether the code was used, that it can be sent again and that a new one can be made on the first device", () => {
  const statements = {
    id: [
      /^Belum tahu apakah kode ini sudah terpakai\./,
      /mengirimnya lagi/,
      /Kode baru .*perangkat yang pertama/,
    ],
    en: [
      /^We do not know if this code has been used\./,
      /send it again/,
      /new code on your first device/,
    ],
  } as const;
  for (const language of languages) {
    const text = words.maybeUsed[language];
    for (const statement of statements[language]) {
      assert.match(text, statement);
    }
    // It does not say that the code is wrong, used up or still good.
    assert.doesNotMatch(text, /did not work|wrong|still|tidak berhasil|salah|masih/i);
  }
});

test("code entry: the end of the wait takes its message away, keeps the characters and sends nothing", async () => {
  for (const code of ["rate_limited", "recovery_blocked"] as const) {
    const one = open();
    one.press(entered);
    const done = sendCode(one.app);
    one.wait.begin(60);
    one.end({ kind: "refused", code, waitSeconds: 60 });
    await done;
    const said = code === "rate_limited" ? tryLater : notCheckedNow;
    one.clock.pass(60_000);
    assert.deepEqual(one.told, ["none", said]);
    one.clock.pass(1_000);
    assert.deepEqual(one.told, ["none", said, "none"]);
    one.clock.pass(600_000);
    assert.deepEqual(one.told, ["none", said, "none"]);
    assert.deepEqual(one.begun, [entered]);
    assert.equal(one.app.input.characters(), entered);
  }
});

test("code entry: the end of the wait leaves another message alone", async () => {
  const one = open();
  one.press(entered);
  const done = sendCode(one.app);
  one.wait.begin(60);
  one.end({ kind: "refused", code: "rate_limited", waitSeconds: 60 });
  await done;
  one.app.messages.show(one.app.screens.shown(), didNotWork);
  one.clock.pass(600_000);
  assert.deepEqual(one.told, ["none", tryLater, didNotWork]);
});

const listOf = (count: number, version = 1) =>
  `{"version":${version},"profiles":[${ids
    .slice(0, count)
    .map((id, at) => `{"id":"${id}","mark":${at + 1}}`)
    .join(",")}]}`;

// The whole app with a replaced browser and server.
function openApp(stored: number, version = 1) {
  const clock = new FakeClock();
  const storage = new FakeStorage({ "stepwise.profiles": listOf(stored, version) });
  const browser = Object.assign(new EventTarget(), {
    localStorage: storage,
    navigator: { locks: new FakeLocks(), storage: undefined },
    document: { documentElement: { lang: "" } },
    setTimeout: clock.setTimeout.bind(clock),
    clearTimeout: clock.clearTimeout.bind(clock),
  });
  const fake = new FakeClient();
  const app = appState(browser as unknown as PageWindow, fake.client);
  return {
    app,
    fake,
    storage,
    screen: () => app.screens.shown().screen,
    press(characters: string) {
      for (const character of characters) {
        app.input.press(character);
      }
    },
  };
}

test("code entry: with four players it is refused at the tap that would open it, and at send, by the same number as the adding", async () => {
  for (const [stored, screen] of [
    [0, "code-entry"],
    [3, "code-entry"],
    [4, "full-browser"],
    [5, "full-browser"],
  ] as const) {
    const { app, fake, screen: shown } = openApp(stored);
    openCodeEntry(app);
    assert.equal(shown(), screen, String(stored));
    assert.deepEqual(fake.names(), []);
  }

  // The list fills up after the screen was opened, as in another tab.
  for (const [filled, calls, screen] of [
    [3, ["recoverProfile"], "code-entry"],
    [4, [], "full-browser"],
  ] as const) {
    const { app, fake, storage, press, screen: shown } = openApp(2);
    openCodeEntry(app);
    press(entered);
    storage.values.set("stepwise.profiles", listOf(filled));
    const done = sendCode(app);
    await nextTurn();
    assert.deepEqual(fake.names(), calls, String(filled));
    assert.equal(shown(), screen, String(filled));
    if (filled === 3) {
      fake.answer("recoverProfile", { kind: "lost" });
    }
    await done;
  }
});

test("code entry: without a storage that takes a player, or with a newer list, send makes no call", async () => {
  for (const [version, breaks, screen] of [
    [1, "setItem", "no-storage"],
    [2, undefined, "newer-data"],
  ] as const) {
    const { app, fake, storage, press, screen: shown } = openApp(1, version);
    openCodeEntry(app);
    assert.equal(shown(), "code-entry");
    press(entered);
    if (breaks !== undefined) {
      storage.throwing.add(breaks);
    }
    await sendCode(app);
    assert.deepEqual(fake.names(), []);
    assert.equal(shown(), screen);
  }
});

test("code entry: taps in one moment send one call", async () => {
  const { app, fake, press } = openApp(1);
  openCodeEntry(app);
  press(entered);
  const taps = [sendCode(app), sendCode(app), sendCode(app)];
  await nextTurn();
  assert.deepEqual(
    fake.calls.map(({ name, given }) => [name, ...given]),
    [["recoverProfile", entered]],
  );
  fake.answer("recoverProfile", { kind: "lost" });
  await Promise.all(taps);
  assert.equal(app.messages.shown()?.text, words.maybeUsed);
});

test("code entry: a success stores the ID first, reads the player and opens it in its own language, which becomes that of the device", async () => {
  const { app, fake, storage, press, screen } = openApp(1);
  openCodeEntry(app);
  press(entered);
  assert.equal(app.language.shown(), "id");
  const done = sendCode(app);
  await nextTurn();
  fake.answer("recoverProfile", { kind: "success", data: { profile } });
  await nextTurn();
  assert.ok(storage.getItem("stepwise.profiles")?.includes(playerId));
  fake.answer("readProfile", {
    kind: "success",
    data: { nickname: "brave", avatar: "owl", language: "en" },
  });
  await done;
  assert.equal(screen(), "pathway");
  assert.ok(app.screens.shown().profile === profile);
  assert.equal(app.language.shown(), "en");
  assert.equal(storage.getItem("stepwise.language"), "en");
  assert.equal(app.input.characters(), "");
});
