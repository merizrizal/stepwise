import assert from "node:assert/strict";
import { test } from "node:test";
import type { AddingEnd, AddingResult, NotSentReason } from "../app/adding.ts";
import { type OtherScreen, type ProfileScreen, screenNavigation } from "../app/navigation.ts";
import { type RetryWait, retryWait } from "../app/retry-wait.ts";
import type { AppState, Message } from "../app/state.ts";
import { signs } from "../art/index.ts";
import { FakeClock } from "../storage/fakes.ts";
import { handleOfId, type ListReading } from "../storage/profiles.ts";
import { translations } from "../translations.ts";
import { createPlayer, creationSign, isCreating, openCodeEntry } from "./start.ts";

const profile = handleOfId("a".repeat(32));
const didNotWork = { sign: signs.generalError, text: translations.errors.general };
const tryLater = { sign: signs.later, text: translations.errors.rateLimited };
const limited: AddingResult = { kind: "refused", code: "rate_limited", waitSeconds: 60 };

interface Opened {
  readonly app: Pick<AppState, "adding" | "messages" | "screens">;
  // The messages in the order of showing, "none" for each time that one was taken away.
  readonly told: (Message | "none")[];
  // How often a creation was begun.
  creations(): number;
  end(result: AddingResult, here?: boolean): void;
  readonly wait: RetryWait;
  readonly clock: FakeClock;
}

// The screens and the wait are the real ones. The creation ends when the test says so.
function open(): Opened {
  const screens = screenNavigation();
  const clock = new FakeClock();
  const wait = retryWait(clock);
  const told: Opened["told"] = [];
  const ends: ((end: AddingEnd) => void)[] = [];
  let creations = 0;
  let shown: Message | undefined;
  const never = () => assert.fail("not a part of the start screen");
  return {
    app: {
      screens,
      messages: {
        show(visit, message) {
          assert.equal(visit, screens.shown());
          shown = message;
          told.push(message);
        },
        hide() {
          shown = undefined;
          told.push("none");
        },
        shown: () => shown,
        onChange: never,
      },
      adding: {
        create() {
          creations += 1;
          return new Promise((resolve) => ends.push(resolve));
        },
        recover: never,
        waits: { creation: wait, recovery: retryWait(clock) },
      },
    },
    told,
    creations: () => creations,
    end(result, here = true) {
      ends.shift()?.({ result, here });
    },
    wait,
    clock,
  };
}

test("start: each end of a creation shows its message, its screen or nothing", async () => {
  const notSent = (reason: NotSentReason): AddingResult => ({ kind: "not-sent", reason });
  const wanted: [AddingResult, { message?: Message; screen?: OtherScreen | ProfileScreen }][] = [
    [{ kind: "stored", profile }, {}],
    [{ kind: "already-there", profile }, {}],
    [{ kind: "lost" }, { message: didNotWork }],
    [{ kind: "refused", code: "invalid_language" }, { message: didNotWork }],
    [{ kind: "refused", code: "unknown" }, { message: didNotWork }],
    // Its own text speaks of a code, which nobody has entered here.
    [{ kind: "refused", code: "recovery_failed" }, { message: didNotWork }],
    [limited, { message: tryLater }],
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
    const done = createPlayer(one.app);
    one.end(result);
    await done;
    assert.deepEqual(one.told, message === undefined ? ["none"] : ["none", message], name);
    const visit = one.app.screens.shown();
    assert.equal(visit.screen, screen ?? "start", name);
    assert.equal(visit.profile, screen === "not-saved" ? profile : undefined, name);
    assert.equal(one.creations(), 1, name);
  }
});

test("start: the end of a creation that the child has left shows and opens nothing", async () => {
  for (const result of [
    { kind: "lost" },
    limited,
    { kind: "not-sent", reason: "full" },
    { kind: "not-saved", reason: "failed", profile },
  ] as const) {
    const one = open();
    const done = createPlayer(one.app);
    one.app.screens.open("code-entry");
    one.end(result, false);
    await done;
    assert.deepEqual(one.told, ["none"]);
    assert.equal(one.app.screens.shown().screen, "code-entry");
  }
});

test("start: another try takes the message away before it begins, in the same moment as the tap", async () => {
  const one = open();
  const first = createPlayer(one.app);
  assert.equal(one.creations(), 1);
  one.end({ kind: "lost" });
  await first;
  const second = createPlayer(one.app);
  assert.equal(one.creations(), 2);
  assert.deepEqual(one.told, ["none", didNotWork, "none"]);
  one.end({ kind: "lost" });
  await second;
  assert.deepEqual(one.told.slice(2), ["none", didNotWork]);
});

test("start: the end of the wait takes its message away and creates nothing", async () => {
  const one = open();
  const done = createPlayer(one.app);
  one.wait.begin(60);
  one.end(limited);
  await done;
  one.clock.pass(60_000);
  // A second limit in between makes the wait longer.
  one.wait.begin(60);
  one.clock.pass(60_000);
  assert.deepEqual(one.told, ["none", tryLater]);
  one.clock.pass(1_000);
  assert.deepEqual(one.told, ["none", tryLater, "none"]);
  // It is told once, and a later wait is no matter of this creation.
  one.wait.begin(60);
  one.clock.pass(600_000);
  assert.deepEqual(one.told, ["none", tryLater, "none"]);
  assert.equal(one.creations(), 1);
});

test("start: the end of the wait leaves another message alone", async () => {
  const one = open();
  const done = createPlayer(one.app);
  one.wait.begin(60);
  one.end(limited);
  await done;
  one.app.messages.show(one.app.screens.shown(), didNotWork);
  one.clock.pass(600_000);
  assert.deepEqual(one.told, ["none", tryLater, didNotWork]);
});

test("start: the control is Play without players and 'new player' with one or more", () => {
  const list = (count: number): ListReading => ({
    state: "fine",
    profiles: Array.from({ length: count }, (_, at) => ({
      handle: handleOfId(String(at).repeat(32)),
      mark: at + 1,
      saved: at !== 0,
    })),
  });
  assert.equal(creationSign(list(0)), signs.play);
  for (const count of [1, 3, 4, 5]) {
    assert.equal(creationSign(list(count)), signs.newPlayer, String(count));
  }
});

test("start: the control rests while a creation or a recovery runs", () => {
  const asked: unknown[] = [];
  for (const isRunning of [true, false]) {
    const actions = {
      isRunning: (...given: unknown[]) => {
        asked.push(given);
        return isRunning;
      },
    } as Pick<AppState["actions"], "isRunning"> as AppState["actions"];
    assert.equal(isCreating({ actions }), isRunning);
  }
  assert.deepEqual(asked, [
    ["adding", "new-profile"],
    ["adding", "new-profile"],
  ]);
});

test("start: code entry opens its screen without a profile", () => {
  const { app } = open();
  openCodeEntry({ ...app, list: { read: () => ({ state: "nothing", profiles: [] }) } });
  assert.equal(app.screens.shown().screen, "code-entry");
  assert.equal(app.screens.shown().profile, undefined);
});
